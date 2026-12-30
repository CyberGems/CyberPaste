#![allow(non_snake_case)] // crate name CyberPaste is intentional

mod dev_tray_badge;
mod github_star;
mod github_star_cli;
mod card_preview;
mod clip_drop;
mod clipboard_image_intent;
mod sample_clips;
mod i18n_languages;
mod onboarding;
use std::fs;
use std::str::FromStr;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{
    image::Image,
    tray::{TrayIcon, TrayIconBuilder},
    Emitter, Listener, Manager,
};
#[cfg(not(any(feature = "app-store", feature = "portable")))]
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

static IS_ANIMATING: AtomicBool = AtomicBool::new(false);
static MAIN_WINDOW_READY: AtomicBool = AtomicBool::new(false);
static MAIN_WINDOW_SHOW_PENDING: AtomicBool = AtomicBool::new(false);

// Win+Up / Win+Down and Alt+F4 never reach this window's WebView: it is a
// layered, borderless panel, so the shell cannot snap it and Windows consumes
// the keys before the page sees them. Both are handled natively instead.
#[cfg(target_os = "windows")]
fn alt_is_down() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_MENU};
    unsafe { (GetAsyncKeyState(VK_MENU.0 as i32) & 0x8000u16 as i16) != 0 }
}

#[cfg(not(target_os = "windows"))]
fn alt_is_down() -> bool {
    false
}

// is_maximized() can lag behind the native window for this layered panel, so
// the gesture reads the real zoom state before choosing an action.
#[cfg(target_os = "windows")]
fn window_is_zoomed(win: &tauri::WebviewWindow) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::IsZoomed;
    match win.hwnd() {
        Ok(hwnd) => unsafe { IsZoomed(hwnd).as_bool() },
        Err(_) => win.is_maximized().unwrap_or(false),
    }
}

#[cfg(not(target_os = "windows"))]
fn window_is_zoomed(win: &tauri::WebviewWindow) -> bool {
    win.is_maximized().unwrap_or(false)
}

fn window_gesture_shortcuts() -> [tauri_plugin_global_shortcut::Shortcut; 2] {
    use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};
    [
        Shortcut::new(Some(Modifiers::SUPER), Code::ArrowUp),
        Shortcut::new(Some(Modifiers::SUPER), Code::ArrowDown),
    ]
}

// The gestures are registered only while the panel is focused, so Win+Up and
// Win+Down keep working for every other window the rest of the time.
fn set_window_gestures(app: &tauri::AppHandle, enabled: bool) {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

    let [up, down] = window_gesture_shortcuts();
    if !enabled {
        let _ = app.global_shortcut().unregister(up);
        let _ = app.global_shortcut().unregister(down);
        return;
    }

    for (shortcut, maximize) in [(up, true), (down, false)] {
        let handle = app.clone();
        let _ = app.global_shortcut().on_shortcut(shortcut, move |_app, _shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            let Some(win) = handle.get_webview_window("main") else {
                return;
            };
            if !win.is_focused().unwrap_or(false) {
                return;
            }
            let zoomed = window_is_zoomed(&win);
            // Windows semantics: Win+Up only maximizes; Win+Down restores a
            // maximized window and minimizes any other one.
            if maximize {
                if !zoomed {
                    let _ = win.maximize();
                }
            } else if zoomed {
                let _ = win.unmaximize();
            } else {
                let _ = win.minimize();
            }
        });
    }
}
static LAST_SHOW_TIME: AtomicI64 = AtomicI64::new(0);
static SHOW_GEN: AtomicUsize = AtomicUsize::new(0);
static MAIN_SAW_FOREGROUND: AtomicBool = AtomicBool::new(false);
static SHOW_INITIAL_FG: std::sync::atomic::AtomicPtr<()> =
    std::sync::atomic::AtomicPtr::new(std::ptr::null_mut());
static STARTUP_FOCUS_GRACE_UNTIL: AtomicI64 = AtomicI64::new(0);
static SKIP_LOCK_ON_NEXT_HIDE: AtomicBool = AtomicBool::new(false);
static BLOCK_WINDOW_HIDE: AtomicBool = AtomicBool::new(false);
static HAS_PENDING_UNDOS: AtomicBool = AtomicBool::new(false);
static NATIVE_DIALOG_DEPTH: AtomicUsize = AtomicUsize::new(0);
static NATIVE_DIALOG_SUPPRESS_UNTIL: AtomicI64 = AtomicI64::new(0);

pub fn set_window_hide_blocked(blocked: bool) {
    BLOCK_WINDOW_HIDE.store(blocked, Ordering::SeqCst);
}

pub fn is_window_hide_blocked() -> bool {
    BLOCK_WINDOW_HIDE.load(Ordering::SeqCst)
}

pub fn set_has_pending_undos(has: bool) {
    HAS_PENDING_UNDOS.store(has, Ordering::SeqCst);
}

pub fn has_pending_undos() -> bool {
    HAS_PENDING_UNDOS.load(Ordering::SeqCst)
}
/// WebView2 can reject concurrent controller creation when several windows share
/// the default user-data folder. Serialize secondary-window creation on Windows.
pub(crate) static WEBVIEW_CREATE_LOCK: Mutex<()> = Mutex::new(());
static TARGET_FOREGROUND_HND: std::sync::atomic::AtomicPtr<()> =
    std::sync::atomic::AtomicPtr::new(std::ptr::null_mut());

pub struct NativeDialogGuard;

impl NativeDialogGuard {
    pub fn new() -> Self {
        NATIVE_DIALOG_DEPTH.fetch_add(1, Ordering::SeqCst);
        Self
    }
}

impl Drop for NativeDialogGuard {
    fn drop(&mut self) {
        if NATIVE_DIALOG_DEPTH.fetch_sub(1, Ordering::SeqCst) == 1 {
            let suppress_until = chrono::Local::now().timestamp_millis() + 750;
            NATIVE_DIALOG_SUPPRESS_UNTIL.store(suppress_until, Ordering::SeqCst);
        }
    }
}

fn native_dialog_is_open() -> bool {
    NATIVE_DIALOG_DEPTH.load(Ordering::SeqCst) > 0
        || chrono::Local::now().timestamp_millis()
            < NATIVE_DIALOG_SUPPRESS_UNTIL.load(Ordering::SeqCst)
}

fn cursor_inside_window(win: &tauri::WebviewWindow, x: i32, y: i32) -> bool {
    match (win.outer_position(), win.outer_size()) {
        (Ok(pos), Ok(size)) => {
            x >= pos.x - 8
                && x <= pos.x + size.width as i32 + 8
                && y >= pos.y - 8
                && y <= pos.y + size.height as i32 + 8
        }
        _ => true,
    }
}

#[cfg(target_os = "windows")]
fn foreground_window_relation(
    app: &tauri::AppHandle,
    win: &tauri::WebviewWindow,
) -> (windows::Win32::Foundation::HWND, bool, bool) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{GetAncestor, GetForegroundWindow, GA_ROOT};

    let our_hwnd = win.hwnd().ok().map(|handle| HWND(handle.0 as _));
    let foreground = unsafe { GetForegroundWindow() };
    let foreground_root = unsafe { GetAncestor(foreground, GA_ROOT) };
    let foreground_is_ours =
        our_hwnd.is_some_and(|hwnd| hwnd == foreground || hwnd == foreground_root);
    // Secondary windows are app-owned. Only the welcome toast qualifies;
    // ordinary toasts and the tray popup must still allow auto-hide.
    let mut foreground_is_sibling = ["settings", "about", "image_viewer"].iter().any(|label| {
        app.get_webview_window(label)
            .and_then(|secondary| secondary.hwnd().ok())
            .is_some_and(|handle| {
                let hwnd = HWND(handle.0 as _);
                hwnd == foreground || hwnd == foreground_root
            })
    });
    if !foreground_is_sibling && crate::commands::is_welcome_toast_guard_active() {
        foreground_is_sibling = app
            .get_webview_window("toast")
            .and_then(|toast| toast.hwnd().ok())
            .is_some_and(|handle| {
                let hwnd = HWND(handle.0 as _);
                hwnd == foreground || hwnd == foreground_root
            });
    }
    (foreground, foreground_is_ours, foreground_is_sibling)
}

#[cfg(target_os = "windows")]
fn describe_hwnd(hwnd: windows::Win32::Foundation::HWND) -> String {
    use windows::Win32::UI::WindowsAndMessaging::GetClassNameW;
    if hwnd.0.is_null() {
        return "null".to_string();
    }
    let mut buf = [0u16; 64];
    let len = unsafe { GetClassNameW(hwnd, &mut buf) };
    let class = if len > 0 {
        String::from_utf16_lossy(&buf[..len as usize])
    } else {
        "?".to_string()
    };
    format!("{class}(0x{:x})", hwnd.0 as usize)
}

#[cfg(target_os = "windows")]
pub(crate) fn force_window_foreground(window: &tauri::WebviewWindow) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows::Win32::UI::WindowsAndMessaging::{
        AllowSetForegroundWindow, BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId,
        SetForegroundWindow, ASFW_ANY,
    };

    let Ok(handle) = window.hwnd() else {
        let _ = window.set_focus();
        return;
    };
    let hwnd_raw = handle.0 as isize;

    let apply = move |win: &tauri::WebviewWindow| {
        let hwnd = HWND(hwnd_raw as *mut core::ffi::c_void);
        unsafe {
            let _ = AllowSetForegroundWindow(ASFW_ANY);
            let fg = GetForegroundWindow();
            if fg != hwnd {
                let fg_thread = if !fg.0.is_null() {
                    GetWindowThreadProcessId(fg, None)
                } else {
                    0
                };
                let ui_thread = GetCurrentThreadId();
                let attached = fg_thread != 0
                    && fg_thread != ui_thread
                    && AttachThreadInput(ui_thread, fg_thread, true).as_bool();

                let _ = BringWindowToTop(hwnd);
                let _ = SetForegroundWindow(hwnd);

                if attached {
                    let _ = AttachThreadInput(ui_thread, fg_thread, false);
                }
            }
        }
        let _ = win.set_focus();
        LAST_SHOW_TIME.store(chrono::Local::now().timestamp_millis(), Ordering::SeqCst);
    };

    let ui_thread = unsafe { GetWindowThreadProcessId(HWND(hwnd_raw as _), None) };
    let current_thread = unsafe { GetCurrentThreadId() };
    if ui_thread == 0 || ui_thread == current_thread {
        apply(window);
        return;
    }

    // Run on the HWND's owning UI thread so AttachThreadInput attaches the
    // actual message queue and waits for cold-wake paging before stamping LAST_SHOW_TIME.
    let (tx, rx) = std::sync::mpsc::sync_channel::<()>(1);
    let win_for_ui = window.clone();
    if window
        .run_on_main_thread(move || {
            apply(&win_for_ui);
            let _ = tx.try_send(());
        })
        .is_ok()
    {
        let _ = rx.recv_timeout(std::time::Duration::from_millis(500));
    } else {
        apply(window);
    }
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn force_window_foreground(window: &tauri::WebviewWindow) {
    let _ = window.set_focus();
}

/// Always-on-top windows on Windows often keep focus when the user clicks the
/// desktop, so `Focused(false)` never arrives. Watch the foreground window and
/// outside clicks directly.
fn start_main_window_outside_click_watcher(app: tauri::AppHandle) {
    #[cfg(target_os = "windows")]
    {
        std::thread::spawn(move || {
            use windows::Win32::Foundation::POINT;
            use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
            use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

            let mut prev_down = false;
            let mut focus_left_streak: u8 = 0;
            let mut tracked_show_gen = SHOW_GEN.load(Ordering::SeqCst);
            loop {
                std::thread::sleep(std::time::Duration::from_millis(16));
                let key_state = unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) as u16 };
                let down = (key_state & 0x8000) != 0;
                // Only detect fresh left-button presses after the grace window;
                // never use bit 0x0001 which preserves clicks from before show().
                let clicked = down && !prev_down;
                prev_down = down;

                let current_gen = SHOW_GEN.load(Ordering::SeqCst);
                if current_gen != tracked_show_gen {
                    tracked_show_gen = current_gen;
                    focus_left_streak = 0;
                }

                let Some(win) = app.get_webview_window("main") else {
                    focus_left_streak = 0;
                    continue;
                };
                if !win.is_visible().unwrap_or(false) || IS_ANIMATING.load(Ordering::SeqCst) {
                    focus_left_streak = 0;
                    continue;
                }

                let (foreground, foreground_is_ours, foreground_is_sibling) =
                    foreground_window_relation(&app, &win);
                if foreground_is_ours {
                    MAIN_SAW_FOREGROUND.store(true, Ordering::SeqCst);
                }

                // Update TARGET_FOREGROUND_HND whenever an external application is active
                if !foreground.0.is_null() && !foreground_is_ours && !foreground_is_sibling {
                    TARGET_FOREGROUND_HND.store(foreground.0 as *mut (), Ordering::Relaxed);
                }

                let settings = app
                    .try_state::<Arc<settings_manager::SettingsManager>>()
                    .map(|manager| manager.get());
                let Some(settings) = settings else {
                    focus_left_streak = 0;
                    continue;
                };
                if !settings.hide_on_blur
                    || settings.pinned
                    || is_window_hide_blocked()
                    || has_pending_undos()
                    || native_dialog_is_open()
                    || commands::is_welcome_toast_guard_active()
                {
                    focus_left_streak = 0;
                    continue;
                }
                let now = chrono::Local::now().timestamp_millis();
                if now < STARTUP_FOCUS_GRACE_UNTIL.load(Ordering::SeqCst) {
                    focus_left_streak = 0;
                    continue;
                }
                if now - LAST_SHOW_TIME.load(Ordering::SeqCst) < 750 {
                    focus_left_streak = 0;
                    continue;
                }

                let mut point = POINT { x: 0, y: 0 };
                let have_cursor = unsafe { GetCursorPos(&mut point) }.is_ok();
                let inside = have_cursor && cursor_inside_window(&win, point.x, point.y);
                // Resize/drag keeps the button down over the window.
                if down && inside {
                    focus_left_streak = 0;
                    continue;
                }

                let clicked_outside = clicked && have_cursor && !inside;
                let saw_fg = MAIN_SAW_FOREGROUND.load(Ordering::SeqCst);
                let initial_fg = SHOW_INITIAL_FG.load(Ordering::SeqCst);
                let fg_switched_to_other_app =
                    saw_fg || (!initial_fg.is_null() && foreground.0 as *mut () != initial_fg);
                let focus_left_now = !foreground_is_ours
                    && !foreground_is_sibling
                    && !foreground.0.is_null()
                    && fg_switched_to_other_app;
                if focus_left_now {
                    focus_left_streak = focus_left_streak.saturating_add(1);
                } else {
                    focus_left_streak = 0;
                }
                let focus_left = focus_left_streak >= 5;
                if clicked_outside || focus_left {
                    focus_left_streak = 0;
                    log::debug!(
                        "Auto-hide trigger=watcher clicked_outside={} focus_left={} fg={}",
                        clicked_outside,
                        focus_left,
                        describe_hwnd(foreground)
                    );
                    crate::animate_window_hide(&win, None);
                }
            }
        });
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
    }
}

mod ai;
mod app_lock;
mod backup;
mod clipboard;
mod commands;
mod updater;
mod constants;
mod content_limits;
mod database;
mod highlight;
mod models;
mod ocr;
mod progress;
mod power_resume;
mod quiet_hours;
mod secrets;
mod settings_commands;
mod settings_manager;
mod window_position;
#[cfg(target_os = "windows")]
mod tray_pin_tip;
#[cfg(target_os = "windows")]
mod windows_notification_area;

/// Force Win11 immersive dark popup menus (rounded corners, soft chrome).
/// Kept for any remaining native menus; tray uses a custom HTML popup.
#[cfg(target_os = "windows")]
fn setup_menu_theme() {
    use windows::core::PCSTR;
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryA};
    use windows::core::s;

    unsafe {
        let Ok(uxtheme) = LoadLibraryA(s!("uxtheme.dll")) else {
            return;
        };

        // Ordinal 135: SetPreferredAppMode (Win10 1903+) — 2 = ForceDark
        type SetPreferredAppMode = unsafe extern "system" fn(i32) -> i32;
        if let Some(ptr) = GetProcAddress(uxtheme, PCSTR::from_raw(135usize as *const u8)) {
            let f: SetPreferredAppMode = std::mem::transmute(ptr);
            f(2);
        }

        // Ordinal 136: FlushMenuThemes — drop cached classic menu chrome
        type FlushMenuThemes = unsafe extern "system" fn();
        if let Some(ptr) = GetProcAddress(uxtheme, PCSTR::from_raw(136usize as *const u8)) {
            let f: FlushMenuThemes = std::mem::transmute(ptr);
            f();
        }

        // Ordinal 104: RefreshImmersiveColorPolicyState
        type RefreshImmersive = unsafe extern "system" fn();
        if let Some(ptr) = GetProcAddress(uxtheme, PCSTR::from_raw(104usize as *const u8)) {
            let f: RefreshImmersive = std::mem::transmute(ptr);
            f();
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn setup_menu_theme() {}

use database::Database;
use models::get_runtime;
use settings_manager::SettingsManager;

pub fn run_app() {
    #[cfg(target_os = "windows")]
    setup_menu_theme();

    let data_dir = get_data_dir();
    fs::create_dir_all(&data_dir).ok();
    let db_path = data_dir.join("cyber_paste.db");
    let db_path_str = db_path.to_str().unwrap_or("cyber_paste.db").to_string();

    let rt = get_runtime().expect("Failed to get global tokio runtime");
    let _guard = rt.enter();

    let db = rt.block_on(async { Database::new(&db_path_str).await });

    rt.block_on(async {
        db.migrate().await.ok();
    });

    let db_arc = Arc::new(db);
    let launched_from_windows_startup = cfg!(target_os = "windows")
        && std::env::args()
            .any(|arg| arg.eq_ignore_ascii_case("--autostart"));

    let mut log_builder = tauri_plugin_log::Builder::default()
        .max_file_size(256 * 1024)
        .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepSome(2))
        .format(|out, message, record| {
            out.finish(format_args!(
                "[{}][{}][{}] {}",
                chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f"),
                record.target(),
                record.level(),
                message
            ))
        })
        .level(log::LevelFilter::Debug)
        .level_for("sqlx", log::LevelFilter::Warn);

    #[cfg(debug_assertions)]
    {
        log_builder = log_builder.targets([
            tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Stdout),
            tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::LogDir { file_name: None }),
            tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Webview),
        ]);
    }

    #[cfg(not(debug_assertions))]
    {
        log_builder = log_builder.targets([
            tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::LogDir { file_name: None }),
            tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Webview),
        ]);
    }

    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default();

    #[cfg(not(any(feature = "app-store", feature = "portable")))]
    {
        builder = builder
            .plugin(tauri_plugin_autostart::init(
                MacosLauncher::LaunchAgent,
                None,
            ))
            .plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .manage(updater::UpdaterState::default())
        .plugin(log_builder.build())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            log::info!("Second instance detected. Sending notification and exiting.");
            use tauri_plugin_notification::NotificationExt;
            if let Err(e) = app.notification()
                .builder()
                .title("CyberPaste")
                .body("CyberPaste is already running")
                .show() {
                log::error!("Failed to send notification: {:?}", e);
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_x::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::new()
            .with_state_flags(
                tauri_plugin_window_state::StateFlags::POSITION | tauri_plugin_window_state::StateFlags::MAXIMIZED
            )
            .with_filter(|window| {
                window == "main"
            })
            .build()
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .manage(db_arc.clone())
        .on_window_event(|window, event| {
            match event {
                tauri::WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
                    api.prevent_close();
                    // Alt+F4 is an explicit quit; the X still follows the saved
                    // close behavior (or asks).
                    if alt_is_down() {
                        window.app_handle().exit(0);
                        return;
                    }
                    let _ = window.emit("close-requested", ());
                }
                tauri::WindowEvent::Focused(focused) if window.label() == "main" => {
                    set_window_gestures(window.app_handle(), *focused);
                }
                tauri::WindowEvent::Moved(pos) => {
                    // The clamp is only for the hidden, borderless main window.
                    // Applying it to settings can interfere with Windows'
                    // minimize/restore transition and block the WebView.
                    if window.label() != "main" {
                        return;
                    }

                    if let Ok(monitors) = window.available_monitors() {
                        if !monitors.is_empty() {
                            let mut min_x = i32::MAX;
                            let mut max_x = i32::MIN;
                            let mut min_y = i32::MAX;
                            let mut max_y = i32::MIN;

                            for monitor in monitors {
                                let m_pos = monitor.position();
                                let m_size = monitor.size();
                                min_x = min_x.min(m_pos.x);
                                max_x = max_x.max(m_pos.x + m_size.width as i32);
                                min_y = min_y.min(m_pos.y);
                                max_y = max_y.max(m_pos.y + m_size.height as i32);
                            }

                            if let Ok(win_size) = window.outer_size() {
                                 let target_max_x = max_x - win_size.width as i32;
                                 let target_max_y = max_y - win_size.height as i32;
                                 let clamped_x = if min_x <= target_max_x {
                                     pos.x.clamp(min_x, target_max_x)
                                 } else {
                                     pos.x
                                 };
                                 let clamped_y = if min_y <= target_max_y {
                                     pos.y.clamp(min_y, target_max_y)
                                 } else {
                                     pos.y
                                 };

                                 if clamped_x != pos.x || clamped_y != pos.y {
                                     let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
                                         x: clamped_x,
                                         y: clamped_y,
                                     }));
                                 }
                            }
                        }
                    }
                }
                tauri::WindowEvent::ThemeChanged(theme) => {
                    log::info!("THEME:System theme changed to: {:?}, win.theme(): {:?}", theme, window.theme());
                    let label = window.label().to_string();
                    let app_handle = window.app_handle().clone();
                    let theme_ = theme.clone();

                    if let Some(tray) = app_handle.tray_by_id("main") {
                        update_tray_icon(&tray, &theme_);
                    }

                    let manager = window.state::<Arc<SettingsManager>>();
                    let settings = manager.get();

                    tauri::async_runtime::spawn(async move {
                        let current_theme = settings.theme;
                        let mica_effect = crate::effect_for_theme(&current_theme).to_string();
                        // Full mode fills the work area flush, so the main
                        // window always uses square corners in that mode.
                        let round_corners = settings.round_corners
                            && !(label == "main" && settings.view_mode == "full");

                        if current_theme == "system" {
                            if let Some(webview_win) = app_handle.get_webview_window(&label) {
                                crate::apply_window_background(&webview_win, &current_theme);
                                crate::apply_window_effect(&webview_win, &mica_effect, &theme_, round_corners);
                            }
                        }
                    });
                }
                tauri::WindowEvent::Focused(focused) => {
                    let label = window.label();
                    if *focused {
                        if label == "main" {
                            MAIN_SAW_FOREGROUND.store(true, Ordering::SeqCst);
                        }
                    } else if label == "main" {
                        if is_window_hide_blocked()
                            || has_pending_undos()
                            || native_dialog_is_open()
                            || commands::is_welcome_toast_guard_active()
                        {
                            return;
                        }

                        let any_sibling_visible = ["settings", "about", "image_viewer"]
                            .iter()
                            .any(|sibling| {
                                window
                                    .app_handle()
                                    .get_webview_window(sibling)
                                    .and_then(|w| w.is_visible().ok())
                                    .unwrap_or(false)
                            });
                        if any_sibling_visible {
                            return;
                        }

                        let hide_on_blur = window
                            .app_handle()
                            .try_state::<Arc<crate::settings_manager::SettingsManager>>()
                            .map(|manager| manager.get().hide_on_blur)
                            .unwrap_or(true);
                        if !hide_on_blur {
                            return;
                        }

                        let show_gen = SHOW_GEN.load(Ordering::SeqCst);
                        let last_show = LAST_SHOW_TIME.load(Ordering::SeqCst);
                        let now = chrono::Local::now().timestamp_millis();
                        if now < STARTUP_FOCUS_GRACE_UNTIL.load(Ordering::SeqCst) {
                            return;
                        }
                        let debounce_ms = 750;
                        if now - last_show < debounce_ms {
                            return;
                        }

                        if let Some(win) = window.app_handle().get_webview_window(label) {
                            let win_clone = win.clone();
                            std::thread::spawn(move || {
                                // Let transient WebView2 / Win32 activation focus shifts settle
                                std::thread::sleep(std::time::Duration::from_millis(100));

                                if SHOW_GEN.load(Ordering::SeqCst) != show_gen {
                                    return;
                                }

                                let now_after = chrono::Local::now().timestamp_millis();
                                if now_after < STARTUP_FOCUS_GRACE_UNTIL.load(Ordering::SeqCst)
                                    || now_after - LAST_SHOW_TIME.load(Ordering::SeqCst) < debounce_ms
                                {
                                    return;
                                }

                                if is_window_hide_blocked()
                                    || has_pending_undos()
                                    || native_dialog_is_open()
                                    || commands::is_welcome_toast_guard_active()
                                {
                                    return;
                                }

                                let sibling_visible_after = ["settings", "about", "image_viewer"]
                                    .iter()
                                    .any(|sibling| {
                                        win_clone
                                            .app_handle()
                                            .get_webview_window(sibling)
                                            .and_then(|w| w.is_visible().ok())
                                            .unwrap_or(false)
                                    });
                                if sibling_visible_after {
                                    return;
                                }

                                let (hide_on_blur, is_pinned) = {
                                    let manager = win_clone.state::<Arc<crate::settings_manager::SettingsManager>>();
                                    let s = manager.get();
                                    (s.hide_on_blur, s.pinned)
                                };
                                if !hide_on_blur || is_pinned {
                                    return;
                                }

                                if IS_ANIMATING.load(Ordering::SeqCst)
                                    || !win_clone.is_visible().unwrap_or(false)
                                    || win_clone.is_focused().unwrap_or(false)
                                {
                                    return;
                                }

                                #[cfg(target_os = "windows")]
                                let fg_desc = {
                                    let (mut fg, mut fg_is_ours, mut fg_is_sibling) =
                                        foreground_window_relation(win_clone.app_handle(), &win_clone);
                                    if fg.0.is_null() {
                                        // Foreground can read null briefly mid-transition during cold wake.
                                        std::thread::sleep(std::time::Duration::from_millis(60));
                                        if SHOW_GEN.load(Ordering::SeqCst) != show_gen
                                            || win_clone.is_focused().unwrap_or(false)
                                        {
                                            return;
                                        }
                                        (fg, fg_is_ours, fg_is_sibling) =
                                            foreground_window_relation(win_clone.app_handle(), &win_clone);
                                    }
                                    if fg_is_ours || fg_is_sibling {
                                        return;
                                    }
                                    describe_hwnd(fg)
                                };
                                #[cfg(not(target_os = "windows"))]
                                let fg_desc = "n/a".to_string();

                                // NEW SAFETY: If cursor is inside/near window bounds and left mouse button is down, don't hide (fixes dragging/resizing)
                                let is_inside_and_dragging_or_resizing = if let (Ok(pos), Ok(size)) = (win_clone.outer_position(), win_clone.outer_size()) {
                                    use windows::Win32::Foundation::POINT;
                                    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
                                    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
                                    let mut point = POINT { x: 0, y: 0 };
                                    let has_cursor = unsafe { GetCursorPos(&mut point).is_ok() };
                                    if has_cursor {
                                        // Allow a 10px margin around the window to capture resize borders
                                        let cursor_inside_or_near = point.x >= pos.x - 10 && point.x <= pos.x + size.width as i32 + 10 &&
                                            point.y >= pos.y - 10 && point.y <= pos.y + size.height as i32 + 10;
                                        let lbutton_down = (unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) } as u16 & 0x8000) != 0;
                                        cursor_inside_or_near && lbutton_down
                                    } else {
                                        false
                                    }
                                } else {
                                    false
                                };

                                if is_inside_and_dragging_or_resizing {
                                    log::info!("Auto-hide skipped: dragging_or_resizing=true");
                                    return;
                                }

                                let current_monitor = win_clone.current_monitor().ok().flatten();
                                let cursor_monitor = get_monitor_at_cursor(&win_clone);

                                let mut moved_screens = false;
                                if let (Some(cm), Some(crm)) = (&current_monitor, &cursor_monitor) {
                                    if cm.position().x != crm.position().x || cm.position().y != crm.position().y {
                                        moved_screens = true;
                                    }
                                }

                                if moved_screens {
                                    // Only reposition to new monitor if window is pinned
                                    let manager = win_clone.state::<Arc<SettingsManager>>();
                                    let is_pinned = manager.get().pinned;
                                    if is_pinned {
                                        position_window_at_bottom(&win_clone);
                                    } else {
                                        log::debug!(
                                            "Auto-hide trigger=focused_false moved_screens=true fg={}",
                                            fg_desc
                                        );
                                        crate::animate_window_hide(&win_clone, None);
                                    }
                                } else if win_clone.is_visible().unwrap_or(false) {
                                    log::debug!(
                                        "Auto-hide trigger=focused_false moved_screens=false fg={}",
                                        fg_desc
                                    );
                                    crate::animate_window_hide(&win_clone, None);
                                }
                            });
                        }
                    }
                }
                _ => {}
            }
        })
        .setup(move |app| {
            MAIN_WINDOW_READY.store(false, Ordering::SeqCst);
            MAIN_WINDOW_SHOW_PENDING.store(!launched_from_windows_startup, Ordering::SeqCst);

            let settings_manager = rt.block_on(SettingsManager::new(app.handle(), &db_arc))?;
            let initial_settings = settings_manager.get();
            if initial_settings.onboarding_completed {
                rt.block_on(db_arc.upgrade_sample_clips(&initial_settings.language, &initial_settings.hotkey))?;
            } else {
                MAIN_WINDOW_SHOW_PENDING.store(false, Ordering::SeqCst);
            }
            app.manage(Arc::new(settings_manager));
            #[cfg(not(any(feature = "app-store", feature = "portable")))]
            if !autostart_isolated() {
                reconcile_autostart(app.handle());
            }

            // Resolve the active profile at runtime: portable image folders are
            // beside the executable and cannot be covered by $APPDATA scopes.
            let image_dir = get_data_dir().join("images");
            fs::create_dir_all(&image_dir)?;
            app.asset_protocol_scope().allow_directory(&image_dir, true)?;

            match rt.block_on(commands::repair_legacy_image_files(&db_arc.pool)) {
                Ok(0) => {}
                Ok(repaired) => log::info!("Repaired {} legacy image files", repaired),
                Err(e) => log::error!("Failed to repair legacy image files: {}", e),
            }

            // Create main manually so Windows can suppress the transparent-window redirection flash.
            let main_config = app
                .config()
                .app
                .windows
                .iter()
                .find(|window| window.label == "main")
                .expect("main window config is required");
            let mut main_builder =
                tauri::WebviewWindowBuilder::from_config(app.handle(), main_config)?;
            #[cfg(target_os = "windows")]
            {
                main_builder = main_builder.no_redirection_bitmap(true);
            }
            main_builder = apply_test_webview2_args(main_builder);
            main_builder.build()?;

            log::info!(
                "CyberPaste starting... (rich clipboard side channel: enabled)"
            );

            {
                let manager = app.state::<Arc<SettingsManager>>();
                if std::env::args().any(|a| a.eq_ignore_ascii_case("--reset-lock")) {
                    crate::app_lock::reset_lock_from_cli(manager.inner().as_ref());
                }
                crate::app_lock::init(&manager.get());
            }
            // Startup preloader card: paints while the hidden main window boots,
            // then the main reveal hides it. The same hidden window stays warm
            // for Settings, About and the Viewer.
            {
                let app_preload = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    if !MAIN_WINDOW_SHOW_PENDING.load(Ordering::SeqCst) {
                        return;
                    }
                    tokio::time::sleep(std::time::Duration::from_millis(60)).await;
                    if MAIN_WINDOW_READY.load(Ordering::SeqCst) {
                        return;
                    }
                    if let Err(e) = commands::show_startup_window_preloader(app_preload).await {
                        log::warn!("startup.preloader: {e}");
                    }
                });
            }
            crate::app_lock::start_session_lock_watcher(app.handle().clone());
            // Repair transparent windows if their alpha is lost on wake from sleep.
            crate::power_resume::start_power_resume_listener(app.handle().clone());
            {
                let idle_handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    loop {
                        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                        crate::app_lock::check_idle_timeout(&idle_handle);
                    }
                });
            }

            {
                let db_prune = db_arc.clone();
                let h = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(1800)).await;
                    let settings = h
                        .try_state::<Arc<SettingsManager>>()
                        .map(|m| m.get())
                        .unwrap_or_default();
                    let _ = crate::commands::enforce_storage_policy(h.clone(), db_prune.clone(), settings).await;

                    loop {
                        tokio::time::sleep(std::time::Duration::from_secs(3600)).await;
                        let s = h
                            .try_state::<Arc<SettingsManager>>()
                            .map(|m| m.get())
                            .unwrap_or_default();
                        if s.auto_delete_days > 0 || s.max_items > 0 {
                            let _ = crate::commands::enforce_storage_policy(h.clone(), db_prune.clone(), s).await;
                        }
                    }
                });
            }

            let handle = app.handle().clone();
            let db_for_clipboard = db_arc.clone();

            let is_dark = dark_light::detect().map(|m| m == dark_light::Mode::Dark).unwrap_or(false);
            let icon_data: &[u8] = if is_dark {
                include_bytes!("../icons/tray_white.png")
            } else {
                include_bytes!("../icons/tray.png")
            };
            let icon = Image::from_bytes(icon_data).expect("Failed to load icon");
            #[cfg(debug_assertions)]
            let icon = dev_tray_badge::apply(icon);

            let tray_builder = TrayIconBuilder::with_id("main")
                .icon(icon)
                .show_menu_on_left_click(false);

            let initial_hotkey = app.try_state::<Arc<SettingsManager>>().map(|m| m.get().hotkey);
            let initial_tooltip = format_tray_tooltip(initial_hotkey.as_deref());

            let _tray = tray_builder
                .tooltip(initial_tooltip)
                .on_tray_icon_event(|tray, event| {
                    use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};

                    match event {
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } => {
                            let app = tray.app_handle().clone();
                            // Dismiss HTML tray popup before toggling the main window
                            tauri::async_runtime::spawn(async move {
                                let _ = commands::hide_tray_menu(app).await;
                            });
                            if let Some(win) = tray.app_handle().get_webview_window("main") {
                                if win.is_visible().unwrap_or(false)
                                    && win.is_focused().unwrap_or(false)
                                {
                                    if crate::is_window_hide_blocked() {
                                        let _ = win.set_focus();
                                        let _ = win.emit("window-hide-blocked", ());
                                    } else if crate::has_pending_undos() {
                                        let _ = win.set_focus();
                                        let _ = win.emit("close-requested", ());
                                    } else {
                                        crate::animate_window_hide(&win, None);
                                    }
                                } else {
                                    position_window_at_bottom(&win);
                                }
                            }
                        }
                        TrayIconEvent::Click {
                            button: MouseButton::Right,
                            button_state: MouseButtonState::Up,
                            position,
                            rect,
                            ..
                        } => {
                            let app = tray.app_handle().clone();
                            // Prefer tray-icon rect (top-center); fall back to cursor
                            let (x, y) = {
                                use tauri::{Position, Size};
                                match (rect.position, rect.size) {
                                    (Position::Physical(p), Size::Physical(s)) => {
                                        (p.x + (s.width as i32) / 2, p.y)
                                    }
                                    (Position::Logical(p), Size::Logical(s)) => {
                                        // PhysicalPosition from click is more reliable if scale unknown
                                        let _ = (p, s);
                                        (position.x.round() as i32, position.y.round() as i32)
                                    }
                                    _ => (position.x.round() as i32, position.y.round() as i32),
                                }
                            };
                            tauri::async_runtime::spawn(async move {
                                if let Err(e) = commands::show_tray_menu_at(app, x, y).await {
                                    log::error!("show_tray_menu_at failed: {e}");
                                }
                            });
                        }
                        _ => {}
                    }
                })
                .build(app)?;

            rebuild_tray_menu(app.handle())?;

            // First-run balloon: Windows hides new tray icons behind the overflow (^).
            // Delay so the icon exists before we point at it.
            #[cfg(target_os = "windows")]
            {
                let app_tip = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
                    if let Err(e) = crate::tray_pin_tip::show_if_needed(app_tip).await {
                        log::warn!("startup.tray-pin-tip: {e}");
                    }
                });
            }

            // Pre-create the tray menu webview (hidden) so the first right-click
            // opens instantly instead of paying the WebView2 creation cost
            // (~300-800ms). The preloader warms as soon as the main UI is ready.
            {
                let app_warm = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
                    if let Err(e) = commands::warm_tray_menu(app_warm).await {
                        log::error!("warm_tray_menu failed: {e}");
                    }
                });
            }

            let app_handle = handle.clone();
            let win = app_handle.get_webview_window("main").unwrap();
            start_main_window_outside_click_watcher(app_handle.clone());

            {
                let app_handle_clone = app_handle.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                    if let Some(win) = app_handle_clone.get_webview_window("main") {
                        let manager = win.state::<Arc<SettingsManager>>();
                        let settings = manager.get();
                        let mica_effect = crate::effect_for_theme(&settings.theme).to_string();
                        let theme = crate::normalize_theme(&settings.theme).to_string();
                        // Full mode fills the work area flush, so it always
                        // uses square corners in that mode.
                        let round_corners =
                            settings.round_corners && settings.view_mode != "full";

                        let current_theme = if theme == "light" {
                            tauri::Theme::Light
                        } else if theme == "dark" || theme == "cyberpaste" {
                            tauri::Theme::Dark
                        } else {
                            win.theme().unwrap_or(tauri::Theme::Light)
                        };

                        crate::apply_window_effect(&win, &mica_effect, &current_theme, round_corners);
                    }
                });
            }

            let manager = app_handle.state::<Arc<SettingsManager>>();
            crate::apply_window_background(&win, &manager.get().theme);
            let saved_hotkey = manager.get().hotkey;
            log::info!("Attempting to register hotkey: {}", saved_hotkey);

            // Unregister any leftover hotkeys from previous instances
            if let Err(e) = app_handle.global_shortcut().unregister_all() {
                log::debug!("No existing shortcuts to unregister: {:?}", e);
            }

            // Give OS time to release the registration
            std::thread::sleep(std::time::Duration::from_millis(100));

            if saved_hotkey.trim().is_empty() {
                log::info!("Global hotkey is cleared/disabled");
            } else if let Ok(shortcut) = Shortcut::from_str(&saved_hotkey) {
                let win_clone = win.clone();
                match app_handle.global_shortcut().on_shortcut(shortcut, move |_app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        if crate::IS_ANIMATING.load(Ordering::SeqCst) {
                            log::info!("Hotkey ignored: Animation in progress");
                            return;
                        }
                        if win_clone.is_visible().unwrap_or(false) && win_clone.is_focused().unwrap_or(false) {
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
                                TARGET_FOREGROUND_HND.store(fg.0 as *mut (), std::sync::atomic::Ordering::Relaxed);
                            }
                            position_window_at_bottom(&win_clone);
                        }
                    }
                }) {
                    Ok(()) => log::info!("Global hotkey registered: {}", saved_hotkey),
                    Err(e) => {
                        log::warn!("Hotkey '{}' conflict: {:?}. Change it in Settings.", saved_hotkey, e);
                    }
                }
            } else {
                log::error!("Failed to parse hotkey string: {}", saved_hotkey);
            }

            let handle_for_clip = app_handle.clone();
            let db_for_clip = db_for_clipboard.clone();
            clipboard::init(&handle_for_clip, db_for_clip);

            #[cfg(target_os = "windows")]
            {
                let handle_for_icons = app_handle.clone();
                let db_for_icons = db_for_clipboard.clone();
                tauri::async_runtime::spawn(async move {
                    clipboard::backfill_source_icons(handle_for_icons, db_for_icons).await;
                });
            }

            let handle_for_backup = app_handle.clone();
            let db_for_migration = db_for_clipboard.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = commands::migrate_images_to_files(&db_for_migration.pool).await {
                    log::error!("Background image migration failed: {}", e);
                }
                backup::run_scheduler(handle_for_backup, db_for_migration).await;
            });

            let handle_for_toast = app_handle.clone();
            let saved_hotkey_clone = saved_hotkey.clone();
            tauri::async_runtime::spawn(async move {
                // Wait 1.5 seconds for the app environment/windows to fully boot
                tokio::time::sleep(std::time::Duration::from_millis(1500)).await;

                // Ensure default synthesized sound files are pre-generated on startup if they don't exist
                let data_dir = get_data_dir();
                let activation_sound_path = data_dir.join("activation_sound.wav");
                if !activation_sound_path.exists() {
                    let wav_bytes = generate_activation_sound_wav();
                    let _ = std::fs::write(&activation_sound_path, wav_bytes);
                }
                let capture_sound_path = data_dir.join("capture_sound.wav");
                if !capture_sound_path.exists() {
                    let wav_bytes = generate_capture_sound_wav();
                    let _ = std::fs::write(&capture_sound_path, wav_bytes);
                }
                let duplicate_sound_path = data_dir.join("duplicate_sound.wav");
                let wav_bytes = generate_duplicate_sound_wav();
                let _ = std::fs::write(&duplicate_sound_path, wav_bytes);

                let manager = handle_for_toast.state::<Arc<SettingsManager>>();
                let settings = manager.get();
                if !settings.onboarding_completed { return; }
                // The renderer localizes this toast from `toasts.welcomeHint`:
                // the payload carries the hotkey, not a finished sentence.
                let _ = commands::show_toast(
                    handle_for_toast,
                    saved_hotkey_clone.clone(),
                    "info".to_string(),
                    Some("welcome".to_string()),
                    None,
                    None,
                    None,
                    None,
                    None,
                )
                .await;
            });

            if !launched_from_windows_startup {
                log::info!("Manual launch detected; waiting for the main window UI to be ready.");
            } else {
                log::info!("Windows startup launch detected; keeping the main window hidden.");
            }

            if !initial_settings.onboarding_completed {
                onboarding::request_open(app.handle());
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            onboarding::open_onboarding,
            onboarding::onboarding_ready,
            onboarding::save_onboarding_draft,
            onboarding::finish_onboarding,
            onboarding::dismiss_onboarding,
            github_star::star_repository,
            commands::ping,
            commands::get_clips,
            commands::get_clip,
            commands::get_clip_detail,
            commands::export_clip,
            commands::save_text_to_file,
            commands::paste_clip,
            commands::paste_text,
            commands::copy_clip,
            commands::arm_ignore_clip_by_id,
            commands::delete_clip,
            commands::delete_clips,
            commands::restore_clip,
            commands::restore_clips,
            commands::move_clips_to_folder,
            commands::copy_clips_to_folder,
            commands::toggle_clip_pin,
            commands::move_to_folder,
            commands::copy_to_folder,
            commands::reorder_clip,
            commands::drop_clip,
            commands::move_clip_to_edge,
            commands::reorder_folder,
            commands::create_folder,
            commands::rename_folder,
            commands::delete_folder,
            commands::search_clips,
            commands::get_folders,
            commands::get_source_apps,
            settings_commands::get_settings,
            settings_commands::record_search_history,
            settings_commands::clear_search_history,
            settings_commands::skip_update_version,
            settings_commands::save_settings,
            settings_commands::set_update_notifications,
            commands::hide_window,
            commands::set_prevent_hide,
            commands::set_has_pending_undos,
            commands::request_close,
            commands::handle_close_choice,
            commands::get_clipboard_history_size,
            commands::get_clip_stats,
            commands::get_achievement_progress,
            commands::reset_achievement_progress,
            commands::record_progress_search,
            commands::get_db_size,
            commands::get_storage_usage,
            commands::clear_clipboard_history,
            commands::clear_all_clips,
            commands::remove_duplicate_clips,
            commands::register_global_shortcut,
            commands::show_window,
            commands::main_window_ready,
            settings_commands::add_ignored_app,
            settings_commands::remove_ignored_app,
            settings_commands::get_ignored_apps,
            commands::pick_file,
            commands::pick_folder,
            commands::get_layout_config,
            commands::test_log,
            commands::ai_process_clip,
            commands::focus_window,
            commands::refresh_window,
            commands::toggle_view_mode,
            // Debug builds only; see the command's own comment.
            #[cfg(debug_assertions)]
            commands::debug_set_window_size,
            commands::export_backup,
            commands::run_automatic_backup_now,
            commands::open_automatic_backup_folder,
            commands::list_automatic_backups,
            commands::restore_automatic_backup,
            commands::import_backup,
            commands::export_backup_to_file,
            commands::import_backup_from_file,
            commands::open_devtools,
            commands::get_data_dir_path,
            commands::show_item_in_folder,
            commands::update_clip_content,
            commands::read_clipboard_text,
            commands::write_clipboard_text,
            commands::copy_clip_text,
            commands::get_highlighted_clip,
            commands::open_with,
            commands::reset_window_size,
            commands::center_window,
            commands::debug_clip_rich_status,
            commands::play_clipboard_sound,
            commands::open_settings,
            commands::open_about,
            commands::dismiss_window_preloader,
            commands::window_preloader_mounted,
            commands::window_preloader_ready,
            commands::simulate_ctrl_v,
            commands::show_toast,
            commands::hide_toast,
            commands::click_toast,
            commands::set_toast_position,
            commands::get_monitors,
            commands::toast_ready,
            commands::open_image_viewer,
            commands::open_image_in_system_viewer,
            commands::open_text_in_system_viewer,
            commands::run_ocr_for_clip,
            commands::update_ocr_text,
            commands::toggle_clipboard_monitoring,
            commands::is_clipboard_monitoring_paused,
            commands::get_tray_menu_state,
            commands::consume_about_update_check,
            updater::check_for_updates,
            updater::get_update_status,
            updater::open_update_notice,
            updater::dismiss_update_notice,
            updater::download_update,
            updater::cancel_update_download,
            updater::install_update,
            commands::hide_tray_menu,
            commands::debug_show_tray_menu,
            commands::tray_menu_ready,
            commands::tray_menu_action,
            tray_pin_tip::open_tray_icon_settings,
            tray_pin_tip::get_tray_pin_tip_edge,
            tray_pin_tip::tray_pin_tip_ready,
            tray_pin_tip::dismiss_tray_pin_tip,
            tray_pin_tip::show_tray_pin_tip,
            app_lock::get_app_lock_status,
            app_lock::app_lock_ping,
            app_lock::lock_app,
            app_lock::unlock_app,
            app_lock::enable_app_lock,
            app_lock::disable_app_lock,
            app_lock::change_app_lock_secret,
            app_lock::recover_app_lock,
            app_lock::rotate_app_lock_recovery_key,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

pub fn position_window_at_bottom(window: &tauri::WebviewWindow) {
    if window.label() == "main" && !onboarding::capture_allowed(window.app_handle()) {
        onboarding::request_open(window.app_handle());
        return;
    }
    if window.label() == "main" && !MAIN_WINDOW_READY.load(Ordering::SeqCst) {
        MAIN_WINDOW_SHOW_PENDING.store(true, Ordering::SeqCst);
        return;
    }
    animate_window_show(window);
}

pub(crate) fn mark_main_window_ready(window: &tauri::WebviewWindow) {
    if window.label() != "main" {
        return;
    }
    MAIN_WINDOW_READY.store(true, Ordering::SeqCst);
    if MAIN_WINDOW_SHOW_PENDING.swap(false, Ordering::SeqCst) {
        STARTUP_FOCUS_GRACE_UNTIL.store(
            chrono::Local::now().timestamp_millis() + 4000,
            Ordering::SeqCst,
        );
        log::info!("Main window UI ready; showing the window.");
        position_window_at_bottom(window);
    }
    // Warm the preloader right after the main UI is ready instead of waiting
    // for the tray-menu timer, so an early first click still uses the warm path.
    let app_warm = window.app_handle().clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = crate::commands::warm_window_preloader(app_warm).await {
            log::warn!("warm_window_preloader failed: {e}");
        }
    });
}

/// Place a compact window inside the monitor work area (taskbar on any edge)
/// with a visible inset. When the cursor is near an edge, push a bit farther
/// inward instead of slamming flush against the clamp.
pub(crate) fn clamp_compact_to_work_area(
    preferred_x: i32,
    preferred_y: i32,
    window_w: u32,
    window_h: u32,
    work_pos: tauri::PhysicalPosition<i32>,
    work_size: tauri::PhysicalSize<u32>,
    scale_factor: f64,
) -> (i32, i32) {
    let inset = (constants::COMPACT_EDGE_INSET * scale_factor).round() as i32;
    let wa_left = work_pos.x;
    let wa_top = work_pos.y;
    let wa_right = work_pos.x + work_size.width as i32;
    let wa_bottom = work_pos.y + work_size.height as i32;

    let avail_w = (wa_right - wa_left).max(1);
    let avail_h = (wa_bottom - wa_top).max(1);
    let inset_x = inset.min(((avail_w - window_w as i32) / 2).max(0));
    let inset_y = inset.min(((avail_h - window_h as i32) / 2).max(0));

    let min_x = wa_left + inset_x;
    let min_y = wa_top + inset_y;
    let max_x = (wa_right - window_w as i32 - inset_x).max(min_x);
    let max_y = (wa_bottom - window_h as i32 - inset_y).max(min_y);
    let extra_cap = (24.0 * scale_factor).round();

    let axis = |preferred: i32, min: i32, max: i32| -> i32 {
        if preferred < min {
            let overflow = (min - preferred) as f64;
            let extra = (overflow * 0.14).min(extra_cap);
            ((min as f64) + extra).round() as i32
        } else if preferred > max {
            let overflow = (preferred - max) as f64;
            let extra = (overflow * 0.14).min(extra_cap);
            ((max as f64) - extra).round() as i32
        } else {
            preferred
        }
        .clamp(min, max)
    };

    (axis(preferred_x, min_x, max_x), axis(preferred_y, min_y, max_y))
}

/// Full mode fills the monitor's entire work area (CyberClock place_full_clock
/// style): flush to the screen edges, taskbars on any edge are respected
/// because the rect is derived from the work area. Returns physical
/// (x, y, width, height).
pub(crate) fn full_work_area_rect(monitor: &tauri::Monitor) -> (i32, i32, u32, u32) {
    let work_area = monitor.work_area();
    (
        work_area.position.x,
        work_area.position.y,
        work_area.size.width,
        work_area.size.height,
    )
}

/// Smooth morph between compact ↔ full while the window stays visible.
/// Uses Win32 SetWindowPos (size+pos in one call) with time-based ease-out (~200ms).
/// Compact target stays centered on the current window (no cursor jump).
/// Runs synchronously — call from a blocking thread / spawn_blocking.
pub fn animate_view_mode_transition(window: &tauri::WebviewWindow) {
    struct AnimationGuard;
    impl Drop for AnimationGuard {
        fn drop(&mut self) {
            IS_ANIMATING.store(false, Ordering::SeqCst);
        }
    }

    let mut retries = 0;
    let mut acquired = false;
    while retries < 50 {
        if IS_ANIMATING
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
        {
            acquired = true;
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
        retries += 1;
    }
    if !acquired {
        log::warn!("Animation lock acquire timeout in view-mode transition, forcing lock");
        IS_ANIMATING.store(true, Ordering::SeqCst);
    }
    let _guard = AnimationGuard;

    let (view_mode, saved_width, saved_height, round_corners) = {
        let manager = window.state::<Arc<crate::settings_manager::SettingsManager>>();
        let s = manager.get();
        (
            s.view_mode.clone(),
            s.window_width,
            s.window_height,
            s.round_corners,
        )
    };

    let Some(monitor) = window.current_monitor().ok().flatten() else {
        log::warn!("No monitor in view-mode transition; applying size without morph");
        return;
    };

    let scale_factor = monitor.scale_factor();
    let work_area = monitor.work_area();

    let start_size = window.outer_size().ok();
    let start_pos = window.outer_position().ok();
    let (Some(start_size), Some(start_pos)) = (start_size, start_pos) else {
        log::warn!("Could not read window rect for view-mode transition");
        return;
    };

    let (target_w, target_h, target_x, target_y) = if view_mode == "compact" {
        let logical_w = if saved_width > 100.0 {
            saved_width.max(constants::COMPACT_WIDTH)
        } else {
            constants::COMPACT_WIDTH
        };
        let logical_h = if saved_height > 100.0 {
            saved_height
        } else {
            constants::COMPACT_HEIGHT
        };
        let tw = (logical_w * scale_factor) as u32;
        let th = (logical_h * scale_factor) as u32;

        // Shrink toward the center of the current window — avoid jumping to cursor.
        let center_x = start_pos.x + (start_size.width as i32) / 2;
        let center_y = start_pos.y + (start_size.height as i32) / 2;
        let (tx, ty) = clamp_compact_to_work_area(
            center_x - (tw as i32) / 2,
            center_y - (th as i32) / 2,
            tw,
            th,
            work_area.position,
            work_area.size,
            scale_factor,
        );
        (tw, th, tx, ty)
    } else {
        // Full target fills the monitor's work area (flush, square corners).
        let (tx, ty, tw, th) = full_work_area_rect(&monitor);
        (tw, th, tx, ty)
    };

    let start_w = start_size.width as f64;
    let start_h = start_size.height as f64;
    let start_x = start_pos.x as f64;
    let start_y = start_pos.y as f64;
    let end_w = target_w as f64;
    let end_h = target_h as f64;
    let end_x = target_x as f64;
    let end_y = target_y as f64;

    // Skip morph if already at target (within 2px).
    let already_there = (start_w - end_w).abs() < 2.0
        && (start_h - end_h).abs() < 2.0
        && (start_x - end_x).abs() < 2.0
        && (start_y - end_y).abs() < 2.0;

    // One Win32 call per frame (size+pos together) — avoids double DWM redraw stutter.
    let set_rect = |x: i32, y: i32, w: u32, h: u32| {
        if let Ok(handle) = window.hwnd() {
            use windows::Win32::Foundation::HWND;
            use windows::Win32::UI::WindowsAndMessaging::{
                SetWindowPos, SWP_NOACTIVATE, SWP_NOCOPYBITS, SWP_NOZORDER,
            };
            let hwnd = HWND(handle.0 as _);
            unsafe {
                let _ = SetWindowPos(
                    hwnd,
                    None,
                    x,
                    y,
                    w as i32,
                    h as i32,
                    SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOCOPYBITS,
                );
            }
        } else {
            let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize {
                width: w,
                height: h,
            }));
            let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
                x,
                y,
            }));
        }
    };

    if !already_there {
        // Time-based: real ~200ms regardless of how long each SetWindowPos takes.
        // Cap frame sleep so slow DWM frames don't stack artificial delays on top.
        const DURATION_MS: f64 = 200.0;
        const FRAME_MS: f64 = 8.0; // ~120Hz max; DWM coalesces anyway
        let anim_start = std::time::Instant::now();

        loop {
            let elapsed_ms = anim_start.elapsed().as_secs_f64() * 1000.0;
            let t = (elapsed_ms / DURATION_MS).min(1.0);
            // Ease-out cubic — fast start, soft landing
            let e = 1.0 - (1.0 - t).powi(3);
            let w = (start_w + (end_w - start_w) * e).round().max(1.0) as u32;
            let h = (start_h + (end_h - start_h) * e).round().max(1.0) as u32;
            let x = (start_x + (end_x - start_x) * e).round() as i32;
            let y = (start_y + (end_y - start_y) * e).round() as i32;
            set_rect(x, y, w, h);

            if t >= 1.0 {
                break;
            }

            // Only sleep the remainder of the frame budget (never add delay on top of slow frames)
            let frame_elapsed = anim_start.elapsed().as_secs_f64() * 1000.0 - elapsed_ms;
            let remaining = FRAME_MS - frame_elapsed;
            if remaining > 0.5 {
                std::thread::sleep(std::time::Duration::from_secs_f64(remaining / 1000.0));
            }
        }
    }

    set_rect(target_x, target_y, target_w, target_h);

    // Match the target mode's presentation: full is a flush, non-resizable
    // work-area fill with square corners; compact is resizable and keeps the
    // user's corner rounding preference.
    if view_mode == "compact" {
        let _ = window.set_resizable(true);
        apply_corner_preference(window, round_corners);
    } else {
        let _ = window.set_resizable(false);
        apply_corner_preference(window, false);
    }

    let _ = window.set_always_on_top(true);

    force_window_foreground(window);
}

/// Keep the native window hidden until React has committed the unfiltered view.
/// An event notification alone is not a barrier: showing immediately after it
/// can expose the previous search while its replacement is still loading.
fn prepare_main_window_show(window: &tauri::WebviewWindow) -> bool {
    if window.label() != "main" || window.is_visible().unwrap_or(false) {
        return true;
    }
    let manager = window.state::<Arc<crate::settings_manager::SettingsManager>>();
    if !manager.get().reset_view_on_paste {
        return true;
    }

    let request_id = uuid::Uuid::new_v4().to_string();
    let expected_id = request_id.clone();
    let (sender, receiver) = std::sync::mpsc::sync_channel(1);
    let listener = window.listen("window-show-prepared", move |event| {
        if serde_json::from_str::<String>(event.payload()).ok().as_ref() == Some(&expected_id) {
            let _ = sender.try_send(());
        }
    });
    let prepared = window.emit("prepare-window-show", &request_id).is_ok()
        && receiver.recv_timeout(std::time::Duration::from_secs(5)).is_ok();
    window.unlisten(listener);
    if !prepared {
        log::error!("Main window preparation failed; keeping the previous view hidden.");
    }
    prepared
}

/// Hide the startup preloader card the moment the main window is about to show.
fn hide_window_preloader_before_main_shows(window: &tauri::WebviewWindow) {
    if window.label() == "main" {
        crate::commands::dismiss_window_preloader_for(window.app_handle(), "main");
    }
}

pub fn animate_window_show(window: &tauri::WebviewWindow) {
    // Safety guard to ensure IS_ANIMATING is always reset even on panic
    struct AnimationGuard;
    impl Drop for AnimationGuard {
        fn drop(&mut self) {
            IS_ANIMATING.store(false, Ordering::SeqCst);
        }
    }

    SHOW_GEN.fetch_add(1, Ordering::SeqCst);
    MAIN_SAW_FOREGROUND.store(false, Ordering::SeqCst);
    #[cfg(target_os = "windows")]
    let initial_fg_raw: isize = {
        let (fg, fg_is_ours, fg_is_sibling) = foreground_window_relation(window.app_handle(), window);
        let initial_ptr = if !fg_is_ours && !fg_is_sibling {
            fg.0 as *mut ()
        } else {
            std::ptr::null_mut()
        };
        SHOW_INITIAL_FG.store(initial_ptr, Ordering::SeqCst);
        if !fg_is_ours && !fg_is_sibling {
            fg.0 as isize
        } else {
            0
        }
    };
    LAST_SHOW_TIME.store(chrono::Local::now().timestamp_millis(), Ordering::SeqCst);
    let window = window.clone();

    std::thread::spawn(move || {
        let mut retries = 0;
        let mut acquired = false;
        while retries < 50 {
            if IS_ANIMATING
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_ok()
            {
                acquired = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
            retries += 1;
        }
        if !acquired {
            log::warn!("Window show already in progress, skipping duplicate request");
            return;
        }

        let _guard = AnimationGuard;
        if !prepare_main_window_show(&window) {
            return;
        }

        // Emit visibility AFTER acquiring the lock so that a concurrent
        // animate_window_hide cannot flip React's isWindowActive to false
        // before we even start showing.
        let _ = window.emit("window-visibility", true);
        let _ = rebuild_tray_menu(window.app_handle());

        let (
            view_mode,
            saved_width,
            saved_height,
            compact_pos_mode,
            mica_effect,
            theme_str,
            round_corners,
        ) = {
            let manager = window.state::<Arc<crate::settings_manager::SettingsManager>>();
            let s = manager.get();
            (
                s.view_mode.clone(),
                s.window_width,
                s.window_height,
                s.compact_view_position_mode.clone(),
                s.mica_effect.clone(),
                s.theme.clone(),
                s.round_corners,
            )
        };

        crate::apply_window_background(&window, &theme_str);

        let (resolved_target, monitor) = {
            #[cfg(target_os = "windows")]
            {
                use windows::Win32::Foundation::{HWND, POINT};

                let initial_fg = if initial_fg_raw != 0 {
                    Some(HWND(initial_fg_raw as *mut core::ffi::c_void))
                } else {
                    None
                };
                if let Some(target) = window_position::resolve_window_target(&compact_pos_mode, initial_fg) {
                    let monitor_pt = POINT {
                        x: target.monitor_point.0,
                        y: target.monitor_point.1,
                    };
                    (Some(target), get_monitor_at_point(&window, monitor_pt))
                } else {
                    let mon = window
                        .primary_monitor()
                        .ok()
                        .flatten()
                        .or_else(|| window.current_monitor().ok().flatten());
                    (None, mon)
                }
            }
            #[cfg(not(target_os = "windows"))]
            {
                let mon = window
                    .primary_monitor()
                    .ok()
                    .flatten()
                    .or_else(|| window.current_monitor().ok().flatten());
                (None::<window_position::ResolvedTarget>, mon)
            }
        };

        if let Some(monitor) = monitor {
            let scale_factor = monitor.scale_factor();
            let monitor_pos = monitor.position();
            let monitor_size = monitor.size();
            let work_area = monitor.work_area();

            log::info!(
                "Showing window on monitor: pos={:?}, size={:?}, work_area={:?}, anchor={:?}",
                monitor_pos,
                monitor_size,
                work_area,
                resolved_target.as_ref().map(|t| t.source)
            );

            if view_mode == "compact" {
                let _ = window.set_resizable(true);
                let logical_w = if saved_width > 100.0 {
                    saved_width.max(constants::COMPACT_WIDTH)
                } else {
                    constants::COMPACT_WIDTH
                };
                let logical_h = if saved_height > 100.0 {
                    saved_height
                } else {
                    constants::COMPACT_HEIGHT
                };
                let window_width_px = (logical_w * scale_factor) as u32;
                let window_height_px = (logical_h * scale_factor) as u32;
                let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize {
                    width: window_width_px,
                    height: window_height_px,
                }));

                let (preferred_x, preferred_y) = if let Some(ref target) = resolved_target {
                    window_position::compute_compact_preferred_origin(
                        target,
                        window_width_px,
                        window_height_px,
                        work_area.position.y,
                        work_area.position.y + work_area.size.height as i32,
                        scale_factor,
                    )
                } else {
                    let cx = work_area.position.x + (work_area.size.width / 2) as i32;
                    let cy = work_area.position.y + (work_area.size.height / 2) as i32;
                    (
                        cx - (window_width_px / 2) as i32,
                        cy - (window_height_px / 2) as i32,
                    )
                };
                let (target_x, target_y) = clamp_compact_to_work_area(
                    preferred_x,
                    preferred_y,
                    window_width_px,
                    window_height_px,
                    work_area.position,
                    work_area.size,
                    scale_factor,
                );

                let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
                    x: target_x,
                    y: target_y,
                }));
                let current_theme = if theme_str == "light" {
                    tauri::Theme::Light
                } else if theme_str == "dark" || theme_str == "cyberpaste" {
                    tauri::Theme::Dark
                } else {
                    window.theme().unwrap_or(tauri::Theme::Light)
                };
                crate::apply_window_effect(&window, &mica_effect, &current_theme, round_corners);
                hide_window_preloader_before_main_shows(&window);
                let _ = window.show();
                let _ = window.unminimize();
                force_window_foreground(&window);

                // Re-apply size after show — webview may have stale DPI scale factor
                std::thread::sleep(std::time::Duration::from_millis(50));
                let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize {
                    width: window_width_px,
                    height: window_height_px,
                }));

                let _ = window.set_always_on_top(true);
                force_window_foreground(&window);
            } else {
                // Full mode fills the monitor's work area: flush to the screen
                // edges, square corners so the flush look leaves no gaps, and
                // not user-resizable (the size is derived, CyberClock style).
                let _ = window.set_resizable(false);
                let (target_x, target_y, window_width_px, window_height_px) =
                    full_work_area_rect(&monitor);

                let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize {
                    width: window_width_px,
                    height: window_height_px,
                }));
                let _ = window.set_position(tauri::Position::Physical(
                    tauri::PhysicalPosition {
                        x: target_x,
                        y: target_y,
                    },
                ));

                let current_theme = if theme_str == "light" {
                    tauri::Theme::Light
                } else if theme_str == "dark" || theme_str == "cyberpaste" {
                    tauri::Theme::Dark
                } else {
                    window.theme().unwrap_or(tauri::Theme::Light)
                };
                crate::apply_window_effect(&window, &mica_effect, &current_theme, false);
                hide_window_preloader_before_main_shows(&window);
                let _ = window.show();
                let _ = window.unminimize();
                force_window_foreground(&window);

                // Re-apply size once after showing to ensure full width overrides
                // any stale value restored by the window-state plugin.
                let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize {
                    width: window_width_px,
                    height: window_height_px,
                }));
                let _ = window.set_always_on_top(true);
                force_window_foreground(&window);
            }
        } else {
            let current_theme = if theme_str == "light" {
                tauri::Theme::Light
            } else if theme_str == "dark" || theme_str == "cyberpaste" {
                tauri::Theme::Dark
            } else {
                window.theme().unwrap_or(tauri::Theme::Light)
            };
            crate::apply_window_effect(&window, &mica_effect, &current_theme, round_corners);
            hide_window_preloader_before_main_shows(&window);
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_always_on_top(true);
            force_window_foreground(&window);
        }

        LAST_SHOW_TIME.store(chrono::Local::now().timestamp_millis(), Ordering::SeqCst);
    });
}

pub fn animate_window_hide(
    window: &tauri::WebviewWindow,
    on_done: Option<Box<dyn FnOnce() + Send>>,
) {
    // Safety guard to ensure IS_ANIMATING is always reset
    struct AnimationGuard;
    impl Drop for AnimationGuard {
        fn drop(&mut self) {
            IS_ANIMATING.store(false, Ordering::SeqCst);
        }
    }

    let window = window.clone();
    std::thread::spawn(move || {
        let mut retries = 0;
        let mut acquired = false;
        while retries < 50 {
            if IS_ANIMATING
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_ok()
            {
                acquired = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
            retries += 1;
        }
        if !acquired {
            // Another animation is in progress — do NOT emit window-visibility
            // or force-hide, as that would cause flickering during show animation.
            log::warn!("Animation lock acquire timeout in hide, skipping");
            if let Some(callback) = on_done {
                callback();
            }
            return;
        }

        // Emit visibility AFTER acquiring the lock so that a concurrent
        // show animation's "window-visibility: true" is not overridden.
        let _ = window.emit("window-visibility", false);
        if !SKIP_LOCK_ON_NEXT_HIDE.swap(false, Ordering::SeqCst) {
            crate::app_lock::lock_on_hide(window.app_handle());
        }
        let _ = rebuild_tray_menu(window.app_handle());

        let _guard = AnimationGuard;
        let view_mode = {
            let manager = window.state::<Arc<crate::settings_manager::SettingsManager>>();
            let s = manager.get();
            s.view_mode.clone()
        };
        if view_mode == "compact" {
            let compact_pos = window.outer_position().ok();
            // Hide before persisting position so disk I/O never delays focus handoff.
            let _ = window.hide();
            if let Some(pos) = compact_pos {
                let manager = window.state::<Arc<crate::settings_manager::SettingsManager>>();
                let mut s = manager.get();
                s.compact_last_position_x = Some(pos.x);
                s.compact_last_position_y = Some(pos.y);
                let _ = manager.save(s);
            }
        } else {
            // Full mode hides immediately; every show path recomputes the
            // work-area rect, so no repositioning is needed here and resizing
            // before the hide could flash an intermediate frame.
            let _ = window.hide();
        }
        if let Some(callback) = on_done {
            callback();
        }
    });
}

pub fn skip_lock_on_next_hide() {
    SKIP_LOCK_ON_NEXT_HIDE.store(true, Ordering::SeqCst);
}

/// Enable or disable OS autostart. On Windows the auto-launch crate writes an
/// unquoted `Program Files` path plus any plugin args, which Explorer cannot
/// launch from HKCU\...\Run. After enable() we rewrite a quoted command and
/// return the real registration state read back from the OS.
#[cfg(not(any(feature = "app-store", feature = "portable")))]
pub(crate) fn apply_autostart(app: &tauri::AppHandle, enable: bool) -> Result<bool, String> {
    if autostart_isolated() {
        return Ok(false);
    }
    use tauri_plugin_autostart::ManagerExt;
    if enable {
        app.autolaunch().enable().map_err(|e| e.to_string())?;
        #[cfg(windows)]
        quote_windows_run_command()?;
    } else {
        app.autolaunch().disable().map_err(|e| e.to_string())?;
    }
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

/// Development builds never own the OS startup registration: running
/// `tauri dev` must not replace an installed app's HKCU Run command with the
/// debug executable. Test profiles set CYBERPASTE_USER_DATA_DIR so they never
/// read or write the user's real HKCU Run entry either.
#[cfg(not(any(feature = "app-store", feature = "portable")))]
pub(crate) fn autostart_isolated() -> bool {
    autostart_is_isolated(cfg!(debug_assertions), user_data_dir_override().is_some())
}

#[cfg(not(any(feature = "app-store", feature = "portable")))]
fn autostart_is_isolated(debug_build: bool, explicit_profile: bool) -> bool {
    debug_build || explicit_profile
}

/// Reconciliation plan for the saved startup boolean and the real OS entry.
/// The OS registration is the source of truth: a mismatch updates the saved
/// setting, and an enabled entry is refreshed to point at the current binary.
#[cfg(not(any(feature = "app-store", feature = "portable")))]
#[derive(Debug, PartialEq, Eq)]
struct AutostartReconcile {
    persist: Option<bool>,
    ensure_enabled: bool,
}

#[cfg(not(any(feature = "app-store", feature = "portable")))]
fn plan_autostart_reconcile(stored: bool, actual: bool) -> AutostartReconcile {
    AutostartReconcile {
        persist: (stored != actual).then_some(actual),
        ensure_enabled: actual,
    }
}

/// Make the saved startup boolean match HKCU Run and keep an enabled entry
/// pointed at this executable. Called at startup and whenever Settings opens.
#[cfg(not(any(feature = "app-store", feature = "portable")))]
pub(crate) fn reconcile_autostart(app: &tauri::AppHandle) -> Option<bool> {
    use tauri_plugin_autostart::ManagerExt;
    if autostart_isolated() {
        return None;
    }
    let actual = match app.autolaunch().is_enabled() {
        Ok(enabled) => enabled,
        Err(error) => {
            log::warn!("autostart.reconcile: could not read OS state: {error}");
            return None;
        }
    };
    let manager = app.state::<Arc<SettingsManager>>();
    let stored = manager.get().startup_with_windows;
    let plan = plan_autostart_reconcile(stored, actual);
    if let Some(value) = plan.persist {
        if let Err(error) = manager.update_sync(|settings| {
            settings.startup_with_windows = value;
        }) {
            log::warn!("autostart.reconcile: could not persist OS state: {error}");
        }
    }
    if plan.ensure_enabled {
        if let Err(error) = apply_autostart(app, true) {
            log::warn!("autostart.reconcile: could not refresh startup command: {error}");
        }
    }
    Some(actual)
}

/// Rewrite HKCU Run so the path is quoted (required when it contains spaces).
#[cfg(all(windows, not(any(feature = "app-store", feature = "portable"))))]
fn quote_windows_run_command() -> Result<(), String> {
    use windows::core::{w, HSTRING};
    use windows::Win32::Foundation::WIN32_ERROR;
    use windows::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};

    let exe = std::env::current_exe().map_err(|error| {
        log::warn!("autostart: current_exe() failed: {error}");
        error.to_string()
    })?;
    let cmd = format!("\"{}\" --autostart", exe.display());
    let data: Vec<u16> = cmd.encode_utf16().chain(std::iter::once(0)).collect();
    let bytes = (data.len() * 2) as u32;
    let name = HSTRING::from(env!("CARGO_PKG_NAME"));
    let status = unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run"),
            &name,
            REG_SZ.0,
            Some(data.as_ptr().cast()),
            bytes,
        )
    };
    if status == WIN32_ERROR(0) {
        log::info!("autostart: Run command set to {cmd}");
        Ok(())
    } else {
        log::warn!("autostart: quoting Run command failed ({})", status.0);
        Err(format!("Could not write the startup command ({})", status.0))
    }
}

/// Profile directory for this build. Portable builds keep the whole profile in
/// a `data` folder beside the executable so the ZIP can travel on a USB stick;
/// installed builds keep the roaming application-data folder they always used.
///
/// A test-only override wins over both, so the desktop end-to-end test can run
/// against a throwaway profile instead of the user's real clipboard history.
/// It is inert unless `CYBERPASTE_USER_DATA_DIR` names an absolute path, which
/// a shipped build never sets.
pub fn get_data_dir() -> std::path::PathBuf {
    if let Some(profile) = user_data_dir_override() {
        return profile;
    }

    #[cfg(feature = "portable")]
    {
        let fallback = std::env::current_dir().unwrap_or(std::path::PathBuf::from("."));
        return std::env::current_exe()
            .ok()
            .and_then(|path| path.parent().map(|parent| parent.join("data")))
            .unwrap_or_else(|| fallback.join("data"));
    }

    #[cfg(not(feature = "portable"))]
    {
        let current_dir = std::env::current_dir().unwrap_or(std::path::PathBuf::from("."));
        match dirs::data_dir() {
            Some(path) => path.join("CyberPaste"),
            None => current_dir.join("CyberPaste"),
        }
    }
}

/// The test profile named by `CYBERPASTE_USER_DATA_DIR`, or `None` when it is
/// unset, blank or not absolute.
pub fn user_data_dir_override() -> Option<std::path::PathBuf> {
    let value = std::env::var_os("CYBERPASTE_USER_DATA_DIR")?;
    let text = value.to_string_lossy();
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    // Rootedness is checked on the raw value: joining it to the current
    // directory would turn a relative path into an absolute one.
    let path = std::path::Path::new(trimmed);
    if !path.is_absolute() {
        return None;
    }
    Some(path.to_path_buf())
}

/// WebView2 arguments wry applies when no extra arguments are configured.
///
/// `WebviewWindowBuilder::additional_browser_args` *replaces* this value, so any
/// override has to carry it forward. It is kept in one constant so the test can
/// compare it with the wry source that actually compiled, instead of asserting
/// this file against itself.
#[cfg(debug_assertions)]
const WRY_WEBVIEW2_DEFAULT_ARGS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

/// Extra WebView2 arguments for a test run, from `CYBERPASTE_TEST_WEBVIEW2_ARGS`.
///
/// The environment variable that WebView2 reads on its own
/// (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`) is not applied on every host: a
/// GitHub Windows runner starts the browser without the debugging port even
/// though the variable is set. Passing the arguments through the builder is the
/// same core API, so the debug build accepts them here as an explicit opt-in.
/// Release builds ignore this variable entirely.
#[cfg(debug_assertions)]
fn webview2_browser_args_override() -> Option<String> {
    let value = std::env::var_os("CYBERPASTE_TEST_WEBVIEW2_ARGS")?;
    let text = value.to_string_lossy();
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    // The builder replaces wry's own defaults, which suppress the mini menu and
    // SmartScreen; they are restored here so the test runs the shipped features.
    Some(format!("{WRY_WEBVIEW2_DEFAULT_ARGS} {trimmed}"))
}

/// Applies the test WebView2 arguments to any webview builder.
///
/// WebView2 requires every webview of one browser profile to use the same
/// browser arguments: a window created with a different set fails with
/// `ERROR_INVALID_STATE` (0x8007139F). Applying the override only to the main
/// window made onboarding, the tray menu and the other auxiliary windows
/// unopenable, so every creation site routes through this helper.
/// A webview window builder for any manager.
pub type TestWebviewBuilder<'a, M> = tauri::WebviewWindowBuilder<'a, tauri::Wry, M>;

pub fn apply_test_webview2_args<M>(builder: TestWebviewBuilder<'_, M>) -> TestWebviewBuilder<'_, M>
where
    M: tauri::Manager<tauri::Wry>,
{
    #[cfg(debug_assertions)]
    if let Some(args) = webview2_browser_args_override() {
        return builder.additional_browser_args(&args);
    }
    builder
}

pub fn get_monitor_at_point(
    window: &tauri::WebviewWindow,
    point: windows::Win32::Foundation::POINT,
) -> Option<tauri::Monitor> {
    if let Ok(monitors) = window.available_monitors() {
        for m in monitors {
            let pos = m.position();
            let size = m.size();
            if point.x >= pos.x
                && point.x < pos.x + size.width as i32
                && point.y >= pos.y
                && point.y < pos.y + size.height as i32
            {
                return Some(m);
            }
        }
    }
    window.current_monitor().ok().flatten()
}

pub fn get_monitor_at_cursor(window: &tauri::WebviewWindow) -> Option<tauri::Monitor> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut point = POINT { x: 0, y: 0 };
    if unsafe { GetCursorPos(&mut point).is_ok() } {
        get_monitor_at_point(window, point)
    } else {
        window.current_monitor().ok().flatten()
    }
}

/// Center a logical-sized window on a monitor. `Monitor::position()` is physical;
/// `WebviewWindowBuilder::position()` is logical — mixing them lands on the wrong display.
pub fn logical_center_on_monitor(
    monitor: &tauri::Monitor,
    logical_w: f64,
    logical_h: f64,
) -> (f64, f64) {
    let scale = monitor.scale_factor().max(0.1);
    let pos = monitor.position();
    let size = monitor.size();
    let x = (pos.x as f64 / scale) + ((size.width as f64 / scale) - logical_w) / 2.0;
    let y = (pos.y as f64 / scale) + ((size.height as f64 / scale) - logical_h) / 2.0;
    (x, y)
}

pub fn is_logical_point_on_any_monitor(window: &tauri::WebviewWindow, x: f64, y: f64) -> bool {
    let Ok(monitors) = window.available_monitors() else {
        return false;
    };
    for m in monitors {
        let scale = m.scale_factor().max(0.1);
        let pos = m.position();
        let size = m.size();
        let lx = pos.x as f64 / scale;
        let ly = pos.y as f64 / scale;
        let lw = size.width as f64 / scale;
        let lh = size.height as f64 / scale;
        if x >= lx - 80.0 && x <= lx + lw && y >= ly - 80.0 && y <= ly + lh {
            return true;
        }
    }
    false
}

/// Monitor whose logical bounds contain the given logical point.
pub fn monitor_for_logical_point(
    window: &tauri::WebviewWindow,
    x: f64,
    y: f64,
) -> Option<tauri::Monitor> {
    let Ok(monitors) = window.available_monitors() else {
        return None;
    };
    monitors.into_iter().find(|m| {
        let scale = m.scale_factor().max(0.1);
        let pos = m.position();
        let size = m.size();
        let lx = pos.x as f64 / scale;
        let ly = pos.y as f64 / scale;
        let lw = size.width as f64 / scale;
        let lh = size.height as f64 / scale;
        x >= lx && x < lx + lw && y >= ly && y < ly + lh
    })
}

/// Canonical theme id. Maps legacy values and unknowns to the supported set.
pub fn normalize_theme(theme: &str) -> &str {
    match theme {
        "cyberpaste" => "cyberpaste",
        "dark" => "dark",
        "light" => "light",
        "system" => "system",
        _ => "cyberpaste",
    }
}

pub(crate) fn window_background_color(theme: &str) -> tauri::webview::Color {
    match normalize_theme(theme) {
        "light" => tauri::webview::Color(223, 226, 234, 255),
        "dark" => tauri::webview::Color(20, 22, 25, 255),
        "system" => {
            let is_dark = dark_light::detect()
                .map(|mode| mode == dark_light::Mode::Dark)
                .unwrap_or(true);
            if is_dark {
                tauri::webview::Color(13, 15, 23, 255)
            } else {
                tauri::webview::Color(223, 226, 234, 255)
            }
        }
        _ => tauri::webview::Color(13, 15, 23, 255),
    }
}

pub(crate) fn apply_window_background(window: &tauri::WebviewWindow, theme: &str) {
    let native_window = window.as_ref().window();
    if let Err(error) = native_window.set_background_color(Some(window_background_color(theme))) {
        log::warn!(
            "Failed to set native background for {}: {}",
            window.label(),
            error
        );
    }
}

/// Window material derived from the theme — no longer user-selectable.
/// Dark is the only Mica-backed theme; everything else is `clear` (opaque).
pub fn effect_for_theme(theme: &str) -> &'static str {
    match normalize_theme(theme) {
        "cyberpaste" => "mica",
        _ => "clear",
    }
}

/// Re-assert just the DWM corner preference without touching the vibrancy
/// effect. Full mode forces square corners so a flush work-area fill leaves
/// no transparent gaps at the screen edges.
pub(crate) fn apply_corner_preference(window: &tauri::WebviewWindow, round: bool) {
    #[cfg(target_os = "windows")]
    if let Ok(handle) = window.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::Graphics::Dwm::{
            DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND, DWMWCP_ROUND,
        };
        let hwnd = HWND(handle.0 as _);
        let corner_pref = if round {
            DWMWCP_ROUND.0
        } else {
            DWMWCP_DONOTROUND.0
        };
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &corner_pref as *const _ as *const _,
                std::mem::size_of::<u32>() as u32,
            );
        }
    }
}

pub fn apply_window_effect(
    window: &tauri::WebviewWindow,
    effect: &str,
    theme: &tauri::Theme,
    round_corners: bool,
) {
    use window_vibrancy::{apply_acrylic, apply_mica, clear_acrylic, clear_mica};
    match effect {
        "acrylic" => {
            let _ = clear_mica(window);
            let _ = clear_acrylic(window);
            let is_dark = matches!(theme, tauri::Theme::Dark);
            let tint = if is_dark { (13, 15, 23, 160) } else { (223, 226, 234, 160) };
            let _ = apply_acrylic(window, Some(tint));
        }
        "mica" => {
            let _ = clear_acrylic(window);
            let _ = clear_mica(window);
            // On Windows 10/11, apply_acrylic renders true Gaussian blur of background windows
            // while Mica only samples desktop wallpaper. Apply acrylic blur for real frosted glass:
            let is_dark = matches!(theme, tauri::Theme::Dark);
            let tint = if is_dark { (13, 15, 23, 160) } else { (223, 226, 234, 160) };
            if apply_acrylic(window, Some(tint)).is_err() {
                let _ = apply_mica(window, Some(is_dark));
            }
        }
        "clear" | _ => {
            let _ = clear_acrylic(window);
            let _ = clear_mica(window);
        }
    }
    apply_corner_preference(window, round_corners);
}

pub fn suppress_window_border(window: &tauri::WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        if let Ok(handle) = window.hwnd() {
            use windows::Win32::Foundation::HWND;
            use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWINDOWATTRIBUTE};
            let hwnd = HWND(handle.0 as _);
            // DWMWA_BORDER_COLOR (attribute 34 in Windows 11 Build 22000+)
            // Setting to 0xFFFFFFFE (DWMWA_COLOR_NONE) suppresses the active/inactive window border
            let color_none: u32 = 0xFFFFFFFE;
            unsafe {
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWINDOWATTRIBUTE(34),
                    &color_none as *const _ as *const _,
                    std::mem::size_of::<u32>() as u32,
                );
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = window;
    }
}

pub fn disable_window_transitions(window: &tauri::WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        if let Ok(handle) = window.hwnd() {
            use windows::Win32::Foundation::HWND;
            use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWINDOWATTRIBUTE};
            let hwnd = HWND(handle.0 as _);
            // DWMWA_TRANSITIONS_FORCEDISABLED (attribute 3)
            let disable: u32 = 1;
            unsafe {
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWINDOWATTRIBUTE(3),
                    &disable as *const _ as *const _,
                    std::mem::size_of::<u32>() as u32,
                );
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = window;
    }
}


pub fn update_tray_icon(tray: &TrayIcon, theme: &tauri::Theme) {
    let icon_data: &[u8] = match theme {
        tauri::Theme::Dark => include_bytes!("../icons/tray_white.png"),
        _ => include_bytes!("../icons/tray.png"),
    };
    if let Ok(icon) = Image::from_bytes(icon_data) {
        #[cfg(debug_assertions)]
        let icon = dev_tray_badge::apply(icon);
        let _ = tray.set_icon(Some(icon));
    }
}

fn generate_activation_sound_wav() -> Vec<u8> {
    let p = 1.0;
    let c = 0.45;
    let v = 0.28;

    let sr = 44100;
    let duration_ms = 40;
    let n = sr * duration_ms / 1000;
    let data_size = n * 2;
    let mut wav = Vec::with_capacity(44 + data_size);

    // Write WAV header
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&((36 + data_size) as u32).to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&(16u32).to_le_bytes());
    wav.extend_from_slice(&(1u16).to_le_bytes()); // PCM
    wav.extend_from_slice(&(1u16).to_le_bytes()); // Mono
    wav.extend_from_slice(&(sr as u32).to_le_bytes()); // Sample rate
    wav.extend_from_slice(&((sr * 2) as u32).to_le_bytes()); // Byte rate
    wav.extend_from_slice(&(2u16).to_le_bytes()); // Block align
    wav.extend_from_slice(&(16u16).to_le_bytes()); // Bits per sample
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&(data_size as u32).to_le_bytes());

    for i in 0..n {
        let t = i as f64 / sr as f64;
        let mut sum = 0.0;
        let p_f0 = 200.0 * 2.0_f64.powf((12.0 * p - 12.0) / 12.0);
        let c_f0 = 200.0 * 2.0_f64.powf((12.0 * c - 12.0) / 12.0);
        let p_env = (-t * 120.0).exp();
        sum += (2.0 * std::f64::consts::PI * p_f0 * t).sin() * p_env * 0.7;
        let c_env = (-t * 120.0).exp();
        sum += (2.0 * std::f64::consts::PI * c_f0 * t).sin() * c_env * 0.3;
        let sample = (sum * v).clamp(-1.0, 1.0);
        let sample_i16 = (sample * (i16::MAX as f64)) as i16;
        wav.extend_from_slice(&sample_i16.to_le_bytes());
    }

    wav
}

pub fn generate_capture_sound_wav() -> Vec<u8> {
    let sr = 44100;
    let duration_ms = 35;
    let n = sr * duration_ms / 1000;
    let data_size = n * 2;
    let mut wav = Vec::with_capacity(44 + data_size);

    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&((36 + data_size) as u32).to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&(16u32).to_le_bytes());
    wav.extend_from_slice(&(1u16).to_le_bytes());
    wav.extend_from_slice(&(1u16).to_le_bytes());
    wav.extend_from_slice(&(sr as u32).to_le_bytes());
    wav.extend_from_slice(&((sr * 2) as u32).to_le_bytes());
    wav.extend_from_slice(&(2u16).to_le_bytes());
    wav.extend_from_slice(&(16u16).to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&(data_size as u32).to_le_bytes());

    for i in 0..n {
        let t = i as f64 / sr as f64;
        let f0 = 480.0;
        let env_val = (-t * 85.0).exp();
        let sample = (2.0 * std::f64::consts::PI * f0 * t).sin() * env_val * 0.20;
        let sample_clamped = sample.clamp(-1.0, 1.0);
        let sample_i16 = (sample_clamped * (i16::MAX as f64)) as i16;
        wav.extend_from_slice(&sample_i16.to_le_bytes());
    }

    wav
}

pub fn generate_duplicate_sound_wav() -> Vec<u8> {
    let sr = 44100;
    let duration_ms = 45; // Dry, tactile and brief
    let n = sr * duration_ms / 1000;
    let data_size = n * 2;
    let mut wav = Vec::with_capacity(44 + data_size);

    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&((36 + data_size) as u32).to_le_bytes());
    wav.extend_from_slice(b"WAVE");
    wav.extend_from_slice(b"fmt ");
    wav.extend_from_slice(&(16u32).to_le_bytes());
    wav.extend_from_slice(&(1u16).to_le_bytes());
    wav.extend_from_slice(&(1u16).to_le_bytes());
    wav.extend_from_slice(&(sr as u32).to_le_bytes());
    wav.extend_from_slice(&((sr * 2) as u32).to_le_bytes());
    wav.extend_from_slice(&(2u16).to_le_bytes());
    wav.extend_from_slice(&(16u16).to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&(data_size as u32).to_le_bytes());

    for i in 0..n {
        let t = i as f64 / sr as f64;
        // Dry, low-mid mechanical tap with pitch drop from 320Hz to 160Hz
        let freq = 320.0 * (-t * 40.0).exp() + 140.0;
        let env = (-t * 95.0).exp() * (1.0 - (-t * 300.0).exp());
        let sample = (2.0 * std::f64::consts::PI * freq * t).sin() * env * 0.22;
        let sample_i16 = (sample.clamp(-1.0, 1.0) * i16::MAX as f64) as i16;
        wav.extend_from_slice(&sample_i16.to_le_bytes());
    }

    wav
}

fn clamp_tray_tooltip(text: String) -> String {
    if text.chars().count() > 63 {
        format!("{}…", text.chars().take(62).collect::<String>())
    } else {
        text
    }
}

pub fn format_tray_tooltip(shortcut: Option<&str>) -> String {
    let clean = shortcut.unwrap_or("").trim();
    let text = if clean.is_empty() {
        "CyberPaste".to_string()
    } else {
        format!("CyberPaste · {clean}")
    };
    clamp_tray_tooltip(text)
}

/// Refresh tray tooltip + push state to the HTML tray popup (no native Win32 menu).
pub fn rebuild_tray_menu(app: &tauri::AppHandle) -> Result<(), tauri::Error> {
    let state = commands::collect_tray_menu_state(app);
    if let Some(tray) = app.tray_by_id("main") {
        // Ensure no native context menu is attached — we own the right-click popup.
        let _ = tray.set_menu(None::<tauri::menu::Menu<tauri::Wry>>);
        let _ = tray.set_tooltip(Some(format_tray_tooltip(Some(&state.hotkey))));
    }
    let _ = app.emit("tray-menu-state", &state);
    Ok(())
}

#[cfg(test)]
mod window_background_tests {
    use super::*;

    #[test]
    fn native_background_matches_each_theme() {
        assert_eq!(
            window_background_color("cyberpaste"),
            tauri::webview::Color(13, 15, 23, 255)
        );
        assert_eq!(
            window_background_color("dark"),
            tauri::webview::Color(20, 22, 25, 255)
        );
        assert_eq!(
            window_background_color("light"),
            tauri::webview::Color(223, 226, 234, 255)
        );
    }

    #[test]
    fn unknown_theme_uses_the_default_background() {
        assert_eq!(
            window_background_color("legacy-theme"),
            tauri::webview::Color(13, 15, 23, 255)
        );
    }
}

#[cfg(test)]
mod tray_tooltip_tests {
    use super::*;

    #[test]
    fn tray_tooltip_uses_the_suite_format() {
        assert_eq!(
            format_tray_tooltip(Some("Alt+Shift+P")),
            "CyberPaste · Alt+Shift+P"
        );
    }

    #[test]
    fn tray_tooltip_without_shortcut_is_the_app_name() {
        assert_eq!(format_tray_tooltip(None), "CyberPaste");
        assert_eq!(format_tray_tooltip(Some("")), "CyberPaste");
        assert_eq!(format_tray_tooltip(Some("   ")), "CyberPaste");
    }

    #[test]
    fn tray_tooltip_is_capped_at_63_chars_with_an_ellipsis() {
        let tooltip = format_tray_tooltip(Some(&"X".repeat(80)));
        assert_eq!(tooltip.chars().count(), 63);
        assert!(tooltip.ends_with('…'));
        assert!(tooltip.starts_with("CyberPaste · "));
    }
}

#[cfg(test)]
mod data_dir_tests {
    use super::{get_data_dir, user_data_dir_override};
    use std::ffi::OsString;

    /// The override is process-global, so all the cases run inside ONE test:
    /// the harness may run tests in parallel, and two of them touching the
    /// same variable would race. Each case restores the previous value.
    struct EnvGuard {
        previous: Option<OsString>,
    }

    impl EnvGuard {
        fn set(value: Option<&str>) -> Self {
            let previous = std::env::var_os("CYBERPASTE_USER_DATA_DIR");
            match value {
                Some(text) => std::env::set_var("CYBERPASTE_USER_DATA_DIR", text),
                None => std::env::remove_var("CYBERPASTE_USER_DATA_DIR"),
            }
            Self { previous }
        }
    }

    impl Drop for EnvGuard {
        fn drop(&mut self) {
            match self.previous.take() {
                Some(value) => std::env::set_var("CYBERPASTE_USER_DATA_DIR", value),
                None => std::env::remove_var("CYBERPASTE_USER_DATA_DIR"),
            }
        }
    }

    /// Same idea as [`EnvGuard`] for the WebView2 argument variable, which
    /// belongs to a different test and must not be touched by the profile one.
    struct WebView2ArgsGuard {
        previous: Option<OsString>,
    }

    impl WebView2ArgsGuard {
        fn set(value: Option<&str>) -> Self {
            let previous = std::env::var_os("CYBERPASTE_TEST_WEBVIEW2_ARGS");
            match value {
                Some(text) => std::env::set_var("CYBERPASTE_TEST_WEBVIEW2_ARGS", text),
                None => std::env::remove_var("CYBERPASTE_TEST_WEBVIEW2_ARGS"),
            }
            Self { previous }
        }
    }

    impl Drop for WebView2ArgsGuard {
        fn drop(&mut self) {
            match self.previous.take() {
                Some(value) => std::env::set_var("CYBERPASTE_TEST_WEBVIEW2_ARGS", value),
                None => std::env::remove_var("CYBERPASTE_TEST_WEBVIEW2_ARGS"),
            }
        }
    }

    #[cfg(debug_assertions)]
    #[test]
    fn webview2_arguments_are_opt_in_and_keep_the_shipped_defaults() {
        use super::{webview2_browser_args_override, WRY_WEBVIEW2_DEFAULT_ARGS};

        let _guard = WebView2ArgsGuard::set(None);
        assert_eq!(webview2_browser_args_override(), None);

        {
            let _blank = WebView2ArgsGuard::set(Some("  \t "));
            assert_eq!(webview2_browser_args_override(), None);
        }

        let _args = WebView2ArgsGuard::set(Some("--remote-debugging-port=9337"));
        let value = webview2_browser_args_override().expect("an explicit value is forwarded");
        // The wry defaults are restored, then the test flag is appended.
        assert!(value.starts_with(WRY_WEBVIEW2_DEFAULT_ARGS));
        assert!(value.ends_with("--remote-debugging-port=9337"));
    }

    /// The constant above must match the wry source that compiled, otherwise the
    /// desktop E2E would silently disable features the shipped build keeps.
    ///
    /// Reading the dependency source is the guard: a wry upgrade that changes
    /// its default arguments fails here until the constant is updated.
    #[cfg(debug_assertions)]
    #[test]
    fn the_webview2_default_arguments_match_the_wry_source() {
        use super::WRY_WEBVIEW2_DEFAULT_ARGS;

        /// `name = "wry"` followed by its version in Cargo.lock.
        fn locked_wry_version(lockfile: &str) -> Option<String> {
            let mut in_wry = false;
            for line in lockfile.lines() {
                let line = line.trim();
                if line.starts_with("name = ") {
                    in_wry = line == r#"name = "wry""#;
                } else if in_wry && line.starts_with("version = ") {
                    return Some(line.trim_start_matches("version = ").trim_matches('"').to_string());
                }
            }
            None
        }

        let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let lockfile = std::fs::read_to_string(manifest_dir.join("Cargo.lock"))
            .expect("Cargo.lock sits next to the crate manifest");
        let version = locked_wry_version(&lockfile).expect("wry is a locked dependency");

        // The registry checkout of exactly that version, wherever CARGO_HOME is.
        let cargo_home = std::env::var_os("CARGO_HOME")
            .map(std::path::PathBuf::from)
            .or_else(|| dirs::home_dir().map(|home| home.join(".cargo")))
            .expect("a cargo home is resolvable");
        let registry = cargo_home.join("registry").join("src");
        let mut source = None;
        for index in std::fs::read_dir(&registry).into_iter().flatten().flatten() {
            let candidate = index.path().join(format!("wry-{version}")).join("src").join("webview2").join("mod.rs");
            if candidate.is_file() {
                source = Some(candidate);
                break;
            }
        }
        let Some(source) = source else {
            // A vendored or offline build has no registry checkout to compare
            // against; skipping is honest, asserting on a guess is not.
            eprintln!("skipping: wry-{version} source not found under {}", registry.display());
            return;
        };

        let text = std::fs::read_to_string(&source).expect("the wry source is readable");
        let expected = format!("let default_args = \"{WRY_WEBVIEW2_DEFAULT_ARGS}\";");
        assert!(
            text.contains(&expected),
            "wry-{version} no longer uses {WRY_WEBVIEW2_DEFAULT_ARGS} as its default WebView2 arguments; update WRY_WEBVIEW2_DEFAULT_ARGS"
        );
    }

    /// WebView2 refuses a second window with different browser arguments
    /// (`ERROR_INVALID_STATE`, 0x8007139F), so every creation site must route
    /// through `apply_test_webview2_args`. Missing one is what made onboarding
    /// unopenable under the test hook.
    #[test]
    fn every_webview_creation_site_applies_the_test_arguments() {
        let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut sites = 0;
        for entry in std::fs::read_dir(&src).expect("the source tree is readable") {
            let path = entry.expect("a source entry").path();
            if path.extension().and_then(|value| value.to_str()) != Some("rs") {
                continue;
            }
            let text = std::fs::read_to_string(&path).expect("a source file is readable");
            // This test names the constructors itself; scanning its own body
            // would flag it. Only production code is checked.
            let production = text.split("#[cfg(test)]").next().unwrap_or(&text);
            for (index, line) in production.lines().enumerate() {
                if !line.contains("WebviewWindowBuilder::new(")
                    && !line.contains("WebviewWindowBuilder::from_config(")
                {
                    continue;
                }
                sites += 1;
                // The helper either wraps the call or is applied to the builder
                // variable a few lines later, so the window covers the creation
                // expression plus the next few lines.
                let window: Vec<&str> = production
                    .lines()
                    .skip(index.saturating_sub(1))
                    .take(8)
                    .collect();
                assert!(
                    window
                        .iter()
                        .any(|line| line.contains("apply_test_webview2_args")),
                    "{}:{} creates a webview without apply_test_webview2_args, so the test hook would open it with different browser arguments",
                    path.file_name().unwrap_or_default().to_string_lossy(),
                    index + 1
                );
            }
        }
        assert!(sites >= 8, "expected every webview creation site to be scanned, found {sites}");
    }

    /// The mirror of the guard above: no window may set browser arguments by
    /// itself.
    ///
    /// `apply_test_webview2_args` is the single place that decides them. A
    /// direct `additional_browser_args` call would reopen the same
    /// `ERROR_INVALID_STATE` failure from the other side, and it also replaces
    /// the wry defaults, so the window would run a different feature set.
    #[test]
    fn no_webview_sets_browser_arguments_outside_the_helper() {
        let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");

        /// Line range of `fn <name>`, from its `fn` keyword to its closing brace.
        fn function_range<'a>(lines: &[&'a str], name: &str) -> Option<(usize, usize)> {
            let start = lines
                .iter()
                .position(|line| line.contains(&format!("fn {name}")))?;
            let mut depth = 0isize;
            let mut opened = false;
            for (offset, line) in lines.iter().enumerate().skip(start) {
                for ch in line.chars() {
                    match ch {
                        '{' => {
                            depth += 1;
                            opened = true;
                        }
                        '}' => depth -= 1,
                        _ => {}
                    }
                }
                if opened && depth == 0 {
                    return Some((start, offset));
                }
            }
            None
        }

        // The helper is defined in this file; its range is resolved once, so a
        // rename or a move fails loudly instead of silently allowing nothing.
        let own_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("src")
            .join("lib.rs");
        let own = std::fs::read_to_string(&own_path).expect("lib.rs is readable");
        let own_production = own.split("#[cfg(test)]").next().unwrap_or(&own);
        let own_lines: Vec<&str> = own_production.lines().collect();
        let helper = function_range(&own_lines, "apply_test_webview2_args")
            .expect("apply_test_webview2_args must exist; update this guard if it was renamed");

        let mut callers = 0;
        for entry in std::fs::read_dir(&src).expect("the source tree is readable") {
            let path = entry.expect("a source entry").path();
            if path.extension().and_then(|value| value.to_str()) != Some("rs") {
                continue;
            }
            let text = std::fs::read_to_string(&path).expect("a source file is readable");
            let production = text.split("#[cfg(test)]").next().unwrap_or(&text);
            let is_own_file = path == own_path;
            for (index, line) in production.lines().enumerate() {
                // Doc comments describe the API; they do not call it.
                let trimmed = line.trim_start();
                if trimmed.starts_with("///") || trimmed.starts_with("//") {
                    continue;
                }
                if !line.contains(".additional_browser_args(") {
                    continue;
                }
                callers += 1;
                let inside_helper = is_own_file && index >= helper.0 && index <= helper.1;
                assert!(
                    inside_helper,
                    "{}:{} sets WebView2 browser arguments outside apply_test_webview2_args; route it through the helper",
                    path.file_name().unwrap_or_default().to_string_lossy(),
                    index + 1
                );
            }
        }
        assert_eq!(callers, 1, "expected exactly one allowed call site, found {callers}");
    }

    #[test]
    fn profile_directory_matches_the_build_without_an_override() {
        let _guard = EnvGuard::set(None);
        let dir = get_data_dir();
        #[cfg(feature = "portable")]
        assert_eq!(dir.file_name().and_then(|name| name.to_str()), Some("data"));
        #[cfg(not(feature = "portable"))]
        assert_eq!(dir.file_name().and_then(|name| name.to_str()), Some("CyberPaste"));
    }

    #[test]
    fn the_test_override_only_accepts_absolute_paths() {
        let _guard = EnvGuard::set(None);
        let default = get_data_dir();

        // Unset.
        assert_eq!(user_data_dir_override(), None);

        // Blank.
        {
            let _blank = EnvGuard::set(Some("   "));
            assert_eq!(user_data_dir_override(), None);
            assert_eq!(get_data_dir(), default);
        }

        // Relative: rejected before normalization would make it absolute.
        {
            let _relative = EnvGuard::set(Some("relative-profile"));
            assert_eq!(user_data_dir_override(), None);
            assert_eq!(get_data_dir(), default);
        }

        // Absolute: wins over the build profile and is returned verbatim.
        let profile = std::env::temp_dir().join("cyberpaste-unit-profile");
        let _absolute = EnvGuard::set(Some(profile.to_string_lossy().as_ref()));
        assert_eq!(user_data_dir_override(), Some(profile.clone()));
        assert_eq!(get_data_dir(), profile);
    }

    #[cfg(not(any(feature = "app-store", feature = "portable")))]
    #[test]
    fn development_builds_and_test_profiles_never_touch_os_startup() {
        use super::autostart_is_isolated;

        // Only a release build with the normal profile owns the OS entry.
        assert!(!autostart_is_isolated(false, false));
        // An explicit test profile is isolated in any build.
        assert!(autostart_is_isolated(false, true));
        // Development builds never touch the installed app's Run command.
        assert!(autostart_is_isolated(true, false));
        assert!(autostart_is_isolated(true, true));

        let _guard = EnvGuard::set(None);
        #[cfg(debug_assertions)]
        assert!(crate::autostart_isolated());
        #[cfg(not(debug_assertions))]
        assert!(!crate::autostart_isolated());

        let profile = std::env::temp_dir().join("cyberpaste-autostart-isolated");
        let _isolated = EnvGuard::set(Some(profile.to_string_lossy().as_ref()));
        assert!(crate::autostart_isolated());
    }

    #[cfg(not(any(feature = "app-store", feature = "portable")))]
    #[test]
    fn startup_settings_adopt_the_os_registration_and_refresh_its_command() {
        use super::{plan_autostart_reconcile, AutostartReconcile};

        let enabled = plan_autostart_reconcile(false, true);
        assert_eq!(
            enabled,
            AutostartReconcile {
                persist: Some(true),
                ensure_enabled: true
            }
        );
        let disabled = plan_autostart_reconcile(true, false);
        assert_eq!(
            disabled,
            AutostartReconcile {
                persist: Some(false),
                ensure_enabled: false
            }
        );
        let unchanged_on = plan_autostart_reconcile(true, true);
        assert_eq!(
            unchanged_on,
            AutostartReconcile {
                persist: None,
                ensure_enabled: true
            }
        );
        let unchanged_off = plan_autostart_reconcile(false, false);
        assert_eq!(
            unchanged_off,
            AutostartReconcile {
                persist: None,
                ensure_enabled: false
            }
        );
    }
}
