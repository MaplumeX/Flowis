use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::path::Path;
use std::time::Duration;

use reqwest::{Client, Method, StatusCode};
use serde::Deserialize;
use thiserror::Error;
use tokio::sync::Mutex as AsyncMutex;
use url::{Host, Url};

use crate::credentials::{CredentialStore, StoredCredentials};
use crate::db::Database;
use crate::models::{
    AccountState, AuthActionResult, AuthDeviceSession, HttpSecurityLevel, LoginAccountInput,
    RegisterAccountInput, ServerInfo, SyncChangesBatch, SyncDirtyBatch, SyncResult,
    SyncStateRecord,
};
use crate::timer::now_epoch_ms;

const SYNC_PULL_LIMIT: usize = 500;
const SYNC_PUSH_LIMIT: usize = 200;
const ACCESS_REFRESH_LEEWAY_MS: i64 = 60_000;

#[derive(Debug, Error)]
pub enum SyncError {
    #[error("{0}")]
    InvalidUrl(String),
    #[error("{0}")]
    InsecureHttpBlocked(String),
    #[error("登录态已过期，请重新登录")]
    SessionExpired,
    #[error("{0}")]
    Remote(String),
    #[error("网络连接失败：{0}")]
    Network(String),
    #[error("{0}")]
    Local(String),
}

impl SyncError {
    pub fn into_user_message(self) -> String {
        self.to_string()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NormalizedServerUrl {
    pub url: String,
    pub security: HttpSecurityLevel,
}

fn is_private_ipv4(ip: Ipv4Addr) -> bool {
    let octets = ip.octets();
    ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        // RFC 6598 CGNAT range used by Tailscale (100.64.0.0/10)
        || (octets[0] == 100 && (64..=127).contains(&octets[1]))
}

fn is_private_ipv6(ip: Ipv6Addr) -> bool {
    let seg0 = ip.segments()[0];
    ip.is_loopback()
        // Unique Local Address fc00::/7
        || (seg0 & 0xfe00) == 0xfc00
        // Link-local fe80::/10
        || (seg0 & 0xffc0) == 0xfe80
}

fn is_lan_host(host: Option<Host<&str>>) -> bool {
    match host {
        Some(Host::Ipv4(ip)) => is_private_ipv4(ip),
        Some(Host::Ipv6(ip)) => is_private_ipv6(ip),
        Some(Host::Domain(domain)) => {
            let lower = domain.to_ascii_lowercase();
            lower == "localhost"
                || lower.ends_with(".localhost")
                || lower.ends_with(".local")
                || lower.ends_with(".lan")
                || lower.ends_with(".internal")
                || lower.ends_with(".ts.net")
                || lower.parse::<IpAddr>().is_ok_and(|ip| match ip {
                    IpAddr::V4(v4) => is_private_ipv4(v4),
                    IpAddr::V6(v6) => is_private_ipv6(v6),
                })
        }
        None => false,
    }
}

pub fn normalize_and_classify_server_url(raw: &str) -> Result<NormalizedServerUrl, SyncError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(SyncError::InvalidUrl("请输入服务器地址".to_string()));
    }
    let parsed = Url::parse(trimmed).map_err(|_| {
        SyncError::InvalidUrl(
            "服务器地址格式无效，请输入完整 URL（如 https://flowis.example.com）".to_string(),
        )
    })?;

    let scheme = parsed.scheme();
    if scheme != "https" && scheme != "http" {
        return Err(SyncError::InvalidUrl(
            "仅支持 https:// 或 http:// 服务器地址".to_string(),
        ));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(SyncError::InvalidUrl(
            "服务器地址不能包含内嵌用户名或密码".to_string(),
        ));
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err(SyncError::InvalidUrl(
            "服务器地址不能包含查询参数或锚点".to_string(),
        ));
    }
    if parsed.host().is_none() {
        return Err(SyncError::InvalidUrl("服务器地址缺少主机名".to_string()));
    }

    let security = if scheme == "https" {
        HttpSecurityLevel::Https
    } else if is_lan_host(parsed.host()) {
        HttpSecurityLevel::LanHttp
    } else {
        HttpSecurityLevel::PublicHttp
    };

    let mut normalized = parsed.to_string();
    while normalized.ends_with('/') {
        normalized.pop();
    }
    Ok(NormalizedServerUrl {
        url: normalized,
        security,
    })
}

fn ensure_transport_allowed(
    normalized: &NormalizedServerUrl,
    allow_insecure_http: bool,
) -> Result<(), SyncError> {
    if normalized.security != HttpSecurityLevel::Https && !allow_insecure_http {
        let msg = match normalized.security {
            HttpSecurityLevel::LanHttp => {
                "当前为局域网未加密 HTTP 地址，请先勾选确认允许明文 HTTP 连接"
            }
            HttpSecurityLevel::PublicHttp => {
                "当前为公网未加密 HTTP 地址，存在明文传输风险；请改用 HTTPS 或显式确认允许"
            }
            HttpSecurityLevel::Https => unreachable!(),
        };
        return Err(SyncError::InsecureHttpBlocked(msg.to_string()));
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteServerInfo {
    service: String,
    api_version: u32,
    server_version: String,
    registration_allowed: bool,
    invite_code_required: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteErrorBody {
    error: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteUser {
    id: String,
    username: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteAuthResponse {
    user: RemoteUser,
    session_id: String,
    access_token: String,
    access_expires_at_ms: i64,
    refresh_token: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemotePushAck {
    #[allow(dead_code)]
    latest_seq: u64,
    #[serde(default)]
    accepted_interrupt_reason_ids: Option<Vec<String>>,
}

fn default_device_name() -> String {
    #[cfg(target_os = "android")]
    {
        "Android 客户端".to_string()
    }
    #[cfg(target_os = "windows")]
    {
        "Windows 客户端".to_string()
    }
    #[cfg(target_os = "macos")]
    {
        "macOS 客户端".to_string()
    }
    #[cfg(target_os = "linux")]
    {
        "Linux 桌面端".to_string()
    }
    #[cfg(not(any(
        target_os = "android",
        target_os = "windows",
        target_os = "macos",
        target_os = "linux"
    )))]
    {
        "Flowis 客户端".to_string()
    }
}

fn map_reqwest_error(err: reqwest::Error) -> SyncError {
    if err.is_timeout() {
        SyncError::Network("请求超时，请检查服务器地址与网络".to_string())
    } else if err.is_connect() {
        SyncError::Network("无法连接到服务器，请确认地址与端口可访问".to_string())
    } else {
        SyncError::Network(err.to_string())
    }
}

async fn parse_error_message(resp: reqwest::Response, fallback: &str) -> String {
    if let Ok(parsed) = resp.json::<RemoteErrorBody>().await {
        if let Some(msg) = parsed.error.filter(|s| !s.trim().is_empty()) {
            return msg;
        }
    }
    fallback.to_string()
}

pub struct SyncManager {
    client: Client,
    lan_client: Client,
    credentials: CredentialStore,
    sync_lock: AsyncMutex<()>,
}

impl SyncManager {
    pub fn from_data_dir(data_dir: &Path) -> Self {
        Self::new(CredentialStore::from_data_dir(data_dir))
    }

    pub fn in_memory_for_test() -> Self {
        Self::new(CredentialStore::in_memory())
    }

    fn new(credentials: CredentialStore) -> Self {
        // Pure Rust TLS via rustls-tls-webpki-roots avoids OpenSSL/native-tls on Android NDK.
        // See ADR 2026-12-19-self-hosted-account-and-sync.
        let client = Client::builder()
            .connect_timeout(Duration::from_secs(8))
            .timeout(Duration::from_secs(15))
            .build()
            .expect("failed to build reqwest client");
        // Bypass system HTTP_PROXY for LAN/loopback/Tailscale addresses so desktop proxies
        // with glob NO_PROXY entries (e.g. "127.*") never hijack local Docker sync traffic.
        let lan_client = Client::builder()
            .no_proxy()
            .connect_timeout(Duration::from_secs(8))
            .timeout(Duration::from_secs(15))
            .build()
            .expect("failed to build direct LAN reqwest client");
        Self {
            client,
            lan_client,
            credentials,
            sync_lock: AsyncMutex::new(()),
        }
    }

    fn client_for(&self, security: HttpSecurityLevel) -> &Client {
        if security == HttpSecurityLevel::LanHttp {
            &self.lan_client
        } else {
            &self.client
        }
    }

    fn client_for_url(&self, base_url: &str) -> &Client {
        let security = normalize_and_classify_server_url(base_url)
            .map(|n| n.security)
            .unwrap_or(HttpSecurityLevel::Https);
        self.client_for(security)
    }

    pub fn build_account_state(&self, db: &Database) -> Result<AccountState, SyncError> {
        let state = db
            .get_sync_state()
            .map_err(|e| SyncError::Local(e.to_string()))?;
        let pending_changes = db
            .count_pending_changes()
            .map_err(|e| SyncError::Local(e.to_string()))?;
        let http_security = state
            .server_url
            .as_deref()
            .and_then(|u| normalize_and_classify_server_url(u).ok())
            .map(|n| n.security);

        Ok(AccountState {
            logged_in: state.logged_in,
            server_url: state.server_url,
            http_security,
            allow_insecure_http: state.allow_insecure_http,
            user_id: state.user_id,
            username: state.username,
            device_id: state.device_id,
            pending_changes,
            last_synced_at_ms: state.last_synced_at_ms,
            last_sync_error: state.last_sync_error,
            session_expired: state.session_expired,
            last_owner_username: state.last_owner_username,
        })
    }

    pub async fn probe_server(
        &self,
        raw_url: &str,
        allow_insecure_http: bool,
    ) -> Result<ServerInfo, SyncError> {
        let normalized = normalize_and_classify_server_url(raw_url)?;
        ensure_transport_allowed(&normalized, allow_insecure_http)?;

        let url = format!("{}/api/v1/server-info", normalized.url);
        let resp = self
            .client_for(normalized.security)
            .get(&url)
            .send()
            .await
            .map_err(map_reqwest_error)?;
        if !resp.status().is_success() {
            let msg = parse_error_message(resp, "服务器检测失败，请确认地址是否正确").await;
            return Err(SyncError::Remote(msg));
        }
        let info: RemoteServerInfo = resp
            .json()
            .await
            .map_err(|_| SyncError::Remote("目标地址不是兼容的 Flowis 同步服务".to_string()))?;
        if info.service != "flowis-sync" || info.api_version != 1 {
            return Err(SyncError::Remote(
                "目标服务的 API 版本与当前客户端不兼容".to_string(),
            ));
        }
        Ok(ServerInfo {
            service: info.service,
            api_version: info.api_version,
            server_version: info.server_version,
            registration_allowed: info.registration_allowed,
            invite_code_required: info.invite_code_required,
            normalized_url: normalized.url,
            http_security: normalized.security,
        })
    }

    pub async fn register(
        &self,
        db: &Database,
        input: RegisterAccountInput,
    ) -> Result<AuthActionResult, SyncError> {
        let normalized = normalize_and_classify_server_url(&input.server_url)?;
        ensure_transport_allowed(&normalized, input.allow_insecure_http)?;
        let state = db
            .get_sync_state()
            .map_err(|e| SyncError::Local(e.to_string()))?;

        let device_name = input
            .device_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(default_device_name);

        let url = format!("{}/api/v1/auth/register", normalized.url);
        let resp = self
            .client_for(normalized.security)
            .post(&url)
            .json(&serde_json::json!({
                "username": input.username,
                "password": input.password,
                "deviceId": state.device_id,
                "deviceName": device_name,
                "inviteCode": input.invite_code,
            }))
            .send()
            .await
            .map_err(map_reqwest_error)?;
        if !resp.status().is_success() {
            let msg = parse_error_message(resp, "注册失败，请检查输入信息").await;
            return Err(SyncError::Remote(msg));
        }
        let auth: RemoteAuthResponse = resp
            .json()
            .await
            .map_err(|_| SyncError::Remote("服务端响应格式异常".to_string()))?;

        self.finalize_auth(
            db,
            state,
            normalized,
            input.allow_insecure_http,
            auth,
            input.confirm_local_wipe,
        )
        .await
    }

    pub async fn login(
        &self,
        db: &Database,
        input: LoginAccountInput,
    ) -> Result<AuthActionResult, SyncError> {
        let normalized = normalize_and_classify_server_url(&input.server_url)?;
        ensure_transport_allowed(&normalized, input.allow_insecure_http)?;
        let state = db
            .get_sync_state()
            .map_err(|e| SyncError::Local(e.to_string()))?;

        let device_name = input
            .device_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(default_device_name);

        let url = format!("{}/api/v1/auth/login", normalized.url);
        let resp = self
            .client_for(normalized.security)
            .post(&url)
            .json(&serde_json::json!({
                "username": input.username,
                "password": input.password,
                "deviceId": state.device_id,
                "deviceName": device_name,
            }))
            .send()
            .await
            .map_err(map_reqwest_error)?;
        if !resp.status().is_success() {
            let msg = parse_error_message(resp, "登录失败，请检查用户名或密码").await;
            return Err(SyncError::Remote(msg));
        }
        let auth: RemoteAuthResponse = resp
            .json()
            .await
            .map_err(|_| SyncError::Remote("服务端响应格式异常".to_string()))?;

        self.finalize_auth(
            db,
            state,
            normalized,
            input.allow_insecure_http,
            auth,
            input.confirm_local_wipe,
        )
        .await
    }

    async fn finalize_auth(
        &self,
        db: &Database,
        prev_state: SyncStateRecord,
        normalized: NormalizedServerUrl,
        allow_insecure_http: bool,
        auth: RemoteAuthResponse,
        confirm_local_wipe: bool,
    ) -> Result<AuthActionResult, SyncError> {
        let target_owner_key = format!("{}|{}", normalized.url, auth.user.id);
        let is_different_owner = prev_state
            .last_owner_key
            .as_deref()
            .is_some_and(|prev| prev != target_owner_key);
        let has_local = db
            .has_local_user_data()
            .map_err(|e| SyncError::Local(e.to_string()))?;

        // Block silent cross-account merging so switching users on one device never mixes records.
        // See ADR 2026-12-19-self-hosted-account-and-sync.
        if is_different_owner && has_local && !confirm_local_wipe {
            self.best_effort_logout(&normalized.url, &auth.access_token, &auth.refresh_token)
                .await;
            return Ok(AuthActionResult {
                status: "requires_local_wipe_confirmation".to_string(),
                previous_username: prev_state.last_owner_username,
                target_username: Some(auth.user.username),
                account_state: None,
                sync_result: None,
            });
        }

        if is_different_owner && confirm_local_wipe {
            if let Err(err) = db.wipe_local_user_data() {
                self.best_effort_logout(&normalized.url, &auth.access_token, &auth.refresh_token)
                    .await;
                return Err(SyncError::Local(err.to_string()));
            }
        }

        let same_owner = prev_state.last_owner_key.as_deref() == Some(target_owner_key.as_str());
        let next_state = SyncStateRecord {
            server_url: Some(normalized.url.clone()),
            allow_insecure_http,
            user_id: Some(auth.user.id),
            username: Some(auth.user.username.clone()),
            device_id: prev_state.device_id,
            logged_in: true,
            session_expired: false,
            last_pulled_seq: if same_owner {
                prev_state.last_pulled_seq
            } else {
                0
            },
            last_synced_at_ms: if same_owner {
                prev_state.last_synced_at_ms
            } else {
                None
            },
            last_sync_error: None,
            last_owner_key: Some(target_owner_key),
            last_owner_username: Some(auth.user.username),
        };

        let creds = StoredCredentials {
            access_token: auth.access_token,
            access_expires_at_ms: auth.access_expires_at_ms,
            refresh_token: auth.refresh_token,
            session_id: auth.session_id,
        };
        self.credentials.save(&creds).map_err(SyncError::Local)?;
        db.save_sync_state(&next_state)
            .map_err(|e| SyncError::Local(e.to_string()))?;

        if !same_owner {
            db.mark_all_local_dirty_for_first_sync(now_epoch_ms())
                .map_err(|e| SyncError::Local(e.to_string()))?;
        }

        let sync_result = self.sync_now(db).await.ok();
        let account_state = self.build_account_state(db)?;
        Ok(AuthActionResult {
            status: "ok".to_string(),
            previous_username: None,
            target_username: None,
            account_state: Some(account_state),
            sync_result,
        })
    }

    async fn best_effort_logout(&self, base_url: &str, access_token: &str, refresh_token: &str) {
        let url = format!("{base_url}/api/v1/auth/logout");
        let _ = self
            .client_for_url(base_url)
            .post(&url)
            .bearer_auth(access_token)
            .json(&serde_json::json!({ "refreshToken": refresh_token }))
            .send()
            .await;
    }

    async fn refresh_credentials(
        &self,
        db: &Database,
        base_url: &str,
        current: &StoredCredentials,
    ) -> Result<StoredCredentials, SyncError> {
        let url = format!("{base_url}/api/v1/auth/refresh");
        let resp = self
            .client_for_url(base_url)
            .post(&url)
            .json(&serde_json::json!({
                "refreshToken": current.refresh_token,
                "deviceName": default_device_name(),
            }))
            .send()
            .await
            .map_err(map_reqwest_error)?;

        if resp.status() == StatusCode::UNAUTHORIZED || resp.status() == StatusCode::FORBIDDEN {
            self.mark_session_expired(db)?;
            return Err(SyncError::SessionExpired);
        }
        if !resp.status().is_success() {
            let msg = parse_error_message(resp, "刷新登录态失败").await;
            return Err(SyncError::Remote(msg));
        }
        let refreshed: RemoteAuthResponse = resp
            .json()
            .await
            .map_err(|_| SyncError::Remote("刷新响应格式异常".to_string()))?;
        let next = StoredCredentials {
            access_token: refreshed.access_token,
            access_expires_at_ms: refreshed.access_expires_at_ms,
            refresh_token: refreshed.refresh_token,
            session_id: refreshed.session_id,
        };
        self.credentials.save(&next).map_err(SyncError::Local)?;
        Ok(next)
    }

    fn mark_session_expired(&self, db: &Database) -> Result<(), SyncError> {
        let _ = self.credentials.clear();
        let mut state = db
            .get_sync_state()
            .map_err(|e| SyncError::Local(e.to_string()))?;
        state.session_expired = true;
        state.last_sync_error = Some("登录态已过期，请重新登录".to_string());
        db.save_sync_state(&state)
            .map_err(|e| SyncError::Local(e.to_string()))?;
        Ok(())
    }

    async fn authed_request(
        &self,
        db: &Database,
        base_url: &str,
        method: Method,
        path: &str,
        json_body: Option<serde_json::Value>,
    ) -> Result<reqwest::Response, SyncError> {
        let mut creds = self
            .credentials
            .load()
            .map_err(SyncError::Local)?
            .ok_or_else(|| {
                let _ = self.mark_session_expired(db);
                SyncError::SessionExpired
            })?;

        if creds.access_expires_at_ms <= now_epoch_ms().saturating_add(ACCESS_REFRESH_LEEWAY_MS) {
            creds = self.refresh_credentials(db, base_url, &creds).await?;
        }

        let url = format!("{base_url}{path}");
        let mut req = self
            .client_for_url(base_url)
            .request(method.clone(), &url)
            .bearer_auth(&creds.access_token);
        if let Some(ref body) = json_body {
            req = req.json(body);
        }
        let resp = req.send().await.map_err(map_reqwest_error)?;
        if resp.status() != StatusCode::UNAUTHORIZED {
            return Ok(resp);
        }

        // Reactive single retry after rotating the refresh token on 401.
        let refreshed = self.refresh_credentials(db, base_url, &creds).await?;
        let mut retry_req = self
            .client_for_url(base_url)
            .request(method, &url)
            .bearer_auth(&refreshed.access_token);
        if let Some(body) = json_body {
            retry_req = retry_req.json(&body);
        }
        let retry_resp = retry_req.send().await.map_err(map_reqwest_error)?;
        if retry_resp.status() == StatusCode::UNAUTHORIZED {
            self.mark_session_expired(db)?;
            return Err(SyncError::SessionExpired);
        }
        Ok(retry_resp)
    }

    pub async fn sync_now(&self, db: &Database) -> Result<SyncResult, SyncError> {
        let _guard = self.sync_lock.lock().await;
        let state = db
            .get_sync_state()
            .map_err(|e| SyncError::Local(e.to_string()))?;
        if !state.logged_in {
            return Err(SyncError::Local("尚未登录同步账号".to_string()));
        }
        if state.session_expired {
            return Err(SyncError::SessionExpired);
        }
        let raw_url = state
            .server_url
            .clone()
            .ok_or_else(|| SyncError::Local("缺少服务器地址配置".to_string()))?;
        let normalized = normalize_and_classify_server_url(&raw_url)?;
        ensure_transport_allowed(&normalized, state.allow_insecure_http)?;

        let result = self.run_pull_push_pull(db, &normalized.url).await;
        match result {
            Ok((pushed_count, pulled_count, latest_seq)) => {
                let synced_at = now_epoch_ms();
                let mut updated = db
                    .get_sync_state()
                    .map_err(|e| SyncError::Local(e.to_string()))?;
                updated.last_pulled_seq = latest_seq;
                updated.last_synced_at_ms = Some(synced_at);
                updated.last_sync_error = None;
                db.save_sync_state(&updated)
                    .map_err(|e| SyncError::Local(e.to_string()))?;
                let account_state = self.build_account_state(db)?;
                Ok(SyncResult {
                    pushed_count,
                    pulled_count,
                    latest_seq,
                    synced_at_ms: synced_at,
                    account_state,
                })
            }
            Err(err) => {
                let msg = err.to_string();
                if let Ok(mut updated) = db.get_sync_state() {
                    if !matches!(err, SyncError::SessionExpired) {
                        updated.last_sync_error = Some(msg.clone());
                        let _ = db.save_sync_state(&updated);
                    }
                }
                Err(err)
            }
        }
    }

    async fn run_pull_push_pull(
        &self,
        db: &Database,
        base_url: &str,
    ) -> Result<(u64, u64, u64), SyncError> {
        let mut total_pulled = self.pull_all_pages(db, base_url).await?;
        let total_pushed = self.push_all_dirty(db, base_url).await?;
        if total_pushed > 0 {
            // Pull once more to advance past our own pushed seqs and receive any server-side
            // canonical merge/LWW winners.
            total_pulled += self.pull_all_pages(db, base_url).await?;
        }
        let latest_seq = db
            .get_sync_state()
            .map_err(|e| SyncError::Local(e.to_string()))?
            .last_pulled_seq;
        Ok((total_pushed, total_pulled, latest_seq))
    }

    async fn pull_all_pages(&self, db: &Database, base_url: &str) -> Result<u64, SyncError> {
        let mut pulled_total: u64 = 0;
        for _ in 0..100 {
            let since = db
                .get_sync_state()
                .map_err(|e| SyncError::Local(e.to_string()))?
                .last_pulled_seq;
            let is_initial_pull = since == 0;
            let path = format!("/api/v1/sync/changes?since={since}&limit={SYNC_PULL_LIMIT}");
            let resp = self
                .authed_request(db, base_url, Method::GET, &path, None)
                .await?;
            if !resp.status().is_success() {
                let msg = parse_error_message(resp, "拉取云端变更失败").await;
                return Err(SyncError::Remote(msg));
            }
            let batch: SyncChangesBatch = resp
                .json()
                .await
                .map_err(|_| SyncError::Remote("拉取响应格式异常".to_string()))?;
            let has_more = batch.has_more;
            let applied = db
                .apply_remote_changes(&batch, is_initial_pull, now_epoch_ms())
                .map_err(|e| SyncError::Local(e.to_string()))?;
            pulled_total += applied;
            if !has_more {
                break;
            }
        }
        Ok(pulled_total)
    }

    async fn push_all_dirty(&self, db: &Database, base_url: &str) -> Result<u64, SyncError> {
        let mut pushed_total: u64 = 0;
        for _ in 0..100 {
            let batch: SyncDirtyBatch = db
                .collect_dirty_batch(SYNC_PUSH_LIMIT)
                .map_err(|e| SyncError::Local(e.to_string()))?;
            if batch.is_empty() {
                break;
            }

            let tag_marks: Vec<(String, i64)> = batch
                .tags
                .iter()
                .map(|t| (t.id.clone(), t.updated_at_ms))
                .collect();
            let reason_marks: Vec<(String, i64)> = batch
                .interrupt_reasons
                .iter()
                .map(|r| (r.id.clone(), r.updated_at_ms))
                .collect();
            let session_marks: Vec<(String, i64)> = batch
                .sessions
                .iter()
                .map(|s| (s.id.clone(), s.updated_at_ms))
                .collect();
            let setting_marks: Vec<(String, i64)> = batch
                .settings
                .iter()
                .map(|s| (s.key.clone(), s.updated_at_ms))
                .collect();
            let batch_count =
                (tag_marks.len() + reason_marks.len() + session_marks.len() + setting_marks.len())
                    as u64;
            let pushes_reasons = !batch.interrupt_reasons.is_empty()
                || batch
                    .sessions
                    .iter()
                    .any(|s| s.interrupt_reason_id.is_some());

            let body = serde_json::to_value(&batch).map_err(|e| SyncError::Local(e.to_string()))?;
            let resp = self
                .authed_request(db, base_url, Method::POST, "/api/v1/sync/push", Some(body))
                .await?;
            if !resp.status().is_success() {
                let msg = parse_error_message(resp, "推送本地变更失败").await;
                return Err(SyncError::Remote(msg));
            }
            let ack: RemotePushAck = resp
                .json()
                .await
                .map_err(|_| SyncError::Remote("推送响应格式异常".to_string()))?;
            // Refuse to clear sync_dirty when an un-upgraded server omits acceptedInterruptReasonIds
            // so custom interruption reasons and session links are never silently dropped.
            // See ADR 2026-12-20-custom-interruption-reasons-and-review.
            if pushes_reasons && ack.accepted_interrupt_reason_ids.is_none() {
                return Err(SyncError::Remote(
                    "当前同步服务端版本较旧，尚不支持早退原因同步，请升级服务端后重试".to_string(),
                ));
            }

            db.mark_pushed_clean(&tag_marks, &reason_marks, &session_marks, &setting_marks)
                .map_err(|e| SyncError::Local(e.to_string()))?;
            pushed_total += batch_count;
            if (batch_count as usize) < SYNC_PUSH_LIMIT {
                break;
            }
        }
        Ok(pushed_total)
    }

    pub async fn logout(
        &self,
        db: &Database,
        clear_local_data: bool,
    ) -> Result<AccountState, SyncError> {
        let _guard = self.sync_lock.lock().await;
        if clear_local_data
            && db
                .has_active_session()
                .map_err(|e| SyncError::Local(e.to_string()))?
        {
            return Err(SyncError::Local(
                "当前有进行中的专注，请先结束专注后再清除本机数据".to_string(),
            ));
        }

        let state = db
            .get_sync_state()
            .map_err(|e| SyncError::Local(e.to_string()))?;
        if let (Some(base_url), Ok(Some(creds))) =
            (state.server_url.as_deref(), self.credentials.load())
        {
            self.best_effort_logout(base_url, &creds.access_token, &creds.refresh_token)
                .await;
        }
        let _ = self.credentials.clear();

        let mut next_state = state;
        next_state.logged_in = false;
        next_state.session_expired = false;
        next_state.user_id = None;
        next_state.username = None;
        next_state.last_sync_error = None;
        db.save_sync_state(&next_state)
            .map_err(|e| SyncError::Local(e.to_string()))?;

        if clear_local_data {
            db.wipe_local_user_data()
                .map_err(|e| SyncError::Local(e.to_string()))?;
        }
        self.build_account_state(db)
    }

    pub async fn change_password(
        &self,
        db: &Database,
        current_password: &str,
        new_password: &str,
    ) -> Result<(), SyncError> {
        let state = db
            .get_sync_state()
            .map_err(|e| SyncError::Local(e.to_string()))?;
        let raw_url = state
            .server_url
            .ok_or_else(|| SyncError::Local("尚未登录".to_string()))?;
        let normalized = normalize_and_classify_server_url(&raw_url)?;
        ensure_transport_allowed(&normalized, state.allow_insecure_http)?;
        let resp = self
            .authed_request(
                db,
                &normalized.url,
                Method::POST,
                "/api/v1/account/password",
                Some(serde_json::json!({
                    "currentPassword": current_password,
                    "newPassword": new_password,
                })),
            )
            .await?;
        if !resp.status().is_success() {
            let msg = parse_error_message(resp, "修改密码失败").await;
            return Err(SyncError::Remote(msg));
        }
        Ok(())
    }

    pub async fn list_sessions(&self, db: &Database) -> Result<Vec<AuthDeviceSession>, SyncError> {
        let state = db
            .get_sync_state()
            .map_err(|e| SyncError::Local(e.to_string()))?;
        let raw_url = state
            .server_url
            .ok_or_else(|| SyncError::Local("尚未登录".to_string()))?;
        let normalized = normalize_and_classify_server_url(&raw_url)?;
        ensure_transport_allowed(&normalized, state.allow_insecure_http)?;
        let resp = self
            .authed_request(
                db,
                &normalized.url,
                Method::GET,
                "/api/v1/account/sessions",
                None,
            )
            .await?;
        if !resp.status().is_success() {
            let msg = parse_error_message(resp, "读取已登录设备失败").await;
            return Err(SyncError::Remote(msg));
        }
        resp.json::<Vec<AuthDeviceSession>>()
            .await
            .map_err(|_| SyncError::Remote("设备列表响应格式异常".to_string()))
    }

    pub async fn revoke_session(&self, db: &Database, session_id: &str) -> Result<(), SyncError> {
        let state = db
            .get_sync_state()
            .map_err(|e| SyncError::Local(e.to_string()))?;
        let raw_url = state
            .server_url
            .ok_or_else(|| SyncError::Local("尚未登录".to_string()))?;
        let normalized = normalize_and_classify_server_url(&raw_url)?;
        ensure_transport_allowed(&normalized, state.allow_insecure_http)?;
        let path = format!("/api/v1/account/sessions/{session_id}");
        let resp = self
            .authed_request(db, &normalized.url, Method::DELETE, &path, None)
            .await?;
        if !resp.status().is_success() {
            let msg = parse_error_message(resp, "下线设备失败").await;
            return Err(SyncError::Remote(msg));
        }
        Ok(())
    }

    pub async fn delete_account(
        &self,
        db: &Database,
        password: &str,
        clear_local_data: bool,
    ) -> Result<AccountState, SyncError> {
        let _guard = self.sync_lock.lock().await;
        if clear_local_data
            && db
                .has_active_session()
                .map_err(|e| SyncError::Local(e.to_string()))?
        {
            return Err(SyncError::Local(
                "当前有进行中的专注，请先结束专注后再清除本机数据".to_string(),
            ));
        }
        let state = db
            .get_sync_state()
            .map_err(|e| SyncError::Local(e.to_string()))?;
        let raw_url = state
            .server_url
            .clone()
            .ok_or_else(|| SyncError::Local("尚未登录".to_string()))?;
        let normalized = normalize_and_classify_server_url(&raw_url)?;
        ensure_transport_allowed(&normalized, state.allow_insecure_http)?;
        let resp = self
            .authed_request(
                db,
                &normalized.url,
                Method::DELETE,
                "/api/v1/account",
                Some(serde_json::json!({ "password": password })),
            )
            .await?;
        if !resp.status().is_success() {
            let msg = parse_error_message(resp, "注销账号失败，请确认密码是否正确").await;
            return Err(SyncError::Remote(msg));
        }
        let _ = self.credentials.clear();
        let mut next_state = state;
        next_state.logged_in = false;
        next_state.session_expired = false;
        next_state.user_id = None;
        next_state.username = None;
        next_state.last_sync_error = None;
        next_state.last_pulled_seq = 0;
        next_state.last_synced_at_ms = None;
        next_state.last_owner_key = None;
        next_state.last_owner_username = None;
        db.save_sync_state(&next_state)
            .map_err(|e| SyncError::Local(e.to_string()))?;
        if clear_local_data {
            db.wipe_local_user_data()
                .map_err(|e| SyncError::Local(e.to_string()))?;
        }
        self.build_account_state(db)
    }

    #[cfg(test)]
    pub fn force_expire_access_token_for_test(&self) {
        if let Ok(Some(mut creds)) = self.credentials.load() {
            creds.access_expires_at_ms = 0;
            let _ = self.credentials.save(&creds);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn url_normalization_and_http_classification() {
        let https = normalize_and_classify_server_url("https://flowis.example.com/sub/").unwrap();
        assert_eq!(https.url, "https://flowis.example.com/sub");
        assert_eq!(https.security, HttpSecurityLevel::Https);

        for lan in [
            "http://127.0.0.1:8080/",
            "http://192.168.1.20:8080",
            "http://10.0.0.5:8080",
            "http://172.16.4.2:8080",
            "http://100.64.1.2:8080",
            "http://localhost:8080",
            "http://nas.local:8080",
            "http://flowis.lan:8080",
            "http://[::1]:8080",
        ] {
            let res = normalize_and_classify_server_url(lan).unwrap();
            assert_eq!(res.security, HttpSecurityLevel::LanHttp, "failed for {lan}");
        }

        let pub_http = normalize_and_classify_server_url("http://sync.example.com:8080").unwrap();
        assert_eq!(pub_http.security, HttpSecurityLevel::PublicHttp);
        assert!(ensure_transport_allowed(&pub_http, false).is_err());
        assert!(ensure_transport_allowed(&pub_http, true).is_ok());

        assert!(normalize_and_classify_server_url("ftp://example.com").is_err());
        assert!(normalize_and_classify_server_url("https://user:pass@example.com").is_err());
        assert!(normalize_and_classify_server_url("https://example.com?a=1").is_err());
    }
}
