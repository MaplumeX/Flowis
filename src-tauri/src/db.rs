use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};
use thiserror::Error;
use uuid::Uuid;

use crate::models::{
    ActiveSessionRecord, AppSettings, CueMode, FocusSession, HistoryPayload, HistorySummary,
    SessionStatus, Tag, ThemeMode,
};

#[derive(Debug, Error)]
pub enum DbError {
    #[error("database error: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("invalid input: {0}")]
    Invalid(String),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("internal lock error")]
    Lock,
}

pub struct Database {
    conn: Mutex<Connection>,
}

const VALID_TAG_COLORS: [&str; 6] = ["stone", "amber", "sage", "slate", "clay", "plum"];
pub const MAX_GRACE_SEC: u64 = 3600;

impl Database {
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
        // Foreign keys keep deleting a tag non-destructive (ON DELETE SET NULL),
        // preserving historical focus totals. See ADR 2026-12-18-flowis-core-and-overtime-engine.
        conn.execute_batch(
            "
            PRAGMA foreign_keys = ON;
            PRAGMA journal_mode = WAL;

            CREATE TABLE IF NOT EXISTS tags (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                color_key TEXT NOT NULL DEFAULT 'stone',
                created_at_ms INTEGER NOT NULL,
                archived_at_ms INTEGER NULL,
                sort_order INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS focus_sessions (
                id TEXT PRIMARY KEY,
                tag_id TEXT NULL REFERENCES tags(id) ON DELETE SET NULL,
                started_at_ms INTEGER NOT NULL,
                ended_at_ms INTEGER NOT NULL,
                planned_sec INTEGER NOT NULL,
                actual_focus_sec INTEGER NOT NULL,
                overtime_sec INTEGER NOT NULL,
                paused_sec INTEGER NOT NULL,
                status TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_focus_sessions_started
                ON focus_sessions(started_at_ms DESC);

            CREATE INDEX IF NOT EXISTS idx_focus_sessions_tag
                ON focus_sessions(tag_id);

            CREATE TABLE IF NOT EXISTS active_session (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                session_id TEXT NOT NULL,
                tag_id TEXT NULL REFERENCES tags(id) ON DELETE SET NULL,
                started_at_ms INTEGER NOT NULL,
                planned_sec INTEGER NOT NULL,
                grace_sec INTEGER NOT NULL,
                paused_total_ms INTEGER NOT NULL DEFAULT 0,
                paused_at_ms INTEGER NULL,
                cue_fired INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            ",
        )?;

        // Additive columns preserve existing local tags/sessions across upgrades without table rebuilds.
        // See ADR 2026-12-18-matter-management-and-dialog-redesign.
        Self::migrate_tags_columns(&conn)?;
        Ok(())
    }

    fn migrate_tags_columns(conn: &Connection) -> Result<(), DbError> {
        let mut stmt = conn.prepare("PRAGMA table_info(tags)")?;
        let col_names: Vec<String> = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);

        if !col_names.iter().any(|c| c == "archived_at_ms") {
            conn.execute(
                "ALTER TABLE tags ADD COLUMN archived_at_ms INTEGER NULL",
                [],
            )?;
        }
        if !col_names.iter().any(|c| c == "sort_order") {
            conn.execute(
                "ALTER TABLE tags ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0",
                [],
            )?;
            let mut id_stmt =
                conn.prepare("SELECT id FROM tags ORDER BY created_at_ms ASC, id ASC")?;
            let existing_ids: Vec<String> = id_stmt
                .query_map([], |row| row.get::<_, String>(0))?
                .collect::<Result<Vec<_>, _>>()?;
            drop(id_stmt);
            for (idx, id) in existing_ids.iter().enumerate() {
                conn.execute(
                    "UPDATE tags SET sort_order = ?1 WHERE id = ?2",
                    params![idx as i64, id],
                )?;
            }
        }
        Ok(())
    }

    #[cfg(test)]
    pub fn from_connection_for_test(conn: Connection) -> Result<Self, DbError> {
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    pub fn get_settings(&self) -> Result<AppSettings, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut settings = AppSettings::default();
        let mut stmt = conn.prepare("SELECT key, value FROM app_settings")?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;
        for row in rows {
            let (k, v) = row?;
            match k.as_str() {
                "theme_mode" => settings.theme_mode = ThemeMode::from_db(&v),
                "grace_sec" => {
                    if let Ok(sec) = v.parse::<u64>() {
                        settings.grace_sec = sec.min(MAX_GRACE_SEC);
                    }
                }
                "cue_mode" => settings.cue_mode = CueMode::from_db(&v),
                "keep_screen_on" => settings.keep_screen_on = v == "true",
                "last_duration_min" => {
                    if let Ok(min) = v.parse::<u32>() {
                        settings.last_duration_min = min.clamp(1, 120);
                    }
                }
                "focus_mode_enabled" => settings.focus_mode_enabled = v == "true",
                "focus_mode_dnd" => settings.focus_mode_dnd = v == "true",
                _ => {}
            }
        }
        Ok(settings)
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<AppSettings, DbError> {
        let normalized = AppSettings {
            theme_mode: settings.theme_mode.clone(),
            grace_sec: settings.grace_sec.min(MAX_GRACE_SEC),
            cue_mode: settings.cue_mode.clone(),
            keep_screen_on: settings.keep_screen_on,
            last_duration_min: settings.last_duration_min.clamp(1, 120),
            focus_mode_enabled: settings.focus_mode_enabled,
            focus_mode_dnd: settings.focus_mode_dnd,
        };
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let pairs = [
            ("theme_mode", normalized.theme_mode.as_str().to_string()),
            ("grace_sec", normalized.grace_sec.to_string()),
            ("cue_mode", normalized.cue_mode.as_str().to_string()),
            (
                "keep_screen_on",
                if normalized.keep_screen_on {
                    "true"
                } else {
                    "false"
                }
                .to_string(),
            ),
            (
                "last_duration_min",
                normalized.last_duration_min.to_string(),
            ),
            (
                "focus_mode_enabled",
                if normalized.focus_mode_enabled {
                    "true"
                } else {
                    "false"
                }
                .to_string(),
            ),
            (
                "focus_mode_dnd",
                if normalized.focus_mode_dnd {
                    "true"
                } else {
                    "false"
                }
                .to_string(),
            ),
        ];
        for (k, v) in pairs {
            conn.execute(
                "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![k, v],
            )?;
        }
        Ok(normalized)
    }

    pub fn set_last_duration_min(&self, min: u32) -> Result<(), DbError> {
        let clamped = min.clamp(1, 120);
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute(
            "INSERT INTO app_settings (key, value) VALUES ('last_duration_min', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![clamped.to_string()],
        )?;
        Ok(())
    }

    pub fn list_tags(&self) -> Result<Vec<Tag>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut stmt = conn.prepare(
            "SELECT id, name, color_key, created_at_ms, archived_at_ms, sort_order
             FROM tags
             ORDER BY sort_order ASC, created_at_ms ASC",
        )?;
        let rows = stmt.query_map([], Self::map_tag_row)?;
        let mut tags = Vec::new();
        for row in rows {
            tags.push(row?);
        }
        Ok(tags)
    }

    fn map_tag_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Tag> {
        Ok(Tag {
            id: row.get(0)?,
            name: row.get(1)?,
            color_key: row.get(2)?,
            created_at_ms: row.get(3)?,
            archived_at_ms: row.get(4)?,
            sort_order: row.get(5)?,
        })
    }

    pub fn create_tag(
        &self,
        name: &str,
        color_key: Option<&str>,
        now_ms: i64,
    ) -> Result<Tag, DbError> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(DbError::Invalid("事项名称不能为空".to_string()));
        }
        if trimmed.chars().count() > 24 {
            return Err(DbError::Invalid("事项名称不能超过 24 个字符".to_string()));
        }
        let color = color_key
            .filter(|c| VALID_TAG_COLORS.contains(c))
            .unwrap_or("stone")
            .to_string();
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let next_sort: i64 = conn.query_row(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM tags",
            [],
            |row| row.get(0),
        )?;
        let tag = Tag {
            id: Uuid::new_v4().to_string(),
            name: trimmed.to_string(),
            color_key: color,
            created_at_ms: now_ms,
            archived_at_ms: None,
            sort_order: next_sort,
        };
        let res = conn.execute(
            "INSERT INTO tags (id, name, color_key, created_at_ms, archived_at_ms, sort_order)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                tag.id,
                tag.name,
                tag.color_key,
                tag.created_at_ms,
                tag.archived_at_ms,
                tag.sort_order
            ],
        );
        match res {
            Ok(_) => Ok(tag),
            Err(rusqlite::Error::SqliteFailure(err, _))
                if err.extended_code == rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE =>
            {
                Err(DbError::Invalid("已存在同名事项".to_string()))
            }
            Err(e) => Err(DbError::Sql(e)),
        }
    }

    pub fn update_tag(&self, id: &str, name: &str, color_key: &str) -> Result<Tag, DbError> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(DbError::Invalid("事项名称不能为空".to_string()));
        }
        if trimmed.chars().count() > 24 {
            return Err(DbError::Invalid("事项名称不能超过 24 个字符".to_string()));
        }
        let color = if VALID_TAG_COLORS.contains(&color_key) {
            color_key
        } else {
            "stone"
        };
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let updated = conn.execute(
            "UPDATE tags SET name = ?1, color_key = ?2 WHERE id = ?3",
            params![trimmed, color, id],
        );
        match updated {
            Ok(0) => return Err(DbError::NotFound("事项不存在".to_string())),
            Ok(_) => {}
            Err(rusqlite::Error::SqliteFailure(err, _))
                if err.extended_code == rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE =>
            {
                return Err(DbError::Invalid("已存在同名事项".to_string()))
            }
            Err(e) => return Err(DbError::Sql(e)),
        }
        let tag = conn.query_row(
            "SELECT id, name, color_key, created_at_ms, archived_at_ms, sort_order
             FROM tags WHERE id = ?1",
            params![id],
            Self::map_tag_row,
        )?;
        Ok(tag)
    }

    pub fn set_tag_archived(&self, id: &str, archived: bool, now_ms: i64) -> Result<Tag, DbError> {
        let archived_at = if archived { Some(now_ms) } else { None };
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let changed = conn.execute(
            "UPDATE tags SET archived_at_ms = ?1 WHERE id = ?2",
            params![archived_at, id],
        )?;
        if changed == 0 {
            return Err(DbError::NotFound("事项不存在".to_string()));
        }
        let tag = conn.query_row(
            "SELECT id, name, color_key, created_at_ms, archived_at_ms, sort_order
             FROM tags WHERE id = ?1",
            params![id],
            Self::map_tag_row,
        )?;
        Ok(tag)
    }

    pub fn reorder_tags(&self, ids: &[String]) -> Result<Vec<Tag>, DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        for (idx, id) in ids.iter().enumerate() {
            tx.execute(
                "UPDATE tags SET sort_order = ?1 WHERE id = ?2",
                params![idx as i64, id],
            )?;
        }
        tx.commit()?;
        drop(conn);
        self.list_tags()
    }

    pub fn delete_tag(&self, id: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let count = conn.execute("DELETE FROM tags WHERE id = ?1", params![id])?;
        if count == 0 {
            return Err(DbError::NotFound("事项不存在".to_string()));
        }
        Ok(())
    }

    pub fn load_active_session(&self) -> Result<Option<ActiveSessionRecord>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let rec = conn
            .query_row(
                "SELECT session_id, tag_id, started_at_ms, planned_sec, grace_sec,
                        paused_total_ms, paused_at_ms, cue_fired
                 FROM active_session WHERE id = 1",
                [],
                |row| {
                    Ok(ActiveSessionRecord {
                        session_id: row.get(0)?,
                        tag_id: row.get(1)?,
                        started_at_ms: row.get(2)?,
                        planned_sec: row.get::<_, i64>(3)?.max(0) as u64,
                        grace_sec: row.get::<_, i64>(4)?.max(0) as u64,
                        paused_total_ms: row.get(5)?,
                        paused_at_ms: row.get(6)?,
                        cue_fired: row.get::<_, i64>(7)? != 0,
                    })
                },
            )
            .optional()?;
        Ok(rec)
    }

    pub fn save_active_session(&self, rec: &ActiveSessionRecord) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute(
            "INSERT INTO active_session
                (id, session_id, tag_id, started_at_ms, planned_sec, grace_sec,
                 paused_total_ms, paused_at_ms, cue_fired)
             VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO UPDATE SET
                session_id = excluded.session_id,
                tag_id = excluded.tag_id,
                started_at_ms = excluded.started_at_ms,
                planned_sec = excluded.planned_sec,
                grace_sec = excluded.grace_sec,
                paused_total_ms = excluded.paused_total_ms,
                paused_at_ms = excluded.paused_at_ms,
                cue_fired = excluded.cue_fired",
            params![
                rec.session_id,
                rec.tag_id,
                rec.started_at_ms,
                rec.planned_sec as i64,
                rec.grace_sec as i64,
                rec.paused_total_ms,
                rec.paused_at_ms,
                if rec.cue_fired { 1i64 } else { 0i64 }
            ],
        )?;
        Ok(())
    }

    pub fn clear_active_session(&self) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute("DELETE FROM active_session WHERE id = 1", [])?;
        Ok(())
    }

    pub fn insert_session(&self, session: &FocusSession) -> Result<FocusSession, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute(
            "INSERT INTO focus_sessions
                (id, tag_id, started_at_ms, ended_at_ms, planned_sec,
                 actual_focus_sec, overtime_sec, paused_sec, status)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                session.id,
                session.tag_id,
                session.started_at_ms,
                session.ended_at_ms,
                session.planned_sec as i64,
                session.actual_focus_sec as i64,
                session.overtime_sec as i64,
                session.paused_sec as i64,
                session.status.as_str(),
            ],
        )?;
        drop(conn);
        self.get_session_by_id(&session.id)?
            .ok_or_else(|| DbError::NotFound("会话保存失败".to_string()))
    }

    pub fn get_session_by_id(&self, id: &str) -> Result<Option<FocusSession>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let session = conn
            .query_row(
                "SELECT s.id, s.tag_id, t.name, t.color_key, s.started_at_ms, s.ended_at_ms,
                        s.planned_sec, s.actual_focus_sec, s.overtime_sec, s.paused_sec, s.status
                 FROM focus_sessions s
                 LEFT JOIN tags t ON s.tag_id = t.id
                 WHERE s.id = ?1",
                params![id],
                Self::map_session_row,
            )
            .optional()?;
        Ok(session)
    }

    pub fn update_session_tag(
        &self,
        session_id: &str,
        tag_id: Option<&str>,
    ) -> Result<FocusSession, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        if let Some(tid) = tag_id {
            let exists: bool = conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM tags WHERE id = ?1)",
                params![tid],
                |r| r.get(0),
            )?;
            if !exists {
                return Err(DbError::NotFound("事项不存在".to_string()));
            }
        }
        let changed = conn.execute(
            "UPDATE focus_sessions SET tag_id = ?1 WHERE id = ?2",
            params![tag_id, session_id],
        )?;
        if changed == 0 {
            return Err(DbError::NotFound("专注记录不存在".to_string()));
        }
        drop(conn);
        self.get_session_by_id(session_id)?
            .ok_or_else(|| DbError::NotFound("专注记录不存在".to_string()))
    }

    pub fn delete_session(&self, session_id: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let changed = conn.execute(
            "DELETE FROM focus_sessions WHERE id = ?1",
            params![session_id],
        )?;
        if changed == 0 {
            return Err(DbError::NotFound("专注记录不存在".to_string()));
        }
        Ok(())
    }

    pub fn get_history(
        &self,
        tag_id: Option<&str>,
        today_start_ms: i64,
        week_start_ms: i64,
    ) -> Result<HistoryPayload, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;

        let (today_focus, today_overtime, today_count): (i64, i64, i64) = conn.query_row(
            "SELECT COALESCE(SUM(actual_focus_sec), 0),
                    COALESCE(SUM(overtime_sec), 0),
                    COUNT(*)
             FROM focus_sessions
             WHERE started_at_ms >= ?1",
            params![today_start_ms],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;

        let (week_focus, week_overtime, week_count): (i64, i64, i64) = conn.query_row(
            "SELECT COALESCE(SUM(actual_focus_sec), 0),
                    COALESCE(SUM(overtime_sec), 0),
                    COUNT(*)
             FROM focus_sessions
             WHERE started_at_ms >= ?1",
            params![week_start_ms],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;

        let summary = HistorySummary {
            today_focus_sec: today_focus.max(0) as u64,
            today_overtime_sec: today_overtime.max(0) as u64,
            today_sessions: today_count.max(0) as u64,
            week_focus_sec: week_focus.max(0) as u64,
            week_overtime_sec: week_overtime.max(0) as u64,
            week_sessions: week_count.max(0) as u64,
        };

        let mut sessions = Vec::new();
        if let Some(tid) = tag_id {
            if tid == "__untagged__" {
                let mut stmt = conn.prepare(
                    "SELECT s.id, s.tag_id, t.name, t.color_key, s.started_at_ms, s.ended_at_ms,
                            s.planned_sec, s.actual_focus_sec, s.overtime_sec, s.paused_sec, s.status
                     FROM focus_sessions s
                     LEFT JOIN tags t ON s.tag_id = t.id
                     WHERE s.tag_id IS NULL
                     ORDER BY s.started_at_ms DESC
                     LIMIT 200",
                )?;
                let rows = stmt.query_map([], Self::map_session_row)?;
                for row in rows {
                    sessions.push(row?);
                }
            } else {
                let mut stmt = conn.prepare(
                    "SELECT s.id, s.tag_id, t.name, t.color_key, s.started_at_ms, s.ended_at_ms,
                            s.planned_sec, s.actual_focus_sec, s.overtime_sec, s.paused_sec, s.status
                     FROM focus_sessions s
                     LEFT JOIN tags t ON s.tag_id = t.id
                     WHERE s.tag_id = ?1
                     ORDER BY s.started_at_ms DESC
                     LIMIT 200",
                )?;
                let rows = stmt.query_map(params![tid], Self::map_session_row)?;
                for row in rows {
                    sessions.push(row?);
                }
            }
        } else {
            let mut stmt = conn.prepare(
                "SELECT s.id, s.tag_id, t.name, t.color_key, s.started_at_ms, s.ended_at_ms,
                        s.planned_sec, s.actual_focus_sec, s.overtime_sec, s.paused_sec, s.status
                 FROM focus_sessions s
                 LEFT JOIN tags t ON s.tag_id = t.id
                 ORDER BY s.started_at_ms DESC
                 LIMIT 200",
            )?;
            let rows = stmt.query_map([], Self::map_session_row)?;
            for row in rows {
                sessions.push(row?);
            }
        }

        let mut used_stmt =
            conn.prepare("SELECT DISTINCT tag_id FROM focus_sessions WHERE tag_id IS NOT NULL")?;
        let used_tag_ids: Vec<String> = used_stmt
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(HistoryPayload {
            summary,
            sessions,
            used_tag_ids,
        })
    }

    fn map_session_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<FocusSession> {
        let status_str: String = row.get(10)?;
        Ok(FocusSession {
            id: row.get(0)?,
            tag_id: row.get(1)?,
            tag_name: row.get(2)?,
            tag_color_key: row.get(3)?,
            started_at_ms: row.get(4)?,
            ended_at_ms: row.get(5)?,
            planned_sec: row.get::<_, i64>(6)?.max(0) as u64,
            actual_focus_sec: row.get::<_, i64>(7)?.max(0) as u64,
            overtime_sec: row.get::<_, i64>(8)?.max(0) as u64,
            paused_sec: row.get::<_, i64>(9)?.max(0) as u64,
            status: SessionStatus::from_db(&status_str),
        })
    }
}
