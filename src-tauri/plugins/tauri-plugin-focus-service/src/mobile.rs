use serde::de::DeserializeOwned;
use tauri::{
    plugin::{PluginApi, PluginHandle},
    AppHandle, Runtime,
};

use crate::{
    BackInterceptPayload, BackgroundReminderStatus, CheckUpdatePayload, CuePayload,
    DownloadUpdatePayload, ExternalUrlPayload, FocusDndPayload, ForegroundTimerPayload,
    HapticPayload, ImmersiveModePayload, InstallLaunchResult, PermissionResponse, Result,
    ScreenOnPayload, SystemBarsPayload, UpdateCheckResult,
};

const PLUGIN_IDENTIFIER: &str = "com.flowis.focusservice";

pub fn init<R: Runtime, C: DeserializeOwned>(
    _app: &AppHandle<R>,
    api: PluginApi<R, C>,
) -> Result<FocusService<R>> {
    #[cfg(target_os = "android")]
    let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, "FocusServicePlugin")?;
    #[cfg(not(target_os = "android"))]
    let handle = api.register_ios_plugin(|| {})?;
    Ok(FocusService(handle))
}

pub struct FocusService<R: Runtime>(PluginHandle<R>);

impl<R: Runtime> FocusService<R> {
    pub fn start_foreground_timer(&self, payload: ForegroundTimerPayload) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("startForegroundTimer", payload)
            .map_err(Into::into)
    }

    pub fn update_foreground_timer(&self, payload: ForegroundTimerPayload) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("updateForegroundTimer", payload)
            .map_err(Into::into)
    }

    pub fn stop_foreground_timer(&self) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("stopForegroundTimer", ())
            .map_err(Into::into)
    }

    pub fn set_keep_screen_on(&self, payload: ScreenOnPayload) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("setKeepScreenOn", payload)
            .map_err(Into::into)
    }

    pub fn trigger_cue(&self, payload: CuePayload) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("triggerCue", payload)
            .map_err(Into::into)
    }

    pub fn ensure_notification_permission(&self) -> Result<PermissionResponse> {
        self.0
            .run_mobile_plugin("ensureNotificationPermission", ())
            .map_err(Into::into)
    }

    pub fn get_background_reminder_status(&self) -> Result<BackgroundReminderStatus> {
        self.0
            .run_mobile_plugin("getBackgroundReminderStatus", ())
            .map_err(Into::into)
    }

    pub fn request_ignore_battery_optimization(&self) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("requestIgnoreBatteryOptimization", ())
            .map_err(Into::into)
    }

    pub fn open_notification_settings(&self) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("openNotificationSettings", ())
            .map_err(Into::into)
    }

    pub fn perform_haptic(&self, payload: HapticPayload) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("performHaptic", payload)
            .map_err(Into::into)
    }

    pub fn set_system_bars_theme(&self, payload: SystemBarsPayload) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("setSystemBarsTheme", payload)
            .map_err(Into::into)
    }

    pub fn set_back_intercept(&self, payload: BackInterceptPayload) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("setBackIntercept", payload)
            .map_err(Into::into)
    }

    pub fn set_immersive_mode(&self, payload: ImmersiveModePayload) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("setImmersiveMode", payload)
            .map_err(Into::into)
    }

    pub fn set_focus_dnd(&self, payload: FocusDndPayload) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("setFocusDnd", payload)
            .map_err(Into::into)
    }

    pub fn open_dnd_settings(&self) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("openDndSettings", ())
            .map_err(Into::into)
    }

    pub fn check_app_update(&self, payload: CheckUpdatePayload) -> Result<UpdateCheckResult> {
        self.0
            .run_mobile_plugin("checkAppUpdate", payload)
            .map_err(Into::into)
    }

    pub fn can_install_packages(&self) -> Result<PermissionResponse> {
        self.0
            .run_mobile_plugin("canInstallPackages", ())
            .map_err(Into::into)
    }

    pub fn download_and_install_update(
        &self,
        payload: DownloadUpdatePayload,
    ) -> Result<InstallLaunchResult> {
        self.0
            .run_mobile_plugin("downloadAndInstallUpdate", payload)
            .map_err(Into::into)
    }

    pub fn reopen_cached_installer(&self) -> Result<InstallLaunchResult> {
        self.0
            .run_mobile_plugin("reopenCachedInstaller", ())
            .map_err(Into::into)
    }

    pub fn cancel_update_download(&self) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("cancelUpdateDownload", ())
            .map_err(Into::into)
    }

    pub fn open_unknown_sources_settings(&self) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("openUnknownSourcesSettings", ())
            .map_err(Into::into)
    }

    pub fn open_external_url(&self, payload: ExternalUrlPayload) -> Result<()> {
        self.0
            .run_mobile_plugin::<()>("openExternalUrl", payload)
            .map_err(Into::into)
    }
}
