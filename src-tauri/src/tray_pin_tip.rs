//! First-run balloon pointing at the tray overflow (^).
//! Shown once, ~1.5s after the tray icon exists. Windows hides new icons there.

use crate::settings_manager::SettingsManager;
use crate::windows_notification_area::{
    cursor_rect, get_taskbar_edge, open_icon_settings, try_get_notification_area_rect, PhysicalRect,
    TaskbarEdge,
};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, Position, Size};

const WINDOW_LABEL: &str = "tray_pin_tip";
/// Logical card width (must match TrayPinTipWindow.tsx).
const CARD_WIDTH: f64 = 340.0;
/// Transparent bleed around the card for CSS box-shadow (must match SHADOW_PAD in TrayPinTipWindow.tsx).
const SHADOW_PAD: f64 = 44.0;
/// Speech-bubble tail pointing at the tray.
const TAIL: f64 = 10.0;
/// Estimated logical height of the card body before the webview measures.
const EST_CARD_HEIGHT: f64 = 336.0;

static PENDING_SHOW: AtomicBool = AtomicBool::new(false);
static FOCUS_REQUESTED: AtomicBool = AtomicBool::new(false);
static LAST_EDGE: Mutex<TaskbarEdge> = Mutex::new(TaskbarEdge::Bottom);

#[derive(Clone, Serialize)]
struct TrayPinTipShow {
    edge: TaskbarEdge,
}

fn present(win: &tauri::WebviewWindow, request_focus: bool) -> Result<(), String> {
    if request_focus {
        win.show().map_err(|e| e.to_string())?;
        return win.set_focus().map_err(|e| e.to_string());
    }
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWNOACTIVATE};
        let hwnd_raw = win.hwnd().map_err(|e| e.to_string())?.0 as isize;
        // Tao's show() uses SW_SHOW after creation, even with WS_EX_NOACTIVATE.
        // Keep automatic guidance passive through every show/size-report path.
        win.run_on_main_thread(move || unsafe {
            let _ = ShowWindow(HWND(hwnd_raw as _), SW_SHOWNOACTIVATE);
        })
        .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        win.show().map_err(|e| e.to_string())
    }
}

async fn show_pin_tip(app: &AppHandle, request_focus: bool) -> Result<(), String> {
    FOCUS_REQUESTED.store(request_focus, Ordering::SeqCst);
    if let Some(win) = app.get_webview_window(WINDOW_LABEL) {
        win.set_focusable(request_focus).map_err(|e| e.to_string())?;
        let (anchor, edge) = resolve_anchor_and_edge(app);
        if let Ok(mut lock) = LAST_EDGE.lock() {
            *lock = edge;
        }

        let est_w = CARD_WIDTH + 2.0 * SHADOW_PAD + TAIL;
        let est_h = EST_CARD_HEIGHT + 2.0 * SHADOW_PAD + TAIL;

        apply_geometry(&win, &anchor, edge, est_w, est_h);
        PENDING_SHOW.store(false, Ordering::SeqCst);
        present(&win, request_focus)?;
        let _ = app.emit("tray-pin-tip-show", TrayPinTipShow { edge });
        return Ok(());
    }

    let (anchor, edge) = resolve_anchor_and_edge(app);
    if let Ok(mut lock) = LAST_EDGE.lock() {
        *lock = edge;
    }

    let est_w = CARD_WIDTH + 2.0 * SHADOW_PAD + TAIL;
    let est_h = EST_CARD_HEIGHT + 2.0 * SHADOW_PAD + TAIL;

    let webview_create_guard = crate::WEBVIEW_CREATE_LOCK
        .lock()
        .map_err(|_| "WebView creation lock poisoned".to_string())?;
    let result = crate::apply_test_webview2_args(tauri::WebviewWindowBuilder::new(
        app,
        WINDOW_LABEL,
        tauri::WebviewUrl::App("index.html?window=tray_pin_tip".into()),
    ))
    .title("CyberPaste")
    .inner_size(est_w, est_h)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    // Automatic guidance behaves like a notification. Only an explicit
    // request may activate it for keyboard navigation.
    .focusable(request_focus)
    .focused(false)
    .visible(false)
    .build();
    drop(webview_create_guard);
    let win = result.map_err(|e| format!("Failed to create tray pin tip: {e}"))?;

    crate::disable_window_transitions(&win);
    crate::suppress_window_border(&win);

    apply_geometry(&win, &anchor, edge, est_w, est_h);
    PENDING_SHOW.store(true, Ordering::SeqCst);
    present(&win, request_focus)?;
    let _ = app.emit("tray-pin-tip-show", TrayPinTipShow { edge });

    let app_retry = app.clone();
    tauri::async_runtime::spawn(async move {
        for delay_ms in [150u64, 400, 800] {
            tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
            if !PENDING_SHOW.load(Ordering::SeqCst) {
                break;
            }
            if let Some(w) = app_retry.get_webview_window(WINDOW_LABEL) {
                let _ = present(&w, request_focus);
            } else {
                break;
            }
        }
    });

    Ok(())
}

pub async fn show_if_needed(app: AppHandle) -> Result<(), String> {
    let manager = app.state::<Arc<SettingsManager>>();
    let settings = manager.get();
    if !settings.onboarding_completed
        || settings.has_seen_tray_pin_tip
        || app.get_webview_window("onboarding").is_some()
    {
        return Ok(());
    }
    show_pin_tip(&app, false).await
}

#[tauri::command]
pub async fn show_tray_pin_tip(app: AppHandle) -> Result<(), String> {
    show_pin_tip(&app, true).await
}

fn resolve_anchor_and_edge(app: &AppHandle) -> (PhysicalRect, TaskbarEdge) {
    let mut anchor = tray_icon_rect(app)
        .or_else(try_get_notification_area_rect)
        .unwrap_or_else(cursor_rect);
    if !anchor_is_valid(&anchor) {
        anchor = cursor_rect();
    }
    let edge = get_taskbar_edge(anchor);
    (anchor, edge)
}

fn anchor_is_valid(r: &PhysicalRect) -> bool {
    r.width > 0 && r.height > 0
}

fn tray_icon_rect(app: &AppHandle) -> Option<PhysicalRect> {
    let tray = app.tray_by_id("main")?;
    let rect = tray.rect().ok().flatten()?;
    match (rect.position, rect.size) {
        (Position::Physical(p), Size::Physical(s)) if s.width > 0 && s.height > 0 => {
            Some(PhysicalRect {
                x: p.x,
                y: p.y,
                width: s.width as i32,
                height: s.height as i32,
            })
        }
        (Position::Logical(p), Size::Logical(s)) if s.width > 0.0 && s.height > 0.0 => {
            Some(PhysicalRect {
                x: p.x.round() as i32,
                y: p.y.round() as i32,
                width: s.width.round() as i32,
                height: s.height.round() as i32,
            })
        }
        _ => None,
    }
}

fn apply_geometry(
    win: &tauri::WebviewWindow,
    anchor: &PhysicalRect,
    edge: TaskbarEdge,
    logical_w: f64,
    logical_h: f64,
) {
    let scale = win.scale_factor().unwrap_or(1.0);
    let width_px = (logical_w * scale).round() as i32;
    let height_px = (logical_h * scale).round() as i32;
    let gap = (6.0 * scale).round() as i32;
    let shadow = (SHADOW_PAD * scale).round() as i32;

    let (ax, ay) = anchor.center();
    let (mut left, mut top) = match edge {
        TaskbarEdge::Top => (
            ax - width_px / 2,
            anchor.y + anchor.height + gap - shadow,
        ),
        TaskbarEdge::Left => (
            anchor.x + anchor.width + gap - shadow,
            ay - height_px / 2,
        ),
        TaskbarEdge::Right => (
            anchor.x - width_px - gap + shadow,
            ay - height_px / 2,
        ),
        TaskbarEdge::Bottom => (
            ax - width_px / 2,
            anchor.y - height_px - gap + shadow,
        ),
    };

    let monitor = win
        .available_monitors()
        .unwrap_or_default()
        .into_iter()
        .find(|m| {
            let pos = m.position();
            let size = m.size();
            ax >= pos.x
                && ax < pos.x + size.width as i32
                && ay >= pos.y
                && ay < pos.y + size.height as i32
        })
        .or_else(|| win.primary_monitor().ok().flatten());

    if let Some(monitor) = monitor {
        let work = monitor.work_area();
        let min_x = work.position.x + 8;
        let min_y = work.position.y + 8;
        let max_x = work.position.x + work.size.width as i32 - width_px - 8;
        let max_y = work.position.y + work.size.height as i32 - height_px - 8;
        if max_x >= min_x {
            left = left.clamp(min_x, max_x);
        } else {
            left = work.position.x + (work.size.width as i32 - width_px) / 2;
        }
        if max_y >= min_y {
            top = top.clamp(min_y, max_y);
        } else {
            top = work.position.y + (work.size.height as i32 - height_px) / 2;
        }
    }

    let _ = win.set_size(tauri::Size::Physical(tauri::PhysicalSize {
        width: width_px.max(1) as u32,
        height: height_px.max(1) as u32,
    }));
    let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
        x: left,
        y: top,
    }));
}

#[tauri::command]
pub fn open_tray_icon_settings() {
    open_icon_settings();
}

#[tauri::command]
pub fn get_tray_pin_tip_edge() -> String {
    LAST_EDGE
        .lock()
        .map(|e| format!("{e:?}").to_lowercase())
        .unwrap_or_else(|_| "bottom".into())
}

/// The window keeps 44 px of transparent bleed for the card shadow. Windows
/// hit-tests the whole window, so the bleed would block the tray icons below
/// the card. Watch the cursor while the tip is visible: inside the card the
/// tip takes the mouse, outside clicks pass through to the windows below.
#[cfg(target_os = "windows")]
fn start_tray_pin_tip_hover_watch(app: &AppHandle, win: &tauri::WebviewWindow) {
    use std::sync::atomic::{AtomicU64, Ordering};
    use windows::Win32::Foundation::{HWND, POINT, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetCursorPos, GetWindowRect, IsWindow, IsWindowVisible,
    };
    static PIN_TIP_HOVER_GEN: AtomicU64 = AtomicU64::new(0);
    let Ok(hwnd) = win.hwnd() else { return };
    let hwnd_raw = hwnd.0 as isize;
    let pad = (44.0 * win.scale_factor().unwrap_or(1.0)).round() as i32;
    let generation = PIN_TIP_HOVER_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let _ = win.set_ignore_cursor_events(true);
    let app = app.clone();
    std::thread::spawn(move || {
        let mut interactive = false;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(60));
            if PIN_TIP_HOVER_GEN.load(Ordering::SeqCst) != generation {
                break;
            }
            let hwnd = HWND(hwnd_raw as _);
            let inside = unsafe {
                if !IsWindow(Some(hwnd)).as_bool() {
                    break;
                }
                if !IsWindowVisible(hwnd).as_bool() {
                    continue;
                }
                let mut rect = RECT::default();
                let mut pt = POINT::default();
                if GetWindowRect(hwnd, &mut rect).is_err() || GetCursorPos(&mut pt).is_err() {
                    continue;
                }
                pt.x >= rect.left + pad
                    && pt.x <= rect.right - pad
                    && pt.y >= rect.top + pad
                    && pt.y <= rect.bottom - pad
            };
            if inside == interactive {
                continue;
            }
            interactive = inside;
            if let Some(tip) = app.get_webview_window("tray_pin_tip") {
                let _ = tip.set_ignore_cursor_events(!inside);
            }
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn start_tray_pin_tip_hover_watch(_app: &AppHandle, _win: &tauri::WebviewWindow) {}

#[tauri::command]
pub async fn tray_pin_tip_ready(app: AppHandle, width: f64, height: f64) -> Result<(), String> {
    let Some(win) = app.get_webview_window(WINDOW_LABEL) else {
        return Ok(());
    };
    let (anchor, edge) = resolve_anchor_and_edge(&app);
    apply_geometry(&win, &anchor, edge, width, height);
    PENDING_SHOW.store(false, Ordering::SeqCst);
    start_tray_pin_tip_hover_watch(&app, &win);
    present(&win, FOCUS_REQUESTED.load(Ordering::SeqCst))?;
    let _ = app.emit("tray-pin-tip-show", TrayPinTipShow { edge });
    Ok(())
}

#[tauri::command]
pub async fn dismiss_tray_pin_tip(app: AppHandle, mark_seen: bool) -> Result<(), String> {
    PENDING_SHOW.store(false, Ordering::SeqCst);
    if mark_seen {
        mark_tray_pin_tip_seen(&app);
    }
    if let Some(win) = app.get_webview_window(WINDOW_LABEL) {
        // Native passive presentation intentionally bypasses Tao's visibility
        // cache. Destroy directly rather than relying on a cached hide state.
        win.destroy().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn mark_tray_pin_tip_seen(app: &AppHandle) {
    let manager = app.state::<Arc<SettingsManager>>();
    let mut settings = manager.get();
    if settings.has_seen_tray_pin_tip {
        return;
    }
    settings.has_seen_tray_pin_tip = true;
    if let Err(e) = manager.save(settings) {
        log::warn!("tray.pin-tip.save: {e}");
        return;
    }
    crate::settings_manager::emit_changed(app);
}
