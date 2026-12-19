use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

pub const CREDENTIALS_FILENAME: &str = "auth_credentials.json";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StoredCredentials {
    pub access_token: String,
    pub access_expires_at_ms: i64,
    pub refresh_token: String,
    pub session_id: String,
}

// Credentials live outside flowis.db so SQLite backups never leak bearer tokens and
// headless desktop Linux environments do not fail on missing system keyrings.
// See ADR 2026-12-19-self-hosted-account-and-sync.
pub enum CredentialStore {
    File(PathBuf),
    Memory(Mutex<Option<StoredCredentials>>),
}

impl CredentialStore {
    pub fn from_data_dir(data_dir: &Path) -> Self {
        Self::File(data_dir.join(CREDENTIALS_FILENAME))
    }

    pub fn in_memory() -> Self {
        Self::Memory(Mutex::new(None))
    }

    pub fn load(&self) -> Result<Option<StoredCredentials>, String> {
        match self {
            Self::Memory(m) => Ok(m.lock().map_err(|_| "凭据锁错误".to_string())?.clone()),
            Self::File(path) => {
                if !path.exists() {
                    return Ok(None);
                }
                let raw =
                    fs::read_to_string(path).map_err(|e| format!("读取本地登录凭据失败: {e}"))?;
                let parsed: StoredCredentials =
                    serde_json::from_str(&raw).map_err(|e| format!("本地登录凭据格式无效: {e}"))?;
                Ok(Some(parsed))
            }
        }
    }

    pub fn save(&self, creds: &StoredCredentials) -> Result<(), String> {
        match self {
            Self::Memory(m) => {
                *m.lock().map_err(|_| "凭据锁错误".to_string())? = Some(creds.clone());
                Ok(())
            }
            Self::File(path) => {
                if let Some(parent) = path.parent() {
                    fs::create_dir_all(parent).map_err(|e| format!("创建凭据目录失败: {e}"))?;
                }
                let json = serde_json::to_string_pretty(creds)
                    .map_err(|e| format!("序列化登录凭据失败: {e}"))?;
                let tmp_path = path.with_extension("json.tmp");
                fs::write(&tmp_path, json.as_bytes())
                    .map_err(|e| format!("写入临时登录凭据失败: {e}"))?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = fs::set_permissions(&tmp_path, fs::Permissions::from_mode(0o600));
                }
                fs::rename(&tmp_path, path).map_err(|e| format!("保存登录凭据失败: {e}"))?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
                }
                Ok(())
            }
        }
    }

    pub fn clear(&self) -> Result<(), String> {
        match self {
            Self::Memory(m) => {
                *m.lock().map_err(|_| "凭据锁错误".to_string())? = None;
                Ok(())
            }
            Self::File(path) => {
                if path.exists() {
                    fs::remove_file(path).map_err(|e| format!("清除本地登录凭据失败: {e}"))?;
                }
                Ok(())
            }
        }
    }
}
