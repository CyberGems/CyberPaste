use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_clipboard_x::{
    read_text, start_listening, stop_listening, write_files, write_rtf, write_text,
};
use crate::clipboard::write_html;

use crate::ai::{self, AiAction, AiConfig};
use crate::database::Database;
use crate::models::{AppSettings, Clip, ClipboardItem, Folder, FolderItem, SourceAppItem};
use crate::settings_manager::SettingsManager;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use sqlx::{Row, SqlitePool};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::Arc;
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use std::sync::atomic::Ordering;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

/// Stable token for "the user cancelled the save dialog".
pub const EXPORT_CANCELLED_ERROR: &str = "export_cancelled";

/// Stable token for "the user cancelled the open dialog".
pub const IMPORT_CANCELLED_ERROR: &str = "import_cancelled";

/// Stable token for "this clip already exists in the folder".
///
/// The renderer matches this code and shows its own localized toast, so the
/// error is no longer an English/Spanish sentence that the UI had to sniff.
pub const DUPLICATE_CLIP_ERROR: &str = "duplicate_clip_in_folder";

/// Native clipboard read (avoids browser Clipboard API permission prompts).
#[tauri::command]
pub async fn read_clipboard_text() -> Result<String, String> {
    read_text().await.map_err(|e| e.to_string())
}

/// Native clipboard write (avoids browser Clipboard API permission prompts).
#[tauri::command]
pub async fn write_clipboard_text(text: String) -> Result<(), String> {
    let hash = {
        use sha2::{Digest, Sha256};
        let mut hasher = Sha256::new();
        hasher.update(text.as_bytes());
        format!("{:x}", hasher.finalize())
    };
    crate::clipboard::set_ignore_hash(hash);
    write_text(text).await.map_err(|e| e.to_string())
}

/// Pre-arms the clipboard monitor to ignore an upcoming self-write from frontend given a clip id.
#[tauri::command]
pub async fn arm_ignore_clip_by_id(
    id: String,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    let pool = &db.pool;
    if let Ok(Some(hash)) = sqlx::query_scalar::<_, String>("SELECT content_hash FROM clips WHERE uuid = ?")
        .bind(&id)
        .fetch_optional(pool)
        .await
    {
        crate::clipboard::set_ignore_hash(hash);
    }
    Ok(())
}

/// Write arbitrary text to the clipboard and trigger the standard auto-paste / window-hide workflow.
#[tauri::command]
pub async fn paste_text(
    text: String,
    app: AppHandle,
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let _guard = crate::clipboard::CLIPBOARD_SYNC.lock().await;

    let hash = {
        use sha2::{Digest, Sha256};
        let mut hasher = Sha256::new();
        hasher.update(text.as_bytes());
        format!("{:x}", hasher.finalize())
    };
    crate::clipboard::set_ignore_hash(hash);
    write_text(text.clone()).await.map_err(|e| e.to_string())?;

    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();
    let auto_paste = settings.auto_paste;
    let auto_inject = settings.auto_paste && settings.auto_inject_paste;

    if settings.pinned {
        if auto_paste || auto_inject {
            let our_hwnd = window.hwnd().ok().map(|h| h.0 as isize).unwrap_or(0);
            let target = crate::TARGET_FOREGROUND_HND
                .load(std::sync::atomic::Ordering::Relaxed) as isize;
            let target_hwnd = if target != 0 && target != our_hwnd {
                target
            } else {
                0
            };
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(80));
                if target_hwnd != 0 {
                    simulate_ctrl_v_with_target(target_hwnd);
                } else {
                    crate::clipboard::send_paste_input();
                }
            });
        }
    } else if auto_inject {
        let target_hwnd = crate::TARGET_FOREGROUND_HND
            .load(std::sync::atomic::Ordering::Relaxed) as isize;
        crate::animate_window_hide(
            &window,
            Some(Box::new(move || {
                std::thread::sleep(std::time::Duration::from_millis(50));
                simulate_ctrl_v_with_target(target_hwnd);
            })),
        );
    } else if auto_paste {
        crate::animate_window_hide(
            &window,
            Some(Box::new(move || {
                std::thread::sleep(std::time::Duration::from_millis(200));
                crate::clipboard::send_paste_input();
            })),
        );
    } else {
        crate::animate_window_hide(&window, None);
    }

    Ok(())
}

/// Copy a clip to the clipboard as plain text only (strips HTML/RTF formatting).
/// Does not auto-paste or hide the window — used for "copy as plain text" actions.
#[tauri::command]
pub async fn copy_clip_text(
    clip_id: String,
    app: AppHandle,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let clip: Option<Clip> = sqlx::query_as(r#"SELECT * FROM clips WHERE uuid = ?"#)
        .bind(&clip_id)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;

    match clip {
        Some(clip) => {
            let plain_text = match clip.clip_type.as_str() {
                "image" | "file" => return Err("Clip has no text content".to_string()),
                "rtf" => crate::clipboard::strip_rtf_tags(&String::from_utf8_lossy(&clip.content)),
                _ if clip_is_rich_html(&clip) => {
                    crate::clipboard::strip_html_tags(&String::from_utf8_lossy(&clip.content))
                }
                _ => String::from_utf8_lossy(&clip.content).to_string(),
            };

            // Synchronize clipboard access across the app
            let _guard = crate::clipboard::CLIPBOARD_SYNC.lock().await;

            if let Err(e) = stop_listening().await {
                log::error!("Failed to stop listener: {}", e);
            }

            crate::clipboard::set_ignore_hash(clip.content_hash.clone());

            let mut final_res = Ok(());
            let mut last_err = String::new();
            for i in 0..5 {
                match write_text(plain_text.clone()).await {
                    Ok(_) => {
                        last_err.clear();
                        break;
                    }
                    Err(e) => {
                        last_err = e.to_string();
                        log::warn!(
                            "Clipboard write (plain text) attempt {} failed: {}. Retrying...",
                            i + 1,
                            last_err
                        );
                        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                    }
                }
            }
            if !last_err.is_empty() {
                final_res = Err(format!("Failed to set clipboard text: {}", last_err));
            }

            let app_clone = app.clone();
            if let Err(e) = start_listening(app_clone).await {
                log::error!("Failed to restart listener: {}", e);
            }

            if final_res.is_ok() {
                crate::progress::record_event_for_app(
                    &app,
                    pool,
                    crate::progress::ProgressEvent::Copied,
                )
                .await;
            }

            final_res
        }
        None => Err("Clip not found".to_string()),
    }
}

#[tauri::command]
pub async fn ai_process_clip(
    app: AppHandle,
    clip_id: String,
    action: String,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<String, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    // 1. Get Clip
    let clip: Clip = sqlx::query_as(r#"SELECT * FROM clips WHERE uuid = ?"#)
        .bind(&clip_id)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?
        .ok_or("Clip not found")?;

    let text_content = if clip_is_rich_html(&clip) {
        crate::clipboard::strip_html_tags(&String::from_utf8_lossy(&clip.content))
    } else if clip.clip_type == "text" || clip.clip_type == "url" || clip.clip_type == "code" {
        String::from_utf8_lossy(&clip.content).to_string()
    } else if clip.clip_type == "rtf" {
        crate::clipboard::strip_rtf_tags(&String::from_utf8_lossy(&clip.content))
    } else {
        return Err("AI processing only supported for text content".to_string());
    };

    // 2. Get AI Config
    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();

    let stored_key = settings.ai_api_key.clone();
    let api_key = crate::secrets::resolve_api_key(&stored_key);
    let key_preview = if api_key.len() > 8 {
        format!(
            "{}...{}",
            &api_key[..4],
            &api_key[api_key.len() - 4..]
        )
    } else {
        "too_short".to_string()
    };
    log::info!(
        "AI Process: provider={}, model={}, base_url={}, key_preview={}",
        settings.ai_provider,
        settings.ai_model,
        settings.ai_base_url,
        key_preview
    );

    if api_key.is_empty() {
        return Err("AI API Key is missing in settings".to_string());
    }

    let config = AiConfig {
        provider: settings.ai_provider,
        api_key,
        model: settings.ai_model,
        base_url: if settings.ai_base_url.is_empty() {
            None
        } else {
            Some(settings.ai_base_url)
        },
    };

    let ai_action = match action.as_str() {
        "summarize" => AiAction::Summarize,
        "translate" => AiAction::Translate,
        "explain_code" => AiAction::ExplainCode,
        "fix_grammar" => AiAction::FixGrammar,
        _ => return Err("Invalid AI action".to_string()),
    };

    let custom_prompt = match ai_action {
        AiAction::Summarize => Some(settings.ai_prompt_summarize),
        AiAction::Translate => Some(settings.ai_prompt_translate),
        AiAction::ExplainCode => Some(settings.ai_prompt_explain_code),
        AiAction::FixGrammar => Some(settings.ai_prompt_fix_grammar),
    };

    // 3. Call AI
    let result = ai::process_text(&text_content, ai_action.clone(), &config, custom_prompt)
        .await
        .map_err(|e| e.to_string())?;

    // 4. Update Metadata
    let mut metadata: serde_json::Value = if let Some(meta_str) = &clip.metadata {
        serde_json::from_str(meta_str).unwrap_or(serde_json::json!({}))
    } else {
        serde_json::json!({})
    };

    let key = match ai_action {
        AiAction::Summarize => "ai_summary",
        AiAction::Translate => "ai_translation",
        AiAction::ExplainCode => "ai_explanation",
        AiAction::FixGrammar => "ai_grammar_fix",
    };

    metadata[key] = serde_json::json!(result);
    let new_metadata_str = metadata.to_string();

    sqlx::query("UPDATE clips SET metadata = ? WHERE uuid = ?")
        .bind(&new_metadata_str)
        .bind(&clip_id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    crate::progress::record_event_for_app(
        &app,
        pool,
        crate::progress::ProgressEvent::AiAction,
    )
    .await;

    Ok(result)
}

const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', b'\r', b'\n', 0x1a, b'\n'];

fn decode_legacy_base64_png(content: &[u8]) -> Option<Vec<u8>> {
    let text = std::str::from_utf8(content).ok()?.trim();
    if text.is_empty() {
        return None;
    }
    let decoded = BASE64.decode(text).ok()?;
    decoded.starts_with(&PNG_SIGNATURE).then_some(decoded)
}

fn repair_legacy_image_file(path: &str) -> Result<Option<usize>, String> {
    use std::io::Read;

    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut header = [0u8; 8];
    match file.read(&mut header) {
        Ok(8) if header == PNG_SIGNATURE => return Ok(None),
        Ok(_) => {}
        Err(e) => return Err(e.to_string()),
    }
    drop(file);

    let content = fs::read(path).map_err(|e| e.to_string())?;
    let Some(decoded) = decode_legacy_base64_png(&content) else {
        return Ok(None);
    };
    fs::write(path, &decoded).map_err(|e| e.to_string())?;
    Ok(Some(decoded.len()))
}

pub async fn repair_legacy_image_files(pool: &SqlitePool) -> Result<usize, String> {
    let images: Vec<(String, String)> = sqlx::query_as(
        r#"SELECT clip_uuid, file_path FROM clip_images WHERE storage_kind = 'file' AND file_path IS NOT NULL AND file_path != ''"#,
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    let mut repaired = 0usize;
    for (clip_uuid, file_path) in images {
        match repair_legacy_image_file(&file_path) {
            Ok(Some(file_size)) => {
                sqlx::query("UPDATE clip_images SET file_size = ? WHERE clip_uuid = ?")
                    .bind(file_size as i64)
                    .bind(&clip_uuid)
                    .execute(pool)
                    .await
                    .map_err(|e| e.to_string())?;
                repaired += 1;
                log::info!("Repaired legacy base64 image file for clip {}", clip_uuid);
            }
            Ok(None) => {}
            Err(e) => log::warn!("Failed to inspect image file {}: {}", file_path, e),
        }
    }
    Ok(repaired)
}

fn clip_to_list_item(clip: &Clip, image_path: Option<&str>, preview_only: bool) -> ClipboardItem {
    let bundled_image = crate::sample_clips::is_bundled_image(clip);
    let image_path = image_path.filter(|path| !path.is_empty() && !bundled_image);
    let content_str = if clip.clip_type == "image" {
        if bundled_image {
            crate::sample_clips::image_data_url()
        } else if let Some(path) = image_path {
            path.to_string()
        } else if clip.content.starts_with(&PNG_SIGNATURE) {
            format!("data:image/png;base64,{}", BASE64.encode(&clip.content))
        } else {
            String::from_utf8_lossy(&clip.content).to_string()
        }
    } else if preview_only {
        // Optimization: don't send full content for previews to save IPC/CPU
        String::new()
    } else {
        String::from_utf8_lossy(&clip.content).to_string()
    };

    let content_length = String::from_utf8_lossy(&clip.content).chars().count();

    ClipboardItem {
        id: clip.uuid.clone(),
        clip_type: clip.clip_type.clone(),
        content: content_str,
        preview: clip.text_preview.clone(),
        card_preview: (preview_only && matches!(clip.clip_type.as_str(), "text" | "code" | "url" | "rtf"))
            .then(|| crate::card_preview::text(&clip.content)),
        content_length,
        folder_id: clip.folder_id.map(|id| id.to_string()),
        created_at: clip.created_at.to_rfc3339(),
        source_app: clip.source_app.clone(),
        source_icon: clip.source_icon.clone(),
        metadata: clip.metadata.clone(),
        image_path: image_path.map(str::to_string),
        is_pinned: clip.is_pinned,
        pinned_slot: clip.pinned_slot,
    }
}

fn clip_to_detail_item(
    clip: &Clip,
    full_image_content: Option<&[u8]>,
    image_path: Option<String>,
) -> ClipboardItem {
    let image_content = full_image_content.unwrap_or(&clip.content);
    let content_str = if clip.clip_type == "image" {
        if image_content.starts_with(&PNG_SIGNATURE) {
            BASE64.encode(image_content)
        } else {
            String::from_utf8_lossy(image_content).to_string()
        }
    } else {
        String::from_utf8_lossy(&clip.content).to_string()
    };

    ClipboardItem {
        id: clip.uuid.clone(),
        clip_type: clip.clip_type.clone(),
        content: content_str,
        preview: clip.text_preview.clone(),
        card_preview: None,
        content_length: String::from_utf8_lossy(&clip.content).chars().count(),
        folder_id: clip.folder_id.map(|id| id.to_string()),
        created_at: clip.created_at.to_rfc3339(),
        source_app: clip.source_app.clone(),
        source_icon: clip.source_icon.clone(),
        metadata: clip.metadata.clone(),
        image_path,
        is_pinned: clip.is_pinned,
        pinned_slot: clip.pinned_slot,
    }
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct StorageUsage {
    pub database_bytes: u64,
    pub image_bytes: u64,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct StorageQuotaResult {
    pub deleted_count: usize,
    pub over_quota: bool,
}

fn file_size(path: &Path) -> u64 {
    fs::metadata(path).map(|metadata| metadata.len()).unwrap_or(0)
}

pub async fn measure_storage_usage(
    pool: &SqlitePool,
    database_path: &Path,
) -> Result<StorageUsage, String> {
    let mut database_bytes = file_size(database_path);
    if let Some(file_name) = database_path.file_name().and_then(|name| name.to_str()) {
        if let Some(parent) = database_path.parent() {
            database_bytes = database_bytes
                .saturating_add(file_size(&parent.join(format!("{file_name}-wal"))))
                .saturating_add(file_size(&parent.join(format!("{file_name}-shm"))));
        }
    }

    let paths: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT file_path FROM clip_images WHERE file_path IS NOT NULL AND file_path != ''",
    )
    .fetch_all(pool)
    .await
    .map_err(|error| error.to_string())?;
    let image_bytes = paths
        .into_iter()
        .collect::<HashSet<_>>()
        .into_iter()
        .map(|path| file_size(Path::new(&path)))
        .sum();

    Ok(StorageUsage {
        database_bytes,
        image_bytes,
        total_bytes: database_bytes.saturating_add(image_bytes),
    })
}

async fn delete_clip_image_file_by_uuid(pool: &SqlitePool, clip_uuid: &str) -> Result<(), String> {
    let file_path: Option<String> =
        sqlx::query_scalar(r#"SELECT file_path FROM clip_images WHERE clip_uuid = ?"#)
            .bind(clip_uuid)
            .fetch_optional(pool)
            .await
            .map_err(|e| e.to_string())?;

    if let Some(path) = file_path {
        if !path.is_empty() {
            let references: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM clip_images WHERE file_path = ? AND clip_uuid != ?",
            )
            .bind(&path)
            .bind(clip_uuid)
            .fetch_one(pool)
            .await
            .map_err(|error| error.to_string())?;
            if references == 0 {
                crate::clipboard::remove_full_image_file(&path);
            }
        }
    }

    Ok(())
}

async fn cleanup_orphan_clip_image_files(pool: &SqlitePool) -> Result<(), String> {
    let orphan_paths: Vec<Option<String>> = sqlx::query_scalar(
        r#"
        SELECT file_path FROM clip_images WHERE clip_uuid NOT IN (SELECT uuid FROM clips)
        UNION ALL
        SELECT file_path FROM clip_images WHERE clip_uuid IN (SELECT uuid FROM clips WHERE is_deleted = 1)
        "#,
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    for path in orphan_paths.into_iter().flatten() {
        if !path.is_empty() {
            let active_references: i64 = sqlx::query_scalar(
                r#"
                SELECT COUNT(*)
                FROM clip_images ci
                JOIN clips c ON c.uuid = ci.clip_uuid
                WHERE ci.file_path = ? AND c.is_deleted = 0
                "#,
            )
            .bind(&path)
            .fetch_one(pool)
            .await
            .unwrap_or(0);
            if active_references == 0 {
                crate::clipboard::remove_full_image_file(&path);
            }
        }
    }

    sqlx::query(r#"DELETE FROM clip_images WHERE clip_uuid NOT IN (SELECT uuid FROM clips) OR clip_uuid IN (SELECT uuid FROM clips WHERE is_deleted = 1)"#)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    Ok(())
}

/// Remove rich clipboard flavors (RTF/HTML) whose clip row no longer exists.
pub(crate) async fn cleanup_orphan_clip_rich(pool: &SqlitePool) -> Result<(), String> {
    sqlx::query(r#"DELETE FROM clip_rich WHERE clip_uuid NOT IN (SELECT uuid FROM clips)"#)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Temporary diagnostic: rich side channel totals + recent text clips.
#[tauri::command]
pub async fn debug_clip_rich_status(
    db: tauri::State<'_, Arc<Database>>,
) -> Result<serde_json::Value, String> {
    let pool = &db.pool;
    let totals: (i64, i64, i64) = sqlx::query_as(
        "SELECT COUNT(*),         COALESCE(SUM(rtf IS NOT NULL), 0),         COALESCE(SUM(html IS NOT NULL), 0) FROM clip_rich",
    )
    .fetch_one(pool)
    .await
    .map_err(|e| e.to_string())?;
    let rows: Vec<(String, Option<i64>, Option<i64>, String, String)> = sqlx::query_as(
        r#"
        SELECT c.uuid, length(r.rtf), length(r.html), c.clip_type,
               substr(c.text_preview, 1, 40)
        FROM clips c
        LEFT JOIN clip_rich r ON r.clip_uuid = c.uuid
        ORDER BY c.created_at DESC
        LIMIT 6
        "#,
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;
    let recent: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|(uuid, rtf, html, clip_type, preview)| {
            serde_json::json!({
                "uuid": uuid,
                "rtf_len": rtf,
                "html_len": html,
                "type": clip_type,
                "preview": preview,
            })
        })
        .collect();
    Ok(serde_json::json!({
        "clip_rich_rows": totals.0,
        "rows_with_rtf": totals.1,
        "rows_with_html": totals.2,
        "recent": recent,
    }))
}

/// Fetch the rich clipboard flavors (RTF/HTML) stored for a clip, if any.
async fn fetch_clip_rich(
    pool: &SqlitePool,
    clip_uuid: &str,
) -> (Option<String>, Option<String>) {
    let row: Option<(Option<Vec<u8>>, Option<Vec<u8>>)> = sqlx::query_as(
        "SELECT rtf, html FROM clip_rich WHERE clip_uuid = ?",
    )
    .bind(clip_uuid)
    .fetch_optional(pool)
    .await
    .unwrap_or(None);
    match row {
        Some((rtf, html)) => (
            html.map(|b| String::from_utf8_lossy(&b).to_string()),
            rtf.map(|b| String::from_utf8_lossy(&b).to_string()),
        ),
        None => (None, None),
    }
}

async fn hard_delete_clip(pool: &SqlitePool, clip_uuid: &str) -> Result<(), String> {
    delete_clip_image_file_by_uuid(pool, clip_uuid).await?;
    sqlx::query("DELETE FROM clip_images WHERE clip_uuid = ?")
        .bind(clip_uuid)
        .execute(pool)
        .await
        .map_err(|error| error.to_string())?;
    sqlx::query("DELETE FROM clip_rich WHERE clip_uuid = ?")
        .bind(clip_uuid)
        .execute(pool)
        .await
        .map_err(|error| error.to_string())?;
    sqlx::query("DELETE FROM clips WHERE uuid = ?")
        .bind(clip_uuid)
        .execute(pool)
        .await
        .map_err(|error| error.to_string())?;
    Ok(())
}

async fn compact_database(pool: &SqlitePool) -> Result<(), String> {
    let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(pool)
        .await;
    sqlx::query("VACUUM")
        .execute(pool)
        .await
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub async fn prune_history(pool: &SqlitePool, max_items: i64) -> Result<usize, String> {
    // Cap the visible main list. Pinned clips are never deleted, but they count
    // toward max_items so the history the user sees cannot grow past the limit.
    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM clips WHERE folder_id IS NULL AND is_deleted = 0",
    )
    .fetch_one(pool)
    .await
    .map_err(|e| e.to_string())?;

    let mut deleted = 0usize;
    if total > max_items {
        let to_delete = total - max_items;
        let uuids: Vec<String> = sqlx::query_scalar(
            "SELECT uuid FROM clips WHERE folder_id IS NULL AND is_deleted = 0 AND is_pinned = 0 ORDER BY created_at ASC LIMIT ?",
        )
        .bind(to_delete)
        .fetch_all(pool)
        .await
        .map_err(|e| e.to_string())?;

        for uuid in &uuids {
            let _ = delete_clip_image_file_by_uuid(pool, uuid).await;
        }

        if !uuids.is_empty() {
            let placeholders = uuids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
            let del_images_sql = format!("DELETE FROM clip_images WHERE clip_uuid IN ({})", placeholders);
            let mut q = sqlx::query(&del_images_sql);
            for uuid in &uuids {
                q = q.bind(uuid);
            }
            let _ = q.execute(pool).await;

            let del_clips_sql = format!("DELETE FROM clips WHERE uuid IN ({})", placeholders);
            let mut q2 = sqlx::query(&del_clips_sql);
            for uuid in &uuids {
                q2 = q2.bind(uuid);
            }
            q2.execute(pool).await.map_err(|e| e.to_string())?;
            deleted = uuids.len();
            log::info!(
                "prune_history: main list {} > max {}, deleted {} oldest unpinned",
                total,
                max_items,
                deleted
            );
            let _ = crate::database::Database::reconcile_list_order_pool(pool, None).await;
        }
    }
    let _ = cleanup_orphan_clip_image_files(pool).await;
    let _ = cleanup_orphan_clip_rich(pool).await;
    Ok(deleted)
}

pub async fn prune_expired_history(pool: &SqlitePool, days: i64) -> Result<usize, String> {
    if days <= 0 {
        return Ok(0);
    }

    let uuids: Vec<String> = sqlx::query_scalar(
        r#"
        SELECT uuid FROM clips
        WHERE folder_id IS NULL
          AND is_pinned = 0
          AND datetime(created_at) < datetime('now', '-' || ? || ' days')
        ORDER BY created_at ASC
        "#,
    )
    .bind(days)
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    let mut deleted = 0usize;
    if !uuids.is_empty() {
        for uuid in &uuids {
            let _ = delete_clip_image_file_by_uuid(pool, uuid).await;
        }

        let placeholders = uuids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
        let del_images_sql = format!("DELETE FROM clip_images WHERE clip_uuid IN ({})", placeholders);
        let mut q = sqlx::query(&del_images_sql);
        for uuid in &uuids {
            q = q.bind(uuid);
        }
        let _ = q.execute(pool).await;

        let del_clips_sql = format!("DELETE FROM clips WHERE uuid IN ({})", placeholders);
        let mut q2 = sqlx::query(&del_clips_sql);
        for uuid in &uuids {
            q2 = q2.bind(uuid);
        }
        q2.execute(pool).await.map_err(|e| e.to_string())?;
        deleted = uuids.len();
        log::info!(
            "prune_expired_history: auto-deleted {} unpinned clips older than {} days",
            deleted,
            days
        );
        let _ = crate::database::Database::reconcile_list_order_pool(pool, None).await;
        let _ = cleanup_orphan_clip_image_files(pool).await;
        let _ = cleanup_orphan_clip_rich(pool).await;
    }
    Ok(deleted)
}

pub async fn enforce_storage_quota(
    pool: &SqlitePool,
    database_path: &Path,
    configured_quota: i64,
) -> Result<StorageQuotaResult, String> {
    let quota_bytes =
        crate::content_limits::normalize_storage_quota_bytes(configured_quota) as u64;
    enforce_storage_quota_at(pool, database_path, quota_bytes).await
}

async fn enforce_storage_quota_at(
    pool: &SqlitePool,
    database_path: &Path,
    quota_bytes: u64,
) -> Result<StorageQuotaResult, String> {
    let mut usage = measure_storage_usage(pool, database_path).await?;
    let mut deleted_count = 0usize;

    let soft_deleted: Vec<String> = sqlx::query_scalar(
        "SELECT uuid FROM clips WHERE is_deleted = 1 ORDER BY created_at ASC",
    )
    .fetch_all(pool)
    .await
    .map_err(|error| error.to_string())?;

    for uuid in soft_deleted {
        if usage.total_bytes <= quota_bytes {
            break;
        }
        let before = usage.clone();
        hard_delete_clip(pool, &uuid).await?;
        deleted_count += 1;
        let _ = cleanup_orphan_clip_image_files(pool).await;
        let _ = cleanup_orphan_clip_rich(pool).await;
        usage = measure_storage_usage(pool, database_path).await?;
        if usage.total_bytes >= before.total_bytes {
            let _ = compact_database(pool).await;
            usage = measure_storage_usage(pool, database_path).await?;
        }
    }

    if usage.total_bytes > quota_bytes {
        let candidates: Vec<String> = sqlx::query_scalar(
            r#"
            SELECT uuid
            FROM clips
            WHERE folder_id IS NULL AND is_deleted = 0 AND is_pinned = 0
            ORDER BY created_at ASC
            "#,
        )
        .fetch_all(pool)
        .await
        .map_err(|error| error.to_string())?;

        for uuid in candidates {
            if usage.total_bytes <= quota_bytes {
                break;
            }
            let before = usage.clone();
            hard_delete_clip(pool, &uuid).await?;
            deleted_count += 1;
            let _ = cleanup_orphan_clip_image_files(pool).await;
            let _ = cleanup_orphan_clip_rich(pool).await;
            usage = measure_storage_usage(pool, database_path).await?;
            if usage.total_bytes >= before.total_bytes {
                let _ = compact_database(pool).await;
                usage = measure_storage_usage(pool, database_path).await?;
            }
        }
    }

    Ok(StorageQuotaResult {
        deleted_count,
        over_quota: usage.total_bytes > quota_bytes,
    })
}

pub async fn enforce_storage_policy(
    app: AppHandle,
    database: Arc<Database>,
    settings: AppSettings,
) -> Result<usize, String> {
    let mut deleted_count = 0usize;
    if settings.auto_delete_days > 0 {
        deleted_count += prune_expired_history(&database.pool, settings.auto_delete_days).await?;
    }
    if settings.max_items > 0 {
        deleted_count += prune_history(&database.pool, settings.max_items).await?;
    }

    let quota_result = enforce_storage_quota(
        &database.pool,
        &database.path,
        settings.storage_quota_bytes,
    )
    .await?;
    deleted_count += quota_result.deleted_count;

    if deleted_count > 0 || quota_result.over_quota {
        let _ = app.emit("clipboard-change", ());
    }

    if quota_result.deleted_count > 0 || quota_result.over_quota {
        let quota_bytes =
            crate::content_limits::normalize_storage_quota_bytes(settings.storage_quota_bytes)
                as usize;
        let _ = show_storage_quota_toast(
            app,
            quota_result.deleted_count,
            quota_bytes,
            quota_result.over_quota,
        )
        .await;
    }

    Ok(deleted_count)
}

pub async fn migrate_images_to_files(pool: &SqlitePool) -> Result<(), String> {
    log::info!("Checking for legacy images to migrate...");

    // 1. Migrate legacy clips (content in 'clips' table)
    let legacy_clips: Vec<(String, Vec<u8>)> = sqlx::query_as(
        r#"SELECT uuid, content FROM clips WHERE clip_type = 'image' AND length(content) > 0 AND content_hash != ?"#,
    )
    .bind(crate::sample_clips::image_hash())
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    if !legacy_clips.is_empty() {
        log::info!(
            "Migrating {} legacy image clips to files...",
            legacy_clips.len()
        );
        for (uuid, full_bytes) in legacy_clips {
            let full_bytes = decode_legacy_base64_png(&full_bytes).unwrap_or(full_bytes);
            match crate::clipboard::persist_full_image_file(&uuid, &full_bytes) {
                Ok(file_path) => {
                    let _ = sqlx::query(
                        r#"
                        INSERT OR REPLACE INTO clip_images (clip_uuid, full_content, file_path, file_size, storage_kind, mime_type, created_at)
                        VALUES (?, x'', ?, ?, 'file', 'image/png', CURRENT_TIMESTAMP)
                        "#,
                    )
                    .bind(&uuid)
                    .bind(&file_path)
                    .bind(full_bytes.len() as i64)
                    .execute(pool)
                    .await;

                    let _ = sqlx::query(
                        r#"UPDATE clips SET content = x'', is_thumbnail = 0 WHERE uuid = ?"#,
                    )
                    .bind(&uuid)
                    .execute(pool)
                    .await;
                }
                Err(e) => {
                    log::error!("Failed to migrate legacy clip {}: {}", uuid, e);
                }
            }
        }
    }

    // 2. Migrate DB-stored images in 'clip_images'
    let db_images: Vec<(String, Vec<u8>)> = sqlx::query_as(
        r#"SELECT clip_uuid, full_content FROM clip_images WHERE storage_kind = 'db' AND length(full_content) > 0"#,
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    if !db_images.is_empty() {
        log::info!("Migrating {} DB-stored images to files...", db_images.len());
        for (uuid, content) in db_images {
            let content = decode_legacy_base64_png(&content).unwrap_or(content);
            match crate::clipboard::persist_full_image_file(&uuid, &content) {
                Ok(file_path) => {
                    let _ = sqlx::query(
                        r#"
                        UPDATE clip_images
                        SET full_content = x'', file_path = ?, storage_kind = 'file'
                        WHERE clip_uuid = ?
                        "#,
                    )
                    .bind(&file_path)
                    .bind(&uuid)
                    .execute(pool)
                    .await;
                }
                Err(e) => {
                    log::error!("Failed to migrate DB image for clip {}: {}", uuid, e);
                }
            }
        }
    }

    log::info!("Background image migration process finished.");
    Ok(())
}

async fn load_full_image_content(pool: &SqlitePool, clip: &mut Clip) -> Result<Vec<u8>, String> {
    if clip.clip_type != "image" {
        return Err("Clip is not an image".to_string());
    }
    if crate::sample_clips::is_bundled_image(clip) {
        return Ok(crate::sample_clips::IMAGE.to_vec());
    }

    // 1. Try fetching from file path in DB
    let file_path: Option<String> =
        sqlx::query_scalar(r#"SELECT file_path FROM clip_images WHERE clip_uuid = ?"#)
            .bind(&clip.uuid)
            .fetch_optional(pool)
            .await
            .map_err(|e| e.to_string())?;

    if let Some(path) = file_path {
        if !path.is_empty() {
            // If file exists, return it
            if let Ok(bytes) = crate::clipboard::read_full_image_file(&path) {
                return Ok(bytes);
            }
            // If file missing, try fallbacks below
            log::warn!("Image file missing at {}, checking DB backups...", path);
        }
    }

    // 2. Try DB blob (migration not done or failed)
    let full_content: Option<Vec<u8>> =
        sqlx::query_scalar(r#"SELECT full_content FROM clip_images WHERE clip_uuid = ?"#)
            .bind(&clip.uuid)
            .fetch_optional(pool)
            .await
            .map_err(|e| e.to_string())?;

    if let Some(content) = full_content {
        if !content.is_empty() {
            return Ok(content);
        }
    }

    // 3. Legacy content in clips table
    if !clip.content.is_empty() {
        return Ok(clip.content.clone());
    }

    Err("Image content missing".to_string())
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ClipTypeFilter {
    All,
    Text,
    Code,
    Image,
    Url,
    File,
}

/// Types matched by the filter. HTML lives inside the code category, stored
/// as `code` clips with `{"format":"html"}` metadata.
fn type_matches_filter(filter: &Option<ClipTypeFilter>) -> Vec<&'static str> {
    match filter {
        None | Some(ClipTypeFilter::All) => Vec::new(),
        Some(ClipTypeFilter::Text) => vec!["text"],
        Some(ClipTypeFilter::Code) => vec!["code"],
        Some(ClipTypeFilter::Image) => vec!["image"],
        Some(ClipTypeFilter::Url) => vec!["url"],
        Some(ClipTypeFilter::File) => vec!["file"],
    }
}

/// Visual order is `sort_order` in both the main list and folders.
/// Pinned clips keep their slots; new items flow through unpinned holes.
fn clips_order_by_clause() -> &'static str {
    "ORDER BY sort_order ASC, created_at DESC"
}

#[tauri::command]
pub async fn get_clips(
    filter_id: Option<String>,
    limit: i64,
    offset: i64,
    preview_only: Option<bool>,
    type_filter: Option<ClipTypeFilter>,
    app_filter: Option<String>,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<Vec<ClipboardItem>, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;
    let preview_only = preview_only.unwrap_or(false);
    let started = Instant::now();

    log::info!(
        "get_clips called with filter_id: {:?}, preview_only: {}, type_filter: {:?}, app_filter: {:?}",
        filter_id,
        preview_only,
        type_filter.as_ref().map(|_| "set"),
        app_filter
    );

    let type_clause = type_matches_filter(&type_filter);
    let has_type_filter = !type_clause.is_empty();
    let in_placeholders = if has_type_filter {
        format!(
            "AND clip_type IN ({})",
            type_clause.iter().map(|_| "?").collect::<Vec<_>>().join(",")
        )
    } else {
        String::new()
    };

    let app_filter_clean = app_filter.as_deref().map(|s| s.trim()).filter(|s| !s.is_empty());
    let is_unknown_app = app_filter_clean.map(|s| s == "__unknown__" || s.eq_ignore_ascii_case("unknown")).unwrap_or(false);
    let app_clause = if is_unknown_app {
        "AND (source_app IS NULL OR TRIM(source_app) = '')"
    } else if app_filter_clean.is_some() {
        "AND (source_app = ? OR source_app LIKE ? ESCAPE '\\')"
    } else {
        ""
    };

    let sql_started = Instant::now();
    let clips: Vec<Clip> = match filter_id.as_deref() {
        Some(id) => {
            let folder_id_num = id.parse::<i64>().ok();
            if let Some(numeric_id) = folder_id_num {
                log::info!("Querying for folder_id: {}", numeric_id);
                let sql = format!(
                    r#"
                    SELECT * FROM clips WHERE is_deleted = 0 AND folder_id = ? {} {}
                    {} LIMIT ? OFFSET ?
                "#,
                    in_placeholders,
                    app_clause,
                    clips_order_by_clause()
                );
                let mut q = sqlx::query_as(&sql).bind(numeric_id);
                for t in &type_clause {
                    q = q.bind(t);
                }
                if is_unknown_app {
                    // No binds for IS NULL
                } else if let Some(app) = app_filter_clean {
                    let escaped_app = app.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_");
                    let app_pattern = format!("%{}%", escaped_app);
                    q = q.bind(app).bind(app_pattern);
                }
                q.bind(limit)
                    .bind(offset)
                    .fetch_all(pool)
                    .await
                    .map_err(|e| e.to_string())?
            } else {
                log::info!("Unknown folder_id, returning empty");
                Vec::new()
            }
        }
        None => {
            log::info!("Querying for items, offset: {}, limit: {}", offset, limit);
            let sql = format!(
                r#"
                SELECT * FROM clips WHERE is_deleted = 0 AND folder_id IS NULL {} {}
                {} LIMIT ? OFFSET ?
            "#,
                in_placeholders,
                app_clause,
                clips_order_by_clause()
            );
            let mut q = sqlx::query_as(&sql);
            for t in &type_clause {
                q = q.bind(t);
            }
            if is_unknown_app {
                // No binds for IS NULL
            } else if let Some(app) = app_filter_clean {
                let escaped_app = app.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_");
                let app_pattern = format!("%{}%", escaped_app);
                q = q.bind(app).bind(app_pattern);
            }
            q.bind(limit)
                .bind(offset)
                .fetch_all(pool)
                .await
                .map_err(|e| e.to_string())?
        }
    };
    let sql_ms = sql_started.elapsed().as_millis();

    log::info!("DB: Found {} clips", clips.len());

    // Batch fetch image paths
    let mut image_path_map: HashMap<String, String> = HashMap::new();
    let image_uuids: Vec<String> = clips
        .iter()
        .filter(|c| c.clip_type == "image")
        .map(|c| c.uuid.clone())
        .collect();

    if !image_uuids.is_empty() {
        // Construct query: SELECT clip_uuid, file_path FROM clip_images WHERE clip_uuid IN (?, ?, ...)
        let placeholders: Vec<String> = image_uuids.iter().map(|_| "?".to_string()).collect();
        let query = format!(
            "SELECT clip_uuid, file_path FROM clip_images WHERE clip_uuid IN ({})",
            placeholders.join(",")
        );

        let mut query_builder = sqlx::query_as::<_, (String, Option<String>)>(&query);
        for uuid in &image_uuids {
            query_builder = query_builder.bind(uuid);
        }

        let results = query_builder
            .fetch_all(pool)
            .await
            .map_err(|e| e.to_string())?;
        for (uuid, path) in results {
            if let Some(p) = path {
                if !p.is_empty() {
                    image_path_map.insert(uuid, p);
                }
            }
        }
    }

    let image_rows = image_uuids.len();
    let raw_bytes: usize = clips.iter().map(|clip| clip.content.len()).sum();
    let map_started = Instant::now();
    let items: Vec<ClipboardItem> = clips
        .iter()
        .enumerate()
        .map(|(idx, clip)| {
            let item = clip_to_list_item(
                clip,
                image_path_map.get(&clip.uuid).map(|s| s.as_str()),
                preview_only,
            );
            // Only log first 10 clips to reduce noise
            if idx < 10 {
                log::trace!(
                    "{} Clip {}: type='{}', content_len={}",
                    idx,
                    clip.uuid,
                    clip.clip_type,
                    item.content.len()
                );
            }
            item
        })
        .collect();

    let map_ms = map_started.elapsed().as_millis();
    let total_ms = started.elapsed().as_millis();
    log::debug!(
        "[perf][get_clips] sql_ms={} map_ms={} total_ms={} rows={} images={} raw_bytes={} preview_only={} filter_id={:?} offset={} limit={}",
        sql_ms,
        map_ms,
        total_ms,
        clips.len(),
        image_rows,
        raw_bytes,
        preview_only,
        filter_id,
        offset,
        limit
    );

    Ok(items)
}

#[tauri::command]
pub async fn get_clip(
    clip_id: String,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<ClipboardItem, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let clip: Option<Clip> = sqlx::query_as(r#"SELECT * FROM clips WHERE uuid = ?"#)
        .bind(&clip_id)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;

    match clip {
        Some(mut clip) => {
            if clip.clip_type == "image" {
                let mut file_path: Option<String> =
                    sqlx::query_scalar(r#"SELECT file_path FROM clip_images WHERE clip_uuid = ?"#)
                        .bind(&clip.uuid)
                        .fetch_optional(pool)
                        .await
                        .map_err(|e| e.to_string())?;

                let full = load_full_image_content(pool, &mut clip).await.ok();

                let file_missing = match &file_path {
                    Some(p) => p.is_empty() || !std::path::Path::new(p).exists(),
                    None => true,
                };

                // JIT Migration: If no file path exists or file is missing from disk, persist it now
                if file_missing && full.is_some() {
                    if let Some(bytes) = &full {
                        if let Ok(path) = crate::clipboard::persist_full_image_file(&clip.uuid, bytes) {
                            let _ = sqlx::query("UPDATE clip_images SET file_path = ?, storage_kind = 'file' WHERE clip_uuid = ?")
                                .bind(&path)
                                .bind(&clip.uuid)
                                .execute(pool)
                                .await;
                            file_path = Some(path);
                        }
                    }
                }

                Ok(clip_to_detail_item(&clip, full.as_deref(), file_path))
            } else {
                Ok(clip_to_detail_item(&clip, None, None))
            }
        }
        None => Err("Clip not found".to_string()),
    }
}

// TODO(cybergems) get_clip is same as get_clip_detail???
#[tauri::command]
pub async fn get_clip_detail(
    id: String,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<ClipboardItem, String> {
    crate::app_lock::require_unlocked()?;
    get_clip(id, db).await
}

#[tauri::command]
pub async fn paste_clip(
    id: String,
    force_paste: Option<bool>,
    app: AppHandle,
    window: tauri::WebviewWindow,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let clip: Option<Clip> = sqlx::query_as(r#"SELECT * FROM clips WHERE uuid = ?"#)
        .bind(&id)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;

    match clip {
        Some(mut clip) => {
            // Synchronize clipboard access across the app
            let _guard = crate::clipboard::CLIPBOARD_SYNC.lock().await;

            let content_hash = clip.content_hash.clone();
            let uuid = clip.uuid.clone();

            // Stop monitor
            if let Err(e) = stop_listening().await {
                log::error!("Failed to stop listener: {}", e);
            }

            let mut final_res = Ok(());

            if clip.clip_type == "image" {
                crate::clipboard::set_ignore_hash(content_hash.clone());
                final_res = copy_history_image(pool, &mut clip).await;
            } else if clip.clip_type == "file" {
                let paths: Vec<String> = serde_json::from_slice(&clip.content).unwrap_or_default();
                crate::clipboard::set_ignore_hash(content_hash.clone());

                let mut last_err = String::new();
                for i in 0..5 {
                    match write_files(paths.clone()).await {
                        Ok(_) => {
                            last_err.clear();
                            break;
                        }
                        Err(e) => {
                            last_err = e.to_string();
                            log::warn!(
                                "Clipboard write (files) attempt {} failed: {}. Retrying...",
                                i + 1,
                                last_err
                            );
                            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                        }
                    }
                }
                if !last_err.is_empty() {
                    final_res = Err(format!("Failed to set clipboard files: {}", last_err));
                }
            } else if clip_is_rich_html(&clip) {
                let html_content = String::from_utf8_lossy(&clip.content).to_string();
                let plain_text = crate::clipboard::strip_html_tags(&html_content);
                crate::clipboard::set_ignore_hash(content_hash.clone());

                let mut last_err = String::new();
                for i in 0..5 {
                    match write_html(plain_text.clone(), html_content.clone()).await {
                        Ok(_) => {
                            last_err.clear();
                            break;
                        }
                        Err(e) => {
                            last_err = e.to_string();
                            log::warn!(
                                "Clipboard write (html) attempt {} failed: {}. Retrying...",
                                i + 1,
                                last_err
                            );
                            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                        }
                    }
                }
                if !last_err.is_empty() {
                    final_res = Err(format!("Failed to set clipboard html: {}", last_err));
                }
            } else if clip.clip_type == "rtf" {
                let rtf_content = String::from_utf8_lossy(&clip.content).to_string();
                let plain_text = crate::clipboard::strip_rtf_tags(&rtf_content);
                crate::clipboard::set_ignore_hash(content_hash.clone());

                let mut last_err = String::new();
                for i in 0..5 {
                    match write_rtf(plain_text.clone(), rtf_content.clone()).await {
                        Ok(_) => {
                            last_err.clear();
                            break;
                        }
                        Err(e) => {
                            last_err = e.to_string();
                            log::warn!(
                                "Clipboard write (rtf) attempt {} failed: {}. Retrying...",
                                i + 1,
                                last_err
                            );
                            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                        }
                    }
                }
                if !last_err.is_empty() {
                    final_res = Err(format!("Failed to set clipboard rtf: {}", last_err));
                }
            } else {
                let content_str = String::from_utf8_lossy(&clip.content).to_string();
                crate::clipboard::set_ignore_hash(content_hash.clone());

                let preserve_rich = app
                    .try_state::<Arc<SettingsManager>>()
                    .map(|manager| manager.get().preserve_rich_clipboard)
                    .unwrap_or(true);
                let (rich_html, rich_rtf) = if preserve_rich {
                    fetch_clip_rich(pool, &uuid).await
                } else {
                    (None, None)
                };
                log::debug!(
                    "CLIPBOARD: Rich flavors for write ({}): rtf={} html={} (setting={})",
                    uuid,
                    rich_rtf.is_some(),
                    rich_html.is_some(),
                    preserve_rich
                );

                let mut last_err = String::new();
                for i in 0..5 {
                    let attempt = if rich_html.is_some() || rich_rtf.is_some() {
                        crate::clipboard::write_rich(
                            content_str.clone(),
                            rich_html.clone(),
                            rich_rtf.clone(),
                        )
                        .await
                    } else {
                        write_text(content_str.clone()).await
                    };
                    match attempt {
                        Ok(_) => {
                            last_err.clear();
                            break;
                        }
                        Err(e) => {
                            last_err = e.to_string();
                            log::warn!(
                                "Clipboard write (text) attempt {} failed: {}. Retrying...",
                                i + 1,
                                last_err
                            );
                            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                        }
                    }
                }
                if !last_err.is_empty() {
                    final_res = Err(format!("Failed to set clipboard text: {}", last_err));
                }
            }

            // LRU bump: unpinned main-list clips go to the live slot; pinned/folder clips stay.
            let _ = sqlx::query(
                r#"
                UPDATE clips
                SET created_at = CASE WHEN is_pinned = 1 OR folder_id IS NOT NULL THEN created_at ELSE CURRENT_TIMESTAMP END
                WHERE uuid = ?
                "#,
            )
            .bind(&uuid)
            .execute(pool)
            .await;
            let _ = db.place_at_live_slot(&uuid).await;

            // If reset_view_on_paste is enabled and the clip is in a folder, copy it to the main clipboard
            let manager = app.state::<Arc<SettingsManager>>();
            let settings = manager.get();
            if settings.reset_view_on_paste && clip.folder_id.is_some() {
                let existing_history_uuid: Option<String> = sqlx::query_scalar(
                    "SELECT uuid FROM clips WHERE content_hash = ? AND folder_id IS NULL AND is_deleted = 0"
                )
                .bind(&content_hash)
                .fetch_optional(pool)
                .await
                .unwrap_or(None);

                if let Some(hist_uuid) = existing_history_uuid {
                    let _ = sqlx::query(
                        r#"
                        UPDATE clips
                        SET created_at = CASE WHEN is_pinned = 1 THEN created_at ELSE CURRENT_TIMESTAMP END
                        WHERE uuid = ?
                        "#,
                    )
                    .bind(&hist_uuid)
                    .execute(pool)
                    .await;
                    let _ = db.place_at_live_slot(&hist_uuid).await;
                } else {
                    let new_uuid = uuid::Uuid::new_v4().to_string();
                    let new_sort_order = sqlx::query_scalar::<_, i64>(
                        "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM clips WHERE is_deleted = 0 AND folder_id IS NULL",
                    )
                        .fetch_one(pool)
                        .await
                        .unwrap_or(0);

                    let _ = sqlx::query(
                        r#"
                        INSERT INTO clips (
                            uuid, clip_type, content, text_preview, content_hash, 
                            folder_id, is_deleted, is_thumbnail, source_app, 
                            source_icon, metadata, sort_order, created_at, last_accessed
                        )
                        VALUES (?, ?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                        "#
                    )
                    .bind(&new_uuid)
                    .bind(&clip.clip_type)
                    .bind(&clip.content)
                    .bind(&clip.text_preview)
                    .bind(&clip.content_hash)
                    .bind(clip.is_thumbnail)
                    .bind(&clip.source_app)
                    .bind(&clip.source_icon)
                    .bind(&clip.metadata)
                    .bind(new_sort_order)
                    .execute(pool)
                    .await;

                    let _ = db.place_at_live_slot(&new_uuid).await;

                    if clip.clip_type == "image" {
                        use sqlx::Row;
                        if let Ok(Some(r)) = sqlx::query(
                            "SELECT file_path, file_size, storage_kind, mime_type FROM clip_images WHERE clip_uuid = ?"
                        )
                        .bind(&uuid)
                        .fetch_optional(pool)
                        .await
                        {
                            let file_path: Option<String> = r.get(0);
                            let file_size: i64 = r.get(1);
                            let storage_kind: String = r.get(2);
                            let mime_type: String = r.get(3);
                            
                            let _ = sqlx::query(
                                r#"
                                INSERT OR REPLACE INTO clip_images (clip_uuid, full_content, file_path, file_size, storage_kind, mime_type, created_at)
                                VALUES (?, x'', ?, ?, ?, ?, CURRENT_TIMESTAMP)
                                "#
                            )
                            .bind(&new_uuid)
                            .bind(file_path)
                            .bind(file_size)
                            .bind(storage_kind)
                            .bind(mime_type)
                            .execute(pool)
                            .await;
                        }
                    }
                }
            }

            // Notify frontend to refresh list (standard trigger)
            let _ = app.emit("clipboard-change", ());
            let _ = window.emit("clipboard-change", ());

            // Restart monitor
            let app_clone = app.clone();
            if let Err(e) = start_listening(app_clone).await {
                log::error!("Failed to restart listener: {}", e);
            }

            if final_res.is_ok() {
                crate::progress::record_event_for_app(
                    &app,
                    pool,
                    crate::progress::ProgressEvent::Pasted,
                )
                .await;

                let content = if clip.clip_type == "image" {
                    "[Image]".to_string()
                } else if clip.clip_type == "file"
                    || clip.clip_type == "rtf"
                    || clip_is_rich_html(&clip)
                {
                    clip.text_preview.clone()
                } else {
                    String::from_utf8_lossy(&clip.content).to_string()
                };
                let _ = window.emit("clipboard-write", &content);

                // Check settings
                let manager = app.state::<Arc<SettingsManager>>();
                let settings = manager.get();
                let forced = force_paste.unwrap_or(false);
                let auto_paste = forced || settings.auto_paste;
                let auto_inject = auto_paste && (forced || settings.auto_inject_paste);
                log::info!(
                    "paste_clip: auto_paste={}, auto_inject={}, forced={}",
                    auto_paste,
                    auto_inject,
                    forced
                );

                if settings.pinned {
                    if auto_paste || auto_inject {
                        // If pinned and auto-paste/auto-inject is on, paste without hiding
                        let our_hwnd = window.hwnd().ok().map(|h| h.0 as isize).unwrap_or(0);
                        let target = crate::TARGET_FOREGROUND_HND
                            .load(std::sync::atomic::Ordering::Relaxed) as isize;
                        let target_hwnd = if target != 0 && target != our_hwnd {
                            target
                        } else {
                            0
                        };
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_millis(80));
                            if target_hwnd != 0 {
                                simulate_ctrl_v_with_target(target_hwnd);
                            } else {
                                crate::clipboard::send_paste_input();
                            }
                        });
                    }
                    // If pinned and not auto-pasting, just stay open (don't hide)
                } else if auto_inject {
                    // Capture target window before hiding
                    let target_hwnd = crate::TARGET_FOREGROUND_HND
                        .load(std::sync::atomic::Ordering::Relaxed)
                        as isize;
                    crate::animate_window_hide(
                        &window,
                        Some(Box::new(move || {
                            std::thread::sleep(std::time::Duration::from_millis(50));
                            simulate_ctrl_v_with_target(target_hwnd);
                        })),
                    );
                } else if auto_paste {
                    // Auto-Paste Logic (Normal - hide then paste)
                    crate::animate_window_hide(
                        &window,
                        Some(Box::new(move || {
                            std::thread::sleep(std::time::Duration::from_millis(200));
                            crate::clipboard::send_paste_input();
                        })),
                    );
                } else {
                    // Normal behavior (hide after selection)
                    crate::animate_window_hide(&window, None);
                }
            }
            final_res
        }
        None => Err("Clip not found".to_string()),
    }
}

async fn copy_history_image(pool: &SqlitePool, clip: &mut Clip) -> Result<(), String> {
    let full = load_full_image_content(pool, clip).await?;
    crate::clipboard::write_history_image(full).await
}

/// Copy a clip to the OS clipboard, bump it to the top of the main list (slot 1),
/// emit changes, play sound, and display the usual copy toast, WITHOUT closing/hiding any window.
#[tauri::command]
pub async fn copy_clip(
    clip_id: String,
    app: AppHandle,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    copy_clip_impl(clip_id, app, &db, false).await
}

// Drop synchronization already owns CLIPBOARD_SYNC and must preserve the new
// order, emit no intermediate refresh, and never open a desktop toast.
async fn copy_clip_impl(
    clip_id: String,
    app: AppHandle,
    db: &Database,
    drop_sync: bool,
) -> Result<(), String> {
    let pool = &db.pool;

    let clip: Option<Clip> = sqlx::query_as(r#"SELECT * FROM clips WHERE uuid = ?"#)
        .bind(&clip_id)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;

    match clip {
        Some(mut clip) => {
            // Synchronize clipboard access across the app
            let _guard = if drop_sync {
                None
            } else {
                Some(crate::clipboard::CLIPBOARD_SYNC.lock().await)
            };

            let content_hash = clip.content_hash.clone();
            let uuid = clip.uuid.clone();

            // Stop monitor
            if let Err(e) = stop_listening().await {
                log::error!("Failed to stop listener: {}", e);
            }

            crate::clipboard::set_ignore_hash(content_hash.clone());

            let mut final_res = Ok(());

            if clip.clip_type == "image" {
                final_res = copy_history_image(pool, &mut clip).await;
            } else if clip.clip_type == "file" {
                let paths: Vec<String> = serde_json::from_slice(&clip.content).unwrap_or_default();
                let mut last_err = String::new();
                for i in 0..5 {
                    match write_files(paths.clone()).await {
                        Ok(_) => {
                            last_err.clear();
                            break;
                        }
                        Err(e) => {
                            last_err = e.to_string();
                            log::warn!(
                                "Clipboard write (files) attempt {} failed: {}. Retrying...",
                                i + 1,
                                last_err
                            );
                            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                        }
                    }
                }
                if !last_err.is_empty() {
                    final_res = Err(format!("Failed to set clipboard files: {}", last_err));
                }
            } else if clip_is_rich_html(&clip) {
                let html_content = String::from_utf8_lossy(&clip.content).to_string();
                let plain_text = crate::clipboard::strip_html_tags(&html_content);
                let mut last_err = String::new();
                for i in 0..5 {
                    match write_html(plain_text.clone(), html_content.clone()).await {
                        Ok(_) => {
                            last_err.clear();
                            break;
                        }
                        Err(e) => {
                            last_err = e.to_string();
                            log::warn!(
                                "Clipboard write (html) attempt {} failed: {}. Retrying...",
                                i + 1,
                                last_err
                            );
                            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                        }
                    }
                }
                if !last_err.is_empty() {
                    final_res = Err(format!("Failed to set clipboard html: {}", last_err));
                }
            } else if clip.clip_type == "rtf" {
                let rtf_content = String::from_utf8_lossy(&clip.content).to_string();
                let plain_text = crate::clipboard::strip_rtf_tags(&rtf_content);
                let mut last_err = String::new();
                for i in 0..5 {
                    match write_rtf(plain_text.clone(), rtf_content.clone()).await {
                        Ok(_) => {
                            last_err.clear();
                            break;
                        }
                        Err(e) => {
                            last_err = e.to_string();
                            log::warn!(
                                "Clipboard write (rtf) attempt {} failed: {}. Retrying...",
                                i + 1,
                                last_err
                            );
                            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                        }
                    }
                }
                if !last_err.is_empty() {
                    final_res = Err(format!("Failed to set clipboard rtf: {}", last_err));
                }
            } else {
                let content_str = String::from_utf8_lossy(&clip.content).to_string();
                let preserve_rich = app
                    .try_state::<Arc<SettingsManager>>()
                    .map(|manager| manager.get().preserve_rich_clipboard)
                    .unwrap_or(true);
                let (rich_html, rich_rtf) = if preserve_rich {
                    fetch_clip_rich(pool, &uuid).await
                } else {
                    (None, None)
                };
                log::info!(
                    "CLIPBOARD: Rich flavors for write ({}): rtf={} html={} (setting={})",
                    uuid,
                    rich_rtf.is_some(),
                    rich_html.is_some(),
                    preserve_rich
                );

                let mut last_err = String::new();
                for i in 0..5 {
                    let attempt = if rich_html.is_some() || rich_rtf.is_some() {
                        crate::clipboard::write_rich(
                            content_str.clone(),
                            rich_html.clone(),
                            rich_rtf.clone(),
                        )
                        .await
                    } else {
                        write_text(content_str.clone()).await
                    };
                    match attempt {
                        Ok(_) => {
                            last_err.clear();
                            break;
                        }
                        Err(e) => {
                            last_err = e.to_string();
                            log::warn!(
                                "Clipboard write (text) attempt {} failed: {}. Retrying...",
                                i + 1,
                                last_err
                            );
                            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                        }
                    }
                }
                if !last_err.is_empty() {
                    final_res = Err(format!("Failed to set clipboard text: {}", last_err));
                }
            }

            // LRU bump: unpinned main-list clips go to the live slot (slot 1); pinned/folder clips stay
            let manager = app.state::<Arc<SettingsManager>>();
            let settings = manager.get();
            if !drop_sync && final_res.is_ok() {
                let _ = sqlx::query(
                    r#"
                    UPDATE clips
                    SET created_at = CASE WHEN is_pinned = 1 OR folder_id IS NOT NULL THEN created_at ELSE CURRENT_TIMESTAMP END
                    WHERE uuid = ?
                    "#,
                )
                .bind(&uuid)
                .execute(pool)
                .await;
                let _ = db.place_at_live_slot(&uuid).await;

                // If reset_view_on_paste is enabled and the clip is in a folder, copy it to the main clipboard
                if settings.reset_view_on_paste && clip.folder_id.is_some() {
                    let existing_history_uuid: Option<String> = sqlx::query_scalar(
                        "SELECT uuid FROM clips WHERE content_hash = ? AND folder_id IS NULL AND is_deleted = 0"
                    )
                    .bind(&content_hash)
                    .fetch_optional(pool)
                    .await
                    .unwrap_or(None);

                    if let Some(hist_uuid) = existing_history_uuid {
                        let _ = sqlx::query(
                            r#"
                            UPDATE clips
                            SET created_at = CASE WHEN is_pinned = 1 THEN created_at ELSE CURRENT_TIMESTAMP END
                            WHERE uuid = ?
                            "#,
                        )
                        .bind(&hist_uuid)
                        .execute(pool)
                        .await;
                        let _ = db.place_at_live_slot(&hist_uuid).await;
                    } else {
                        let new_uuid = uuid::Uuid::new_v4().to_string();
                        let new_sort_order = sqlx::query_scalar::<_, i64>(
                            "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM clips WHERE is_deleted = 0 AND folder_id IS NULL",
                        )
                            .fetch_one(pool)
                            .await
                            .unwrap_or(0);

                        let _ = sqlx::query(
                            r#"
                            INSERT INTO clips (
                                uuid, clip_type, content, text_preview, content_hash,
                                folder_id, is_deleted, is_thumbnail, source_app,
                                source_icon, metadata, sort_order, created_at, last_accessed
                            )
                            VALUES (?, ?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                            "#
                        )
                        .bind(&new_uuid)
                        .bind(&clip.clip_type)
                        .bind(&clip.content)
                        .bind(&clip.text_preview)
                        .bind(&clip.content_hash)
                        .bind(clip.is_thumbnail)
                        .bind(&clip.source_app)
                        .bind(&clip.source_icon)
                        .bind(&clip.metadata)
                        .bind(new_sort_order)
                        .execute(pool)
                        .await;

                        let _ = db.place_at_live_slot(&new_uuid).await;

                        if clip.clip_type == "image" {
                            if let Ok(Some(r)) = sqlx::query(
                                "SELECT file_path, file_size, storage_kind, mime_type FROM clip_images WHERE clip_uuid = ?"
                            )
                            .bind(&uuid)
                            .fetch_optional(pool)
                            .await
                            {
                                let file_path: Option<String> = r.get(0);
                                let file_size: i64 = r.get(1);
                                let storage_kind: String = r.get(2);
                                let mime_type: String = r.get(3);

                                let _ = sqlx::query(
                                    r#"
                                    INSERT OR REPLACE INTO clip_images (clip_uuid, full_content, file_path, file_size, storage_kind, mime_type, created_at)
                                    VALUES (?, x'', ?, ?, ?, ?, CURRENT_TIMESTAMP)
                                    "#
                                )
                                .bind(&new_uuid)
                                .bind(file_path)
                                .bind(file_size)
                                .bind(storage_kind)
                                .bind(mime_type)
                                .execute(pool)
                                .await;
                            }
                        }
                    }
                }
            }
            // Drop callers refresh only after success or rollback.
            if !drop_sync {
                let _ = app.emit("clipboard-change", ());
            }

            // Restart monitor
            let app_clone = app.clone();
            if let Err(e) = start_listening(app_clone).await {
                log::error!("Failed to restart listener: {}", e);
            }

            // Play clipboard sound if enabled
            if settings.clipboard_sound_enabled
                && !crate::quiet_hours::is_active(&settings)
                && !settings.notifications_paused()
            {
                let _ = play_clipboard_sound(settings.clipboard_sound_path.clone());
            }

            // Show standard copy toast notification
            if !drop_sync
                && final_res.is_ok()
                && settings.toast_enabled
                && !settings.notifications_paused()
            {
                let (image_b64, msg) = if clip.clip_type == "image" {
                    let full_bytes = load_full_image_content(pool, &mut clip).await.unwrap_or_default();
                    let thumb_b64 = if !full_bytes.is_empty() {
                        image::load_from_memory(&full_bytes).ok().and_then(|img| {
                            let thumb = img.thumbnail(128, 128);
                            let mut buf = Vec::new();
                            let encoder = image::codecs::png::PngEncoder::new(&mut buf);
                            use image::ImageEncoder;
                            encoder
                                .write_image(
                                    thumb.to_rgba8().as_raw(),
                                    thumb.width(),
                                    thumb.height(),
                                    image::ColorType::Rgba8,
                                )
                                .ok()?;
                            Some(BASE64.encode(&buf))
                        })
                    } else {
                        None
                    };
                    (thumb_b64, clip.text_preview.clone())
                } else {
                    (None, clip.text_preview.clone())
                };

                let _ = show_toast(
                    app.clone(),
                    msg,
                    "info".to_string(),
                    Some(clip.clip_type.clone()),
                    image_b64,
                    Some(clip_id),
                    clip.source_app.clone(),
                    clip.source_icon.clone(),
                    None,
                )
                .await;
            }

            if final_res.is_ok() {
                crate::progress::record_event_for_app(
                    &app,
                    pool,
                    crate::progress::ProgressEvent::Copied,
                )
                .await;
            }

            final_res
        }
        None => Err("Clip not found".to_string()),
    }
}

#[tauri::command]
pub async fn delete_clip(
    id: String,
    hard_delete: bool,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let folder_id: Option<i64> = sqlx::query_scalar("SELECT folder_id FROM clips WHERE uuid = ?")
        .bind(&id)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?
        .unwrap_or(None);

    if hard_delete {
        delete_clip_image_file_by_uuid(pool, &id).await?;

        sqlx::query(r#"DELETE FROM clip_images WHERE clip_uuid = ?"#)
            .bind(&id)
            .execute(pool)
            .await
            .map_err(|e| e.to_string())?;

        sqlx::query(r#"DELETE FROM clip_rich WHERE clip_uuid = ?"#)
            .bind(&id)
            .execute(pool)
            .await
            .map_err(|e| e.to_string())?;

        sqlx::query(r#"DELETE FROM clips WHERE uuid = ?"#)
            .bind(&id)
            .execute(pool)
            .await
            .map_err(|e| e.to_string())?;
    } else {
        sqlx::query(r#"UPDATE clips SET is_deleted = 1 WHERE uuid = ?"#)
            .bind(&id)
            .execute(pool)
            .await
            .map_err(|e| e.to_string())?;
    }

    let _ = db.reconcile_list_order(folder_id).await;

    Ok(())
}

#[tauri::command]
pub async fn toggle_clip_pin(
    uuid: String,
    app: AppHandle,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<bool, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let clip_meta: Option<(bool, Option<i64>, i64)> = sqlx::query_as(
        r#"SELECT is_pinned, folder_id, sort_order FROM clips WHERE uuid = ?"#
    )
    .bind(&uuid)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    let Some((current_pinned, folder_id, sort_order)) = clip_meta else {
        return Err("Clip not found".to_string());
    };

    let new_pinned = !current_pinned;
    let is_main = folder_id.is_none();

    if new_pinned {
        // Find clip's true visual slot in the current list
        let visual = db.load_list_clips(folder_id).await.map_err(|e| e.to_string())?;
        let visual_slot = visual
            .iter()
            .position(|c| c.uuid == uuid)
            .map(|idx| idx as i64 + 1)
            .unwrap_or(sort_order + 1);

        // Main list slot 1 is reserved for live capture; minimum pinned slot is 2.
        // In folders, minimum pinned slot is 1.
        let target_slot = if is_main {
            visual_slot.max(2)
        } else {
            visual_slot.max(1)
        };

        sqlx::query(
            r#"
            UPDATE clips 
            SET is_pinned = 1,
                pinned_at = CURRENT_TIMESTAMP,
                pinned_slot = ?
            WHERE uuid = ?
            "#,
        )
        .bind(target_slot)
        .bind(&uuid)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
    } else {
        sqlx::query(
            r#"
            UPDATE clips 
            SET is_pinned = 0,
                pinned_at = NULL,
                pinned_slot = NULL
            WHERE uuid = ?
            "#,
        )
        .bind(&uuid)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
    }

    db.reconcile_list_order(folder_id)
        .await
        .map_err(|e| e.to_string())?;

    if new_pinned {
        crate::progress::record_event_for_app(
            &app,
            pool,
            crate::progress::ProgressEvent::Pinned,
        )
        .await;
    }

    Ok(new_pinned)
}

/// Batch-delete (soft) — single transaction, applies to each UUID. Returns the number of clips actually deleted.
#[tauri::command]
pub async fn delete_clips(
    ids: Vec<String>,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<u64, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;
    if ids.is_empty() {
        return Ok(0);
    }

    let placeholders = ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
    let sql = format!("SELECT DISTINCT folder_id FROM clips WHERE uuid IN ({})", placeholders);
    let mut q = sqlx::query_scalar::<_, Option<i64>>(&sql);
    for id in &ids {
        q = q.bind(id);
    }
    let affected_folders: Vec<Option<i64>> = q.fetch_all(pool).await.unwrap_or_default();

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    let mut count = 0u64;
    for id in &ids {
        let result = sqlx::query(r#"UPDATE clips SET is_deleted = 1 WHERE uuid = ?"#)
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        count += result.rows_affected();
    }
    tx.commit().await.map_err(|e| e.to_string())?;

    for fid in affected_folders {
        let _ = db.reconcile_list_order(fid).await;
    }

    Ok(count)
}

#[tauri::command]
pub async fn restore_clip(
    id: String,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;
    let folder_id: Option<i64> = sqlx::query_scalar("SELECT folder_id FROM clips WHERE uuid = ?")
        .bind(&id)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?
        .unwrap_or(None);

    sqlx::query(r#"UPDATE clips SET is_deleted = 0 WHERE uuid = ?"#)
        .bind(&id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    let _ = db.reconcile_list_order(folder_id).await;

    Ok(())
}

#[tauri::command]
pub async fn restore_clips(
    ids: Vec<String>,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<u64, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;
    if ids.is_empty() {
        return Ok(0);
    }

    let placeholders = ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
    let sql = format!("SELECT DISTINCT folder_id FROM clips WHERE uuid IN ({})", placeholders);
    let mut q = sqlx::query_scalar::<_, Option<i64>>(&sql);
    for id in &ids {
        q = q.bind(id);
    }
    let affected_folders: Vec<Option<i64>> = q.fetch_all(pool).await.unwrap_or_default();

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    let mut count = 0u64;
    for id in &ids {
        let result = sqlx::query(r#"UPDATE clips SET is_deleted = 0 WHERE uuid = ?"#)
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        count += result.rows_affected();
    }
    tx.commit().await.map_err(|e| e.to_string())?;

    for fid in affected_folders {
        let _ = db.reconcile_list_order(fid).await;
    }

    Ok(count)
}

#[tauri::command]
pub async fn copy_to_folder(
    clip_id: String,
    folder_id: Option<String>,
    _app: tauri::AppHandle,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<String, String> {
    crate::app_lock::require_unlocked()?;
    copy_to_folder_impl(clip_id, folder_id, &db).await
}

pub(crate) async fn copy_to_folder_impl(
    clip_id: String,
    folder_id: Option<String>,
    db: &Database,
) -> Result<String, String> {
    let pool = &db.pool;

    let clip_info: Option<(
        String,
        Vec<u8>,
        Option<String>,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        i64,
    )> = sqlx::query_as(
        r#"
        SELECT clip_type, content, text_preview, content_hash, source_app, source_icon, metadata, is_thumbnail
        FROM clips
        WHERE uuid = ? AND is_deleted = 0
        "#,
    )
    .bind(&clip_id)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    let (clip_type, content, text_preview, content_hash, source_app, source_icon, metadata, is_thumbnail) =
        match clip_info {
            Some(info) => info,
            None => {
                log::warn!("copy_to_folder: No clip found with uuid={}", clip_id);
                return Err("Clip not found".to_string());
            }
        };

    let folder_id_parsed = match folder_id {
        Some(id) if id == "null" => None,
        Some(id) => Some(
            id.parse::<i64>()
                .map_err(|e| format!("Invalid folder ID '{}': {}", id, e))?,
        ),
        None => None,
    };

    // Check if target folder already contains this content
    let existing_in_folder: Option<String> = if let Some(target_folder) = folder_id_parsed {
        sqlx::query_scalar(
            "SELECT uuid FROM clips WHERE content_hash = ? AND folder_id = ? AND is_deleted = 0",
        )
        .bind(&content_hash)
        .bind(target_folder)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?
    } else {
        sqlx::query_scalar(
            "SELECT uuid FROM clips WHERE content_hash = ? AND folder_id IS NULL AND is_deleted = 0",
        )
        .bind(&content_hash)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?
    };

    if existing_in_folder.is_some() {
        return Err(DUPLICATE_CLIP_ERROR.to_string());
    }

    let new_uuid = uuid::Uuid::new_v4().to_string();
    let new_sort_order = db
        .get_and_prepare_first_unpinned_slot(folder_id_parsed, None)
        .await
        .map_err(|e| e.to_string())?;

    sqlx::query(
        r#"
        INSERT INTO clips (
            uuid, clip_type, content, text_preview, content_hash, folder_id,
            is_deleted, is_thumbnail, source_app, source_icon, metadata,
            sort_order, created_at, last_accessed
        )
        VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        "#,
    )
    .bind(&new_uuid)
    .bind(&clip_type)
    .bind(&content)
    .bind(&text_preview)
    .bind(&content_hash)
    .bind(folder_id_parsed)
    .bind(is_thumbnail)
    .bind(&source_app)
    .bind(&source_icon)
    .bind(&metadata)
    .bind(new_sort_order)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;

    if clip_type == "image" {
        let _ = sqlx::query(
            r#"
            INSERT OR REPLACE INTO clip_images (
                clip_uuid, full_content, file_path, file_size, storage_kind, mime_type, created_at
            )
            SELECT ?, full_content, file_path, file_size, storage_kind, mime_type, CURRENT_TIMESTAMP
            FROM clip_images WHERE clip_uuid = ?
            "#,
        )
        .bind(&new_uuid)
        .bind(&clip_id)
        .execute(pool)
        .await;
    }

    Ok(new_uuid)
}

/// Batch-copy — copies every listed clip into the target folder in a single transaction.
/// Skips clips whose content already exists in the target folder.
#[tauri::command]
pub async fn copy_clips_to_folder(
    ids: Vec<String>,
    folder_id: Option<String>,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<u64, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;
    if ids.is_empty() {
        return Ok(0);
    }

    let folder_id_parsed = match folder_id.as_deref() {
        Some("null") | None => None,
        Some(id) => Some(
            id.parse::<i64>()
                .map_err(|e| format!("Invalid folder ID '{}': {}", id, e))?,
        ),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    let mut copied = 0u64;

    for clip_id in &ids {
        let clip: Option<(
            String,
            Vec<u8>,
            Option<String>,
            String,
            Option<String>,
            Option<String>,
            Option<String>,
            i64,
        )> = sqlx::query_as(
            r#"
            SELECT clip_type, content, text_preview, content_hash, source_app, source_icon, metadata, is_thumbnail
            FROM clips
            WHERE uuid = ? AND is_deleted = 0
            "#,
        )
        .bind(clip_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        let Some((clip_type, content, text_preview, content_hash, source_app, source_icon, metadata, is_thumbnail)) = clip else {
            continue;
        };

        if let Some(target_folder) = folder_id_parsed {
            let existing: Option<String> = sqlx::query_scalar(
                "SELECT uuid FROM clips WHERE content_hash = ? AND folder_id = ? AND is_deleted = 0",
            )
            .bind(&content_hash)
            .bind(target_folder)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

            if existing.is_some() {
                log::warn!("copy_clips_to_folder: {} already exists in folder, skipping", clip_id);
                continue;
            }
        } else {
            let existing: Option<String> = sqlx::query_scalar(
                "SELECT uuid FROM clips WHERE content_hash = ? AND folder_id IS NULL AND is_deleted = 0",
            )
            .bind(&content_hash)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;

            if existing.is_some() {
                log::warn!("copy_clips_to_folder: {} already exists in main list, skipping", clip_id);
                continue;
            }
        }

        let new_uuid = uuid::Uuid::new_v4().to_string();
        let new_sort_order: i64 = sqlx::query_scalar(
            "SELECT COALESCE(MIN(sort_order), 0) - 1 FROM clips WHERE is_deleted = 0 AND uuid IS NOT NULL",
        )
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        let result = sqlx::query(
            r#"
            INSERT INTO clips (
                uuid, clip_type, content, text_preview, content_hash, folder_id,
                is_deleted, is_thumbnail, source_app, source_icon, metadata,
                sort_order, created_at, last_accessed
            )
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            "#,
        )
        .bind(&new_uuid)
        .bind(&clip_type)
        .bind(&content)
        .bind(&text_preview)
        .bind(&content_hash)
        .bind(folder_id_parsed)
        .bind(is_thumbnail)
        .bind(&source_app)
        .bind(&source_icon)
        .bind(&metadata)
        .bind(new_sort_order)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        if clip_type == "image" {
            let _ = sqlx::query(
                r#"
                INSERT OR REPLACE INTO clip_images (
                    clip_uuid, full_content, file_path, file_size, storage_kind, mime_type, created_at
                )
                SELECT ?, full_content, file_path, file_size, storage_kind, mime_type, CURRENT_TIMESTAMP
                FROM clip_images WHERE clip_uuid = ?
                "#,
            )
            .bind(&new_uuid)
            .bind(clip_id)
            .execute(&mut *tx)
            .await;
        }

        copied += result.rows_affected();
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(copied)
}

/// Batch-move — moves every listed clip into the target folder in a single transaction.
/// Skips clips whose content already exists in the folder (same rule as move_to_folder).
#[tauri::command]
pub async fn move_clips_to_folder(
    ids: Vec<String>,
    folder_id: Option<String>,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<u64, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;
    if ids.is_empty() {
        return Ok(0);
    }

    let folder_id_parsed = match folder_id.as_deref() {
        Some("null") | None => None,
        Some(id) => Some(
            id.parse::<i64>()
                .map_err(|e| format!("Invalid folder ID '{}': {}", id, e))?,
        ),
    };

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    let mut moved = 0u64;

    for clip_id in &ids {
        let clip_info: Option<(String, String)> =
            sqlx::query_as("SELECT uuid, content_hash FROM clips WHERE uuid = ?")
                .bind(clip_id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|e| e.to_string())?;

        let Some((uuid, content_hash)) = clip_info else {
            continue;
        };

        // Duplicate-in-target check mirrors the single-clip path
        if let Some(target_folder) = folder_id_parsed {
            let existing: Option<String> = sqlx::query_scalar(
                "SELECT uuid FROM clips WHERE content_hash = ? AND folder_id = ? AND uuid != ? AND is_deleted = 0"
            )
            .bind(&content_hash)
            .bind(target_folder)
            .bind(&uuid)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
            if existing.is_some() {
                log::warn!("move_clips_to_folder: {} already exists in folder, skipping", uuid);
                continue;
            }
        }

        let new_sort_order: i64 = sqlx::query_scalar(
            "SELECT COALESCE(MIN(sort_order), 0) - 1 FROM clips WHERE is_deleted = 0 AND uuid IS NOT NULL"
        )
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        let result = sqlx::query(
            r#"UPDATE clips SET folder_id = ?, sort_order = ?, created_at = CURRENT_TIMESTAMP WHERE uuid = ?"#,
        )
        .bind(folder_id_parsed)
        .bind(new_sort_order)
        .bind(&uuid)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

        moved += result.rows_affected();
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(moved)
}

#[tauri::command]
pub async fn move_to_folder(
    clip_id: String,
    folder_id: Option<String>,
    _app: tauri::AppHandle,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    // First check if clip exists and what type it is
    let clip_info: Option<(String, String, String)> =
        sqlx::query_as("SELECT uuid, clip_type, content_hash FROM clips WHERE uuid = ?")
            .bind(&clip_id)
            .fetch_optional(pool)
            .await
            .map_err(|e| e.to_string())?;

    let (uuid, _clip_type, content_hash) = match clip_info {
        Some(info) => info,
        None => {
            log::warn!("move_to_folder: No clip found with uuid={}", clip_id);
            return Err("Clip not found".to_string());
        }
    };

    let folder_id_parsed = match folder_id {
        Some(id) if id == "null" => None, // Handle edge case where "null" string is passed
        Some(id) => Some(
            id.parse::<i64>()
                .map_err(|e| format!("Invalid folder ID '{}': {}", id, e))?,
        ),
        None => None,
    };

    // Check if target folder already contains this content
    if let Some(target_folder) = folder_id_parsed {
        let existing_in_folder: Option<String> = sqlx::query_scalar(
            "SELECT uuid FROM clips WHERE content_hash = ? AND folder_id = ? AND uuid != ? AND is_deleted = 0"
        )
        .bind(&content_hash)
        .bind(target_folder)
        .bind(&uuid)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;

        if existing_in_folder.is_some() {
            return Err(DUPLICATE_CLIP_ERROR.to_string());
        }
    }

    if folder_id_parsed.is_none() {
        let result = sqlx::query(r#"UPDATE clips SET folder_id = NULL WHERE uuid = ?"#)
            .bind(&uuid)
            .execute(pool)
            .await
            .map_err(|e| e.to_string())?;

        if result.rows_affected() == 0 {
            log::warn!("move_to_folder: No clip found with uuid={}", uuid);
            return Err("Clip not found".to_string());
        }

        db.place_in_main_list(&uuid)
            .await
            .map_err(|e| e.to_string())?;
        return Ok(());
    }

    let new_sort_order = db
        .get_and_prepare_first_unpinned_slot(folder_id_parsed, Some(&uuid))
        .await
        .map_err(|e| e.to_string())?;

    let result = sqlx::query(r#"UPDATE clips SET folder_id = ?, sort_order = ? WHERE uuid = ?"#)
        .bind(folder_id_parsed)
        .bind(new_sort_order)
        .bind(&uuid)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    if result.rows_affected() == 0 {
        log::warn!("move_to_folder: No clip found with uuid={}", uuid);
        return Err("Clip not found".to_string());
    }

    Ok(())
}

#[tauri::command]
pub async fn drop_clip(
    clip_id: String,
    folder_id: Option<String>,
    copy: bool,
    target_uuid: Option<String>,
    position: Option<String>,
    app: AppHandle,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<bool, String> {
    crate::app_lock::require_unlocked()?;
    let _guard = crate::clipboard::CLIPBOARD_SYNC.lock().await;
    let result = crate::clip_drop::apply(
        &db, clip_id, folder_id, copy, target_uuid, position,
        |id| copy_clip_impl(id, app.clone(), &db, true),
    ).await;
    let _ = app.emit("clipboard-change", ());
    result
}

#[tauri::command]
pub async fn reorder_clip(
    clip_uuid: String,
    target_uuid: String,
    position: String,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    db.reorder_clip_visual(&clip_uuid, &target_uuid, &position)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn move_clip_to_edge(
    clip_uuid: String,
    edge: String,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    if edge != "top" && edge != "bottom" {
        return Err("Invalid edge".to_string());
    }
    db.move_clip_to_edge(&clip_uuid, &edge)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn reorder_folder(
    folder_id: String,
    target_id: String,
    position: String,
    db: tauri::State<'_, Arc<Database>>,
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;
    let folder_id_num = folder_id.parse::<i64>().map_err(|e| format!("Invalid folder ID: {}", e))?;
    let target_id_num = target_id.parse::<i64>().map_err(|e| format!("Invalid target ID: {}", e))?;

    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    // Get current sort orders
    let (folder_sort, target_sort): (i64, i64) = sqlx::query_as(
        r#"
        SELECT f.sort_order, t.sort_order FROM folders f
        JOIN folders t ON t.id = ?
        WHERE f.id = ?
        "#,
    )
    .bind(target_id_num)
    .bind(folder_id_num)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| e.to_string())?
    .ok_or("Folder or target not found")?;

    if position == "before" {
        if folder_sort < target_sort {
            // Moving folder forward: shift (folder_sort, target_sort) down by 1
            sqlx::query(
                "UPDATE folders SET sort_order = sort_order - 1 WHERE sort_order > ? AND sort_order < ?"
            )
            .bind(folder_sort)
            .bind(target_sort)
            .execute(&mut *tx).await.map_err(|e| e.to_string())?;
            
            sqlx::query("UPDATE folders SET sort_order = ? WHERE id = ?")
                .bind(target_sort - 1)
                .bind(folder_id_num)
                .execute(&mut *tx)
                .await
                .map_err(|e| e.to_string())?;
        } else {
            // Moving folder backward: shift [target_sort, folder_sort) up by 1
            sqlx::query(
                "UPDATE folders SET sort_order = sort_order + 1 WHERE sort_order >= ? AND sort_order < ?"
            )
            .bind(target_sort)
            .bind(folder_sort)
            .execute(&mut *tx).await.map_err(|e| e.to_string())?;
            
            sqlx::query("UPDATE folders SET sort_order = ? WHERE id = ?")
                .bind(target_sort)
                .bind(folder_id_num)
                .execute(&mut *tx)
                .await
                .map_err(|e| e.to_string())?;
        }
    } else {
        // position == "after"
        if folder_sort > target_sort {
            // Moving folder backward: shift (target_sort, folder_sort) up by 1
            sqlx::query(
                "UPDATE folders SET sort_order = sort_order + 1 WHERE sort_order > ? AND sort_order < ?"
            )
            .bind(target_sort)
            .bind(folder_sort)
            .execute(&mut *tx).await.map_err(|e| e.to_string())?;
            
            sqlx::query("UPDATE folders SET sort_order = ? WHERE id = ?")
                .bind(target_sort + 1)
                .bind(folder_id_num)
                .execute(&mut *tx)
                .await
                .map_err(|e| e.to_string())?;
        } else {
            // Moving folder forward: shift everything > target_sort up by 1, set folder to target_sort + 1
            sqlx::query(
                "UPDATE folders SET sort_order = sort_order + 1 WHERE sort_order > ?"
            )
            .bind(target_sort)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
            
            sqlx::query("UPDATE folders SET sort_order = ? WHERE id = ?")
                .bind(target_sort + 1)
                .bind(folder_id_num)
                .execute(&mut *tx)
                .await
                .map_err(|e| e.to_string())?;
        }
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    
    // Emit event so frontend knows to refresh
    let _ = window.emit("clipboard-change", ());
    
    Ok(())
}

#[tauri::command]
pub async fn create_folder(
    name: String,
    icon: Option<String>,
    color: Option<String>,
    db: tauri::State<'_, Arc<Database>>,
    window: tauri::WebviewWindow,
) -> Result<FolderItem, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    // Check if folder with same name exists (excluding system folders if we wanted, but name uniqueness is good generally)
    let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM folders WHERE name = ?")
        .bind(&name)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;

    if exists.is_some() {
        return Err("A folder with this name already exists".to_string());
    }

    let id = sqlx::query(r#"INSERT INTO folders (name, icon, color, sort_order) VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM folders))"#)
        .bind(&name)
        .bind(icon.as_ref())
        .bind(color.as_ref())
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?
        .last_insert_rowid();

    crate::progress::record_event_for_app(
        window.app_handle(),
        pool,
        crate::progress::ProgressEvent::FolderCreated,
    )
    .await;

    let _ = window.emit("clipboard-change", ());

    Ok(FolderItem {
        id: id.to_string(),
        name,
        icon,
        color,
        is_system: false,
        item_count: 0,
    })
}

#[tauri::command]
pub async fn delete_folder(
    id: String,
    db: tauri::State<'_, Arc<Database>>,
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let folder_id: i64 = id.parse().map_err(|_| "Invalid folder ID")?;

    // Move any clips in this folder back to main clipboard (folder_id = NULL)
    // to preserve clips and prevent SQLite foreign key constraint violation
    sqlx::query(r#"UPDATE clips SET folder_id = NULL WHERE folder_id = ?"#)
        .bind(folder_id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    sqlx::query(r#"DELETE FROM folders WHERE id = ?"#)
        .bind(folder_id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    let _ = window.emit("clipboard-change", ());
    Ok(())
}

#[tauri::command]
pub async fn rename_folder(
    id: String,
    name: String,
    icon: Option<String>,
    color: Option<String>,
    db: tauri::State<'_, Arc<Database>>,
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let folder_id: i64 = id.parse().map_err(|_| "Invalid folder ID")?;

    // Check availability
    let exists: Option<i64> =
        sqlx::query_scalar("SELECT 1 FROM folders WHERE name = ? AND id != ?")
            .bind(&name)
            .bind(folder_id)
            .fetch_optional(pool)
            .await
            .map_err(|e| e.to_string())?;

    if exists.is_some() {
        return Err("A folder with this name already exists".to_string());
    }

    sqlx::query(r#"UPDATE folders SET name = ?, icon = ?, color = ? WHERE id = ?"#)
        .bind(name)
        .bind(icon)
        .bind(color)
        .bind(folder_id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    // Emit event so main window knows to refresh
    let _ = window.emit("clipboard-change", ());
    Ok(())
}

fn tokenize_search_query(raw: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;

    for ch in raw.chars() {
        if ch == '"' {
            in_quotes = !in_quotes;
            current.push(ch);
        } else if ch.is_whitespace() && !in_quotes {
            if !current.is_empty() {
                tokens.push(current);
                current = String::new();
            }
        } else {
            current.push(ch);
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    tokens
}

fn parse_search_query(raw_query: &str, explicit_app: Option<String>) -> (String, Option<String>) {
    let raw = raw_query.trim();
    if let Some(app) = explicit_app.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        return (raw.to_string(), Some(app));
    }

    let tokens = tokenize_search_query(raw);
    let mut detected_app = None;
    let mut remaining = Vec::new();

    for token in tokens {
        if detected_app.is_none() {
            if let Some(app) = token.strip_prefix("app:") {
                let trimmed = app.trim_matches('"').trim();
                if !trimmed.is_empty() {
                    detected_app = Some(trimmed.to_string());
                    continue;
                }
            } else if let Some(app) = token.strip_prefix('@') {
                let trimmed = app.trim_matches('"').trim();
                if !trimmed.is_empty() {
                    detected_app = Some(trimmed.to_string());
                    continue;
                }
            }
        }
        remaining.push(token);
    }

    let text_query = remaining.join(" ").trim().to_string();
    (text_query, detected_app)
}

#[tauri::command]
pub async fn search_clips(
    query: String,
    filter_id: Option<String>,
    limit: i64,
    offset: i64,
    type_filter: Option<ClipTypeFilter>,
    app_filter: Option<String>,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<Vec<ClipboardItem>, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;
    let started = Instant::now();

    let (text_query, effective_app) = parse_search_query(&query, app_filter);

    let type_clause = type_matches_filter(&type_filter);
    let has_type_filter = !type_clause.is_empty();
    let in_placeholders = if has_type_filter {
        format!(
            "AND clip_type IN ({})",
            type_clause.iter().map(|_| "?").collect::<Vec<_>>().join(",")
        )
    } else {
        String::new()
    };

    let (search_condition, bind_app_exact, bind_app_like, bind_text_pattern, bind_text_app_pattern) =
        match (effective_app, text_query.is_empty()) {
            (Some(ref app), true) if app == "__unknown__" || app.eq_ignore_ascii_case("unknown") => (
                "AND (source_app IS NULL OR TRIM(source_app) = '')",
                None,
                None,
                None,
                None,
            ),
            (Some(ref app), false) if app == "__unknown__" || app.eq_ignore_ascii_case("unknown") => {
                let escaped_text = text_query
                    .replace('\\', "\\\\")
                    .replace('%', "\\%")
                    .replace('_', "\\_");
                let text_pattern = format!("%{}%", escaped_text);
                (
                    "AND (source_app IS NULL OR TRIM(source_app) = '') AND (text_preview LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\')",
                    None,
                    None,
                    Some(text_pattern),
                    None,
                )
            }
            (Some(app), true) => {
                let escaped_app = app
                    .replace('\\', "\\\\")
                    .replace('%', "\\%")
                    .replace('_', "\\_");
                let app_pattern = format!("%{}%", escaped_app);
                (
                    "AND (source_app = ? OR source_app LIKE ? ESCAPE '\\')",
                    Some(app),
                    Some(app_pattern),
                    None,
                    None,
                )
            }
            (Some(app), false) => {
                let escaped_app = app
                    .replace('\\', "\\\\")
                    .replace('%', "\\%")
                    .replace('_', "\\_");
                let app_pattern = format!("%{}%", escaped_app);
                let escaped_text = text_query
                    .replace('\\', "\\\\")
                    .replace('%', "\\%")
                    .replace('_', "\\_");
                let text_pattern = format!("%{}%", escaped_text);
                (
                    "AND (source_app = ? OR source_app LIKE ? ESCAPE '\\') AND (text_preview LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\')",
                    Some(app),
                    Some(app_pattern),
                    Some(text_pattern),
                    None,
                )
            }
            (None, false) => {
                let escaped_text = text_query
                    .replace('\\', "\\\\")
                    .replace('%', "\\%")
                    .replace('_', "\\_");
                let text_pattern = format!("%{}%", escaped_text);
                (
                    "AND (text_preview LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' OR source_app LIKE ? ESCAPE '\\')",
                    None,
                    None,
                    Some(text_pattern.clone()),
                    Some(text_pattern),
                )
            }
            (None, true) => ("", None, None, None, None),
        };

    let sql_started = Instant::now();
    let clips: Vec<Clip> = match filter_id.as_deref() {
        Some(id) => {
            let folder_id_num = id.parse::<i64>().ok();
            if let Some(numeric_id) = folder_id_num {
                let sql = format!(
                    r#"
                    SELECT * FROM clips WHERE is_deleted = 0 AND folder_id = ? {} {}
                    {} LIMIT ? OFFSET ?
                "#,
                    search_condition,
                    in_placeholders,
                    clips_order_by_clause()
                );
                let mut q = sqlx::query_as(&sql).bind(numeric_id);
                if let Some(ref a) = bind_app_exact {
                    q = q.bind(a);
                }
                if let Some(ref a) = bind_app_like {
                    q = q.bind(a);
                }
                if let Some(ref t) = bind_text_pattern {
                    q = q.bind(t).bind(t);
                }
                if let Some(ref a) = bind_text_app_pattern {
                    q = q.bind(a);
                }
                for t in &type_clause {
                    q = q.bind(t);
                }
                q.bind(limit)
                    .bind(offset)
                    .fetch_all(pool)
                    .await
                    .map_err(|e| e.to_string())?
            } else {
                Vec::new()
            }
        }
        None => {
            let sql = format!(
                r#"
                SELECT * FROM clips WHERE is_deleted = 0 AND folder_id IS NULL {} {}
                {} LIMIT ? OFFSET ?
            "#,
                search_condition,
                in_placeholders,
                clips_order_by_clause()
            );
            let mut q = sqlx::query_as(&sql);
            if let Some(ref a) = bind_app_exact {
                q = q.bind(a);
            }
            if let Some(ref a) = bind_app_like {
                q = q.bind(a);
            }
            if let Some(ref t) = bind_text_pattern {
                q = q.bind(t).bind(t);
            }
            if let Some(ref a) = bind_text_app_pattern {
                q = q.bind(a);
            }
            for t in &type_clause {
                q = q.bind(t);
            }
            q.bind(limit)
                .bind(offset)
                .fetch_all(pool)
                .await
                .map_err(|e| e.to_string())?
        }
    };
    let sql_ms = sql_started.elapsed().as_millis();

    // Batch fetch image paths
    let mut image_path_map: HashMap<String, String> = HashMap::new();
    let image_uuids: Vec<String> = clips
        .iter()
        .filter(|c| c.clip_type == "image")
        .map(|c| c.uuid.clone())
        .collect();

    if !image_uuids.is_empty() {
        let placeholders: Vec<String> = image_uuids.iter().map(|_| "?".to_string()).collect();
        let query = format!(
            "SELECT clip_uuid, file_path FROM clip_images WHERE clip_uuid IN ({})",
            placeholders.join(",")
        );

        let mut query_builder = sqlx::query_as::<_, (String, Option<String>)>(&query);
        for uuid in &image_uuids {
            query_builder = query_builder.bind(uuid);
        }

        let results = query_builder
            .fetch_all(pool)
            .await
            .map_err(|e| e.to_string())?;
        for (uuid, path) in results {
            if let Some(p) = path {
                if !p.is_empty() {
                    image_path_map.insert(uuid, p);
                }
            }
        }
    }

    let image_rows = image_uuids.len();
    let raw_bytes: usize = clips.iter().map(|clip| clip.content.len()).sum();
    let map_started = Instant::now();
    let items: Vec<ClipboardItem> = clips
        .iter()
        .map(|clip| {
            clip_to_list_item(
                clip,
                image_path_map.get(&clip.uuid).map(|s| s.as_str()),
                true,
            )
        })
        .collect();
    let map_ms = map_started.elapsed().as_millis();
    let total_ms = started.elapsed().as_millis();
    log::info!(
        "[perf][search_clips] sql_ms={} map_ms={} total_ms={} rows={} images={} raw_bytes={} filter_id={:?} offset={} limit={}",
        sql_ms,
        map_ms,
        total_ms,
        clips.len(),
        image_rows,
        raw_bytes,
        filter_id,
        offset,
        limit
    );

    Ok(items)
}

#[tauri::command]
pub async fn get_source_apps(
    filter_id: Option<String>,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<Vec<SourceAppItem>, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let rows: Vec<(String, Option<String>, i64)> = match filter_id.as_deref() {
        Some(id) => {
            let folder_id_num = id.parse::<i64>().ok();
            if let Some(numeric_id) = folder_id_num {
                sqlx::query_as(
                    r#"
                    SELECT 
                        CASE WHEN source_app IS NULL OR TRIM(source_app) = '' THEN '__unknown__' ELSE source_app END as source_app,
                        MAX(source_icon) as source_icon,
                        COUNT(*) as count
                    FROM clips
                    WHERE is_deleted = 0 AND folder_id = ?
                    GROUP BY (CASE WHEN source_app IS NULL OR TRIM(source_app) = '' THEN '__unknown__' ELSE source_app END)
                    ORDER BY (CASE WHEN source_app IS NULL OR TRIM(source_app) = '' THEN 1 ELSE 0 END) ASC, count DESC, MAX(created_at) DESC
                    "#,
                )
                .bind(numeric_id)
                .fetch_all(pool)
                .await
                .map_err(|e| e.to_string())?
            } else {
                Vec::new()
            }
        }
        None => {
            sqlx::query_as(
                r#"
                SELECT 
                    CASE WHEN source_app IS NULL OR TRIM(source_app) = '' THEN '__unknown__' ELSE source_app END as source_app,
                    MAX(source_icon) as source_icon,
                    COUNT(*) as count
                FROM clips
                WHERE is_deleted = 0 AND folder_id IS NULL
                GROUP BY (CASE WHEN source_app IS NULL OR TRIM(source_app) = '' THEN '__unknown__' ELSE source_app END)
                ORDER BY (CASE WHEN source_app IS NULL OR TRIM(source_app) = '' THEN 1 ELSE 0 END) ASC, count DESC, MAX(created_at) DESC
                "#,
            )
            .fetch_all(pool)
            .await
            .map_err(|e| e.to_string())?
        }
    };

    Ok(rows
        .into_iter()
        .map(|(app, icon, count)| SourceAppItem { app, icon, count })
        .collect())
}

#[tauri::command]
pub async fn get_folders(db: tauri::State<'_, Arc<Database>>) -> Result<Vec<FolderItem>, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let folders: Vec<Folder> = sqlx::query_as(r#"SELECT * FROM folders ORDER BY sort_order ASC, created_at ASC"#)
        .fetch_all(pool)
        .await
        .map_err(|e| e.to_string())?;

    // Get counts for all folders in one query
    let counts: Vec<(i64, i64)> = sqlx::query_as(
        r#"
        SELECT folder_id, COUNT(*) as count
        FROM clips
        WHERE is_deleted = 0 AND folder_id IS NOT NULL
        GROUP BY folder_id
    "#,
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())?;

    // Create a map for easier lookup
    let count_map: HashMap<i64, i64> = counts.into_iter().collect();

    let items: Vec<FolderItem> = folders
        .iter()
        .map(|folder| FolderItem {
            id: folder.id.to_string(),
            name: folder.name.clone(),
            icon: folder.icon.clone(),
            color: folder.color.clone(),
            is_system: folder.is_system,
            item_count: *count_map.get(&folder.id).unwrap_or(&0),
        })
        .collect();

    //println!("folder items: {:#?}", items);

    Ok(items)
}

#[tauri::command]
pub fn hide_window(window: tauri::WebviewWindow, skip_lock: Option<bool>) -> Result<(), String> {
    if window.label() == "main" {
        if crate::is_window_hide_blocked() {
            let _ = window.emit("window-hide-blocked", ());
            return Ok(());
        }
        if crate::has_pending_undos() {
            let _ = window.emit("close-requested", ());
            return Ok(());
        }
        if skip_lock.unwrap_or(false) {
            crate::skip_lock_on_next_hide();
        }
        crate::animate_window_hide(&window, None);
        Ok(())
    } else {
        window.hide().map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn set_prevent_hide(prevent: bool) {
    crate::set_window_hide_blocked(prevent);
}

#[tauri::command]
pub fn set_has_pending_undos(has: bool) {
    crate::set_has_pending_undos(has);
}

#[tauri::command]
pub fn request_close(app: AppHandle) -> Result<String, String> {
    let manager = app.state::<Arc<SettingsManager>>();
    let action = manager
        .get()
        .close_behavior
        .filter(|value| value == "minimize" || value == "quit")
        .unwrap_or_else(|| "prompt".to_string());

    Ok(action)
}

fn execute_close_action(app: &AppHandle, action: &str) -> Result<(), String> {
    match action {
        "minimize" => {
            if let Some(window) = app.get_webview_window("main") {
                crate::animate_window_hide(&window, None);
            }
        }
        "quit" => app.exit(0),
        _ => return Err("Unknown close action".to_string()),
    }

    Ok(())
}

#[tauri::command]
pub fn handle_close_choice(app: AppHandle, action: String, remember: bool) -> Result<(), String> {
    if action != "minimize" && action != "quit" {
        return Err("Unknown close action".to_string());
    }

    if remember {
        let manager = app.state::<Arc<SettingsManager>>();
        let mut settings = manager.get();
        settings.close_behavior = Some(action.clone());
        manager.save(settings)?;
        crate::settings_manager::emit_changed(&app);
    }

    execute_close_action(&app, &action)
}

#[tauri::command]
pub fn ping() -> Result<String, String> {
    Ok("pong".to_string())
}

#[tauri::command]
pub fn test_log() -> Result<String, String> {
    log::trace!("[TEST] Trace level log");
    log::debug!("[TEST] Debug level log");
    log::info!("[TEST] Info level log");
    log::warn!("[TEST] Warn level log");
    log::error!("[TEST] Error level log");
    Ok("Logs emitted - check console".to_string())
}

#[tauri::command]
pub async fn get_clipboard_history_size(
    db: tauri::State<'_, Arc<Database>>,
) -> Result<i64, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let count: i64 = sqlx::query_scalar::<_, i64>(
        r#"SELECT COUNT(*) FROM clips WHERE is_deleted = 0 AND folder_id IS NULL"#,
    )
    .fetch_one(pool)
    .await
    .map_err(|e| e.to_string())?;
    Ok(count)
}

#[tauri::command]
pub async fn get_db_size(db: tauri::State<'_, Arc<Database>>) -> Result<i64, String> {
    let pool = &db.pool;
    let page_count: i64 = sqlx::query_scalar::<_, i64>("PRAGMA page_count")
        .fetch_one(pool)
        .await
        .map_err(|e| e.to_string())?;
    let page_size: i64 = sqlx::query_scalar::<_, i64>("PRAGMA page_size")
        .fetch_one(pool)
        .await
        .map_err(|e| e.to_string())?;
    Ok(page_count * page_size)
}

#[tauri::command]
pub async fn get_storage_usage(
    db: tauri::State<'_, Arc<Database>>,
) -> Result<StorageUsage, String> {
    measure_storage_usage(&db.pool, &db.path).await
}

#[tauri::command]
pub async fn get_clip_stats(
    db: tauri::State<'_, Arc<Database>>,
) -> Result<serde_json::Value, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let row = sqlx::query(
        r#"SELECT
            COUNT(*) as total,
            SUM(CASE WHEN clip_type = 'image' THEN 1 ELSE 0 END) as images,
            SUM(CASE WHEN clip_type = 'text' THEN 1 ELSE 0 END) as text,
            SUM(CASE WHEN clip_type = 'code' THEN 1 ELSE 0 END) as code,
            SUM(CASE WHEN clip_type = 'file' THEN 1 ELSE 0 END) as files,
            COALESCE(SUM(CASE WHEN clip_type = 'url' THEN 1 ELSE 0 END), 0) as urls
         FROM clips WHERE is_deleted = 0 AND folder_id IS NULL"#,
    )
    .fetch_one(pool)
    .await
    .map_err(|e| e.to_string())?;

    let total: i64 = row.get(0);
    let images: i64 = row.get(1);
    let text: i64 = row.get(2);
    let code: i64 = row.get(3);
    let files: i64 = row.get(4);
    let urls: i64 = row.get(5);

    Ok(serde_json::json!({
        "total": total,
        "images": images,
        "text": text,
        "code": code,
        "files": files,
        "urls": urls
    }))
}

#[tauri::command]
pub async fn get_achievement_progress(
    app: AppHandle,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<crate::progress::ProgressData, String> {
    crate::app_lock::require_unlocked()?;
    let manager = app.state::<Arc<SettingsManager>>();
    crate::progress::progress_data(&db.pool, manager.get().first_used_at)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn reset_achievement_progress(
    app: AppHandle,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    crate::progress::reset(&db.pool)
        .await
        .map_err(|error| error.to_string())?;
    let _ = app.emit("achievements-updated", ());
    Ok(())
}

#[tauri::command]
pub async fn record_progress_search(
    app: AppHandle,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    crate::progress::record_search_for_app(&app, &db.pool).await;
    Ok(())
}

#[tauri::command]
pub async fn clear_clipboard_history(db: tauri::State<'_, Arc<Database>>) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    sqlx::query(r#"DELETE FROM clips WHERE is_deleted = 1"#)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
    cleanup_orphan_clip_image_files(pool).await?;
    Ok(())
}

#[tauri::command]
pub async fn clear_all_clips(db: tauri::State<'_, Arc<Database>>) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    // Only delete clips NOT in folders - folders are always safe
    let orphan_uuids: Vec<String> =
        sqlx::query_scalar(r#"SELECT uuid FROM clips WHERE folder_id IS NULL"#)
            .fetch_all(pool)
            .await
            .map_err(|e| e.to_string())?;

    // Clean up image files for orphan clips
    for uuid in &orphan_uuids {
        delete_clip_image_file_by_uuid(pool, uuid).await?;
    }

    // Delete clip_images for orphan clips
    if !orphan_uuids.is_empty() {
        let placeholders: Vec<String> = orphan_uuids.iter().map(|_| "?".to_string()).collect();
        let query = format!(
            "DELETE FROM clip_images WHERE clip_uuid IN ({})",
            placeholders.join(",")
        );
        let mut qb = sqlx::query(&query);
        for uuid in &orphan_uuids {
            qb = qb.bind(uuid);
        }
        qb.execute(pool).await.map_err(|e| e.to_string())?;
    }

    // Delete orphan clips
    sqlx::query(r#"DELETE FROM clips WHERE folder_id IS NULL"#)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn remove_duplicate_clips(db: tauri::State<'_, Arc<Database>>) -> Result<i64, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let result = sqlx::query(
        r#"
        DELETE FROM clips
        WHERE id NOT IN (
            SELECT MIN(id)
            FROM clips
            GROUP BY content_hash
        )
    "#,
    )
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;

    cleanup_orphan_clip_image_files(pool).await?;

    Ok(result.rows_affected() as i64)
}

#[tauri::command]
pub async fn register_global_shortcut(
    hotkey: String,
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    use tauri_plugin_global_shortcut::ShortcutState;

    let app = window.app_handle();

    if hotkey.trim().is_empty() {
        if let Err(e) = app.global_shortcut().unregister_all() {
            log::warn!("Failed to unregister existing shortcuts: {:?}", e);
        }
        let _ = crate::rebuild_tray_menu(&app);
        return Ok(());
    }

    let shortcut = Shortcut::from_str(&hotkey).map_err(|e| format!("Invalid hotkey: {:?}", e))?;

    if let Err(e) = app.global_shortcut().unregister_all() {
        log::warn!("Failed to unregister existing shortcuts: {:?}", e);
    }

    let main_window = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;

    let win_clone = main_window.clone();
    if let Err(e) = app
        .global_shortcut()
        .on_shortcut(shortcut, move |_app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                if crate::IS_ANIMATING.load(Ordering::SeqCst) {
                    log::info!("Hotkey ignored: Animation in progress");
                    return;
                }
                if win_clone.is_visible().unwrap_or(false)
                    && win_clone.is_focused().unwrap_or(false)
                {
                    if crate::is_window_hide_blocked() {
                        let _ = win_clone.set_focus();
                        let _ = win_clone.emit("window-hide-blocked", ());
                        return;
                    }
                    if crate::has_pending_undos() {
                        let _ = win_clone.set_focus();
                        let _ = win_clone.emit("close-requested", ());
                        return;
                    }
                    crate::animate_window_hide(&win_clone, None);
                } else {
                    // Capture the foreground window before showing CyberPaste
                    unsafe {
                        let fg = windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow();
                        crate::TARGET_FOREGROUND_HND
                            .store(fg.0 as *mut (), std::sync::atomic::Ordering::Relaxed);
                    }
                    crate::position_window_at_bottom(&win_clone);
                }
            }
        })
    {
        return Err(format!("Failed to register hotkey: {:?}", e));
    }

    log::info!("Registered global shortcut: {}", hotkey);
    let _ = crate::rebuild_tray_menu(&app);
    Ok(())
}

#[tauri::command]
pub async fn refresh_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        if win.is_visible().unwrap_or(false) {
            let win_for_show = win.clone();
            crate::animate_window_hide(
                &win,
                Some(Box::new(move || {
                    crate::position_window_at_bottom(&win_for_show);
                })),
            );
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn focus_window(app: AppHandle, label: String) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(&label) {
        if label == "main" {
            crate::position_window_at_bottom(&window);
            return Ok(());
        }
        if let Err(e) = window.unminimize() {
            log::warn!("Failed to unminimize window {}: {:?}", label, e);
        }
        if let Err(e) = window.show() {
            log::warn!("Failed to show window {}: {:?}", label, e);
        }
        if let Err(e) = window.set_focus() {
            log::warn!("Failed to focus window {}: {:?}", label, e);
        }

        Ok(())
    } else {
        Err(format!("Window {} not found", label))
    }
}

#[tauri::command]
pub fn show_window(window: tauri::WebviewWindow) -> Result<(), String> {
    crate::position_window_at_bottom(&window);
    Ok(())
}

#[tauri::command]
pub fn main_window_ready(window: tauri::WebviewWindow) {
    crate::mark_main_window_ready(&window);
}

#[tauri::command]
pub async fn pick_file(
    app: AppHandle,
    window: tauri::WebviewWindow,
    filter_name: Option<String>,
    extensions: Option<Vec<String>>,
) -> Result<String, String> {
    use tauri_plugin_dialog::DialogExt;

    let mut dialog = app.dialog().file().set_parent(&window);

    if let (Some(name), Some(exts)) = (filter_name, extensions) {
        if !exts.is_empty() {
            let ext_refs: Vec<&str> = exts.iter().map(|s| s.as_str()).collect();
            dialog = dialog.add_filter(&name, &ext_refs);
        }
    } else {
        // Default: all files
        dialog = dialog.add_filter("All Files", &["*"]);
    }

    let file_path = {
        let _dialog_guard = crate::NativeDialogGuard::new();
        dialog.blocking_pick_file()
    };

    match file_path {
        Some(path) => Ok(path.to_string()),
        None => Err("No file selected".to_string()),
    }
}

#[tauri::command]
pub async fn pick_folder(app: AppHandle, window: tauri::WebviewWindow) -> Result<String, String> {
    use tauri_plugin_dialog::DialogExt;

    let folder_path = {
        let _dialog_guard = crate::NativeDialogGuard::new();
        app.dialog().file().set_parent(&window).blocking_pick_folder()
    };

    match folder_path {
        Some(path) => Ok(path.to_string()),
        None => Err("No folder selected".to_string()),
    }
}

#[tauri::command]
pub fn get_layout_config() -> serde_json::Value {
    serde_json::json!({
        "window_height": crate::constants::WINDOW_HEIGHT,
    })
}

/// Get a clip's content syntax-highlighted as HTML (for the preview modal).
/// Results are cached by `content_hash` so repeated opens are instantaneous.
#[tauri::command]
pub async fn get_highlighted_clip(
    clip_id: String,
    language: Option<String>,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<serde_json::Value, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let clip: Option<Clip> = sqlx::query_as(r#"SELECT * FROM clips WHERE uuid = ?"#)
        .bind(&clip_id)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;

    match clip {
        Some(clip) => {
            let content = match clip.clip_type.as_str() {
                "image" | "file" => return Err("Not a text clip".to_string()),
                _ => String::from_utf8_lossy(&clip.content).to_string(),
            };

            // Determine the syntax extension to feed syntect:
            // 1) explicit param wins
            // 2) clip metadata (e.g. source file extension)
            // 3) naive sniffing for common languages
            let ext = language
                .or_else(|| detect_extension_from_metadata(&clip))
                .unwrap_or_else(|| detect_language_by_content(&content));

            let cache_key = format!("{}:{}", clip.content_hash, ext);

            match crate::highlight::highlight_to_html(&content, &ext, &cache_key) {
                Ok(html) => Ok(serde_json::json!({
                    "content_html": html,
                    "detected_language": ext,
                    "clip_id": clip_id,
                })),
                Err(e) => Err(e),
            }
        }
        None => Err("Clip not found".to_string()),
    }
}

/// Pull an extension hint out of clip.source_app / metadata (best effort).
fn detect_extension_from_metadata(clip: &Clip) -> Option<String> {
    if let Some(meta) = &clip.metadata {
        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(meta) {
            if let Some(ext) = parsed.get("extension").and_then(|v| v.as_str()) {
                return Some(ext.to_string());
            }
            if let Some(lang) = parsed.get("language").and_then(|v| v.as_str()) {
                return Some(lang_to_extension(lang));
            }
        }
    }
    None
}

fn lang_to_extension(lang: &str) -> String {
    match lang.to_lowercase().as_str() {
        "javascript" | "js" | "jsx" => "js",
        "typescript" | "ts" | "tsx" => "ts",
        "python" | "py" => "py",
        "rust" | "rs" => "rs",
        "c#" | "csharp" => "cs",
        "cpp" | "c++" => "cpp",
        "go" | "golang" => "go",
        "java" => "java",
        "html" => "html",
        "css" | "scss" | "less" => "css",
        "json" => "json",
        "yaml" | "yml" => "yaml",
        "sql" => "sql",
        "bash" | "shell" | "sh" | "zsh" => "sh",
        "powershell" | "ps1" => "ps1",
        "markdown" | "md" => "md",
        "php" => "php",
        "ruby" | "rb" => "rb",
        "swift" => "swift",
        "kotlin" | "kt" => "kt",
        "xml" => "xml",
        "text" | "plain" | "plaintext" | "txt" => "txt",
        other => other,
    }
    .to_string()
}

/// Cheap content-based sniffing for the languages we see most often.
/// Not intended to be perfect — syntect falls back to plain text when nothing matches.
fn detect_language_by_content(content: &str) -> String {
    let first_line = content.lines().next().unwrap_or("").trim();

    if content.trim_start().starts_with("fn ")
        || content.contains("impl ")
        || content.contains("let mut ")
        || (content.contains("->") && content.contains("println!"))
    {
        return "rs".to_string();
    }
    if first_line.starts_with('#') && first_line.contains("python") {
        return "py".to_string();
    }
    if content.contains("def ") && content.contains(":") && content.contains("__name__") {
        return "py".to_string();
    }
    if content.contains("function ")
        || (content.contains("const ") && content.contains("=>"))
    {
        return "js".to_string();
    }
    if content.contains("interface ") && content.contains(": string") {
        return "ts".to_string();
    }
    if content.trim_start().starts_with('<') && content.trim_end().ends_with('>') {
        return "html".to_string();
    }
    if first_line.starts_with('{') || first_line.starts_with('[') {
        return "json".to_string();
    }
    "txt".to_string()
}

/// Debug-only capture helper (SUITE-CAPTURES): the published Full pair needs
/// a fixed window size across capture machines, and the release capability set
/// keeps window resizing out of the frontend's reach. This exists only in a
/// debug build, so a release binary exposes nothing new at runtime.
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_set_window_size(window: tauri::WebviewWindow, width: f64, height: f64) {
    let _ = window.set_size(tauri::LogicalSize::new(width, height));
}

#[tauri::command]
pub async fn toggle_view_mode(
    app: AppHandle,
    window: tauri::WebviewWindow,
) -> Result<String, String> {
    let manager = app.state::<Arc<SettingsManager>>();
    let mut settings = manager.get();

    let current_mode = settings.view_mode.clone();
    let cur_w = settings.window_width;
    let cur_h = settings.window_height;

    let new_mode = if current_mode == "full" {
        // Full size is derived from the monitor work area, so there is nothing
        // to save for the full side; just restore the compact view size.
        settings.window_width = if settings.compact_window_width > 100.0 {
            settings
                .compact_window_width
                .max(crate::constants::COMPACT_WIDTH)
        } else {
            crate::constants::COMPACT_WIDTH
        };
        settings.window_height = if settings.compact_window_height > 100.0 {
            settings.compact_window_height
        } else {
            crate::constants::COMPACT_HEIGHT
        };
        "compact".to_string()
    } else {
        // Save current size as compact view size. The full view size is
        // derived from the monitor work area, so window_width/height keep
        // holding the compact values while in full mode.
        settings.compact_window_width = if cur_w > 100.0 {
            cur_w.max(crate::constants::COMPACT_WIDTH)
        } else {
            crate::constants::COMPACT_WIDTH
        };
        settings.compact_window_height = if cur_h > 100.0 {
            cur_h
        } else {
            crate::constants::COMPACT_HEIGHT
        };
        "full".to_string()
    };

    settings.view_mode = new_mode.clone();
    manager.save(settings.clone())?;

    // Morph FIRST while content is faded and the old React tree is still mounted.
    // Emitting settings mid-morph caused a heavy remount fighting DWM (~2–3s lag).
    let win = window.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || {
        crate::animate_view_mode_transition(&win);
    })
    .await;

    // Swap Compact ↔ Full only after the window has settled
    let _ = app.emit("settings-changed", manager.frontend_value());

    Ok(new_mode)
}

#[tauri::command]
pub async fn reset_window_size(app: AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    let manager = app.state::<Arc<SettingsManager>>();
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .ok_or("No monitor found")?;
    let scale_factor = monitor.scale_factor();
    let work_area = monitor.work_area();

    let settings = manager.get();
    let is_full = settings.view_mode == "full";

    let (default_w, default_h) = if is_full {
        // Full fills the work area, so the defaults are derived from it.
        (
            work_area.size.width as f64 / scale_factor,
            work_area.size.height as f64 / scale_factor,
        )
    } else {
        (
            crate::constants::COMPACT_WIDTH,
            crate::constants::COMPACT_HEIGHT,
        )
    };

    manager
        .update(|s| {
            s.window_width = default_w;
            s.window_height = default_h;
            if is_full {
                s.full_window_width = default_w;
                s.full_window_height = default_h;
            } else {
                s.compact_window_width = default_w;
                s.compact_window_height = default_h;
            }
        })
        .await?;

    if is_full {
        let _ = window.unmaximize();
        let _ = window.set_resizable(false);
        let (target_x, target_y, width_px, height_px) = crate::full_work_area_rect(&monitor);
        let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize {
            width: width_px.max(1),
            height: height_px.max(1),
        }));
        let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
            x: target_x,
            y: target_y,
        }));
        crate::apply_corner_preference(&window, false);
    } else {
        let new_width_px = (default_w * scale_factor) as u32;
        let new_height_px = (default_h * scale_factor) as u32;

        let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize {
            width: new_width_px,
            height: new_height_px,
        }));

        // Center in the work area, inset from taskbars and screen edges
        let preferred_x = work_area.position.x + (work_area.size.width as i32 - new_width_px as i32) / 2;
        let preferred_y = work_area.position.y + (work_area.size.height as i32 - new_height_px as i32) / 2;
        let (target_x, target_y) = crate::clamp_compact_to_work_area(
            preferred_x,
            preferred_y,
            new_width_px,
            new_height_px,
            work_area.position,
            work_area.size,
            scale_factor,
        );

        let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
            x: target_x,
            y: target_y,
        }));
    }

    Ok(())
}
#[tauri::command]
pub async fn export_backup(
    db: tauri::State<'_, Arc<Database>>,
    app: AppHandle,
) -> Result<crate::models::BackupData, String> {
    crate::app_lock::require_unlocked()?;
    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();
    crate::backup::collect_backup_data(&db.pool, &settings).await
}

#[tauri::command]
pub async fn run_automatic_backup_now(
    db: tauri::State<'_, Arc<Database>>,
    app: AppHandle,
) -> Result<String, String> {
    crate::app_lock::require_unlocked()?;
    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();
    let path = crate::backup::run_automatic_backup(&db.pool, &settings).await?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn open_automatic_backup_folder(app: AppHandle) -> Result<String, String> {
    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();
    let directory = crate::backup::resolve_backup_dir(&settings);
    std::fs::create_dir_all(&directory).map_err(|error| error.to_string())?;

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&directory)
            .spawn()
            .map_err(|error| error.to_string())?;
        Ok(directory.to_string_lossy().to_string())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = directory;
        Err("Opening backup folders is not supported on this operating system".to_string())
    }
}

#[tauri::command]
pub fn list_automatic_backups(
    app: AppHandle,
) -> Result<Vec<crate::backup::AutomaticBackupEntry>, String> {
    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();
    let directory = crate::backup::resolve_backup_dir(&settings);
    crate::backup::list_automatic_backups(&directory)
}

#[tauri::command]
pub async fn restore_automatic_backup(
    file_name: String,
    db: tauri::State<'_, Arc<Database>>,
    app: AppHandle,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();
    let directory = crate::backup::resolve_backup_dir(&settings);
    let path = crate::backup::resolve_automatic_backup_path(&directory, &file_name)?;
    let json = std::fs::read_to_string(&path).map_err(|error| error.to_string())?;
    let data: crate::models::BackupData =
        serde_json::from_str(&json).map_err(|error| error.to_string())?;
    import_backup(data, db, app).await
}

#[tauri::command]
pub async fn import_backup(
    data: crate::models::BackupData,
    db: tauri::State<'_, Arc<Database>>,
    app: AppHandle,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;
    let manager = app.state::<Arc<SettingsManager>>();
    let local_backup_settings = {
        let settings = manager.get();
        (
            settings.auto_backup_enabled,
            settings.auto_backup_folder,
            settings.auto_backup_retention,
            settings.first_used_at.clone(),
        )
    };

    // Use a transaction for maximum safety
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;

    // 1. Clear current data
    sqlx::query("DELETE FROM clips")
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    sqlx::query("DELETE FROM folders")
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    sqlx::query("DELETE FROM clip_images")
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;

    // 2. Restore Folders
    for folder in data.folders {
        sqlx::query("INSERT INTO folders (id, name, icon, color, is_system, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(folder.id)
            .bind(folder.name)
            .bind(folder.icon)
            .bind(folder.color)
            .bind(folder.is_system)
            .bind(folder.sort_order)
            .bind(folder.created_at)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    }

    // 3. Restore Clips
    for clip in data.clips {
        sqlx::query("INSERT INTO clips (uuid, clip_type, content, text_preview, content_hash, folder_id, is_deleted, is_thumbnail, source_app, source_icon, metadata, sort_order, is_pinned, pinned_at, created_at, last_accessed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(clip.uuid)
            .bind(clip.clip_type)
            .bind(clip.content)
            .bind(clip.text_preview)
            .bind(clip.content_hash)
            .bind(clip.folder_id)
            .bind(clip.is_deleted)
            .bind(clip.is_thumbnail)
            .bind(clip.source_app)
            .bind(clip.source_icon)
            .bind(clip.metadata)
            .bind(clip.sort_order)
            .bind(clip.is_pinned)
            .bind(clip.pinned_at)
            .bind(clip.created_at)
            .bind(clip.last_accessed)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    }

    // 4. Restore Images (Save them back to files to keep the optimization)
    for img in data.clip_images {
        let mut final_storage_kind = img.storage_kind.clone();
        let mut final_file_path = img.file_path.clone();

        if !img.full_content.is_empty() {
            // Re-persist to file if it was originally a file
            if let Ok(path) =
                crate::clipboard::persist_full_image_file(&img.clip_uuid, &img.full_content)
            {
                final_file_path = Some(path);
                final_storage_kind = "file".to_string();
            }
        }

        sqlx::query("INSERT INTO clip_images (clip_uuid, full_content, file_path, file_size, storage_kind, mime_type, created_at) VALUES (?, x'', ?, ?, ?, ?, ?)")
            .bind(img.clip_uuid)
            .bind(final_file_path)
            .bind(img.file_size)
            .bind(final_storage_kind)
            .bind(img.mime_type)
            .bind(img.created_at)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    }

    if let Some(progress) = data.progress.as_ref() {
        crate::progress::restore_snapshot(&mut tx, progress)
            .await
            .map_err(|e| e.to_string())?;
    }

    tx.commit().await.map_err(|e| e.to_string())?;
    let _ = cleanup_orphan_clip_image_files(pool).await;
    let _ = cleanup_orphan_clip_rich(pool).await;

    // 5. Restore Settings
    let mut restored_settings = data.settings;
    restored_settings.auto_backup_enabled = local_backup_settings.0;
    restored_settings.auto_backup_folder = local_backup_settings.1;
    restored_settings.auto_backup_retention = local_backup_settings.2;
    if restored_settings.first_used_at.is_none() {
        restored_settings.first_used_at = local_backup_settings.3;
    }
    manager.save(restored_settings).map_err(|e| e.to_string())?;
    {
        let mut stored = manager.get();
        if crate::secrets::migrate_plain_api_key(&mut stored) {
            let _ = manager.save(stored);
        }
    }
    crate::app_lock::apply_from_restored_settings(&app, &manager.get());
    let _ = enforce_storage_policy(app.clone(), db.inner().clone(), manager.get()).await;

    // 6. Notify main window to refresh
    let _ = app.emit("clipboard-change", ());
    crate::settings_manager::emit_changed(&app);

    Ok(())
}

fn sanitize_export_file_name(name: &str, fallback: &str) -> String {
    let sanitized: String = name
        .chars()
        .map(|character| match character {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            character if character.is_control() => '_',
            character => character,
        })
        .collect();
    let trimmed = sanitized.trim().trim_matches('.');
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.to_string()
    }
}

fn clip_export_stem(clip: &Clip) -> String {
    format!(
        "CyberPaste_{}",
        clip.created_at.format("%Y-%m-%d_%H-%M-%S")
    )
}

fn metadata_object(clip: &Clip) -> serde_json::Map<String, serde_json::Value> {
    clip.metadata
        .as_deref()
        .and_then(|metadata| serde_json::from_str(metadata).ok())
        .unwrap_or_default()
}

fn text_export_extension(clip: &Clip) -> &'static str {
    let metadata = metadata_object(clip);
    if metadata.get("format").and_then(|v| v.as_str()) == Some("html") {
        return "html";
    }
    match clip.clip_type.as_str() {
        "rtf" if metadata.get("converted") != Some(&serde_json::Value::Bool(true)) => "rtf",
        "url" => "url",
        _ => "txt",
    }
}

/// True when the clip stores raw HTML content from the clipboard's HTML
/// flavor. HTML lives inside the code category; the format metadata keeps the
/// rich behaviors (paste as HTML, rendered preview, .html export) working.
fn clip_is_rich_html(clip: &Clip) -> bool {
    metadata_object(clip)
        .get("format")
        .and_then(|v| v.as_str())
        == Some("html")
}

fn available_export_path(folder: &Path, file_name: &str) -> std::path::PathBuf {
    let candidate = folder.join(file_name);
    if !candidate.exists() {
        return candidate;
    }

    let path = Path::new(file_name);
    let stem = path.file_stem().and_then(|value| value.to_str()).unwrap_or("file");
    let extension = path.extension().and_then(|value| value.to_str());
    for index in 2.. {
        let candidate_name = match extension {
            Some(extension) => format!("{stem}_{index}.{extension}"),
            None => format!("{stem}_{index}"),
        };
        let candidate = folder.join(candidate_name);
        if !candidate.exists() {
            return candidate;
        }
    }
    unreachable!("the export path suffix range is unbounded")
}

#[tauri::command]
pub async fn export_clip(
    app: AppHandle,
    window: tauri::WebviewWindow,
    clip_id: String,
    dialog_title: String,
    suggested_file_name: Option<String>,
    // Translated filter labels. The renderer sends them because it owns the
    // catalogs; the English literals below only cover an older caller.
    filter_all_files: Option<String>,
    filter_png: Option<String>,
    filter_text: Option<String>,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<String, String> {
    crate::app_lock::require_unlocked()?;
    use tauri_plugin_dialog::DialogExt;

    let label_all_files = filter_all_files.as_deref().unwrap_or("All Files");
    let label_png = filter_png.as_deref().unwrap_or("PNG Image");
    let label_text = filter_text.as_deref().unwrap_or("Text or Web File");

    let file_dialog = || {
        let dialog = app.dialog().file();
        dialog.set_parent(&window)
    };

    let mut clip: Clip = sqlx::query_as(r#"SELECT * FROM clips WHERE uuid = ? AND is_deleted = 0"#)
        .bind(&clip_id)
        .fetch_optional(&db.pool)
        .await
        .map_err(|error| error.to_string())?
        .ok_or_else(|| "Clip not found".to_string())?;

    if clip.clip_type == "file" {
        let paths: Vec<String> =
            serde_json::from_slice(&clip.content).map_err(|_| "File paths are unavailable".to_string())?;
        if paths.is_empty() {
            return Err("File paths are unavailable".to_string());
        }
        let source_paths: Vec<&Path> = paths
            .iter()
            .map(Path::new)
            .filter(|path| path.is_file())
            .collect();
        if source_paths.len() != paths.len() {
            return Err("One or more original files are no longer available".to_string());
        }

        if source_paths.len() == 1 {
            let source = source_paths[0];
            let file_name = source
                .file_name()
                .and_then(|value| value.to_str())
                .unwrap_or("ClipboardFile");
            let target = {
                let _dialog_guard = crate::NativeDialogGuard::new();
                file_dialog()
                    .set_title(&dialog_title)
                    .add_filter(label_all_files, &["*"])
                    .set_file_name(file_name)
                    .blocking_save_file()
                    .ok_or_else(|| EXPORT_CANCELLED_ERROR.to_string())?
            };
            let target_path = Path::new(target.to_string().as_str()).to_path_buf();
            if target_path == source {
                return Err("The destination is the original file".to_string());
            }
            fs::copy(source, &target_path).map_err(|error| error.to_string())?;
            return Ok(target_path.to_string_lossy().to_string());
        }

        let folder = {
            let _dialog_guard = crate::NativeDialogGuard::new();
            file_dialog()
                .set_title(&dialog_title)
                .blocking_pick_folder()
                .ok_or_else(|| EXPORT_CANCELLED_ERROR.to_string())?
        };
        let folder_string = folder.to_string();
        let folder_path = Path::new(&folder_string);
        for source in source_paths {
            let file_name = source
                .file_name()
                .and_then(|value| value.to_str())
                .unwrap_or("ClipboardFile");
            let target = available_export_path(folder_path, file_name);
            fs::copy(source, &target).map_err(|error| error.to_string())?;
        }
        return Ok(folder_path.to_string_lossy().to_string());
    }

    let default_stem = clip_export_stem(&clip);
    let stem = sanitize_export_file_name(
        suggested_file_name.as_deref().unwrap_or(&default_stem),
        &default_stem,
    );

    if clip.clip_type == "image" {
        let image_content = load_full_image_content(&db.pool, &mut clip).await?;
        let file_name = if Path::new(&stem).extension().is_some() {
            stem
        } else {
            format!("{stem}.png")
        };
        let target = {
            let _dialog_guard = crate::NativeDialogGuard::new();
            file_dialog()
                .set_title(&dialog_title)
                .add_filter(label_png, &["png"])
                .set_file_name(&file_name)
                .blocking_save_file()
                .ok_or_else(|| EXPORT_CANCELLED_ERROR.to_string())?
        };
        let target_path = target.to_string();
        fs::write(&target_path, image_content).map_err(|error| error.to_string())?;
        return Ok(target_path);
    }

    let extension = text_export_extension(&clip);
    let file_name = if Path::new(&stem).extension().is_some() {
        stem
    } else {
        format!("{stem}.{extension}")
    };
    let mut content = clip.content;
    if clip.clip_type == "url" {
        let url = String::from_utf8_lossy(&content);
        content = format!("[InternetShortcut]\r\nURL={url}\r\n").into_bytes();
    }
    let target = {
        let _dialog_guard = crate::NativeDialogGuard::new();
        file_dialog()
            .set_title(&dialog_title)
            .add_filter(label_text, &[extension])
            .set_file_name(&file_name)
            .blocking_save_file()
            .ok_or_else(|| EXPORT_CANCELLED_ERROR.to_string())?
    };
    let target_path = target.to_string();
    fs::write(&target_path, content).map_err(|error| error.to_string())?;
    Ok(target_path)
}

#[tauri::command]
pub async fn save_text_to_file(
    app: AppHandle,
    window: tauri::WebviewWindow,
    content: String,
    dialog_title: String,
    suggested_file_name: String,
    // Translated filter labels, sent by the renderer like the dialog title.
    filter_html: Option<String>,
    filter_rtf: Option<String>,
    filter_text: Option<String>,
) -> Result<String, String> {
    crate::app_lock::require_unlocked()?;
    use tauri_plugin_dialog::DialogExt;

    let file_dialog = || {
        let dialog = app.dialog().file();
        dialog.set_parent(&window)
    };

    let file_name = sanitize_export_file_name(&suggested_file_name, "CyberPaste_Content.txt");
    let extension = Path::new(&file_name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("txt");
    let filter_name = match extension {
        "html" | "htm" => filter_html.as_deref().unwrap_or("HTML File"),
        "rtf" => filter_rtf.as_deref().unwrap_or("Rich Text File"),
        _ => filter_text.as_deref().unwrap_or("Text File"),
    };
    let target = {
        let _dialog_guard = crate::NativeDialogGuard::new();
        file_dialog()
            .set_title(&dialog_title)
            .add_filter(filter_name, &[extension])
            .set_file_name(&file_name)
            .blocking_save_file()
            .ok_or_else(|| EXPORT_CANCELLED_ERROR.to_string())?
    };
    let target_path = target.to_string();
    fs::write(&target_path, content).map_err(|error| error.to_string())?;
    Ok(target_path)
}

#[tauri::command]
pub async fn export_backup_to_file(
    db: tauri::State<'_, Arc<Database>>,
    app: AppHandle,
    window: tauri::WebviewWindow,
    dialog_title: String,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    use tauri_plugin_dialog::DialogExt;

    // 1. Get Backup Data
    let data = export_backup(db, app.clone()).await?;

    // 2. Open Save Dialog
    let file_path = {
        let _dialog_guard = crate::NativeDialogGuard::new();
        app.dialog()
            .file()
            .set_parent(&window)
            .set_title(&dialog_title)
            .add_filter("JSON", &["json"])
            .set_file_name("cyberpaste_backup.json")
            .blocking_save_file()
    };

    if let Some(path) = file_path {
        let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
        std::fs::write(path.to_string(), json).map_err(|e| e.to_string())?;
        Ok(())
    } else {
        Err(EXPORT_CANCELLED_ERROR.to_string())
    }
}

#[tauri::command]
pub async fn import_backup_from_file(
    db: tauri::State<'_, Arc<Database>>,
    app: AppHandle,
    window: tauri::WebviewWindow,
    dialog_title: String,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    use tauri_plugin_dialog::DialogExt;

    // 1. Open File Dialog
    let file_path = {
        let _dialog_guard = crate::NativeDialogGuard::new();
        app.dialog()
            .file()
            .set_parent(&window)
            .set_title(&dialog_title)
            .add_filter("JSON", &["json"])
            .blocking_pick_file()
    };

    if let Some(path) = file_path {
        let json = std::fs::read_to_string(path.to_string()).map_err(|e| e.to_string())?;
        let data: crate::models::BackupData =
            serde_json::from_str(&json).map_err(|e| e.to_string())?;

        import_backup(data, db, app).await?;
        Ok(())
    } else {
        Err(IMPORT_CANCELLED_ERROR.to_string())
    }
}

#[tauri::command]
pub fn open_devtools(window: tauri::WebviewWindow) {
    window.open_devtools();
}

#[tauri::command]
pub fn get_data_dir_path() -> Result<String, String> {
    Ok(crate::get_data_dir().to_string_lossy().to_string())
}

/// Validate a user-configured editor before spawning it. The value comes
/// from settings the renderer can write, so a compromised webview must not
/// turn it into arbitrary executable launch: only an existing file with an
/// executable extension is accepted, and never a shell, interpreter, or
/// shortcut that would resolve to one.
fn validate_editor_path(app_path: &str) -> Result<PathBuf, String> {
    let trimmed = app_path.trim();
    if trimmed.is_empty() {
        return Err("No editor path configured".to_string());
    }
    let path = PathBuf::from(trimmed);
    if path.is_dir() {
        return Err(format!("Editor path is a directory: {}", trimmed));
    }
    if !path.is_file() {
        return Err(format!("Editor not found: {}", trimmed));
    }
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .unwrap_or_default();
    if extension != "exe" {
        return Err(format!(
            "Editor must be an executable file (.exe), got extension '.{}'",
            extension
        ));
    }
    Ok(path)
}

fn validate_open_target(file_path: &str) -> Result<PathBuf, String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err("No file path provided".to_string());
    }
    let path = PathBuf::from(trimmed);
    if !path.is_file() {
        return Err(format!("File not found: {}", trimmed));
    }
    Ok(path)
}

/// Open a file through ShellExecuteW. This hands the path to the OS
/// association handler with no intermediate shell, so metacharacters in the
/// path cannot break out of quoting.
#[cfg(target_os = "windows")]
fn shell_open_file(path: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::w;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            windows::core::PCWSTR(wide.as_ptr()),
            None,
            None,
            SW_SHOWNORMAL,
        )
    };
    if result.0 as isize > 32 {
        Ok(())
    } else {
        Err(format!(
            "ShellExecute failed for {} (code {:?})",
            path.display(),
            result.0
        ))
    }
}

#[tauri::command]
pub fn open_with(app_path: String, file_path: String) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    log::info!(
        "open_with called: editor='{}', file='{}'",
        app_path,
        file_path
    );
    let target = validate_open_target(&file_path)?;
    #[cfg(target_os = "windows")]
    {
        if app_path.trim().is_empty() {
            shell_open_file(&target)?;
        } else {
            let editor = validate_editor_path(&app_path)?;
            std::process::Command::new(&editor)
                .arg(&target)
                .spawn()
                .map_err(|e| {
                    log::error!("Failed to spawn editor: {}", e);
                    e.to_string()
                })?;
        }
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = target;
        Err("Not supported on this OS".to_string())
    }
}

#[tauri::command]
pub fn show_item_in_folder(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        Command::new("explorer")
            .arg("/select,")
            .arg(path)
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Not supported on this OS".to_string())
    }
}

#[tauri::command]
pub async fn update_clip_content(
    app: AppHandle,
    db: tauri::State<'_, Arc<Database>>,
    clip_id: String,
    new_content: String,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;
    let manager = app.state::<Arc<SettingsManager>>();
    if let Err(limit_error) = crate::content_limits::validate_text_content(
        "text",
        new_content.as_bytes(),
        manager.get().max_clipboard_text_bytes,
    ) {
        return Err(
            serde_json::to_string(&limit_error).unwrap_or_else(|_| "content_limit_exceeded".to_string())
        );
    }

    // Update both content and text_preview (strip RTF if the saved blob is still RTF)
    let preview = if new_content.trim_start().starts_with("{\\rtf") {
        crate::clipboard::strip_rtf_tags(&new_content)
            .chars()
            .take(200)
            .collect::<String>()
    } else {
        new_content.chars().take(200).collect::<String>()
    };

    sqlx::query("UPDATE clips SET content = ?, text_preview = ? WHERE uuid = ?")
        .bind(new_content.as_bytes())
        .bind(preview)
        .bind(&clip_id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    // The edited text no longer corresponds to the stored rich flavors
    let _ = sqlx::query("DELETE FROM clip_rich WHERE clip_uuid = ?")
        .bind(&clip_id)
        .execute(pool)
        .await;

    Ok(())
}

#[tauri::command]
pub async fn center_window(window: tauri::WebviewWindow) -> Result<(), String> {
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .ok_or("No monitor found")?;
    let _scale_factor = monitor.scale_factor();
    let monitor_size = monitor.size();
    let monitor_pos = monitor.position();
    let window_size = window.inner_size().map_err(|e| e.to_string())?;

    let x = monitor_pos.x + (monitor_size.width as i32 - window_size.width as i32) / 2;
    // Keep current y
    let current_pos = window.outer_position().map_err(|e| e.to_string())?;

    let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
        x,
        y: current_pos.y,
    }));
    Ok(())
}

#[tauri::command]
pub fn play_clipboard_sound(sound_path: String) -> Result<(), String> {
    let path_to_play = if sound_path.is_empty() || sound_path == "default_capture" {
        crate::get_data_dir().join("capture_sound.wav").to_string_lossy().to_string()
    } else if sound_path == "default_duplicate" {
        crate::get_data_dir().join("duplicate_sound.wav").to_string_lossy().to_string()
    } else if sound_path == "default_startup" {
        crate::get_data_dir().join("activation_sound.wav").to_string_lossy().to_string()
    } else {
        sound_path
    };

    if !std::path::Path::new(&path_to_play).exists() {
        return Ok(());
    }

    // Use mciSendString for reliable playback of WAV and MP3
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::Media::Multimedia::mciSendStringW;

    let alias = "cyberpaste_sound";

    // Close any previous instance
    let close_cmd = format!("close {}", alias);
    let wide_close: Vec<u16> = OsStr::new(&close_cmd)
        .encode_wide()
        .chain(Some(0))
        .collect();
    unsafe {
        let _ = mciSendStringW(windows::core::PCWSTR(wide_close.as_ptr()), None, None);
    }

    let escaped_path = format!("\"{}\"", path_to_play.replace('"', "\"\""));

    // Open the file with mci
    let open_cmd = format!("open {} alias {}", escaped_path, alias);
    let wide_open: Vec<u16> = OsStr::new(&open_cmd).encode_wide().chain(Some(0)).collect();
    unsafe {
        let _ = mciSendStringW(windows::core::PCWSTR(wide_open.as_ptr()), None, None);
    }

    // Play asynchronously
    let play_cmd = format!("play {} notify", alias);
    let wide_play: Vec<u16> = OsStr::new(&play_cmd).encode_wide().chain(Some(0)).collect();
    unsafe {
        let _ = mciSendStringW(windows::core::PCWSTR(wide_play.as_ptr()), None, None);
    }

    Ok(())
}

#[tauri::command]
pub fn simulate_ctrl_v() -> Result<(), String> {
    simulate_ctrl_v_internal(None);
    Ok(())
}

pub fn simulate_ctrl_v_with_target(target_hwnd: isize) {
    simulate_ctrl_v_internal(Some(target_hwnd));
}

fn simulate_ctrl_v_internal(target_hwnd: Option<isize>) {
    #[cfg(target_os = "windows")]
    crate::clipboard::send_ctrl_v_paste_input(target_hwnd);
    #[cfg(not(target_os = "windows"))]
    let _ = target_hwnd;
}

use once_cell::sync::Lazy;
use parking_lot::Mutex;

// Toast backend originally derived from CyberSnap (originally OddSnap by jasperdevs),
// heavily rewritten for CyberPaste by CyberGems. GPL-3.0.
#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct ToastPayload {
    message: String,
    toast_type: String,
    #[serde(default)]
    bypass_quiet_hours: bool,
    clip_type: Option<String>,
    image_preview: Option<String>,
    clip_uuid: Option<String>,
    source_app: Option<String>,
    source_icon: Option<String>,
    #[serde(default)]
    limit_bytes: Option<usize>,
    #[serde(default)]
    content_bytes: Option<usize>,
    #[serde(default)]
    limit_reason: Option<String>,
    #[serde(default)]
    removed_count: Option<usize>,
    #[serde(default)]
    quota_bytes: Option<usize>,
    #[serde(default)]
    quota_over: Option<bool>,
    #[serde(default)]
    image_width: Option<u32>,
    #[serde(default)]
    image_height: Option<u32>,
}

static PENDING_TOAST: Lazy<Mutex<Option<ToastPayload>>> =
    Lazy::new(|| Mutex::new(None));
static TOAST_ACTIVE_MONITOR_POINT: Lazy<Mutex<Option<(i32, i32)>>> =
    Lazy::new(|| Mutex::new(None));
static TOAST_ACTIVE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn capture_toast_active_monitor_point(app: &AppHandle) -> Option<(i32, i32)> {
    #[cfg(windows)]
    {
        let toast_hwnd = app
            .get_webview_window("toast")
            .and_then(|w| w.hwnd().ok())
            .map(|h| windows::Win32::Foundation::HWND(h.0 as _));
        crate::window_position::resolve_active_monitor_point(toast_hwnd)
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        None
    }
}
static WELCOME_TOAST_ACTIVE: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);
static WELCOME_TOAST_HANDOFF_ACTIVE: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);
#[cfg(windows)]
static WELCOME_TOAST_PREVIOUS_FOREGROUND: std::sync::atomic::AtomicPtr<()> =
    std::sync::atomic::AtomicPtr::new(std::ptr::null_mut());

fn welcome_toast_guard_active(active: bool, handoff: bool) -> bool {
    active || handoff
}

pub(crate) fn is_welcome_toast_guard_active() -> bool {
    welcome_toast_guard_active(
        WELCOME_TOAST_ACTIVE.load(std::sync::atomic::Ordering::SeqCst),
        WELCOME_TOAST_HANDOFF_ACTIVE.load(std::sync::atomic::Ordering::SeqCst),
    )
}

#[cfg(windows)]
fn remember_welcome_toast_foreground(app: &tauri::AppHandle) {
    use std::sync::atomic::Ordering;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

    let foreground = unsafe { GetForegroundWindow() };
    let toast_hwnd = app
        .get_webview_window("toast")
        .and_then(|toast| toast.hwnd().ok())
        .map(|handle| HWND(handle.0 as _));
    let previous = if toast_hwnd.is_some_and(|toast| toast == foreground) {
        app.get_webview_window("main")
            .filter(|main| main.is_visible().unwrap_or(false))
            .and_then(|main| main.hwnd().ok())
            .map(|handle| HWND(handle.0 as _))
    } else {
        Some(foreground)
    };
    WELCOME_TOAST_PREVIOUS_FOREGROUND.store(
        previous.map_or(std::ptr::null_mut(), |hwnd| hwnd.0 as *mut ()),
        Ordering::SeqCst,
    );
}

fn welcome_toast_active_after_dispatch(
    current: bool,
    clip_type: Option<&str>,
    toast_type: &str,
) -> bool {
    clip_type == Some("welcome") || (current && toast_type == "update")
}

#[tauri::command]
pub async fn toast_ready(
    app: AppHandle,
    width: f64,
    height: f64,
) -> Result<Option<ToastPayload>, String> {
    let payload = {
        let mut lock = PENDING_TOAST.lock();
        lock.take()
    };

    if let Some(ref p) = payload {
        let _ = set_toast_position(app.clone(), width, height).await;

        // If this is the welcome toast, play the startup sound when the window is ready and displayed
        if p.clip_type == Some("welcome".to_string()) {
            use crate::settings_manager::SettingsManager;
            use std::sync::Arc;
            let manager = app.state::<Arc<SettingsManager>>();
            let settings = manager.get();
            if settings.startup_sound_enabled
                && !crate::quiet_hours::is_active(&settings)
                && !settings.notifications_paused()
            {
                let path_to_play = if settings.startup_sound_path.is_empty() {
                    let data_dir = crate::get_data_dir();
                    data_dir.join("activation_sound.wav").to_string_lossy().to_string()
                } else {
                    settings.startup_sound_path.clone()
                };
                let _ = play_clipboard_sound(path_to_play);
            }
        }
    }

    Ok(payload)
}

#[tauri::command]
pub async fn show_toast(
    app: AppHandle,
    message: String,
    toast_type: String,            // "success", "error", "info", "update"
    clip_type: Option<String>,     // "text", "image", "code", "rtf", "file", "url"
    image_preview: Option<String>, // base64 encoded tiny thumbnail for images
    clip_uuid: Option<String>,
    source_app: Option<String>,
    source_icon: Option<String>,
    bypass_quiet_hours: Option<bool>,
) -> Result<(), String> {
    dispatch_toast(
        app,
        ToastPayload {
            message,
            toast_type,
            bypass_quiet_hours: bypass_quiet_hours.unwrap_or(false),
            clip_type,
            image_preview,
            clip_uuid,
            source_app,
            source_icon,
            limit_bytes: None,
            content_bytes: None,
            limit_reason: None,
            removed_count: None,
            quota_bytes: None,
            quota_over: None,
            image_width: None,
            image_height: None,
        },
    )
    .await
}

pub async fn show_content_limit_toast(
    app: AppHandle,
    limit_error: crate::content_limits::ContentLimitExceeded,
) -> Result<(), String> {
    dispatch_toast(
        app,
        ToastPayload {
            message: String::new(),
            toast_type: "error".to_string(),
            bypass_quiet_hours: false,
            clip_type: Some("content_limit".to_string()),
            image_preview: None,
            clip_uuid: None,
            source_app: None,
            source_icon: None,
            limit_bytes: Some(limit_error.limit_bytes),
            content_bytes: Some(limit_error.content_bytes),
            limit_reason: None,
            removed_count: None,
            quota_bytes: None,
            quota_over: None,
            image_width: None,
            image_height: None,
        },
    )
    .await
}

pub async fn show_image_limit_toast(
    app: AppHandle,
    limit_error: crate::content_limits::ImageLimitExceeded,
) -> Result<(), String> {
    dispatch_toast(
        app,
        ToastPayload {
            message: String::new(),
            toast_type: "error".to_string(),
            bypass_quiet_hours: false,
            clip_type: Some("image_limit".to_string()),
            image_preview: None,
            clip_uuid: None,
            source_app: None,
            source_icon: None,
            limit_bytes: (limit_error.limit_bytes > 0).then_some(limit_error.limit_bytes),
            content_bytes: (limit_error.image_bytes > 0).then_some(limit_error.image_bytes),
            limit_reason: Some(limit_error.reason.to_string()),
            removed_count: None,
            quota_bytes: None,
            quota_over: None,
            image_width: Some(limit_error.width),
            image_height: Some(limit_error.height),
        },
    )
    .await
}

pub async fn show_storage_quota_toast(
    app: AppHandle,
    removed_count: usize,
    quota_bytes: usize,
    quota_over: bool,
) -> Result<(), String> {
    dispatch_toast(
        app,
        ToastPayload {
            message: String::new(),
            toast_type: "info".to_string(),
            bypass_quiet_hours: false,
            clip_type: Some("storage_quota".to_string()),
            image_preview: None,
            clip_uuid: None,
            source_app: None,
            source_icon: None,
            limit_bytes: None,
            content_bytes: None,
            limit_reason: None,
            removed_count: Some(removed_count),
            quota_bytes: Some(quota_bytes),
            quota_over: Some(quota_over),
            image_width: None,
            image_height: None,
        },
    )
    .await
}

async fn dispatch_toast(app: AppHandle, payload: ToastPayload) -> Result<(), String> {
    use crate::settings_manager::SettingsManager;
    use std::sync::Arc;
    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();
    let is_duplicate = payload.toast_type == "duplicate";
    let is_action_message = payload.toast_type != "update"
        && (payload.clip_type.is_none()
            || payload.clip_type.as_deref() == Some("welcome")
            || payload.clip_type.as_deref() == Some("content_limit")
            || payload.clip_type.as_deref() == Some("image_limit")
            || payload.clip_type.as_deref() == Some("storage_quota"));

    if is_duplicate {
        if !settings.duplicate_toast_enabled {
            return Ok(());
        }
    } else if !is_action_message && payload.toast_type != "update" {
        if !settings.toast_enabled {
            return Ok(());
        }
    }

    // Tray "Pause notifications": silence everything except error alerts while
    // the pause is active. Evaluated per toast, so timed pauses expire on their
    // own.
    if settings.notifications_paused() && payload.toast_type != "error" {
        return Ok(());
    }

    let payload = payload;
    if crate::quiet_hours::is_active(&settings)
        && payload.toast_type != "error"
        && !payload.bypass_quiet_hours
    {
        return Ok(());
    }

    if settings.app_lock_hide_toasts && crate::app_lock::is_locked() {
        let clip_like = payload.clip_uuid.is_some()
            || payload.image_preview.is_some()
            || matches!(
                payload.clip_type.as_deref(),
                Some("text" | "image" | "rtf" | "file" | "url" | "code")
            );
        if clip_like {
            return Ok(());
        }
    }

    if is_action_message && !settings.show_action_messages {
        return Ok(());
    }

    let window_label = "toast";
    let welcome_toast_active = welcome_toast_active_after_dispatch(
        WELCOME_TOAST_ACTIVE.load(std::sync::atomic::Ordering::SeqCst),
        payload.clip_type.as_deref(),
        &payload.toast_type,
    );
    if !WELCOME_TOAST_ACTIVE.load(std::sync::atomic::Ordering::SeqCst) && welcome_toast_active {
        #[cfg(windows)]
        remember_welcome_toast_foreground(&app);
    }

    *TOAST_ACTIVE_MONITOR_POINT.lock() = capture_toast_active_monitor_point(&app);
    {
        let mut lock = PENDING_TOAST.lock();
        *lock = Some(payload.clone());
    }
    TOAST_ACTIVE.store(true, std::sync::atomic::Ordering::SeqCst);

    if let Some(win) = app.get_webview_window(window_label) {
        let _ = win.set_focusable(false);
        ensure_toast_noactivate(&win);
        let is_welcome = payload.clip_type.as_deref() == Some("welcome");
        win.emit("update-toast", &payload).map_err(|e| e.to_string())?;

        // If this is the welcome toast and the window already exists, play the sound immediately
        if is_welcome {
            let settings = manager.get();
            if settings.startup_sound_enabled
                && !crate::quiet_hours::is_active(&settings)
                && !settings.notifications_paused()
            {
                let path_to_play = if settings.startup_sound_path.is_empty() {
                    let data_dir = crate::get_data_dir();
                    data_dir.join("activation_sound.wav").to_string_lossy().to_string()
                } else {
                    settings.startup_sound_path.clone()
                };
                let _ = play_clipboard_sound(path_to_play);
            }
        }
    } else {
        let webview_create_guard = crate::WEBVIEW_CREATE_LOCK
            .lock()
            .map_err(|_| "WebView creation lock poisoned".to_string())?;
        let result = crate::apply_test_webview2_args(tauri::WebviewWindowBuilder::new(
            &app,
            window_label,
            tauri::WebviewUrl::App("index.html?window=toast".into()),
        ))
        .title("CyberPaste Toast")
        .inner_size(300.0, 120.0)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .focusable(false)
        .visible(false) // hidden until positioned
        .build();
        drop(webview_create_guard);
        let toast_win = result.map_err(|e| format!("Failed to create toast window: {}", e))?;
        let _ = toast_win.set_focusable(false);
        ensure_toast_noactivate(&toast_win);
    }

    WELCOME_TOAST_ACTIVE.store(welcome_toast_active, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

pub fn force_hide_toast(app: &AppHandle) {
    let welcome_handoff = WELCOME_TOAST_ACTIVE.swap(false, std::sync::atomic::Ordering::SeqCst);
    if welcome_handoff {
        WELCOME_TOAST_HANDOFF_ACTIVE.store(true, std::sync::atomic::Ordering::SeqCst);
    }
    TOAST_ACTIVE.store(false, std::sync::atomic::Ordering::SeqCst);
    *PENDING_TOAST.lock() = None;
    *TOAST_ACTIVE_MONITOR_POINT.lock() = None;
    if let Some(win) = app.get_webview_window("toast") {
        if welcome_handoff {
            hide_toast_window_with_foreground_restore(app, &win);
        } else {
            hide_toast_window(&win);
        }
    } else if welcome_handoff {
        finish_welcome_toast_handoff();
    }
}

#[cfg(windows)]
fn finish_welcome_toast_handoff() {
    use std::sync::atomic::Ordering;
    WELCOME_TOAST_PREVIOUS_FOREGROUND.store(std::ptr::null_mut(), Ordering::SeqCst);
    WELCOME_TOAST_HANDOFF_ACTIVE.store(false, Ordering::SeqCst);
}

#[cfg(not(windows))]
fn finish_welcome_toast_handoff() {
    WELCOME_TOAST_HANDOFF_ACTIVE.store(false, std::sync::atomic::Ordering::SeqCst);
}

#[cfg(windows)]
fn restore_welcome_toast_foreground(app: &AppHandle, toast: windows::Win32::Foundation::HWND) {
    use std::sync::atomic::Ordering;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{IsWindow, SetForegroundWindow};

    let previous = WELCOME_TOAST_PREVIOUS_FOREGROUND.swap(std::ptr::null_mut(), Ordering::SeqCst);
    if previous.is_null() {
        return;
    }
    let previous = HWND(previous as _);
    if previous == toast || !unsafe { IsWindow(Some(previous)) }.as_bool() {
        return;
    }

    let owned_window = ["main", "settings", "about", "image_viewer"]
        .iter()
        .find_map(|label| {
            let window = app.get_webview_window(label)?;
            let hwnd = window.hwnd().ok().map(|handle| HWND(handle.0 as _))?;
            (hwnd == previous).then_some(window)
        });
    if let Some(window) = owned_window {
        if window.is_visible().unwrap_or(false) {
            crate::force_window_foreground(&window);
        }
    } else {
        unsafe {
            let _ = SetForegroundWindow(previous);
        }
    }
}

#[cfg(windows)]
fn hide_toast_window_with_foreground_restore(app: &AppHandle, win: &tauri::WebviewWindow) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetAncestor, GetForegroundWindow, ShowWindow, GA_ROOT, SW_HIDE,
    };

    let Ok(handle) = win.hwnd() else {
        hide_toast_window(win);
        finish_welcome_toast_handoff();
        return;
    };
    let hwnd_raw = handle.0 as isize;
    let app = app.clone();
    run_toast_on_ui_thread(win, move || {
        if TOAST_ACTIVE.load(std::sync::atomic::Ordering::SeqCst) {
            WELCOME_TOAST_HANDOFF_ACTIVE.store(false, std::sync::atomic::Ordering::SeqCst);
            return;
        }
        let toast = HWND(hwnd_raw as _);
        let foreground = unsafe { GetForegroundWindow() };
        let foreground_root = unsafe { GetAncestor(foreground, GA_ROOT) };
        let restore_foreground = foreground == toast || foreground_root == toast;

        unsafe {
            let _ = ShowWindow(toast, SW_HIDE);
        }
        if restore_foreground {
            restore_welcome_toast_foreground(&app, toast);
        }
        finish_welcome_toast_handoff();
    });
}

#[cfg(not(windows))]
fn hide_toast_window_with_foreground_restore(app: &AppHandle, win: &tauri::WebviewWindow) {
    let _ = app;
    hide_toast_window(win);
    finish_welcome_toast_handoff();
}

#[tauri::command]
pub async fn hide_toast(app: AppHandle) -> Result<(), String> {
    force_hide_toast(&app);
    Ok(())
}

#[tauri::command]
pub async fn click_toast(app: AppHandle, clip_uuid: String) -> Result<(), String> {
    force_hide_toast(&app);

    if crate::app_lock::is_locked() {
        if let Some(main_win) = app.get_webview_window("main") {
            crate::position_window_at_bottom(&main_win);
        }
        return Ok(());
    }

    if let Some(main_win) = app.get_webview_window("main") {
        crate::position_window_at_bottom(&main_win);
        let _ = main_win.emit("select-clip", clip_uuid);
    }
    Ok(())
}

#[tauri::command]
pub async fn set_toast_position(app: AppHandle, width: f64, height: f64) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("toast") {
        // Never allow stale async position/blur calls to make an empty toast visible.
        if !TOAST_ACTIVE.load(std::sync::atomic::Ordering::SeqCst) {
            hide_toast_window(&win);
            return Ok(());
        }
        let manager = app.state::<Arc<SettingsManager>>();
        let position_setting = manager.get().toast_position;
        let monitor_setting = manager.get().toast_monitor;

        let available_monitors = win.available_monitors().unwrap_or_default();
        let monitor = match crate::window_position::parse_toast_monitor_setting(&monitor_setting) {
            crate::window_position::ToastMonitorTarget::Active => {
                let active_point = (*TOAST_ACTIVE_MONITOR_POINT.lock())
                    .or_else(|| capture_toast_active_monitor_point(&app));
                #[cfg(windows)]
                {
                    if let Some((x, y)) = active_point {
                        crate::get_monitor_at_point(
                            &win,
                            windows::Win32::Foundation::POINT { x, y },
                        )
                        .or_else(|| win.primary_monitor().ok().flatten())
                        .or_else(|| win.current_monitor().ok().flatten())
                    } else {
                        win.primary_monitor()
                            .ok()
                            .flatten()
                            .or_else(|| win.current_monitor().ok().flatten())
                    }
                }
                #[cfg(not(windows))]
                {
                    let _ = active_point;
                    win.current_monitor()
                        .ok()
                        .flatten()
                        .or_else(|| win.primary_monitor().ok().flatten())
                }
            }
            crate::window_position::ToastMonitorTarget::Primary => win
                .primary_monitor()
                .ok()
                .flatten()
                .or_else(|| win.current_monitor().ok().flatten()),
            crate::window_position::ToastMonitorTarget::Index(zero_idx) => available_monitors
                .get(zero_idx)
                .cloned()
                .or_else(|| win.primary_monitor().ok().flatten())
                .or_else(|| win.current_monitor().ok().flatten()),
        };

        if let Some(monitor) = monitor {
            let scale_factor = monitor.scale_factor();
            let work_area = monitor.work_area();

            let w_px = (width * scale_factor) as u32;
            let h_px = (height * scale_factor) as u32;
            let _ = win.set_size(tauri::Size::Physical(tauri::PhysicalSize {
                width: w_px,
                height: h_px,
            }));

            let margin_x = (4.0 * scale_factor) as i32;
            let margin_y = (3.0 * scale_factor) as i32;

            let (target_x, target_y) = match position_setting.as_str() {
                "top-right" => (
                    work_area.position.x + work_area.size.width as i32 - w_px as i32 - margin_x,
                    work_area.position.y + margin_y,
                ),
                "top-left" => (work_area.position.x + margin_x, work_area.position.y + margin_y),
                "top-center" => (
                    work_area.position.x + (work_area.size.width as i32 - w_px as i32) / 2,
                    work_area.position.y + margin_y,
                ),
                "bottom-center" => (
                    work_area.position.x + (work_area.size.width as i32 - w_px as i32) / 2,
                    work_area.position.y + work_area.size.height as i32 - h_px as i32 - margin_y,
                ),
                "bottom-left" => (
                    work_area.position.x + margin_x,
                    work_area.position.y + work_area.size.height as i32 - h_px as i32 - margin_y,
                ),
                "bottom-right" => (
                    work_area.position.x + work_area.size.width as i32 - w_px as i32 - margin_x,
                    work_area.position.y + work_area.size.height as i32 - h_px as i32 - margin_y,
                ),
                "center-right" => (
                    work_area.position.x + work_area.size.width as i32 - w_px as i32 - margin_x,
                    work_area.position.y + (work_area.size.height as i32 - h_px as i32) / 2,
                ),
                "center-left" => (
                    work_area.position.x + margin_x,
                    work_area.position.y + (work_area.size.height as i32 - h_px as i32) / 2,
                ),
                // default to bottom-right
                _ => (
                    work_area.position.x + work_area.size.width as i32 - w_px as i32 - margin_x,
                    work_area.position.y + work_area.size.height as i32 - h_px as i32 - margin_y,
                ),
            };
            let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
                x: target_x,
                y: target_y,
            }));
            if TOAST_ACTIVE.load(std::sync::atomic::Ordering::SeqCst) {
                present_toast_noactivate(&win);
            } else {
                hide_toast_window(&win);
            }
        }
    }
    Ok(())
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct MonitorChoice {
    pub index: usize,
    pub friendly_name: Option<String>,
    pub width: u32,
    pub height: u32,
    pub is_primary: bool,
}

#[tauri::command]
pub fn get_monitors(window: tauri::WebviewWindow) -> Vec<MonitorChoice> {
    let monitors = window.available_monitors().unwrap_or_default();
    let primary = window.primary_monitor().ok().flatten();
    #[cfg(target_os = "windows")]
    let friendly_map = crate::window_position::windows_friendly_monitor_names();

    monitors
        .iter()
        .enumerate()
        .map(|(i, m)| {
            #[cfg(target_os = "windows")]
            let friendly_name = m
                .name()
                .and_then(|n| friendly_map.get(&n.to_uppercase()).cloned())
                .or_else(|| {
                    m.name()
                        .and_then(|n| crate::window_position::clean_monitor_friendly_name(n))
                });
            #[cfg(not(target_os = "windows"))]
            let friendly_name = m
                .name()
                .and_then(|n| crate::window_position::clean_monitor_friendly_name(n));

            let is_primary = primary.as_ref().is_some_and(|p| {
                p.position() == m.position() && p.size() == m.size() && p.name() == m.name()
            });

            MonitorChoice {
                index: i + 1,
                friendly_name,
                width: m.size().width,
                height: m.size().height,
                is_primary,
            }
        })
        .collect()
}

#[cfg(windows)]
fn toast_extended_styles(existing: isize) -> isize {
    use windows::Win32::UI::WindowsAndMessaging::{WS_EX_NOACTIVATE, WS_EX_TOPMOST};
    existing | WS_EX_NOACTIVATE.0 as isize | WS_EX_TOPMOST.0 as isize
}

#[cfg(windows)]
fn apply_toast_window_styles(hwnd: windows::Win32::Foundation::HWND) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE,
    };
    unsafe {
        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let next_style = toast_extended_styles(ex_style);
        if next_style != ex_style {
            let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, next_style);
        }
    }
}

fn ensure_toast_noactivate(win: &tauri::WebviewWindow) {
    #[cfg(windows)]
    if let Ok(handle) = win.hwnd() {
        let hwnd_raw = handle.0 as isize;
        let _ = win.run_on_main_thread(move || {
            apply_toast_window_styles(windows::Win32::Foundation::HWND(hwnd_raw as _));
        });
    }
    #[cfg(not(windows))]
    {
        let _ = win;
    }
}

#[cfg(windows)]
fn run_toast_on_ui_thread<F>(win: &tauri::WebviewWindow, apply: F)
where
    F: FnOnce() + Send + 'static,
{
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;

    let apply = Arc::new(Mutex::new(Some(apply)));
    let apply_on_ui = Arc::clone(&apply);
    let owner_thread = win
        .hwnd()
        .ok()
        .map(|handle| unsafe { GetWindowThreadProcessId(HWND(handle.0 as _), None) })
        .unwrap_or(0);
    if owner_thread == 0 || owner_thread == unsafe { GetCurrentThreadId() } {
        if let Some(apply) = apply.lock().take() {
            apply();
        }
        return;
    }

    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    if win
        .run_on_main_thread(move || {
            if let Some(apply) = apply_on_ui.lock().take() {
                apply();
            }
            let _ = tx.try_send(());
        })
        .is_ok()
    {
        let _ = rx.recv_timeout(std::time::Duration::from_millis(500));
    } else if let Some(apply) = apply.lock().take() {
        apply();
    }
}

// SW_SHOWNA leaves tao's cached visibility false, so hiding must use the HWND directly.
fn hide_toast_window(win: &tauri::WebviewWindow) {
    #[cfg(windows)]
    if let Ok(handle) = win.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE};
        let hwnd_raw = handle.0 as isize;
        run_toast_on_ui_thread(win, move || unsafe {
            if !TOAST_ACTIVE.load(std::sync::atomic::Ordering::SeqCst) {
                let _ = ShowWindow(HWND(hwnd_raw as _), SW_HIDE);
            }
        });
        return;
    }
    let _ = win.hide();
}

// Apply topmost and non-activating styles in the same UI-thread operation that shows the toast.
fn present_toast_noactivate(win: &tauri::WebviewWindow) {
    #[cfg(windows)]
    if let Ok(handle) = win.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{
            SetWindowPos, ShowWindow, HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE,
            SWP_NOSIZE, SW_SHOWNA,
        };
        let hwnd_raw = handle.0 as isize;
        let _ = win.run_on_main_thread(move || {
            if !TOAST_ACTIVE.load(std::sync::atomic::Ordering::SeqCst) {
                return;
            }
            let hwnd = HWND(hwnd_raw as _);
            apply_toast_window_styles(hwnd);
            unsafe {
                let _ = SetWindowPos(
                    hwnd,
                    Some(HWND_NOTOPMOST),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                );
                let _ = SetWindowPos(
                    hwnd,
                    Some(HWND_TOPMOST),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                );
                let _ = ShowWindow(hwnd, SW_SHOWNA);
            }
        });
    }
    #[cfg(not(windows))]
    {
        let _ = win.set_always_on_top(true);
        let _ = win.show();
    }
}

/// Present the image viewer above the main clipboard UI.
///
/// The main window is frequently always-on-top (float-above-taskbar / pinned),
/// so a non-pinned viewer would otherwise open behind it. We dismiss the main
/// window first, then show + focus the viewer without forcing always-on-top.
fn present_image_viewer(app: &AppHandle, win: &tauri::WebviewWindow) {
    if let Some(main) = app.get_webview_window("main") {
        match main.is_visible() {
            Ok(true) => {
                crate::skip_lock_on_next_hide();
                crate::animate_window_hide(&main, None);
            }
            Ok(false) => {}
            Err(e) => log::warn!("Could not read main window visibility: {}", e),
        }
    }

    let _ = win.unminimize();
    if let (Ok(pos), Ok(factor)) = (win.inner_position(), win.scale_factor()) {
        let logical_pos = pos.to_logical::<f64>(factor);
        if !crate::is_logical_point_on_any_monitor(win, logical_pos.x, logical_pos.y) {
            let _ = win.center();
        }
    }
    let _ = win.show();
    let _ = win.set_focus();
}

#[tauri::command]
pub async fn open_image_viewer(app: AppHandle, clip_id: String) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    log::info!("open_image_viewer called for clip_id: {}", clip_id);
    let window_label = "image_viewer";
    if let Some(win) = app.get_webview_window(window_label) {
        log::info!("Reusing existing image-viewer window");
        win.emit("update-viewer-clip", clip_id).ok();
        present_image_viewer(&app, &win);
        return Ok(());
    }

    log::info!("Creating new image-viewer window");
    let manager = app.state::<Arc<crate::settings_manager::SettingsManager>>();
    let settings = manager.get();
    let reference_window = app.get_webview_window("main");

    let width = settings.viewer_window_width;
    let height = settings.viewer_window_height;

    let saved_pos = match (settings.viewer_window_x, settings.viewer_window_y) {
        (Some(x), Some(y)) => Some((x as f64, y as f64)),
        _ => None,
    };

    // Monitor that owns the viewer: the one holding the saved position, else the
    // one under the cursor.
    let viewer_monitor = reference_window.as_ref().and_then(|ref_win| {
        saved_pos
            .and_then(|(x, y)| crate::monitor_for_logical_point(ref_win, x, y))
            .or_else(|| crate::get_monitor_at_cursor(ref_win))
    });

    // A viewer saved as maximized is built at the target monitor's work area so
    // the trailing maximize() has nothing to animate: no visible size jump.
    let maximized_rect = if settings.viewer_window_maximized {
        viewer_monitor.as_ref().map(|m| {
            let scale = m.scale_factor().max(0.1);
            let area = m.work_area();
            (
                area.position.x as f64 / scale,
                area.position.y as f64 / scale,
                area.size.width as f64 / scale,
                area.size.height as f64 / scale,
            )
        })
    } else {
        None
    };

    let position = if let Some((x, y, _, _)) = maximized_rect {
        Some((x, y))
    } else if let Some(ref_win) = &reference_window {
        saved_pos
            .filter(|(x, y)| crate::is_logical_point_on_any_monitor(ref_win, *x, *y))
            .or_else(|| {
                viewer_monitor
                    .as_ref()
                    .map(|m| crate::logical_center_on_monitor(m, width, height))
            })
    } else {
        saved_pos
    };

    let (initial_width, initial_height) = match maximized_rect {
        Some((_, _, w, h)) => (w, h),
        None => (width, height),
    };

    let theme_mode = if settings.theme == "dark" || settings.theme == "cyberpaste" {
        tauri::Theme::Dark
    } else if settings.theme == "light" {
        tauri::Theme::Light
    } else {
        tauri::Theme::Dark
    };

    // WebView2 suspends rendering while the window is hidden, so the first
    // frames after show() are painted by the native window/webview background.
    // Using the viewer's own theme color there turns that gap into the viewer
    // surface instead of a white flash.
    let viewer_background = if settings.theme == "light" {
        tauri::webview::Color(244, 244, 245, 255)
    } else {
        tauri::webview::Color(13, 15, 23, 255)
    };

    let mut builder = crate::apply_test_webview2_args(tauri::WebviewWindowBuilder::new(
        &app,
        window_label,
        tauri::WebviewUrl::App(format!("index.html?clip_id={}", clip_id).into()),
    ))
    .title("CyberPaste Viewer")
    .inner_size(initial_width, initial_height)
    .min_inner_size(300.0, 200.0)
    .decorations(false)
    .transparent(false)
    .theme(Some(theme_mode))
    .background_color(viewer_background)
    // Never ask tao for a maximized window here: on Windows (tao 0.35) the
    // maximize is applied with ShowWindow, which reveals the window while it is
    // still blank, and WebView2 needs a moment to paint. The frontend maximizes
    // the window right after showing it, already themed.
    .visible(false)
    .always_on_top(false);

    if let Some((x, y)) = position {
        builder = builder.position(x, y);
    } else {
        builder = builder.center();
    }

    let preloader_generation = show_window_preloader(&app, "image_viewer", viewer_monitor.as_ref(), &settings);
    wait_for_window_preloader_show(preloader_generation).await;

    let webview_create_guard = match crate::WEBVIEW_CREATE_LOCK.lock() {
        Ok(guard) => guard,
        Err(_) => {
            close_window_preloader(&app, Some("image_viewer"), None);
            return Err("WebView creation lock poisoned".to_string());
        }
    };
    let result = builder.build();
    drop(webview_create_guard);
    let _win = match result {
        Ok(win) => win,
        Err(e) => {
            close_window_preloader(&app, Some("image_viewer"), None);
            log::error!("Failed to build image-viewer window: {}", e);
            return Err(e.to_string());
        }
    };

    // For new windows the frontend will call show() after the theme is
    // applied, so we only need to hide the main window here.  The reuse
    // path (line 4943) still calls present_image_viewer which shows the
    // already-themed existing window immediately.
    if let Some(main) = app.get_webview_window("main") {
        match main.is_visible() {
            Ok(true) => {
                crate::skip_lock_on_next_hide();
                crate::animate_window_hide(&main, None);
            }
            Ok(false) => {}
            Err(e) => log::warn!("Could not read main window visibility: {}", e),
        }
    }

    Ok(())
}

#[tauri::command]
pub async fn open_image_in_system_viewer(
    app: AppHandle,
    clip_id: String,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    log::info!("open_image_in_system_viewer called for clip_id: {}", clip_id);
    let pool = &db.pool;

    let clip: Option<Clip> = sqlx::query_as(r#"SELECT * FROM clips WHERE uuid = ?"#)
        .bind(&clip_id)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;

    let Some(mut clip) = clip else {
        return Err("Clip not found".to_string());
    };

    let mut file_path: Option<String> =
        sqlx::query_scalar(r#"SELECT file_path FROM clip_images WHERE clip_uuid = ?"#)
            .bind(&clip.uuid)
            .fetch_optional(pool)
            .await
            .unwrap_or(None);

    if file_path.is_none() || file_path.as_ref().map(|p| !std::path::Path::new(p).exists()).unwrap_or(true) {
        let full = load_full_image_content(pool, &mut clip).await?;
        if let Ok(path) = crate::clipboard::persist_full_image_file(&clip.uuid, &full) {
            let _ = sqlx::query("UPDATE clip_images SET file_path = ?, storage_kind = 'file' WHERE clip_uuid = ?")
                .bind(&path)
                .bind(&clip.uuid)
                .execute(pool)
                .await;
            file_path = Some(path);
        }
    }

    let Some(path_to_open) = file_path else {
        return Err("Could not obtain image file path".to_string());
    };

    let manager = app.state::<Arc<crate::settings_manager::SettingsManager>>();
    let settings = manager.get();
    let editor_path = settings.image_editor_path.trim().to_string();

    open_with(editor_path, path_to_open)
}

#[tauri::command]
pub async fn run_ocr_for_clip(
    app: AppHandle,
    clip_id: String,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<String, String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    // 1. Fetch clip
    let mut clip: Clip = sqlx::query_as(r#"SELECT * FROM clips WHERE uuid = ?"#)
        .bind(&clip_id)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Clip not found".to_string())?;

    if clip.clip_type != "image" {
        return Err("OCR is only supported for image clips".to_string());
    }

    // 2. Load image bytes
    let image_bytes = load_full_image_content(pool, &mut clip).await?;

    // 3. Run OCR
    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();
    let language_tag = Some(settings.language.as_str());
    let ocr_text = crate::ocr::run_ocr(&image_bytes, language_tag).await?;

    // 4. Update Metadata and text_preview
    let mut metadata: serde_json::Value = if let Some(ref meta_str) = clip.metadata {
        serde_json::from_str(meta_str).unwrap_or(serde_json::json!({}))
    } else {
        serde_json::json!({})
    };

    metadata["ocr_text"] = serde_json::json!(ocr_text);
    let new_metadata_str = metadata.to_string();

    sqlx::query("UPDATE clips SET text_preview = ?, metadata = ? WHERE uuid = ?")
        .bind(&ocr_text)
        .bind(&new_metadata_str)
        .bind(&clip_id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;

    // 5. Emit events to refresh UI
    let _ = app.emit("clipboard-change", ());
    let _ = app.emit("update-viewer-clip", &clip_id);

    Ok(ocr_text)
}

#[tauri::command]
pub async fn update_ocr_text(
    app: AppHandle,
    clip_id: String,
    new_text: String,
    db: tauri::State<'_, Arc<Database>>,
) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    let pool = &db.pool;

    let clip: Option<Clip> = sqlx::query_as(r#"SELECT * FROM clips WHERE uuid = ?"#)
        .bind(&clip_id)
        .fetch_optional(pool)
        .await
        .map_err(|e| e.to_string())?;

    if let Some(clip) = clip {
        let mut metadata: serde_json::Value = if let Some(ref meta_str) = clip.metadata {
            serde_json::from_str(meta_str).unwrap_or(serde_json::json!({}))
        } else {
            serde_json::json!({})
        };

        metadata["ocr_text"] = serde_json::json!(new_text);
        let new_metadata_str = metadata.to_string();

        sqlx::query("UPDATE clips SET text_preview = ?, metadata = ? WHERE uuid = ?")
            .bind(&new_text)
            .bind(&new_metadata_str)
            .bind(&clip_id)
            .execute(pool)
            .await
            .map_err(|e| e.to_string())?;

        // Emit events to refresh UI
        let _ = app.emit("clipboard-change", ());
        let _ = app.emit("update-viewer-clip", &clip_id);
    }

    Ok(())
}

#[tauri::command]
pub fn toggle_clipboard_monitoring(app: AppHandle) -> Result<bool, String> {
    use std::sync::atomic::Ordering;
    let current = crate::clipboard::CLIPBOARD_MONITORING_PAUSED.load(Ordering::SeqCst);
    let new_val = !current;
    crate::clipboard::CLIPBOARD_MONITORING_PAUSED.store(new_val, Ordering::SeqCst);
    
    // Rebuild the tray menu to reflect the new state (checked state / pause/resume text)
    let _ = crate::rebuild_tray_menu(&app);
    let _ = app.emit("clipboard-pause-changed", new_val);
    let _ = app.emit("clipboard-monitoring-state-changed", new_val);
    
    Ok(new_val)
}

#[tauri::command]
pub fn is_clipboard_monitoring_paused() -> bool {
    use std::sync::atomic::Ordering;
    crate::clipboard::CLIPBOARD_MONITORING_PAUSED.load(Ordering::SeqCst)
}

// ── Custom HTML tray menu ──────────────────────────────────────────────

#[derive(Clone, serde::Serialize)]
pub struct TrayMenuState {
    pub version: String,
    pub hotkey: String,
    pub is_visible: bool,
    pub is_paused: bool,
    pub update_available: bool,
    pub language: String,
    pub show_app_recommendations: bool,
    pub lock_enabled: bool,
    pub locked: bool,
    pub notifications_paused: bool,
    pub notifications_pause_until: Option<String>,
    pub notifications_pause_permanent: bool,
    pub flyout_side: String,
    pub vertical_align: String,
}

static TRAY_MENU_ANCHOR: std::sync::Mutex<Option<(i32, i32)>> = std::sync::Mutex::new(None);
static TRAY_MENU_WATCH_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static TRAY_MENU_IGNORE_OUTSIDE_UNTIL_MS: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);
/// Set when a cold-created window still needs to be positioned+shown by `tray_menu_ready`.
static TRAY_MENU_PENDING_SHOW: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);
/// About claims a tray check by timestamp, even if its webview was still loading
/// when the event was sent. Unclaimed requests expire.
static PENDING_ABOUT_UPDATE_CHECK_MS: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);

/// Logical size of the floating window preloader card (PreloaderWindow.tsx).
const WINDOW_PRELOADER_WIDTH: f64 = 340.0;
const WINDOW_PRELOADER_HEIGHT: f64 = 164.0;

/// Payload sent to the preloader window with the target and face to paint.
#[derive(Clone, serde::Serialize)]
struct WindowPreloaderUpdate {
    generation: u64,
    target: String,
    theme: String,
    tint: String,
    language: String,
    version: String,
}

/// (generation, target window label) of the preloader currently owned or on screen.
static WINDOW_PRELOADER_STATE: std::sync::Mutex<Option<(u64, String)>> =
    std::sync::Mutex::new(None);
static WINDOW_PRELOADER_GEN: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);
/// Latest update payload, re-sent if the preloader listener mounts after the trigger.
static WINDOW_PRELOADER_UPDATE: std::sync::Mutex<Option<WindowPreloaderUpdate>> =
    std::sync::Mutex::new(None);
/// Generation waiting to be shown (0 = none). Set by `show_window_preloader`,
/// cleared when the preloader acknowledges the update or the fallback fires.
static WINDOW_PRELOADER_PENDING_SHOW: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);
/// Generation whose update still needs to be emitted once the listener mounts.
static WINDOW_PRELOADER_PENDING_EMIT: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);
/// True once the preloader page has mounted and attached its update listener.
static WINDOW_PRELOADER_MOUNTED: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

fn encode_query_value(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(byte as char)
            }
            _ => encoded.push_str(&format!("%{:02X}", byte)),
        }
    }
    encoded
}

/// Hide the preloader window when it belongs to `target` and/or `generation`.
/// Passing `None` matches any preloader (used for failure cleanup and timeouts).
/// The webview stays alive (hidden) so the next window reveals it instantly.
fn close_window_preloader(app: &AppHandle, target: Option<&str>, generation: Option<u64>) {
    if let Ok(mut state) = WINDOW_PRELOADER_STATE.lock() {
        let matches = state.as_ref().map_or(false, |(current_gen, current_target)| {
            generation.map_or(true, |gen| gen == *current_gen)
                && target.map_or(true, |name| name == current_target)
        });
        if !matches {
            return;
        }
        *state = None;
    }
    WINDOW_PRELOADER_PENDING_SHOW.store(0, Ordering::SeqCst);
    WINDOW_PRELOADER_PENDING_EMIT.store(0, Ordering::SeqCst);
    if let Some(win) = app.get_webview_window("preloader") {
        let _ = win.hide();
    }
}

/// Dismiss the preloader from Rust code (the main window reveal path).
pub(crate) fn dismiss_window_preloader_for(app: &AppHandle, target: &str) {
    close_window_preloader(app, Some(target), None);
}

fn schedule_window_preloader_timeout(app: &AppHandle, generation: u64, timeout_secs: u64) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(timeout_secs)).await;
        close_window_preloader(&app, None, Some(generation));
    });
}

fn reveal_window_preloader_if_pending(app: &AppHandle, generation: u64) {
    if WINDOW_PRELOADER_PENDING_SHOW
        .compare_exchange(generation, 0, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }
    if let Some(win) = app.get_webview_window("preloader") {
        let _ = win.show();
    }
}

fn schedule_window_preloader_fallback(app: &AppHandle, generation: u64, delay_ms: u64) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
        reveal_window_preloader_if_pending(&app, generation);
    });
}

fn position_window_preloader(win: &tauri::WebviewWindow, monitor: Option<&tauri::Monitor>) {
    if let Some(monitor) = monitor {
        let (x, y) =
            crate::logical_center_on_monitor(monitor, WINDOW_PRELOADER_WIDTH, WINDOW_PRELOADER_HEIGHT);
        let _ = win.set_position(tauri::Position::Logical(tauri::LogicalPosition { x, y }));
    } else {
        let _ = win.center();
    }
}

/// Builds the preloader window. Callers must hold `WEBVIEW_CREATE_LOCK` from
/// the existence check through this call so warm-up and an early trigger cannot
/// build two windows with the same label.
fn create_window_preloader_window(
    app: &AppHandle,
    target: &str,
    theme: &str,
    tint: &str,
    language: &str,
    version: &str,
    visible: bool,
    monitor: Option<&tauri::Monitor>,
) -> Result<tauri::WebviewWindow, String> {
    let url = format!(
        "preloader.html?target={}&theme={}&tint={}&lang={}&version={}",
        encode_query_value(target),
        encode_query_value(theme),
        encode_query_value(tint),
        encode_query_value(language),
        encode_query_value(version),
    );

    let mut builder = crate::apply_test_webview2_args(tauri::WebviewWindowBuilder::new(
        app,
        "preloader",
        tauri::WebviewUrl::App(url.into()),
    ))
    .title("CyberPaste")
    .inner_size(WINDOW_PRELOADER_WIDTH, WINDOW_PRELOADER_HEIGHT)
    .resizable(false)
    .maximizable(false)
    .minimizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focusable(false)
    .focused(false)
    .visible(visible);

    if let Some(monitor) = monitor {
        let (x, y) = crate::logical_center_on_monitor(
            monitor,
            WINDOW_PRELOADER_WIDTH,
            WINDOW_PRELOADER_HEIGHT,
        );
        builder = builder.position(x, y);
    } else {
        builder = builder.center();
    }

    let win = builder
        .build()
        .map_err(|error| format!("Failed to create the window preloader: {}", error))?;
    crate::suppress_window_border(&win);
    ensure_toast_noactivate(&win);
    Ok(win)
}

/// Arms an existing (warm) preloader window for `generation`: position it,
/// deliver the update (or queue it until the page mounts), and schedule the
/// reveal fallback and timeout.
fn arm_window_preloader(
    app: &AppHandle,
    win: &tauri::WebviewWindow,
    target: &str,
    monitor: Option<&tauri::Monitor>,
    generation: u64,
    update: &WindowPreloaderUpdate,
) -> u64 {
    position_window_preloader(win, monitor);
    WINDOW_PRELOADER_PENDING_SHOW.store(generation, Ordering::SeqCst);
    if WINDOW_PRELOADER_MOUNTED.load(Ordering::SeqCst) {
        WINDOW_PRELOADER_PENDING_EMIT.store(0, Ordering::SeqCst);
        let _ = win.emit("preloader-update", update);
        schedule_window_preloader_fallback(app, generation, 160);
    } else {
        // The page is still mounting; it asks for the pending update in
        // `window_preloader_mounted` right after attaching its listener.
        WINDOW_PRELOADER_PENDING_EMIT.store(generation, Ordering::SeqCst);
        schedule_window_preloader_fallback(app, generation, 1200);
    }
    schedule_window_preloader_timeout(
        app,
        generation,
        if target == "main" { 45 } else { 15 },
    );
    generation
}

/// Show the CyberSnap-style floating preloader card centered on `monitor` while a
/// window (main, Settings, About, Viewer) boots. It never takes focus or the
/// taskbar slot; the target window dismisses it right after its first show().
///
/// A warmed preloader window is updated in place: Rust sends the payload, the
/// page commits it synchronously and acknowledges, and only then is the window
/// revealed. That keeps the path from click to visible card to a few frames.
fn show_window_preloader(
    app: &AppHandle,
    target: &str,
    monitor: Option<&tauri::Monitor>,
    settings: &AppSettings,
) -> u64 {
    let generation = WINDOW_PRELOADER_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let update = WindowPreloaderUpdate {
        generation,
        target: target.to_string(),
        theme: crate::normalize_theme(&settings.theme).to_string(),
        tint: settings.tint.clone(),
        language: settings.language.clone(),
        version: app.package_info().version.to_string(),
    };
    if let Ok(mut slot) = WINDOW_PRELOADER_UPDATE.lock() {
        *slot = Some(update.clone());
    }
    if let Ok(mut state) = WINDOW_PRELOADER_STATE.lock() {
        *state = Some((generation, target.to_string()));
    }

    if let Some(win) = app.get_webview_window("preloader") {
        return arm_window_preloader(app, &win, target, monitor, generation, &update);
    }

    // Cold path (the preloader was never warmed) or a trigger that raced the
    // warm-up build. Serialize with warm_window_preloader so a window created
    // while we wait is reused instead of building a duplicate label.
    let create_guard = match crate::WEBVIEW_CREATE_LOCK.lock() {
        Ok(guard) => guard,
        Err(_) => {
            log::warn!("WebView creation lock poisoned while opening the window preloader");
            if let Ok(mut state) = WINDOW_PRELOADER_STATE.lock() {
                *state = None;
            }
            return generation;
        }
    };
    if let Some(win) = app.get_webview_window("preloader") {
        drop(create_guard);
        return arm_window_preloader(app, &win, target, monitor, generation, &update);
    }
    WINDOW_PRELOADER_MOUNTED.store(false, Ordering::SeqCst);
    WINDOW_PRELOADER_PENDING_SHOW.store(0, Ordering::SeqCst);
    WINDOW_PRELOADER_PENDING_EMIT.store(0, Ordering::SeqCst);
    let result = create_window_preloader_window(
        app,
        &update.target,
        &update.theme,
        &update.tint,
        &update.language,
        &update.version,
        true,
        monitor,
    );
    drop(create_guard);
    match result {
        Ok(_win) => {
            schedule_window_preloader_timeout(
                app,
                generation,
                if target == "main" { 45 } else { 15 },
            );
            if target == "main" {
                // The main window may have become visible while the preloader
                // webview was being created; hide it right away in that case.
                let main_visible = app
                    .get_webview_window("main")
                    .map_or(false, |main| main.is_visible().unwrap_or(false));
                if main_visible {
                    close_window_preloader(app, Some("main"), None);
                }
            }
        }
        Err(error) => {
            log::warn!("{}", error);
            if let Ok(mut state) = WINDOW_PRELOADER_STATE.lock() {
                *state = None;
            }
        }
    }
    generation
}

/// Give the event loop a brief chance to deliver the preloader update and run
/// `window_preloader_ready` before the synchronous target window build occupies
/// it. Without this yield the card only appears with the target window.
async fn wait_for_window_preloader_show(generation: u64) {
    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(120);
    while WINDOW_PRELOADER_PENDING_SHOW.load(Ordering::SeqCst) == generation
        && std::time::Instant::now() < deadline
    {
        tokio::time::sleep(std::time::Duration::from_millis(2)).await;
    }
}

/// Pre-create the preloader window (hidden) so Settings, About and the Viewer
/// reveal their card without paying the WebView2 creation cost on click.
pub async fn warm_window_preloader(app: AppHandle) -> Result<(), String> {
    if app.get_webview_window("preloader").is_some() {
        return Ok(());
    }
    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();
    let version = app.package_info().version.to_string();
    let theme = crate::normalize_theme(&settings.theme).to_string();
    let create_guard = crate::WEBVIEW_CREATE_LOCK.lock().map_err(|_| {
        "WebView creation lock poisoned while warming the window preloader".to_string()
    })?;
    if app.get_webview_window("preloader").is_some() {
        return Ok(());
    }
    WINDOW_PRELOADER_MOUNTED.store(false, Ordering::SeqCst);
    WINDOW_PRELOADER_PENDING_SHOW.store(0, Ordering::SeqCst);
    WINDOW_PRELOADER_PENDING_EMIT.store(0, Ordering::SeqCst);
    create_window_preloader_window(
        &app,
        "settings",
        &theme,
        &settings.tint,
        &settings.language,
        &version,
        false,
        None,
    )?;
    drop(create_guard);
    Ok(())
}

/// Show the preloader card while the main window boots on a cold launch.
pub async fn show_startup_window_preloader(app: AppHandle) -> Result<(), String> {
    if app.get_webview_window("preloader").is_some() {
        return Ok(());
    }
    let main = app.get_webview_window("main");
    if main
        .as_ref()
        .map_or(true, |win| win.is_visible().unwrap_or(false))
    {
        return Ok(());
    }
    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();
    let monitor = main.as_ref().and_then(crate::get_monitor_at_cursor);
    show_window_preloader(&app, "main", monitor.as_ref(), &settings);
    Ok(())
}

/// Called by the preloader page once its update listener is attached.
#[tauri::command]
pub fn window_preloader_mounted(app: AppHandle) {
    WINDOW_PRELOADER_MOUNTED.store(true, Ordering::SeqCst);
    let pending_emit = WINDOW_PRELOADER_PENDING_EMIT.swap(0, Ordering::SeqCst);
    if pending_emit == 0 || pending_emit != WINDOW_PRELOADER_PENDING_SHOW.load(Ordering::SeqCst) {
        return;
    }
    let update = WINDOW_PRELOADER_UPDATE
        .lock()
        .ok()
        .and_then(|slot| slot.clone());
    if let (Some(update), Some(win)) = (update, app.get_webview_window("preloader")) {
        if update.generation == pending_emit {
            let _ = win.emit("preloader-update", &update);
            schedule_window_preloader_fallback(&app, pending_emit, 160);
        }
    }
}

/// Called by the preloader page after it committed the update synchronously.
#[tauri::command]
pub fn window_preloader_ready(app: AppHandle, generation: u64) {
    reveal_window_preloader_if_pending(&app, generation);
}

/// Called by Settings, About and the Viewer once their window has been shown.
#[tauri::command]
pub fn dismiss_window_preloader(app: AppHandle, target: String) {
    close_window_preloader(&app, Some(&target), None);
}

/// Logical width of the menu card (MENU_WIDTH in TrayMenuWindow.tsx).
const TRAY_MENU_WIDTH: f64 = 268.0;
const TRAY_MENU_FLYOUT_EXTRA_W: f64 = 364.0; // 360px Help flyout card + 4px gap
/// Transparent bleed around the card for the CSS box-shadow (SHADOW_PAD in TrayMenuWindow.tsx).
/// Must be >= the shadow's max extent (offset-y 6px + blur 20px = 26px at the bottom).
const TRAY_MENU_SHADOW_PAD: f64 = 26.0;
const TRAY_MENU_EST_HEIGHT: f64 = 295.0;
const TRAY_MENU_CANVAS_EST_HEIGHT: f64 = 450.0;

fn tray_menu_now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(target_os = "windows")]
fn tray_monitor_work_area_and_scale(anchor_x: i32, anchor_y: i32) -> Option<(i32, i32, i32, i32, f64)> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, HMONITOR, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };

    #[link(name = "shcore")]
    extern "system" {
        fn GetDpiForMonitor(
            hmonitor: HMONITOR,
            dpi_type: i32,
            dpi_x: *mut u32,
            dpi_y: *mut u32,
        ) -> i32;
    }

    let monitor = unsafe {
        MonitorFromPoint(
            POINT {
                x: anchor_x,
                y: anchor_y,
            },
            MONITOR_DEFAULTTONEAREST,
        )
    };
    if monitor.is_invalid() {
        return None;
    }
    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    if !unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() {
        return None;
    }
    let mut dpi_x: u32 = 0;
    let mut dpi_y: u32 = 0;
    let hr = unsafe { GetDpiForMonitor(monitor, 0, &mut dpi_x, &mut dpi_y) };
    let scale = if hr == 0 && dpi_x > 0 {
        dpi_x as f64 / 96.0
    } else {
        0.0
    };
    Some((
        info.rcWork.left,
        info.rcWork.top,
        info.rcWork.right,
        info.rcWork.bottom,
        scale,
    ))
}

#[cfg(target_os = "windows")]
fn set_tray_window_rect_atomic(win: &tauri::WebviewWindow, x: i32, y: i32, w: u32, h: u32) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOP, SWP_NOACTIVATE, SWP_NOZORDER,
    };

    let Ok(hwnd) = win.hwnd() else {
        return false;
    };
    let _ = unsafe {
        SetWindowPos(
            HWND(hwnd.0),
            Some(HWND_TOP),
            x,
            y,
            w as i32,
            h as i32,
            SWP_NOZORDER | SWP_NOACTIVATE,
        )
    };
    true
}

fn apply_tray_window_rect(win: &tauri::WebviewWindow, x: i32, y: i32, w: u32, h: u32) {
    #[cfg(target_os = "windows")]
    if set_tray_window_rect_atomic(win, x, y, w, h) {
        // Crossing onto a monitor with a different DPI triggers WM_DPICHANGED during SetWindowPos,
        // which can rescale/reposition via the OS suggested rect. Re-assert once already on target.
        let pos_mismatch = win
            .outer_position()
            .map(|p| p.x != x || p.y != y)
            .unwrap_or(true);
        let size_mismatch = win
            .outer_size()
            .map(|s| s.width != w || s.height != h)
            .unwrap_or(true);
        if pos_mismatch || size_mismatch {
            let _ = set_tray_window_rect_atomic(win, x, y, w, h);
        }
        return;
    }
    let _ = win.set_size(tauri::Size::Physical(tauri::PhysicalSize {
        width: w,
        height: h,
    }));
    let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition { x, y }));
}

/// Compute window position + physical size for the tray two-column canvas near the anchor point,
/// resolving target-monitor DPI & work area so mixed-DPI and vertical taskbars stay aligned.
fn tray_menu_geometry(
    win: &tauri::WebviewWindow,
    anchor_x: i32,
    anchor_y: i32,
    main_logical_w: f64,
    main_logical_h: f64,
    canvas_logical_h: f64,
) -> (i32, i32, u32, u32, &'static str, &'static str, f64) {
    // Prefer the monitor under the tray icon / cursor
    let monitor = win
        .available_monitors()
        .unwrap_or_default()
        .into_iter()
        .find(|m| {
            let pos = m.position();
            let size = m.size();
            anchor_x >= pos.x
                && anchor_x < pos.x + size.width as i32
                && anchor_y >= pos.y
                && anchor_y < pos.y + size.height as i32
        })
        .or_else(|| win.primary_monitor().ok().flatten())
        .or_else(|| win.current_monitor().ok().flatten());

    #[cfg(target_os = "windows")]
    let win_mon_info = tray_monitor_work_area_and_scale(anchor_x, anchor_y);
    #[cfg(not(target_os = "windows"))]
    let win_mon_info: Option<(i32, i32, i32, i32, f64)> = None;

    let (min_x, min_y, max_x, max_y, scale) =
        if let Some((wa_x0, wa_y0, wa_x1, wa_y1, dpi_scale)) = win_mon_info {
            let resolved_scale = if dpi_scale > 0.0 {
                dpi_scale
            } else {
                monitor
                    .as_ref()
                    .map(|m| m.scale_factor())
                    .unwrap_or_else(|| win.scale_factor().unwrap_or(1.0))
            };
            (wa_x0, wa_y0, wa_x1, wa_y1, resolved_scale)
        } else if let Some(m) = monitor {
            let pos = m.position();
            let size = m.size();
            (
                pos.x,
                pos.y,
                pos.x + size.width as i32,
                pos.y + size.height as i32,
                m.scale_factor(),
            )
        } else {
            (0, 0, 1920, 1080, win.scale_factor().unwrap_or(1.0))
        };

    let width_px = (main_logical_w * scale).round() as i32;
    let height_px = (main_logical_h * scale).round() as i32;
    let gap = (4.0 * scale).round() as i32;
    let shadow_pad_px = (TRAY_MENU_SHADOW_PAD * scale).round() as i32;
    let extra_w_px = (TRAY_MENU_FLYOUT_EXTRA_W * scale).round() as i32;

    let max_card_h = (max_y - min_y - 2 * gap).max(200);
    let card_w = (width_px - 2 * shadow_pad_px).max(1);
    let card_h = (height_px - 2 * shadow_pad_px).min(max_card_h).max(1);
    let main_w_px = card_w + 2 * shadow_pad_px;
    let main_h_px = card_h + 2 * shadow_pad_px;

    let anchor_in_left_strip = anchor_x < min_x;
    let anchor_in_right_strip = anchor_x >= max_x;
    let is_taskbar_at_top = anchor_y < (min_y + max_y) / 2;
    let (mut card_x, mut card_y);
    if anchor_in_left_strip {
        card_x = anchor_x + gap;
        card_y = anchor_y - card_h / 2;
    } else if anchor_in_right_strip {
        card_x = anchor_x - card_w - gap;
        card_y = anchor_y - card_h / 2;
    } else {
        card_x = anchor_x - card_w / 2;
        if is_taskbar_at_top {
            card_y = anchor_y + gap;
        } else {
            card_y = (anchor_y - card_h - gap).max(min_y);
        }
    }

    card_x = card_x.clamp(min_x, (max_x - card_w).max(min_x));
    card_y = card_y.clamp(min_y, (max_y - card_h).max(min_y));

    let main_win_x = card_x - shadow_pad_px;
    let main_win_y = card_y - shadow_pad_px;

    let space_left = card_x - min_x;
    let space_right = max_x - (card_x + card_w);
    let flyout_side = if space_left >= extra_w_px && space_right < extra_w_px {
        "left"
    } else if space_right >= extra_w_px && space_left < extra_w_px {
        "right"
    } else if anchor_x >= (min_x + max_x) / 2 {
        "left"
    } else {
        "right"
    };

    let vertical_align = if is_taskbar_at_top { "top" } else { "bottom" };

    let canvas_card_h = (((canvas_logical_h.max(main_logical_h) - 2.0 * TRAY_MENU_SHADOW_PAD)
        * scale)
        .round() as i32)
        .clamp(card_h, max_card_h);
    let canvas_h_px = canvas_card_h + 2 * shadow_pad_px;
    let canvas_w_px = (main_w_px + extra_w_px).max(1);

    let canvas_x = if flyout_side == "left" {
        main_win_x - extra_w_px
    } else {
        main_win_x
    };
    let min_canvas_y = min_y - shadow_pad_px;
    let max_canvas_y = (max_y + shadow_pad_px - canvas_h_px).max(min_canvas_y);
    let canvas_y = if vertical_align == "top" {
        main_win_y.clamp(min_canvas_y, max_canvas_y)
    } else {
        (main_win_y + main_h_px - canvas_h_px).clamp(min_canvas_y, max_canvas_y)
    };

    (
        canvas_x,
        canvas_y,
        canvas_w_px as u32,
        canvas_h_px as u32,
        flyout_side,
        vertical_align,
        scale,
    )
}

fn current_tray_flyout_orientation(app: &AppHandle) -> (&'static str, &'static str) {
    let Some(win) = app.get_webview_window("tray_menu") else {
        return ("left", "bottom");
    };
    let Some((anchor_x, anchor_y)) = TRAY_MENU_ANCHOR.lock().ok().and_then(|g| *g) else {
        return ("left", "bottom");
    };
    let est_w = TRAY_MENU_WIDTH + 2.0 * TRAY_MENU_SHADOW_PAD;
    let est_h = TRAY_MENU_EST_HEIGHT + 2.0 * TRAY_MENU_SHADOW_PAD;
    let (_, _, _, _, flyout_side, vertical_align, _) = tray_menu_geometry(
        &win,
        anchor_x,
        anchor_y,
        est_w,
        est_h,
        TRAY_MENU_CANVAS_EST_HEIGHT,
    );
    (flyout_side, vertical_align)
}

pub fn collect_tray_menu_state(app: &AppHandle) -> TrayMenuState {
    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();
    let is_visible = app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    let is_paused =
        crate::clipboard::CLIPBOARD_MONITORING_PAUSED.load(std::sync::atomic::Ordering::SeqCst);
    let (flyout_side, vertical_align) = current_tray_flyout_orientation(app);

    TrayMenuState {
        version: env!("CARGO_PKG_VERSION").to_string(),
        hotkey: settings.hotkey.clone(),
        is_visible,
        is_paused,
        update_available: crate::updater::tray_update_available(
            app,
            settings.auto_check_updates,
            settings.skipped_update_version.as_deref(),
        ),
        language: settings.language.clone(),
        show_app_recommendations: settings.show_app_recommendations,
        lock_enabled: crate::app_lock::is_enabled(),
        locked: crate::app_lock::is_locked(),
        notifications_paused: settings.notifications_paused(),
        notifications_pause_until: settings.notifications_pause_until.clone(),
        notifications_pause_permanent: settings.notifications_pause_permanent,
        flyout_side: flyout_side.to_string(),
        vertical_align: vertical_align.to_string(),
    }
}

#[tauri::command]
pub fn get_tray_menu_state(app: AppHandle) -> TrayMenuState {
    collect_tray_menu_state(&app)
}

#[tauri::command]
pub async fn hide_tray_menu(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("tray_menu") {
        let _ = win.hide();
        let _ = app.emit("tray-menu-hide", ());
    }
    Ok(())
}

fn create_tray_menu_window(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    let webview_create_guard = crate::WEBVIEW_CREATE_LOCK
        .lock()
        .map_err(|_| "WebView creation lock poisoned".to_string())?;
    let result = crate::apply_test_webview2_args(tauri::WebviewWindowBuilder::new(
        app,
        "tray_menu",
        tauri::WebviewUrl::App("index.html?window=tray_menu".into()),
    ))
    .title("CyberPaste Tray Menu")
    .inner_size(
        TRAY_MENU_WIDTH + 2.0 * TRAY_MENU_SHADOW_PAD + TRAY_MENU_FLYOUT_EXTRA_W,
        TRAY_MENU_CANVAS_EST_HEIGHT,
    )
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    // Warmup must never enter the foreground chain before the user opens the menu.
    .focused(false)
    .focusable(false)
    .visible(false)
    .build();
    drop(webview_create_guard);
    let win = result.map_err(|e| format!("Failed to create tray menu window: {}", e))?;

    // Native focus-loss dismiss (more reliable than webview blur alone)
    let win_blur = win.clone();
    let app_blur = app.clone();
    win.on_window_event(move |event| {
        if let tauri::WindowEvent::Focused(false) = event {
            let win = win_blur.clone();
            let app = app_blur.clone();
            // Defer so menu item actions can run first
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(80)).await;
                // Only hide if we still don't have focus (action may have focused another window)
                if !win.is_focused().unwrap_or(false) {
                    let _ = win.hide();
                    let _ = app.emit("tray-menu-hide", ());
                }
            });
        }
    });

    Ok(win)
}

/// Create (or reuse) the hidden tray-menu window, position it at the estimated size and show it
/// immediately — before the webview round-trip. `tray_menu_ready` only corrects the size if the
/// measured height differs meaningfully.
fn show_tray_menu_fast(app: &AppHandle, anchor_x: i32, anchor_y: i32) -> Result<(), String> {
    let window_label = "tray_menu";
    let est_w = TRAY_MENU_WIDTH + 2.0 * TRAY_MENU_SHADOW_PAD;
    let est_h = TRAY_MENU_EST_HEIGHT + 2.0 * TRAY_MENU_SHADOW_PAD;
    let est_canvas_h = TRAY_MENU_CANVAS_EST_HEIGHT;

    let (created_now, win) = if let Some(win) = app.get_webview_window(window_label) {
        (false, win)
    } else {
        (true, create_tray_menu_window(app)?)
    };

    let _ = win.set_focusable(true);
    crate::disable_window_transitions(&win);
    crate::suppress_window_border(&win);

    // Stage the hidden window onto the destination monitor first so WebView2 adopts the target
    // DPI and paints the updated flyout side before `tray_menu_ready` reveals it.
    let (x, y, w_px, h_px, _, _, _) =
        tray_menu_geometry(&win, anchor_x, anchor_y, est_w, est_h, est_canvas_h);
    apply_tray_window_rect(&win, x, y, w_px, h_px);

    TRAY_MENU_PENDING_SHOW.store(true, std::sync::atomic::Ordering::SeqCst);

    let state = collect_tray_menu_state(app);
    let _ = app.emit("tray-menu-state", &state);
    let _ = app.emit("tray-menu-show", ());

    // Safety fallback: if `tray_menu_ready` hasn't revealed the window (e.g., cold boot),
    // show it cleanly rather than leaving it hidden.
    let app_retry = app.clone();
    let retry_delays: &[u64] = if created_now {
        &[120, 300, 600, 1000]
    } else {
        &[120]
    };
    tauri::async_runtime::spawn(async move {
        for &delay_ms in retry_delays {
            tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
            if !TRAY_MENU_PENDING_SHOW.load(std::sync::atomic::Ordering::SeqCst) {
                break;
            }
            match app_retry.get_webview_window("tray_menu") {
                Some(w) => {
                    TRAY_MENU_PENDING_SHOW.store(false, std::sync::atomic::Ordering::SeqCst);
                    let _ = w.show();
                    let _ = w.set_focus();
                    break;
                }
                None => break,
            }
        }
    });

    // Dismiss on outside click — always-on-top webviews often keep focus when
    // clicking the desktop, so Focused(false) alone is not enough on Windows.
    start_tray_menu_outside_click_watcher(app.clone(), win.clone());
    Ok(())
}

/// Position + show the HTML tray popup near the given physical cursor/icon point.
pub async fn show_tray_menu_at(app: AppHandle, anchor_x: i32, anchor_y: i32) -> Result<(), String> {
    if let Ok(mut slot) = TRAY_MENU_ANCHOR.lock() {
        *slot = Some((anchor_x, anchor_y));
    }

    show_tray_menu_fast(&app, anchor_x, anchor_y)
}

/// Debug-only: position + show the tray popup at the given physical anchor,
/// for capture tooling (mirrors Clock's debug_show_tray_menu).
#[tauri::command]
pub async fn debug_show_tray_menu(app: AppHandle, anchor_x: i32, anchor_y: i32) -> Result<(), String> {
    show_tray_menu_at(app, anchor_x, anchor_y).await
}

/// Pre-create the tray menu window (hidden) shortly after app start so the first right-click
/// doesn't pay the WebView2 creation cost. Safe after suspend/resume: recreates if destroyed.
pub async fn warm_tray_menu(app: AppHandle) -> Result<(), String> {
    if app.get_webview_window("tray_menu").is_none() {
        create_tray_menu_window(&app)?;
    }
    Ok(())
}

#[tauri::command]
pub async fn tray_menu_ready(
    app: AppHandle,
    width: f64,
    height: f64,
    canvas_height: Option<f64>,
) -> Result<(), String> {
    let Some(win) = app.get_webview_window("tray_menu") else {
        return Ok(());
    };

    TRAY_MENU_IGNORE_OUTSIDE_UNTIL_MS.store(
        tray_menu_now_ms().saturating_add(250),
        std::sync::atomic::Ordering::SeqCst,
    );

    let (anchor_x, anchor_y) = TRAY_MENU_ANCHOR
        .lock()
        .ok()
        .and_then(|g| *g)
        .unwrap_or((100, 100));
    let (x, y, w, h, _, _, scale) = tray_menu_geometry(
        &win,
        anchor_x,
        anchor_y,
        width,
        height,
        canvas_height.unwrap_or(height),
    );

    if TRAY_MENU_PENDING_SHOW.swap(false, std::sync::atomic::Ordering::SeqCst) {
        apply_tray_window_rect(&win, x, y, w, h);
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }

    let needs_update = match (win.outer_position(), win.outer_size()) {
        (Ok(pos), Ok(cur)) => {
            let tol = (4.0 * scale).round() as i64;
            (cur.width as i64 - w as i64).abs() > tol
                || (cur.height as i64 - h as i64).abs() > tol
                || (pos.x as i64 - x as i64).abs() > tol
                || (pos.y as i64 - y as i64).abs() > tol
        }
        _ => true,
    };
    if needs_update {
        apply_tray_window_rect(&win, x, y, w, h);
    }

    Ok(())
}

fn start_tray_menu_outside_click_watcher(app: AppHandle, win: tauri::WebviewWindow) {
    let gen = TRAY_MENU_WATCH_GEN.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
    tauri::async_runtime::spawn(async move {
        // Ignore the opening click
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;

        #[cfg(target_os = "windows")]
        {
            use windows::Win32::Foundation::POINT;
            use windows::Win32::UI::Input::KeyboardAndMouse::{
                GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON,
            };
            use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

            let mut prev_down = false;
            for _ in 0..400 {
                // Superseded by a newer open
                if TRAY_MENU_WATCH_GEN.load(std::sync::atomic::Ordering::SeqCst) != gen {
                    break;
                }
                if !win.is_visible().unwrap_or(false) {
                    break;
                }

                let down = unsafe {
                    (GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 & 0x8000) != 0
                        || (GetAsyncKeyState(VK_RBUTTON.0 as i32) as u16 & 0x8000) != 0
                };

                if down && !prev_down {
                    if tray_menu_now_ms()
                        < TRAY_MENU_IGNORE_OUTSIDE_UNTIL_MS
                            .load(std::sync::atomic::Ordering::SeqCst)
                    {
                        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                        continue;
                    }
                    // Internal clicks focus the popup. Defer the geometry check until focus is
                    // lost, because a view transition can move the native window underneath the
                    // pointer before the next polling sample.
                    if win.is_focused().unwrap_or(false) {
                        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                        continue;
                    }
                    let mut pt = POINT { x: 0, y: 0 };
                    if unsafe { GetCursorPos(&mut pt).is_ok() } {
                        let inside = match (win.outer_position(), win.outer_size()) {
                            (Ok(pos), Ok(size)) => {
                                pt.x >= pos.x
                                    && pt.x < pos.x + size.width as i32
                                    && pt.y >= pos.y
                                    && pt.y < pos.y + size.height as i32
                            }
                            _ => true,
                        };
                        if !inside {
                            let _ = win.hide();
                            let _ = app.emit("tray-menu-hide", ());
                            break;
                        }
                    }
                }
                prev_down = down;
                tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            }
        }

        #[cfg(not(target_os = "windows"))]
        {
            let _ = (app, win, gen);
        }
    });
}

#[tauri::command]
pub async fn open_settings(app: AppHandle, tab: Option<String>) -> Result<(), String> {
    if !crate::onboarding::capture_allowed(&app) {
        crate::onboarding::request_open(&app);
        return Ok(());
    }
    if crate::app_lock::is_locked() {
        if let Some(win) = app.get_webview_window("main") {
            crate::position_window_at_bottom(&win);
        }
        return Err(crate::app_lock::ERR_LOCKED.into());
    }
    open_settings_window(&app, tab.as_deref()).await;
    Ok(())
}

#[tauri::command]
pub async fn open_about(app: AppHandle) -> Result<(), String> {
    open_about_window(&app).await;
    Ok(())
}

/// Called by the About window once its `about-check-updates` listener is live.
/// Claims the pending tray "Check for Update..." request if one is still fresh;
/// returns whether the caller should start an update check right away.
#[tauri::command]
pub fn consume_about_update_check() -> bool {
    let requested_at = PENDING_ABOUT_UPDATE_CHECK_MS.swap(0, Ordering::SeqCst);
    if requested_at == 0 {
        return false;
    }
    tray_menu_now_ms().saturating_sub(requested_at) < 30_000
}

async fn open_about_window(app: &AppHandle) {
    if let Some(about_win) = app.get_webview_window("about") {
        crate::suppress_window_border(&about_win);
        let _ = about_win.unminimize();
        let _ = about_win.set_always_on_top(true);
        let _ = about_win.show();
        let _ = about_win.set_focus();
        return;
    }

    let manager = app.state::<std::sync::Arc<crate::settings_manager::SettingsManager>>();
    let settings = manager.get();
    let reference_window = app.get_webview_window("main");

    let width = settings.about_window_width.unwrap_or(740.0);
    let height = settings.about_window_height.unwrap_or(500.0);

    let mut builder = crate::apply_test_webview2_args(tauri::WebviewWindowBuilder::new(
        app,
        "about",
        tauri::WebviewUrl::App("index.html?window=about".into()),
    ))
    .title("About CyberPaste")
    .inner_size(width, height)
    .min_inner_size(600.0, 420.0)
    .resizable(true)
    .maximizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .visible(false);

    let saved_pos = match (settings.about_window_x, settings.about_window_y) {
        (Some(x), Some(y)) => Some((x as f64, y as f64)),
        _ => None,
    };

    let position = if let Some(ref_win) = &reference_window {
        let saved_on_screen = saved_pos
            .filter(|(x, y)| crate::is_logical_point_on_any_monitor(ref_win, *x, *y));
        saved_on_screen.or_else(|| {
            crate::get_monitor_at_cursor(ref_win)
                .map(|m| crate::logical_center_on_monitor(&m, width, height))
        })
    } else {
        saved_pos
    };

    if let Some((x, y)) = position {
        builder = builder.position(x, y);
    } else {
        builder = builder.center();
    }

    let splash_monitor = saved_pos
        .and_then(|(x, y)| {
            reference_window
                .as_ref()
                .and_then(|win| crate::monitor_for_logical_point(win, x, y))
        })
        .or_else(|| reference_window.as_ref().and_then(crate::get_monitor_at_cursor));
    let preloader_generation = show_window_preloader(app, "about", splash_monitor.as_ref(), &settings);
    wait_for_window_preloader_show(preloader_generation).await;

    if let Ok(_webview_create_guard) = crate::WEBVIEW_CREATE_LOCK.lock() {
        match builder.build() {
            Ok(win) => crate::suppress_window_border(&win),
            Err(error) => {
                log::error!("Failed to build the About window: {}", error);
                close_window_preloader(app, Some("about"), None);
            }
        }
    } else {
        log::error!("WebView creation lock poisoned while opening About");
        close_window_preloader(app, Some("about"), None);
    }
}

async fn open_settings_window(app: &AppHandle, tab: Option<&str>) {
    if let Some(settings_win) = app.get_webview_window("settings") {
        crate::suppress_window_border(&settings_win);
        let _ = settings_win.unminimize();
        let _ = settings_win.show();
        let _ = settings_win.set_focus();
        if let Some(t) = tab {
            let _ = settings_win.emit("open-tab", t);
        }
        return;
    }

    let manager = app.state::<std::sync::Arc<crate::settings_manager::SettingsManager>>();
    let settings = manager.get();
    let reference_window = app.get_webview_window("main");

    let url = match tab {
        Some(t) => format!("index.html?window=settings&tab={}", t),
        None => "index.html?window=settings".to_string(),
    };

    const MIN_WIDTH: f64 = 760.0;
    const MIN_HEIGHT: f64 = 520.0;

    let invocation_monitor = reference_window
        .as_ref()
        .and_then(crate::get_monitor_at_cursor);
    let saved_width = settings.settings_window_width.unwrap_or(800.0);
    let saved_height = settings.settings_window_height.unwrap_or(700.0);
    let (width, height) = match invocation_monitor.as_ref() {
        Some(monitor) => {
            let scale = monitor.scale_factor().max(0.1);
            let area = monitor.work_area();
            let max_width = (area.size.width as f64 / scale).max(MIN_WIDTH);
            let max_height = (area.size.height as f64 / scale).max(MIN_HEIGHT);
            (
                saved_width.clamp(MIN_WIDTH, max_width),
                saved_height.clamp(MIN_HEIGHT, max_height),
            )
        }
        None => (saved_width.max(MIN_WIDTH), saved_height.max(MIN_HEIGHT)),
    };

    let mut builder = crate::apply_test_webview2_args(tauri::WebviewWindowBuilder::new(
        app,
        "settings",
        tauri::WebviewUrl::App(url.into()),
    ))
    .title("CyberPaste Settings")
    .inner_size(width, height)
    .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
    .resizable(true)
    .maximizable(true)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .visible(false);

    let saved_pos = match (settings.settings_window_x, settings.settings_window_y) {
        (Some(x), Some(y)) => Some((x as f64, y as f64)),
        _ => None,
    };

    // Open on the screen the window was invoked from. The remembered spot is
    // kept only while it stays on that same screen; otherwise the window is
    // centered there, so it never reopens on another monitor.
    let position = match (saved_pos, invocation_monitor.as_ref(), reference_window.as_ref()) {
        (Some((x, y)), Some(monitor), Some(win)) => {
            match crate::monitor_for_logical_point(win, x, y) {
                Some(saved) if saved.position() == monitor.position() => Some((x, y)),
                _ => Some(crate::logical_center_on_monitor(monitor, width, height)),
            }
        }
        (_, Some(monitor), _) => Some(crate::logical_center_on_monitor(monitor, width, height)),
        _ => None,
    };
    if let Some((x, y)) = position {
        builder = builder.position(x, y);
    } else {
        builder = builder.center();
    }

    let preloader_generation = show_window_preloader(app, "settings", invocation_monitor.as_ref(), &settings);
    wait_for_window_preloader_show(preloader_generation).await;

    if let Ok(_webview_create_guard) = crate::WEBVIEW_CREATE_LOCK.lock() {
        match builder.build() {
            Ok(win) => crate::suppress_window_border(&win),
            Err(error) => {
                log::error!("Failed to build the Settings window: {}", error);
                close_window_preloader(app, Some("settings"), None);
            }
        }
    } else {
        log::error!("WebView creation lock poisoned while opening Settings");
        close_window_preloader(app, Some("settings"), None);
    }

    if let Some(t) = tab {
        let app_clone = app.clone();
        let t_string = t.to_string();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
            if let Some(settings_win) = app_clone.get_webview_window("settings") {
                let _ = settings_win.emit("open-tab", t_string);
            }
        });
    }
}

#[tauri::command]
pub async fn tray_menu_action(
    app: AppHandle,
    action: String,
    duration_minutes: Option<i64>,
) -> Result<(), String> {
    // Hide popup first so it doesn't sit over the next UI
    if let Some(win) = app.get_webview_window("tray_menu") {
        let _ = win.hide();
    }

    match action.as_str() {
        "show" => {
            if let Some(win) = app.get_webview_window("main") {
                if win.is_visible().unwrap_or(false) {
                    crate::animate_window_hide(&win, None);
                } else {
                    crate::position_window_at_bottom(&win);
                }
            }
        }
        "toggle_pause" => {
            use std::sync::atomic::Ordering;
            let current = crate::clipboard::CLIPBOARD_MONITORING_PAUSED.load(Ordering::SeqCst);
            let new_val = !current;
            crate::clipboard::CLIPBOARD_MONITORING_PAUSED.store(new_val, Ordering::SeqCst);
            let _ = crate::rebuild_tray_menu(&app);
            let _ = app.emit("clipboard-pause-changed", new_val);
            let _ = app.emit("clipboard-monitoring-state-changed", new_val);
        }
        "settings" => {
            if crate::app_lock::is_locked() {
                if let Some(win) = app.get_webview_window("main") {
                    crate::position_window_at_bottom(&win);
                }
            } else {
                open_settings_window(&app, None).await;
            }
        }
        "about" => open_about_window(&app).await,
        "shortcuts" => {
            if !crate::onboarding::capture_allowed(&app) {
                crate::onboarding::request_open(&app);
            } else if crate::app_lock::is_locked() {
                if let Some(win) = app.get_webview_window("main") {
                    crate::position_window_at_bottom(&win);
                }
            } else if let Some(win) = app.get_webview_window("main") {
                // Restore and focus the main window first, then ask the React
                // shell to open the keyboard shortcuts sheet.
                crate::position_window_at_bottom(&win);
                let _ = win.emit("open-shortcuts", ());
            }
        }
        "check_updates" => {
            PENDING_ABOUT_UPDATE_CHECK_MS.store(tray_menu_now_ms(), Ordering::SeqCst);
            open_about_window(&app).await;
            let _ = app.emit_to("about", "about-check-updates", ());
        }
        "lock" => {
            crate::app_lock::lock_now(&app);
        }
        "pause_notifications" => {
            let manager = app.state::<Arc<SettingsManager>>();
            let result = match duration_minutes {
                Some(mins) if mins > 0 => {
                    let until = (chrono::Utc::now() + chrono::Duration::minutes(mins)).to_rfc3339();
                    manager.update_sync(move |s| {
                        s.notifications_pause_until = Some(until);
                        s.notifications_pause_permanent = false;
                    })
                }
                // No duration (or non-positive) pauses until resumed manually.
                _ => manager.update_sync(|s| {
                    s.notifications_pause_until = None;
                    s.notifications_pause_permanent = true;
                }),
            };
            result.map_err(|e| e.to_string())?;
            crate::settings_manager::emit_changed(&app);
            let _ = crate::rebuild_tray_menu(&app);
        }
        "resume_notifications" => {
            let manager = app.state::<Arc<SettingsManager>>();
            manager
                .update_sync(|s| {
                    s.notifications_pause_until = None;
                    s.notifications_pause_permanent = false;
                })
                .map_err(|e| e.to_string())?;
            crate::settings_manager::emit_changed(&app);
            let _ = crate::rebuild_tray_menu(&app);
        }
        "unlock" => {
            if let Some(win) = app.get_webview_window("main") {
                crate::position_window_at_bottom(&win);
            }
        }
        "quit" => {
            app.exit(0);
        }
        _ => return Err(format!("Unknown tray action: {action}")),
    }

    Ok(())
}

#[tauri::command]
pub fn open_text_in_system_viewer(text: String) -> Result<(), String> {
    crate::app_lock::require_unlocked()?;
    log::info!("open_text_in_system_viewer called");
    let temp_dir = std::env::temp_dir();
    let temp_file_path = temp_dir.join(format!("cyberpaste_clip_{}.txt", uuid::Uuid::new_v4()));
    std::fs::write(&temp_file_path, text).map_err(|e| e.to_string())?;

    #[cfg(target_os = "windows")]
    {
        shell_open_file(&temp_file_path).map_err(|e| {
            log::error!("Failed to open temp text file with default viewer: {}", e);
            e
        })?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Not supported on this OS".to_string())
    }
}

#[cfg(test)]
mod open_with_validation_tests {
    use super::*;

    fn temp_file(suffix: &str, contents: &[u8]) -> PathBuf {
        let path = std::env::temp_dir().join(format!(
            "cyberpaste-open-with-{}-{}",
            std::process::id(),
            suffix
        ));
        std::fs::write(&path, contents).unwrap();
        path
    }

    #[test]
    fn editor_path_accepts_existing_executable() {
        let path = temp_file("editor.exe", b"stub");
        assert_eq!(validate_editor_path(&path.to_string_lossy()).unwrap(), path);
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn editor_path_rejects_missing_and_non_executable() {
        assert!(validate_editor_path("").is_err());
        assert!(validate_editor_path("C:\\missing\\editor.exe").is_err());
        let script = temp_file("editor.bat", b"@echo off");
        assert!(validate_editor_path(&script.to_string_lossy()).is_err());
        std::fs::remove_file(&script).unwrap();
    }

    #[test]
    fn open_target_requires_an_existing_file() {
        assert!(validate_open_target("").is_err());
        assert!(validate_open_target("C:\\missing\\clip.png").is_err());
        let path = temp_file("target.png", b"stub");
        assert_eq!(validate_open_target(&path.to_string_lossy()).unwrap(), path);
        std::fs::remove_file(&path).unwrap();
    }
}

#[cfg(test)]
mod list_item_tests {
    use super::*;

    #[test]
    fn text_list_cards_receive_body_without_replacing_the_compact_label() {
        for clip_type in ["text", "code", "url", "rtf"] {
            let body = format!("First line\n\n{}", "More content for the card.\n".repeat(35));
            let clip = Clip {
                clip_type: clip_type.to_string(),
                content: body.clone().into_bytes(),
                text_preview: "Short list title".to_string(),
                ..Clip::default()
            };
            let item = clip_to_list_item(&clip, None, true);
            assert_eq!(item.preview, "Short list title");
            assert_eq!(item.card_preview.as_deref(), Some(body.as_str()));
            assert!(item.content.is_empty());
            assert_eq!(item.content_length, body.chars().count());
            let full = clip_to_detail_item(&clip, None, None);
            assert_eq!(full.content, body);
            assert!(full.card_preview.is_none());
        }
    }

    #[test]
    fn large_card_bodies_are_bounded_and_non_text_payloads_are_not_duplicated() {
        let body = "😀".repeat(100_000);
        let clip = Clip { clip_type: "text".into(), content: body.into_bytes(), ..Clip::default() };
        let item = clip_to_list_item(&clip, None, true);
        assert_eq!(item.card_preview.unwrap().chars().count(), crate::card_preview::MAX_CARD_PREVIEW_CHARS);
        assert_eq!(item.content_length, 100_000);
        assert!(item.content.is_empty());
        for clip_type in ["file", "image"] {
            let clip = Clip { clip_type: clip_type.into(), content: b"payload".to_vec(), ..Clip::default() };
            assert!(clip_to_list_item(&clip, None, true).card_preview.is_none());
        }
    }

    fn test_png() -> Vec<u8> {
        use image::ImageEncoder;

        let mut bytes = Vec::new();
        {
            let mut cursor = std::io::Cursor::new(&mut bytes);
            image::codecs::png::PngEncoder::new(&mut cursor)
                .write_image(&[255, 0, 0, 255], 1, 1, image::ColorType::Rgba8)
                .unwrap();
        }
        bytes
    }

    fn image_clip(content: Vec<u8>) -> Clip {
        Clip {
            clip_type: "image".to_string(),
            content,
            ..Clip::default()
        }
    }

    #[tokio::test]
    async fn bundled_sample_image_survives_a_missing_or_stale_profile_file() {
        let mut clip = image_clip(Vec::new());
        clip.content_hash = crate::sample_clips::image_hash().to_string();
        let item = clip_to_list_item(&clip, Some("Z:\\missing-profile\\sample.png"), true);
        assert_eq!(item.image_path, None);
        let bytes = BASE64.decode(item.content.split_once(',').unwrap().1).unwrap();
        assert_eq!(bytes, crate::sample_clips::IMAGE);
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        assert_eq!(load_full_image_content(&pool, &mut clip).await.unwrap(), crate::sample_clips::IMAGE);
        pool.close().await;
    }

    #[test]
    fn image_list_items_prefer_nonempty_sidecar_paths() {
        let clip = image_clip(BASE64.encode(test_png()).into_bytes());
        let item = clip_to_list_item(&clip, Some("C:\\images\\clip.png"), false);

        assert_eq!(item.content, "C:\\images\\clip.png");
        assert_eq!(item.image_path.as_deref(), Some("C:\\images\\clip.png"));

        let item = clip_to_list_item(&clip, Some(""), false);
        assert_eq!(item.content, String::from_utf8_lossy(&clip.content));
        assert_eq!(item.image_path, None);
    }

    #[test]
    fn image_list_items_preserve_legacy_base64_and_encode_raw_png() {
        let legacy = BASE64.encode(test_png());
        let item = clip_to_list_item(&image_clip(legacy.as_bytes().to_vec()), None, true);
        assert_eq!(item.content, legacy);

        let png = test_png();
        let item = clip_to_list_item(&image_clip(png.clone()), None, true);
        assert_eq!(
            item.content,
            format!("data:image/png;base64,{}", BASE64.encode(png))
        );
    }

    #[test]
    fn image_detail_items_do_not_double_encode_legacy_base64() {
        let legacy = BASE64.encode(test_png());
        let clip = image_clip(legacy.as_bytes().to_vec());
        let item = clip_to_detail_item(&clip, None, None);
        assert_eq!(item.content, legacy);

        let png = test_png();
        let item = clip_to_detail_item(&clip, Some(&png), None);
        assert_eq!(item.content, BASE64.encode(png));
    }

    #[test]
    fn legacy_png_decoding_rejects_other_base64_content() {
        let png = test_png();
        assert_eq!(decode_legacy_base64_png(&png), None);
        assert_eq!(
            decode_legacy_base64_png(BASE64.encode(b"not a PNG").as_bytes()),
            None
        );
        assert_eq!(
            decode_legacy_base64_png(BASE64.encode(png).as_bytes()),
            Some(test_png())
        );
    }

    #[test]
    fn legacy_image_repair_leaves_valid_png_files_unchanged() {
        let path = std::env::temp_dir().join(format!(
            "cyberpaste-valid-image-{}.png",
            uuid::Uuid::new_v4()
        ));
        let png = test_png();
        std::fs::write(&path, &png).unwrap();

        let result = repair_legacy_image_file(&path.to_string_lossy());
        assert_eq!(result.unwrap(), None);
        assert_eq!(std::fs::read(&path).unwrap(), png);
        std::fs::remove_file(path).unwrap();
    }

    #[tokio::test]
    async fn legacy_image_repair_rewrites_base64_and_updates_file_size() {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::query(
            "CREATE TABLE clip_images (clip_uuid TEXT PRIMARY KEY, file_path TEXT, file_size INTEGER, storage_kind TEXT)",
        )
        .execute(&pool)
        .await
        .unwrap();

        let png = test_png();
        let path = std::env::temp_dir().join(format!(
            "cyberpaste-repair-image-{}.png",
            uuid::Uuid::new_v4()
        ));
        std::fs::write(&path, BASE64.encode(&png).as_bytes()).unwrap();
        sqlx::query("INSERT INTO clip_images VALUES ('clip', ?, 0, 'file')")
            .bind(path.to_string_lossy().as_ref())
            .execute(&pool)
            .await
            .unwrap();

        assert_eq!(repair_legacy_image_files(&pool).await.unwrap(), 1);
        assert_eq!(std::fs::read(&path).unwrap(), png);
        let size: i64 =
            sqlx::query_scalar("SELECT file_size FROM clip_images WHERE clip_uuid = 'clip'")
                .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(size, png.len() as i64);
        assert_eq!(repair_legacy_image_files(&pool).await.unwrap(), 0);

        std::fs::remove_file(path).unwrap();
    }
}

#[cfg(test)]
mod storage_tests {
    use super::*;
    use std::path::PathBuf;

    fn test_path(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "cyberpaste-storage-{label}-{}-{}",
            std::process::id(),
            uuid::Uuid::new_v4()
        ))
    }

    async fn create_storage_schema(pool: &SqlitePool) {
        sqlx::query(
            r#"
            CREATE TABLE clips (
                uuid TEXT PRIMARY KEY,
                folder_id INTEGER,
                is_deleted INTEGER NOT NULL DEFAULT 0,
                is_pinned INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            )
            "#,
        )
        .execute(pool)
        .await
        .unwrap();
        sqlx::query(
            r#"
            CREATE TABLE clip_images (
                clip_uuid TEXT NOT NULL,
                file_path TEXT,
                file_size INTEGER
            )
            "#,
        )
        .execute(pool)
        .await
        .unwrap();
        sqlx::query(
            r#"
            CREATE TABLE clip_rich (
                clip_uuid TEXT PRIMARY KEY,
                rtf BLOB,
                html BLOB,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(pool)
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn storage_usage_counts_database_sidecars_and_unique_image_paths() {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        create_storage_schema(&pool).await;
        let database_path = test_path("database");
        let image_path = test_path("image");
        std::fs::write(&database_path, [0u8; 10]).unwrap();
        std::fs::write(
            PathBuf::from(format!("{}-wal", database_path.to_string_lossy())),
            [0u8; 3],
        )
        .unwrap();
        std::fs::write(
            PathBuf::from(format!("{}-shm", database_path.to_string_lossy())),
            [0u8; 4],
        )
        .unwrap();
        std::fs::write(&image_path, [0u8; 5]).unwrap();
        for uuid in ["one", "two"] {
            sqlx::query("INSERT INTO clips (uuid, created_at) VALUES (?, ?)")
                .bind(uuid)
                .bind("2026-01-01")
                .execute(&pool)
                .await
                .unwrap();
            sqlx::query("INSERT INTO clip_images (clip_uuid, file_path) VALUES (?, ?)")
                .bind(uuid)
                .bind(image_path.to_string_lossy().as_ref())
                .execute(&pool)
                .await
                .unwrap();
        }

        let usage = measure_storage_usage(&pool, &database_path).await.unwrap();
        assert_eq!(usage.database_bytes, 17);
        assert_eq!(usage.image_bytes, 5);
        assert_eq!(usage.total_bytes, 22);

        let _ = std::fs::remove_file(&database_path);
        let _ = std::fs::remove_file(PathBuf::from(format!("{}-wal", database_path.to_string_lossy())));
        let _ = std::fs::remove_file(PathBuf::from(format!("{}-shm", database_path.to_string_lossy())));
        let _ = std::fs::remove_file(&image_path);
    }

    #[tokio::test]
    async fn quota_prunes_old_main_history_but_preserves_folders_pinned_and_shared_files() {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        create_storage_schema(&pool).await;
        let database_path = test_path("quota-database");
        let shared_path = test_path("shared-image");
        let removable_path = test_path("removable-image");
        let pinned_path = test_path("pinned-image");
        std::fs::write(&shared_path, [0u8; 10]).unwrap();
        std::fs::write(&removable_path, [0u8; 10]).unwrap();
        std::fs::write(&pinned_path, [0u8; 10]).unwrap();

        for (uuid, folder_id, is_pinned, created_at, path) in [
            ("old", None, 0, "2026-01-01", &shared_path),
            ("folder", Some(1), 0, "2026-01-02", &shared_path),
            ("removable", None, 0, "2026-01-03", &removable_path),
            ("pinned", None, 1, "2026-01-04", &pinned_path),
        ] {
            sqlx::query(
                "INSERT INTO clips (uuid, folder_id, is_pinned, created_at) VALUES (?, ?, ?, ?)",
            )
            .bind(uuid)
            .bind(folder_id)
            .bind(is_pinned)
            .bind(created_at)
            .execute(&pool)
            .await
            .unwrap();
            sqlx::query("INSERT INTO clip_images (clip_uuid, file_path) VALUES (?, ?)")
                .bind(uuid)
                .bind(path.to_string_lossy().as_ref())
                .execute(&pool)
                .await
                .unwrap();
        }

        let result = enforce_storage_quota_at(&pool, &database_path, 20)
            .await
            .unwrap();
        assert_eq!(result.deleted_count, 2);
        assert!(!result.over_quota);

        let remaining: Vec<String> = sqlx::query_scalar(
            "SELECT uuid FROM clips ORDER BY uuid",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(remaining, vec!["folder", "pinned"]);
        assert!(shared_path.exists());
        assert!(pinned_path.exists());
        assert!(!removable_path.exists());

        let _ = std::fs::remove_file(&database_path);
        let _ = std::fs::remove_file(&shared_path);
        let _ = std::fs::remove_file(&removable_path);
        let _ = std::fs::remove_file(&pinned_path);
    }

    #[tokio::test]
    async fn quota_reports_unmet_when_only_protected_data_remains() {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        create_storage_schema(&pool).await;
        let database_path = test_path("protected-database");
        let pinned_path = test_path("protected-image");
        std::fs::write(&pinned_path, [0u8; 10]).unwrap();
        sqlx::query(
            "INSERT INTO clips (uuid, is_pinned, created_at) VALUES ('pinned', 1, '2026-01-01')",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query("INSERT INTO clip_images (clip_uuid, file_path) VALUES ('pinned', ?)")
            .bind(pinned_path.to_string_lossy().as_ref())
            .execute(&pool)
            .await
            .unwrap();

        let result = enforce_storage_quota_at(&pool, &database_path, 5)
            .await
            .unwrap();
        assert_eq!(result.deleted_count, 0);
        assert!(result.over_quota);
        assert!(pinned_path.exists());

        let _ = std::fs::remove_file(&database_path);
        let _ = std::fs::remove_file(&pinned_path);
    }

    #[tokio::test]
    async fn prune_expired_history_removes_old_unpinned_clips_and_preserves_folders_and_pinned() {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        create_storage_schema(&pool).await;
        let expired_path = test_path("expired-image");
        let recent_path = test_path("recent-image");
        let pinned_old_path = test_path("pinned-old-image");
        let folder_old_path = test_path("folder-old-image");

        std::fs::write(&expired_path, [0u8; 10]).unwrap();
        std::fs::write(&recent_path, [0u8; 10]).unwrap();
        std::fs::write(&pinned_old_path, [0u8; 10]).unwrap();
        std::fs::write(&folder_old_path, [0u8; 10]).unwrap();

        for (uuid, folder_id, is_pinned, created_at, path) in [
            ("expired", None, 0, "2020-01-01 00:00:00", &expired_path),
            ("recent", None, 0, "2099-01-01 00:00:00", &recent_path),
            ("pinned_old", None, 1, "2020-01-01 00:00:00", &pinned_old_path),
            ("folder_old", Some(1), 0, "2020-01-01 00:00:00", &folder_old_path),
        ] {
            sqlx::query(
                "INSERT INTO clips (uuid, folder_id, is_pinned, created_at) VALUES (?, ?, ?, ?)",
            )
            .bind(uuid)
            .bind(folder_id)
            .bind(is_pinned)
            .bind(created_at)
            .execute(&pool)
            .await
            .unwrap();
            sqlx::query("INSERT INTO clip_images (clip_uuid, file_path) VALUES (?, ?)")
                .bind(uuid)
                .bind(path.to_string_lossy().as_ref())
                .execute(&pool)
                .await
                .unwrap();
        }

        // When days = 0 (disabled), nothing is deleted
        let no_delete = prune_expired_history(&pool, 0).await.unwrap();
        assert_eq!(no_delete, 0);

        // When days = 1, the expired clip from 2020 is deleted, but recent, pinned, and folder clips are preserved
        let deleted = prune_expired_history(&pool, 1).await.unwrap();
        assert_eq!(deleted, 1);

        let remaining: Vec<String> = sqlx::query_scalar("SELECT uuid FROM clips ORDER BY uuid")
            .fetch_all(&pool)
            .await
            .unwrap();
        assert_eq!(remaining, vec!["folder_old", "pinned_old", "recent"]);
        assert!(!expired_path.exists());
        assert!(recent_path.exists());
        assert!(pinned_old_path.exists());
        assert!(folder_old_path.exists());

        let _ = std::fs::remove_file(&recent_path);
        let _ = std::fs::remove_file(&pinned_old_path);
        let _ = std::fs::remove_file(&folder_old_path);
    }
}

#[cfg(test)]
mod toast_lifecycle_tests {
    use super::{welcome_toast_active_after_dispatch, welcome_toast_guard_active};

    #[test]
    fn welcome_guard_covers_the_foreground_handoff_after_the_toast_is_dismissed() {
        assert!(welcome_toast_guard_active(true, false));
        assert!(welcome_toast_guard_active(false, true));
        assert!(!welcome_toast_guard_active(false, false));
    }

    #[cfg(windows)]
    #[test]
    fn toast_styles_keep_existing_flags_and_force_noactivate_and_topmost() {
        use windows::Win32::UI::WindowsAndMessaging::{
            WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOPMOST,
        };
        let existing = WS_EX_APPWINDOW.0 as isize;
        let styled = super::toast_extended_styles(existing);
        assert_eq!(styled & existing, existing);
        assert_ne!(styled & WS_EX_NOACTIVATE.0 as isize, 0);
        assert_ne!(styled & WS_EX_TOPMOST.0 as isize, 0);
    }

    #[test]
    fn welcome_state_tracks_the_displayed_toast_not_just_the_latest_dispatch() {
        assert!(welcome_toast_active_after_dispatch(
            false,
            Some("welcome"),
            "info"
        ));
        assert!(!welcome_toast_active_after_dispatch(
            false,
            Some("text"),
            "success"
        ));
        assert!(welcome_toast_active_after_dispatch(true, None, "update"));
        assert!(!welcome_toast_active_after_dispatch(
            true,
            Some("text"),
            "success"
        ));
        assert!(!welcome_toast_active_after_dispatch(
            false,
            Some("update"),
            "update"
        ));
    }
}

#[cfg(test)]
mod error_code_tests {
    use super::*;

    /// The renderer compares these exact strings (see frontend/src/utils/errors.ts).
    /// A typo here would silently turn a handled error into a generic one.
    #[test]
    fn error_codes_match_the_renderer() {
        assert_eq!(DUPLICATE_CLIP_ERROR, "duplicate_clip_in_folder");
        assert_eq!(EXPORT_CANCELLED_ERROR, "export_cancelled");
        assert_eq!(IMPORT_CANCELLED_ERROR, "import_cancelled");
        assert_eq!(
            crate::backup::BACKUP_IN_PROGRESS_ERROR,
            "backup_already_in_progress"
        );
    }
}

#[cfg(test)]
mod export_filter_tests {
    /// The renderer sends camelCase keys; these are the Rust parameter names on
    /// the three commands that take them. A rename on either side would drop
    /// the label silently, because the field is optional.
    #[test]
    fn commands_accept_translated_filter_labels() {
        let source = include_str!("commands.rs");
        for command in ["export_clip", "save_text_to_file"] {
            let start = source
                .find(&format!("pub async fn {command}("))
                .unwrap_or_else(|| panic!("{command} must exist"));
            let signature = &source[start..start + 900.min(source.len() - start)];
            assert!(
                signature.contains("filter_text: Option<String>"),
                "{command} must take the translated text filter label"
            );
        }
        for field in ["filter_all_files", "filter_png", "filter_html", "filter_rtf"] {
            assert!(source.contains(&format!("{field}: Option<String>")), "{field} is missing");
        }
    }
}
