use tauri::{AppHandle, Runtime, State};
use tauri_plugin_focus_service::{
    BackInterceptPayload, BackgroundReminderStatus, FocusDndPayload, FocusServiceExt,
    ForegroundTimerPayload, HapticPayload, ImmersiveModePayload, InstallLaunchResult,
    ScreenOnPayload, SystemBarsPayload, UpdateCheckResult,
};
#[cfg(mobile)]
use tauri_plugin_focus_service::{
    CheckUpdatePayload, CuePayload, DownloadUpdatePayload, ExternalUrlPayload,
};

use crate::db::Database;
use crate::models::{
    AccountState, AppSettings, AuthActionResult, AuthDeviceSession, FinishResult, FocusSession,
    HistoryPayload, HistoryQuery, InterruptReason, LoginAccountInput, PlatformInfo,
    RegisterAccountInput, ServerInfo, StatsPayload, StatsQuery, SyncResult, Tag, TimerPhase,
    TimerSnapshot, UpdateSessionInput,
};
use crate::sync::SyncManager;
use crate::timer::{now_epoch_ms, FocusEngine};
#[cfg(desktop)]
use crate::{desktop_runtime, updater_desktop};

fn err_str(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn sync_foreground_service<R: Runtime>(app: &AppHandle<R>, db: &Database, is_start: bool) {
    let Ok(settings) = db.get_settings() else {
        return;
    };
    let Ok(active_opt) = db.load_active_session() else {
        return;
    };
    let Some(active) = active_opt else {
        let _ = app.focus_service().stop_foreground_timer();
        let _ = app
            .focus_service()
            .set_keep_screen_on(ScreenOnPayload { enabled: false });
        let _ = app
            .focus_service()
            .set_focus_dnd(FocusDndPayload { enabled: false });
        return;
    };

    let tag_name = active.tag_id.as_deref().and_then(|tid| {
        db.list_tags()
            .ok()
            .and_then(|tags| tags.into_iter().find(|t| t.id == tid).map(|t| t.name))
    });

    let payload = ForegroundTimerPayload {
        started_at_ms: active.started_at_ms,
        planned_sec: active.planned_sec,
        grace_sec: active.grace_sec,
        paused_total_ms: active.paused_total_ms,
        paused_at_ms: active.paused_at_ms,
        tag_name,
        cue_mode: settings.cue_mode.as_str().to_string(),
        cue_fired: active.cue_fired,
    };

    if is_start {
        let _ = app.focus_service().ensure_notification_permission();
        let _ = app.focus_service().start_foreground_timer(payload);
    } else {
        let _ = app.focus_service().update_foreground_timer(payload);
    }
    let _ = app.focus_service().set_keep_screen_on(ScreenOnPayload {
        enabled: settings.keep_screen_on && active.paused_at_ms.is_none(),
    });
    // Keep session-scoped DND active across pausing and overtime flow until finish or settings toggle-off.
    // See ADR 2026-12-18-immersive-focus-mode-and-dnd.
    let _ = app.focus_service().set_focus_dnd(FocusDndPayload {
        enabled: settings.focus_mode_enabled && settings.focus_mode_dnd,
    });
}

#[tauri::command]
pub fn get_timer_snapshot<R: Runtime>(
    app: AppHandle<R>,
    db: State<'_, Database>,
) -> Result<TimerSnapshot, String> {
    let snap = FocusEngine::snapshot(&db, now_epoch_ms()).map_err(err_str)?;
    if snap.phase == TimerPhase::Idle {
        let _ = app
            .focus_service()
            .set_focus_dnd(FocusDndPayload { enabled: false });
    }
    if snap.cue_just_triggered {
        #[cfg(desktop)]
        desktop_runtime::handle_desktop_cue(&app, &db);
        #[cfg(mobile)]
        if let Ok(settings) = db.get_settings() {
            let _ = app.focus_service().trigger_cue(CuePayload {
                cue_mode: settings.cue_mode.as_str().to_string(),
            });
        }
    }
    Ok(snap)
}

#[tauri::command]
pub fn start_focus<R: Runtime>(
    app: AppHandle<R>,
    db: State<'_, Database>,
    planned_min: u32,
    tag_id: Option<String>,
) -> Result<TimerSnapshot, String> {
    let snap = FocusEngine::start(&db, planned_min, tag_id, now_epoch_ms()).map_err(err_str)?;
    sync_foreground_service(&app, &db, true);
    #[cfg(desktop)]
    desktop_runtime::sync_desktop_state(&app, &db);
    Ok(snap)
}

#[tauri::command]
pub fn start_count_up<R: Runtime>(
    app: AppHandle<R>,
    db: State<'_, Database>,
    tag_id: Option<String>,
) -> Result<TimerSnapshot, String> {
    let snap = FocusEngine::start_count_up(&db, tag_id, now_epoch_ms()).map_err(err_str)?;
    sync_foreground_service(&app, &db, true);
    #[cfg(desktop)]
    desktop_runtime::sync_desktop_state(&app, &db);
    Ok(snap)
}

#[tauri::command]
pub fn pause_focus<R: Runtime>(
    app: AppHandle<R>,
    db: State<'_, Database>,
) -> Result<TimerSnapshot, String> {
    let snap = FocusEngine::pause(&db, now_epoch_ms()).map_err(err_str)?;
    sync_foreground_service(&app, &db, false);
    #[cfg(desktop)]
    desktop_runtime::sync_desktop_state(&app, &db);
    Ok(snap)
}

#[tauri::command]
pub fn resume_focus<R: Runtime>(
    app: AppHandle<R>,
    db: State<'_, Database>,
) -> Result<TimerSnapshot, String> {
    let snap = FocusEngine::resume(&db, now_epoch_ms()).map_err(err_str)?;
    sync_foreground_service(&app, &db, false);
    #[cfg(desktop)]
    desktop_runtime::sync_desktop_state(&app, &db);
    Ok(snap)
}

#[tauri::command]
pub fn finish_focus<R: Runtime>(
    app: AppHandle<R>,
    db: State<'_, Database>,
    interrupt_reason_id: Option<String>,
    note: Option<String>,
) -> Result<FinishResult, String> {
    let res =
        FocusEngine::finish(&db, now_epoch_ms(), interrupt_reason_id, note).map_err(err_str)?;
    let _ = app.focus_service().stop_foreground_timer();
    let _ = app
        .focus_service()
        .set_keep_screen_on(ScreenOnPayload { enabled: false });
    let _ = app
        .focus_service()
        .set_focus_dnd(FocusDndPayload { enabled: false });
    #[cfg(desktop)]
    desktop_runtime::sync_desktop_state(&app, &db);
    Ok(res)
}

#[tauri::command]
pub fn update_active_tag<R: Runtime>(
    app: AppHandle<R>,
    db: State<'_, Database>,
    tag_id: Option<String>,
) -> Result<TimerSnapshot, String> {
    let snap = FocusEngine::update_active_tag(&db, tag_id, now_epoch_ms()).map_err(err_str)?;
    sync_foreground_service(&app, &db, false);
    #[cfg(desktop)]
    desktop_runtime::sync_desktop_state(&app, &db);
    Ok(snap)
}

#[tauri::command]
pub fn update_session_tag(
    db: State<'_, Database>,
    session_id: String,
    tag_id: Option<String>,
) -> Result<FocusSession, String> {
    db.update_session_tag(&session_id, tag_id.as_deref())
        .map_err(err_str)
}

#[tauri::command]
pub fn list_tags(db: State<'_, Database>) -> Result<Vec<Tag>, String> {
    db.list_tags().map_err(err_str)
}

#[tauri::command]
pub fn create_tag(
    db: State<'_, Database>,
    name: String,
    color_key: Option<String>,
) -> Result<Tag, String> {
    db.create_tag(&name, color_key.as_deref(), now_epoch_ms())
        .map_err(err_str)
}

#[tauri::command]
pub fn update_tag(
    db: State<'_, Database>,
    id: String,
    name: String,
    color_key: String,
) -> Result<Tag, String> {
    db.update_tag(&id, &name, &color_key).map_err(err_str)
}

#[tauri::command]
pub fn set_tag_archived(
    db: State<'_, Database>,
    id: String,
    archived: bool,
) -> Result<Tag, String> {
    db.set_tag_archived(&id, archived, now_epoch_ms())
        .map_err(err_str)
}

#[tauri::command]
pub fn reorder_tags(db: State<'_, Database>, ids: Vec<String>) -> Result<Vec<Tag>, String> {
    db.reorder_tags(&ids).map_err(err_str)
}

#[tauri::command]
pub fn delete_tag(db: State<'_, Database>, id: String) -> Result<(), String> {
    db.delete_tag(&id, now_epoch_ms()).map_err(err_str)
}

#[tauri::command]
pub fn list_interrupt_reasons(db: State<'_, Database>) -> Result<Vec<InterruptReason>, String> {
    db.list_interrupt_reasons().map_err(err_str)
}

#[tauri::command]
pub fn create_interrupt_reason(
    db: State<'_, Database>,
    name: String,
) -> Result<InterruptReason, String> {
    db.create_interrupt_reason(&name, now_epoch_ms())
        .map_err(err_str)
}

#[tauri::command]
pub fn update_interrupt_reason(
    db: State<'_, Database>,
    id: String,
    name: String,
) -> Result<InterruptReason, String> {
    db.update_interrupt_reason(&id, &name).map_err(err_str)
}

#[tauri::command]
pub fn set_interrupt_reason_archived(
    db: State<'_, Database>,
    id: String,
    archived: bool,
) -> Result<InterruptReason, String> {
    db.set_interrupt_reason_archived(&id, archived, now_epoch_ms())
        .map_err(err_str)
}

#[tauri::command]
pub fn reorder_interrupt_reasons(
    db: State<'_, Database>,
    ids: Vec<String>,
) -> Result<Vec<InterruptReason>, String> {
    db.reorder_interrupt_reasons(&ids).map_err(err_str)
}

#[tauri::command]
pub fn delete_interrupt_reason(db: State<'_, Database>, id: String) -> Result<(), String> {
    db.delete_interrupt_reason(&id, now_epoch_ms())
        .map_err(err_str)
}

#[tauri::command]
pub fn get_history(db: State<'_, Database>, query: HistoryQuery) -> Result<HistoryPayload, String> {
    db.get_history(&query).map_err(err_str)
}

#[tauri::command]
pub fn get_stats(db: State<'_, Database>, query: StatsQuery) -> Result<StatsPayload, String> {
    db.get_stats(&query).map_err(err_str)
}

#[tauri::command]
pub fn create_manual_session(
    db: State<'_, Database>,
    started_at_ms: i64,
    duration_min: u32,
    tag_id: Option<String>,
    note: Option<String>,
) -> Result<FocusSession, String> {
    db.create_manual_session(
        started_at_ms,
        duration_min,
        tag_id.as_deref(),
        note.as_deref(),
        now_epoch_ms(),
    )
    .map_err(err_str)
}

#[tauri::command]
pub fn update_session(
    db: State<'_, Database>,
    input: UpdateSessionInput,
) -> Result<FocusSession, String> {
    db.update_session(&input, now_epoch_ms()).map_err(err_str)
}

#[tauri::command]
pub fn restore_session(
    db: State<'_, Database>,
    session: FocusSession,
) -> Result<FocusSession, String> {
    db.restore_session(&session, now_epoch_ms())
        .map_err(err_str)
}

#[tauri::command]
pub fn delete_session(db: State<'_, Database>, session_id: String) -> Result<(), String> {
    db.delete_session(&session_id, now_epoch_ms())
        .map_err(err_str)
}

#[tauri::command]
pub fn get_settings(db: State<'_, Database>) -> Result<AppSettings, String> {
    db.get_settings().map_err(err_str)
}

#[tauri::command]
pub fn update_settings<R: Runtime>(
    app: AppHandle<R>,
    db: State<'_, Database>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let saved = db.save_settings(&settings).map_err(err_str)?;
    sync_foreground_service(&app, &db, false);
    #[cfg(desktop)]
    desktop_runtime::sync_desktop_state(&app, &db);
    Ok(saved)
}

#[tauri::command]
pub fn get_platform_info<R: Runtime>(app: AppHandle<R>) -> PlatformInfo {
    #[cfg(desktop)]
    {
        desktop_runtime::build_platform_info(updater_desktop::is_updater_enabled(&app))
    }
    #[cfg(mobile)]
    {
        let _ = app;
        PlatformInfo {
            platform: "android".to_string(),
            is_desktop: false,
            supports_tray: false,
            supports_always_on_top: false,
            supports_native_notification: false,
            supports_android_permissions: true,
            supports_updater: true,
        }
    }
}

#[tauri::command]
pub fn set_always_on_top<R: Runtime>(
    app: AppHandle<R>,
    db: State<'_, Database>,
    enabled: bool,
) -> Result<(), String> {
    #[cfg(desktop)]
    {
        let mut settings = db.get_settings().map_err(err_str)?;
        settings.always_on_top = enabled;
        db.save_settings(&settings).map_err(err_str)?;
        desktop_runtime::sync_desktop_state(&app, &db);
    }
    #[cfg(mobile)]
    {
        let _ = (&app, &db, enabled);
    }
    Ok(())
}

#[tauri::command]
pub fn hide_to_tray<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    #[cfg(desktop)]
    {
        use tauri::Manager;
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.hide();
        }
    }
    #[cfg(mobile)]
    let _ = app;
    Ok(())
}

#[tauri::command]
pub fn exit_app<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    #[cfg(desktop)]
    app.exit(0);
    #[cfg(mobile)]
    let _ = app;
    Ok(())
}

#[tauri::command]
pub fn get_background_reminder_status<R: Runtime>(
    app: AppHandle<R>,
) -> Result<BackgroundReminderStatus, String> {
    app.focus_service()
        .get_background_reminder_status()
        .map_err(err_str)
}

#[tauri::command]
pub fn request_ignore_battery_optimization<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    app.focus_service()
        .request_ignore_battery_optimization()
        .map_err(err_str)
}

#[tauri::command]
pub fn open_notification_settings<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    app.focus_service()
        .open_notification_settings()
        .map_err(err_str)
}

#[tauri::command]
pub fn perform_haptic<R: Runtime>(app: AppHandle<R>, kind: String) -> Result<(), String> {
    app.focus_service()
        .perform_haptic(HapticPayload { kind })
        .map_err(err_str)
}

#[tauri::command]
pub fn set_system_bars_theme<R: Runtime>(app: AppHandle<R>, is_dark: bool) -> Result<(), String> {
    app.focus_service()
        .set_system_bars_theme(SystemBarsPayload { is_dark })
        .map_err(err_str)
}

#[tauri::command]
pub fn set_back_intercept<R: Runtime>(app: AppHandle<R>, enabled: bool) -> Result<(), String> {
    app.focus_service()
        .set_back_intercept(BackInterceptPayload { enabled })
        .map_err(err_str)
}

#[tauri::command]
pub fn set_immersive_mode<R: Runtime>(app: AppHandle<R>, enabled: bool) -> Result<(), String> {
    app.focus_service()
        .set_immersive_mode(ImmersiveModePayload { enabled })
        .map_err(err_str)
}

#[tauri::command]
pub fn open_dnd_settings<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    app.focus_service().open_dnd_settings().map_err(err_str)
}

#[tauri::command]
pub async fn check_app_update<R: Runtime>(
    app: AppHandle<R>,
    manifest_url: String,
) -> Result<UpdateCheckResult, String> {
    #[cfg(desktop)]
    {
        let _ = manifest_url;
        updater_desktop::check_update(&app).await
    }
    #[cfg(mobile)]
    {
        app.focus_service()
            .check_app_update(CheckUpdatePayload { manifest_url })
            .map_err(err_str)
    }
}

#[tauri::command]
pub fn can_install_packages<R: Runtime>(app: AppHandle<R>) -> Result<bool, String> {
    app.focus_service()
        .can_install_packages()
        .map(|res| res.granted)
        .map_err(err_str)
}

#[tauri::command]
pub async fn download_and_install_update<R: Runtime>(
    app: AppHandle<R>,
    apk_url: String,
    sha256: String,
    size: Option<u64>,
) -> Result<InstallLaunchResult, String> {
    #[cfg(desktop)]
    {
        let _ = (apk_url, sha256, size);
        updater_desktop::download_and_install(&app).await
    }
    #[cfg(mobile)]
    {
        app.focus_service()
            .download_and_install_update(DownloadUpdatePayload {
                apk_url,
                sha256,
                size,
            })
            .map_err(err_str)
    }
}

#[tauri::command]
pub fn reopen_cached_installer<R: Runtime>(
    app: AppHandle<R>,
) -> Result<InstallLaunchResult, String> {
    #[cfg(desktop)]
    {
        updater_desktop::restart_to_apply(&app)
    }
    #[cfg(mobile)]
    {
        app.focus_service()
            .reopen_cached_installer()
            .map_err(err_str)
    }
}

#[tauri::command]
pub fn cancel_update_download<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    #[cfg(desktop)]
    {
        updater_desktop::cancel_download(&app);
        Ok(())
    }
    #[cfg(mobile)]
    {
        app.focus_service()
            .cancel_update_download()
            .map_err(err_str)
    }
}

#[tauri::command]
pub fn open_unknown_sources_settings<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    app.focus_service()
        .open_unknown_sources_settings()
        .map_err(err_str)
}

#[tauri::command]
pub fn open_external_url<R: Runtime>(app: AppHandle<R>, url: String) -> Result<(), String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_opener::OpenerExt;
        let validated = desktop_runtime::validate_external_url(&url)?;
        app.opener()
            .open_url(&validated, None::<&str>)
            .map_err(err_str)
    }
    #[cfg(mobile)]
    {
        app.focus_service()
            .open_external_url(ExternalUrlPayload { url })
            .map_err(err_str)
    }
}

#[tauri::command]
pub fn get_account_state(
    db: State<'_, Database>,
    sync: State<'_, SyncManager>,
) -> Result<AccountState, String> {
    sync.build_account_state(&db).map_err(err_str)
}

#[tauri::command]
pub async fn probe_sync_server(
    sync: State<'_, SyncManager>,
    server_url: String,
    allow_insecure_http: bool,
) -> Result<ServerInfo, String> {
    sync.probe_server(&server_url, allow_insecure_http)
        .await
        .map_err(err_str)
}

#[tauri::command]
pub async fn register_account(
    db: State<'_, Database>,
    sync: State<'_, SyncManager>,
    input: RegisterAccountInput,
) -> Result<AuthActionResult, String> {
    sync.register(&db, input).await.map_err(err_str)
}

#[tauri::command]
pub async fn login_account(
    db: State<'_, Database>,
    sync: State<'_, SyncManager>,
    input: LoginAccountInput,
) -> Result<AuthActionResult, String> {
    sync.login(&db, input).await.map_err(err_str)
}

#[tauri::command]
pub async fn sync_now(
    db: State<'_, Database>,
    sync: State<'_, SyncManager>,
) -> Result<SyncResult, String> {
    sync.sync_now(&db).await.map_err(err_str)
}

#[tauri::command]
pub async fn logout_account(
    db: State<'_, Database>,
    sync: State<'_, SyncManager>,
    clear_local_data: bool,
) -> Result<AccountState, String> {
    sync.logout(&db, clear_local_data).await.map_err(err_str)
}

#[tauri::command]
pub async fn change_account_password(
    db: State<'_, Database>,
    sync: State<'_, SyncManager>,
    current_password: String,
    new_password: String,
) -> Result<(), String> {
    sync.change_password(&db, &current_password, &new_password)
        .await
        .map_err(err_str)
}

#[tauri::command]
pub async fn list_account_sessions(
    db: State<'_, Database>,
    sync: State<'_, SyncManager>,
) -> Result<Vec<AuthDeviceSession>, String> {
    sync.list_sessions(&db).await.map_err(err_str)
}

#[tauri::command]
pub async fn revoke_account_session(
    db: State<'_, Database>,
    sync: State<'_, SyncManager>,
    session_id: String,
) -> Result<(), String> {
    sync.revoke_session(&db, &session_id).await.map_err(err_str)
}

#[tauri::command]
pub async fn delete_account(
    db: State<'_, Database>,
    sync: State<'_, SyncManager>,
    password: String,
    clear_local_data: bool,
) -> Result<AccountState, String> {
    sync.delete_account(&db, &password, clear_local_data)
        .await
        .map_err(err_str)
}
