use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};
use thiserror::Error;

#[cfg(desktop)]
mod desktop;
#[cfg(mobile)]
mod mobile;

#[cfg(desktop)]
use desktop::FocusService;
#[cfg(mobile)]
use mobile::FocusService;

#[derive(Debug, Error)]
pub enum Error {
    #[error("plugin error: {0}")]
    Plugin(String),
    #[cfg(mobile)]
    #[error(transparent)]
    PluginInvoke(#[from] tauri::plugin::mobile::PluginInvokeError),
}

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForegroundTimerPayload {
    pub started_at_ms: i64,
    pub planned_sec: u64,
    pub grace_sec: u64,
    pub paused_total_ms: i64,
    pub paused_at_ms: Option<i64>,
    pub tag_name: Option<String>,
    pub cue_mode: String,
    pub cue_fired: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CuePayload {
    pub cue_mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenOnPayload {
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionResponse {
    pub granted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundReminderStatus {
    pub supported: bool,
    pub notification_granted: bool,
    pub battery_optimization_ignored: bool,
    #[serde(default)]
    pub dnd_granted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HapticPayload {
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemBarsPayload {
    pub is_dark: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackInterceptPayload {
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImmersiveModePayload {
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusDndPayload {
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckUpdatePayload {
    pub manifest_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub supported: bool,
    #[serde(default)]
    pub latest_version: Option<String>,
    #[serde(default)]
    pub pub_date: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(default)]
    pub apk_url: Option<String>,
    #[serde(default)]
    pub sha256: Option<String>,
    #[serde(default)]
    pub size: Option<u64>,
    #[serde(default)]
    pub release_page_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadUpdatePayload {
    pub apk_url: String,
    pub sha256: String,
    #[serde(default)]
    pub size: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallLaunchResult {
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalUrlPayload {
    pub url: String,
}

/// Platform-agnostic bridge for ongoing focus notifications and screen wake-lock.
/// Keeping the platform seam narrow ensures Android foreground services never leak
/// into core timing math or block future Windows builds.
/// See ADR 2026-12-18-flowis-core-and-overtime-engine.
pub trait FocusServiceExt<R: Runtime> {
    fn focus_service(&self) -> &FocusService<R>;
}

impl<R: Runtime, T: Manager<R>> FocusServiceExt<R> for T {
    fn focus_service(&self) -> &FocusService<R> {
        self.state::<FocusService<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("focus-service")
        .setup(|app, api| {
            #[cfg(mobile)]
            let service = mobile::init(app, api)?;
            #[cfg(desktop)]
            let service = desktop::init(app, api)?;
            app.manage(service);
            Ok(())
        })
        .build()
}
