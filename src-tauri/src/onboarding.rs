use crate::{database::Database, models::AppSettings, settings_manager::SettingsManager};
use serde::{Deserialize, Serialize};
use std::{
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
use tauri::{Emitter, Manager};

static WINDOW_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static FINISH_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static WINDOW_READY: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct OnboardingDraft {
    pub language: String,
    pub theme: String,
    /// Tints come from the frontend table; this only checks the shape.
    #[serde(default)]
    pub tint: String,
    pub view_mode: String,
    pub step: u8,
    pub include_samples: bool,
}

impl OnboardingDraft {
    fn validate(&self) -> Result<(), String> {
        if !crate::i18n_languages::is_shipped(&self.language)
            || !["cyberpaste", "dark", "light", "system"].contains(&self.theme.as_str())
            || !["compact", "full"].contains(&self.view_mode.as_str())
            || self.step > 3
            || !self.tint.chars().all(|c| c.is_ascii_lowercase())
            || self.tint.len() > 16
        {
            return Err("Invalid onboarding choices".into());
        }
        Ok(())
    }

    fn apply(&self, settings: &mut AppSettings) {
        settings.language = self.language.clone();
        settings.theme = self.theme.clone();
        if !self.tint.is_empty() {
            settings.tint = self.tint.clone();
        }
        settings.mica_effect = crate::effect_for_theme(&self.theme).to_string();
        settings.view_mode = self.view_mode.clone();
        if !settings.onboarding_completed {
            settings.onboarding_step = self.step;
            settings.onboarding_samples = self.include_samples;
        }
    }
}

fn mark_skipped(settings: &mut AppSettings) -> bool {
    if settings.onboarding_completed {
        return false;
    }
    settings.onboarding_completed = true;
    settings.pinned = false;
    true
}

fn onboarding_window_rect(
    desired_width: f64,
    desired_height: f64,
    scale: f64,
    work_x: i32,
    work_y: i32,
    work_width: u32,
    work_height: u32,
) -> (i32, i32, u32, u32) {
    let margin = (16.0 * scale).round() as u32;
    let max_width = work_width.saturating_sub(margin * 2).max(1);
    let max_height = work_height.saturating_sub(margin * 2).max(1);
    let width = ((desired_width * scale).round().max(1.0) as u32).min(max_width).max(1);
    let height = ((desired_height * scale).round().max(1.0) as u32).min(max_height).max(1);
    let x = work_x + (work_width.saturating_sub(width) / 2) as i32;
    let y = work_y + (work_height.saturating_sub(height) / 2) as i32;
    (x, y, width, height)
}

pub async fn migrate_state(
    path: &Path,
    db: &Database,
    settings: &mut AppSettings,
) -> Result<bool, String> {
    let result: Option<String> =
        sqlx::query_scalar("SELECT value FROM settings WHERE key = 'onboarding_result'")
            .fetch_optional(&db.pool)
            .await
            .map_err(|e| e.to_string())?;
    // The database transaction is authoritative if JSON persistence was
    // interrupted after creating the examples. Never create them twice.
    if !settings.onboarding_completed {
        if let Some(result) = result {
            let draft: OnboardingDraft =
                serde_json::from_str(&result).map_err(|e| e.to_string())?;
            draft.validate()?;
            draft.apply(settings);
            settings.onboarding_completed = true;
            settings.pinned = false;
            return Ok(true);
        }
    }
    let has_state = std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .is_some_and(|s| s.get("onboarding_completed").is_some());
    if !has_state {
        let records: i64 = sqlx::query_scalar(
            "SELECT (SELECT COUNT(*) FROM clips) + (SELECT COUNT(*) FROM settings)",
        )
        .fetch_one(&db.pool)
        .await
        .map_err(|e| e.to_string())?;
        if path.exists() || records > 0 {
            settings.onboarding_completed = true;
            return Ok(true);
        }
    }
    Ok(false)
}

/// Commit example creation and its completion marker atomically. Retrying
/// after a crash returns the original choices, including opting out of samples.
async fn commit_profile(
    db: &Database,
    draft: &OnboardingDraft,
    hotkey: &str,
) -> Result<OnboardingDraft, String> {
    draft.validate()?;
    let mut tx = db.pool.begin().await.map_err(|e| e.to_string())?;
    let existing: Option<String> =
        sqlx::query_scalar("SELECT value FROM settings WHERE key = 'onboarding_result'")
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    if let Some(existing) = existing {
        return serde_json::from_str(&existing).map_err(|e| e.to_string());
    }
    if draft.include_samples {
        Database::write_sample_clips(&mut tx, &draft.language, hotkey, true)
            .await
            .map_err(|e| e.to_string())?;
    }
    sqlx::query("INSERT INTO settings (key, value) VALUES ('onboarding_result', ?)")
        .bind(serde_json::to_string(draft).map_err(|e| e.to_string())?)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(draft.clone())
}

pub fn capture_allowed(app: &tauri::AppHandle) -> bool {
    app.try_state::<Arc<SettingsManager>>()
        .is_some_and(|manager| manager.get().onboarding_completed)
}

pub fn request_open(app: &tauri::AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = open(&app).await {
            log::error!("Failed to open onboarding: {error}");
        }
    });
}

fn apply_theme(app: &tauri::AppHandle, settings: &AppSettings) {
    for label in ["main", "onboarding"] {
        if let Some(window) = app.get_webview_window(label) {
            let theme = if settings.theme == "light" {
                tauri::Theme::Light
            } else if settings.theme == "system" {
                window.theme().unwrap_or(tauri::Theme::Dark)
            } else {
                tauri::Theme::Dark
            };
            crate::apply_window_background(&window, &settings.theme);
            crate::apply_window_effect(
                &window,
                crate::effect_for_theme(&settings.theme),
                &theme,
                label != "main" || settings.view_mode != "full",
            );
        }
    }
}

async fn open(app: &tauri::AppHandle) -> Result<(), String> {
    let _guard = WINDOW_LOCK.lock().await;
    if crate::app_lock::is_locked() {
        return Err(crate::app_lock::ERR_LOCKED.into());
    }
    if let Some(window) = app.get_webview_window("onboarding") {
        if WINDOW_READY.load(Ordering::SeqCst) {
            window.unminimize().map_err(|e| e.to_string())?;
            window.show().map_err(|e| e.to_string())?;
            window.set_focus().map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    WINDOW_READY.store(false, Ordering::SeqCst);
    let window = crate::apply_test_webview2_args(tauri::WebviewWindowBuilder::new(
        app,
        "onboarding",
        tauri::WebviewUrl::App("index.html?window=onboarding".into()),
    ))
    .title("CyberPaste")
    .inner_size(920.0, 640.0)
    .center()
    .resizable(false)
    .maximizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .visible(false)
    .build()
    .map_err(|e| e.to_string())?;
    crate::suppress_window_border(&window);
    let monitor = app
        .get_webview_window("main")
        .and_then(|main| main.current_monitor().ok().flatten())
        .or_else(|| window.primary_monitor().ok().flatten());
    if let Some(monitor) = monitor {
        let work = monitor.work_area();
        let (x, y, width, height) = onboarding_window_rect(
            920.0,
            640.0,
            monitor.scale_factor(),
            work.position.x,
            work.position.y,
            work.size.width,
            work.size.height,
        );
        window
            .set_size(tauri::PhysicalSize::new(width, height))
            .map_err(|e| e.to_string())?;
        window
            .set_position(tauri::PhysicalPosition::new(x, y))
            .map_err(|e| e.to_string())?;
    }
    apply_theme(app, &app.state::<Arc<SettingsManager>>().get());
    Ok(())
}

#[tauri::command]
pub async fn open_onboarding(app: tauri::AppHandle) -> Result<(), String> {
    open(&app).await
}

#[tauri::command]
pub fn onboarding_ready(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "onboarding" {
        return Err("Invalid onboarding window".into());
    }
    WINDOW_READY.store(true, Ordering::SeqCst);
    window.show().map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_onboarding_draft(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    draft: OnboardingDraft,
) -> Result<(), String> {
    if window.label() != "onboarding" {
        return Err("Invalid onboarding window".into());
    }
    crate::app_lock::require_unlocked()?;
    draft.validate()?;
    let manager = app.state::<Arc<SettingsManager>>();
    let previous_theme = manager.get().theme;
    manager.update_sync(|settings| {
        draft.apply(settings);
        settings.onboarding_revision = settings.onboarding_revision.wrapping_add(1);
    })?;
    if previous_theme != draft.theme {
        apply_theme(&app, &manager.get());
    }
    crate::settings_manager::emit_changed(&app);
    Ok(())
}

fn close_onboarding_window(
    app: &tauri::AppHandle,
    window: &tauri::WebviewWindow,
    first_run: bool,
) -> Result<(), String> {
    window.destroy().map_err(|e| e.to_string())?;
    crate::settings_manager::emit_changed(app);
    let _ = app.emit("clipboard-change", ());
    if first_run {
        if let Some(main) = app.get_webview_window("main") {
            crate::position_window_at_bottom(&main);
            let _ = main.set_focus();
        }
    } else if let Some(settings_window) = app.get_webview_window("settings") {
        let _ = settings_window.set_focus();
    } else if let Some(main) = app.get_webview_window("main") {
        if main.is_visible().unwrap_or(false) {
            let _ = main.set_focus();
        }
    }
    #[cfg(target_os = "windows")]
    if first_run {
        let app_tip = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
            if let Err(error) = crate::tray_pin_tip::show_if_needed(app_tip).await {
                log::warn!("onboarding.tray-pin-tip: {error}");
            }
        });
    }
    Ok(())
}

#[tauri::command]
pub async fn finish_onboarding(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    if window.label() != "onboarding" {
        return Err("Invalid onboarding window".into());
    }
    crate::app_lock::require_unlocked()?;
    let _guard = FINISH_LOCK.lock().await;
    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();
    let first_run = !settings.onboarding_completed;
    if first_run {
        if settings.onboarding_step != 2 {
            return Err("Onboarding is not ready to finish".into());
        }
        let draft = OnboardingDraft {
            language: settings.language.clone(),
            theme: settings.theme.clone(),
            tint: settings.tint.clone(),
            view_mode: settings.view_mode.clone(),
            step: 2,
            include_samples: settings.onboarding_samples,
        };
        let saved = commit_profile(
            app.state::<Arc<Database>>().inner(),
            &draft,
            &settings.hotkey,
        )
        .await?;
        manager.update_sync(|settings| {
            saved.apply(settings);
            settings.onboarding_completed = true;
            settings.pinned = false;
        })?;
    }
    close_onboarding_window(&app, &window, first_run)
}

#[tauri::command]
pub async fn dismiss_onboarding(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    if window.label() != "onboarding" {
        return Err("Invalid onboarding window".into());
    }
    crate::app_lock::require_unlocked()?;
    let _guard = FINISH_LOCK.lock().await;
    let manager = app.state::<Arc<SettingsManager>>();
    let first_run = !manager.get().onboarding_completed;
    if first_run {
        manager.update_sync(|settings| {
            mark_skipped(settings);
        })?;
    }
    close_onboarding_window(&app, &window, first_run)
}

#[cfg(test)]
mod tests {
    use super::*;
    async fn database() -> Database {
        let path =
            std::env::temp_dir().join(format!("cyberpaste-onboarding-{}.db", uuid::Uuid::new_v4()));
        let db = Database::new(path.to_str().unwrap()).await;
        db.migrate().await.unwrap();
        db
    }
    fn draft(samples: bool) -> OnboardingDraft {
        OnboardingDraft {
            language: "es".into(),
            theme: "light".into(),
            tint: "cyan".into(),
            view_mode: "compact".into(),
            step: 2,
            include_samples: samples,
        }
    }

    #[tokio::test]
    async fn new_profiles_wait_but_existing_profiles_skip_onboarding() {
        let db = database().await;
        let path = db.path.with_extension("json");
        let mut settings = AppSettings::default();
        assert!(!migrate_state(&path, &db, &mut settings).await.unwrap());
        assert!(!settings.onboarding_completed);
        std::fs::write(&path, "{}").unwrap();
        assert!(migrate_state(&path, &db, &mut settings).await.unwrap());
        assert!(settings.onboarding_completed);
        std::fs::write(&path, r#"{"onboarding_completed":false}"#).unwrap();
        settings.onboarding_completed = false;
        assert!(!migrate_state(&path, &db, &mut settings).await.unwrap());
        assert!(!settings.onboarding_completed);
        db.pool.close().await;
    }

    #[tokio::test]
    async fn completion_is_localized_idempotent_and_recovers_after_json_failure() {
        let db = database().await;
        commit_profile(&db, &draft(true), "Alt+V").await.unwrap();
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM clips")
            .fetch_one(&db.pool)
            .await
            .unwrap();
        assert_eq!(count, 5);
        commit_profile(&db, &draft(true), "Alt+V").await.unwrap();
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM clips")
            .fetch_one(&db.pool)
            .await
            .unwrap();
        assert_eq!(count, 5);
        let welcome: String =
            sqlx::query_scalar("SELECT CAST(content AS TEXT) FROM clips WHERE sort_order = 1")
                .fetch_one(&db.pool)
                .await
                .unwrap();
        assert!(welcome.starts_with("Te damos la bienvenida"));
        assert!(welcome.contains("Alt+V"));
        let sources: Vec<String> = sqlx::query_scalar("SELECT source_app FROM clips")
            .fetch_all(&db.pool).await.unwrap();
        assert_eq!(sources, vec!["CyberPaste"; 5]);
        let mut settings = AppSettings::default();
        assert!(
            migrate_state(&db.path.with_extension("json"), &db, &mut settings)
                .await
                .unwrap()
        );
        assert!(settings.onboarding_completed);
        assert_eq!(settings.language, "es");
        assert_eq!(settings.theme, "light");
        assert_eq!(settings.tint, "cyan", "the chosen tint was not applied");
        assert!(!settings.pinned);
        db.pool.close().await;
    }

    #[test]
    fn a_tint_that_is_not_a_plain_slug_is_refused() {
        let mut draft = draft(false);
        draft.tint = "Cyan; DROP TABLE clips".into();
        assert!(draft.validate().is_err(), "a payload was accepted as a tint");
        draft.tint = String::new();
        assert!(draft.validate().is_ok(), "a profile without a tint was refused");
    }

    #[test]
    fn skipping_completes_without_seeding_examples_or_changing_choices() {
        let mut settings = AppSettings {
            language: "de".into(),
            theme: "dark".into(),
            tint: "violet".into(),
            view_mode: "full".into(),
            onboarding_samples: true,
            ..AppSettings::default()
        };
        assert!(mark_skipped(&mut settings));
        assert!(settings.onboarding_completed);
        assert!(!settings.pinned);
        assert_eq!(settings.language, "de");
        assert_eq!(settings.theme, "dark");
        assert_eq!(settings.tint, "violet");
        assert_eq!(settings.view_mode, "full");
        assert!(settings.onboarding_samples);
        assert!(!mark_skipped(&mut settings), "already completed stays idempotent");
    }

    #[test]
    fn the_onboarding_window_is_clamped_inside_the_work_area_with_a_margin() {
        // 1024x768 at 125% scaling leaves roughly 819x614 DIPs of work area.
        let (x, y, width, height) = onboarding_window_rect(920.0, 640.0, 1.25, 0, 0, 1024, 720);
        assert_eq!((width, height), (984, 680));
        assert!(width <= 1024 - 40 && height <= 720 - 40);
        assert_eq!((x, y), (20, 20));

        // Normal display: requested size, centered, never larger than requested.
        let (x, y, width, height) = onboarding_window_rect(920.0, 640.0, 1.0, 100, 50, 1920, 1040);
        assert_eq!((width, height), (920, 640));
        assert_eq!((x, y), (600, 250));
    }

    #[tokio::test]
    async fn declining_examples_stays_empty_across_retries_and_startups() {
        let db = database().await;
        commit_profile(&db, &draft(false), "Alt+V").await.unwrap();
        assert!(
            !commit_profile(&db, &draft(true), "Alt+V")
                .await
                .unwrap()
                .include_samples
        );
        db.upgrade_sample_clips("es", "Alt+V").await.unwrap();
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM clips")
            .fetch_one(&db.pool)
            .await
            .unwrap();
        assert_eq!(count, 0);
        db.pool.close().await;
    }

    #[tokio::test]
    async fn marker_failure_rolls_back_example_creation() {
        let db = database().await;
        sqlx::query("CREATE TRIGGER fail_completion BEFORE INSERT ON settings WHEN NEW.key = 'onboarding_result' BEGIN SELECT RAISE(ABORT, 'simulated write failure'); END")
            .execute(&db.pool).await.unwrap();
        assert!(commit_profile(&db, &draft(true), "Alt+V").await.is_err());
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM clips")
            .fetch_one(&db.pool)
            .await
            .unwrap();
        assert_eq!(count, 0);
        db.pool.close().await;
    }
}
