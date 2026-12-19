use std::fs;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use thiserror::Error;

pub const DEFAULT_BIND: &str = "0.0.0.0:8080";
pub const DEFAULT_DATA_DIR: &str = "/data";
pub const DEFAULT_MAX_BODY_BYTES: usize = 2 * 1024 * 1024;
pub const JWT_SECRET_FILENAME: &str = ".jwt_secret";
pub const DB_FILENAME: &str = "flowis-server.db";

#[derive(Debug, Error)]
pub enum ConfigError {
    #[error("invalid bind address '{0}': {1}")]
    InvalidBind(String, std::net::AddrParseError),
    #[error("io error at '{path}': {source}")]
    Io {
        path: String,
        source: std::io::Error,
    },
    #[error("invalid integer for {key}: '{value}'")]
    InvalidNumber { key: &'static str, value: String },
}

#[derive(Debug, Clone)]
pub struct ServerConfig {
    pub bind: SocketAddr,
    pub data_dir: PathBuf,
    pub db_path: PathBuf,
    pub allow_registration: bool,
    pub invite_code: Option<String>,
    pub jwt_secret: Vec<u8>,
    pub max_body_bytes: usize,
}

impl ServerConfig {
    pub fn from_env() -> Result<Self, ConfigError> {
        let bind_raw = std::env::var("FLOWIS_BIND").unwrap_or_else(|_| DEFAULT_BIND.to_string());
        let bind = bind_raw
            .parse::<SocketAddr>()
            .map_err(|e| ConfigError::InvalidBind(bind_raw, e))?;

        let data_dir = PathBuf::from(
            std::env::var("FLOWIS_DATA_DIR").unwrap_or_else(|_| DEFAULT_DATA_DIR.to_string()),
        );
        let allow_registration = match std::env::var("FLOWIS_ALLOW_REGISTRATION") {
            Ok(v) => {
                let lower = v.trim().to_ascii_lowercase();
                !(lower == "false" || lower == "0" || lower == "no" || lower == "off")
            }
            Err(_) => true,
        };
        let invite_code = std::env::var("FLOWIS_INVITE_CODE")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let max_body_bytes = match std::env::var("FLOWIS_MAX_BODY_BYTES") {
            Ok(v) if !v.trim().is_empty() => {
                v.trim()
                    .parse::<usize>()
                    .map_err(|_| ConfigError::InvalidNumber {
                        key: "FLOWIS_MAX_BODY_BYTES",
                        value: v,
                    })?
            }
            _ => DEFAULT_MAX_BODY_BYTES,
        };

        let env_secret = std::env::var("FLOWIS_JWT_SECRET")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let jwt_secret = match env_secret {
            Some(secret) => secret.into_bytes(),
            None => load_or_create_jwt_secret(&data_dir)?,
        };

        let db_path = data_dir.join(DB_FILENAME);
        Ok(Self {
            bind,
            data_dir,
            db_path,
            allow_registration,
            invite_code,
            jwt_secret,
            max_body_bytes,
        })
    }

    pub fn from_env_for_cli() -> Result<(PathBuf, PathBuf), ConfigError> {
        let data_dir = PathBuf::from(
            std::env::var("FLOWIS_DATA_DIR").unwrap_or_else(|_| DEFAULT_DATA_DIR.to_string()),
        );
        let db_path = data_dir.join(DB_FILENAME);
        Ok((data_dir, db_path))
    }

    pub fn healthcheck_port_from_env() -> u16 {
        std::env::var("FLOWIS_BIND")
            .ok()
            .and_then(|s| s.parse::<SocketAddr>().ok())
            .map(|a| a.port())
            .unwrap_or(8080)
    }
}

// Auto-persists a 32-byte signing secret inside /data/.jwt_secret so Docker users get
// zero-config boot without invalidating sessions on container restart.
// See ADR 2026-12-19-self-hosted-account-and-sync.
pub fn load_or_create_jwt_secret(data_dir: &Path) -> Result<Vec<u8>, ConfigError> {
    fs::create_dir_all(data_dir).map_err(|source| ConfigError::Io {
        path: data_dir.display().to_string(),
        source,
    })?;
    let secret_path = data_dir.join(JWT_SECRET_FILENAME);
    if secret_path.exists() {
        let existing = fs::read_to_string(&secret_path).map_err(|source| ConfigError::Io {
            path: secret_path.display().to_string(),
            source,
        })?;
        let trimmed = existing.trim();
        if !trimmed.is_empty() {
            if let Ok(decoded) = URL_SAFE_NO_PAD.decode(trimmed) {
                if decoded.len() >= 32 {
                    return Ok(decoded);
                }
            }
            return Ok(trimmed.as_bytes().to_vec());
        }
    }

    let mut raw = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut raw);
    let encoded = URL_SAFE_NO_PAD.encode(raw);
    fs::write(&secret_path, encoded.as_bytes()).map_err(|source| ConfigError::Io {
        path: secret_path.display().to_string(),
        source,
    })?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let perms = fs::Permissions::from_mode(0o600);
        let _ = fs::set_permissions(&secret_path, perms);
    }

    Ok(raw.to_vec())
}
