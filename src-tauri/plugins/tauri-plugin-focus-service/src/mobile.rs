use serde::de::DeserializeOwned;
use tauri::{
    plugin::{PluginApi, PluginHandle},
    AppHandle, Runtime,
};

use crate::{
    BackgroundReminderStatus, CuePayload, ForegroundTimerPayload, PermissionResponse, Result,
    ScreenOnPayload,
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
}
