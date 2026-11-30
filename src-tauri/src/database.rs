use sqlx::SqlitePool;
use std::path::PathBuf;

#[derive(Clone)]
pub struct Database {
    pub pool: SqlitePool,
    pub path: PathBuf,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ListClip {
    pub uuid: String,
    pub is_pinned: bool,
    pub pinned_slot: Option<i64>,
}

/// Compute the visual layout sequence of clips preserving pinned slots.
/// - In the main list (`is_main = true`), slot 1 (index 0) is reserved for the live clipboard
///   so pinned clips cannot occupy index 0 (minimum slot is 2, index 1).
/// - In folders (`is_main = false`), pinned clips can occupy any slot starting from 1 (index 0).
/// - Pinned clips target their preferred `pinned_slot`. If the list shrinks so N < pinned_slot,
///   they sit at the nearest available slot towards the end without leaving gaps.
/// - Unpinned clips flow in their existing order through the remaining slots.
pub fn layout_clips(clips: &[ListClip], is_main: bool) -> Vec<String> {
    let n = clips.len();
    if n == 0 {
        return Vec::new();
    }
    if n == 1 {
        return vec![clips[0].uuid.clone()];
    }

    let min_pinned_idx = if is_main { 1 } else { 0 };

    let mut pinned: Vec<(usize, &ListClip, usize)> = Vec::new();
    let mut unpinned: Vec<&ListClip> = Vec::new();

    for (orig_idx, clip) in clips.iter().enumerate() {
        if clip.is_pinned {
            let desired = match clip.pinned_slot {
                Some(s) if s >= 1 => ((s - 1) as usize).max(min_pinned_idx),
                _ => orig_idx.max(min_pinned_idx),
            };
            pinned.push((orig_idx, clip, desired));
        } else {
            unpinned.push(clip);
        }
    }

    // Sort pinned clips by desired slot, breaking ties by their original sequence
    pinned.sort_by_key(|&(orig_idx, _, desired)| (desired, orig_idx));

    let mut slots: Vec<Option<String>> = vec![None; n];

    // Place pinned clips into slots
    for (_, clip, desired) in pinned {
        let start_pos = desired.min(n - 1);
        let mut placed = false;

        // Try exact position, then search downwards down to min_pinned_idx
        for pos in (min_pinned_idx..=start_pos).rev() {
            if slots[pos].is_none() {
                slots[pos] = Some(clip.uuid.clone());
                placed = true;
                break;
            }
        }

        // If not placed, search upwards
        if !placed {
            for pos in (start_pos + 1)..n {
                if slots[pos].is_none() {
                    slots[pos] = Some(clip.uuid.clone());
                    placed = true;
                    break;
                }
            }
        }

        // Fallback: slot 0 if nothing else is free (e.g. all clips pinned in main list)
        if !placed && slots[0].is_none() {
            slots[0] = Some(clip.uuid.clone());
        }
    }

    // Fill remaining empty slots with unpinned clips in their relative order
    let mut unpinned_iter = unpinned.into_iter();
    for slot in slots.iter_mut() {
        if slot.is_none() {
            if let Some(u) = unpinned_iter.next() {
                *slot = Some(u.uuid.clone());
            }
        }
    }

    slots.into_iter().flatten().collect()
}

/// Put `uuid` in visual slot 1. Pinned clips keep their indices; other unpinned
/// clips cascade through the remaining holes.
fn parking_insert_live(visual: &[ListClip], uuid: &str) -> Vec<String> {
    let mut ordered: Vec<ListClip> = Vec::with_capacity(visual.len() + 1);
    let existing = visual.iter().find(|c| c.uuid == uuid).cloned();
    let live_clip = existing.unwrap_or_else(|| ListClip {
        uuid: uuid.to_string(),
        is_pinned: false,
        pinned_slot: None,
    });
    // Live unpinned clip sits first in the unpinned flow
    ordered.push(live_clip);
    for c in visual {
        if c.uuid != uuid {
            ordered.push(c.clone());
        }
    }
    layout_clips(&ordered, true)
}

fn move_item(order: &[String], clip: &str, target: &str, before: bool) -> Vec<String> {
    let mut v: Vec<String> = order.iter().filter(|u| u.as_str() != clip).cloned().collect();
    if let Some(idx) = v.iter().position(|u| u == target) {
        let at = if before { idx } else { idx + 1 };
        v.insert(at, clip.to_string());
    } else {
        v.push(clip.to_string());
    }
    v
}

fn reorder_unpinned_in_holes(
    visual: &[ListClip],
    clip: &str,
    target: &str,
    before: bool,
) -> Vec<String> {
    let mut unpinned: Vec<String> = visual
        .iter()
        .filter(|c| !c.is_pinned)
        .map(|c| c.uuid.clone())
        .collect();
    unpinned.retain(|u| u != clip);
    if let Some(tidx) = unpinned.iter().position(|u| u == target) {
        let at = if before { tidx } else { tidx + 1 };
        unpinned.insert(at, clip.to_string());
    } else {
        unpinned.push(clip.to_string());
    }

    let mut ui = 0usize;
    let mut result = Vec::with_capacity(visual.len());
    for c in visual {
        if c.is_pinned {
            result.push(c.uuid.clone());
        } else {
            result.push(unpinned[ui].clone());
            ui += 1;
        }
    }
    result
}

/// Resolve a top/bottom jump. `before` is true when the clip should sit in
/// front of the returned uuid. Main-list unpinned "top" is the live slot
/// (visual 0 when that hole is free). Bottom still skips the live slot so
/// drag-adjacent history order is unchanged.
fn edge_target(
    visual: &[ListClip],
    clip: &str,
    edge: &str,
    is_main: bool,
) -> Option<(String, bool)> {
    let clip_pinned = visual.iter().find(|c| c.uuid == clip)?.is_pinned;
    let to_top = edge == "top";

    if clip_pinned {
        if to_top {
            let first = visual.first()?;
            if first.uuid == clip {
                return None;
            }
            Some((first.uuid.clone(), true))
        } else {
            let last = visual.last()?;
            if last.uuid == clip {
                return None;
            }
            Some((last.uuid.clone(), false))
        }
    } else {
        let unpinned: Vec<&ListClip> = visual
            .iter()
            .enumerate()
            .filter(|(i, c)| !c.is_pinned && !(is_main && !to_top && *i == 0))
            .map(|(_, c)| c)
            .collect();
        if to_top {
            let first = unpinned.first()?;
            if first.uuid == clip {
                return None;
            }
            Some((first.uuid.clone(), true))
        } else {
            let last = unpinned.last()?;
            if last.uuid == clip {
                return None;
            }
            Some((last.uuid.clone(), false))
        }
    }
}

impl Database {
    pub async fn new(db_path: &str) -> Self {
        let options = sqlx::sqlite::SqliteConnectOptions::new()
            .filename(db_path)
            .create_if_missing(true)
            .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
            .synchronous(sqlx::sqlite::SqliteSynchronous::Normal);

        let pool = SqlitePool::connect_with(options).await.unwrap();

        Self {
            pool,
            path: PathBuf::from(db_path),
        }
    }

    pub async fn get_and_prepare_first_unpinned_slot(
        &self,
        folder_id: Option<i64>,
        exclude_uuid: Option<&str>,
    ) -> Result<i64, sqlx::Error> {
        let pool = &self.pool;
        
        let first_unpinned_sort: Option<i64> = match (folder_id, exclude_uuid) {
            (Some(fid), Some(uuid)) => {
                sqlx::query_scalar(
                    r#"
                    SELECT sort_order FROM clips 
                    WHERE is_deleted = 0 AND folder_id = ? AND is_pinned = 0 AND uuid != ?
                    ORDER BY sort_order ASC, created_at DESC
                    LIMIT 1
                    "#
                )
                .bind(fid)
                .bind(uuid)
                .fetch_optional(pool)
                .await?
            }
            (Some(fid), None) => {
                sqlx::query_scalar(
                    r#"
                    SELECT sort_order FROM clips 
                    WHERE is_deleted = 0 AND folder_id = ? AND is_pinned = 0
                    ORDER BY sort_order ASC, created_at DESC
                    LIMIT 1
                    "#
                )
                .bind(fid)
                .fetch_optional(pool)
                .await?
            }
            (None, Some(uuid)) => {
                sqlx::query_scalar(
                    r#"
                    SELECT sort_order FROM clips 
                    WHERE is_deleted = 0 AND folder_id IS NULL AND is_pinned = 0 AND uuid != ?
                    ORDER BY sort_order ASC, created_at DESC
                    LIMIT 1
                    "#
                )
                .bind(uuid)
                .fetch_optional(pool)
                .await?
            }
            (None, None) => {
                sqlx::query_scalar(
                    r#"
                    SELECT sort_order FROM clips 
                    WHERE is_deleted = 0 AND folder_id IS NULL AND is_pinned = 0
                    ORDER BY sort_order ASC, created_at DESC
                    LIMIT 1
                    "#
                )
                .fetch_optional(pool)
                .await?
            }
        };

        if let Some(sort_order) = first_unpinned_sort {
            match (folder_id, exclude_uuid) {
                (Some(fid), Some(uuid)) => {
                    sqlx::query(
                        r#"
                        UPDATE clips 
                        SET sort_order = sort_order + 1 
                        WHERE is_deleted = 0 AND folder_id = ? AND is_pinned = 0 AND uuid != ? AND sort_order >= ?
                        "#
                    )
                    .bind(fid)
                    .bind(uuid)
                    .bind(sort_order)
                    .execute(pool)
                    .await?;
                }
                (Some(fid), None) => {
                    sqlx::query(
                        r#"
                        UPDATE clips 
                        SET sort_order = sort_order + 1 
                        WHERE is_deleted = 0 AND folder_id = ? AND is_pinned = 0 AND sort_order >= ?
                        "#
                    )
                    .bind(fid)
                    .bind(sort_order)
                    .execute(pool)
                    .await?;
                }
                (None, Some(uuid)) => {
                    sqlx::query(
                        r#"
                        UPDATE clips 
                        SET sort_order = sort_order + 1 
                        WHERE is_deleted = 0 AND folder_id IS NULL AND is_pinned = 0 AND uuid != ? AND sort_order >= ?
                        "#
                    )
                    .bind(uuid)
                    .bind(sort_order)
                    .execute(pool)
                    .await?;
                }
                (None, None) => {
                    sqlx::query(
                        r#"
                        UPDATE clips 
                        SET sort_order = sort_order + 1 
                        WHERE is_deleted = 0 AND folder_id IS NULL AND is_pinned = 0 AND sort_order >= ?
                        "#
                    )
                    .bind(sort_order)
                    .execute(pool)
                    .await?;
                }
            }
            Ok(sort_order)
        } else {
            let max_sort: Option<i64> = match folder_id {
                Some(fid) => {
                    sqlx::query_scalar(
                        r#"
                        SELECT MAX(sort_order) FROM clips 
                        WHERE is_deleted = 0 AND folder_id = ?
                        "#
                    )
                    .bind(fid)
                    .fetch_optional(pool)
                    .await?
                }
                None => {
                    sqlx::query_scalar(
                        r#"
                        SELECT MAX(sort_order) FROM clips 
                        WHERE is_deleted = 0 AND folder_id IS NULL
                        "#
                    )
                    .fetch_optional(pool)
                    .await?
                }
            };
            Ok(max_sort.unwrap_or(0) + 1)
        }
    }

    pub async fn load_list_clips_pool(
        pool: &SqlitePool,
        folder_id: Option<i64>,
    ) -> Result<Vec<ListClip>, sqlx::Error> {
        let rows: Vec<(String, bool, Option<i64>)> = match folder_id {
            Some(fid) => {
                sqlx::query_as(
                    r#"
                    SELECT uuid, is_pinned, pinned_slot FROM clips
                    WHERE is_deleted = 0 AND folder_id = ?
                    ORDER BY sort_order ASC, created_at DESC
                    "#,
                )
                .bind(fid)
                .fetch_all(pool)
                .await?
            }
            None => {
                sqlx::query_as(
                    r#"
                    SELECT uuid, is_pinned, pinned_slot FROM clips
                    WHERE is_deleted = 0 AND folder_id IS NULL
                    ORDER BY sort_order ASC, created_at DESC
                    "#,
                )
                .fetch_all(pool)
                .await?
            }
        };
        let is_main = folder_id.is_none();
        let min_slot = if is_main { 2 } else { 1 };
        Ok(rows
            .into_iter()
            .enumerate()
            .map(|(idx, (uuid, is_pinned, pinned_slot))| {
                let slot = if is_pinned {
                    pinned_slot.or_else(|| Some((idx as i64 + 1).max(min_slot)))
                } else {
                    None
                };
                ListClip {
                    uuid,
                    is_pinned,
                    pinned_slot: slot,
                }
            })
            .collect())
    }

    pub async fn load_list_clips(&self, folder_id: Option<i64>) -> Result<Vec<ListClip>, sqlx::Error> {
        Self::load_list_clips_pool(&self.pool, folder_id).await
    }

    pub async fn apply_list_order_pool(
        pool: &SqlitePool,
        uuids: &[String],
    ) -> Result<(), sqlx::Error> {
        let mut tx = pool.begin().await?;
        for (i, uuid) in uuids.iter().enumerate() {
            sqlx::query("UPDATE clips SET sort_order = ? WHERE uuid = ?")
                .bind(i as i64)
                .bind(uuid)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    pub async fn apply_list_order(&self, uuids: &[String]) -> Result<(), sqlx::Error> {
        Self::apply_list_order_pool(&self.pool, uuids).await
    }

    pub async fn reconcile_list_order(&self, folder_id: Option<i64>) -> Result<(), sqlx::Error> {
        Self::reconcile_list_order_pool(&self.pool, folder_id).await
    }

    pub async fn reconcile_list_order_pool(
        pool: &SqlitePool,
        folder_id: Option<i64>,
    ) -> Result<(), sqlx::Error> {
        let visual = Self::load_list_clips_pool(pool, folder_id).await?;
        let is_main = folder_id.is_none();
        let new_order = layout_clips(&visual, is_main);
        Self::apply_list_order_pool(pool, &new_order).await
    }

    /// Put an unpinned main-list clip in slot 1. Pinned clips keep their visual slots;
    /// other unpinned clips flow through the remaining holes. No-op for pinned or folder clips.
    pub async fn place_at_live_slot(&self, uuid: &str) -> Result<(), sqlx::Error> {
        let meta: Option<(bool, Option<i64>)> =
            sqlx::query_as("SELECT is_pinned, folder_id FROM clips WHERE uuid = ?")
                .bind(uuid)
                .fetch_optional(&self.pool)
                .await?;

        let Some((is_pinned, folder_id)) = meta else {
            return Ok(());
        };
        if is_pinned || folder_id.is_some() {
            return Ok(());
        }

        let visual = self.load_list_clips(None).await?;
        let new_order = parking_insert_live(&visual, uuid);
        self.apply_list_order(&new_order).await
    }

    /// Move a clip that just landed on the main list into a valid visual slot.
    /// Unpinned → live slot (flowing around pins). Pinned → slot 2 when possible.
    pub async fn place_in_main_list(&self, uuid: &str) -> Result<(), sqlx::Error> {
        let is_pinned: bool = sqlx::query_scalar("SELECT is_pinned FROM clips WHERE uuid = ?")
            .bind(uuid)
            .fetch_optional(&self.pool)
            .await?
            .unwrap_or(false);

        if !is_pinned {
            return self.place_at_live_slot(uuid).await;
        }

        // Pinned clip landing on main list: ensure pinned_slot >= 2 (slot 1 is reserved for live capture)
        sqlx::query("UPDATE clips SET pinned_slot = MAX(COALESCE(pinned_slot, 2), 2) WHERE uuid = ?")
            .bind(uuid)
            .execute(&self.pool)
            .await?;
        self.reconcile_list_order(None).await
    }

    pub async fn reorder_clip_visual(
        &self,
        clip_uuid: &str,
        target_uuid: &str,
        position: &str,
    ) -> Result<(), sqlx::Error> {
        let folder_id: Option<i64> =
            sqlx::query_scalar("SELECT folder_id FROM clips WHERE uuid = ?")
                .bind(clip_uuid)
                .fetch_one(&self.pool)
                .await?;

        let is_main = folder_id.is_none();
        let visual = self.load_list_clips(folder_id).await?;
        let clip_pinned = visual.iter().find(|c| c.uuid == clip_uuid).map(|c| c.is_pinned);
        let target_pinned = visual
            .iter()
            .find(|c| c.uuid == target_uuid)
            .map(|c| c.is_pinned);
        let (Some(clip_pinned), Some(target_pinned)) = (clip_pinned, target_pinned) else {
            return Ok(());
        };

        let before = position == "before";

        if clip_pinned {
            // Dragging a PINNED clip: user is explicitly moving its pinned anchor!
            let ids: Vec<String> = visual.iter().map(|c| c.uuid.clone()).collect();
            let new_order = move_item(&ids, clip_uuid, target_uuid, before);
            let new_idx = new_order.iter().position(|u| u == clip_uuid).unwrap_or(0);
            let new_slot = if is_main {
                (new_idx as i64 + 1).max(2)
            } else {
                (new_idx as i64 + 1).max(1)
            };
            sqlx::query("UPDATE clips SET pinned_slot = ? WHERE uuid = ?")
                .bind(new_slot)
                .bind(clip_uuid)
                .execute(&self.pool)
                .await?;
            self.reconcile_list_order(folder_id).await
        } else if target_pinned {
            // Dragging an UNPINNED clip onto a PINNED clip: forbidden / no-op
            Ok(())
        } else {
            // Dragging an UNPINNED clip around other unpinned clips
            let new_order = reorder_unpinned_in_holes(&visual, clip_uuid, target_uuid, before);
            self.apply_list_order(&new_order).await
        }
    }

    pub async fn move_clip_to_edge(&self, clip_uuid: &str, edge: &str) -> Result<(), sqlx::Error> {
        let folder_id: Option<i64> =
            sqlx::query_scalar("SELECT folder_id FROM clips WHERE uuid = ?")
                .bind(clip_uuid)
                .fetch_one(&self.pool)
                .await?;

        let is_main = folder_id.is_none();
        let visual = self.load_list_clips(folder_id).await?;
        let clip_pinned = visual
            .iter()
            .find(|c| c.uuid == clip_uuid)
            .map(|c| c.is_pinned)
            .unwrap_or(false);

        if clip_pinned {
            let new_slot = if edge == "top" {
                if is_main { 2 } else { 1 }
            } else {
                visual.len() as i64
            };
            sqlx::query("UPDATE clips SET pinned_slot = ? WHERE uuid = ?")
                .bind(new_slot)
                .bind(clip_uuid)
                .execute(&self.pool)
                .await?;
            self.reconcile_list_order(folder_id).await
        } else {
            if is_main && edge == "top" {
                return self.place_at_live_slot(clip_uuid).await;
            }
            let Some((target_uuid, before)) = edge_target(&visual, clip_uuid, edge, is_main) else {
                return Ok(());
            };
            let position = if before { "before" } else { "after" };
            self.reorder_clip_visual(clip_uuid, &target_uuid, position)
                .await
        }
    }

    pub async fn migrate(&self) -> Result<(), sqlx::Error> {
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS folders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                icon TEXT,
                color TEXT,
                is_system INTEGER DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS clips (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                uuid TEXT NOT NULL UNIQUE,
                clip_type TEXT NOT NULL,
                content BLOB NOT NULL,
                text_preview TEXT,
                content_hash TEXT NOT NULL,
                folder_id INTEGER REFERENCES folders(id),
                is_deleted INTEGER DEFAULT 0,
                is_thumbnail INTEGER NOT NULL DEFAULT 0,
                source_app TEXT,
                source_icon TEXT,
                metadata TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                last_accessed DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE INDEX IF NOT EXISTS idx_clips_hash ON clips(content_hash);
        "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE INDEX IF NOT EXISTS idx_clips_folder ON clips(folder_id);
        "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE INDEX IF NOT EXISTS idx_clips_created ON clips(created_at);
        "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE INDEX IF NOT EXISTS idx_clips_source_app ON clips(source_app);
        "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
        "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS ignored_apps (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                app_name TEXT NOT NULL UNIQUE
            )
        "#,
        )
        .execute(&self.pool)
        .await?;

        // Backward-compatible schema updates.
        add_column_if_missing(
            &self.pool,
            "ALTER TABLE clips ADD COLUMN is_thumbnail INTEGER NOT NULL DEFAULT 0",
        )
        .await?;

        add_column_if_missing(&self.pool, "ALTER TABLE folders ADD COLUMN icon TEXT").await?;

        add_column_if_missing(&self.pool, "ALTER TABLE folders ADD COLUMN color TEXT").await?;

        // Position zero is valid. Initialize the order only when upgrading a legacy schema.
        let mut order_migration = self.pool.begin().await?;
        if add_column_if_missing(
            &mut *order_migration,
            "ALTER TABLE clips ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0",
        )
        .await?
        {
            sqlx::query("UPDATE clips SET sort_order = id")
                .execute(&mut *order_migration)
                .await?;
        }
        order_migration.commit().await?;

        add_column_if_missing(
            &self.pool,
            "ALTER TABLE clips ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0",
        )
        .await?;

        add_column_if_missing(
            &self.pool,
            "ALTER TABLE clips ADD COLUMN pinned_at DATETIME",
        )
        .await?;

        add_column_if_missing(
            &self.pool,
            "ALTER TABLE clips ADD COLUMN pinned_slot INTEGER",
        )
        .await?;

        add_column_if_missing(
            &self.pool,
            "ALTER TABLE folders ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0",
        )
        .await?;

        // Backfill: assign sort_order based on current row id for existing folders
        sqlx::query(
            r#"
            UPDATE folders SET sort_order = id WHERE sort_order = 0
            "#,
        )
        .execute(&self.pool)
        .await?;

        // Backfill pinned_slot for existing pinned clips that don't have one
        let _ = sqlx::query(
            r#"
            UPDATE clips 
            SET pinned_slot = CASE 
                WHEN folder_id IS NULL THEN MAX(sort_order + 1, 2)
                ELSE MAX(sort_order + 1, 1)
            END
            WHERE is_pinned = 1 AND (pinned_slot IS NULL OR pinned_slot <= 0)
            "#,
        )
        .execute(&self.pool)
        .await;

        // Startup reconciliation to ensure contiguous sort_order
        let _ = Self::reconcile_list_order_pool(&self.pool, None).await;

        // Normalize any legacy RTF clips to text
        let _ = sqlx::query(
            r#"
            UPDATE clips SET clip_type = 'text' WHERE clip_type = 'rtf'
            "#,
        )
        .execute(&self.pool)
        .await;

        // Normalize any legacy HTML clips to code (HTML lives in the code category)
        let _ = sqlx::query(
            r#"
            UPDATE clips
            SET metadata = '{"format":"html","language":"html"}'
            WHERE clip_type = 'html' AND (metadata IS NULL OR metadata = '')
            "#,
        )
        .execute(&self.pool)
        .await;
        let _ = sqlx::query(
            r#"
            UPDATE clips SET clip_type = 'code' WHERE clip_type = 'html'
            "#,
        )
        .execute(&self.pool)
        .await;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS clip_images (
                clip_uuid TEXT PRIMARY KEY,
                full_content BLOB NOT NULL,
                file_path TEXT,
                file_size INTEGER,
                storage_kind TEXT NOT NULL DEFAULT 'db',
                mime_type TEXT NOT NULL DEFAULT 'image/png',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (clip_uuid) REFERENCES clips(uuid) ON DELETE CASCADE
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE INDEX IF NOT EXISTS idx_clip_images_storage ON clip_images(storage_kind);
            "#,
        )
        .execute(&self.pool)
        .await?;

        // Rich clipboard flavors (RTF/HTML) stored as an invisible side channel
        // for text clips, so re-pasting into rich targets restores formatting.
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS clip_rich (
                clip_uuid TEXT PRIMARY KEY,
                rtf BLOB,
                html BLOB,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (clip_uuid) REFERENCES clips(uuid) ON DELETE CASCADE
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        crate::progress::migrate(&self.pool).await?;

        Ok(())
    }

    /// Create localized samples only in an empty profile, or update exact,
    /// untouched legacy samples. User edits and unrelated history are preserved.
    #[cfg(test)]
    pub async fn initialize_sample_clips(&self, language: &str, hotkey: &str) -> Result<(), sqlx::Error> {
        let mut transaction = self.pool.begin().await?;
        Self::write_sample_clips(&mut transaction, language, hotkey, true).await?;
        transaction.commit().await
    }

    pub async fn upgrade_sample_clips(&self, language: &str, hotkey: &str) -> Result<(), sqlx::Error> {
        let mut transaction = self.pool.begin().await?;
        Self::write_sample_clips(&mut transaction, language, hotkey, false).await?;
        transaction.commit().await
    }

    pub(crate) async fn write_sample_clips(
        transaction: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
        language: &str,
        hotkey: &str,
        seed_if_empty: bool,
    ) -> Result<(), sqlx::Error> {
        use sha2::{Digest, Sha256};
        let samples = crate::sample_clips::clips(language, hotkey);
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM clips")
            .fetch_one(&mut **transaction).await?;
        if count == 0 && !seed_if_empty { return Ok(()); }

        for (idx, sample) in samples.iter().enumerate() {
            let hash = format!("{:x}", Sha256::digest(&sample.content));
            if count == 0 {
                sqlx::query(
                    "INSERT INTO clips (uuid, clip_type, content, text_preview, content_hash,
                     folder_id, is_deleted, is_thumbnail, source_app, source_icon, metadata,
                     sort_order, is_pinned, created_at, last_accessed)
                     VALUES (?, ?, ?, ?, ?, NULL, 0, 0, 'CyberPaste', NULL, ?, ?, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
                )
                .bind(uuid::Uuid::new_v4().to_string()).bind(sample.clip_type)
                .bind(&sample.content).bind(&sample.preview).bind(&hash)
                .bind(&sample.metadata).bind((idx + 1) as i64)
                .execute(&mut **transaction).await?;
            } else if sample.clip_type != "url" {
                let legacy_metadata = if sample.clip_type == "image" {
                    Some(r#"{"size_bytes":196608,"width":400,"height":240}"#)
                } else { None };
                let updated: Vec<String> = sqlx::query_scalar(
                    "UPDATE clips SET content = ?, text_preview = ?, content_hash = ?, metadata = ?,
                     source_app = 'CyberPaste', source_icon = NULL
                     WHERE clip_type = ? AND content_hash = ? AND source_app = ?
                     AND (metadata IS NULL OR metadata = ?) RETURNING uuid"
                )
                .bind(&sample.content).bind(&sample.preview).bind(&hash).bind(&sample.metadata)
                .bind(sample.clip_type).bind(&sample.legacy_hash).bind(&sample.legacy_source)
                .bind(legacy_metadata).fetch_all(&mut **transaction).await?;
                if sample.clip_type == "image" {
                    for clip_uuid in updated {
                        sqlx::query("DELETE FROM clip_images WHERE clip_uuid = ?")
                            .bind(clip_uuid).execute(&mut **transaction).await?;
                    }
                }
            }
        }
        Ok(())
    }

}

async fn add_column_if_missing<'e>(
    executor: impl sqlx::Executor<'e, Database = sqlx::Sqlite>,
    sql: &str,
) -> Result<bool, sqlx::Error> {
    match sqlx::query(sql).execute(executor).await {
        Ok(_) => Ok(true),
        Err(e) => {
            let msg = e.to_string().to_lowercase();
            if msg.contains("duplicate column name") {
                Ok(false)
            } else {
                Err(e)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lc(uuid: &str, is_pinned: bool) -> ListClip {
        ListClip {
            uuid: uuid.to_string(),
            is_pinned,
            pinned_slot: None,
        }
    }

    fn lcs(uuid: &str, is_pinned: bool, slot: Option<i64>) -> ListClip {
        ListClip {
            uuid: uuid.to_string(),
            is_pinned,
            pinned_slot: slot,
        }
    }

    #[tokio::test]
    async fn fresh_database_seeds_localized_sample_clips() {
        let path = std::env::temp_dir().join(format!("cyberpaste-seed-{}.db", uuid::Uuid::new_v4()));
        let db = Database::new(path.to_str().unwrap()).await;
        db.migrate().await.unwrap();

        db.initialize_sample_clips("en", "Ctrl+Shift+V").await.unwrap();

        let clip_types: Vec<String> =
            sqlx::query_scalar("SELECT clip_type FROM clips ORDER BY sort_order")
                .fetch_all(&db.pool)
                .await
                .unwrap();
        assert_eq!(clip_types, ["text", "image", "code", "url", "text"]);

        let sources: Vec<String> = sqlx::query_scalar("SELECT source_app FROM clips ORDER BY sort_order")
            .fetch_all(&db.pool).await.unwrap();
        assert_eq!(sources, vec!["CyberPaste"; 5]);

        let code_sample: String = sqlx::query_scalar(
            "SELECT CAST(content AS TEXT) FROM clips WHERE clip_type = 'code'",
        )
        .fetch_one(&db.pool)
        .await
        .unwrap();
        assert!(code_sample.contains("export interface ClipboardClip"));

        let seeded_content: Vec<String> =
            sqlx::query_scalar("SELECT CAST(content AS TEXT) FROM clips WHERE clip_type != 'image'")
                .fetch_all(&db.pool)
                .await
                .unwrap();
        assert!(seeded_content
            .iter()
            .any(|content| content.contains("Alt+P")));
        assert!(seeded_content
            .iter()
            .all(|content| !content.contains("Your data never leaves your device")));
        assert!(seeded_content
            .iter()
            .all(|content| !content.contains("analyze code locally")));
        db.pool.close().await;
    }

    #[tokio::test]
    async fn sample_language_is_chosen_before_seeding() {
        let path = std::env::temp_dir().join(format!("cyberpaste-samples-{}.db", uuid::Uuid::new_v4()));
        let db = Database::new(path.to_str().unwrap()).await;
        db.migrate().await.unwrap();
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM clips").fetch_one(&db.pool).await.unwrap();
        assert_eq!(count, 0);
        db.initialize_sample_clips("es", "Alt+V").await.unwrap();
        let welcome: String = sqlx::query_scalar("SELECT CAST(content AS TEXT) FROM clips WHERE sort_order = 1")
            .fetch_one(&db.pool).await.unwrap();
        assert!(welcome.starts_with("Te damos la bienvenida"));
        assert!(welcome.contains("Alt+V"));
        assert!(!welcome.contains("Welcome"));
        db.pool.close().await;
    }

    #[tokio::test]
    async fn legacy_samples_upgrade_but_user_edits_survive() {
        let path = std::env::temp_dir().join(format!("cyberpaste-samples-{}.db", uuid::Uuid::new_v4()));
        let db = Database::new(path.to_str().unwrap()).await;
        db.migrate().await.unwrap();
        let sample = crate::sample_clips::clips("es", "Alt+V").remove(1);
        sqlx::query("INSERT INTO clips (uuid, clip_type, content, content_hash, source_app, metadata) VALUES ('old-sample', 'image', x'', ?, 'Figma.exe', ?)")
            .bind(&sample.legacy_hash).bind(r#"{"size_bytes":196608,"width":400,"height":240}"#)
            .execute(&db.pool).await.unwrap();
        sqlx::query("INSERT INTO clips (uuid, clip_type, content, content_hash, source_app) VALUES ('edited-sample', 'text', 'My revised welcome', 'edited-hash', 'CyberPaste.exe')")
            .execute(&db.pool).await.unwrap();
        let link = crate::sample_clips::clips("es", "Alt+V").remove(3);
        sqlx::query("INSERT INTO clips (uuid, clip_type, content, content_hash, source_app) VALUES ('user-link', 'url', ?, ?, 'chrome.exe')")
            .bind(&link.content).bind(&link.legacy_hash).execute(&db.pool).await.unwrap();
        db.initialize_sample_clips("es", "Alt+V").await.unwrap();
        let image: Vec<u8> = sqlx::query_scalar("SELECT content FROM clips WHERE uuid = 'old-sample'")
            .fetch_one(&db.pool).await.unwrap();
        assert_eq!(image, crate::sample_clips::IMAGE);
        let sample_source: String = sqlx::query_scalar("SELECT source_app FROM clips WHERE uuid = 'old-sample'")
            .fetch_one(&db.pool).await.unwrap();
        assert_eq!(sample_source, "CyberPaste");
        let edited: String = sqlx::query_scalar("SELECT CAST(content AS TEXT) FROM clips WHERE uuid = 'edited-sample'")
            .fetch_one(&db.pool).await.unwrap();
        assert_eq!(edited, "My revised welcome");
        let edited_source: String = sqlx::query_scalar("SELECT source_app FROM clips WHERE uuid = 'edited-sample'")
            .fetch_one(&db.pool).await.unwrap();
        assert_eq!(edited_source, "CyberPaste.exe");
        let source: String = sqlx::query_scalar("SELECT source_app FROM clips WHERE uuid = 'user-link'")
            .fetch_one(&db.pool).await.unwrap();
        assert_eq!(source, "chrome.exe");
        db.pool.close().await;
    }

    #[tokio::test]
    async fn existing_clips_are_not_replaced_by_initial_samples() {
        let path = std::env::temp_dir().join(format!("cyberpaste-seed-{}.db", uuid::Uuid::new_v4()));
        let db = Database::new(path.to_str().unwrap()).await;
        db.migrate().await.unwrap();
        db.initialize_sample_clips("en", "Ctrl+Shift+V").await.unwrap();
        sqlx::query("DELETE FROM clips").execute(&db.pool).await.unwrap();
        sqlx::query(
            "INSERT INTO clips (uuid, clip_type, content, content_hash)
             VALUES ('user-clip', 'text', 'keep me', 'user-hash')",
        )
        .execute(&db.pool)
        .await
        .unwrap();
        db.pool.close().await;

        let reopened = Database::new(path.to_str().unwrap()).await;
        reopened.migrate().await.unwrap();
        reopened.initialize_sample_clips("es", "Ctrl+Shift+V").await.unwrap();
        let clips: Vec<(String, String)> =
            sqlx::query_as("SELECT uuid, CAST(content AS TEXT) FROM clips")
                .fetch_all(&reopened.pool)
                .await
                .unwrap();
        assert_eq!(clips, [("user-clip".to_string(), "keep me".to_string())]);
        reopened.pool.close().await;
    }

    #[tokio::test]
    async fn startup_preserves_the_clip_copied_to_the_live_slot() {
        let path = std::env::temp_dir().join(format!("cyberpaste-order-{}.db", uuid::Uuid::new_v4()));
        let db = Database::new(path.to_str().unwrap()).await;
        db.migrate().await.unwrap();

        // Simulate a database created before clip order was persisted.
        sqlx::query("ALTER TABLE clips DROP COLUMN sort_order")
            .execute(&db.pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO clips (uuid, clip_type, content, content_hash, created_at)
             VALUES ('white', 'image', x'', 'white', '2025-01-01'),
                    ('black', 'image', x'', 'black', '2025-01-02')",
        )
        .execute(&db.pool)
        .await
        .unwrap();

        db.migrate().await.unwrap();
        let legacy_order = db.load_list_clips(None).await.unwrap();
        let legacy_images = &legacy_order[legacy_order.len() - 2..];
        assert_eq!(legacy_images[0].uuid, "white");
        assert_eq!(legacy_images[1].uuid, "black");

        db.place_at_live_slot("black").await.unwrap();
        db.place_at_live_slot("white").await.unwrap();
        let before_restart = db.load_list_clips(None).await.unwrap();
        assert_eq!(before_restart[0].uuid, "white");
        assert_eq!(before_restart[1].uuid, "black");
        db.pool.close().await;

        let reopened = Database::new(path.to_str().unwrap()).await;
        reopened.migrate().await.unwrap();
        let after_restart = reopened.load_list_clips(None).await.unwrap();
        reopened.pool.close().await;
        drop(reopened);
        drop(db);

        // Allow Windows to release the temporary database before deleting it.
        let mut retries = 20;
        loop {
            match std::fs::remove_file(&path) {
                Err(error) if cfg!(windows) && error.raw_os_error() == Some(32) && retries > 0 => {
                    retries -= 1;
                    tokio::time::sleep(std::time::Duration::from_millis(25)).await;
                }
                result => {
                    result.unwrap();
                    break;
                }
            }
        }
        assert_eq!(after_restart, before_restart);
    }

    #[test]
    fn new_clip_flows_around_pinned_slots() {
        let visual = vec![
            lcs("A", false, None),
            lcs("B", true, Some(2)),
            lcs("C", false, None),
            lcs("D", true, Some(4)),
        ];
        assert_eq!(
            parking_insert_live(&visual, "F"),
            vec!["F", "B", "A", "D", "C"]
        );
    }

    #[test]
    fn bump_existing_unpinned_keeps_pins() {
        let visual = vec![
            lcs("A", false, None),
            lcs("B", true, Some(2)),
            lcs("C", false, None),
        ];
        assert_eq!(parking_insert_live(&visual, "C"), vec!["C", "B", "A"]);
        assert_eq!(parking_insert_live(&visual, "A"), vec!["A", "B", "C"]);
    }

    #[test]
    fn pinned_clip_stays_at_slot_10_when_clips_above_are_deleted() {
        // 15 clips: U1..U9, P10 (pinned at slot 10), U11..U15
        let mut visual = Vec::new();
        for i in 1..=9 {
            visual.push(lc(&format!("U{}", i), false));
        }
        visual.push(lcs("P10", true, Some(10)));
        for i in 11..=15 {
            visual.push(lc(&format!("U{}", i), false));
        }

        // Delete U3 -> remaining 14 clips
        visual.retain(|c| c.uuid != "U3");
        let order = layout_clips(&visual, true);
        assert_eq!(order.len(), 14);
        // P10 must still be at index 9 (slot 10)
        assert_eq!(order[9], "P10");
        // U9 shifted to index 7, and U11 moved up to index 8 (slot 9)
        assert_eq!(order[7], "U9");
        assert_eq!(order[8], "U11");
        assert_eq!(order[10], "U12");
    }

    #[test]
    fn accordion_shrinks_and_expands_back_to_slot_10() {
        // 10 clips: U1..U9, P10 (slot 10)
        let mut visual = Vec::new();
        for i in 1..=9 {
            visual.push(lc(&format!("U{}", i), false));
        }
        visual.push(lcs("P10", true, Some(10)));

        // Delete 2 clips -> total 8 clips left
        visual.retain(|c| c.uuid != "U2" && c.uuid != "U4");
        let order_8 = layout_clips(&visual, true);
        assert_eq!(order_8.len(), 8);
        // P10 moves to last available slot (index 7, slot 8)
        assert_eq!(order_8[7], "P10");

        // Now 2 new captures arrive -> total 10 clips
        let mut expanded = vec![
            lc("NEW_2", false),
            lc("NEW_1", false),
        ];
        expanded.extend(visual);
        let order_10 = layout_clips(&expanded, true);
        assert_eq!(order_10.len(), 10);
        // P10 expands back to index 9 (slot 10)!
        assert_eq!(order_10[9], "P10");
    }

    #[test]
    fn multiple_pins_stay_locked() {
        let mut visual = Vec::new();
        visual.push(lc("U1", false));
        visual.push(lc("U2", false));
        visual.push(lcs("P3", true, Some(3)));
        visual.push(lc("U4", false));
        visual.push(lc("U5", false));
        visual.push(lc("U6", false));
        visual.push(lcs("P7", true, Some(7)));
        visual.push(lc("U8", false));
        visual.push(lc("U9", false));
        visual.push(lc("U10", false));

        // Delete U1 (before P3)
        visual.retain(|c| c.uuid != "U1");
        let order = layout_clips(&visual, true);
        assert_eq!(order.len(), 9);
        // Both P3 (index 2) and P7 (index 6) stay locked
        assert_eq!(order[2], "P3");
        assert_eq!(order[6], "P7");
    }

    #[test]
    fn two_consecutive_pins_stay_locked_on_capture_and_delete() {
        // Main list with U1, P2 (pinned slot 2), P3 (pinned slot 3), U4, U5
        let mut visual = vec![
            lc("U1", false),
            lcs("P2", true, Some(2)),
            lcs("P3", true, Some(3)),
            lc("U4", false),
            lc("U5", false),
        ];

        // 1. Delete clip U1 (above the two pins)
        visual.retain(|c| c.uuid != "U1");
        let order_after_delete = layout_clips(&visual, true);
        assert_eq!(order_after_delete.len(), 4);
        // P2 must be at slot 2 (index 1), P3 must be at slot 3 (index 2)
        assert_eq!(order_after_delete[0], "U4"); // U4 flows into slot 1
        assert_eq!(order_after_delete[1], "P2"); // P2 locked at slot 2
        assert_eq!(order_after_delete[2], "P3"); // P3 locked at slot 3
        assert_eq!(order_after_delete[3], "U5"); // U5 at slot 4

        // 2. New capture arrives
        let visual_current = vec![
            lc("U4", false),
            lcs("P2", true, Some(2)),
            lcs("P3", true, Some(3)),
            lc("U5", false),
        ];
        let order_after_capture = parking_insert_live(&visual_current, "NEW");
        assert_eq!(order_after_capture.len(), 5);
        assert_eq!(order_after_capture[0], "NEW"); // Live at slot 1
        assert_eq!(order_after_capture[1], "P2");  // P2 locked at slot 2
        assert_eq!(order_after_capture[2], "P3");  // P3 locked at slot 3
        assert_eq!(order_after_capture[3], "U4");  // U4 flows into slot 4
        assert_eq!(order_after_capture[4], "U5");  // U5 flows into slot 5
    }

    #[test]
    fn main_list_slot_1_is_never_pinned() {
        let visual = vec![
            lcs("P1", true, Some(1)),
            lc("U2", false),
            lc("U3", false),
        ];
        let order = layout_clips(&visual, true);
        // On main list, slot 1 (index 0) is reserved for live capture, so P1 moves to index 1 (slot 2)
        assert_eq!(order[0], "U2");
        assert_eq!(order[1], "P1");
        assert_eq!(order[2], "U3");
    }

    #[test]
    fn reorder_unpinned_leaves_pinned_indices() {
        let visual = vec![
            lc("A", false),
            lc("B", true),
            lc("C", false),
            lc("D", false),
        ];
        assert_eq!(
            reorder_unpinned_in_holes(&visual, "D", "A", false),
            vec!["A", "B", "D", "C"]
        );
        assert_eq!(
            reorder_unpinned_in_holes(&visual, "C", "D", false),
            vec!["A", "B", "D", "C"]
        );
    }

    #[test]
    fn edge_target_unpinned_top_uses_live_slot_on_main_list() {
        let visual = vec![
            lc("A", false),
            lc("B", true),
            lc("C", false),
            lc("D", false),
        ];
        assert_eq!(
            edge_target(&visual, "D", "top", true),
            Some(("A".to_string(), true))
        );
        assert_eq!(edge_target(&visual, "A", "top", true), None);
        assert_eq!(
            edge_target(&visual, "C", "bottom", true),
            Some(("D".to_string(), false))
        );
        assert_eq!(edge_target(&visual, "D", "bottom", true), None);
    }

    #[test]
    fn edge_target_unpinned_top_uses_first_free_hole_when_live_pinned() {
        let visual = vec![
            lc("P", true),
            lc("A", false),
            lc("D", false),
        ];
        assert_eq!(
            edge_target(&visual, "D", "top", true),
            Some(("A".to_string(), true))
        );
        assert_eq!(edge_target(&visual, "A", "top", true), None);
    }

    #[test]
    fn edge_target_folder_uses_first_unpinned() {
        let visual = vec![
            lc("A", false),
            lc("B", true),
            lc("C", false),
            lc("D", false),
        ];
        assert_eq!(
            edge_target(&visual, "D", "top", false),
            Some(("A".to_string(), true))
        );
        assert_eq!(
            edge_target(&visual, "A", "bottom", false),
            Some(("D".to_string(), false))
        );
    }

    #[test]
    fn edge_target_pinned_uses_visual_ends() {
        let visual = vec![
            lc("A", false),
            lc("B", true),
            lc("C", false),
        ];
        assert_eq!(
            edge_target(&visual, "B", "top", true),
            Some(("A".to_string(), true))
        );
        assert_eq!(
            edge_target(&visual, "B", "bottom", true),
            Some(("C".to_string(), false))
        );
    }
}
