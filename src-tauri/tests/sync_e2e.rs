use std::path::PathBuf;

use flowis_lib::credentials::CREDENTIALS_FILENAME;
use flowis_lib::db::Database;
use flowis_lib::models::{
    AppSettings, HistoryQuery, LoginAccountInput, RegisterAccountInput, ThemeMode,
    UpdateSessionInput,
};
use flowis_lib::sync::SyncManager;
use flowis_server::config::ServerConfig;
use flowis_server::db::ServerDb;
use flowis_server::{build_router, serve_on_listener, AppState};
use tokio::net::TcpListener;

async fn spawn_test_server() -> String {
    let db = ServerDb::open_in_memory().unwrap();
    let cfg = ServerConfig {
        bind: "127.0.0.1:0".parse().unwrap(),
        data_dir: PathBuf::from("/tmp/flowis-e2e-unused"),
        db_path: PathBuf::from("/tmp/flowis-e2e-unused/unused.db"),
        allow_registration: true,
        invite_code: None,
        jwt_secret: b"flowis-e2e-test-secret-0123456789ab".to_vec(),
        max_body_bytes: 2 * 1024 * 1024,
    };
    let app = build_router(AppState::new(db, cfg));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let _ = serve_on_listener(listener, app).await;
    });
    format!("http://{addr}")
}

fn temp_dir(prefix: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("{prefix}-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

#[tokio::test]
async fn two_clients_sync_merge_refresh_and_guard_account_switch() {
    let server_url = spawn_test_server().await;
    let dir_a = temp_dir("flowis-sync-a");
    let dir_b = temp_dir("flowis-sync-b");

    let db_a = Database::open(&dir_a.join("flowis.db")).unwrap();
    let sync_a = SyncManager::from_data_dir(&dir_a);
    let db_b = Database::open(&dir_b.join("flowis.db")).unwrap();
    let sync_b = SyncManager::from_data_dir(&dir_b);

    // Probe server (LAN HTTP requires allow_insecure_http = true).
    assert!(sync_a.probe_server(&server_url, false).await.is_err());
    let info = sync_a.probe_server(&server_url, true).await.unwrap();
    assert_eq!(info.service, "flowis-sync");
    assert!(info.registration_allowed);

    // Seed local guest data on Client A before registering.
    let base = 1_766_102_400_000i64;
    let now = base + 3 * 3_600_000;
    let tag_a = db_a.create_tag("写作", Some("amber"), 1_000).unwrap();
    let sess_a = db_a
        .create_manual_session(base, 30, Some(&tag_a.id), Some("客户端 A 草稿"), now)
        .unwrap();
    db_a.save_settings(&AppSettings {
        grace_sec: 45,
        theme_mode: ThemeMode::Dark,
        ..Default::default()
    })
    .unwrap();

    // Register on Client A -> auto-merges guest data and pushes.
    let reg = sync_a
        .register(
            &db_a,
            RegisterAccountInput {
                server_url: server_url.clone(),
                allow_insecure_http: true,
                username: "alice".to_string(),
                password: "password-123".to_string(),
                invite_code: None,
                device_name: Some("Phone A".to_string()),
                confirm_local_wipe: false,
            },
        )
        .await
        .unwrap();
    assert_eq!(reg.status, "ok");
    assert_eq!(db_a.count_pending_changes().unwrap(), 0);

    // Check credentials file permissions (0o600) and isolation from flowis.db.
    let cred_path = dir_a.join(CREDENTIALS_FILENAME);
    assert!(cred_path.exists());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&cred_path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
    }

    // Seed overlapping-name local tag on Client B (later created_at_ms -> loses canonical merge)
    // and login as alice.
    let tag_b_dup = db_b.create_tag("写作", Some("slate"), 2_000).unwrap();
    db_b.create_manual_session(
        base + 3_600_000,
        25,
        Some(&tag_b_dup.id),
        Some("B 记录"),
        now,
    )
    .unwrap();
    let login_b = sync_b
        .login(
            &db_b,
            LoginAccountInput {
                server_url: server_url.clone(),
                allow_insecure_http: true,
                username: "alice".to_string(),
                password: "password-123".to_string(),
                device_name: Some("Desktop B".to_string()),
                confirm_local_wipe: false,
            },
        )
        .await
        .unwrap();
    assert_eq!(login_b.status, "ok");

    // Client B should have merged tag_a (winner), both sessions mapped to tag_a,
    // portable grace_sec=45, and kept its own theme_mode=System.
    let tags_b = db_b.list_tags().unwrap();
    assert_eq!(tags_b.len(), 1);
    assert_eq!(tags_b[0].id, tag_a.id);
    let hist_b = db_b
        .get_history(&HistoryQuery {
            today_start_ms: 0,
            week_start_ms: 0,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(hist_b.total_count, 2);
    assert!(hist_b
        .sessions
        .iter()
        .all(|s| s.tag_id.as_deref() == Some(tag_a.id.as_str())));
    let settings_b = db_b.get_settings().unwrap();
    assert_eq!(settings_b.grace_sec, 45);
    assert_eq!(settings_b.theme_mode, ThemeMode::System);

    // Edit session on Client B, expire access token manually on disk, and sync ->
    // forces proactive refresh rotation and succeeds.
    db_b.update_session(
        &UpdateSessionInput {
            session_id: sess_a.id.clone(),
            tag_id: Some(tag_a.id.clone()),
            note: Some("B 已更新备注".to_string()),
            new_started_at_ms: None,
            new_duration_min: None,
            interrupt_reason_id: None,
        },
        now + 10_000,
    )
    .unwrap();
    let cred_b_path = dir_b.join(CREDENTIALS_FILENAME);
    let mut cred_json: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&cred_b_path).unwrap()).unwrap();
    let old_refresh = cred_json["refreshToken"].as_str().unwrap().to_string();
    cred_json["accessExpiresAtMs"] = serde_json::json!(0);
    std::fs::write(&cred_b_path, cred_json.to_string()).unwrap();

    sync_b.sync_now(&db_b).await.unwrap();
    let cred_json_after: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&cred_b_path).unwrap()).unwrap();
    assert_ne!(
        cred_json_after["refreshToken"].as_str().unwrap(),
        old_refresh
    );

    // Pull on Client A and verify updated note propagated.
    let res_a = sync_a.sync_now(&db_a).await.unwrap();
    assert!(res_a.pulled_count >= 1);
    let updated_on_a = db_a.get_session_by_id(&sess_a.id).unwrap().unwrap();
    assert_eq!(updated_on_a.note.as_deref(), Some("B 已更新备注"));

    // Register user "bob" on same server, then attempt switching Client A to bob without wipe.
    sync_a.logout(&db_a, false).await.unwrap();
    let switch_guard = sync_a
        .register(
            &db_a,
            RegisterAccountInput {
                server_url: server_url.clone(),
                allow_insecure_http: true,
                username: "bob".to_string(),
                password: "bob-password-123".to_string(),
                invite_code: None,
                device_name: Some("Phone A".to_string()),
                confirm_local_wipe: false,
            },
        )
        .await
        .unwrap();
    assert_eq!(switch_guard.status, "requires_local_wipe_confirmation");
    assert_eq!(switch_guard.previous_username.as_deref(), Some("alice"));
    assert_eq!(switch_guard.target_username.as_deref(), Some("bob"));
    // Alice's local data must remain intact.
    assert!(db_a.has_local_user_data().unwrap());

    // Confirm wipe -> logs into bob with clean local DB.
    let switched = sync_a
        .login(
            &db_a,
            LoginAccountInput {
                server_url,
                allow_insecure_http: true,
                username: "bob".to_string(),
                password: "bob-password-123".to_string(),
                device_name: Some("Phone A".to_string()),
                confirm_local_wipe: true,
            },
        )
        .await
        .unwrap();
    assert_eq!(switched.status, "ok");
    assert!(!db_a.has_local_user_data().unwrap());

    let _ = std::fs::remove_dir_all(&dir_a);
    let _ = std::fs::remove_dir_all(&dir_b);
}

#[tokio::test]
async fn two_clients_sync_interrupt_reasons_and_guard_old_server_ack() {
    use flowis_lib::models::{FocusSession, SessionStatus};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let server_url = spawn_test_server().await;
    let dir_a = temp_dir("flowis-ir-sync-a");
    let dir_b = temp_dir("flowis-ir-sync-b");
    let db_a = Database::open(&dir_a.join("flowis.db")).unwrap();
    let sync_a = SyncManager::from_data_dir(&dir_a);
    let db_b = Database::open(&dir_b.join("flowis.db")).unwrap();
    let sync_b = SyncManager::from_data_dir(&dir_b);

    let r_a = db_a.create_interrupt_reason("临时会议", 1_000).unwrap();
    let r_b_dup = db_b.create_interrupt_reason("临时会议", 2_000).unwrap();
    let base = 1_766_102_400_000i64;
    db_a.insert_session(&FocusSession {
        id: "ir-sess-a".to_string(),
        tag_id: None,
        tag_name: None,
        tag_color_key: None,
        started_at_ms: base,
        ended_at_ms: base + 600_000,
        planned_sec: 1500,
        actual_focus_sec: 600,
        overtime_sec: 0,
        paused_sec: 0,
        status: SessionStatus::EarlyEnded,
        note: Some("会议".to_string()),
        interrupt_reason_id: Some(r_a.id.clone()),
        interrupt_reason_name: None,
    })
    .unwrap();
    db_b.insert_session(&FocusSession {
        id: "ir-sess-b".to_string(),
        tag_id: None,
        tag_name: None,
        tag_color_key: None,
        started_at_ms: base + 3_600_000,
        ended_at_ms: base + 4_200_000,
        planned_sec: 1500,
        actual_focus_sec: 600,
        overtime_sec: 0,
        paused_sec: 0,
        status: SessionStatus::EarlyEnded,
        note: None,
        interrupt_reason_id: Some(r_b_dup.id.clone()),
        interrupt_reason_name: None,
    })
    .unwrap();

    sync_a
        .register(
            &db_a,
            RegisterAccountInput {
                server_url: server_url.clone(),
                allow_insecure_http: true,
                username: "dave".to_string(),
                password: "password-123".to_string(),
                invite_code: None,
                device_name: Some("A".to_string()),
                confirm_local_wipe: false,
            },
        )
        .await
        .unwrap();
    sync_b
        .login(
            &db_b,
            LoginAccountInput {
                server_url: server_url.clone(),
                allow_insecure_http: true,
                username: "dave".to_string(),
                password: "password-123".to_string(),
                device_name: Some("B".to_string()),
                confirm_local_wipe: false,
            },
        )
        .await
        .unwrap();

    // Canonical merge on B converged onto A's earlier reason id.
    let reasons_b = db_b.list_interrupt_reasons().unwrap();
    assert_eq!(reasons_b.len(), 1);
    assert_eq!(reasons_b[0].id, r_a.id);
    let sess_b = db_b.get_session_by_id("ir-sess-b").unwrap().unwrap();
    assert_eq!(sess_b.interrupt_reason_id.as_deref(), Some(r_a.id.as_str()));

    // Rename & delete propagate from B back to A.
    db_b.update_interrupt_reason(&r_a.id, "临时拉会").unwrap();
    sync_b.sync_now(&db_b).await.unwrap();
    sync_a.sync_now(&db_a).await.unwrap();
    assert_eq!(db_a.list_interrupt_reasons().unwrap()[0].name, "临时拉会");

    db_b.delete_interrupt_reason(&r_a.id, base + 9_000_000)
        .unwrap();
    sync_b.sync_now(&db_b).await.unwrap();
    sync_a.sync_now(&db_a).await.unwrap();
    assert!(db_a.list_interrupt_reasons().unwrap().is_empty());
    assert_eq!(
        db_a.get_session_by_id("ir-sess-a")
            .unwrap()
            .unwrap()
            .interrupt_reason_id,
        None
    );

    // Legacy server returning push ACK without acceptedInterruptReasonIds must error & keep dirty!
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let legacy_url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            tokio::spawn(async move {
                let mut buf = vec![0u8; 8192];
                let Ok(n) = socket.read(&mut buf).await else {
                    return;
                };
                if n == 0 {
                    return;
                }
                let req = String::from_utf8_lossy(&buf[..n]);
                let first_line = req.lines().next().unwrap_or("");
                let (status, body) = if first_line.contains("/api/v1/auth/register") {
                    (
                        "201 Created",
                        r#"{"user":{"id":"u-old","username":"legacy"},"sessionId":"s-old","accessToken":"tok-old","accessExpiresAtMs":4000000000000,"refreshToken":"ref-old"}"#,
                    )
                } else if first_line.contains("/api/v1/sync/changes") {
                    (
                        "200 OK",
                        r#"{"serverTimeMs":1000,"latestSeq":0,"hasMore":false,"tags":[],"sessions":[],"settings":[]}"#,
                    )
                } else if first_line.contains("/api/v1/sync/push") {
                    (
                        "200 OK",
                        r#"{"serverTimeMs":1000,"latestSeq":1,"acceptedTagIds":[],"acceptedSessionIds":[],"acceptedSettingKeys":[]}"#,
                    )
                } else {
                    ("404 Not Found", r#"{"error":"not found"}"#)
                };
                let resp = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = socket.write_all(resp.as_bytes()).await;
            });
        }
    });

    let dir_old = temp_dir("flowis-ir-old-server");
    let db_old = Database::open(&dir_old.join("flowis.db")).unwrap();
    let sync_old = SyncManager::from_data_dir(&dir_old);
    db_old.create_interrupt_reason("突发电话", 1_000).unwrap();
    let _ = sync_old
        .register(
            &db_old,
            RegisterAccountInput {
                server_url: legacy_url,
                allow_insecure_http: true,
                username: "legacy".to_string(),
                password: "password-123".to_string(),
                invite_code: None,
                device_name: Some("Old".to_string()),
                confirm_local_wipe: false,
            },
        )
        .await
        .unwrap();
    let err = sync_old.sync_now(&db_old).await.unwrap_err();
    assert!(err.to_string().contains("版本较旧"));
    assert_eq!(db_old.count_pending_changes().unwrap(), 1);

    let _ = std::fs::remove_dir_all(&dir_a);
    let _ = std::fs::remove_dir_all(&dir_b);
    let _ = std::fs::remove_dir_all(&dir_old);
}
