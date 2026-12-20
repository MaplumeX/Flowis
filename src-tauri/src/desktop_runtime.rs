use std::sync::Mutex;
use std::time::Duration;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Emitter, Manager, Runtime, Theme, WindowEvent};
use tauri_plugin_notification::NotificationExt;
use url::Url;

use crate::db::Database;
use crate::models::{CueMode, PlatformInfo, ThemeMode, TimerMode, TimerPhase, TimerSnapshot};
use crate::timer::{now_epoch_ms, FocusEngine, MIN_SAVABLE_FOCUS_SEC};

pub const TRAY_ID: &str = "flowis-main-tray";

const MENU_SHOW_ID: &str = "tray_show";
const MENU_PRIMARY_ID: &str = "tray_primary";
const MENU_FINISH_ID: &str = "tray_finish";
const MENU_PIN_ID: &str = "tray_pin";
const MENU_QUIT_ID: &str = "tray_quit";

#[derive(Debug, Clone, PartialEq, Eq)]
struct MenuSignature {
    phase: TimerPhase,
    always_on_top: bool,
    last_duration_min: u32,
}

#[derive(Default)]
pub struct DesktopRuntimeState {
    ticker_handle: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    last_menu: Mutex<Option<MenuSignature>>,
}

pub fn current_platform_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

pub fn build_platform_info(supports_updater: bool) -> PlatformInfo {
    PlatformInfo {
        platform: current_platform_name().to_string(),
        is_desktop: true,
        supports_tray: true,
        supports_always_on_top: true,
        supports_native_notification: true,
        supports_android_permissions: false,
        supports_updater,
    }
}

pub fn validate_external_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let parsed = Url::parse(trimmed).map_err(|_| "无效的链接地址".to_string())?;
    match parsed.scheme() {
        "https" | "http" => {
            if parsed.host_str().is_none() {
                return Err("链接缺少主机名".to_string());
            }
            Ok(parsed.to_string())
        }
        _ => Err("仅支持打开 http:// 或 https:// 链接".to_string()),
    }
}

pub fn format_clock(total_sec: u64) -> String {
    let hours = total_sec / 3600;
    let minutes = (total_sec % 3600) / 60;
    let seconds = total_sec % 60;
    if hours > 0 {
        format!("{hours}:{minutes:02}:{seconds:02}")
    } else {
        format!("{minutes:02}:{seconds:02}")
    }
}

pub fn format_tray_status(snap: &TimerSnapshot) -> (String, String, Option<String>) {
    match snap.phase {
        TimerPhase::Idle => (
            "Flowis · 空闲".to_string(),
            "Flowis".to_string(),
            Some(String::new()),
        ),
        TimerPhase::Focusing => {
            let clock = if snap.timer_mode == TimerMode::CountUp {
                format_clock(snap.elapsed_focus_sec)
            } else {
                format_clock(snap.remaining_sec)
            };
            let prefix = if snap.timer_mode == TimerMode::CountUp {
                "正计时"
            } else {
                "剩余"
            };
            (
                format!("Flowis · {prefix} {clock}"),
                format!("{clock} · Flowis"),
                Some(clock),
            )
        }
        TimerPhase::GraceOvertime => (
            "Flowis · 缓冲中".to_string(),
            "00:00 · Flowis".to_string(),
            Some("00:00".to_string()),
        ),
        TimerPhase::Overtime => {
            let clock = format_clock(snap.overtime_sec);
            (
                format!("Flowis · 心流 +{clock}"),
                format!("+{clock} · Flowis"),
                Some(format!("+{clock}")),
            )
        }
        TimerPhase::Paused => (
            "Flowis · 已暂停".to_string(),
            "已暂停 · Flowis".to_string(),
            Some("已暂停".to_string()),
        ),
    }
}

pub fn show_and_focus_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn build_tray_menu<R: Runtime>(
    app: &AppHandle<R>,
    phase: &TimerPhase,
    always_on_top: bool,
    last_duration_min: u32,
) -> tauri::Result<Menu<R>> {
    let show_item = MenuItem::with_id(app, MENU_SHOW_ID, "显示 Flowis", true, None::<&str>)?;
    let primary_label = match phase {
        TimerPhase::Idle => format!("开始专注（{last_duration_min} 分钟）"),
        TimerPhase::Paused => "继续专注".to_string(),
        TimerPhase::Focusing | TimerPhase::GraceOvertime | TimerPhase::Overtime => {
            "暂停专注".to_string()
        }
    };
    let primary_item = MenuItem::with_id(app, MENU_PRIMARY_ID, primary_label, true, None::<&str>)?;
    let can_finish = *phase != TimerPhase::Idle;
    let finish_item = MenuItem::with_id(app, MENU_FINISH_ID, "结束专注", can_finish, None::<&str>)?;
    let pin_item = CheckMenuItem::with_id(
        app,
        MENU_PIN_ID,
        "置顶窗口",
        true,
        always_on_top,
        None::<&str>,
    )?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT_ID, "退出 Flowis", true, None::<&str>)?;

    Menu::with_items(
        app,
        &[
            &show_item,
            &sep1,
            &primary_item,
            &finish_item,
            &pin_item,
            &sep2,
            &quit_item,
        ],
    )
}

// Unified cue hook shared by command snapshots and the 1s active-session ticker so
// completion triggers once per session even while minimized to the tray.
// See ADR 2026-12-20-desktop-client-runtime-and-release-pipeline.
pub fn handle_desktop_cue<R: Runtime>(app: &AppHandle<R>, db: &Database) {
    let Ok(settings) = db.get_settings() else {
        return;
    };
    if settings.cue_mode == CueMode::Silent {
        return;
    }
    let _ = app
        .notification()
        .builder()
        .title("Flowis")
        .body("计划专注时间已到，已无缝进入心流延续")
        .show();
    if settings.cue_mode == CueMode::SoundVibrate {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.emit("flowis:cue-triggered", ());
        } else {
            let _ = app.emit("flowis:cue-triggered", ());
        }
    }
}

fn apply_visual_status<R: Runtime>(app: &AppHandle<R>, db: &Database, snap: &TimerSnapshot) {
    let (tooltip, window_title, macos_title) = format_tray_status(snap);
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_tooltip(Some(tooltip.as_str()));
        #[cfg(target_os = "macos")]
        if let Some(title) = macos_title.as_deref() {
            let _ = tray.set_title(Some(title));
        }
        #[cfg(not(target_os = "macos"))]
        let _ = macos_title;

        if let Ok(settings) = db.get_settings() {
            let next_sig = MenuSignature {
                phase: snap.phase.clone(),
                always_on_top: settings.always_on_top,
                last_duration_min: settings.last_duration_min,
            };
            let should_rebuild = app
                .state::<DesktopRuntimeState>()
                .last_menu
                .lock()
                .map(|mut guard| {
                    if guard.as_ref() == Some(&next_sig) {
                        false
                    } else {
                        *guard = Some(next_sig.clone());
                        true
                    }
                })
                .unwrap_or(false);
            if should_rebuild {
                if let Ok(menu) = build_tray_menu(
                    app,
                    &snap.phase,
                    settings.always_on_top,
                    settings.last_duration_min,
                ) {
                    let _ = tray.set_menu(Some(menu));
                }
            }
        }
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_title(&window_title);
    }
}

pub fn apply_always_on_top<R: Runtime>(app: &AppHandle<R>, enabled: bool) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_always_on_top(enabled);
    }
}

fn stop_ticker<R: Runtime>(app: &AppHandle<R>) {
    if let Ok(mut guard) = app.state::<DesktopRuntimeState>().ticker_handle.lock() {
        if let Some(handle) = guard.take() {
            handle.abort();
        }
    }
}

fn ensure_ticker_running<R: Runtime>(app: &AppHandle<R>) {
    let state = app.state::<DesktopRuntimeState>();
    let Ok(mut guard) = state.ticker_handle.lock() else {
        return;
    };
    if guard.as_ref().is_some_and(|h| !h.inner().is_finished()) {
        return;
    }
    let handle_app = app.clone();
    let task = tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(1)).await;
            let db = handle_app.state::<Database>();
            let Ok(snap) = FocusEngine::snapshot(&db, now_epoch_ms()) else {
                continue;
            };
            if snap.cue_just_triggered {
                handle_desktop_cue(&handle_app, &db);
            }
            apply_visual_status(&handle_app, &db, &snap);
            if snap.phase == TimerPhase::Idle {
                break;
            }
        }
        if let Ok(mut ticker) = handle_app
            .state::<DesktopRuntimeState>()
            .ticker_handle
            .lock()
        {
            *ticker = None;
        }
    });
    *guard = Some(task);
}

pub fn sync_desktop_state<R: Runtime>(app: &AppHandle<R>, db: &Database) {
    if let Ok(settings) = db.get_settings() {
        apply_always_on_top(app, settings.always_on_top);
    }
    let Ok(snap) = FocusEngine::snapshot(db, now_epoch_ms()) else {
        return;
    };
    if snap.cue_just_triggered {
        handle_desktop_cue(app, db);
    }
    apply_visual_status(app, db, &snap);
    if snap.phase == TimerPhase::Idle {
        stop_ticker(app);
    } else {
        ensure_ticker_running(app);
    }
}

fn handle_tray_menu_event<R: Runtime>(app: &AppHandle<R>, id: &str) {
    let db = app.state::<Database>();
    match id {
        MENU_SHOW_ID => show_and_focus_main(app),
        MENU_PRIMARY_ID => {
            let Ok(snap) = FocusEngine::snapshot(&db, now_epoch_ms()) else {
                return;
            };
            let result = match snap.phase {
                TimerPhase::Idle => {
                    let duration = db.get_settings().map(|s| s.last_duration_min).unwrap_or(25);
                    FocusEngine::start(&db, duration, None, now_epoch_ms())
                }
                TimerPhase::Paused => FocusEngine::resume(&db, now_epoch_ms()),
                TimerPhase::Focusing | TimerPhase::GraceOvertime | TimerPhase::Overtime => {
                    FocusEngine::pause(&db, now_epoch_ms())
                }
            };
            if result.is_ok() {
                sync_desktop_state(app, &db);
                let _ = app.emit("flowis:timer-updated", ());
            }
        }
        MENU_FINISH_ID => {
            let Ok(snap) = FocusEngine::snapshot(&db, now_epoch_ms()) else {
                return;
            };
            if snap.phase == TimerPhase::Idle {
                return;
            }
            let effective_phase = snap.paused_from_phase.as_ref().unwrap_or(&snap.phase);
            let safe_direct_finish = *effective_phase == TimerPhase::GraceOvertime
                || *effective_phase == TimerPhase::Overtime
                || (snap.timer_mode == TimerMode::CountUp
                    && snap.elapsed_focus_sec >= MIN_SAVABLE_FOCUS_SEC);
            if safe_direct_finish {
                if FocusEngine::finish(&db, now_epoch_ms(), None, None).is_ok() {
                    sync_desktop_state(app, &db);
                    let _ = app.emit("flowis:timer-updated", ());
                }
            } else {
                // Early exits and < 60s sessions always route through FinishConfirmSheet.
                // See ADR 2026-12-20-desktop-client-runtime-and-release-pipeline.
                show_and_focus_main(app);
                let _ = app.emit("flowis:tray-request-finish", ());
            }
        }
        MENU_PIN_ID => {
            if let Ok(mut settings) = db.get_settings() {
                settings.always_on_top = !settings.always_on_top;
                if db.save_settings(&settings).is_ok() {
                    sync_desktop_state(app, &db);
                    let _ = app.emit("flowis:settings-updated", ());
                }
            }
        }
        MENU_QUIT_ID => {
            app.exit(0);
        }
        _ => {}
    }
}

pub fn setup_desktop_runtime(app: &App) -> tauri::Result<()> {
    app.manage(DesktopRuntimeState::default());

    let app_handle = app.handle().clone();
    let db = app.state::<Database>();
    let settings = db.get_settings().unwrap_or_default();
    let snap = FocusEngine::snapshot(&db, now_epoch_ms()).ok();

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_always_on_top(settings.always_on_top);
        let initial_theme = match settings.theme_mode {
            ThemeMode::Light => Some(Theme::Light),
            ThemeMode::Dark => Some(Theme::Dark),
            ThemeMode::System => None,
        };
        let _ = window.set_theme(initial_theme);

        let win_app = app_handle.clone();
        let win_clone = window.clone();
        window.on_window_event(move |event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let db = win_app.state::<Database>();
                let close_to_tray = db.get_settings().map(|s| s.close_to_tray).unwrap_or(true);
                if cfg!(target_os = "macos") || close_to_tray {
                    api.prevent_close();
                    let _ = win_clone.hide();
                    return;
                }
                let has_active = db.load_active_session().ok().flatten().is_some();
                if has_active {
                    api.prevent_close();
                    show_and_focus_main(&win_app);
                    let _ = win_clone.emit("flowis:close-while-focusing", ());
                } else {
                    win_app.exit(0);
                }
            }
        });
    }

    let initial_phase = snap
        .as_ref()
        .map(|s| s.phase.clone())
        .unwrap_or(TimerPhase::Idle);
    let menu = build_tray_menu(
        &app_handle,
        &initial_phase,
        settings.always_on_top,
        settings.last_duration_min,
    )?;

    if let Ok(mut guard) = app.state::<DesktopRuntimeState>().last_menu.lock() {
        *guard = Some(MenuSignature {
            phase: initial_phase,
            always_on_top: settings.always_on_top,
            last_duration_min: settings.last_duration_min,
        });
    }

    let icon = app
        .default_window_icon()
        .cloned()
        .unwrap_or_else(|| tauri::include_image!("icons/32x32.png"));

    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("Flowis · 空闲")
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(window) = app.get_webview_window("main") {
                    let visible = window.is_visible().unwrap_or(false);
                    let focused = window.is_focused().unwrap_or(false);
                    if visible && focused {
                        let _ = window.hide();
                    } else {
                        show_and_focus_main(app);
                    }
                }
            }
        })
        .on_menu_event(|app, event| {
            handle_tray_menu_event(app, event.id().as_ref());
        })
        .build(app)?;

    if let Some(s) = snap.as_ref() {
        apply_visual_status(&app_handle, &db, s);
        if s.phase != TimerPhase::Idle {
            ensure_ticker_running(&app_handle);
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_snapshot(phase: TimerPhase) -> TimerSnapshot {
        TimerSnapshot {
            phase,
            timer_mode: TimerMode::Countdown,
            session_id: Some("s1".to_string()),
            tag_id: None,
            started_at_ms: Some(1000),
            planned_sec: 1500,
            grace_sec: 30,
            elapsed_focus_sec: 300,
            remaining_sec: 1200,
            overtime_sec: 0,
            paused_sec: 0,
            paused_from_phase: None,
            cue_just_triggered: false,
        }
    }

    #[test]
    fn format_tray_status_covers_all_phases_and_hours() {
        let idle = sample_snapshot(TimerPhase::Idle);
        assert_eq!(
            format_tray_status(&idle),
            (
                "Flowis · 空闲".to_string(),
                "Flowis".to_string(),
                Some(String::new())
            )
        );

        let focusing = sample_snapshot(TimerPhase::Focusing);
        assert_eq!(
            format_tray_status(&focusing),
            (
                "Flowis · 剩余 20:00".to_string(),
                "20:00 · Flowis".to_string(),
                Some("20:00".to_string())
            )
        );

        let mut long_focus = sample_snapshot(TimerPhase::Focusing);
        long_focus.remaining_sec = 3725;
        assert_eq!(
            format_tray_status(&long_focus),
            (
                "Flowis · 剩余 1:02:05".to_string(),
                "1:02:05 · Flowis".to_string(),
                Some("1:02:05".to_string())
            )
        );

        let grace = sample_snapshot(TimerPhase::GraceOvertime);
        assert_eq!(
            format_tray_status(&grace),
            (
                "Flowis · 缓冲中".to_string(),
                "00:00 · Flowis".to_string(),
                Some("00:00".to_string())
            )
        );

        let mut overtime = sample_snapshot(TimerPhase::Overtime);
        overtime.overtime_sec = 125;
        assert_eq!(
            format_tray_status(&overtime),
            (
                "Flowis · 心流 +02:05".to_string(),
                "+02:05 · Flowis".to_string(),
                Some("+02:05".to_string())
            )
        );

        let paused = sample_snapshot(TimerPhase::Paused);
        assert_eq!(
            format_tray_status(&paused),
            (
                "Flowis · 已暂停".to_string(),
                "已暂停 · Flowis".to_string(),
                Some("已暂停".to_string())
            )
        );

        let mut count_up = sample_snapshot(TimerPhase::Focusing);
        count_up.timer_mode = TimerMode::CountUp;
        count_up.elapsed_focus_sec = 90;
        count_up.remaining_sec = 0;
        assert_eq!(
            format_tray_status(&count_up),
            (
                "Flowis · 正计时 01:30".to_string(),
                "01:30 · Flowis".to_string(),
                Some("01:30".to_string())
            )
        );
    }

    #[test]
    fn validate_external_url_allows_only_http_and_https() {
        assert_eq!(
            validate_external_url(" https://github.com/MaplumeX/Flowis ").unwrap(),
            "https://github.com/MaplumeX/Flowis"
        );
        assert!(validate_external_url("http://127.0.0.1:8080").is_ok());
        assert!(validate_external_url("file:///etc/passwd").is_err());
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("not-a-url").is_err());
    }
}
