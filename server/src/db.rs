use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const SYNCED_SETTING_KEYS: [&str; 5] = [
    "grace_sec",
    "quick_durations_min",
    "last_duration_min",
    "last_timer_mode",
    "cue_mode",
];
pub const VALID_TAG_COLORS: [&str; 6] = ["stone", "amber", "sage", "slate", "clay", "plum"];
pub const VALID_SESSION_STATUSES: [&str; 3] = ["completed", "overtime", "early_ended"];
pub const MAX_TAG_NAME_LEN: usize = 24;
pub const MAX_INTERRUPT_REASON_LEN: usize = 16;
pub const MAX_NOTE_LEN: usize = 200;

pub fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[derive(Debug, Error)]
pub enum DbError {
    #[error("database error: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("invalid input: {0}")]
    Invalid(String),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("conflict: {0}")]
    Conflict(String),
    #[error("internal lock error")]
    Lock,
}

#[derive(Debug, Clone)]
pub struct UserRecord {
    pub id: String,
    pub username: String,
    pub password_hash: String,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone)]
pub struct AuthSessionRecord {
    pub id: String,
    pub user_id: String,
    pub refresh_token_hash: String,
    pub device_id: String,
    pub device_name: String,
    pub created_at_ms: i64,
    pub last_used_at_ms: i64,
    pub expires_at_ms: i64,
    pub revoked_at_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncTagRecord {
    pub id: String,
    pub name: String,
    pub color_key: String,
    pub created_at_ms: i64,
    pub archived_at_ms: Option<i64>,
    pub sort_order: i64,
    pub updated_at_ms: i64,
    pub deleted_at_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncInterruptReasonRecord {
    pub id: String,
    pub name: String,
    pub created_at_ms: i64,
    pub archived_at_ms: Option<i64>,
    pub sort_order: i64,
    pub updated_at_ms: i64,
    pub deleted_at_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncSessionRecord {
    pub id: String,
    pub tag_id: Option<String>,
    pub started_at_ms: i64,
    pub ended_at_ms: i64,
    pub planned_sec: u64,
    pub actual_focus_sec: u64,
    pub overtime_sec: u64,
    pub paused_sec: u64,
    pub status: String,
    pub note: Option<String>,
    #[serde(default)]
    pub interrupt_reason_id: Option<String>,
    pub updated_at_ms: i64,
    pub deleted_at_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncSettingRecord {
    pub key: String,
    pub value: String,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncChangesResponse {
    pub server_time_ms: i64,
    pub latest_seq: u64,
    pub has_more: bool,
    pub tags: Vec<SyncTagRecord>,
    pub interrupt_reasons: Vec<SyncInterruptReasonRecord>,
    pub sessions: Vec<SyncSessionRecord>,
    pub settings: Vec<SyncSettingRecord>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncPushRequest {
    #[serde(default)]
    pub tags: Vec<SyncTagRecord>,
    #[serde(default)]
    pub interrupt_reasons: Vec<SyncInterruptReasonRecord>,
    #[serde(default)]
    pub sessions: Vec<SyncSessionRecord>,
    #[serde(default)]
    pub settings: Vec<SyncSettingRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncPushResponse {
    pub server_time_ms: i64,
    pub latest_seq: u64,
    pub accepted_tag_ids: Vec<String>,
    pub accepted_interrupt_reason_ids: Vec<String>,
    pub accepted_session_ids: Vec<String>,
    pub accepted_setting_keys: Vec<String>,
}

pub struct ServerDb {
    conn: Mutex<Connection>,
}

impl ServerDb {
    pub fn open(path: &Path) -> Result<Self, DbError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| DbError::Invalid(format!("failed to create db dir: {e}")))?;
        }
        let conn = Connection::open(path)?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    pub fn open_in_memory() -> Result<Self, DbError> {
        let conn = Connection::open_in_memory()?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute_batch(
            "
            PRAGMA foreign_keys = ON;
            PRAGMA journal_mode = WAL;
            PRAGMA busy_timeout = 5000;

            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                username TEXT NOT NULL,
                username_normalized TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL,
                updated_at_ms INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS user_seq (
                user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                last_seq INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS auth_sessions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                refresh_token_hash TEXT NOT NULL UNIQUE,
                device_id TEXT NOT NULL,
                device_name TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL,
                last_used_at_ms INTEGER NOT NULL,
                expires_at_ms INTEGER NOT NULL,
                revoked_at_ms INTEGER NULL
            );

            CREATE INDEX IF NOT EXISTS idx_auth_sessions_user
                ON auth_sessions(user_id);

            CREATE TABLE IF NOT EXISTS sync_tags (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                id TEXT NOT NULL,
                name TEXT NOT NULL,
                color_key TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL,
                archived_at_ms INTEGER NULL,
                sort_order INTEGER NOT NULL,
                updated_at_ms INTEGER NOT NULL,
                deleted_at_ms INTEGER NULL,
                server_seq INTEGER NOT NULL,
                PRIMARY KEY (user_id, id)
            );

            CREATE INDEX IF NOT EXISTS idx_sync_tags_seq
                ON sync_tags(user_id, server_seq);

            CREATE TABLE IF NOT EXISTS sync_interrupt_reasons (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                id TEXT NOT NULL,
                name TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL,
                archived_at_ms INTEGER NULL,
                sort_order INTEGER NOT NULL,
                updated_at_ms INTEGER NOT NULL,
                deleted_at_ms INTEGER NULL,
                server_seq INTEGER NOT NULL,
                PRIMARY KEY (user_id, id)
            );

            CREATE INDEX IF NOT EXISTS idx_sync_interrupt_reasons_seq
                ON sync_interrupt_reasons(user_id, server_seq);

            CREATE TABLE IF NOT EXISTS sync_sessions (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                id TEXT NOT NULL,
                tag_id TEXT NULL,
                started_at_ms INTEGER NOT NULL,
                ended_at_ms INTEGER NOT NULL,
                planned_sec INTEGER NOT NULL,
                actual_focus_sec INTEGER NOT NULL,
                overtime_sec INTEGER NOT NULL,
                paused_sec INTEGER NOT NULL,
                status TEXT NOT NULL,
                note TEXT NULL,
                interrupt_reason_id TEXT NULL,
                updated_at_ms INTEGER NOT NULL,
                deleted_at_ms INTEGER NULL,
                server_seq INTEGER NOT NULL,
                PRIMARY KEY (user_id, id)
            );

            CREATE INDEX IF NOT EXISTS idx_sync_sessions_seq
                ON sync_sessions(user_id, server_seq);

            CREATE TABLE IF NOT EXISTS sync_settings (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                key TEXT NOT NULL,
                value TEXT NOT NULL,
                updated_at_ms INTEGER NOT NULL,
                server_seq INTEGER NOT NULL,
                PRIMARY KEY (user_id, key)
            );

            CREATE INDEX IF NOT EXISTS idx_sync_settings_seq
                ON sync_settings(user_id, server_seq);
            ",
        )?;
        Self::migrate_sync_sessions_columns(&conn)?;
        Ok(())
    }

    fn migrate_sync_sessions_columns(conn: &Connection) -> Result<(), DbError> {
        let mut stmt = conn.prepare("PRAGMA table_info(sync_sessions)")?;
        let col_names: Vec<String> = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);

        if !col_names.iter().any(|c| c == "interrupt_reason_id") {
            conn.execute(
                "ALTER TABLE sync_sessions ADD COLUMN interrupt_reason_id TEXT NULL",
                [],
            )?;
        }
        Ok(())
    }

    fn next_seq(tx: &rusqlite::Transaction<'_>, user_id: &str) -> Result<i64, DbError> {
        tx.execute(
            "INSERT INTO user_seq (user_id, last_seq) VALUES (?1, 1)
             ON CONFLICT(user_id) DO UPDATE SET last_seq = last_seq + 1",
            params![user_id],
        )?;
        let seq: i64 = tx.query_row(
            "SELECT last_seq FROM user_seq WHERE user_id = ?1",
            params![user_id],
            |row| row.get(0),
        )?;
        Ok(seq)
    }

    fn current_seq(conn: &Connection, user_id: &str) -> Result<i64, DbError> {
        let seq = conn
            .query_row(
                "SELECT last_seq FROM user_seq WHERE user_id = ?1",
                params![user_id],
                |row| row.get::<_, i64>(0),
            )
            .optional()?
            .unwrap_or(0);
        Ok(seq)
    }

    pub fn create_user(
        &self,
        id: &str,
        username: &str,
        password_hash: &str,
        now_ms: i64,
    ) -> Result<UserRecord, DbError> {
        let normalized = username.to_ascii_lowercase();
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        let res = tx.execute(
            "INSERT INTO users (id, username, username_normalized, password_hash, created_at_ms, updated_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
            params![id, username, normalized, password_hash, now_ms],
        );
        match res {
            Ok(_) => {}
            Err(rusqlite::Error::SqliteFailure(err, _))
                if err.extended_code == rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE =>
            {
                return Err(DbError::Conflict("用户名已被注册".to_string()));
            }
            Err(e) => return Err(DbError::Sql(e)),
        }
        tx.execute(
            "INSERT INTO user_seq (user_id, last_seq) VALUES (?1, 0)",
            params![id],
        )?;
        tx.commit()?;
        Ok(UserRecord {
            id: id.to_string(),
            username: username.to_string(),
            password_hash: password_hash.to_string(),
            created_at_ms: now_ms,
        })
    }

    pub fn find_user_by_username(&self, username: &str) -> Result<Option<UserRecord>, DbError> {
        let normalized = username.trim().to_ascii_lowercase();
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let rec = conn
            .query_row(
                "SELECT id, username, password_hash, created_at_ms
                 FROM users WHERE username_normalized = ?1",
                params![normalized],
                |row| {
                    Ok(UserRecord {
                        id: row.get(0)?,
                        username: row.get(1)?,
                        password_hash: row.get(2)?,
                        created_at_ms: row.get(3)?,
                    })
                },
            )
            .optional()?;
        Ok(rec)
    }

    pub fn find_user_by_id(&self, user_id: &str) -> Result<Option<UserRecord>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let rec = conn
            .query_row(
                "SELECT id, username, password_hash, created_at_ms
                 FROM users WHERE id = ?1",
                params![user_id],
                |row| {
                    Ok(UserRecord {
                        id: row.get(0)?,
                        username: row.get(1)?,
                        password_hash: row.get(2)?,
                        created_at_ms: row.get(3)?,
                    })
                },
            )
            .optional()?;
        Ok(rec)
    }

    pub fn create_auth_session(&self, session: &AuthSessionRecord) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute(
            "INSERT INTO auth_sessions
                (id, user_id, refresh_token_hash, device_id, device_name, created_at_ms, last_used_at_ms, expires_at_ms, revoked_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL)",
            params![
                session.id,
                session.user_id,
                session.refresh_token_hash,
                session.device_id,
                session.device_name,
                session.created_at_ms,
                session.last_used_at_ms,
                session.expires_at_ms,
            ],
        )?;
        Ok(())
    }

    pub fn is_auth_session_active(
        &self,
        session_id: &str,
        user_id: &str,
        now_ms: i64,
    ) -> Result<bool, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let active: bool = conn.query_row(
            "SELECT EXISTS(
                SELECT 1 FROM auth_sessions
                WHERE id = ?1 AND user_id = ?2 AND revoked_at_ms IS NULL AND expires_at_ms > ?3
            )",
            params![session_id, user_id, now_ms],
            |row| row.get(0),
        )?;
        Ok(active)
    }

    pub fn rotate_refresh_token(
        &self,
        old_hash: &str,
        new_hash: &str,
        new_expires_at_ms: i64,
        device_name: Option<&str>,
        now_ms: i64,
    ) -> Result<Option<(AuthSessionRecord, UserRecord)>, DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        let row: Option<(AuthSessionRecord, UserRecord)> = tx
            .query_row(
                "SELECT s.id, s.user_id, s.refresh_token_hash, s.device_id, s.device_name,
                        s.created_at_ms, s.last_used_at_ms, s.expires_at_ms, s.revoked_at_ms,
                        u.username, u.password_hash, u.created_at_ms
                 FROM auth_sessions s
                 INNER JOIN users u ON u.id = s.user_id
                 WHERE s.refresh_token_hash = ?1",
                params![old_hash],
                |r| {
                    Ok((
                        AuthSessionRecord {
                            id: r.get(0)?,
                            user_id: r.get(1)?,
                            refresh_token_hash: r.get(2)?,
                            device_id: r.get(3)?,
                            device_name: r.get(4)?,
                            created_at_ms: r.get(5)?,
                            last_used_at_ms: r.get(6)?,
                            expires_at_ms: r.get(7)?,
                            revoked_at_ms: r.get(8)?,
                        },
                        UserRecord {
                            id: r.get(1)?,
                            username: r.get(9)?,
                            password_hash: r.get(10)?,
                            created_at_ms: r.get(11)?,
                        },
                    ))
                },
            )
            .optional()?;

        let Some((mut session, user)) = row else {
            return Ok(None);
        };
        if session.revoked_at_ms.is_some() || session.expires_at_ms <= now_ms {
            return Ok(None);
        }

        let updated_name = device_name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(64).collect::<String>())
            .unwrap_or_else(|| session.device_name.clone());

        tx.execute(
            "UPDATE auth_sessions
             SET refresh_token_hash = ?1, last_used_at_ms = ?2, expires_at_ms = ?3, device_name = ?4
             WHERE id = ?5 AND revoked_at_ms IS NULL",
            params![
                new_hash,
                now_ms,
                new_expires_at_ms,
                updated_name,
                session.id
            ],
        )?;
        tx.commit()?;

        session.refresh_token_hash = new_hash.to_string();
        session.last_used_at_ms = now_ms;
        session.expires_at_ms = new_expires_at_ms;
        session.device_name = updated_name;
        Ok(Some((session, user)))
    }

    pub fn revoke_session_by_refresh_hash(&self, hash: &str, now_ms: i64) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute(
            "UPDATE auth_sessions SET revoked_at_ms = ?1
             WHERE refresh_token_hash = ?2 AND revoked_at_ms IS NULL",
            params![now_ms, hash],
        )?;
        Ok(())
    }

    pub fn revoke_session_by_id(
        &self,
        user_id: &str,
        session_id: &str,
        now_ms: i64,
    ) -> Result<bool, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let changed = conn.execute(
            "UPDATE auth_sessions SET revoked_at_ms = ?1
             WHERE id = ?2 AND user_id = ?3 AND revoked_at_ms IS NULL",
            params![now_ms, session_id, user_id],
        )?;
        Ok(changed > 0)
    }

    pub fn list_active_sessions(
        &self,
        user_id: &str,
        now_ms: i64,
    ) -> Result<Vec<AuthSessionRecord>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut stmt = conn.prepare(
            "SELECT id, user_id, refresh_token_hash, device_id, device_name,
                    created_at_ms, last_used_at_ms, expires_at_ms, revoked_at_ms
             FROM auth_sessions
             WHERE user_id = ?1 AND revoked_at_ms IS NULL AND expires_at_ms > ?2
             ORDER BY last_used_at_ms DESC",
        )?;
        let rows = stmt.query_map(params![user_id, now_ms], |r| {
            Ok(AuthSessionRecord {
                id: r.get(0)?,
                user_id: r.get(1)?,
                refresh_token_hash: r.get(2)?,
                device_id: r.get(3)?,
                device_name: r.get(4)?,
                created_at_ms: r.get(5)?,
                last_used_at_ms: r.get(6)?,
                expires_at_ms: r.get(7)?,
                revoked_at_ms: r.get(8)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(DbError::from)
    }

    pub fn update_password_and_revoke_sessions(
        &self,
        user_id: &str,
        new_password_hash: &str,
        keep_session_id: Option<&str>,
        now_ms: i64,
    ) -> Result<(), DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        let changed = tx.execute(
            "UPDATE users SET password_hash = ?1, updated_at_ms = ?2 WHERE id = ?3",
            params![new_password_hash, now_ms, user_id],
        )?;
        if changed == 0 {
            return Err(DbError::NotFound("用户不存在".to_string()));
        }
        if let Some(keep_id) = keep_session_id {
            tx.execute(
                "UPDATE auth_sessions SET revoked_at_ms = ?1
                 WHERE user_id = ?2 AND id != ?3 AND revoked_at_ms IS NULL",
                params![now_ms, user_id, keep_id],
            )?;
        } else {
            tx.execute(
                "UPDATE auth_sessions SET revoked_at_ms = ?1
                 WHERE user_id = ?2 AND revoked_at_ms IS NULL",
                params![now_ms, user_id],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn delete_user(&self, user_id: &str) -> Result<bool, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let changed = conn.execute("DELETE FROM users WHERE id = ?1", params![user_id])?;
        Ok(changed > 0)
    }

    pub fn pull_changes(
        &self,
        user_id: &str,
        since: u64,
        limit: usize,
        now_ms: i64,
    ) -> Result<SyncChangesResponse, DbError> {
        let clamped_limit = limit.clamp(1, 500);
        let since_i64 = since.min(i64::MAX as u64) as i64;
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;

        // Compute a single unified page boundary across tags, interrupt reasons, sessions, and
        // settings so advancing latestSeq never skips unreturned rows in another table.
        // See ADR 2026-12-19-self-hosted-account-and-sync and ADR 2026-12-20-custom-interruption-reasons-and-review.
        let mut seq_stmt = conn.prepare(
            "SELECT server_seq FROM (
                SELECT server_seq FROM sync_tags WHERE user_id = ?1 AND server_seq > ?2
                UNION ALL
                SELECT server_seq FROM sync_interrupt_reasons WHERE user_id = ?1 AND server_seq > ?2
                UNION ALL
                SELECT server_seq FROM sync_sessions WHERE user_id = ?1 AND server_seq > ?2
                UNION ALL
                SELECT server_seq FROM sync_settings WHERE user_id = ?1 AND server_seq > ?2
             )
             ORDER BY server_seq ASC
             LIMIT ?3",
        )?;
        let seqs: Vec<i64> = seq_stmt
            .query_map(
                params![user_id, since_i64, (clamped_limit + 1) as i64],
                |row| row.get(0),
            )?
            .collect::<Result<Vec<_>, _>>()?;
        drop(seq_stmt);

        if seqs.is_empty() {
            let current = Self::current_seq(&conn, user_id)?;
            return Ok(SyncChangesResponse {
                server_time_ms: now_ms,
                latest_seq: current.max(since_i64).max(0) as u64,
                has_more: false,
                tags: Vec::new(),
                interrupt_reasons: Vec::new(),
                sessions: Vec::new(),
                settings: Vec::new(),
            });
        }

        let has_more = seqs.len() > clamped_limit;
        let page_max_seq = if has_more {
            seqs[clamped_limit - 1]
        } else {
            *seqs.last().unwrap_or(&since_i64)
        };

        let mut tag_stmt = conn.prepare(
            "SELECT id, name, color_key, created_at_ms, archived_at_ms, sort_order,
                    updated_at_ms, deleted_at_ms
             FROM sync_tags
             WHERE user_id = ?1 AND server_seq > ?2 AND server_seq <= ?3
             ORDER BY server_seq ASC",
        )?;
        let tags = tag_stmt
            .query_map(params![user_id, since_i64, page_max_seq], |r| {
                Ok(SyncTagRecord {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    color_key: r.get(2)?,
                    created_at_ms: r.get(3)?,
                    archived_at_ms: r.get(4)?,
                    sort_order: r.get(5)?,
                    updated_at_ms: r.get(6)?,
                    deleted_at_ms: r.get(7)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut reason_stmt = conn.prepare(
            "SELECT id, name, created_at_ms, archived_at_ms, sort_order,
                    updated_at_ms, deleted_at_ms
             FROM sync_interrupt_reasons
             WHERE user_id = ?1 AND server_seq > ?2 AND server_seq <= ?3
             ORDER BY server_seq ASC",
        )?;
        let interrupt_reasons = reason_stmt
            .query_map(params![user_id, since_i64, page_max_seq], |r| {
                Ok(SyncInterruptReasonRecord {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    created_at_ms: r.get(2)?,
                    archived_at_ms: r.get(3)?,
                    sort_order: r.get(4)?,
                    updated_at_ms: r.get(5)?,
                    deleted_at_ms: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut session_stmt = conn.prepare(
            "SELECT id, tag_id, started_at_ms, ended_at_ms, planned_sec, actual_focus_sec,
                    overtime_sec, paused_sec, status, note, interrupt_reason_id,
                    updated_at_ms, deleted_at_ms
             FROM sync_sessions
             WHERE user_id = ?1 AND server_seq > ?2 AND server_seq <= ?3
             ORDER BY server_seq ASC",
        )?;
        let sessions = session_stmt
            .query_map(params![user_id, since_i64, page_max_seq], |r| {
                Ok(SyncSessionRecord {
                    id: r.get(0)?,
                    tag_id: r.get(1)?,
                    started_at_ms: r.get(2)?,
                    ended_at_ms: r.get(3)?,
                    planned_sec: r.get::<_, i64>(4)?.max(0) as u64,
                    actual_focus_sec: r.get::<_, i64>(5)?.max(0) as u64,
                    overtime_sec: r.get::<_, i64>(6)?.max(0) as u64,
                    paused_sec: r.get::<_, i64>(7)?.max(0) as u64,
                    status: r.get(8)?,
                    note: r.get(9)?,
                    interrupt_reason_id: r.get(10)?,
                    updated_at_ms: r.get(11)?,
                    deleted_at_ms: r.get(12)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut setting_stmt = conn.prepare(
            "SELECT key, value, updated_at_ms
             FROM sync_settings
             WHERE user_id = ?1 AND server_seq > ?2 AND server_seq <= ?3
             ORDER BY server_seq ASC",
        )?;
        let settings = setting_stmt
            .query_map(params![user_id, since_i64, page_max_seq], |r| {
                Ok(SyncSettingRecord {
                    key: r.get(0)?,
                    value: r.get(1)?,
                    updated_at_ms: r.get(2)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let latest_seq = if has_more {
            page_max_seq
        } else {
            Self::current_seq(&conn, user_id)?.max(page_max_seq)
        };

        Ok(SyncChangesResponse {
            server_time_ms: now_ms,
            latest_seq: latest_seq.max(0) as u64,
            has_more,
            tags,
            interrupt_reasons,
            sessions,
            settings,
        })
    }

    pub fn push_changes(
        &self,
        user_id: &str,
        req: &SyncPushRequest,
        now_ms: i64,
    ) -> Result<SyncPushResponse, DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;

        let mut accepted_tag_ids = Vec::with_capacity(req.tags.len());
        let mut accepted_interrupt_reason_ids = Vec::with_capacity(req.interrupt_reasons.len());
        let mut accepted_session_ids = Vec::with_capacity(req.sessions.len());
        let mut accepted_setting_keys = Vec::with_capacity(req.settings.len());

        // 1. Apply incoming tags (LWW by updated_at_ms).
        for tag in &req.tags {
            let trimmed_name = tag.name.trim();
            if tag.id.trim().is_empty()
                || trimmed_name.is_empty()
                || trimmed_name.chars().count() > MAX_TAG_NAME_LEN
            {
                return Err(DbError::Invalid("事项数据无效".to_string()));
            }
            let color_key = if VALID_TAG_COLORS.contains(&tag.color_key.as_str()) {
                tag.color_key.as_str()
            } else {
                "stone"
            };
            let existing_updated: Option<i64> = tx
                .query_row(
                    "SELECT updated_at_ms FROM sync_tags WHERE user_id = ?1 AND id = ?2",
                    params![user_id, tag.id],
                    |r| r.get(0),
                )
                .optional()?;

            if existing_updated.is_none_or(|cur| tag.updated_at_ms >= cur) {
                let seq = Self::next_seq(&tx, user_id)?;
                tx.execute(
                    "INSERT INTO sync_tags
                        (user_id, id, name, color_key, created_at_ms, archived_at_ms, sort_order,
                         updated_at_ms, deleted_at_ms, server_seq)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                     ON CONFLICT(user_id, id) DO UPDATE SET
                        name = excluded.name,
                        color_key = excluded.color_key,
                        created_at_ms = excluded.created_at_ms,
                        archived_at_ms = excluded.archived_at_ms,
                        sort_order = excluded.sort_order,
                        updated_at_ms = excluded.updated_at_ms,
                        deleted_at_ms = excluded.deleted_at_ms,
                        server_seq = excluded.server_seq",
                    params![
                        user_id,
                        tag.id,
                        trimmed_name,
                        color_key,
                        tag.created_at_ms,
                        tag.archived_at_ms,
                        tag.sort_order,
                        tag.updated_at_ms,
                        tag.deleted_at_ms,
                        seq,
                    ],
                )?;
                if tag.deleted_at_ms.is_some() {
                    Self::clear_deleted_tag_references(&tx, user_id, &tag.id, tag.updated_at_ms)?;
                }
            }
            accepted_tag_ids.push(tag.id.clone());
        }

        // 2. Deterministic canonical dedup among active tags sharing case-insensitive name.
        // Picks the smallest (created_at_ms, id) as winner so all devices converge identically.
        // See ADR 2026-12-19-self-hosted-account-and-sync.
        let remap = Self::dedup_active_tags(&tx, user_id, now_ms)?;

        // 2b. Apply incoming interrupt reasons (LWW by updated_at_ms) and canonical dedup.
        // See ADR 2026-12-20-custom-interruption-reasons-and-review.
        for reason in &req.interrupt_reasons {
            let trimmed_name = reason.name.trim();
            if reason.id.trim().is_empty()
                || trimmed_name.is_empty()
                || trimmed_name.chars().count() > MAX_INTERRUPT_REASON_LEN
            {
                return Err(DbError::Invalid("早退原因数据无效".to_string()));
            }
            let existing_updated: Option<i64> = tx
                .query_row(
                    "SELECT updated_at_ms FROM sync_interrupt_reasons WHERE user_id = ?1 AND id = ?2",
                    params![user_id, reason.id],
                    |r| r.get(0),
                )
                .optional()?;

            if existing_updated.is_none_or(|cur| reason.updated_at_ms >= cur) {
                let seq = Self::next_seq(&tx, user_id)?;
                tx.execute(
                    "INSERT INTO sync_interrupt_reasons
                        (user_id, id, name, created_at_ms, archived_at_ms, sort_order,
                         updated_at_ms, deleted_at_ms, server_seq)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                     ON CONFLICT(user_id, id) DO UPDATE SET
                        name = excluded.name,
                        created_at_ms = excluded.created_at_ms,
                        archived_at_ms = excluded.archived_at_ms,
                        sort_order = excluded.sort_order,
                        updated_at_ms = excluded.updated_at_ms,
                        deleted_at_ms = excluded.deleted_at_ms,
                        server_seq = excluded.server_seq",
                    params![
                        user_id,
                        reason.id,
                        trimmed_name,
                        reason.created_at_ms,
                        reason.archived_at_ms,
                        reason.sort_order,
                        reason.updated_at_ms,
                        reason.deleted_at_ms,
                        seq,
                    ],
                )?;
                if reason.deleted_at_ms.is_some() {
                    Self::clear_deleted_interrupt_reason_references(
                        &tx,
                        user_id,
                        &reason.id,
                        reason.updated_at_ms,
                    )?;
                }
            }
            accepted_interrupt_reason_ids.push(reason.id.clone());
        }
        let reason_remap = Self::dedup_active_interrupt_reasons(&tx, user_id, now_ms)?;

        // 3. Apply incoming sessions (LWW by updated_at_ms), applying any tag/reason remaps.
        for session in &req.sessions {
            if session.id.trim().is_empty()
                || session.started_at_ms <= 0
                || session.ended_at_ms < session.started_at_ms
            {
                return Err(DbError::Invalid("专注记录时间范围无效".to_string()));
            }
            let normalized_note = match session.note.as_deref() {
                None => None,
                Some(raw) => {
                    let trimmed = raw.trim();
                    if trimmed.is_empty() {
                        None
                    } else if trimmed.chars().count() > MAX_NOTE_LEN {
                        return Err(DbError::Invalid(format!(
                            "备注不能超过 {MAX_NOTE_LEN} 个字符"
                        )));
                    } else {
                        Some(trimmed.to_string())
                    }
                }
            };
            let status = if VALID_SESSION_STATUSES.contains(&session.status.as_str()) {
                session.status.as_str()
            } else {
                "completed"
            };
            let mapped_tag_id = session
                .tag_id
                .as_ref()
                .map(|tid| remap.get(tid).cloned().unwrap_or_else(|| tid.clone()));
            let mapped_interrupt_reason_id = if status == "early_ended" {
                session.interrupt_reason_id.as_ref().map(|rid| {
                    reason_remap
                        .get(rid)
                        .cloned()
                        .unwrap_or_else(|| rid.clone())
                })
            } else {
                None
            };

            let existing_updated: Option<i64> = tx
                .query_row(
                    "SELECT updated_at_ms FROM sync_sessions WHERE user_id = ?1 AND id = ?2",
                    params![user_id, session.id],
                    |r| r.get(0),
                )
                .optional()?;

            if existing_updated.is_none_or(|cur| session.updated_at_ms >= cur) {
                let seq = Self::next_seq(&tx, user_id)?;
                tx.execute(
                    "INSERT INTO sync_sessions
                        (user_id, id, tag_id, started_at_ms, ended_at_ms, planned_sec,
                         actual_focus_sec, overtime_sec, paused_sec, status, note,
                         interrupt_reason_id, updated_at_ms, deleted_at_ms, server_seq)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
                     ON CONFLICT(user_id, id) DO UPDATE SET
                        tag_id = excluded.tag_id,
                        started_at_ms = excluded.started_at_ms,
                        ended_at_ms = excluded.ended_at_ms,
                        planned_sec = excluded.planned_sec,
                        actual_focus_sec = excluded.actual_focus_sec,
                        overtime_sec = excluded.overtime_sec,
                        paused_sec = excluded.paused_sec,
                        status = excluded.status,
                        note = excluded.note,
                        interrupt_reason_id = excluded.interrupt_reason_id,
                        updated_at_ms = excluded.updated_at_ms,
                        deleted_at_ms = excluded.deleted_at_ms,
                        server_seq = excluded.server_seq",
                    params![
                        user_id,
                        session.id,
                        mapped_tag_id,
                        session.started_at_ms,
                        session.ended_at_ms,
                        session.planned_sec as i64,
                        session.actual_focus_sec as i64,
                        session.overtime_sec as i64,
                        session.paused_sec as i64,
                        status,
                        normalized_note,
                        mapped_interrupt_reason_id,
                        session.updated_at_ms,
                        session.deleted_at_ms,
                        seq,
                    ],
                )?;
            }
            accepted_session_ids.push(session.id.clone());
        }

        // 4. Apply portable settings only (LWW by updated_at_ms).
        for setting in &req.settings {
            if !SYNCED_SETTING_KEYS.contains(&setting.key.as_str()) {
                return Err(DbError::Invalid(format!(
                    "不支持同步的设置项: {}",
                    setting.key
                )));
            }
            if setting.value.len() > 256 {
                return Err(DbError::Invalid("设置项值过长".to_string()));
            }
            let existing_updated: Option<i64> = tx
                .query_row(
                    "SELECT updated_at_ms FROM sync_settings WHERE user_id = ?1 AND key = ?2",
                    params![user_id, setting.key],
                    |r| r.get(0),
                )
                .optional()?;
            if existing_updated.is_none_or(|cur| setting.updated_at_ms >= cur) {
                let seq = Self::next_seq(&tx, user_id)?;
                tx.execute(
                    "INSERT INTO sync_settings (user_id, key, value, updated_at_ms, server_seq)
                     VALUES (?1, ?2, ?3, ?4, ?5)
                     ON CONFLICT(user_id, key) DO UPDATE SET
                        value = excluded.value,
                        updated_at_ms = excluded.updated_at_ms,
                        server_seq = excluded.server_seq",
                    params![
                        user_id,
                        setting.key,
                        setting.value,
                        setting.updated_at_ms,
                        seq
                    ],
                )?;
            }
            accepted_setting_keys.push(setting.key.clone());
        }

        let latest_seq: i64 = tx
            .query_row(
                "SELECT last_seq FROM user_seq WHERE user_id = ?1",
                params![user_id],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or(0);
        tx.commit()?;

        Ok(SyncPushResponse {
            server_time_ms: now_ms,
            latest_seq: latest_seq.max(0) as u64,
            accepted_tag_ids,
            accepted_interrupt_reason_ids,
            accepted_session_ids,
            accepted_setting_keys,
        })
    }

    fn clear_deleted_tag_references(
        tx: &rusqlite::Transaction<'_>,
        user_id: &str,
        tag_id: &str,
        ts_ms: i64,
    ) -> Result<(), DbError> {
        let mut stmt = tx.prepare(
            "SELECT id, updated_at_ms FROM sync_sessions
             WHERE user_id = ?1 AND tag_id = ?2 AND deleted_at_ms IS NULL",
        )?;
        let affected: Vec<(String, i64)> = stmt
            .query_map(params![user_id, tag_id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);

        for (sid, prev_updated) in affected {
            let seq = Self::next_seq(tx, user_id)?;
            let next_updated = ts_ms.max(prev_updated.saturating_add(1));
            tx.execute(
                "UPDATE sync_sessions SET tag_id = NULL, updated_at_ms = ?1, server_seq = ?2
                 WHERE user_id = ?3 AND id = ?4",
                params![next_updated, seq, user_id, sid],
            )?;
        }
        Ok(())
    }

    fn dedup_active_tags(
        tx: &rusqlite::Transaction<'_>,
        user_id: &str,
        now_ms: i64,
    ) -> Result<HashMap<String, String>, DbError> {
        let mut stmt = tx.prepare(
            "SELECT id, name, created_at_ms, updated_at_ms
             FROM sync_tags
             WHERE user_id = ?1 AND deleted_at_ms IS NULL
             ORDER BY created_at_ms ASC, id ASC",
        )?;
        let rows: Vec<(String, String, i64, i64)> = stmt
            .query_map(params![user_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);

        let mut winners: HashMap<String, String> = HashMap::new();
        let mut remap: HashMap<String, String> = HashMap::new();

        for (id, name, _created_at, prev_updated) in rows {
            let key = name.trim().to_lowercase();
            if let Some(winner_id) = winners.get(&key) {
                if winner_id != &id {
                    let next_updated = now_ms.max(prev_updated.saturating_add(1));
                    let loser_seq = Self::next_seq(tx, user_id)?;
                    tx.execute(
                        "UPDATE sync_tags SET deleted_at_ms = ?1, updated_at_ms = ?1, server_seq = ?2
                         WHERE user_id = ?3 AND id = ?4",
                        params![next_updated, loser_seq, user_id, id],
                    )?;

                    let mut s_stmt = tx.prepare(
                        "SELECT id, updated_at_ms FROM sync_sessions
                         WHERE user_id = ?1 AND tag_id = ?2",
                    )?;
                    let linked: Vec<(String, i64)> = s_stmt
                        .query_map(params![user_id, id], |r| Ok((r.get(0)?, r.get(1)?)))?
                        .collect::<Result<Vec<_>, _>>()?;
                    drop(s_stmt);

                    for (sid, s_updated) in linked {
                        let s_seq = Self::next_seq(tx, user_id)?;
                        let s_next_updated = next_updated.max(s_updated.saturating_add(1));
                        tx.execute(
                            "UPDATE sync_sessions SET tag_id = ?1, updated_at_ms = ?2, server_seq = ?3
                             WHERE user_id = ?4 AND id = ?5",
                            params![winner_id, s_next_updated, s_seq, user_id, sid],
                        )?;
                    }
                    remap.insert(id, winner_id.clone());
                }
            } else {
                winners.insert(key, id);
            }
        }
        Ok(remap)
    }

    fn clear_deleted_interrupt_reason_references(
        tx: &rusqlite::Transaction<'_>,
        user_id: &str,
        reason_id: &str,
        ts_ms: i64,
    ) -> Result<(), DbError> {
        let mut stmt = tx.prepare(
            "SELECT id, updated_at_ms FROM sync_sessions
             WHERE user_id = ?1 AND interrupt_reason_id = ?2 AND deleted_at_ms IS NULL",
        )?;
        let affected: Vec<(String, i64)> = stmt
            .query_map(params![user_id, reason_id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);

        for (sid, prev_updated) in affected {
            let seq = Self::next_seq(tx, user_id)?;
            let next_updated = ts_ms.max(prev_updated.saturating_add(1));
            tx.execute(
                "UPDATE sync_sessions SET interrupt_reason_id = NULL, updated_at_ms = ?1, server_seq = ?2
                 WHERE user_id = ?3 AND id = ?4",
                params![next_updated, seq, user_id, sid],
            )?;
        }
        Ok(())
    }

    fn dedup_active_interrupt_reasons(
        tx: &rusqlite::Transaction<'_>,
        user_id: &str,
        now_ms: i64,
    ) -> Result<HashMap<String, String>, DbError> {
        let mut stmt = tx.prepare(
            "SELECT id, name, created_at_ms, updated_at_ms
             FROM sync_interrupt_reasons
             WHERE user_id = ?1 AND deleted_at_ms IS NULL
             ORDER BY created_at_ms ASC, id ASC",
        )?;
        let rows: Vec<(String, String, i64, i64)> = stmt
            .query_map(params![user_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);

        let mut winners: HashMap<String, String> = HashMap::new();
        let mut remap: HashMap<String, String> = HashMap::new();

        for (id, name, _created_at, prev_updated) in rows {
            let key = name.trim().to_lowercase();
            if let Some(winner_id) = winners.get(&key) {
                if winner_id != &id {
                    let next_updated = now_ms.max(prev_updated.saturating_add(1));
                    let loser_seq = Self::next_seq(tx, user_id)?;
                    tx.execute(
                        "UPDATE sync_interrupt_reasons
                         SET deleted_at_ms = ?1, updated_at_ms = ?1, server_seq = ?2
                         WHERE user_id = ?3 AND id = ?4",
                        params![next_updated, loser_seq, user_id, id],
                    )?;

                    let mut s_stmt = tx.prepare(
                        "SELECT id, updated_at_ms FROM sync_sessions
                         WHERE user_id = ?1 AND interrupt_reason_id = ?2",
                    )?;
                    let linked: Vec<(String, i64)> = s_stmt
                        .query_map(params![user_id, id], |r| Ok((r.get(0)?, r.get(1)?)))?
                        .collect::<Result<Vec<_>, _>>()?;
                    drop(s_stmt);

                    for (sid, s_updated) in linked {
                        let s_seq = Self::next_seq(tx, user_id)?;
                        let s_next_updated = next_updated.max(s_updated.saturating_add(1));
                        tx.execute(
                            "UPDATE sync_sessions
                             SET interrupt_reason_id = ?1, updated_at_ms = ?2, server_seq = ?3
                             WHERE user_id = ?4 AND id = ?5",
                            params![winner_id, s_next_updated, s_seq, user_id, sid],
                        )?;
                    }
                    remap.insert(id, winner_id.clone());
                }
            } else {
                winners.insert(key, id);
            }
        }
        Ok(remap)
    }
}
