pub mod commands;
pub mod credentials;
pub mod db;
pub mod models;
pub mod sync;
pub mod timer;

use tauri::Manager;

use crate::db::Database;
use crate::sync::SyncManager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_focus_service::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data dir");
            let db_path = data_dir.join("flowis.db");
            let database = Database::open(&db_path).expect("failed to initialize flowis sqlite db");
            let sync_manager = SyncManager::from_data_dir(&data_dir);
            app.manage(database);
            app.manage(sync_manager);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_timer_snapshot,
            commands::start_focus,
            commands::start_count_up,
            commands::pause_focus,
            commands::resume_focus,
            commands::finish_focus,
            commands::update_active_tag,
            commands::update_session_tag,
            commands::list_tags,
            commands::create_tag,
            commands::update_tag,
            commands::set_tag_archived,
            commands::reorder_tags,
            commands::delete_tag,
            commands::list_interrupt_reasons,
            commands::create_interrupt_reason,
            commands::update_interrupt_reason,
            commands::set_interrupt_reason_archived,
            commands::reorder_interrupt_reasons,
            commands::delete_interrupt_reason,
            commands::get_history,
            commands::get_stats,
            commands::create_manual_session,
            commands::update_session,
            commands::restore_session,
            commands::delete_session,
            commands::get_settings,
            commands::update_settings,
            commands::get_background_reminder_status,
            commands::request_ignore_battery_optimization,
            commands::open_notification_settings,
            commands::perform_haptic,
            commands::set_system_bars_theme,
            commands::set_back_intercept,
            commands::set_immersive_mode,
            commands::open_dnd_settings,
            commands::check_app_update,
            commands::can_install_packages,
            commands::download_and_install_update,
            commands::reopen_cached_installer,
            commands::cancel_update_download,
            commands::open_unknown_sources_settings,
            commands::open_external_url,
            commands::get_account_state,
            commands::probe_sync_server,
            commands::register_account,
            commands::login_account,
            commands::sync_now,
            commands::logout_account,
            commands::change_account_password,
            commands::list_account_sessions,
            commands::revoke_account_session,
            commands::delete_account,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Flowis application");
}
