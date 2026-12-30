use crate::database::Database;
use crate::models::AppSettings;
use crate::secrets;
use chrono::Utc;
use parking_lot::RwLock;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::AppHandle;
use tauri::{Emitter, Manager};

pub struct SettingsManager {
    file_path: PathBuf,
    settings: RwLock<AppSettings>,
}

impl SettingsManager {
    pub async fn new(_app: &AppHandle, db: &Database) -> Result<Self, String> {
        let path = crate::get_data_dir().join("settings.json");
        let mut settings = if path.exists() {
            // Load from file
            Self::load_file(&path).unwrap_or_default()
        } else {
            // Migrate from SQLite or use default
            Self::migrate_from_sqlite(db).await
        };

        let mut needs_save = !path.exists();
        needs_save |= crate::onboarding::migrate_state(&path, db, &mut settings).await?;
        if settings.first_used_at.is_none() {
            settings.first_used_at = Some(infer_first_used_at(&path, db));
            needs_save = true;
        }
        let normalized_text_limit =
            crate::content_limits::normalize_max_clipboard_text_bytes(
                settings.max_clipboard_text_bytes,
            );
        if normalized_text_limit != settings.max_clipboard_text_bytes {
            settings.max_clipboard_text_bytes = normalized_text_limit;
            needs_save = true;
        }
        let normalized_image_limit =
            crate::content_limits::normalize_max_clipboard_image_bytes(
                settings.max_clipboard_image_bytes,
            );
        if normalized_image_limit != settings.max_clipboard_image_bytes {
            settings.max_clipboard_image_bytes = normalized_image_limit;
            needs_save = true;
        }
        let normalized_storage_quota =
            crate::content_limits::normalize_storage_quota_bytes(settings.storage_quota_bytes);
        if normalized_storage_quota != settings.storage_quota_bytes {
            settings.storage_quota_bytes = normalized_storage_quota;
            needs_save = true;
        }
        // Auto-migrate legacy auto_delete_days: previously defaulted to 30 but was unused/unexposed.
        // Ensure it defaults to 0 (disabled) unless explicitly configured by the user.
        if !settings.auto_delete_migrated {
            settings.auto_delete_days = 0;
            settings.auto_delete_migrated = true;
            needs_save = true;
        }
        // Auto-migrate the old default view-mode hotkey (Ctrl+M) to Shift+M.
        // Profiles that already chose another chord keep it.
        if !settings.view_mode_hotkey_migrated {
            if settings.view_mode_hotkey == "Ctrl+M" {
                settings.view_mode_hotkey = "Shift+M".to_string();
            }
            settings.view_mode_hotkey_migrated = true;
            needs_save = true;
        }
        // Auto-migrate Kimi legacy base URL from .cn to .ai if currently set
        if settings.ai_provider == "kimi" && settings.ai_base_url == "https://api.moonshot.cn/v1" {
            settings.ai_base_url = "https://api.moonshot.ai/v1".to_string();
            needs_save = true;
        }

        // Normalize legacy theme values to the new theme ids
        let normalized_theme = crate::normalize_theme(&settings.theme);
        if normalized_theme != settings.theme {
            settings.theme = normalized_theme.to_string();
            needs_save = true;
        }
        // mica_effect is derived from the theme (no longer user-selectable)
        let derived_effect = crate::effect_for_theme(&settings.theme).to_string();
        if settings.mica_effect != derived_effect {
            settings.mica_effect = derived_effect;
            needs_save = true;
        }
        // Normalize compact_view_position_mode (migrating legacy "auto" or unknown values to "smart").
        let normalized_pos_mode =
            crate::window_position::normalize_position_mode(&settings.compact_view_position_mode);
        if settings.compact_view_position_mode != normalized_pos_mode {
            settings.compact_view_position_mode = normalized_pos_mode.to_string();
            needs_save = true;
        }

        if secrets::migrate_plain_api_key(&mut settings) {
            needs_save = true;
        }

        // Keep persisted compact widths aligned with the native window minimum.
        if settings.compact_window_width < crate::constants::COMPACT_WIDTH {
            settings.compact_window_width = crate::constants::COMPACT_WIDTH;
            needs_save = true;
        }
        if settings.view_mode == "compact"
            && settings.window_width < crate::constants::COMPACT_WIDTH
        {
            settings.window_width = crate::constants::COMPACT_WIDTH;
            needs_save = true;
        }

        // Type filters are transient view states and must always reset to "all" on app start.
        if settings.compact_type_filter != "all" {
            settings.compact_type_filter = "all".to_string();
            needs_save = true;
        }
        if settings.full_type_filter != "all" {
            settings.full_type_filter = "all".to_string();
            needs_save = true;
        }

        // Ensure we save it once immediately if migrating or updated, so file exists
        let manager = Self {
            file_path: path,
            settings: RwLock::new(settings.clone()),
        };
        if needs_save {
            manager.save(settings)?;
        }
        Ok(manager)
    }

    async fn migrate_from_sqlite(db: &Database) -> AppSettings {
        let mut settings = AppSettings::default();
        let pool = &db.pool;

        async fn get_val(pool: &sqlx::SqlitePool, key: &str) -> Option<String> {
            sqlx::query_scalar::<_, String>("SELECT value FROM settings WHERE key = ?")
                .bind(key)
                .fetch_optional(pool)
                .await
                .unwrap_or(None)
        }

        if let Some(v) = get_val(pool, "theme").await {
            settings.theme = v;
        }
        if let Some(v) = get_val(pool, "mica_effect").await {
            settings.mica_effect = v;
        }
        if let Some(v) = get_val(pool, "language").await {
            settings.language = v;
        }

        if let Some(v) = get_val(pool, "max_items").await {
            if let Ok(i) = v.parse() {
                settings.max_items = i;
            }
        }
        if let Some(v) = get_val(pool, "auto_delete_days").await {
            if let Ok(i) = v.parse() {
                settings.auto_delete_days = i;
            }
        }
        if let Some(v) = get_val(pool, "hotkey").await {
            settings.hotkey = v;
        }

        if let Some(v) = get_val(pool, "auto_paste").await {
            if let Ok(b) = v.parse() {
                settings.auto_paste = b;
            }
        }
        if let Some(v) = get_val(pool, "ignore_ghost_clips").await {
            if let Ok(b) = v.parse() {
                settings.ignore_ghost_clips = b;
            }
        }
        if let Some(v) = get_val(pool, "view_mode").await {
            settings.view_mode = v;
        }
        if let Some(v) = get_val(pool, "scroll_direction").await {
            settings.scroll_direction = v;
        }
        if let Some(v) = get_val(pool, "clip_numbering").await {
            settings.clip_numbering = v;
        }
        if let Some(v) = get_val(pool, "pinned").await {
            if let Ok(b) = v.parse() {
                settings.pinned = b;
            }
        }
        if let Some(v) = get_val(pool, "preserve_rich_clipboard").await {
            if let Ok(b) = v.parse() {
                settings.preserve_rich_clipboard = b;
            }
        }
        if let Some(v) = get_val(pool, "reset_view_on_paste").await {
            if let Ok(b) = v.parse() {
                settings.reset_view_on_paste = b;
            }
        }

        // AI
        if let Some(v) = get_val(pool, "ai_provider").await {
            settings.ai_provider = v;
        }
        if let Some(v) = get_val(pool, "ai_api_key").await {
            settings.ai_api_key = v;
        }
        if let Some(v) = get_val(pool, "ai_model").await {
            settings.ai_model = v;
        }
        if let Some(v) = get_val(pool, "ai_base_url").await {
            settings.ai_base_url = v;
        }

        if let Some(v) = get_val(pool, "ai_prompt_summarize").await {
            settings.ai_prompt_summarize = v;
        }
        if let Some(v) = get_val(pool, "ai_prompt_translate").await {
            settings.ai_prompt_translate = v;
        }
        if let Some(v) = get_val(pool, "ai_prompt_explain_code").await {
            settings.ai_prompt_explain_code = v;
        }
        if let Some(v) = get_val(pool, "ai_prompt_fix_grammar").await {
            settings.ai_prompt_fix_grammar = v;
        }

        if let Some(v) = get_val(pool, "ai_title_summarize").await {
            settings.ai_title_summarize = v;
        }
        if let Some(v) = get_val(pool, "ai_title_translate").await {
            settings.ai_title_translate = v;
        }
        if let Some(v) = get_val(pool, "ai_title_explain_code").await {
            settings.ai_title_explain_code = v;
        }
        if let Some(v) = get_val(pool, "ai_title_fix_grammar").await {
            settings.ai_title_fix_grammar = v;
        }

        // Ignored Apps
        if let Ok(apps) = sqlx::query_scalar::<_, String>("SELECT app_name FROM ignored_apps")
            .fetch_all(pool)
            .await
        {
            settings.ignored_apps = apps.into_iter().collect();
        }

        settings
    }

    fn load_file(path: &Path) -> Option<AppSettings> {
        let content = fs::read_to_string(path).ok()?;
        serde_json::from_str(&content).ok()
    }

    pub fn get(&self) -> AppSettings {
        self.settings.read().clone()
    }

    pub fn frontend_value(&self) -> serde_json::Value {
        secrets::settings_for_frontend(&self.get())
    }

    pub fn update_sync<F>(&self, f: F) -> Result<(), String>
    where
        F: FnOnce(&mut AppSettings),
    {
        let mut current = self.settings.write();
        let mut next = current.clone();
        f(&mut next);
        self.persist(&next)?;
        *current = next;
        Ok(())
    }

    pub fn save(&self, new_settings: AppSettings) -> Result<(), String> {
        self.update_sync(|settings| *settings = new_settings)
    }

    pub fn save_from_frontend(&self, mut new_settings: AppSettings) -> Result<(), String> {
        self.update_sync(|current| {
            let stale_onboarding = !new_settings.onboarding_completed
                || new_settings.onboarding_revision != current.onboarding_revision;
            // Other windows can send a snapshot from before the switch changed.
            new_settings.auto_check_updates = current.auto_check_updates;
            new_settings.onboarding_completed = current.onboarding_completed;
            new_settings.onboarding_step = current.onboarding_step;
            new_settings.onboarding_samples = current.onboarding_samples;
            new_settings.onboarding_revision = current.onboarding_revision;
            // Hidden main-window geometry saves must not overwrite the draft
            // selected in the first-run assistant.
            if !current.onboarding_completed || stale_onboarding {
                new_settings.theme = current.theme.clone();
                new_settings.mica_effect = current.mica_effect.clone();
                new_settings.language = current.language.clone();
                new_settings.view_mode = current.view_mode.clone();
            }
            *current = new_settings;
        })
    }

    fn persist(&self, settings: &AppSettings) -> Result<(), String> {
        let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
        if let Some(parent) = self.file_path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(&self.file_path, json).map_err(|e| e.to_string())
    }

    pub async fn update<F>(&self, f: F) -> Result<(), String>
    where
        F: FnOnce(&mut AppSettings),
    {
        self.update_sync(f)
    }
}

fn infer_first_used_at(settings_path: &PathBuf, db: &Database) -> String {
    for candidate in [settings_path, &db.path] {
        if let Ok(created) = fs::metadata(candidate).and_then(|metadata| metadata.created()) {
            return chrono::DateTime::<Utc>::from(created).to_rfc3339();
        }
    }
    Utc::now().to_rfc3339()
}

pub fn emit_changed(app: &AppHandle) {
    let manager = app.state::<Arc<SettingsManager>>();
    crate::app_lock::sync_options(&manager.get());
    let _ = app.emit("settings-changed", manager.frontend_value());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn update_notifications_default_to_on() {
        assert!(AppSettings::default().auto_check_updates);
    }

    #[test]
    fn onboarding_choices_survive_a_stale_main_window_layout_save() {
        let dir = std::env::temp_dir().join(format!("cyberpaste-draft-{}", uuid::Uuid::new_v4()));
        let manager = SettingsManager { file_path: dir.join("settings.json"), settings: RwLock::new(AppSettings::default()) };
        let mut layout = manager.get();
        manager.update_sync(|settings| {
            settings.theme = "light".into(); settings.language = "es".into();
            settings.view_mode = "full".into(); settings.onboarding_step = 1;
        }).unwrap();
        layout.window_width = 960.0;
        manager.save_from_frontend(layout).unwrap();
        let saved = manager.get();
        assert_eq!(saved.theme, "light"); assert_eq!(saved.language, "es");
        assert_eq!(saved.view_mode, "full"); assert_eq!(saved.onboarding_step, 1);
        assert_eq!(saved.window_width, 960.0);
        manager.update_sync(|settings| settings.onboarding_completed = true).unwrap();
        let mut late_layout = AppSettings::default();
        late_layout.window_height = 640.0;
        manager.save_from_frontend(late_layout).unwrap();
        let saved = manager.get();
        assert!(saved.onboarding_completed);
        assert_eq!(saved.theme, "light");
        assert_eq!(saved.language, "es");
        assert_eq!(saved.view_mode, "full");
        assert_eq!(saved.window_height, 640.0);
        let mut replay_layout = saved.clone();
        manager.update_sync(|settings| {
            settings.onboarding_revision += 1;
            settings.theme = "dark".into();
            settings.language = "fr".into();
        }).unwrap();
        replay_layout.window_width = 1000.0;
        manager.save_from_frontend(replay_layout).unwrap();
        let saved = manager.get();
        assert_eq!(saved.theme, "dark");
        assert_eq!(saved.language, "fr");
        assert_eq!(saved.onboarding_revision, 1);
        assert_eq!(saved.window_width, 1000.0);
    }

    #[test]
    fn update_notifications_survive_a_stale_frontend_save_and_reload() {
        let dir = std::env::temp_dir().join(format!("cyberpaste-settings-{}", uuid::Uuid::new_v4()));
        let file_path = dir.join("settings.json");
        let manager = SettingsManager {
            file_path: file_path.clone(),
            settings: RwLock::new(AppSettings { onboarding_completed: true, ..AppSettings::default() }),
        };
        let mut stale = manager.get();

        manager.update_sync(|settings| {
            settings.auto_check_updates = true;
            settings.onboarding_completed = true;
            settings.onboarding_step = 2;
            settings.onboarding_samples = false;
        }).unwrap();
        stale.language = "es".to_string();
        manager.save_from_frontend(stale).unwrap();
        let reloaded = SettingsManager::load_file(&file_path).unwrap();
        assert!(reloaded.auto_check_updates);
        assert_eq!(reloaded.language, "es");
        assert!(reloaded.onboarding_completed);
        assert_eq!(reloaded.onboarding_step, 2);
        assert!(!reloaded.onboarding_samples);

        manager.update_sync(|settings| settings.auto_check_updates = false).unwrap();
        let reloaded = SettingsManager::load_file(&file_path).unwrap();
        assert!(!reloaded.auto_check_updates);
        fs::remove_file(file_path).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
