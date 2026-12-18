use serde::de::DeserializeOwned;
use tauri::{plugin::PluginApi, AppHandle, Runtime};

use crate::{
    BackInterceptPayload, BackgroundReminderStatus, CuePayload, FocusDndPayload,
    ForegroundTimerPayload, HapticPayload, ImmersiveModePayload, PermissionResponse, Result,
    ScreenOnPayload, SystemBarsPayload,
};

pub fn init<R: Runtime, C: DeserializeOwned>(
    app: &AppHandle<R>,
    _api: PluginApi<R, C>,
) -> Result<FocusService<R>> {
    Ok(FocusService(app.clone()))
}

pub struct FocusService<R: Runtime>(AppHandle<R>);

impl<R: Runtime> FocusService<R> {
    pub fn start_foreground_timer(&self, _payload: ForegroundTimerPayload) -> Result<()> {
        let _ = &self.0;
        Ok(())
    }

    pub fn update_foreground_timer(&self, _payload: ForegroundTimerPayload) -> Result<()> {
        Ok(())
    }

    pub fn stop_foreground_timer(&self) -> Result<()> {
        Ok(())
    }

    pub fn set_keep_screen_on(&self, _payload: ScreenOnPayload) -> Result<()> {
        Ok(())
    }

    pub fn trigger_cue(&self, _payload: CuePayload) -> Result<()> {
        Ok(())
    }

    pub fn ensure_notification_permission(&self) -> Result<PermissionResponse> {
        Ok(PermissionResponse { granted: true })
    }

    pub fn get_background_reminder_status(&self) -> Result<BackgroundReminderStatus> {
        Ok(BackgroundReminderStatus {
            supported: false,
            notification_granted: true,
            battery_optimization_ignored: true,
            dnd_granted: false,
        })
    }

    pub fn request_ignore_battery_optimization(&self) -> Result<()> {
        Ok(())
    }

    pub fn open_notification_settings(&self) -> Result<()> {
        Ok(())
    }

    pub fn perform_haptic(&self, _payload: HapticPayload) -> Result<()> {
        Ok(())
    }

    pub fn set_system_bars_theme(&self, _payload: SystemBarsPayload) -> Result<()> {
        Ok(())
    }

    pub fn set_back_intercept(&self, _payload: BackInterceptPayload) -> Result<()> {
        Ok(())
    }

    pub fn set_immersive_mode(&self, _payload: ImmersiveModePayload) -> Result<()> {
        Ok(())
    }

    pub fn set_focus_dnd(&self, _payload: FocusDndPayload) -> Result<()> {
        Ok(())
    }

    pub fn open_dnd_settings(&self) -> Result<()> {
        Ok(())
    }
}
