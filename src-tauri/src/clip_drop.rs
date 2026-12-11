use crate::database::Database;
use std::future::Future;

pub const COPY_FAILED: &str = "drop_clipboard_copy_failed";
pub const ROLLBACK_FAILED: &str = "drop_rollback_failed";

/// Called while holding CLIPBOARD_SYNC, including rollback. The monitor cannot
/// insert a capture between the order snapshot and the clipboard write.
pub async fn apply<F, Fut>(
    db: &Database,
    clip_id: String,
    folder_id: Option<String>,
    copy: bool,
    target_uuid: Option<String>,
    position: Option<String>,
    write: F,
) -> Result<bool, String>
where
    F: FnOnce(String) -> Fut,
    Fut: Future<Output = Result<(), String>>,
{
    let folder = folder_id
        .as_deref()
        .map(str::parse::<i64>)
        .transpose()
        .map_err(|e| e.to_string())?;
    if let Some(pos) = &position {
        if pos != "before" && pos != "after" {
            return Err("Invalid position".into());
        }
    }
    if target_uuid.is_some() != position.is_some() {
        return Err("Incomplete drop target".into());
    }
    let snapshot: Vec<(String, i64, Option<i64>)> = sqlx::query_as(
        "SELECT uuid, sort_order, pinned_slot FROM clips WHERE is_deleted = 0 AND folder_id IS ? ORDER BY sort_order, created_at DESC"
    ).bind(folder).fetch_all(&db.pool).await.map_err(|e| e.to_string())?;
    if let Some(target) = &target_uuid {
        if !snapshot.iter().any(|(id, _, _)| id == target) {
            return Err("Drop target no longer exists".into());
        }
    }
    if !copy && !snapshot.iter().any(|(id, _, _)| id == &clip_id) {
        return Err("Clip no longer exists in destination".into());
    }
    let mut created = None;
    let result = async {
        let id = if copy {
            let id = crate::commands::copy_to_folder_impl(clip_id, folder_id, db).await?;
            created = Some(id.clone());
            id
        } else {
            clip_id
        };
        if let (Some(target), Some(pos)) = (target_uuid, position) {
            db.reorder_clip_visual(&id, &target, &pos)
                .await
                .map_err(|e| e.to_string())?;
        }
        if folder.is_none() {
            let after = db.load_list_clips(None).await.map_err(|e| e.to_string())?;
            if let Some(head) = after.first() {
                if snapshot.first().map(|row| &row.0) != Some(&head.uuid) {
                    write(head.uuid.clone()).await.map_err(|e| {
                        log::error!("Drop clipboard write failed: {e}");
                        COPY_FAILED.to_string()
                    })?;
                    return Ok(true);
                }
            }
        }
        Ok(false)
    }
    .await;
    if result.is_err() {
        // Restore pin anchors as well as sort order; remove only the copy this
        // drop created. Never remove the source clip or shared image files.
        let rollback = async {
            let mut tx = db.pool.begin().await?;
            if let Some(id) = created {
                sqlx::query("DELETE FROM clip_images WHERE clip_uuid = ?")
                    .bind(&id)
                    .execute(&mut *tx)
                    .await?;
                sqlx::query("DELETE FROM clips WHERE uuid = ?")
                    .bind(&id)
                    .execute(&mut *tx)
                    .await?;
            }
            for (id, sort, slot) in snapshot {
                sqlx::query("UPDATE clips SET sort_order = ?, pinned_slot = ? WHERE uuid = ?")
                    .bind(sort)
                    .bind(slot)
                    .bind(id)
                    .execute(&mut *tx)
                    .await?;
            }
            tx.commit().await
        }
        .await;
        if let Err(error) = rollback {
            log::error!("Drop rollback failed: {error}; original error: {result:?}");
            return Err(ROLLBACK_FAILED.into());
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    async fn fixture() -> Database {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        let db = Database {
            pool,
            path: Default::default(),
        };
        db.migrate().await.unwrap();
        sqlx::query("INSERT INTO folders (id, name) VALUES (1, 'CyberGems')")
            .execute(&db.pool)
            .await
            .unwrap();
        for (id, sort, folder, pinned) in [
            ("A", 0, None, false),
            ("P", 1, None, true),
            ("B", 2, None, false),
            ("C", 3, None, false),
            ("F", 0, Some(1i64), false),
            ("G", 1, Some(1), false),
        ] {
            sqlx::query("INSERT INTO clips (uuid, clip_type, content, content_hash, sort_order, folder_id, is_pinned, pinned_slot) VALUES (?, 'text', ?, ?, ?, ?, ?, ?)")
                .bind(id).bind(id.as_bytes()).bind(id).bind(sort).bind(folder)
                .bind(pinned).bind(if pinned { Some(2i64) } else { None })
                .execute(&db.pool).await.unwrap();
        }
        db
    }

    async fn order(db: &Database, folder: Option<i64>) -> Vec<String> {
        db.load_list_clips(folder)
            .await
            .unwrap()
            .into_iter()
            .map(|c| c.uuid)
            .collect()
    }

    #[tokio::test]
    async fn lowering_live_clip_copies_actual_head_and_preserves_pins() {
        let db = fixture().await;
        let written = Arc::new(Mutex::new(Vec::new()));
        let capture = written.clone();
        assert!(apply(
            &db,
            "A".into(),
            None,
            false,
            Some("C".into()),
            Some("after".into()),
            |id| async move {
                capture.lock().unwrap().push(id);
                Ok(())
            }
        )
        .await
        .unwrap());
        assert_eq!(order(&db, None).await, ["B", "P", "C", "A"]);
        assert_eq!(*written.lock().unwrap(), ["B"]);
    }

    #[tokio::test]
    async fn promoting_history_copies_only_after_final_order() {
        let db = fixture().await;
        assert!(apply(
            &db,
            "C".into(),
            None,
            false,
            Some("A".into()),
            Some("before".into()),
            |id| async move {
                assert_eq!(id, "C");
                Ok(())
            }
        )
        .await
        .unwrap());
        assert_eq!(order(&db, None).await, ["C", "P", "A", "B"]);
    }

    #[tokio::test]
    async fn failed_copy_restores_order_and_pin_anchors() {
        let db = fixture().await;
        let before = db.load_list_clips(None).await.unwrap();
        let result = apply(
            &db,
            "A".into(),
            None,
            false,
            Some("C".into()),
            Some("after".into()),
            |_| async { Err("Clipboard is busy".into()) },
        )
        .await;
        assert_eq!(result.unwrap_err(), COPY_FAILED);
        assert_eq!(db.load_list_clips(None).await.unwrap(), before);
    }

    #[tokio::test]
    async fn unchanged_head_and_folder_reorders_do_not_write_clipboard() {
        let db = fixture().await;
        assert!(!apply(
            &db,
            "C".into(),
            None,
            false,
            Some("B".into()),
            Some("before".into()),
            |_| async { panic!("Head unchanged") }
        )
        .await
        .unwrap());
        assert!(!apply(
            &db,
            "G".into(),
            Some("1".into()),
            false,
            Some("F".into()),
            Some("before".into()),
            |_| async { panic!("Folder reorder") }
        )
        .await
        .unwrap());
        assert_eq!(order(&db, Some(1)).await, ["G", "F"]);
    }

    #[tokio::test]
    async fn live_clip_can_be_copied_to_folder_without_changing_clipboard() {
        let db = fixture().await;
        assert!(!apply(
            &db,
            "A".into(),
            Some("1".into()),
            true,
            None,
            None,
            |_| async { panic!("Main head unchanged") }
        )
        .await
        .unwrap());
        assert_eq!(order(&db, None).await, ["A", "P", "B", "C"]);
        assert_eq!(order(&db, Some(1)).await.len(), 3);
    }

    #[tokio::test]
    async fn cross_folder_drop_to_main_copies_new_head_and_rolls_back_on_failure() {
        let db = fixture().await;
        let before = db.load_list_clips(None).await.unwrap();
        assert_eq!(
            apply(
                &db,
                "F".into(),
                None,
                true,
                Some("A".into()),
                Some("before".into()),
                |_| async { Err("Clipboard is busy".into()) }
            )
            .await
            .unwrap_err(),
            COPY_FAILED
        );
        assert_eq!(db.load_list_clips(None).await.unwrap(), before);
        assert_eq!(order(&db, Some(1)).await, ["F", "G"]);
        assert!(
            apply(&db, "F".into(), None, true, None, None, |id| async move {
                assert_ne!(id, "F");
                Ok(())
            })
            .await
            .unwrap()
        );
        assert_eq!(order(&db, None).await.len(), 5);
    }

    #[tokio::test]
    async fn cross_folder_drop_below_live_does_not_copy_transient_head() {
        let db = fixture().await;
        assert!(!apply(
            &db,
            "F".into(),
            None,
            true,
            Some("C".into()),
            Some("after".into()),
            |_| async { panic!("Only the final order matters") }
        )
        .await
        .unwrap());
        assert_eq!(order(&db, None).await[0], "A");
    }

    #[tokio::test]
    async fn invalid_target_does_not_mutate_or_write() {
        let db = fixture().await;
        let before = db.load_list_clips(None).await.unwrap();
        assert!(apply(
            &db,
            "A".into(),
            None,
            false,
            Some("missing".into()),
            Some("before".into()),
            |_| async { panic!("Invalid target") }
        )
        .await
        .is_err());
        assert_eq!(db.load_list_clips(None).await.unwrap(), before);
    }
}
