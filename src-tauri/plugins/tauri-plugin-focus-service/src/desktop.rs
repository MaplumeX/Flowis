use serde::de::DeserializeOwned;
use tauri::{plugin::PluginApi, AppHandle, Manager, Runtime, Theme};

use crate::{
    BackInterceptPayload, BackgroundReminderStatus, CheckUpdatePayload, CuePayload,
    DownloadUpdatePayload, ExternalUrlPayload, FocusDndPayload, ForegroundTimerPayload,
    HapticPayload, ImmersiveModePayload, InstallLaunchResult, PermissionResponse, Result,
    ScreenOnPayload, SystemBarsPayload, UpdateCheckResult,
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

    pub fn set_system_bars_theme(&self, payload: SystemBarsPayload) -> Result<()> {
        if let Some(window) = self.0.get_webview_window("main") {
            let theme = if payload.is_dark {
                Theme::Dark
            } else {
                Theme::Light
            };
            let _ = window.set_theme(Some(theme));
        }
        Ok(())
    }

    pub fn set_back_intercept(&self, _payload: BackInterceptPayload) -> Result<()> {
        Ok(())
    }

    pub fn set_immersive_mode(&self, payload: ImmersiveModePayload) -> Result<()> {
        if let Some(window) = self.0.get_webview_window("main") {
            let _ = window.set_fullscreen(payload.enabled);
        }
        Ok(())
    }

    pub fn set_focus_dnd(&self, _payload: FocusDndPayload) -> Result<()> {
        Ok(())
    }

    pub fn open_dnd_settings(&self) -> Result<()> {
        Ok(())
    }

    pub fn check_app_update(&self, _payload: CheckUpdatePayload) -> Result<UpdateCheckResult> {
        Ok(UpdateCheckResult {
            supported: false,
            latest_version: None,
            pub_date: None,
            notes: None,
            apk_url: None,
            sha256: None,
            size: None,
            release_page_url: None,
        })
    }

    pub fn can_install_packages(&self) -> Result<PermissionResponse> {
        Ok(PermissionResponse { granted: false })
    }

    pub fn download_and_install_update(
        &self,
        _payload: DownloadUpdatePayload,
    ) -> Result<InstallLaunchResult> {
        Ok(InstallLaunchResult {
            status: "unsupported".to_string(),
        })
    }

    pub fn reopen_cached_installer(&self) -> Result<InstallLaunchResult> {
        Ok(InstallLaunchResult {
            status: "unsupported".to_string(),
        })
    }

    pub fn cancel_update_download(&self) -> Result<()> {
        Ok(())
    }

    pub fn open_unknown_sources_settings(&self) -> Result<()> {
        Ok(())
    }

    pub fn open_external_url(&self, _payload: ExternalUrlPayload) -> Result<()> {
        Ok(())
    }
}
