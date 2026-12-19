use std::collections::{BTreeSet, HashMap};
use std::path::Path;
use std::sync::Mutex;

use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use thiserror::Error;
use uuid::Uuid;

use crate::models::{
    ActiveSessionRecord, AppSettings, CueMode, FocusSession, HistoryPayload, HistoryQuery,
    HistorySummary, HourlyBucket, SessionStatus, StatsPayload, StatsQuery, StatusBreakdown,
    StreakSummary, Tag, TagStatItem, ThemeMode, TimerMode, TrendBucket, UpdateSessionInput,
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
pub const MIN_DURATION_MIN: u32 = 1;
pub const MAX_DURATION_MIN: u32 = 120;
pub const MAX_QUICK_DURATIONS: usize = 6;
pub const MAX_NOTE_LENGTH: usize = 200;
pub const HISTORY_PAGE_SIZE: usize = 50;
pub const MAX_HISTORY_PAGE_SIZE: usize = 200;

fn normalize_note(raw: Option<&str>) -> Result<Option<String>, DbError> {
    let Some(s) = raw else {
        return Ok(None);
    };
    let trimmed = s.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > MAX_NOTE_LENGTH {
        return Err(DbError::Invalid(format!(
            "备注不能超过 {MAX_NOTE_LENGTH} 个字符"
        )));
    }
    Ok(Some(trimmed.to_string()))
}

fn escape_like_pattern(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 4);
    for ch in raw.chars() {
        match ch {
            '\\' | '%' | '_' => {
                out.push('\\');
                out.push(ch);
            }
            _ => out.push(ch),
        }
    }
    out
}

// Keeps quick anchors valid for the 1-120m ruler and prevents duplicate keys/layoutId collisions.
// See ADR 2026-12-19-configurable-quick-durations.
pub fn normalize_quick_durations(raw: &[u32]) -> Vec<u32> {
    let mut unique = BTreeSet::new();
    for &min in raw {
        if min == 0 {
            continue;
        }
        unique.insert(min.clamp(MIN_DURATION_MIN, MAX_DURATION_MIN));
    }
    let normalized: Vec<u32> = unique.into_iter().take(MAX_QUICK_DURATIONS).collect();
    if normalized.is_empty() {
        crate::models::default_quick_durations_min()
    } else {
        normalized
    }
}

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
                status TEXT NOT NULL,
                note TEXT NULL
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
        // Keeps rollback safe because older queries select explicit columns and ignore nullable note.
        // See ADR 2026-12-19-focus-record-management.
        Self::migrate_focus_sessions_columns(&conn)?;
        Ok(())
    }

    fn migrate_focus_sessions_columns(conn: &Connection) -> Result<(), DbError> {
        let mut stmt = conn.prepare("PRAGMA table_info(focus_sessions)")?;
        let col_names: Vec<String> = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);

        if !col_names.iter().any(|c| c == "note") {
            conn.execute("ALTER TABLE focus_sessions ADD COLUMN note TEXT NULL", [])?;
        }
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
                        settings.last_duration_min = min.clamp(MIN_DURATION_MIN, MAX_DURATION_MIN);
                    }
                }
                "last_timer_mode" => settings.last_timer_mode = TimerMode::from_db(&v),
                "quick_durations_min" => {
                    if let Ok(parsed) = serde_json::from_str::<Vec<u32>>(&v) {
                        settings.quick_durations_min = normalize_quick_durations(&parsed);
                    }
                }
                "focus_mode_enabled" => settings.focus_mode_enabled = v == "true",
                "focus_mode_dnd" => settings.focus_mode_dnd = v == "true",
                "auto_check_updates" => settings.auto_check_updates = v != "false",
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
            last_duration_min: settings
                .last_duration_min
                .clamp(MIN_DURATION_MIN, MAX_DURATION_MIN),
            last_timer_mode: settings.last_timer_mode,
            quick_durations_min: normalize_quick_durations(&settings.quick_durations_min),
            focus_mode_enabled: settings.focus_mode_enabled,
            focus_mode_dnd: settings.focus_mode_dnd,
            auto_check_updates: settings.auto_check_updates,
        };
        let quick_durations_json = serde_json::to_string(&normalized.quick_durations_min)
            .map_err(|e| DbError::Invalid(format!("failed to serialize quick durations: {e}")))?;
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
                "last_timer_mode",
                normalized.last_timer_mode.as_str().to_string(),
            ),
            ("quick_durations_min", quick_durations_json),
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
            (
                "auto_check_updates",
                if normalized.auto_check_updates {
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

    pub fn set_last_timer_mode(&self, mode: TimerMode) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute(
            "INSERT INTO app_settings (key, value) VALUES ('last_timer_mode', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![mode.as_str()],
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

    fn check_interval_overlap(
        tx: &rusqlite::Transaction<'_>,
        started_at_ms: i64,
        ended_at_ms: i64,
        exclude_id: Option<&str>,
    ) -> Result<(), DbError> {
        // Strict open-interval overlap check prevents double-counted totals while allowing
        // back-to-back sessions at exact boundaries. See ADR 2026-12-19-manual-session-backfill.
        let overlaps_history: bool = if let Some(excluded) = exclude_id {
            tx.query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM focus_sessions
                    WHERE id != ?3 AND started_at_ms < ?2 AND ended_at_ms > ?1
                )",
                params![started_at_ms, ended_at_ms, excluded],
                |r| r.get(0),
            )?
        } else {
            tx.query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM focus_sessions
                    WHERE started_at_ms < ?2 AND ended_at_ms > ?1
                )",
                params![started_at_ms, ended_at_ms],
                |r| r.get(0),
            )?
        };
        if overlaps_history {
            return Err(DbError::Invalid(
                "该时间段与已有专注记录重叠，请调整开始时间或时长".to_string(),
            ));
        }

        let overlaps_active: bool = tx.query_row(
            "SELECT EXISTS(
                SELECT 1 FROM active_session
                WHERE id = 1 AND started_at_ms < ?1
            )",
            params![ended_at_ms],
            |r| r.get(0),
        )?;
        if overlaps_active {
            return Err(DbError::Invalid(
                "该时间段与当前进行中的专注重叠，请调整开始时间或时长".to_string(),
            ));
        }
        Ok(())
    }

    pub fn insert_session(&self, session: &FocusSession) -> Result<FocusSession, DbError> {
        let note = normalize_note(session.note.as_deref())?;
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute(
            "INSERT INTO focus_sessions
                (id, tag_id, started_at_ms, ended_at_ms, planned_sec,
                 actual_focus_sec, overtime_sec, paused_sec, status, note)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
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
                note,
            ],
        )?;
        drop(conn);
        self.get_session_by_id(&session.id)?
            .ok_or_else(|| DbError::NotFound("会话保存失败".to_string()))
    }

    pub fn create_manual_session(
        &self,
        started_at_ms: i64,
        duration_min: u32,
        tag_id: Option<&str>,
        note: Option<&str>,
        now_ms: i64,
    ) -> Result<FocusSession, DbError> {
        if !(MIN_DURATION_MIN..=MAX_DURATION_MIN).contains(&duration_min) {
            return Err(DbError::Invalid(format!(
                "时长需在 {MIN_DURATION_MIN}–{MAX_DURATION_MIN} 分钟之间"
            )));
        }
        if started_at_ms <= 0 {
            return Err(DbError::Invalid("开始时间无效".to_string()));
        }
        let normalized_note = normalize_note(note)?;
        let duration_ms = i64::from(duration_min) * 60_000;
        let ended_at_ms = started_at_ms
            .checked_add(duration_ms)
            .ok_or_else(|| DbError::Invalid("时间范围无效".to_string()))?;
        if ended_at_ms > now_ms {
            return Err(DbError::Invalid("补记结束时间不能晚于当前时间".to_string()));
        }

        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;

        if let Some(tid) = tag_id {
            let exists: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM tags WHERE id = ?1)",
                params![tid],
                |r| r.get(0),
            )?;
            if !exists {
                return Err(DbError::NotFound("事项不存在".to_string()));
            }
        }

        Self::check_interval_overlap(&tx, started_at_ms, ended_at_ms, None)?;

        let planned_sec = u64::from(duration_min) * 60;
        let id = Uuid::new_v4().to_string();
        tx.execute(
            "INSERT INTO focus_sessions
                (id, tag_id, started_at_ms, ended_at_ms, planned_sec,
                 actual_focus_sec, overtime_sec, paused_sec, status, note)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, 0, ?7, ?8)",
            params![
                id,
                tag_id,
                started_at_ms,
                ended_at_ms,
                planned_sec as i64,
                planned_sec as i64,
                SessionStatus::Completed.as_str(),
                normalized_note,
            ],
        )?;
        tx.commit()?;
        drop(conn);

        self.get_session_by_id(&id)?
            .ok_or_else(|| DbError::NotFound("会话保存失败".to_string()))
    }

    pub fn update_session(
        &self,
        input: &UpdateSessionInput,
        now_ms: i64,
    ) -> Result<FocusSession, DbError> {
        let normalized_note = normalize_note(input.note.as_deref())?;
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;

        let existing: Option<(i64, i64, i64, i64, i64, i64, String)> = tx
            .query_row(
                "SELECT started_at_ms, ended_at_ms, planned_sec, actual_focus_sec,
                        overtime_sec, paused_sec, status
                 FROM focus_sessions
                 WHERE id = ?1",
                params![input.session_id],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                        row.get(6)?,
                    ))
                },
            )
            .optional()?;
        let Some((
            old_start,
            old_end,
            old_planned,
            old_actual,
            old_overtime,
            old_paused,
            old_status,
        )) = existing
        else {
            return Err(DbError::NotFound("专注记录不存在".to_string()));
        };

        if let Some(ref tid) = input.tag_id {
            let exists: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM tags WHERE id = ?1)",
                params![tid],
                |r| r.get(0),
            )?;
            if !exists {
                return Err(DbError::NotFound("事项不存在".to_string()));
            }
        }

        // Preserve stored overtime/pause/status when duration is unchanged so note/matter/start-time
        // edits never wipe real-timer flow data. See ADR 2026-12-19-focus-record-management.
        let (
            final_start,
            final_end,
            final_planned,
            final_actual,
            final_overtime,
            final_paused,
            final_status,
            check_overlap,
        ) = if let Some(new_dur) = input.new_duration_min {
            if !(MIN_DURATION_MIN..=MAX_DURATION_MIN).contains(&new_dur) {
                return Err(DbError::Invalid(format!(
                    "时长需在 {MIN_DURATION_MIN}–{MAX_DURATION_MIN} 分钟之间"
                )));
            }
            let start = input.new_started_at_ms.unwrap_or(old_start);
            if start <= 0 {
                return Err(DbError::Invalid("开始时间无效".to_string()));
            }
            let dur_ms = i64::from(new_dur) * 60_000;
            let end = start
                .checked_add(dur_ms)
                .ok_or_else(|| DbError::Invalid("时间范围无效".to_string()))?;
            if end > now_ms {
                return Err(DbError::Invalid("结束时间不能晚于当前时间".to_string()));
            }
            let sec = i64::from(new_dur) * 60;
            (
                start,
                end,
                sec,
                sec,
                0i64,
                0i64,
                SessionStatus::Completed.as_str().to_string(),
                true,
            )
        } else if let Some(new_start) = input.new_started_at_ms {
            if new_start <= 0 {
                return Err(DbError::Invalid("开始时间无效".to_string()));
            }
            let delta = new_start
                .checked_sub(old_start)
                .ok_or_else(|| DbError::Invalid("时间范围无效".to_string()))?;
            let end = old_end
                .checked_add(delta)
                .ok_or_else(|| DbError::Invalid("时间范围无效".to_string()))?;
            if end > now_ms {
                return Err(DbError::Invalid("结束时间不能晚于当前时间".to_string()));
            }
            let changed = new_start != old_start;
            (
                new_start,
                end,
                old_planned,
                old_actual,
                old_overtime,
                old_paused,
                old_status,
                changed,
            )
        } else {
            (
                old_start,
                old_end,
                old_planned,
                old_actual,
                old_overtime,
                old_paused,
                old_status,
                false,
            )
        };

        if check_overlap {
            Self::check_interval_overlap(&tx, final_start, final_end, Some(&input.session_id))?;
        }

        tx.execute(
            "UPDATE focus_sessions
             SET tag_id = ?1,
                 started_at_ms = ?2,
                 ended_at_ms = ?3,
                 planned_sec = ?4,
                 actual_focus_sec = ?5,
                 overtime_sec = ?6,
                 paused_sec = ?7,
                 status = ?8,
                 note = ?9
             WHERE id = ?10",
            params![
                input.tag_id,
                final_start,
                final_end,
                final_planned,
                final_actual,
                final_overtime,
                final_paused,
                final_status,
                normalized_note,
                input.session_id,
            ],
        )?;
        tx.commit()?;
        drop(conn);

        self.get_session_by_id(&input.session_id)?
            .ok_or_else(|| DbError::NotFound("专注记录不存在".to_string()))
    }

    pub fn restore_session(
        &self,
        session: &FocusSession,
        now_ms: i64,
    ) -> Result<FocusSession, DbError> {
        if session.id.trim().is_empty() {
            return Err(DbError::Invalid("专注记录 ID 无效".to_string()));
        }
        if session.started_at_ms <= 0 || session.ended_at_ms <= session.started_at_ms {
            return Err(DbError::Invalid("时间范围无效".to_string()));
        }
        if session.ended_at_ms > now_ms {
            return Err(DbError::Invalid("结束时间不能晚于当前时间".to_string()));
        }
        let normalized_note = normalize_note(session.note.as_deref())?;

        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;

        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM focus_sessions WHERE id = ?1)",
            params![session.id],
            |r| r.get(0),
        )?;
        if exists {
            return Err(DbError::Invalid("该专注记录已存在".to_string()));
        }

        // Enforce overlap checks on undo so backfilling an overlapping slot during the 6s window
        // cannot double-count totals. See ADR 2026-12-19-focus-record-management.
        Self::check_interval_overlap(&tx, session.started_at_ms, session.ended_at_ms, None)?;

        let safe_tag_id = if let Some(ref tid) = session.tag_id {
            let tag_exists: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM tags WHERE id = ?1)",
                params![tid],
                |r| r.get(0),
            )?;
            if tag_exists {
                Some(tid.as_str())
            } else {
                None
            }
        } else {
            None
        };

        tx.execute(
            "INSERT INTO focus_sessions
                (id, tag_id, started_at_ms, ended_at_ms, planned_sec,
                 actual_focus_sec, overtime_sec, paused_sec, status, note)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                session.id,
                safe_tag_id,
                session.started_at_ms,
                session.ended_at_ms,
                session.planned_sec as i64,
                session.actual_focus_sec as i64,
                session.overtime_sec as i64,
                session.paused_sec as i64,
                session.status.as_str(),
                normalized_note,
            ],
        )?;
        tx.commit()?;
        drop(conn);

        self.get_session_by_id(&session.id)?
            .ok_or_else(|| DbError::NotFound("恢复专注记录失败".to_string()))
    }

    pub fn get_session_by_id(&self, id: &str) -> Result<Option<FocusSession>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let session = conn
            .query_row(
                "SELECT s.id, s.tag_id, t.name, t.color_key, s.started_at_ms, s.ended_at_ms,
                        s.planned_sec, s.actual_focus_sec, s.overtime_sec, s.paused_sec, s.status, s.note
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

    pub fn get_history(&self, query: &HistoryQuery) -> Result<HistoryPayload, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;

        let (today_focus, today_overtime, today_count): (i64, i64, i64) = conn.query_row(
            "SELECT COALESCE(SUM(actual_focus_sec), 0),
                    COALESCE(SUM(overtime_sec), 0),
                    COUNT(*)
             FROM focus_sessions
             WHERE started_at_ms >= ?1",
            params![query.today_start_ms],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;

        let (week_focus, week_overtime, week_count): (i64, i64, i64) = conn.query_row(
            "SELECT COALESCE(SUM(actual_focus_sec), 0),
                    COALESCE(SUM(overtime_sec), 0),
                    COUNT(*)
             FROM focus_sessions
             WHERE started_at_ms >= ?1",
            params![query.week_start_ms],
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

        let mut base_clauses: Vec<String> = Vec::new();
        let mut base_params: Vec<SqlValue> = Vec::new();

        if let Some(ref tid) = query.tag_id {
            if tid == "__untagged__" {
                base_clauses.push("s.tag_id IS NULL".to_string());
            } else {
                base_clauses.push("s.tag_id = ?".to_string());
                base_params.push(SqlValue::Text(tid.clone()));
            }
        }

        if let Some(ref status_filter) = query.status_filter {
            match status_filter.as_str() {
                "completed" | "overtime" | "early_ended" => {
                    base_clauses.push("s.status = ?".to_string());
                    base_params.push(SqlValue::Text(status_filter.clone()));
                }
                _ => {}
            }
        }

        if let Some(range_start) = query.range_start_ms {
            base_clauses.push("s.started_at_ms >= ?".to_string());
            base_params.push(SqlValue::Integer(range_start));
        }

        if let Some(range_end) = query.range_end_ms {
            base_clauses.push("s.started_at_ms < ?".to_string());
            base_params.push(SqlValue::Integer(range_end));
        }

        if let Some(ref raw_search) = query.search {
            let trimmed = raw_search.trim();
            if !trimmed.is_empty() {
                let pattern = format!("%{}%", escape_like_pattern(&trimmed.to_lowercase()));
                base_clauses.push("LOWER(COALESCE(s.note, '')) LIKE ? ESCAPE '\\'".to_string());
                base_params.push(SqlValue::Text(pattern));
            }
        }

        let base_where = if base_clauses.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", base_clauses.join(" AND "))
        };

        let count_sql = format!("SELECT COUNT(*) FROM focus_sessions s {base_where}");
        let total_count_i64: i64 =
            conn.query_row(&count_sql, params_from_iter(base_params.iter()), |row| {
                row.get(0)
            })?;
        let total_count = total_count_i64.max(0) as u64;

        let mut list_clauses = base_clauses;
        let mut list_params = base_params;

        if let (Some(cursor_ts), Some(ref cursor_id)) =
            (query.cursor_started_at_ms, &query.cursor_id)
        {
            list_clauses
                .push("(s.started_at_ms < ? OR (s.started_at_ms = ? AND s.id < ?))".to_string());
            list_params.push(SqlValue::Integer(cursor_ts));
            list_params.push(SqlValue::Integer(cursor_ts));
            list_params.push(SqlValue::Text(cursor_id.clone()));
        }

        let page_limit = query
            .limit
            .map(|l| (l as usize).clamp(1, MAX_HISTORY_PAGE_SIZE))
            .unwrap_or(HISTORY_PAGE_SIZE);
        let fetch_limit = page_limit + 1;
        list_params.push(SqlValue::Integer(fetch_limit as i64));

        let list_where = if list_clauses.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", list_clauses.join(" AND "))
        };

        let list_sql = format!(
            "SELECT s.id, s.tag_id, t.name, t.color_key, s.started_at_ms, s.ended_at_ms,
                    s.planned_sec, s.actual_focus_sec, s.overtime_sec, s.paused_sec, s.status, s.note
             FROM focus_sessions s
             LEFT JOIN tags t ON s.tag_id = t.id
             {list_where}
             ORDER BY s.started_at_ms DESC, s.id DESC
             LIMIT ?"
        );

        let mut stmt = conn.prepare(&list_sql)?;
        let rows = stmt.query_map(params_from_iter(list_params.iter()), Self::map_session_row)?;
        let mut sessions = Vec::new();
        for row in rows {
            sessions.push(row?);
        }
        let has_more = sessions.len() > page_limit;
        if has_more {
            sessions.truncate(page_limit);
        }

        // Keep used_tag_ids global so archived matters remain filterable across pages.
        let mut used_stmt =
            conn.prepare("SELECT DISTINCT tag_id FROM focus_sessions WHERE tag_id IS NOT NULL")?;
        let used_tag_ids: Vec<String> = used_stmt
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(HistoryPayload {
            summary,
            sessions,
            used_tag_ids,
            has_more,
            total_count,
        })
    }

    pub fn get_stats(&self, query: &StatsQuery) -> Result<StatsPayload, DbError> {
        if query.range_end_ms <= query.range_start_ms {
            return Err(DbError::Invalid("统计时间范围无效".to_string()));
        }
        if query.bucket_starts_ms.is_empty() {
            return Err(DbError::Invalid("统计分桶不能为空".to_string()));
        }

        const DAY_MS: i64 = 86_400_000;
        const HOUR_MS: i64 = 3_600_000;

        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;

        // Compute global lenient streak without LIMIT 200 so long histories stay accurate.
        // See ADR 2026-12-19-focus-statistics-view.
        let mut all_days_stmt = conn.prepare("SELECT started_at_ms FROM focus_sessions")?;
        let all_timestamps = all_days_stmt.query_map([], |row| row.get::<_, i64>(0))?;
        let mut active_days = BTreeSet::new();
        for ts in all_timestamps {
            let started_ms = ts?;
            let day_offset = (started_ms - query.today_start_ms).div_euclid(DAY_MS);
            active_days.insert(day_offset);
        }
        drop(all_days_stmt);

        let has_any_sessions = !active_days.is_empty();
        let active_today = active_days.contains(&0);
        let mut longest_streak_days: u64 = 0;
        let mut running_streak: u64 = 0;
        let mut prev_day: Option<i64> = None;
        for &day in &active_days {
            if prev_day == Some(day - 1) {
                running_streak += 1;
            } else {
                running_streak = 1;
            }
            if running_streak > longest_streak_days {
                longest_streak_days = running_streak;
            }
            prev_day = Some(day);
        }

        let mut current_streak_days: u64 = 0;
        let start_day = if active_today {
            Some(0)
        } else if active_days.contains(&-1) {
            Some(-1)
        } else {
            None
        };
        if let Some(mut cursor) = start_day {
            while active_days.contains(&cursor) {
                current_streak_days += 1;
                cursor -= 1;
            }
        }

        let streak = StreakSummary {
            current_streak_days,
            longest_streak_days,
            total_active_days: active_days.len() as u64,
            active_today,
        };

        let mut trend_buckets: Vec<TrendBucket> = query
            .bucket_starts_ms
            .iter()
            .map(|&start| TrendBucket {
                bucket_start_ms: start,
                planned_focus_sec: 0,
                overtime_sec: 0,
                session_count: 0,
            })
            .collect();

        let mut hourly_buckets: Vec<HourlyBucket> = (0..24)
            .map(|hour| HourlyBucket {
                hour,
                focus_sec: 0,
                session_count: 0,
            })
            .collect();

        let mut status_breakdown = StatusBreakdown {
            completed_count: 0,
            completed_focus_sec: 0,
            overtime_count: 0,
            overtime_focus_sec: 0,
            early_ended_count: 0,
            early_ended_focus_sec: 0,
        };

        let mut total_focus_sec: u64 = 0;
        let mut total_overtime_sec: u64 = 0;
        let mut session_count: u64 = 0;
        let mut range_days = BTreeSet::new();
        let mut tag_map: HashMap<String, TagStatItem> = HashMap::new();
        let tz_offset_ms = i64::from(query.tz_offset_min) * 60_000;

        let mut stmt = conn.prepare(
            "SELECT s.tag_id, t.name, t.color_key, t.archived_at_ms,
                    s.started_at_ms, s.actual_focus_sec, s.overtime_sec, s.status
             FROM focus_sessions s
             LEFT JOIN tags t ON s.tag_id = t.id
             WHERE s.started_at_ms >= ?1 AND s.started_at_ms < ?2
             ORDER BY s.started_at_ms ASC",
        )?;

        let rows = stmt.query_map(params![query.range_start_ms, query.range_end_ms], |row| {
            Ok((
                row.get::<_, Option<String>>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, Option<i64>>(3)?,
                row.get::<_, i64>(4)?,
                row.get::<_, i64>(5)?.max(0) as u64,
                row.get::<_, i64>(6)?.max(0) as u64,
                row.get::<_, String>(7)?,
            ))
        })?;

        for row in rows {
            let (tag_id, tag_name, tag_color, archived_at, started_ms, focus_sec, ot_sec, status) =
                row?;
            let planned_part = focus_sec.saturating_sub(ot_sec);

            total_focus_sec += focus_sec;
            total_overtime_sec += ot_sec;
            session_count += 1;
            range_days.insert((started_ms - query.today_start_ms).div_euclid(DAY_MS));

            let pos = query.bucket_starts_ms.partition_point(|&b| b <= started_ms);
            if pos > 0 {
                let bucket = &mut trend_buckets[pos - 1];
                bucket.planned_focus_sec += planned_part;
                bucket.overtime_sec += ot_sec;
                bucket.session_count += 1;
            }

            let local_ms = started_ms.saturating_add(tz_offset_ms);
            let hour_idx = local_ms.div_euclid(HOUR_MS).rem_euclid(24) as usize;
            hourly_buckets[hour_idx].focus_sec += focus_sec;
            hourly_buckets[hour_idx].session_count += 1;

            match SessionStatus::from_db(&status) {
                SessionStatus::Completed => {
                    status_breakdown.completed_count += 1;
                    status_breakdown.completed_focus_sec += focus_sec;
                }
                SessionStatus::Overtime => {
                    status_breakdown.overtime_count += 1;
                    status_breakdown.overtime_focus_sec += focus_sec;
                }
                SessionStatus::EarlyEnded => {
                    status_breakdown.early_ended_count += 1;
                    status_breakdown.early_ended_focus_sec += focus_sec;
                }
            }

            let key = tag_id.unwrap_or_else(|| "__untagged__".to_string());
            let entry = tag_map.entry(key.clone()).or_insert_with(|| {
                if key == "__untagged__" {
                    TagStatItem {
                        tag_id: key,
                        name: "无事项".to_string(),
                        color_key: "stone".to_string(),
                        archived: false,
                        total_focus_sec: 0,
                        overtime_sec: 0,
                        session_count: 0,
                    }
                } else {
                    TagStatItem {
                        tag_id: key,
                        name: tag_name.unwrap_or_else(|| "无事项".to_string()),
                        color_key: tag_color.unwrap_or_else(|| "stone".to_string()),
                        archived: archived_at.is_some(),
                        total_focus_sec: 0,
                        overtime_sec: 0,
                        session_count: 0,
                    }
                }
            });
            entry.total_focus_sec += focus_sec;
            entry.overtime_sec += ot_sec;
            entry.session_count += 1;
        }

        let mut tag_stats: Vec<TagStatItem> = tag_map.into_values().collect();
        tag_stats.sort_by(|a, b| {
            b.total_focus_sec
                .cmp(&a.total_focus_sec)
                .then_with(|| b.session_count.cmp(&a.session_count))
                .then_with(|| a.name.cmp(&b.name))
        });

        Ok(StatsPayload {
            has_any_sessions,
            total_focus_sec,
            total_overtime_sec,
            session_count,
            active_days_in_range: range_days.len() as u64,
            trend_buckets,
            tag_stats,
            hourly_buckets,
            status_breakdown,
            streak,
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
            note: row.get(11)?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY_MS: i64 = 86_400_000;
    const HOUR_MS: i64 = 3_600_000;

    fn make_session(
        id: &str,
        tag_id: Option<&str>,
        started_at_ms: i64,
        actual_focus_sec: u64,
        overtime_sec: u64,
        status: SessionStatus,
    ) -> FocusSession {
        FocusSession {
            id: id.to_string(),
            tag_id: tag_id.map(str::to_string),
            tag_name: None,
            tag_color_key: None,
            started_at_ms,
            ended_at_ms: started_at_ms + (actual_focus_sec as i64) * 1000,
            planned_sec: actual_focus_sec.saturating_sub(overtime_sec),
            actual_focus_sec,
            overtime_sec,
            paused_sec: 0,
            status,
            note: None,
        }
    }

    #[test]
    fn stats_empty_database_returns_zeroed_payload() {
        let db = Database::open_in_memory().unwrap();
        let today = 1_766_102_400_000; // 2025-12-19 00:00:00Z
        let payload = db
            .get_stats(&StatsQuery {
                range_start_ms: today - 4 * DAY_MS,
                range_end_ms: today + 3 * DAY_MS,
                bucket_starts_ms: (0..7).map(|i| today - 4 * DAY_MS + i * DAY_MS).collect(),
                today_start_ms: today,
                tz_offset_min: 0,
            })
            .unwrap();

        assert!(!payload.has_any_sessions);
        assert_eq!(payload.total_focus_sec, 0);
        assert_eq!(payload.session_count, 0);
        assert_eq!(payload.trend_buckets.len(), 7);
        assert_eq!(payload.hourly_buckets.len(), 24);
        assert!(payload.tag_stats.is_empty());
        assert_eq!(payload.streak.current_streak_days, 0);
        assert_eq!(payload.streak.longest_streak_days, 0);
        assert!(!payload.streak.active_today);
    }

    #[test]
    fn stats_aggregates_over_200_sessions_without_cap() {
        let db = Database::open_in_memory().unwrap();
        let today = 1_766_102_400_000; // 2025-12-19 00:00:00Z
        for i in 0..230 {
            db.insert_session(&make_session(
                &format!("s-{i}"),
                None,
                today + (i % 6) * HOUR_MS,
                1500,
                0,
                SessionStatus::Completed,
            ))
            .unwrap();
        }
        let payload = db
            .get_stats(&StatsQuery {
                range_start_ms: today,
                range_end_ms: today + DAY_MS,
                bucket_starts_ms: vec![today],
                today_start_ms: today,
                tz_offset_min: 0,
            })
            .unwrap();

        assert!(payload.has_any_sessions);
        assert_eq!(payload.session_count, 230);
        assert_eq!(payload.total_focus_sec, 230 * 1500);
        assert_eq!(payload.tag_stats.len(), 1);
        assert_eq!(payload.tag_stats[0].tag_id, "__untagged__");
        assert_eq!(payload.tag_stats[0].name, "无事项");
    }

    #[test]
    fn stats_lenient_streak_preserves_yesterday_and_tracks_longest() {
        let db = Database::open_in_memory().unwrap();
        // UTC+8 midnight reference
        let today_local = 1_766_073_600_000; // 2025-12-19 00:00:00+08:00
                                             // Historical 4-day streak 10..=13 days ago
        for d in 10..=13 {
            db.insert_session(&make_session(
                &format!("old-{d}"),
                None,
                today_local - d * DAY_MS + 9 * HOUR_MS,
                1200,
                0,
                SessionStatus::Completed,
            ))
            .unwrap();
        }
        // Recent 2-day streak ending yesterday (-1, -2), nothing today yet
        for d in 1..=2 {
            db.insert_session(&make_session(
                &format!("recent-{d}"),
                None,
                today_local - d * DAY_MS + 10 * HOUR_MS,
                1500,
                0,
                SessionStatus::Completed,
            ))
            .unwrap();
        }
        let payload = db
            .get_stats(&StatsQuery {
                range_start_ms: today_local,
                range_end_ms: today_local + DAY_MS,
                bucket_starts_ms: vec![today_local],
                today_start_ms: today_local,
                tz_offset_min: 480,
            })
            .unwrap();

        assert!(payload.has_any_sessions);
        assert_eq!(payload.session_count, 0); // period-empty today
        assert_eq!(payload.streak.current_streak_days, 2);
        assert_eq!(payload.streak.longest_streak_days, 4);
        assert_eq!(payload.streak.total_active_days, 6);
        assert!(!payload.streak.active_today);
    }

    #[test]
    fn stats_buckets_trends_hours_status_archived_and_deleted_tags() {
        let db = Database::open_in_memory().unwrap();
        let active_tag = db.create_tag("写作", Some("amber"), 1_000).unwrap();
        let archived_tag = db.create_tag("旧项目", Some("slate"), 2_000).unwrap();
        db.set_tag_archived(&archived_tag.id, true, 3_000).unwrap();
        let deleted_tag = db.create_tag("已删", Some("sage"), 4_000).unwrap();

        let today_local = 1_766_073_600_000; // 2025-12-19 00:00:00+08:00
        let week_start = today_local - 2 * DAY_MS;

        // Day 0 of week, 09:00 local: overtime session on active tag
        db.insert_session(&make_session(
            "s1",
            Some(&active_tag.id),
            week_start + 9 * HOUR_MS,
            2100,
            600,
            SessionStatus::Overtime,
        ))
        .unwrap();
        // Day 1 of week, 14:00 local: completed session on archived tag
        db.insert_session(&make_session(
            "s2",
            Some(&archived_tag.id),
            week_start + DAY_MS + 14 * HOUR_MS,
            1500,
            0,
            SessionStatus::Completed,
        ))
        .unwrap();
        // Day 2 (today), 23:00 local: early_ended session on tag later deleted -> becomes __untagged__
        db.insert_session(&make_session(
            "s3",
            Some(&deleted_tag.id),
            today_local + 23 * HOUR_MS,
            900,
            0,
            SessionStatus::EarlyEnded,
        ))
        .unwrap();
        db.delete_tag(&deleted_tag.id).unwrap();

        let payload = db
            .get_stats(&StatsQuery {
                range_start_ms: week_start,
                range_end_ms: week_start + 3 * DAY_MS,
                bucket_starts_ms: vec![week_start, week_start + DAY_MS, today_local],
                today_start_ms: today_local,
                tz_offset_min: 480,
            })
            .unwrap();

        assert_eq!(payload.total_focus_sec, 4500);
        assert_eq!(payload.total_overtime_sec, 600);
        assert_eq!(payload.session_count, 3);
        assert_eq!(payload.active_days_in_range, 3);

        // Trend stacked split: planned + overtime == actual
        assert_eq!(payload.trend_buckets[0].planned_focus_sec, 1500);
        assert_eq!(payload.trend_buckets[0].overtime_sec, 600);
        assert_eq!(payload.trend_buckets[1].planned_focus_sec, 1500);
        assert_eq!(payload.trend_buckets[2].planned_focus_sec, 900);

        // Local hour buckets (UTC+8)
        assert_eq!(payload.hourly_buckets[9].focus_sec, 2100);
        assert_eq!(payload.hourly_buckets[14].focus_sec, 1500);
        assert_eq!(payload.hourly_buckets[23].focus_sec, 900);

        // Status counts
        assert_eq!(payload.status_breakdown.overtime_count, 1);
        assert_eq!(payload.status_breakdown.completed_count, 1);
        assert_eq!(payload.status_breakdown.early_ended_count, 1);

        // Tag stats sorted by focus_sec DESC
        assert_eq!(payload.tag_stats.len(), 3);
        assert_eq!(payload.tag_stats[0].name, "写作");
        assert!(!payload.tag_stats[0].archived);
        assert_eq!(payload.tag_stats[1].name, "旧项目");
        assert!(payload.tag_stats[1].archived);
        assert_eq!(payload.tag_stats[2].tag_id, "__untagged__");
        assert_eq!(payload.tag_stats[2].total_focus_sec, 900);
        assert_eq!(payload.streak.current_streak_days, 3);
        assert!(payload.streak.active_today);
    }

    #[test]
    fn auto_check_updates_defaults_true_and_round_trips() {
        let db = Database::open_in_memory().unwrap();

        let initial = db.get_settings().unwrap();
        assert!(initial.auto_check_updates);

        let updated = db
            .save_settings(&AppSettings {
                auto_check_updates: false,
                ..initial
            })
            .unwrap();
        assert!(!updated.auto_check_updates);

        let reloaded = db.get_settings().unwrap();
        assert!(!reloaded.auto_check_updates);
    }

    #[test]
    fn corrupt_quick_durations_json_falls_back_to_default() {
        let db = Database::open_in_memory().unwrap();
        {
            let conn = db.conn.lock().unwrap();
            conn.execute(
                "INSERT INTO app_settings (key, value) VALUES ('quick_durations_min', '{not-json')",
                [],
            )
            .unwrap();
        }
        assert_eq!(
            db.get_settings().unwrap().quick_durations_min,
            vec![15, 25, 45, 60]
        );
    }

    #[test]
    fn create_manual_session_saves_completed_row_and_allows_exact_boundaries() {
        let db = Database::open_in_memory().unwrap();
        let tag = db.create_tag("阅读", Some("sage"), 1_000).unwrap();
        let base = 1_766_102_400_000;
        let now = base + 60 * 60_000;

        // First session ending exactly at now_ms is allowed.
        let s1 = db
            .create_manual_session(
                base + 30 * 60_000,
                30,
                Some(&tag.id),
                Some("  读完第三章  "),
                now,
            )
            .unwrap();
        assert_eq!(s1.status, SessionStatus::Completed);
        assert_eq!(s1.planned_sec, 1800);
        assert_eq!(s1.actual_focus_sec, 1800);
        assert_eq!(s1.overtime_sec, 0);
        assert_eq!(s1.paused_sec, 0);
        assert_eq!(s1.ended_at_ms, now);
        assert_eq!(s1.tag_name.as_deref(), Some("阅读"));
        assert_eq!(s1.note.as_deref(), Some("读完第三章"));

        // Back-to-back session ending exactly where s1 starts is allowed.
        let s2 = db
            .create_manual_session(base + 5 * 60_000, 25, None, Some("   "), now)
            .unwrap();
        assert_eq!(s2.ended_at_ms, s1.started_at_ms);
        assert!(s2.tag_id.is_none());
        assert!(s2.note.is_none());
    }

    #[test]
    fn create_manual_session_rejects_invalid_duration_future_and_missing_tag() {
        let db = Database::open_in_memory().unwrap();
        let base = 1_766_102_400_000;
        let now = base + 60 * 60_000;
        let too_long_note = "a".repeat(MAX_NOTE_LENGTH + 1);

        assert!(db.create_manual_session(base, 0, None, None, now).is_err());
        assert!(db
            .create_manual_session(base, 121, None, None, now)
            .is_err());
        assert!(db.create_manual_session(0, 25, None, None, now).is_err());
        assert!(db
            .create_manual_session(now - 20 * 60_000, 25, None, None, now)
            .is_err());
        assert!(db
            .create_manual_session(base, 25, Some("missing-tag"), None, now)
            .is_err());
        assert!(db
            .create_manual_session(base, 25, None, Some(&too_long_note), now)
            .is_err());
    }

    #[test]
    fn create_manual_session_rejects_history_and_active_overlaps() {
        let db = Database::open_in_memory().unwrap();
        let base = 1_766_102_400_000;
        let now = base + 120 * 60_000;

        db.create_manual_session(base + 20 * 60_000, 30, None, None, now)
            .unwrap();

        // Partial start overlap
        assert!(db
            .create_manual_session(base + 10 * 60_000, 15, None, None, now)
            .is_err());
        // Partial end overlap
        assert!(db
            .create_manual_session(base + 45 * 60_000, 15, None, None, now)
            .is_err());
        // Contained overlap
        assert!(db
            .create_manual_session(base + 25 * 60_000, 10, None, None, now)
            .is_err());
        // Enclosing overlap
        assert!(db
            .create_manual_session(base + 15 * 60_000, 40, None, None, now)
            .is_err());

        // Active session started at +80m; backfilling up to +80m passes, +81m fails.
        db.save_active_session(&ActiveSessionRecord {
            session_id: "active-1".to_string(),
            tag_id: None,
            started_at_ms: base + 80 * 60_000,
            planned_sec: 1500,
            grace_sec: 30,
            paused_total_ms: 0,
            paused_at_ms: None,
            cue_fired: false,
        })
        .unwrap();

        assert!(db
            .create_manual_session(base + 60 * 60_000, 20, None, None, now)
            .is_ok());
        assert!(db
            .create_manual_session(base + 80 * 60_000, 10, None, None, now)
            .is_err());
        assert!(db
            .create_manual_session(base + 79 * 60_000, 5, None, None, now)
            .is_err());
    }

    #[test]
    fn additive_migration_adds_nullable_note_to_legacy_focus_sessions() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "
            CREATE TABLE tags (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                color_key TEXT NOT NULL DEFAULT 'stone',
                created_at_ms INTEGER NOT NULL,
                archived_at_ms INTEGER NULL,
                sort_order INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE focus_sessions (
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
            INSERT INTO focus_sessions
                (id, tag_id, started_at_ms, ended_at_ms, planned_sec, actual_focus_sec, overtime_sec, paused_sec, status)
            VALUES
                ('legacy-s1', NULL, 1000, 1501000, 1500, 1500, 0, 0, 'completed');
            ",
        )
        .unwrap();

        let db = Database::from_connection_for_test(conn).unwrap();
        let row = db.get_session_by_id("legacy-s1").unwrap().unwrap();
        assert_eq!(row.note, None);
        assert_eq!(row.actual_focus_sec, 1500);
    }

    #[test]
    fn update_session_preserves_overtime_on_note_and_shift_and_normalizes_on_duration_change() {
        let db = Database::open_in_memory().unwrap();
        let t1 = db.create_tag("写作", Some("amber"), 1_000).unwrap();
        let base = 1_766_102_400_000;
        let now = base + 300 * 60_000;

        // Real overtime session > 120m total (120m planned + 15m overtime = 135m)
        let long_session = FocusSession {
            id: "ot-long".to_string(),
            tag_id: None,
            tag_name: None,
            tag_color_key: None,
            started_at_ms: base,
            ended_at_ms: base + 135 * 60_000,
            planned_sec: 120 * 60,
            actual_focus_sec: 135 * 60,
            overtime_sec: 15 * 60,
            paused_sec: 120,
            status: SessionStatus::Overtime,
            note: None,
        };
        db.insert_session(&long_session).unwrap();

        // 1) Update only tag + note: keeps >120m overtime untouched.
        let updated_meta = db
            .update_session(
                &UpdateSessionInput {
                    session_id: "ot-long".to_string(),
                    tag_id: Some(t1.id.clone()),
                    note: Some("  写完章节草稿  ".to_string()),
                    new_started_at_ms: None,
                    new_duration_min: None,
                },
                now,
            )
            .unwrap();
        assert_eq!(updated_meta.tag_id.as_deref(), Some(t1.id.as_str()));
        assert_eq!(updated_meta.note.as_deref(), Some("写完章节草稿"));
        assert_eq!(updated_meta.actual_focus_sec, 135 * 60);
        assert_eq!(updated_meta.overtime_sec, 15 * 60);
        assert_eq!(updated_meta.paused_sec, 120);
        assert_eq!(updated_meta.status, SessionStatus::Overtime);

        // 2) Shift only start time: translates ended_at_ms and keeps overtime/status.
        let shifted = db
            .update_session(
                &UpdateSessionInput {
                    session_id: "ot-long".to_string(),
                    tag_id: Some(t1.id.clone()),
                    note: Some("写完章节草稿".to_string()),
                    new_started_at_ms: Some(base + 10 * 60_000),
                    new_duration_min: None,
                },
                now,
            )
            .unwrap();
        assert_eq!(shifted.started_at_ms, base + 10 * 60_000);
        assert_eq!(shifted.ended_at_ms, base + 145 * 60_000);
        assert_eq!(shifted.overtime_sec, 15 * 60);
        assert_eq!(shifted.status, SessionStatus::Overtime);

        // 3) Explicitly add neighbor and confirm overlap excludes self while rejecting neighbor.
        db.create_manual_session(base + 200 * 60_000, 30, None, None, now)
            .unwrap();
        assert!(db
            .update_session(
                &UpdateSessionInput {
                    session_id: "ot-long".to_string(),
                    tag_id: Some(t1.id.clone()),
                    note: None,
                    new_started_at_ms: Some(base + 80 * 60_000),
                    new_duration_min: None,
                },
                now,
            )
            .is_err());

        // 4) Explicitly change duration: normalizes to completed with zero overtime/pause.
        let normalized = db
            .update_session(
                &UpdateSessionInput {
                    session_id: "ot-long".to_string(),
                    tag_id: None,
                    note: Some("".to_string()),
                    new_started_at_ms: Some(base + 10 * 60_000),
                    new_duration_min: Some(45),
                },
                now,
            )
            .unwrap();
        assert_eq!(normalized.planned_sec, 45 * 60);
        assert_eq!(normalized.actual_focus_sec, 45 * 60);
        assert_eq!(normalized.overtime_sec, 0);
        assert_eq!(normalized.paused_sec, 0);
        assert_eq!(normalized.status, SessionStatus::Completed);
        assert_eq!(normalized.ended_at_ms, base + 55 * 60_000);
        assert_eq!(normalized.note, None);
    }

    #[test]
    fn restore_session_validates_overlap_and_nulls_deleted_tag() {
        let db = Database::open_in_memory().unwrap();
        let tag = db.create_tag("临时事项", Some("slate"), 1_000).unwrap();
        let base = 1_766_102_400_000;
        let now = base + 180 * 60_000;

        let created = db
            .create_manual_session(base + 10 * 60_000, 25, Some(&tag.id), Some("复盘记录"), now)
            .unwrap();
        db.delete_session(&created.id).unwrap();
        db.delete_tag(&tag.id).unwrap();

        // Restoring after the tag was deleted keeps session intact with tag_id = None.
        let restored = db.restore_session(&created, now).unwrap();
        assert_eq!(restored.id, created.id);
        assert_eq!(restored.tag_id, None);
        assert_eq!(restored.note.as_deref(), Some("复盘记录"));

        // Delete again and backfill an overlapping slot -> restore must reject.
        db.delete_session(&created.id).unwrap();
        db.create_manual_session(base + 20 * 60_000, 20, None, None, now)
            .unwrap();
        assert!(db.restore_session(&created, now).is_err());
    }

    #[test]
    fn get_history_supports_filters_escaped_search_and_tiebreak_cursor_pagination() {
        let db = Database::open_in_memory().unwrap();
        let t1 = db.create_tag("开发", Some("slate"), 1_000).unwrap();
        let base = 1_766_102_400_000;

        // Three sessions with identical started_at_ms to test (started_at_ms, id) tie-breaking.
        for id in ["s-a", "s-b", "s-c"] {
            let mut s = make_session(id, Some(&t1.id), base, 1500, 0, SessionStatus::Completed);
            s.note = Some(if id == "s-b" {
                "进度 100%_done".to_string()
            } else {
                "普通开发任务".to_string()
            });
            db.insert_session(&s).unwrap();
        }
        let mut ot = make_session(
            "s-ot",
            None,
            base + HOUR_MS,
            2100,
            600,
            SessionStatus::Overtime,
        );
        ot.note = Some("深度心流复盘".to_string());
        db.insert_session(&ot).unwrap();

        // Page 1 (limit 2) -> s-ot, s-c
        let p1 = db
            .get_history(&HistoryQuery {
                today_start_ms: base,
                week_start_ms: base,
                limit: Some(2),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(p1.total_count, 4);
        assert!(p1.has_more);
        assert_eq!(p1.sessions.len(), 2);
        assert_eq!(p1.sessions[0].id, "s-ot");
        assert_eq!(p1.sessions[1].id, "s-c");

        // Page 2 with cursor -> s-b, s-a (no duplicates or gaps)
        let last = p1.sessions.last().unwrap();
        let p2 = db
            .get_history(&HistoryQuery {
                today_start_ms: base,
                week_start_ms: base,
                cursor_started_at_ms: Some(last.started_at_ms),
                cursor_id: Some(last.id.clone()),
                limit: Some(2),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(p2.total_count, 4);
        assert!(!p2.has_more);
        assert_eq!(p2.sessions[0].id, "s-b");
        assert_eq!(p2.sessions[1].id, "s-a");

        // Escaped LIKE search matches literal "100%_done" only.
        let search_res = db
            .get_history(&HistoryQuery {
                search: Some("100%_".to_string()),
                today_start_ms: base,
                week_start_ms: base,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(search_res.total_count, 1);
        assert_eq!(search_res.sessions[0].id, "s-b");

        // Status + date range filters keep used_tag_ids global.
        let status_res = db
            .get_history(&HistoryQuery {
                status_filter: Some("overtime".to_string()),
                range_start_ms: Some(base + HOUR_MS),
                range_end_ms: Some(base + 2 * HOUR_MS),
                today_start_ms: base,
                week_start_ms: base,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(status_res.total_count, 1);
        assert_eq!(status_res.sessions[0].id, "s-ot");
        assert_eq!(status_res.used_tag_ids, vec![t1.id]);
    }
}
