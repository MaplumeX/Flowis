use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_focus_service::{InstallLaunchResult, UpdateCheckResult};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex as AsyncMutex;
use url::Url;

pub const DESKTOP_UPDATER_ENDPOINT: &str =
    "https://github.com/MaplumeX/Flowis/releases/latest/download/desktop-latest.json";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopUpdateProgress {
    phase: &'static str,
    downloaded_bytes: u64,
    total_bytes: i64,
}

pub struct DesktopUpdaterState {
    enabled: bool,
    pending_update: AsyncMutex<Option<Update>>,
    cancelled: Arc<AtomicBool>,
    ready_to_restart: AtomicBool,
}

impl DesktopUpdaterState {
    pub fn new(enabled: bool) -> Self {
        Self {
            enabled,
            pending_update: AsyncMutex::new(None),
            cancelled: Arc::new(AtomicBool::new(false)),
            ready_to_restart: AtomicBool::new(false),
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled
    }
}

pub fn resolve_updater_pubkey<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    let updater_cfg = app.config().plugins.0.get("updater")?;
    let pubkey = updater_cfg.get("pubkey")?.as_str()?.trim();
    if pubkey.is_empty() || pubkey.contains(char::is_whitespace) {
        return None;
    }
    Some(pubkey.to_string())
}

// Only register tauri-plugin-updater when plugins.updater supplies a real minisign pubkey
// (injected via CI --config during formal releases) so unsigned local builds start cleanly
// and degrade to supported: false.
// See ADR 2026-12-20-desktop-client-runtime-and-release-pipeline.
pub fn setup_desktop_updater<R: Runtime>(app: &AppHandle<R>) {
    let Some(pubkey) = resolve_updater_pubkey(app) else {
        app.manage(DesktopUpdaterState::new(false));
        return;
    };

    let plugin = tauri_plugin_updater::Builder::new().pubkey(pubkey).build();
    let enabled = app.plugin(plugin).is_ok();
    app.manage(DesktopUpdaterState::new(enabled));
}

pub fn is_updater_enabled<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.try_state::<DesktopUpdaterState>()
        .map(|s| s.is_enabled())
        .unwrap_or(false)
}

fn build_updater<R: Runtime>(app: &AppHandle<R>) -> Result<tauri_plugin_updater::Updater, String> {
    let has_configured_endpoints = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|v| v.get("endpoints"))
        .and_then(|v| v.as_array())
        .is_some_and(|arr| !arr.is_empty());

    let mut builder = app.updater_builder();
    if !has_configured_endpoints {
        let url =
            Url::parse(DESKTOP_UPDATER_ENDPOINT).map_err(|e| format!("无效的更新清单地址: {e}"))?;
        builder = builder
            .endpoints(vec![url])
            .map_err(|e| format!("配置更新端点失败: {e}"))?;
    }
    builder
        .build()
        .map_err(|e| format!("初始化更新器失败: {e}"))
}

fn unsupported_check_result() -> UpdateCheckResult {
    UpdateCheckResult {
        supported: false,
        latest_version: None,
        pub_date: None,
        notes: None,
        apk_url: None,
        sha256: None,
        size: None,
        release_page_url: None,
    }
}

pub async fn check_update<R: Runtime>(app: &AppHandle<R>) -> Result<UpdateCheckResult, String> {
    let state = app.state::<DesktopUpdaterState>();
    if !state.is_enabled() {
        return Ok(unsupported_check_result());
    }

    let updater = build_updater(app)?;
    let update_opt = updater
        .check()
        .await
        .map_err(|e| format!("检查更新失败: {e}"))?;

    let Some(update) = update_opt else {
        *state.pending_update.lock().await = None;
        return Ok(UpdateCheckResult {
            supported: true,
            latest_version: None,
            pub_date: None,
            notes: None,
            apk_url: None,
            sha256: None,
            size: None,
            release_page_url: None,
        });
    };

    let version = update.version.clone();
    let result = UpdateCheckResult {
        supported: true,
        latest_version: Some(version.clone()),
        pub_date: update.date.map(|d| d.to_string()),
        notes: update.body.clone(),
        apk_url: Some(update.download_url.to_string()),
        sha256: Some("minisign".to_string()),
        size: None,
        release_page_url: Some(format!(
            "https://github.com/MaplumeX/Flowis/releases/tag/v{version}"
        )),
    };
    *state.pending_update.lock().await = Some(update);
    state.ready_to_restart.store(false, Ordering::Release);
    Ok(result)
}

fn emit_progress<R: Runtime>(
    app: &AppHandle<R>,
    phase: &'static str,
    downloaded_bytes: u64,
    total_bytes: i64,
) {
    let payload = DesktopUpdateProgress {
        phase,
        downloaded_bytes,
        total_bytes,
    };
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.emit("flowis:update-progress", payload);
    } else {
        let _ = app.emit("flowis:update-progress", payload);
    }
}

pub async fn download_and_install<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<InstallLaunchResult, String> {
    let state = app.state::<DesktopUpdaterState>();
    if !state.is_enabled() {
        return Ok(InstallLaunchResult {
            status: "unsupported".to_string(),
        });
    }

    let update = match state.pending_update.lock().await.clone() {
        Some(u) => u,
        None => {
            let updater = build_updater(app)?;
            updater
                .check()
                .await
                .map_err(|e| format!("检查更新失败: {e}"))?
                .ok_or_else(|| "当前已是最新版本".to_string())?
        }
    };

    state.cancelled.store(false, Ordering::Release);
    let cancel_flag = state.cancelled.clone();
    let app_for_chunk = app.clone();
    let mut downloaded: u64 = 0;

    let bytes = update
        .download(
            move |chunk_len, content_len| {
                if cancel_flag.load(Ordering::Acquire) {
                    return;
                }
                downloaded = downloaded.saturating_add(chunk_len as u64);
                let total = content_len.map(|n| n as i64).unwrap_or(-1);
                emit_progress(&app_for_chunk, "downloading", downloaded, total);
            },
            || {},
        )
        .await
        .map_err(|e| format!("下载更新包失败: {e}"))?;

    if state.cancelled.load(Ordering::Acquire) {
        return Ok(InstallLaunchResult {
            status: "cancelled".to_string(),
        });
    }

    let total_bytes = bytes.len() as i64;
    emit_progress(app, "verifying", bytes.len() as u64, total_bytes);

    update
        .verify(&bytes)
        .map_err(|e| format!("更新包签名校验失败: {e}"))?;

    if state.cancelled.load(Ordering::Acquire) {
        return Ok(InstallLaunchResult {
            status: "cancelled".to_string(),
        });
    }

    update
        .install(&bytes)
        .map_err(|e| format!("安装更新失败: {e}"))?;

    state.ready_to_restart.store(true, Ordering::Release);
    emit_progress(app, "ready", bytes.len() as u64, total_bytes);

    Ok(InstallLaunchResult {
        status: "restart_required".to_string(),
    })
}

pub fn cancel_download<R: Runtime>(app: &AppHandle<R>) {
    if let Some(state) = app.try_state::<DesktopUpdaterState>() {
        state.cancelled.store(true, Ordering::Release);
    }
}

pub fn restart_to_apply<R: Runtime>(app: &AppHandle<R>) -> Result<InstallLaunchResult, String> {
    let state = app.state::<DesktopUpdaterState>();
    if !state.is_enabled() {
        return Ok(InstallLaunchResult {
            status: "unsupported".to_string(),
        });
    }
    if state.ready_to_restart.load(Ordering::Acquire) {
        app.restart();
    }
    Ok(InstallLaunchResult {
        status: "restart_required".to_string(),
    })
}
