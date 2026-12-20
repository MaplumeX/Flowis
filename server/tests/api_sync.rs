use std::path::PathBuf;

use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;

use flowis_server::auth::hash_password;
use flowis_server::config::{load_or_create_jwt_secret, ServerConfig};
use flowis_server::db::{now_epoch_ms, ServerDb};
use flowis_server::{build_router, AppState};

fn make_test_config(allow_registration: bool, invite_code: Option<&str>) -> ServerConfig {
    ServerConfig {
        bind: "127.0.0.1:0".parse().unwrap(),
        data_dir: PathBuf::from("/tmp/flowis-server-test-unused"),
        db_path: PathBuf::from("/tmp/flowis-server-test-unused/test.db"),
        allow_registration,
        invite_code: invite_code.map(str::to_string),
        jwt_secret: b"0123456789abcdef0123456789abcdef".to_vec(),
        max_body_bytes: 2 * 1024 * 1024,
    }
}

async fn send_json(
    app: &axum::Router,
    method: Method,
    uri: &str,
    bearer: Option<&str>,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(token) = bearer {
        builder = builder.header(header::AUTHORIZATION, format!("Bearer {token}"));
    }
    let req = if let Some(b) = body {
        builder
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(b.to_string()))
            .unwrap()
    } else {
        builder.body(Body::empty()).unwrap()
    };
    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let val = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap_or(Value::Null)
    };
    (status, val)
}

async fn register_user(
    app: &axum::Router,
    username: &str,
    password: &str,
    device_id: &str,
) -> Value {
    let (status, val) = send_json(
        app,
        Method::POST,
        "/api/v1/auth/register",
        None,
        Some(json!({
            "username": username,
            "password": password,
            "deviceId": device_id,
            "deviceName": format!("Test-{device_id}"),
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "register failed: {val}");
    val
}

#[tokio::test]
async fn health_server_info_and_registration_controls() {
    let db = ServerDb::open_in_memory().unwrap();
    let closed_app = build_router(AppState::new(db, make_test_config(false, None)));

    let (st, health) = send_json(&closed_app, Method::GET, "/api/v1/health", None, None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(health["ok"], true);

    let (st, info) = send_json(&closed_app, Method::GET, "/api/v1/server-info", None, None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(info["service"], "flowis-sync");
    assert_eq!(info["apiVersion"], 1);
    assert_eq!(info["registrationAllowed"], false);
    assert_eq!(info["inviteCodeRequired"], false);

    let (st, reg) = send_json(
        &closed_app,
        Method::POST,
        "/api/v1/auth/register",
        None,
        Some(json!({
            "username": "alice",
            "password": "password123",
            "deviceId": "dev-1",
        })),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    assert_eq!(reg["code"], "registration_disabled");

    // Invite-code gating
    let invite_db = ServerDb::open_in_memory().unwrap();
    let invite_app = build_router(AppState::new(
        invite_db,
        make_test_config(true, Some("SECRET-42")),
    ));
    let (st, info) = send_json(&invite_app, Method::GET, "/api/v1/server-info", None, None).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(info["inviteCodeRequired"], true);

    let (st, bad) = send_json(
        &invite_app,
        Method::POST,
        "/api/v1/auth/register",
        None,
        Some(json!({
            "username": "alice",
            "password": "password123",
            "deviceId": "dev-1",
            "inviteCode": "WRONG",
        })),
    )
    .await;
    assert_eq!(st, StatusCode::FORBIDDEN);
    assert_eq!(bad["code"], "invalid_invite_code");

    let (st, ok) = send_json(
        &invite_app,
        Method::POST,
        "/api/v1/auth/register",
        None,
        Some(json!({
            "username": "alice",
            "password": "password123",
            "deviceId": "dev-1",
            "inviteCode": "SECRET-42",
        })),
    )
    .await;
    assert_eq!(st, StatusCode::CREATED);
    assert_eq!(ok["user"]["username"], "alice");
}

#[tokio::test]
async fn rate_limiting_triggers_429_on_auth_endpoints() {
    let db = ServerDb::open_in_memory().unwrap();
    let app = build_router(AppState::new(db, make_test_config(true, None)));

    let mut saw_429 = false;
    for i in 0..25 {
        let (st, _) = send_json(
            &app,
            Method::POST,
            "/api/v1/auth/login",
            None,
            Some(json!({
                "username": format!("user_{i}"),
                "password": "wrongpassword",
                "deviceId": "dev-1",
            })),
        )
        .await;
        if st == StatusCode::TOO_MANY_REQUESTS {
            saw_429 = true;
            break;
        }
    }
    assert!(saw_429, "expected HTTP 429 after exceeding auth rate limit");
}

#[tokio::test]
async fn auth_refresh_rotation_sessions_password_change_and_delete_cascade() {
    let db = ServerDb::open_in_memory().unwrap();
    let state = AppState::new(db, make_test_config(true, None));
    let app = build_router(state.clone());

    let auth1 = register_user(&app, "bob", "initial-pass-1", "phone").await;
    let token1 = auth1["accessToken"].as_str().unwrap().to_string();
    let refresh1 = auth1["refreshToken"].as_str().unwrap().to_string();
    let user_id = auth1["user"]["id"].as_str().unwrap().to_string();

    // Login second device
    let (st, auth2) = send_json(
        &app,
        Method::POST,
        "/api/v1/auth/login",
        None,
        Some(json!({
            "username": "BOB",
            "password": "initial-pass-1",
            "deviceId": "desktop",
            "deviceName": "Linux Desktop",
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let token2 = auth2["accessToken"].as_str().unwrap().to_string();
    let session2_id = auth2["sessionId"].as_str().unwrap().to_string();

    // Refresh rotates token1 and invalidates old refresh token
    let (st, refreshed) = send_json(
        &app,
        Method::POST,
        "/api/v1/auth/refresh",
        None,
        Some(json!({ "refreshToken": refresh1 })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let refresh1_new = refreshed["refreshToken"].as_str().unwrap().to_string();
    assert_ne!(refresh1, refresh1_new);

    let (st, _) = send_json(
        &app,
        Method::POST,
        "/api/v1/auth/refresh",
        None,
        Some(json!({ "refreshToken": refresh1 })),
    )
    .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // List sessions shows both devices
    let (st, sessions) = send_json(
        &app,
        Method::GET,
        "/api/v1/account/sessions",
        Some(&token1),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(sessions.as_array().unwrap().len(), 2);

    // Revoke second device
    let (st, _) = send_json(
        &app,
        Method::DELETE,
        &format!("/api/v1/account/sessions/{session2_id}"),
        Some(&token1),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let (st, _) = send_json(&app, Method::GET, "/api/v1/account/me", Some(&token2), None).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // Change password keeps current device, revokes a newly logged-in third device
    let (st, auth3) = send_json(
        &app,
        Method::POST,
        "/api/v1/auth/login",
        None,
        Some(json!({
            "username": "bob",
            "password": "initial-pass-1",
            "deviceId": "tablet",
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let token3 = auth3["accessToken"].as_str().unwrap().to_string();

    let (st, _) = send_json(
        &app,
        Method::POST,
        "/api/v1/account/password",
        Some(&token1),
        Some(json!({
            "currentPassword": "initial-pass-1",
            "newPassword": "new-secure-password-2",
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let (st, _) = send_json(&app, Method::GET, "/api/v1/account/me", Some(&token1), None).await;
    assert_eq!(st, StatusCode::OK);
    let (st, _) = send_json(&app, Method::GET, "/api/v1/account/me", Some(&token3), None).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // CLI password reset revokes ALL sessions including token1
    let new_hash = hash_password("cli-reset-pass-3").unwrap();
    state
        .db
        .update_password_and_revoke_sessions(&user_id, &new_hash, None, now_epoch_ms())
        .unwrap();
    let (st, _) = send_json(&app, Method::GET, "/api/v1/account/me", Some(&token1), None).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    // Re-login with reset password, push data, then delete account and verify cascade
    let (st, auth4) = send_json(
        &app,
        Method::POST,
        "/api/v1/auth/login",
        None,
        Some(json!({
            "username": "bob",
            "password": "cli-reset-pass-3",
            "deviceId": "phone",
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let token4 = auth4["accessToken"].as_str().unwrap().to_string();

    let (st, _) = send_json(
        &app,
        Method::POST,
        "/api/v1/sync/push",
        Some(&token4),
        Some(json!({
            "tags": [{
                "id": "t1", "name": "写作", "colorKey": "amber",
                "createdAtMs": 1000, "archivedAtMs": null, "sortOrder": 0,
                "updatedAtMs": 1000, "deletedAtMs": null
            }],
            "sessions": [],
            "settings": [],
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);

    let (st, _) = send_json(
        &app,
        Method::DELETE,
        "/api/v1/account",
        Some(&token4),
        Some(json!({ "password": "wrong-password" })),
    )
    .await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);

    let (st, _) = send_json(
        &app,
        Method::DELETE,
        "/api/v1/account",
        Some(&token4),
        Some(json!({ "password": "cli-reset-pass-3" })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert!(state.db.find_user_by_id(&user_id).unwrap().is_none());
}

#[tokio::test]
async fn sync_lww_canonical_tag_dedup_and_unified_pagination_over_500() {
    let db = ServerDb::open_in_memory().unwrap();
    let app = build_router(AppState::new(db, make_test_config(true, None)));

    let auth = register_user(&app, "carol", "password-123", "d1").await;
    let token = auth["accessToken"].as_str().unwrap().to_string();

    // Push two active tags with the same case-insensitive name ("Reading" vs "reading")
    // plus a session referencing the loser tag (`tag-b`).
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/api/v1/sync/push",
        Some(&token),
        Some(json!({
            "tags": [
                {
                    "id": "tag-b", "name": "reading", "colorKey": "slate",
                    "createdAtMs": 2000, "archivedAtMs": null, "sortOrder": 1,
                    "updatedAtMs": 2000, "deletedAtMs": null
                },
                {
                    "id": "tag-a", "name": "Reading", "colorKey": "sage",
                    "createdAtMs": 1000, "archivedAtMs": null, "sortOrder": 0,
                    "updatedAtMs": 1500, "deletedAtMs": null
                }
            ],
            "sessions": [
                {
                    "id": "sess-1", "tagId": "tag-b",
                    "startedAtMs": 10000, "endedAtMs": 11500,
                    "plannedSec": 1500, "actualFocusSec": 1500, "overtimeSec": 0, "pausedSec": 0,
                    "status": "completed", "note": "first",
                    "updatedAtMs": 12000, "deletedAtMs": null
                }
            ],
            "settings": [
                { "key": "grace_sec", "value": "45", "updatedAtMs": 5000 }
            ]
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);

    // Reject stale LWW update, accept newer LWW update
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/api/v1/sync/push",
        Some(&token),
        Some(json!({
            "tags": [],
            "sessions": [
                {
                    "id": "sess-1", "tagId": "tag-a",
                    "startedAtMs": 10000, "endedAtMs": 11500,
                    "plannedSec": 1500, "actualFocusSec": 1500, "overtimeSec": 0, "pausedSec": 0,
                    "status": "completed", "note": "stale-should-lose",
                    "updatedAtMs": 11000, "deletedAtMs": null
                }
            ],
            "settings": [
                { "key": "grace_sec", "value": "99", "updatedAtMs": 4000 }
            ]
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);

    // Verify canonical merge remapped sess-1 to tag-a and soft-deleted tag-b
    let (st, changes) = send_json(
        &app,
        Method::GET,
        "/api/v1/sync/changes?since=0&limit=500",
        Some(&token),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let tags = changes["tags"].as_array().unwrap();
    let tag_a = tags.iter().find(|t| t["id"] == "tag-a").unwrap();
    let tag_b = tags.iter().find(|t| t["id"] == "tag-b").unwrap();
    assert!(tag_a["deletedAtMs"].is_null());
    assert!(!tag_b["deletedAtMs"].is_null());

    let sess = &changes["sessions"].as_array().unwrap()[0];
    assert_eq!(sess["tagId"], "tag-a");
    assert_eq!(sess["note"], "first");

    let grace = &changes["settings"].as_array().unwrap()[0];
    assert_eq!(grace["value"], "45");

    // Push >500 mixed mutations across tags/sessions/settings and verify gapless pagination
    let mut many_tags = Vec::new();
    let mut many_sessions = Vec::new();
    for i in 0..260 {
        many_tags.push(json!({
            "id": format!("mt-{i}"), "name": format!("事项{i}"), "colorKey": "stone",
            "createdAtMs": 1000 + i, "archivedAtMs": null, "sortOrder": i,
            "updatedAtMs": 1000 + i, "deletedAtMs": null
        }));
    }
    for i in 0..280 {
        many_sessions.push(json!({
            "id": format!("ms-{i}"), "tagId": null,
            "startedAtMs": 100_000 + i * 2000, "endedAtMs": 101_000 + i * 2000,
            "plannedSec": 60, "actualFocusSec": 60, "overtimeSec": 0, "pausedSec": 0,
            "status": "completed", "note": null,
            "updatedAtMs": 100_000 + i * 2000, "deletedAtMs": null
        }));
    }
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/api/v1/sync/push",
        Some(&token),
        Some(json!({
            "tags": many_tags,
            "sessions": many_sessions,
            "settings": [
                { "key": "cue_mode", "value": "vibrate", "updatedAtMs": 900_000 }
            ]
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);

    let mut since = 0u64;
    let mut seen_tag_ids = std::collections::HashSet::new();
    let mut seen_session_ids = std::collections::HashSet::new();
    let mut seen_setting_keys = std::collections::HashSet::new();
    let mut pages = 0;
    loop {
        pages += 1;
        let (st, page) = send_json(
            &app,
            Method::GET,
            &format!("/api/v1/sync/changes?since={since}&limit=500"),
            Some(&token),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        for t in page["tags"].as_array().unwrap() {
            seen_tag_ids.insert(t["id"].as_str().unwrap().to_string());
        }
        for s in page["sessions"].as_array().unwrap() {
            seen_session_ids.insert(s["id"].as_str().unwrap().to_string());
        }
        for st_item in page["settings"].as_array().unwrap() {
            seen_setting_keys.insert(st_item["key"].as_str().unwrap().to_string());
        }
        let next_seq = page["latestSeq"].as_u64().unwrap();
        assert!(next_seq >= since);
        since = next_seq;
        if !page["hasMore"].as_bool().unwrap() {
            break;
        }
        assert!(pages < 5, "pagination loop did not terminate");
    }

    assert!(pages >= 2, "expected multi-page pull for >500 records");
    assert_eq!(seen_tag_ids.len(), 262);
    assert_eq!(seen_session_ids.len(), 281);
    assert_eq!(seen_setting_keys.len(), 2);
}

#[tokio::test]
async fn interrupt_reasons_sync_dedup_delete_and_four_table_pagination() {
    let db = ServerDb::open_in_memory().unwrap();
    let app = build_router(AppState::new(db, make_test_config(true, None)));
    let auth = register_user(&app, "carol", "password-123", "dev-c").await;
    let token = auth["accessToken"].as_str().unwrap();

    // Push two active interrupt reasons with identical case-insensitive names, plus an early_ended
    // session referencing the loser and a completed session attempting to attach a reason.
    let (st, push_res) = send_json(
        &app,
        Method::POST,
        "/api/v1/sync/push",
        Some(token),
        Some(json!({
            "interruptReasons": [
                {
                    "id": "ir-older", "name": "临时会议", "createdAtMs": 1000,
                    "archivedAtMs": null, "sortOrder": 0, "updatedAtMs": 2000, "deletedAtMs": null
                },
                {
                    "id": "ir-newer", "name": "临时会议", "createdAtMs": 2000,
                    "archivedAtMs": null, "sortOrder": 1, "updatedAtMs": 2500, "deletedAtMs": null
                }
            ],
            "sessions": [
                {
                    "id": "ee-1", "tagId": null, "startedAtMs": 10000, "endedAtMs": 610000,
                    "plannedSec": 1500, "actualFocusSec": 600, "overtimeSec": 0, "pausedSec": 0,
                    "status": "early_ended", "note": "拉会", "interruptReasonId": "ir-newer",
                    "updatedAtMs": 3000, "deletedAtMs": null
                },
                {
                    "id": "comp-1", "tagId": null, "startedAtMs": 700000, "endedAtMs": 2200000,
                    "plannedSec": 1500, "actualFocusSec": 1500, "overtimeSec": 0, "pausedSec": 0,
                    "status": "completed", "note": null, "interruptReasonId": "ir-older",
                    "updatedAtMs": 3100, "deletedAtMs": null
                }
            ]
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(
        push_res["acceptedInterruptReasonIds"]
            .as_array()
            .unwrap()
            .len(),
        2
    );

    let (st, changes) = send_json(
        &app,
        Method::GET,
        "/api/v1/sync/changes?since=0&limit=500",
        Some(token),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let reasons = changes["interruptReasons"].as_array().unwrap();
    let winner = reasons.iter().find(|r| r["id"] == "ir-older").unwrap();
    let loser = reasons.iter().find(|r| r["id"] == "ir-newer").unwrap();
    assert!(winner["deletedAtMs"].is_null());
    assert!(!loser["deletedAtMs"].is_null());

    let sessions = changes["sessions"].as_array().unwrap();
    let ee1 = sessions.iter().find(|s| s["id"] == "ee-1").unwrap();
    let comp1 = sessions.iter().find(|s| s["id"] == "comp-1").unwrap();
    assert_eq!(ee1["interruptReasonId"], "ir-older");
    assert!(comp1["interruptReasonId"].is_null());

    // Soft-deleting the winning reason clears linked early_ended session references.
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/api/v1/sync/push",
        Some(token),
        Some(json!({
            "interruptReasons": [
                {
                    "id": "ir-older", "name": "临时会议", "createdAtMs": 1000,
                    "archivedAtMs": null, "sortOrder": 0, "updatedAtMs": 5000, "deletedAtMs": 5000
                }
            ]
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);

    let (st, after_del) = send_json(
        &app,
        Method::GET,
        "/api/v1/sync/changes?since=0&limit=500",
        Some(token),
        None,
    )
    .await;
    assert_eq!(st, StatusCode::OK);
    let ee1_after = after_del["sessions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] == "ee-1")
        .unwrap();
    assert!(ee1_after["interruptReasonId"].is_null());

    // Verify gapless pagination across all 4 tables (tags, interruptReasons, sessions, settings).
    let mut bulk_reasons = Vec::new();
    for i in 0..20 {
        bulk_reasons.push(json!({
            "id": format!("bulk-ir-{i}"), "name": format!("原因{i}"),
            "createdAtMs": 10_000 + i, "archivedAtMs": null, "sortOrder": i,
            "updatedAtMs": 10_000 + i, "deletedAtMs": null
        }));
    }
    let mut bulk_tags = Vec::new();
    for i in 0..20 {
        bulk_tags.push(json!({
            "id": format!("bulk-t-{i}"), "name": format!("事项{i}"), "colorKey": "stone",
            "createdAtMs": 10_000 + i, "archivedAtMs": null, "sortOrder": i,
            "updatedAtMs": 10_000 + i, "deletedAtMs": null
        }));
    }
    let (st, _) = send_json(
        &app,
        Method::POST,
        "/api/v1/sync/push",
        Some(token),
        Some(json!({
            "tags": bulk_tags,
            "interruptReasons": bulk_reasons,
            "settings": [{ "key": "grace_sec", "value": "30", "updatedAtMs": 20_000 }]
        })),
    )
    .await;
    assert_eq!(st, StatusCode::OK);

    let mut since = 0u64;
    let mut seen_reasons = std::collections::HashSet::new();
    let mut seen_tags = std::collections::HashSet::new();
    loop {
        let (st, page) = send_json(
            &app,
            Method::GET,
            &format!("/api/v1/sync/changes?since={since}&limit=12"),
            Some(token),
            None,
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        for r in page["interruptReasons"].as_array().unwrap() {
            seen_reasons.insert(r["id"].as_str().unwrap().to_string());
        }
        for t in page["tags"].as_array().unwrap() {
            seen_tags.insert(t["id"].as_str().unwrap().to_string());
        }
        since = page["latestSeq"].as_u64().unwrap();
        if !page["hasMore"].as_bool().unwrap() {
            break;
        }
    }
    assert_eq!(seen_reasons.len(), 22);
    assert_eq!(seen_tags.len(), 20);
}

#[test]
fn server_db_migrates_legacy_sync_sessions_without_interrupt_reason_id() {
    let dir = std::env::temp_dir().join(format!("flowis-srv-mig-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let db_path = dir.join("flowis-server.db");
    {
        let conn = rusqlite::Connection::open(&db_path).unwrap();
        conn.execute_batch(
            "
            CREATE TABLE users (
                id TEXT PRIMARY KEY, username TEXT NOT NULL, username_normalized TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL, created_at_ms INTEGER NOT NULL, updated_at_ms INTEGER NOT NULL
            );
            CREATE TABLE user_seq (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, last_seq INTEGER NOT NULL DEFAULT 0);
            CREATE TABLE sync_sessions (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                id TEXT NOT NULL, tag_id TEXT NULL, started_at_ms INTEGER NOT NULL, ended_at_ms INTEGER NOT NULL,
                planned_sec INTEGER NOT NULL, actual_focus_sec INTEGER NOT NULL, overtime_sec INTEGER NOT NULL,
                paused_sec INTEGER NOT NULL, status TEXT NOT NULL, note TEXT NULL,
                updated_at_ms INTEGER NOT NULL, deleted_at_ms INTEGER NULL, server_seq INTEGER NOT NULL,
                PRIMARY KEY (user_id, id)
            );
            INSERT INTO users VALUES ('u1', 'olduser', 'olduser', 'hash', 1000, 1000);
            INSERT INTO user_seq VALUES ('u1', 1);
            INSERT INTO sync_sessions VALUES ('u1', 's1', NULL, 1000, 601000, 1500, 600, 0, 0, 'early_ended', 'old', 601000, NULL, 1);
            ",
        )
        .unwrap();
    }

    let db = ServerDb::open(&db_path).unwrap();
    let pulled = db.pull_changes("u1", 0, 100, 900_000).unwrap();
    assert_eq!(pulled.sessions.len(), 1);
    assert_eq!(pulled.sessions[0].interrupt_reason_id, None);
    assert!(pulled.interrupt_reasons.is_empty());

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn jwt_secret_auto_persists_with_0600_and_reuses_value() {
    let dir = std::env::temp_dir().join(format!("flowis-secret-test-{}", uuid::Uuid::new_v4()));
    let s1 = load_or_create_jwt_secret(&dir).unwrap();
    let s2 = load_or_create_jwt_secret(&dir).unwrap();
    assert_eq!(s1, s2);
    assert!(s1.len() >= 32);

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(dir.join(".jwt_secret"))
            .unwrap()
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(mode, 0o600);
    }
    let _ = std::fs::remove_dir_all(&dir);
}
