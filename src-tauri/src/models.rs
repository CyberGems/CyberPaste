use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use std::sync::OnceLock;

use std::collections::HashSet;

fn default_true() -> bool {
    true
}

/// The accent shipped by the app. The identifier has to match the frontend
/// table in frontend/src/lib/tints.ts.
fn default_tint() -> String {
    "cyan".to_string()
}

fn default_backup_retention() -> i64 {
    3
}

fn default_full_card_format() -> String {
    "square".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
    // Missing in older profiles/backups means an existing installation.
    // Brand-new profiles use AppSettings::default(), which starts pending.
    #[serde(default = "default_true")]
    pub onboarding_completed: bool,
    pub onboarding_step: u8,
    pub onboarding_samples: bool,
    pub onboarding_revision: u64,
    pub theme: String,
    /// Accent tint. Missing in older profiles; an unknown id falls back to the
    /// default in the frontend, which owns the tint table.
    #[serde(default = "default_tint")]
    pub tint: String,
    pub mica_effect: String,
    pub language: String,
    pub max_items: i64,
    #[serde(default = "crate::content_limits::default_max_clipboard_text_bytes")]
    pub max_clipboard_text_bytes: i64,
    #[serde(default = "crate::content_limits::default_max_clipboard_image_bytes")]
    pub max_clipboard_image_bytes: i64,
    #[serde(default = "crate::content_limits::default_storage_quota_bytes")]
    pub storage_quota_bytes: i64,
    pub auto_delete_days: i64,
    #[serde(default)]
    pub auto_delete_migrated: bool,
    /// Old profiles stored the previous default (Ctrl+M); migrate once to Shift+M.
    #[serde(default)]
    pub view_mode_hotkey_migrated: bool,
    pub hotkey: String,
    pub view_mode_hotkey: String,
    pub auto_paste: bool,
    #[serde(default = "default_true")]
    pub single_click_paste: bool,
    pub ignore_ghost_clips: bool,
    pub startup_with_windows: bool,
    pub round_corners: bool,
    pub view_mode: String,             // "full" or "compact"
    pub scroll_direction: String,      // "horizontal" or "vertical"
    pub compact_folder_layout: String, // "horizontal" or "vertical"
    pub compact_sidebar_collapsed: bool,
    pub clipboard_sound_enabled: bool,
    pub clipboard_sound_path: String,
    pub startup_sound_enabled: bool,
    pub startup_sound_path: String,
    pub auto_inject_paste: bool,
    pub pinned: bool,
    /// Hide the main window when it loses focus or the user clicks outside it.
    #[serde(default = "default_true")]
    pub hide_on_blur: bool,
    pub reset_view_on_paste: bool,
    #[serde(default = "default_preserve_rich_clipboard")]
    pub preserve_rich_clipboard: bool,
    pub image_editor_path: String,

    // AI
    pub ai_provider: String,
    pub ai_api_key: String,
    pub ai_model: String,
    pub ai_base_url: String,
    pub ai_prompt_summarize: String,
    pub ai_prompt_translate: String,
    pub ai_prompt_explain_code: String,
    pub ai_prompt_fix_grammar: String,
    pub ai_title_summarize: String,
    pub ai_title_translate: String,
    pub ai_title_explain_code: String,
    pub ai_title_fix_grammar: String,

    pub window_width: f64,
    pub window_height: f64,
    pub full_window_width: f64,
    pub full_window_height: f64,
    pub compact_window_width: f64,
    pub compact_window_height: f64,
    pub ignored_apps: HashSet<String>,
    pub toast_position: String,
    pub toast_duration: i64,
    pub toast_enabled: bool,
    #[serde(default = "default_true")]
    pub duplicate_toast_enabled: bool,
    /// Tray "Pause notifications": RFC3339 expiry timestamp; None when not
    /// paused on a timer (permanent pauses use notifications_pause_permanent).
    #[serde(default)]
    pub notifications_pause_until: Option<String>,
    /// Tray "Pause notifications": pause until resumed manually.
    #[serde(default)]
    pub notifications_pause_permanent: bool,
    pub toast_monitor: String,
    pub toast_click_action: String,
    #[serde(default)]
    pub quiet_hours_enabled: bool,
    #[serde(default = "default_quiet_hours_start")]
    pub quiet_hours_start: String,
    #[serde(default = "default_quiet_hours_end")]
    pub quiet_hours_end: String,
    #[serde(default = "default_true")]
    pub auto_backup_enabled: bool,
    #[serde(default)]
    pub auto_backup_folder: String,
    #[serde(default = "default_backup_retention")]
    pub auto_backup_retention: i64,
    pub compact_view_position_mode: String, // "smart", "cursor", or "caret"
    pub viewer_window_width: f64,
    pub viewer_window_height: f64,
    pub viewer_window_x: Option<i32>,
    pub viewer_window_y: Option<i32>,
    #[serde(default)]
    pub viewer_window_maximized: bool,
    pub show_action_messages: bool,
    pub type_to_search: bool,
    #[serde(default)]
    pub recent_searches: Vec<String>,
    pub clip_numbering: String,
    pub auto_check_updates: bool,
    #[serde(default = "default_true")]
    pub show_app_recommendations: bool,
    pub full_show_hud: bool,
    pub full_detail_panel_open: bool,
    pub full_detail_preview_text_zoom: f64,
    pub full_grid_scale: f64,
    pub full_grid_columns: i64,
    #[serde(default = "default_full_card_format")]
    pub full_card_format: String,
    #[serde(default = "default_true")]
    pub full_show_scrollbar: bool,
    #[serde(default = "default_true")]
    pub full_peek_enabled: bool,
    pub full_show_source_icon: bool,
    pub full_show_time: bool,
    pub full_show_type_icon: bool,
    pub full_show_number: bool,
    pub full_type_filter: String,
    pub compact_row_height: f64,
    pub compact_type_filter: String,
    pub compact_last_position_x: Option<i32>,
    pub compact_last_position_y: Option<i32>,
    pub compact_auto_height: bool,
    pub compact_peek_enabled: bool,
    pub compact_show_source_icon: bool,
    pub compact_show_time: bool,
    pub compact_show_type_icon: bool,
    pub compact_show_number: bool,
    #[serde(default = "default_true")]
    pub compact_show_scrollbar: bool,
    pub settings_window_width: Option<f64>,
    pub settings_window_height: Option<f64>,
    pub settings_window_x: Option<i32>,
    pub settings_window_y: Option<i32>,
    pub about_window_width: Option<f64>,
    pub about_window_height: Option<f64>,
    pub about_window_x: Option<i32>,
    pub about_window_y: Option<i32>,
    pub wheel_folder_navigation: bool,
    #[serde(default = "default_true")]
    pub title_bar_animation_enabled: bool,
    /// First-run balloon pointing at the tray overflow. Once true, never shown again.
    #[serde(default)]
    pub has_seen_tray_pin_tip: bool,
    /// Optional action to apply when the main window is closed: "minimize" or "quit".
    #[serde(default)]
    pub close_behavior: Option<String>,

    /// UI lock (PIN/password). Does not encrypt clip data on disk.
    #[serde(default)]
    pub app_lock_enabled: bool,
    #[serde(default = "default_lock_mode")]
    pub app_lock_mode: String,
    #[serde(default)]
    pub app_lock_hash: String,
    #[serde(default)]
    pub app_lock_recovery_hash: String,
    #[serde(default = "default_true")]
    pub app_lock_on_hide: bool,
    #[serde(default = "default_true")]
    pub app_lock_on_windows_lock: bool,
    #[serde(default)]
    pub app_lock_idle_seconds: i64,
    #[serde(default)]
    pub app_lock_pause_capture: bool,
    #[serde(default)]
    pub app_lock_hide_toasts: bool,
    #[serde(default = "default_true")]
    pub achievements_enabled: bool,
    #[serde(default = "default_true")]
    pub achievement_notifications_enabled: bool,
    #[serde(default)]
    pub first_used_at: Option<String>,
    /// Version explicitly skipped in the update prompt. A newer version still shows normally.
    #[serde(default)]
    pub skipped_update_version: Option<String>,
}

fn default_lock_mode() -> String {
    "pin".to_string()
}

fn default_quiet_hours_start() -> String {
    "22:00".to_string()
}

fn default_preserve_rich_clipboard() -> bool {
    true
}

fn default_quiet_hours_end() -> String {
    "07:00".to_string()
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            onboarding_completed: false,
            onboarding_step: 0,
            onboarding_samples: true,
            onboarding_revision: 0,
            theme: "cyberpaste".to_string(),
            tint: default_tint(),
            mica_effect: "mica".to_string(),
            language: "auto".to_string(),
            max_items: 300,
            max_clipboard_text_bytes: crate::content_limits::default_max_clipboard_text_bytes(),
            max_clipboard_image_bytes: crate::content_limits::default_max_clipboard_image_bytes(),
            storage_quota_bytes: crate::content_limits::default_storage_quota_bytes(),
            auto_delete_days: 0,
            auto_delete_migrated: true,
            view_mode_hotkey_migrated: true,
            hotkey: "Ctrl+Shift+V".to_string(),
            view_mode_hotkey: "Shift+M".to_string(),
            auto_paste: true,
            single_click_paste: true,
            ignore_ghost_clips: false,
            startup_with_windows: false,
            round_corners: true,
            view_mode: "compact".to_string(),
            scroll_direction: "vertical".to_string(),
            compact_folder_layout: "horizontal".to_string(),
            compact_sidebar_collapsed: true,
            clipboard_sound_enabled: true,
            clipboard_sound_path: "".to_string(),
            startup_sound_enabled: true,
            startup_sound_path: "".to_string(),
            auto_inject_paste: true,
            pinned: false,
            hide_on_blur: true,
            reset_view_on_paste: true,
            preserve_rich_clipboard: true,
            image_editor_path: "".to_string(),

            ai_provider: "openai".to_string(),
            ai_api_key: "".to_string(),
            ai_model: "gpt-5.6-luna".to_string(),
            ai_base_url: "https://api.openai.com/v1".to_string(),

            ai_prompt_summarize: "Summarize this content concisely.".to_string(),
            ai_prompt_translate: "Detect the language of the following text. If it is Spanish, translate it to English. If it is English, translate it to Spanish. For any other language, translate it to English.".to_string(),
            ai_prompt_explain_code: "Explain this code snippet.".to_string(),
            ai_prompt_fix_grammar: "Fix grammar and spelling.".to_string(),

            ai_title_summarize: "".to_string(),
            ai_title_translate: "".to_string(),
            ai_title_explain_code: "".to_string(),
            ai_title_fix_grammar: "".to_string(),

            window_width: 550.0,
            window_height: crate::constants::FULL_HEIGHT,
            full_window_width: 550.0,
            full_window_height: crate::constants::FULL_HEIGHT,
            compact_window_width: crate::constants::COMPACT_WIDTH,
            compact_window_height: crate::constants::COMPACT_HEIGHT,
            ignored_apps: HashSet::new(),
            toast_position: "bottom-center".to_string(),
            toast_duration: 3000,
            toast_enabled: true,
            duplicate_toast_enabled: true,
            notifications_pause_until: None,
            notifications_pause_permanent: false,
            toast_monitor: "active".to_string(),
            toast_click_action: "close".to_string(),
            quiet_hours_enabled: false,
            quiet_hours_start: default_quiet_hours_start(),
            quiet_hours_end: default_quiet_hours_end(),
            auto_backup_enabled: true,
            auto_backup_folder: "".to_string(),
            auto_backup_retention: 3,
            compact_view_position_mode: "smart".to_string(),
            viewer_window_width: 800.0,
            viewer_window_height: 600.0,
            viewer_window_x: None,
            viewer_window_y: None,
            viewer_window_maximized: false,
            show_action_messages: true,
            type_to_search: true,
            recent_searches: Vec::new(),
            clip_numbering: "positional".to_string(),
            auto_check_updates: true,
            show_app_recommendations: true,
            full_show_hud: true,
            full_detail_panel_open: true,
            full_detail_preview_text_zoom: 1.0,
            full_grid_scale: 1.0,
            full_grid_columns: 0,
            full_card_format: "square".to_string(),
            full_show_scrollbar: true,
            full_peek_enabled: true,
            full_show_source_icon: true,
            full_show_time: true,
            full_show_type_icon: true,
            full_show_number: true,
            full_type_filter: "all".to_string(),
            compact_row_height: 40.0,
            compact_type_filter: "all".to_string(),
            compact_last_position_x: None,
            compact_last_position_y: None,
            compact_auto_height: true,
            compact_peek_enabled: true,
            compact_show_source_icon: true,
            compact_show_time: true,
            compact_show_type_icon: true,
            compact_show_number: true,
            compact_show_scrollbar: true,
            settings_window_width: None,
            settings_window_height: None,
            settings_window_x: None,
            settings_window_y: None,
            about_window_width: None,
            about_window_height: None,
            about_window_x: None,
            about_window_y: None,
            wheel_folder_navigation: false,
            title_bar_animation_enabled: true,
            has_seen_tray_pin_tip: false,
            close_behavior: None,
            app_lock_enabled: false,
            app_lock_mode: default_lock_mode(),
            app_lock_hash: String::new(),
            app_lock_recovery_hash: String::new(),
            app_lock_on_hide: true,
            app_lock_on_windows_lock: true,
            app_lock_idle_seconds: 0,
            app_lock_pause_capture: false,
            app_lock_hide_toasts: false,
            achievements_enabled: true,
            achievement_notifications_enabled: true,
            first_used_at: None,
            skipped_update_version: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
#[serde(default)]
pub struct Clip {
    pub id: i64,
    pub uuid: String,
    pub clip_type: String,
    pub content: Vec<u8>,
    pub text_preview: String,
    pub content_hash: String,
    pub folder_id: Option<i64>,
    pub is_deleted: bool,
    pub is_thumbnail: bool,
    pub source_app: Option<String>,
    pub source_icon: Option<String>,
    pub metadata: Option<String>,
    pub sort_order: i64,
    pub is_pinned: bool,
    pub pinned_at: Option<chrono::DateTime<chrono::Utc>>,
    pub pinned_slot: Option<i64>,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub last_accessed: chrono::DateTime<chrono::Utc>,
}

impl Default for Clip {
    fn default() -> Self {
        Self {
            id: 0,
            uuid: String::new(),
            clip_type: String::new(),
            content: Vec::new(),
            text_preview: String::new(),
            content_hash: String::new(),
            folder_id: None,
            is_deleted: false,
            is_thumbnail: false,
            source_app: None,
            source_icon: None,
            metadata: None,
            sort_order: 0,
            is_pinned: false,
            pinned_at: None,
            pinned_slot: None,
            created_at: chrono::DateTime::default(),
            last_accessed: chrono::DateTime::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Folder {
    pub id: i64,
    pub name: String,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub is_system: bool,
    pub sort_order: i64,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();

pub fn get_runtime() -> Result<&'static tokio::runtime::Runtime, String> {
    if let Some(rt) = RUNTIME.get() {
        return Ok(rt);
    }

    let rt = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .map_err(|e| e.to_string())?;

    RUNTIME.set(rt).ok();
    Ok(RUNTIME.get().unwrap())
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct ClipImage {
    pub clip_uuid: String,
    pub full_content: Vec<u8>,
    pub file_path: Option<String>,
    pub file_size: i64,
    pub storage_kind: String,
    pub mime_type: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupData {
    pub version: String,
    pub clips: Vec<Clip>,
    pub folders: Vec<Folder>,
    pub clip_images: Vec<ClipImage>,
    pub settings: AppSettings,
    #[serde(default)]
    pub progress: Option<crate::progress::ProgressSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClipboardItem {
    pub id: String,
    pub clip_type: String,
    pub content: String,
    pub preview: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub card_preview: Option<String>,
    pub content_length: usize,
    pub folder_id: Option<String>,
    pub created_at: String,
    pub source_app: Option<String>,
    pub source_icon: Option<String>,
    pub metadata: Option<String>,
    pub image_path: Option<String>,
    pub is_pinned: bool,
    pub pinned_slot: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FolderItem {
    pub id: String,
    pub name: String,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub is_system: bool,
    pub item_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SourceAppItem {
    pub app: String,
    pub icon: Option<String>,
    pub count: i64,
}

impl AppSettings {
    /// True while toasts are paused from the tray menu, either permanently or
    /// until the stored expiry timestamp. Evaluated dynamically, so a timed
    /// pause expires without any cleanup step.
    pub fn notifications_paused(&self) -> bool {
        if self.notifications_pause_permanent {
            return true;
        }
        match &self.notifications_pause_until {
            Some(until) => chrono::DateTime::parse_from_rfc3339(until)
                .map(|expiry| expiry > chrono::Utc::now())
                .unwrap_or(false),
            None => false,
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn legacy_settings_skip_onboarding_but_new_profiles_need_it() {
        assert!(!super::AppSettings::default().onboarding_completed);
        assert!(super::AppSettings::default().onboarding_samples);
        assert!(
            !super::AppSettings::default().startup_with_windows,
            "fresh profiles must not start with Windows enabled before the installer or Settings opts in"
        );
        let legacy: super::AppSettings = serde_json::from_str("{}").unwrap();
        assert!(legacy.onboarding_completed);
        assert!(!legacy.startup_with_windows);
        let pending: super::AppSettings = serde_json::from_str(r#"{"onboarding_completed":false}"#).unwrap();
        assert!(!pending.onboarding_completed);
        assert!(pending.onboarding_samples);
    }
    use super::AppSettings;

    #[test]
    fn detail_panel_preferences_round_trip_with_defaults() {
        let mut settings: AppSettings = serde_json::from_str("{}").expect("default settings");
        assert!(settings.full_detail_panel_open);
        assert_eq!(settings.full_detail_preview_text_zoom, 1.0);

        settings.full_detail_panel_open = false;
        settings.full_detail_preview_text_zoom = 1.25;
        let json = serde_json::to_value(&settings).expect("serialize settings");
        let restored: AppSettings = serde_json::from_value(json).expect("deserialize settings");
        assert!(!restored.full_detail_panel_open);
        assert_eq!(restored.full_detail_preview_text_zoom, 1.25);
    }

    #[test]
    fn retired_full_scroll_direction_is_ignored_in_legacy_profiles() {
        let settings: AppSettings = serde_json::from_str(
            r#"{"view_mode":"full","full_scroll_direction":"horizontal","full_grid_scale":1.25}"#,
        ).expect("legacy horizontal profile remains readable");
        assert_eq!(settings.view_mode, "full");
        assert_eq!(settings.full_grid_scale, 1.25);
        let saved = serde_json::to_value(&settings).expect("serialize current profile");
        assert!(saved.get("full_scroll_direction").is_none());
    }

    #[test]
    fn reset_view_on_paste_defaults_to_enabled() {
        let settings = AppSettings::default();
        assert!(settings.reset_view_on_paste);

        let legacy_settings: AppSettings =
            serde_json::from_str("{}").expect("legacy settings use current defaults");
        assert!(legacy_settings.reset_view_on_paste);
    }

    #[test]
    fn toast_monitor_defaults_to_active_and_preserves_explicit_values() {
        assert_eq!(AppSettings::default().toast_monitor, "active");

        let missing: AppSettings =
            serde_json::from_str("{}").expect("missing toast_monitor uses default");
        assert_eq!(missing.toast_monitor, "active");

        let primary: AppSettings = serde_json::from_str(r#"{"toast_monitor":"primary"}"#)
            .expect("explicit primary toast_monitor is preserved");
        assert_eq!(primary.toast_monitor, "primary");

        let indexed: AppSettings = serde_json::from_str(r#"{"toast_monitor":"2"}"#)
            .expect("explicit indexed toast_monitor is preserved");
        assert_eq!(indexed.toast_monitor, "2");
    }
}
