pub mod auth;
pub mod config;
pub mod db;
pub mod rate_limit;
pub mod sync;

use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::Arc;

use axum::extract::{ConnectInfo, Path, State};
use axum::http::{header, Extensions, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use tower_http::limit::RequestBodyLimitLayer;
use uuid::Uuid;

use crate::auth::{
    constant_time_eq, generate_refresh_token, hash_password, hash_token, normalize_device_name,
    sign_access_token, validate_password, validate_username, verify_access_token, verify_password,
    REFRESH_TOKEN_TTL_MS,
};
use crate::config::ServerConfig;
use crate::db::{now_epoch_ms, AuthSessionRecord, DbError, ServerDb};
use crate::rate_limit::RateLimiter;

#[derive(Clone)]
pub struct AppState {
    pub db: Arc<ServerDb>,
    pub config: Arc<ServerConfig>,
    pub auth_limiter: Arc<RateLimiter>,
}

impl AppState {
    pub fn new(db: ServerDb, config: ServerConfig) -> Self {
        Self {
            db: Arc::new(db),
            config: Arc::new(config),
            auth_limiter: Arc::new(RateLimiter::auth_default()),
        }
    }
}

#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub code: &'static str,
    pub message: String,
}

impl ApiError {
    pub fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            status,
            code,
            message: message.into(),
        }
    }

    pub fn unauthorized(message: impl Into<String>) -> Self {
        Self::new(StatusCode::UNAUTHORIZED, "unauthorized", message)
    }

    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, "bad_request", message)
    }
}

impl From<DbError> for ApiError {
    fn from(err: DbError) -> Self {
        match err {
            DbError::Invalid(m) => Self::new(StatusCode::BAD_REQUEST, "invalid_input", m),
            DbError::NotFound(m) => Self::new(StatusCode::NOT_FOUND, "not_found", m),
            DbError::Conflict(m) => Self::new(StatusCode::CONFLICT, "conflict", m),
            DbError::Sql(e) => {
                eprintln!("[flowis-server] db error: {e}");
                Self::new(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "db_error",
                    "服务端数据库错误",
                )
            }
            DbError::Lock => Self::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "internal_error",
                "服务端内部锁错误",
            ),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let body = serde_json::json!({
            "error": self.message,
            "code": self.code,
        });
        (self.status, Json(body)).into_response()
    }
}

pub struct AuthContext {
    pub user_id: String,
    pub session_id: String,
    pub username: String,
}

pub fn extract_bearer(headers: &HeaderMap) -> Option<&str> {
    let raw = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let mut parts = raw.splitn(2, ' ');
    let scheme = parts.next()?;
    let token = parts.next()?.trim();
    if scheme.eq_ignore_ascii_case("bearer") && !token.is_empty() {
        Some(token)
    } else {
        None
    }
}

pub fn authenticate(state: &AppState, headers: &HeaderMap) -> Result<AuthContext, ApiError> {
    let token = extract_bearer(headers).ok_or_else(|| ApiError::unauthorized("缺少访问令牌"))?;
    let claims = verify_access_token(&state.config.jwt_secret, token)
        .map_err(|_| ApiError::unauthorized("登录态无效或已过期"))?;
    let now_ms = now_epoch_ms();
    if !state
        .db
        .is_auth_session_active(&claims.sid, &claims.sub, now_ms)?
    {
        return Err(ApiError::unauthorized("会话已失效，请重新登录"));
    }
    Ok(AuthContext {
        user_id: claims.sub,
        session_id: claims.sid,
        username: claims.usr,
    })
}

fn client_ip(headers: &HeaderMap, extensions: &Extensions) -> IpAddr {
    if let Some(forwarded) = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .and_then(|s| s.trim().parse::<IpAddr>().ok())
    {
        return forwarded;
    }
    if let Some(real_ip) = headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<IpAddr>().ok())
    {
        return real_ip;
    }
    extensions
        .get::<ConnectInfo<SocketAddr>>()
        .map(|ci| ci.0.ip())
        .unwrap_or(IpAddr::V4(Ipv4Addr::LOCALHOST))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ServerInfoResponse {
    service: &'static str,
    api_version: u32,
    server_version: &'static str,
    registration_allowed: bool,
    invite_code_required: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RegisterRequest {
    username: String,
    password: String,
    device_id: String,
    device_name: Option<String>,
    invite_code: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginRequest {
    username: String,
    password: String,
    device_id: String,
    device_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RefreshRequest {
    refresh_token: String,
    #[allow(dead_code)]
    device_id: Option<String>,
    device_name: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct LogoutRequest {
    refresh_token: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct UserPayload {
    id: String,
    username: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AuthResponse {
    user: UserPayload,
    session_id: String,
    access_token: String,
    access_expires_at_ms: i64,
    refresh_token: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChangePasswordRequest {
    current_password: String,
    new_password: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeleteAccountRequest {
    password: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DeviceSessionPayload {
    id: String,
    device_id: String,
    device_name: String,
    created_at_ms: i64,
    last_used_at_ms: i64,
    expires_at_ms: i64,
    is_current: bool,
}

async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "ok": true }))
}

async fn server_info(State(state): State<AppState>) -> Json<ServerInfoResponse> {
    Json(ServerInfoResponse {
        service: "flowis-sync",
        api_version: 1,
        server_version: env!("CARGO_PKG_VERSION"),
        registration_allowed: state.config.allow_registration,
        invite_code_required: state.config.invite_code.is_some(),
    })
}

async fn register(
    State(state): State<AppState>,
    headers: HeaderMap,
    extensions: Extensions,
    Json(req): Json<RegisterRequest>,
) -> Result<(StatusCode, Json<AuthResponse>), ApiError> {
    if !state
        .auth_limiter
        .check_and_record(client_ip(&headers, &extensions))
    {
        return Err(ApiError::new(
            StatusCode::TOO_MANY_REQUESTS,
            "rate_limited",
            "请求过于频繁，请稍后再试",
        ));
    }
    if !state.config.allow_registration {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "registration_disabled",
            "此服务器已关闭新用户注册",
        ));
    }
    if let Some(ref expected) = state.config.invite_code {
        let provided = req.invite_code.as_deref().unwrap_or("").trim();
        if provided.is_empty() || !constant_time_eq(expected, provided) {
            return Err(ApiError::new(
                StatusCode::FORBIDDEN,
                "invalid_invite_code",
                "邀请码不正确",
            ));
        }
    }

    let username = validate_username(&req.username).map_err(ApiError::bad_request)?;
    validate_password(&req.password).map_err(ApiError::bad_request)?;
    let device_id = req.device_id.trim();
    if device_id.is_empty() || device_id.len() > 128 {
        return Err(ApiError::bad_request("设备标识无效"));
    }
    let device_name = normalize_device_name(req.device_name.as_deref());
    let password_hash = hash_password(&req.password).map_err(ApiError::bad_request)?;
    let now_ms = now_epoch_ms();
    let user_id = Uuid::new_v4().to_string();
    let user = state
        .db
        .create_user(&user_id, &username, &password_hash, now_ms)?;

    let refresh_token = generate_refresh_token();
    let session_id = Uuid::new_v4().to_string();
    let session = AuthSessionRecord {
        id: session_id.clone(),
        user_id: user.id.clone(),
        refresh_token_hash: hash_token(&refresh_token),
        device_id: device_id.to_string(),
        device_name,
        created_at_ms: now_ms,
        last_used_at_ms: now_ms,
        expires_at_ms: now_ms.saturating_add(REFRESH_TOKEN_TTL_MS),
        revoked_at_ms: None,
    };
    state.db.create_auth_session(&session)?;

    let (access_token, access_expires_at_ms) = sign_access_token(
        &state.config.jwt_secret,
        &user.id,
        &session_id,
        &user.username,
        now_ms,
    )
    .map_err(|e| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "token_error", e))?;

    Ok((
        StatusCode::CREATED,
        Json(AuthResponse {
            user: UserPayload {
                id: user.id,
                username: user.username,
            },
            session_id,
            access_token,
            access_expires_at_ms,
            refresh_token,
        }),
    ))
}

async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    extensions: Extensions,
    Json(req): Json<LoginRequest>,
) -> Result<Json<AuthResponse>, ApiError> {
    if !state
        .auth_limiter
        .check_and_record(client_ip(&headers, &extensions))
    {
        return Err(ApiError::new(
            StatusCode::TOO_MANY_REQUESTS,
            "rate_limited",
            "请求过于频繁，请稍后再试",
        ));
    }

    let user = state
        .db
        .find_user_by_username(&req.username)?
        .ok_or_else(|| ApiError::unauthorized("用户名或密码错误"))?;

    if !verify_password(&req.password, &user.password_hash) {
        return Err(ApiError::unauthorized("用户名或密码错误"));
    }

    let device_id = req.device_id.trim();
    if device_id.is_empty() || device_id.len() > 128 {
        return Err(ApiError::bad_request("设备标识无效"));
    }
    let device_name = normalize_device_name(req.device_name.as_deref());
    let now_ms = now_epoch_ms();
    let refresh_token = generate_refresh_token();
    let session_id = Uuid::new_v4().to_string();

    state.db.create_auth_session(&AuthSessionRecord {
        id: session_id.clone(),
        user_id: user.id.clone(),
        refresh_token_hash: hash_token(&refresh_token),
        device_id: device_id.to_string(),
        device_name,
        created_at_ms: now_ms,
        last_used_at_ms: now_ms,
        expires_at_ms: now_ms.saturating_add(REFRESH_TOKEN_TTL_MS),
        revoked_at_ms: None,
    })?;

    let (access_token, access_expires_at_ms) = sign_access_token(
        &state.config.jwt_secret,
        &user.id,
        &session_id,
        &user.username,
        now_ms,
    )
    .map_err(|e| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "token_error", e))?;

    Ok(Json(AuthResponse {
        user: UserPayload {
            id: user.id,
            username: user.username,
        },
        session_id,
        access_token,
        access_expires_at_ms,
        refresh_token,
    }))
}

async fn refresh(
    State(state): State<AppState>,
    Json(req): Json<RefreshRequest>,
) -> Result<Json<AuthResponse>, ApiError> {
    let old_token = req.refresh_token.trim();
    if old_token.is_empty() {
        return Err(ApiError::unauthorized("缺少刷新令牌"));
    }
    let now_ms = now_epoch_ms();
    let new_refresh = generate_refresh_token();
    let old_hash = hash_token(old_token);
    let new_hash = hash_token(&new_refresh);
    let new_expires = now_ms.saturating_add(REFRESH_TOKEN_TTL_MS);

    let Some((session, user)) = state.db.rotate_refresh_token(
        &old_hash,
        &new_hash,
        new_expires,
        req.device_name.as_deref(),
        now_ms,
    )?
    else {
        return Err(ApiError::unauthorized("登录态已过期，请重新登录"));
    };

    let (access_token, access_expires_at_ms) = sign_access_token(
        &state.config.jwt_secret,
        &user.id,
        &session.id,
        &user.username,
        now_ms,
    )
    .map_err(|e| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "token_error", e))?;

    Ok(Json(AuthResponse {
        user: UserPayload {
            id: user.id,
            username: user.username,
        },
        session_id: session.id,
        access_token,
        access_expires_at_ms,
        refresh_token: new_refresh,
    }))
}

async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
    payload: Option<Json<LogoutRequest>>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let now_ms = now_epoch_ms();
    if let Some(Json(req)) = payload {
        if let Some(rt) = req
            .refresh_token
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            state
                .db
                .revoke_session_by_refresh_hash(&hash_token(rt), now_ms)?;
        }
    }
    if let Some(token) = extract_bearer(&headers) {
        if let Ok(claims) = verify_access_token(&state.config.jwt_secret, token) {
            let _ = state
                .db
                .revoke_session_by_id(&claims.sub, &claims.sid, now_ms);
        }
    }
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn account_me(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<UserPayload>, ApiError> {
    let auth = authenticate(&state, &headers)?;
    let user = state
        .db
        .find_user_by_id(&auth.user_id)?
        .ok_or_else(|| ApiError::unauthorized("账号不存在"))?;
    Ok(Json(UserPayload {
        id: user.id,
        username: user.username,
    }))
}

async fn change_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ChangePasswordRequest>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let auth = authenticate(&state, &headers)?;
    validate_password(&req.new_password).map_err(ApiError::bad_request)?;

    let user = state
        .db
        .find_user_by_id(&auth.user_id)?
        .ok_or_else(|| ApiError::unauthorized("账号不存在"))?;
    if !verify_password(&req.current_password, &user.password_hash) {
        return Err(ApiError::unauthorized("当前密码不正确"));
    }

    let new_hash = hash_password(&req.new_password).map_err(ApiError::bad_request)?;
    state.db.update_password_and_revoke_sessions(
        &auth.user_id,
        &new_hash,
        Some(&auth.session_id),
        now_epoch_ms(),
    )?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn list_sessions(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<DeviceSessionPayload>>, ApiError> {
    let auth = authenticate(&state, &headers)?;
    let sessions = state
        .db
        .list_active_sessions(&auth.user_id, now_epoch_ms())?;
    let payload = sessions
        .into_iter()
        .map(|s| DeviceSessionPayload {
            is_current: s.id == auth.session_id,
            id: s.id,
            device_id: s.device_id,
            device_name: s.device_name,
            created_at_ms: s.created_at_ms,
            last_used_at_ms: s.last_used_at_ms,
            expires_at_ms: s.expires_at_ms,
        })
        .collect();
    Ok(Json(payload))
}

async fn revoke_session(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(session_id): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let auth = authenticate(&state, &headers)?;
    let revoked = state
        .db
        .revoke_session_by_id(&auth.user_id, &session_id, now_epoch_ms())?;
    if !revoked {
        return Err(ApiError::new(
            StatusCode::NOT_FOUND,
            "not_found",
            "会话不存在或已下线",
        ));
    }
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn delete_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<DeleteAccountRequest>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let auth = authenticate(&state, &headers)?;
    let user = state
        .db
        .find_user_by_id(&auth.user_id)?
        .ok_or_else(|| ApiError::unauthorized("账号不存在"))?;
    if !verify_password(&req.password, &user.password_hash) {
        return Err(ApiError::unauthorized("密码不正确，无法注销账号"));
    }
    state.db.delete_user(&auth.user_id)?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

pub fn build_router(state: AppState) -> Router {
    let max_body = state.config.max_body_bytes;
    Router::new()
        .route("/api/v1/health", get(health))
        .route("/api/v1/server-info", get(server_info))
        .route("/api/v1/auth/register", post(register))
        .route("/api/v1/auth/login", post(login))
        .route("/api/v1/auth/refresh", post(refresh))
        .route("/api/v1/auth/logout", post(logout))
        .route("/api/v1/account/me", get(account_me))
        .route("/api/v1/account/password", post(change_password))
        .route("/api/v1/account/sessions", get(list_sessions))
        .route("/api/v1/account/sessions/{id}", delete(revoke_session))
        .route("/api/v1/account", delete(delete_account))
        .route("/api/v1/sync/changes", get(sync::get_changes))
        .route("/api/v1/sync/push", post(sync::post_push))
        .layer(RequestBodyLimitLayer::new(max_body))
        .with_state(state)
}

pub async fn serve_on_listener(
    listener: tokio::net::TcpListener,
    router: Router,
) -> Result<(), std::io::Error> {
    axum::serve(
        listener,
        router.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await
}
