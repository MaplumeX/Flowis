use argon2::password_hash::rand_core::OsRng;
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use jsonwebtoken::{decode, encode, Algorithm, DecodingKey, EncodingKey, Header, Validation};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

pub const ACCESS_TOKEN_TTL_MS: i64 = 15 * 60 * 1000;
pub const REFRESH_TOKEN_TTL_MS: i64 = 30 * 24 * 60 * 60 * 1000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AccessClaims {
    pub sub: String,
    pub sid: String,
    pub usr: String,
    pub iat: usize,
    pub exp: usize,
}

pub fn validate_username(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if !(3..=32).contains(&len) {
        return Err("用户名长度需在 3–32 个字符之间".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-' | '@'))
    {
        return Err("用户名仅支持字母、数字及 _ . - @ 字符".to_string());
    }
    Ok(trimmed.to_string())
}

pub fn validate_password(raw: &str) -> Result<(), String> {
    let len = raw.chars().count();
    if !(8..=128).contains(&len) {
        return Err("密码长度需在 8–128 个字符之间".to_string());
    }
    Ok(())
}

pub fn normalize_device_name(raw: Option<&str>) -> String {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(64).collect::<String>())
        .unwrap_or_else(|| "Flowis 设备".to_string())
}

pub fn constant_time_eq(expected: &str, provided: &str) -> bool {
    expected.as_bytes().ct_eq(provided.as_bytes()).into()
}

pub fn hash_password(password: &str) -> Result<String, String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| format!("密码哈希失败: {e}"))
}

pub fn verify_password(password: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

pub fn generate_refresh_token() -> String {
    let mut raw = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut raw);
    URL_SAFE_NO_PAD.encode(raw)
}

pub fn hash_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    let digest = hasher.finalize();
    URL_SAFE_NO_PAD.encode(digest)
}

pub fn sign_access_token(
    secret: &[u8],
    user_id: &str,
    session_id: &str,
    username: &str,
    now_ms: i64,
) -> Result<(String, i64), String> {
    let expires_at_ms = now_ms.saturating_add(ACCESS_TOKEN_TTL_MS);
    let claims = AccessClaims {
        sub: user_id.to_string(),
        sid: session_id.to_string(),
        usr: username.to_string(),
        iat: (now_ms / 1000).max(0) as usize,
        exp: (expires_at_ms / 1000).max(0) as usize,
    };
    let token = encode(
        &Header::new(Algorithm::HS256),
        &claims,
        &EncodingKey::from_secret(secret),
    )
    .map_err(|e| format!("签发令牌失败: {e}"))?;
    Ok((token, expires_at_ms))
}

pub fn verify_access_token(secret: &[u8], token: &str) -> Result<AccessClaims, String> {
    let mut validation = Validation::new(Algorithm::HS256);
    validation.leeway = 15;
    decode::<AccessClaims>(token, &DecodingKey::from_secret(secret), &validation)
        .map(|data| data.claims)
        .map_err(|e| format!("令牌无效或已过期: {e}"))
}
