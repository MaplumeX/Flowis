use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::Path;
use std::sync::Mutex;

use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use thiserror::Error;
use uuid::Uuid;

use crate::models::{
    ActiveSessionRecord, AppSettings, CueMode, FocusSession, HeatmapDay, HistoryPayload,
    HistoryQuery, HistorySummary, HourlyBucket, InterruptReason, InterruptReasonStatItem,
    PreviousPeriodSummary, SessionStatus, StatsPayload, StatsQuery, StatusBreakdown, StreakSummary,
    SyncChangesBatch, SyncDirtyBatch, SyncInterruptReasonRecord, SyncSessionRecord,
    SyncSettingRecord, SyncStateRecord, SyncTagRecord, Tag, TagStatItem, ThemeMode, TimerMode,
    TrendBucket, TrendTagSegment, UpdateSessionInput, WeekdayBucket,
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
pub const MAX_ACTIVE_INTERRUPT_REASONS: usize = 12;
pub const MAX_INTERRUPT_REASON_LEN: usize = 16;
pub const UNSPECIFIED_INTERRUPT_REASON_ID: &str = "__none__";
pub const HISTORY_PAGE_SIZE: usize = 50;
pub const MAX_HISTORY_PAGE_SIZE: usize = 200;
pub const SYNCED_SETTING_KEYS: [&str; 5] = [
    "grace_sec",
    "quick_durations_min",
    "last_duration_min",
    "last_timer_mode",
    "cue_mode",
];

fn next_updated_at(prev: i64, now_ms: i64) -> i64 {
    now_ms.max(prev.saturating_add(1))
}

pub(crate) fn normalize_note(raw: Option<&str>) -> Result<Option<String>, DbError> {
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

fn build_stats_tag_clause(tag_filter: Option<&str>) -> (&'static str, Option<String>) {
    match tag_filter {
        None => ("", None),
        Some("__untagged__") => ("AND t.id IS NULL", None),
        Some(tid) => ("AND t.id = ?3", Some(tid.to_string())),
    }
}

/// Converts days since 1970-01-01 to proleptic Gregorian (year, month, day).
fn civil_from_days(days_since_epoch: i64) -> (i64, u32, u32) {
    let z = days_since_epoch + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    (year, m as u32, d as u32)
}

/// Converts proleptic Gregorian (year, month, day) to days since 1970-01-01.
fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = u64::from(month);
    let d = u64::from(day);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + (doe as i64) - 719_468
}

fn local_midnight_ms(year: i64, month: u32, day: u32, tz_offset_ms: i64) -> i64 {
    days_from_civil(year, month, day) * 86_400_000 - tz_offset_ms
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
                name TEXT NOT NULL,
                color_key TEXT NOT NULL DEFAULT 'stone',
                created_at_ms INTEGER NOT NULL,
                archived_at_ms INTEGER NULL,
                sort_order INTEGER NOT NULL DEFAULT 0,
                updated_at_ms INTEGER NOT NULL DEFAULT 0,
                deleted_at_ms INTEGER NULL,
                sync_dirty INTEGER NOT NULL DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS interrupt_reasons (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL,
                archived_at_ms INTEGER NULL,
                sort_order INTEGER NOT NULL DEFAULT 0,
                updated_at_ms INTEGER NOT NULL DEFAULT 0,
                deleted_at_ms INTEGER NULL,
                sync_dirty INTEGER NOT NULL DEFAULT 1
            );

            CREATE UNIQUE INDEX IF NOT EXISTS idx_interrupt_reasons_active_name
                ON interrupt_reasons(name COLLATE NOCASE) WHERE deleted_at_ms IS NULL;

            CREATE INDEX IF NOT EXISTS idx_interrupt_reasons_dirty
                ON interrupt_reasons(sync_dirty) WHERE sync_dirty = 1;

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
                note TEXT NULL,
                interrupt_reason_id TEXT NULL REFERENCES interrupt_reasons(id) ON DELETE SET NULL,
                updated_at_ms INTEGER NOT NULL DEFAULT 0,
                deleted_at_ms INTEGER NULL,
                sync_dirty INTEGER NOT NULL DEFAULT 1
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

            CREATE TABLE IF NOT EXISTS sync_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                server_url TEXT NULL,
                allow_insecure_http INTEGER NOT NULL DEFAULT 0,
                user_id TEXT NULL,
                username TEXT NULL,
                device_id TEXT NOT NULL,
                logged_in INTEGER NOT NULL DEFAULT 0,
                session_expired INTEGER NOT NULL DEFAULT 0,
                last_pulled_seq INTEGER NOT NULL DEFAULT 0,
                last_synced_at_ms INTEGER NULL,
                last_sync_error TEXT NULL,
                last_owner_key TEXT NULL,
                last_owner_username TEXT NULL
            );

            CREATE TABLE IF NOT EXISTS setting_sync_meta (
                key TEXT PRIMARY KEY,
                updated_at_ms INTEGER NOT NULL,
                sync_dirty INTEGER NOT NULL DEFAULT 0
            );
            ",
        )?;

        // Additive columns preserve existing local tags/sessions across upgrades without table rebuilds.
        // See ADR 2026-12-18-matter-management-and-dialog-redesign.
        Self::migrate_tags_columns(&conn)?;
        // Keeps rollback safe because older queries select explicit columns and ignore nullable note.
        // See ADR 2026-12-19-focus-record-management.
        Self::migrate_focus_sessions_columns(&conn)?;
        // Replaces table-level UNIQUE(name) with a partial unique index so soft-deleted matters
        // never block recreating a matter with the same name.
        // See ADR 2026-12-19-self-hosted-account-and-sync.
        Self::migrate_tags_for_sync(&conn)?;
        Self::migrate_focus_sessions_for_sync(&conn)?;

        let device_id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT OR IGNORE INTO sync_state (id, device_id) VALUES (1, ?1)",
            params![device_id],
        )?;
        Ok(())
    }

    fn migrate_tags_for_sync(conn: &Connection) -> Result<(), DbError> {
        let mut stmt = conn.prepare("PRAGMA table_info(tags)")?;
        let col_names: Vec<String> = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);

        if !col_names.iter().any(|c| c == "deleted_at_ms") {
            conn.execute_batch("PRAGMA foreign_keys = OFF;")?;
            let rebuild_res: Result<(), DbError> = (|| {
                let tx = conn.unchecked_transaction()?;
                tx.execute_batch(
                    "
                    CREATE TABLE tags_new (
                        id TEXT PRIMARY KEY,
                        name TEXT NOT NULL,
                        color_key TEXT NOT NULL DEFAULT 'stone',
                        created_at_ms INTEGER NOT NULL,
                        archived_at_ms INTEGER NULL,
                        sort_order INTEGER NOT NULL DEFAULT 0,
                        updated_at_ms INTEGER NOT NULL DEFAULT 0,
                        deleted_at_ms INTEGER NULL,
                        sync_dirty INTEGER NOT NULL DEFAULT 1
                    );
                    INSERT INTO tags_new
                        (id, name, color_key, created_at_ms, archived_at_ms, sort_order,
                         updated_at_ms, deleted_at_ms, sync_dirty)
                    SELECT id, name, color_key, created_at_ms, archived_at_ms, sort_order,
                           COALESCE(archived_at_ms, created_at_ms), NULL, 1
                    FROM tags;
                    DROP TABLE tags;
                    ALTER TABLE tags_new RENAME TO tags;
                    ",
                )?;
                tx.commit()?;
                Ok(())
            })();
            conn.execute_batch("PRAGMA foreign_keys = ON;")?;
            rebuild_res?;

            let mut fk_stmt = conn.prepare("PRAGMA foreign_key_check")?;
            let fk_violation: Option<String> = fk_stmt
                .query_map([], |r| {
                    let tbl: String = r.get(0)?;
                    let rowid: i64 = r.get(1)?;
                    let parent: String = r.get(2)?;
                    Ok(format!("{tbl} row {rowid} -> {parent}"))
                })?
                .next()
                .transpose()?;
            if let Some(detail) = fk_violation {
                return Err(DbError::Invalid(format!(
                    "foreign key check failed after tags migration: {detail}"
                )));
            }
        }

        conn.execute_batch(
            "
            CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_active_name
                ON tags(name COLLATE NOCASE) WHERE deleted_at_ms IS NULL;
            CREATE INDEX IF NOT EXISTS idx_tags_dirty
                ON tags(sync_dirty) WHERE sync_dirty = 1;
            ",
        )?;
        Ok(())
    }

    fn migrate_focus_sessions_for_sync(conn: &Connection) -> Result<(), DbError> {
        let mut stmt = conn.prepare("PRAGMA table_info(focus_sessions)")?;
        let col_names: Vec<String> = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);

        if !col_names.iter().any(|c| c == "updated_at_ms") {
            conn.execute(
                "ALTER TABLE focus_sessions ADD COLUMN updated_at_ms INTEGER NOT NULL DEFAULT 0",
                [],
            )?;
        }
        if !col_names.iter().any(|c| c == "deleted_at_ms") {
            conn.execute(
                "ALTER TABLE focus_sessions ADD COLUMN deleted_at_ms INTEGER NULL",
                [],
            )?;
        }
        if !col_names.iter().any(|c| c == "sync_dirty") {
            conn.execute(
                "ALTER TABLE focus_sessions ADD COLUMN sync_dirty INTEGER NOT NULL DEFAULT 1",
                [],
            )?;
        }

        conn.execute_batch(
            "
            UPDATE focus_sessions SET updated_at_ms = ended_at_ms WHERE updated_at_ms = 0;
            CREATE INDEX IF NOT EXISTS idx_focus_sessions_dirty
                ON focus_sessions(sync_dirty) WHERE sync_dirty = 1;
            ",
        )?;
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
        // Additive nullable FK preserves existing sessions on upgrade and keeps older
        // explicit-column queries safe on downgrade. See ADR 2026-12-20-custom-interruption-reasons-and-review.
        if !col_names.iter().any(|c| c == "interrupt_reason_id") {
            conn.execute(
                "ALTER TABLE focus_sessions ADD COLUMN interrupt_reason_id TEXT NULL REFERENCES interrupt_reasons(id) ON DELETE SET NULL",
                [],
            )?;
        }
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_focus_sessions_interrupt_reason
             ON focus_sessions(interrupt_reason_id)",
            [],
        )?;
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
                // Device-local desktop preferences remain outside SYNCED_SETTING_KEYS.
                // See ADR 2026-12-20-desktop-client-runtime-and-release-pipeline.
                "close_to_tray" => settings.close_to_tray = v != "false",
                "always_on_top" => settings.always_on_top = v == "true",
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
            close_to_tray: settings.close_to_tray,
            always_on_top: settings.always_on_top,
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
            (
                "close_to_tray",
                if normalized.close_to_tray {
                    "true"
                } else {
                    "false"
                }
                .to_string(),
            ),
            (
                "always_on_top",
                if normalized.always_on_top {
                    "true"
                } else {
                    "false"
                }
                .to_string(),
            ),
        ];
        let now_ms = crate::timer::now_epoch_ms();
        let default_settings = AppSettings::default();
        let default_quick_json =
            serde_json::to_string(&default_settings.quick_durations_min).unwrap_or_default();
        for (k, v) in pairs {
            let existing: Option<String> = conn
                .query_row(
                    "SELECT value FROM app_settings WHERE key = ?1",
                    params![k],
                    |row| row.get(0),
                )
                .optional()?;
            let default_val = match k {
                "grace_sec" => Some(default_settings.grace_sec.to_string()),
                "quick_durations_min" => Some(default_quick_json.clone()),
                "last_duration_min" => Some(default_settings.last_duration_min.to_string()),
                "last_timer_mode" => Some(default_settings.last_timer_mode.as_str().to_string()),
                "cue_mode" => Some(default_settings.cue_mode.as_str().to_string()),
                _ => None,
            };
            let changed = match existing.as_deref() {
                Some(prev) => prev != v.as_str(),
                None => default_val.as_deref() != Some(v.as_str()),
            };
            conn.execute(
                "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![k, v],
            )?;
            if changed && SYNCED_SETTING_KEYS.contains(&k) {
                Self::mark_setting_dirty(&conn, k, now_ms)?;
            }
        }
        Ok(normalized)
    }

    fn mark_setting_dirty(conn: &Connection, key: &str, now_ms: i64) -> Result<(), DbError> {
        let prev: Option<i64> = conn
            .query_row(
                "SELECT updated_at_ms FROM setting_sync_meta WHERE key = ?1",
                params![key],
                |r| r.get(0),
            )
            .optional()?;
        let next_ts = next_updated_at(prev.unwrap_or(0), now_ms);
        conn.execute(
            "INSERT INTO setting_sync_meta (key, updated_at_ms, sync_dirty) VALUES (?1, ?2, 1)
             ON CONFLICT(key) DO UPDATE SET updated_at_ms = excluded.updated_at_ms, sync_dirty = 1",
            params![key, next_ts],
        )?;
        Ok(())
    }

    pub fn set_last_duration_min(&self, min: u32) -> Result<(), DbError> {
        let clamped = min.clamp(1, 120);
        let value = clamped.to_string();
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let existing: Option<String> = conn
            .query_row(
                "SELECT value FROM app_settings WHERE key = 'last_duration_min'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        let default_val = AppSettings::default().last_duration_min.to_string();
        let changed = existing.as_deref().unwrap_or(&default_val) != value.as_str();
        conn.execute(
            "INSERT INTO app_settings (key, value) VALUES ('last_duration_min', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![value],
        )?;
        if changed {
            Self::mark_setting_dirty(&conn, "last_duration_min", crate::timer::now_epoch_ms())?;
        }
        Ok(())
    }

    pub fn set_last_timer_mode(&self, mode: TimerMode) -> Result<(), DbError> {
        let value = mode.as_str();
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let existing: Option<String> = conn
            .query_row(
                "SELECT value FROM app_settings WHERE key = 'last_timer_mode'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        let default_val = AppSettings::default().last_timer_mode.as_str();
        let changed = existing.as_deref().unwrap_or(default_val) != value;
        conn.execute(
            "INSERT INTO app_settings (key, value) VALUES ('last_timer_mode', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![value],
        )?;
        if changed {
            Self::mark_setting_dirty(&conn, "last_timer_mode", crate::timer::now_epoch_ms())?;
        }
        Ok(())
    }

    pub fn list_tags(&self) -> Result<Vec<Tag>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut stmt = conn.prepare(
            "SELECT id, name, color_key, created_at_ms, archived_at_ms, sort_order
             FROM tags
             WHERE deleted_at_ms IS NULL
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
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM tags WHERE deleted_at_ms IS NULL",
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
            "INSERT INTO tags
                (id, name, color_key, created_at_ms, archived_at_ms, sort_order,
                 updated_at_ms, deleted_at_ms, sync_dirty)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, 1)",
            params![
                tag.id,
                tag.name,
                tag.color_key,
                tag.created_at_ms,
                tag.archived_at_ms,
                tag.sort_order,
                now_ms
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
        let now_ms = crate::timer::now_epoch_ms();
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let updated = conn.execute(
            "UPDATE tags
             SET name = ?1, color_key = ?2,
                 updated_at_ms = MAX(updated_at_ms + 1, ?4), sync_dirty = 1
             WHERE id = ?3 AND deleted_at_ms IS NULL",
            params![trimmed, color, id, now_ms],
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
             FROM tags WHERE id = ?1 AND deleted_at_ms IS NULL",
            params![id],
            Self::map_tag_row,
        )?;
        Ok(tag)
    }

    pub fn set_tag_archived(&self, id: &str, archived: bool, now_ms: i64) -> Result<Tag, DbError> {
        let archived_at = if archived { Some(now_ms) } else { None };
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let changed = conn.execute(
            "UPDATE tags
             SET archived_at_ms = ?1,
                 updated_at_ms = MAX(updated_at_ms + 1, ?3), sync_dirty = 1
             WHERE id = ?2 AND deleted_at_ms IS NULL",
            params![archived_at, id, now_ms],
        )?;
        if changed == 0 {
            return Err(DbError::NotFound("事项不存在".to_string()));
        }
        let tag = conn.query_row(
            "SELECT id, name, color_key, created_at_ms, archived_at_ms, sort_order
             FROM tags WHERE id = ?1 AND deleted_at_ms IS NULL",
            params![id],
            Self::map_tag_row,
        )?;
        Ok(tag)
    }

    pub fn reorder_tags(&self, ids: &[String]) -> Result<Vec<Tag>, DbError> {
        let now_ms = crate::timer::now_epoch_ms();
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        for (idx, id) in ids.iter().enumerate() {
            tx.execute(
                "UPDATE tags
                 SET sort_order = ?1,
                     updated_at_ms = MAX(updated_at_ms + 1, ?3), sync_dirty = 1
                 WHERE id = ?2 AND deleted_at_ms IS NULL",
                params![idx as i64, id, now_ms],
            )?;
        }
        tx.commit()?;
        drop(conn);
        self.list_tags()
    }

    pub fn delete_tag(&self, id: &str, now_ms: i64) -> Result<(), DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        let changed = tx.execute(
            "UPDATE tags
             SET deleted_at_ms = ?2,
                 updated_at_ms = MAX(updated_at_ms + 1, ?2), sync_dirty = 1
             WHERE id = ?1 AND deleted_at_ms IS NULL",
            params![id, now_ms],
        )?;
        if changed == 0 {
            return Err(DbError::NotFound("事项不存在".to_string()));
        }
        // Soft-deleting a tag clears references on live sessions and active_session while
        // marking those sessions dirty so linked totals stay consistent across devices.
        tx.execute(
            "UPDATE focus_sessions
             SET tag_id = NULL,
                 updated_at_ms = MAX(updated_at_ms + 1, ?2), sync_dirty = 1
             WHERE tag_id = ?1 AND deleted_at_ms IS NULL",
            params![id, now_ms],
        )?;
        tx.execute(
            "UPDATE active_session SET tag_id = NULL WHERE id = 1 AND tag_id = ?1",
            params![id],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn list_interrupt_reasons(&self) -> Result<Vec<InterruptReason>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut stmt = conn.prepare(
            "SELECT id, name, created_at_ms, archived_at_ms, sort_order
             FROM interrupt_reasons
             WHERE deleted_at_ms IS NULL
             ORDER BY sort_order ASC, created_at_ms ASC",
        )?;
        let rows = stmt.query_map([], Self::map_interrupt_reason_row)?;
        let mut reasons = Vec::new();
        for row in rows {
            reasons.push(row?);
        }
        Ok(reasons)
    }

    fn map_interrupt_reason_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<InterruptReason> {
        Ok(InterruptReason {
            id: row.get(0)?,
            name: row.get(1)?,
            created_at_ms: row.get(2)?,
            archived_at_ms: row.get(3)?,
            sort_order: row.get(4)?,
        })
    }

    pub fn ensure_interrupt_reason_exists(&self, id: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let exists: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM interrupt_reasons WHERE id = ?1 AND deleted_at_ms IS NULL)",
            params![id],
            |r| r.get(0),
        )?;
        if !exists {
            return Err(DbError::NotFound("早退原因不存在".to_string()));
        }
        Ok(())
    }

    pub fn create_interrupt_reason(
        &self,
        name: &str,
        now_ms: i64,
    ) -> Result<InterruptReason, DbError> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(DbError::Invalid("早退原因不能为空".to_string()));
        }
        if trimmed.chars().count() > MAX_INTERRUPT_REASON_LEN {
            return Err(DbError::Invalid(format!(
                "早退原因不能超过 {MAX_INTERRUPT_REASON_LEN} 个字符"
            )));
        }
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        // Enforce 12-active cap on local creates so FinishConfirmSheet stays compact;
        // remote pulls intentionally bypass this cap to prevent sync deadlocks.
        // See ADR 2026-12-20-custom-interruption-reasons-and-review.
        let active_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM interrupt_reasons
             WHERE deleted_at_ms IS NULL AND archived_at_ms IS NULL",
            [],
            |r| r.get(0),
        )?;
        if active_count as usize >= MAX_ACTIVE_INTERRUPT_REASONS {
            return Err(DbError::Invalid(format!(
                "最多保留 {MAX_ACTIVE_INTERRUPT_REASONS} 个活跃早退原因，请先归档或删除后再添加"
            )));
        }
        let next_sort: i64 = conn.query_row(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM interrupt_reasons WHERE deleted_at_ms IS NULL",
            [],
            |row| row.get(0),
        )?;
        let reason = InterruptReason {
            id: Uuid::new_v4().to_string(),
            name: trimmed.to_string(),
            created_at_ms: now_ms,
            archived_at_ms: None,
            sort_order: next_sort,
        };
        let res = conn.execute(
            "INSERT INTO interrupt_reasons
                (id, name, created_at_ms, archived_at_ms, sort_order,
                 updated_at_ms, deleted_at_ms, sync_dirty)
             VALUES (?1, ?2, ?3, NULL, ?4, ?5, NULL, 1)",
            params![
                reason.id,
                reason.name,
                reason.created_at_ms,
                reason.sort_order,
                now_ms
            ],
        );
        match res {
            Ok(_) => Ok(reason),
            Err(rusqlite::Error::SqliteFailure(err, _))
                if err.extended_code == rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE =>
            {
                Err(DbError::Invalid("已存在同名早退原因".to_string()))
            }
            Err(e) => Err(DbError::Sql(e)),
        }
    }

    pub fn update_interrupt_reason(
        &self,
        id: &str,
        name: &str,
    ) -> Result<InterruptReason, DbError> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(DbError::Invalid("早退原因不能为空".to_string()));
        }
        if trimmed.chars().count() > MAX_INTERRUPT_REASON_LEN {
            return Err(DbError::Invalid(format!(
                "早退原因不能超过 {MAX_INTERRUPT_REASON_LEN} 个字符"
            )));
        }
        let now_ms = crate::timer::now_epoch_ms();
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let updated = conn.execute(
            "UPDATE interrupt_reasons
             SET name = ?1,
                 updated_at_ms = MAX(updated_at_ms + 1, ?3), sync_dirty = 1
             WHERE id = ?2 AND deleted_at_ms IS NULL",
            params![trimmed, id, now_ms],
        );
        match updated {
            Ok(0) => return Err(DbError::NotFound("早退原因不存在".to_string())),
            Ok(_) => {}
            Err(rusqlite::Error::SqliteFailure(err, _))
                if err.extended_code == rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE =>
            {
                return Err(DbError::Invalid("已存在同名早退原因".to_string()))
            }
            Err(e) => return Err(DbError::Sql(e)),
        }
        let reason = conn.query_row(
            "SELECT id, name, created_at_ms, archived_at_ms, sort_order
             FROM interrupt_reasons WHERE id = ?1 AND deleted_at_ms IS NULL",
            params![id],
            Self::map_interrupt_reason_row,
        )?;
        Ok(reason)
    }

    pub fn set_interrupt_reason_archived(
        &self,
        id: &str,
        archived: bool,
        now_ms: i64,
    ) -> Result<InterruptReason, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let current_archived: Option<Option<i64>> = conn
            .query_row(
                "SELECT archived_at_ms FROM interrupt_reasons WHERE id = ?1 AND deleted_at_ms IS NULL",
                params![id],
                |r| r.get(0),
            )
            .optional()?;
        let Some(existing_archived_at) = current_archived else {
            return Err(DbError::NotFound("早退原因不存在".to_string()));
        };

        if !archived && existing_archived_at.is_some() {
            let active_count: i64 = conn.query_row(
                "SELECT COUNT(*) FROM interrupt_reasons
                 WHERE deleted_at_ms IS NULL AND archived_at_ms IS NULL",
                [],
                |r| r.get(0),
            )?;
            if active_count as usize >= MAX_ACTIVE_INTERRUPT_REASONS {
                return Err(DbError::Invalid(format!(
                    "当前活跃早退原因已达 {MAX_ACTIVE_INTERRUPT_REASONS} 个上限，请先归档或删除其他原因后再恢复"
                )));
            }
        }

        let archived_at = if archived { Some(now_ms) } else { None };
        conn.execute(
            "UPDATE interrupt_reasons
             SET archived_at_ms = ?1,
                 updated_at_ms = MAX(updated_at_ms + 1, ?3), sync_dirty = 1
             WHERE id = ?2 AND deleted_at_ms IS NULL",
            params![archived_at, id, now_ms],
        )?;
        let reason = conn.query_row(
            "SELECT id, name, created_at_ms, archived_at_ms, sort_order
             FROM interrupt_reasons WHERE id = ?1 AND deleted_at_ms IS NULL",
            params![id],
            Self::map_interrupt_reason_row,
        )?;
        Ok(reason)
    }

    pub fn reorder_interrupt_reasons(
        &self,
        ids: &[String],
    ) -> Result<Vec<InterruptReason>, DbError> {
        let now_ms = crate::timer::now_epoch_ms();
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        for (idx, id) in ids.iter().enumerate() {
            tx.execute(
                "UPDATE interrupt_reasons
                 SET sort_order = ?1,
                     updated_at_ms = MAX(updated_at_ms + 1, ?3), sync_dirty = 1
                 WHERE id = ?2 AND deleted_at_ms IS NULL",
                params![idx as i64, id, now_ms],
            )?;
        }
        tx.commit()?;
        drop(conn);
        self.list_interrupt_reasons()
    }

    pub fn delete_interrupt_reason(&self, id: &str, now_ms: i64) -> Result<(), DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        let changed = tx.execute(
            "UPDATE interrupt_reasons
             SET deleted_at_ms = ?2,
                 updated_at_ms = MAX(updated_at_ms + 1, ?2), sync_dirty = 1
             WHERE id = ?1 AND deleted_at_ms IS NULL",
            params![id, now_ms],
        )?;
        if changed == 0 {
            return Err(DbError::NotFound("早退原因不存在".to_string()));
        }
        // Soft-deleting a reason clears linked focus_sessions so totals stay intact and
        // sessions roll cleanly into 未记录原因. See ADR 2026-12-20-custom-interruption-reasons-and-review.
        tx.execute(
            "UPDATE focus_sessions
             SET interrupt_reason_id = NULL,
                 updated_at_ms = MAX(updated_at_ms + 1, ?2), sync_dirty = 1
             WHERE interrupt_reason_id = ?1 AND deleted_at_ms IS NULL",
            params![id, now_ms],
        )?;
        tx.commit()?;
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
                    WHERE deleted_at_ms IS NULL AND id != ?3 AND started_at_ms < ?2 AND ended_at_ms > ?1
                )",
                params![started_at_ms, ended_at_ms, excluded],
                |r| r.get(0),
            )?
        } else {
            tx.query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM focus_sessions
                    WHERE deleted_at_ms IS NULL AND started_at_ms < ?2 AND ended_at_ms > ?1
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
        let updated_at_ms = session.ended_at_ms.max(crate::timer::now_epoch_ms());
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        // Non-early_ended records must never store an interrupt_reason_id.
        // See ADR 2026-12-20-custom-interruption-reasons-and-review.
        let safe_reason_id = if session.status == SessionStatus::EarlyEnded {
            if let Some(ref rid) = session.interrupt_reason_id {
                let exists: bool = conn.query_row(
                    "SELECT EXISTS(SELECT 1 FROM interrupt_reasons WHERE id = ?1 AND deleted_at_ms IS NULL)",
                    params![rid],
                    |r| r.get(0),
                )?;
                if !exists {
                    return Err(DbError::NotFound("早退原因不存在".to_string()));
                }
                Some(rid.as_str())
            } else {
                None
            }
        } else {
            None
        };
        conn.execute(
            "INSERT INTO focus_sessions
                (id, tag_id, started_at_ms, ended_at_ms, planned_sec,
                 actual_focus_sec, overtime_sec, paused_sec, status, note, interrupt_reason_id,
                 updated_at_ms, deleted_at_ms, sync_dirty)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, NULL, 1)",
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
                safe_reason_id,
                updated_at_ms,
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
                "SELECT EXISTS(SELECT 1 FROM tags WHERE id = ?1 AND deleted_at_ms IS NULL)",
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
                 actual_focus_sec, overtime_sec, paused_sec, status, note, interrupt_reason_id,
                 updated_at_ms, deleted_at_ms, sync_dirty)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, 0, ?7, ?8, NULL, ?9, NULL, 1)",
            params![
                id,
                tag_id,
                started_at_ms,
                ended_at_ms,
                planned_sec as i64,
                planned_sec as i64,
                SessionStatus::Completed.as_str(),
                normalized_note,
                now_ms,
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
                 WHERE id = ?1 AND deleted_at_ms IS NULL",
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
                "SELECT EXISTS(SELECT 1 FROM tags WHERE id = ?1 AND deleted_at_ms IS NULL)",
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

        // Only early_ended sessions retain an interrupt_reason_id; normalizing duration to
        // completed must clear it. See ADR 2026-12-20-custom-interruption-reasons-and-review.
        let final_interrupt_reason_id = if final_status == SessionStatus::EarlyEnded.as_str() {
            if let Some(ref rid) = input.interrupt_reason_id {
                let exists: bool = tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM interrupt_reasons WHERE id = ?1 AND deleted_at_ms IS NULL)",
                    params![rid],
                    |r| r.get(0),
                )?;
                if !exists {
                    return Err(DbError::NotFound("早退原因不存在".to_string()));
                }
                Some(rid.as_str())
            } else {
                None
            }
        } else {
            None
        };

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
                 note = ?9,
                 interrupt_reason_id = ?10,
                 updated_at_ms = MAX(updated_at_ms + 1, ?12),
                 sync_dirty = 1
             WHERE id = ?11 AND deleted_at_ms IS NULL",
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
                final_interrupt_reason_id,
                input.session_id,
                now_ms,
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

        let existing_deleted: Option<Option<i64>> = tx
            .query_row(
                "SELECT deleted_at_ms FROM focus_sessions WHERE id = ?1",
                params![session.id],
                |r| r.get(0),
            )
            .optional()?;
        if matches!(existing_deleted, Some(None)) {
            return Err(DbError::Invalid("该专注记录已存在".to_string()));
        }

        // Enforce overlap checks on undo so backfilling an overlapping slot during the 6s window
        // cannot double-count totals. See ADR 2026-12-19-focus-record-management.
        Self::check_interval_overlap(&tx, session.started_at_ms, session.ended_at_ms, None)?;

        let safe_tag_id = if let Some(ref tid) = session.tag_id {
            let tag_exists: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM tags WHERE id = ?1 AND deleted_at_ms IS NULL)",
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

        let safe_interrupt_reason_id = if session.status == SessionStatus::EarlyEnded {
            if let Some(ref rid) = session.interrupt_reason_id {
                let reason_exists: bool = tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM interrupt_reasons WHERE id = ?1 AND deleted_at_ms IS NULL)",
                    params![rid],
                    |r| r.get(0),
                )?;
                if reason_exists {
                    Some(rid.as_str())
                } else {
                    None
                }
            } else {
                None
            }
        } else {
            None
        };

        if existing_deleted.is_some() {
            // Resurrect soft-deleted tombstone in place with newer updated_at_ms so undo wins LWW.
            tx.execute(
                "UPDATE focus_sessions
                 SET tag_id = ?2,
                     started_at_ms = ?3,
                     ended_at_ms = ?4,
                     planned_sec = ?5,
                     actual_focus_sec = ?6,
                     overtime_sec = ?7,
                     paused_sec = ?8,
                     status = ?9,
                     note = ?10,
                     interrupt_reason_id = ?11,
                     updated_at_ms = MAX(updated_at_ms + 1, ?12),
                     deleted_at_ms = NULL,
                     sync_dirty = 1
                 WHERE id = ?1",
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
                    safe_interrupt_reason_id,
                    now_ms,
                ],
            )?;
        } else {
            tx.execute(
                "INSERT INTO focus_sessions
                    (id, tag_id, started_at_ms, ended_at_ms, planned_sec,
                     actual_focus_sec, overtime_sec, paused_sec, status, note, interrupt_reason_id,
                     updated_at_ms, deleted_at_ms, sync_dirty)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, NULL, 1)",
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
                    safe_interrupt_reason_id,
                    now_ms,
                ],
            )?;
        }
        tx.commit()?;
        drop(conn);

        self.get_session_by_id(&session.id)?
            .ok_or_else(|| DbError::NotFound("恢复专注记录失败".to_string()))
    }

    pub fn get_session_by_id(&self, id: &str) -> Result<Option<FocusSession>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let session = conn
            .query_row(
                "SELECT s.id,
                        CASE WHEN t.id IS NOT NULL THEN s.tag_id ELSE NULL END,
                        t.name, t.color_key, s.started_at_ms, s.ended_at_ms,
                        s.planned_sec, s.actual_focus_sec, s.overtime_sec, s.paused_sec, s.status, s.note,
                        CASE WHEN r.id IS NOT NULL AND s.status = 'early_ended' THEN s.interrupt_reason_id ELSE NULL END,
                        CASE WHEN r.id IS NOT NULL AND s.status = 'early_ended' THEN r.name ELSE NULL END
                 FROM focus_sessions s
                 LEFT JOIN tags t ON s.tag_id = t.id AND t.deleted_at_ms IS NULL
                 LEFT JOIN interrupt_reasons r ON s.interrupt_reason_id = r.id AND r.deleted_at_ms IS NULL
                 WHERE s.id = ?1 AND s.deleted_at_ms IS NULL",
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
        let now_ms = crate::timer::now_epoch_ms();
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        if let Some(tid) = tag_id {
            let exists: bool = conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM tags WHERE id = ?1 AND deleted_at_ms IS NULL)",
                params![tid],
                |r| r.get(0),
            )?;
            if !exists {
                return Err(DbError::NotFound("事项不存在".to_string()));
            }
        }
        let changed = conn.execute(
            "UPDATE focus_sessions
             SET tag_id = ?1,
                 updated_at_ms = MAX(updated_at_ms + 1, ?3),
                 sync_dirty = 1
             WHERE id = ?2 AND deleted_at_ms IS NULL",
            params![tag_id, session_id, now_ms],
        )?;
        if changed == 0 {
            return Err(DbError::NotFound("专注记录不存在".to_string()));
        }
        drop(conn);
        self.get_session_by_id(session_id)?
            .ok_or_else(|| DbError::NotFound("专注记录不存在".to_string()))
    }

    pub fn delete_session(&self, session_id: &str, now_ms: i64) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let changed = conn.execute(
            "UPDATE focus_sessions
             SET deleted_at_ms = ?2,
                 updated_at_ms = MAX(updated_at_ms + 1, ?2),
                 sync_dirty = 1
             WHERE id = ?1 AND deleted_at_ms IS NULL",
            params![session_id, now_ms],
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
             WHERE deleted_at_ms IS NULL AND started_at_ms >= ?1",
            params![query.today_start_ms],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;

        let (week_focus, week_overtime, week_count): (i64, i64, i64) = conn.query_row(
            "SELECT COALESCE(SUM(actual_focus_sec), 0),
                    COALESCE(SUM(overtime_sec), 0),
                    COUNT(*)
             FROM focus_sessions
             WHERE deleted_at_ms IS NULL AND started_at_ms >= ?1",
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

        let mut base_clauses: Vec<String> = vec!["s.deleted_at_ms IS NULL".to_string()];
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

        if let Some(ref rid) = query.interrupt_reason_id {
            base_clauses.push("s.status = 'early_ended'".to_string());
            if rid == UNSPECIFIED_INTERRUPT_REASON_ID {
                base_clauses.push("s.interrupt_reason_id IS NULL".to_string());
            } else {
                base_clauses.push("s.interrupt_reason_id = ?".to_string());
                base_params.push(SqlValue::Text(rid.clone()));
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

        let agg_sql = format!(
            "SELECT COUNT(*),
                    COALESCE(SUM(s.actual_focus_sec), 0),
                    COALESCE(SUM(s.overtime_sec), 0)
             FROM focus_sessions s {base_where}"
        );
        let (total_count_i64, filtered_focus_i64, filtered_overtime_i64): (i64, i64, i64) = conn
            .query_row(&agg_sql, params_from_iter(base_params.iter()), |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?))
            })?;
        let total_count = total_count_i64.max(0) as u64;
        let filtered_focus_sec = filtered_focus_i64.max(0) as u64;
        let filtered_overtime_sec = filtered_overtime_i64.max(0) as u64;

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
            "SELECT s.id,
                    CASE WHEN t.id IS NOT NULL THEN s.tag_id ELSE NULL END,
                    t.name, t.color_key, s.started_at_ms, s.ended_at_ms,
                    s.planned_sec, s.actual_focus_sec, s.overtime_sec, s.paused_sec, s.status, s.note,
                    CASE WHEN r.id IS NOT NULL AND s.status = 'early_ended' THEN s.interrupt_reason_id ELSE NULL END,
                    CASE WHEN r.id IS NOT NULL AND s.status = 'early_ended' THEN r.name ELSE NULL END
             FROM focus_sessions s
             LEFT JOIN tags t ON s.tag_id = t.id AND t.deleted_at_ms IS NULL
             LEFT JOIN interrupt_reasons r ON s.interrupt_reason_id = r.id AND r.deleted_at_ms IS NULL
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

        // Keep used_tag_ids and used_interrupt_reason_ids global so archived items stay filterable across pages.
        let mut used_stmt = conn.prepare(
            "SELECT DISTINCT s.tag_id
             FROM focus_sessions s
             INNER JOIN tags t ON s.tag_id = t.id AND t.deleted_at_ms IS NULL
             WHERE s.deleted_at_ms IS NULL AND s.tag_id IS NOT NULL",
        )?;
        let used_tag_ids: Vec<String> = used_stmt
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;

        let mut used_reason_stmt = conn.prepare(
            "SELECT DISTINCT s.interrupt_reason_id
             FROM focus_sessions s
             INNER JOIN interrupt_reasons r ON s.interrupt_reason_id = r.id AND r.deleted_at_ms IS NULL
             WHERE s.deleted_at_ms IS NULL AND s.status = 'early_ended' AND s.interrupt_reason_id IS NOT NULL",
        )?;
        let used_interrupt_reason_ids: Vec<String> = used_reason_stmt
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(HistoryPayload {
            summary,
            sessions,
            used_tag_ids,
            used_interrupt_reason_ids,
            has_more,
            total_count,
            filtered_focus_sec,
            filtered_overtime_sec,
        })
    }

    pub fn get_stats(&self, query: &StatsQuery) -> Result<StatsPayload, DbError> {
        const DAY_MS: i64 = 86_400_000;
        const HOUR_MS: i64 = 3_600_000;

        let is_all_period = match (query.range_start_ms, query.range_end_ms) {
            (Some(start), Some(end)) => {
                if end <= start {
                    return Err(DbError::Invalid("统计时间范围无效".to_string()));
                }
                if query.bucket_starts_ms.is_empty() {
                    return Err(DbError::Invalid("统计分桶不能为空".to_string()));
                }
                false
            }
            (None, None) => true,
            _ => return Err(DbError::Invalid("统计时间范围无效".to_string())),
        };

        let normalized_tag_filter = query
            .tag_id
            .as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_string);

        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tz_offset_ms = i64::from(query.tz_offset_min) * 60_000;

        // Track global existence and used tag IDs independently of the active tag filter so
        // selecting a zero-session matter keeps the filter toolbar visible and archived matters
        // with history stay selectable.
        // See ADR 2026-12-23-enhanced-focus-statistics.
        let mut global_stmt = conn.prepare(
            "SELECT s.started_at_ms,
                    CASE WHEN t.id IS NOT NULL THEN s.tag_id ELSE NULL END
             FROM focus_sessions s
             LEFT JOIN tags t ON s.tag_id = t.id AND t.deleted_at_ms IS NULL
             WHERE s.deleted_at_ms IS NULL",
        )?;
        let global_rows = global_stmt.query_map([], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, Option<String>>(1)?))
        })?;

        let mut has_any_sessions_global = false;
        let mut used_tag_set = BTreeSet::new();
        let mut active_days = BTreeSet::new();
        let mut first_session_ms: Option<i64> = None;
        let mut latest_session_ms: Option<i64> = None;

        for row in global_rows {
            let (started_ms, resolved_tag_id) = row?;
            has_any_sessions_global = true;
            if let Some(ref tid) = resolved_tag_id {
                used_tag_set.insert(tid.clone());
            }

            let matches_tag = match normalized_tag_filter.as_deref() {
                None => true,
                Some("__untagged__") => resolved_tag_id.is_none(),
                Some(target) => resolved_tag_id.as_deref() == Some(target),
            };
            if !matches_tag {
                continue;
            }

            let day_offset = (started_ms - query.today_start_ms).div_euclid(DAY_MS);
            active_days.insert(day_offset);
            first_session_ms = Some(match first_session_ms {
                Some(prev) => prev.min(started_ms),
                None => started_ms,
            });
            latest_session_ms = Some(match latest_session_ms {
                Some(prev) => prev.max(started_ms),
                None => started_ms,
            });
        }
        drop(global_stmt);

        let used_tag_ids: Vec<String> = used_tag_set.into_iter().collect();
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

        let (effective_range, bucket_bounds, all_bucket_granularity) = if is_all_period {
            if let Some(first_ms) = first_session_ms {
                let end_anchor_ms = latest_session_ms
                    .unwrap_or(query.today_start_ms)
                    .max(query.today_start_ms);
                let (start_year, start_month, _) =
                    civil_from_days(first_ms.saturating_add(tz_offset_ms).div_euclid(DAY_MS));
                let (end_year, end_month, _) = civil_from_days(
                    end_anchor_ms
                        .saturating_add(tz_offset_ms)
                        .div_euclid(DAY_MS),
                );
                let span_months = (end_year - start_year) * 12
                    + (i64::from(end_month) - i64::from(start_month))
                    + 1;
                if span_months > 24 {
                    let mut bounds = Vec::new();
                    for y in start_year..=end_year {
                        let b_start = local_midnight_ms(y, 1, 1, tz_offset_ms);
                        let b_end = local_midnight_ms(y + 1, 1, 1, tz_offset_ms);
                        bounds.push((b_start, b_end));
                    }
                    let range_start = bounds[0].0;
                    let range_end = bounds.last().map(|b| b.1).unwrap_or(range_start + DAY_MS);
                    (
                        Some((range_start, range_end)),
                        bounds,
                        Some("year".to_string()),
                    )
                } else {
                    let mut bounds = Vec::new();
                    let mut cur_y = start_year;
                    let mut cur_m = start_month;
                    loop {
                        let (next_y, next_m) = if cur_m == 12 {
                            (cur_y + 1, 1)
                        } else {
                            (cur_y, cur_m + 1)
                        };
                        let b_start = local_midnight_ms(cur_y, cur_m, 1, tz_offset_ms);
                        let b_end = local_midnight_ms(next_y, next_m, 1, tz_offset_ms);
                        bounds.push((b_start, b_end));
                        if cur_y == end_year && cur_m == end_month {
                            break;
                        }
                        cur_y = next_y;
                        cur_m = next_m;
                    }
                    let range_start = bounds[0].0;
                    let range_end = bounds.last().map(|b| b.1).unwrap_or(range_start + DAY_MS);
                    (
                        Some((range_start, range_end)),
                        bounds,
                        Some("month".to_string()),
                    )
                }
            } else {
                (None, Vec::new(), Some("month".to_string()))
            }
        } else {
            let start = query.range_start_ms.unwrap();
            let end = query.range_end_ms.unwrap();
            let mut bounds = Vec::with_capacity(query.bucket_starts_ms.len());
            for (idx, &b_start) in query.bucket_starts_ms.iter().enumerate() {
                let b_end = query.bucket_starts_ms.get(idx + 1).copied().unwrap_or(end);
                bounds.push((b_start, b_end));
            }
            (Some((start, end)), bounds, None)
        };

        let bucket_starts: Vec<i64> = bucket_bounds.iter().map(|(s, _)| *s).collect();
        let mut trend_buckets: Vec<TrendBucket> = bucket_bounds
            .iter()
            .map(|&(start, end)| TrendBucket {
                bucket_start_ms: start,
                bucket_end_ms: end,
                planned_focus_sec: 0,
                overtime_sec: 0,
                session_count: 0,
                tag_segments: Vec::new(),
            })
            .collect();
        let mut bucket_tag_maps: Vec<HashMap<String, u64>> =
            vec![HashMap::new(); trend_buckets.len()];

        let mut hourly_buckets: Vec<HourlyBucket> = (0..24)
            .map(|hour| HourlyBucket {
                hour,
                focus_sec: 0,
                session_count: 0,
            })
            .collect();

        let mut weekday_buckets: Vec<WeekdayBucket> = (0..7)
            .map(|weekday| WeekdayBucket {
                weekday,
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
        let mut total_paused_sec: u64 = 0;
        let mut longest_session_sec: u64 = 0;
        let mut session_count: u64 = 0;
        let mut range_days = BTreeSet::new();
        let mut tag_map: HashMap<String, TagStatItem> = HashMap::new();
        let mut reason_map: HashMap<String, InterruptReasonStatItem> = HashMap::new();

        if let Some((range_start, range_end)) = effective_range {
            let (tag_clause, tag_param) = build_stats_tag_clause(normalized_tag_filter.as_deref());
            let sql = format!(
                "SELECT CASE WHEN t.id IS NOT NULL THEN s.tag_id ELSE NULL END,
                        t.name, t.color_key, t.archived_at_ms,
                        s.started_at_ms, s.actual_focus_sec, s.overtime_sec, s.paused_sec, s.status,
                        CASE WHEN r.id IS NOT NULL THEN s.interrupt_reason_id ELSE NULL END,
                        r.name, r.archived_at_ms
                 FROM focus_sessions s
                 LEFT JOIN tags t ON s.tag_id = t.id AND t.deleted_at_ms IS NULL
                 LEFT JOIN interrupt_reasons r ON s.interrupt_reason_id = r.id AND r.deleted_at_ms IS NULL
                 WHERE s.deleted_at_ms IS NULL AND s.started_at_ms >= ?1 AND s.started_at_ms < ?2 {tag_clause}
                 ORDER BY s.started_at_ms ASC"
            );
            let mut stmt = conn.prepare(&sql)?;
            let mut query_params: Vec<SqlValue> =
                vec![SqlValue::Integer(range_start), SqlValue::Integer(range_end)];
            if let Some(tid) = tag_param {
                query_params.push(SqlValue::Text(tid));
            }

            let rows = stmt.query_map(params_from_iter(query_params.iter()), |row| {
                Ok((
                    row.get::<_, Option<String>>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<i64>>(3)?,
                    row.get::<_, i64>(4)?,
                    row.get::<_, i64>(5)?.max(0) as u64,
                    row.get::<_, i64>(6)?.max(0) as u64,
                    row.get::<_, i64>(7)?.max(0) as u64,
                    row.get::<_, String>(8)?,
                    row.get::<_, Option<String>>(9)?,
                    row.get::<_, Option<String>>(10)?,
                    row.get::<_, Option<i64>>(11)?,
                ))
            })?;

            for row in rows {
                let (
                    tag_id,
                    tag_name,
                    tag_color,
                    archived_at,
                    started_ms,
                    focus_sec,
                    ot_sec,
                    paused_sec,
                    status,
                    reason_id,
                    reason_name,
                    reason_archived_at,
                ) = row?;
                let planned_part = focus_sec.saturating_sub(ot_sec);
                let key = tag_id.unwrap_or_else(|| "__untagged__".to_string());

                total_focus_sec += focus_sec;
                total_overtime_sec += ot_sec;
                total_paused_sec += paused_sec;
                if focus_sec > longest_session_sec {
                    longest_session_sec = focus_sec;
                }
                session_count += 1;
                range_days.insert((started_ms - query.today_start_ms).div_euclid(DAY_MS));

                let pos = bucket_starts.partition_point(|&b| b <= started_ms);
                if pos > 0 {
                    let b_idx = pos - 1;
                    let bucket = &mut trend_buckets[b_idx];
                    bucket.planned_focus_sec += planned_part;
                    bucket.overtime_sec += ot_sec;
                    bucket.session_count += 1;
                    *bucket_tag_maps[b_idx].entry(key.clone()).or_insert(0) += focus_sec;
                }

                let local_ms = started_ms.saturating_add(tz_offset_ms);
                let hour_idx = local_ms.div_euclid(HOUR_MS).rem_euclid(24) as usize;
                hourly_buckets[hour_idx].focus_sec += focus_sec;
                hourly_buckets[hour_idx].session_count += 1;

                // 1970-01-01 was Thursday (index 3 in 0=Monday..6=Sunday).
                let weekday_idx = (local_ms.div_euclid(DAY_MS) + 3).rem_euclid(7) as usize;
                weekday_buckets[weekday_idx].focus_sec += focus_sec;
                weekday_buckets[weekday_idx].session_count += 1;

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
                        let r_key = reason_id
                            .unwrap_or_else(|| UNSPECIFIED_INTERRUPT_REASON_ID.to_string());
                        let r_entry = reason_map.entry(r_key.clone()).or_insert_with(|| {
                            if r_key == UNSPECIFIED_INTERRUPT_REASON_ID {
                                InterruptReasonStatItem {
                                    reason_id: r_key,
                                    name: "未记录原因".to_string(),
                                    archived: false,
                                    session_count: 0,
                                    total_focus_sec: 0,
                                }
                            } else {
                                InterruptReasonStatItem {
                                    reason_id: r_key,
                                    name: reason_name.unwrap_or_else(|| "未记录原因".to_string()),
                                    archived: reason_archived_at.is_some(),
                                    session_count: 0,
                                    total_focus_sec: 0,
                                }
                            }
                        });
                        r_entry.session_count += 1;
                        r_entry.total_focus_sec += focus_sec;
                    }
                }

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
        }

        for (bucket, tag_counts) in trend_buckets.iter_mut().zip(bucket_tag_maps) {
            let mut segments: Vec<TrendTagSegment> = tag_counts
                .into_iter()
                .map(|(tag_id, focus_sec)| TrendTagSegment { tag_id, focus_sec })
                .collect();
            segments.sort_by(|a, b| {
                b.focus_sec
                    .cmp(&a.focus_sec)
                    .then_with(|| a.tag_id.cmp(&b.tag_id))
            });
            bucket.tag_segments = segments;
        }

        let previous_summary = match (query.prev_range_start_ms, query.prev_range_end_ms) {
            (Some(p_start), Some(p_end)) if p_end > p_start => {
                let (tag_clause, tag_param) =
                    build_stats_tag_clause(normalized_tag_filter.as_deref());
                let sql = format!(
                    "SELECT s.started_at_ms, s.actual_focus_sec, s.overtime_sec
                     FROM focus_sessions s
                     LEFT JOIN tags t ON s.tag_id = t.id AND t.deleted_at_ms IS NULL
                     WHERE s.deleted_at_ms IS NULL AND s.started_at_ms >= ?1 AND s.started_at_ms < ?2 {tag_clause}"
                );
                let mut stmt = conn.prepare(&sql)?;
                let mut query_params: Vec<SqlValue> =
                    vec![SqlValue::Integer(p_start), SqlValue::Integer(p_end)];
                if let Some(tid) = tag_param {
                    query_params.push(SqlValue::Text(tid));
                }
                let rows = stmt.query_map(params_from_iter(query_params.iter()), |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(1)?.max(0) as u64,
                        row.get::<_, i64>(2)?.max(0) as u64,
                    ))
                })?;
                let mut prev_focus = 0u64;
                let mut prev_overtime = 0u64;
                let mut prev_count = 0u64;
                let mut prev_days = BTreeSet::new();
                for row in rows {
                    let (started_ms, focus_sec, ot_sec) = row?;
                    prev_focus += focus_sec;
                    prev_overtime += ot_sec;
                    prev_count += 1;
                    prev_days.insert((started_ms - query.today_start_ms).div_euclid(DAY_MS));
                }
                Some(PreviousPeriodSummary {
                    total_focus_sec: prev_focus,
                    total_overtime_sec: prev_overtime,
                    session_count: prev_count,
                    active_days: prev_days.len() as u64,
                })
            }
            _ => None,
        };

        let mut heatmap_days = Vec::new();
        if let (Some(h_start), Some(h_end)) = (query.heatmap_start_ms, query.heatmap_end_ms) {
            if h_end > h_start {
                let (tag_clause, tag_param) =
                    build_stats_tag_clause(normalized_tag_filter.as_deref());
                let sql = format!(
                    "SELECT s.started_at_ms, s.actual_focus_sec
                     FROM focus_sessions s
                     LEFT JOIN tags t ON s.tag_id = t.id AND t.deleted_at_ms IS NULL
                     WHERE s.deleted_at_ms IS NULL AND s.started_at_ms >= ?1 AND s.started_at_ms < ?2 {tag_clause}"
                );
                let mut stmt = conn.prepare(&sql)?;
                let mut query_params: Vec<SqlValue> =
                    vec![SqlValue::Integer(h_start), SqlValue::Integer(h_end)];
                if let Some(tid) = tag_param {
                    query_params.push(SqlValue::Text(tid));
                }
                let rows = stmt.query_map(params_from_iter(query_params.iter()), |row| {
                    Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?.max(0) as u64))
                })?;
                let mut day_map: BTreeMap<i64, (u64, u64)> = BTreeMap::new();
                for row in rows {
                    let (started_ms, focus_sec) = row?;
                    let day_offset = (started_ms - query.today_start_ms).div_euclid(DAY_MS);
                    let day_start_ms = query.today_start_ms + day_offset * DAY_MS;
                    let entry = day_map.entry(day_start_ms).or_insert((0, 0));
                    entry.0 += focus_sec;
                    entry.1 += 1;
                }
                heatmap_days = day_map
                    .into_iter()
                    .map(|(day_start_ms, (focus_sec, session_count))| HeatmapDay {
                        day_start_ms,
                        focus_sec,
                        session_count,
                    })
                    .collect();
            }
        }

        let mut tag_stats: Vec<TagStatItem> = tag_map.into_values().collect();
        tag_stats.sort_by(|a, b| {
            b.total_focus_sec
                .cmp(&a.total_focus_sec)
                .then_with(|| b.session_count.cmp(&a.session_count))
                .then_with(|| a.name.cmp(&b.name))
        });

        // Sort named interruption reasons descending by count then duration; pin 未记录原因 last.
        let mut interrupt_reason_stats: Vec<InterruptReasonStatItem> =
            reason_map.into_values().collect();
        interrupt_reason_stats.sort_by(|a, b| {
            let a_unspec = a.reason_id == UNSPECIFIED_INTERRUPT_REASON_ID;
            let b_unspec = b.reason_id == UNSPECIFIED_INTERRUPT_REASON_ID;
            a_unspec
                .cmp(&b_unspec)
                .then_with(|| b.session_count.cmp(&a.session_count))
                .then_with(|| b.total_focus_sec.cmp(&a.total_focus_sec))
                .then_with(|| a.name.cmp(&b.name))
        });

        Ok(StatsPayload {
            has_any_sessions_global,
            has_any_sessions,
            first_session_ms,
            total_focus_sec,
            total_overtime_sec,
            total_paused_sec,
            longest_session_sec,
            session_count,
            active_days_in_range: range_days.len() as u64,
            all_bucket_granularity,
            previous_summary,
            trend_buckets,
            tag_stats,
            hourly_buckets,
            weekday_buckets,
            heatmap_days,
            status_breakdown,
            streak,
            interrupt_reason_stats,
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
            note: row.get(11)?,
            interrupt_reason_id: row.get(12)?,
            interrupt_reason_name: row.get(13)?,
        })
    }

    pub fn get_sync_state(&self) -> Result<SyncStateRecord, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let rec = conn.query_row(
            "SELECT server_url, allow_insecure_http, user_id, username, device_id,
                    logged_in, session_expired, last_pulled_seq, last_synced_at_ms,
                    last_sync_error, last_owner_key, last_owner_username
             FROM sync_state WHERE id = 1",
            [],
            |r| {
                Ok(SyncStateRecord {
                    server_url: r.get(0)?,
                    allow_insecure_http: r.get::<_, i64>(1)? != 0,
                    user_id: r.get(2)?,
                    username: r.get(3)?,
                    device_id: r.get(4)?,
                    logged_in: r.get::<_, i64>(5)? != 0,
                    session_expired: r.get::<_, i64>(6)? != 0,
                    last_pulled_seq: r.get::<_, i64>(7)?.max(0) as u64,
                    last_synced_at_ms: r.get(8)?,
                    last_sync_error: r.get(9)?,
                    last_owner_key: r.get(10)?,
                    last_owner_username: r.get(11)?,
                })
            },
        )?;
        Ok(rec)
    }

    pub fn save_sync_state(&self, state: &SyncStateRecord) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute(
            "INSERT INTO sync_state
                (id, server_url, allow_insecure_http, user_id, username, device_id,
                 logged_in, session_expired, last_pulled_seq, last_synced_at_ms,
                 last_sync_error, last_owner_key, last_owner_username)
             VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
             ON CONFLICT(id) DO UPDATE SET
                server_url = excluded.server_url,
                allow_insecure_http = excluded.allow_insecure_http,
                user_id = excluded.user_id,
                username = excluded.username,
                device_id = excluded.device_id,
                logged_in = excluded.logged_in,
                session_expired = excluded.session_expired,
                last_pulled_seq = excluded.last_pulled_seq,
                last_synced_at_ms = excluded.last_synced_at_ms,
                last_sync_error = excluded.last_sync_error,
                last_owner_key = excluded.last_owner_key,
                last_owner_username = excluded.last_owner_username",
            params![
                state.server_url,
                if state.allow_insecure_http {
                    1i64
                } else {
                    0i64
                },
                state.user_id,
                state.username,
                state.device_id,
                if state.logged_in { 1i64 } else { 0i64 },
                if state.session_expired { 1i64 } else { 0i64 },
                state.last_pulled_seq as i64,
                state.last_synced_at_ms,
                state.last_sync_error,
                state.last_owner_key,
                state.last_owner_username,
            ],
        )?;
        Ok(())
    }

    pub fn count_pending_changes(&self) -> Result<u64, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tags: i64 =
            conn.query_row("SELECT COUNT(*) FROM tags WHERE sync_dirty = 1", [], |r| {
                r.get(0)
            })?;
        let reasons: i64 = conn.query_row(
            "SELECT COUNT(*) FROM interrupt_reasons WHERE sync_dirty = 1",
            [],
            |r| r.get(0),
        )?;
        let sessions: i64 = conn.query_row(
            "SELECT COUNT(*) FROM focus_sessions WHERE sync_dirty = 1",
            [],
            |r| r.get(0),
        )?;
        let settings: i64 = conn.query_row(
            "SELECT COUNT(*) FROM setting_sync_meta WHERE sync_dirty = 1",
            [],
            |r| r.get(0),
        )?;
        Ok((tags + reasons + sessions + settings).max(0) as u64)
    }

    pub fn has_local_user_data(&self) -> Result<bool, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let has_tags: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM tags WHERE deleted_at_ms IS NULL)",
            [],
            |r| r.get(0),
        )?;
        if has_tags {
            return Ok(true);
        }
        let has_reasons: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM interrupt_reasons WHERE deleted_at_ms IS NULL)",
            [],
            |r| r.get(0),
        )?;
        if has_reasons {
            return Ok(true);
        }
        let has_sessions: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM focus_sessions WHERE deleted_at_ms IS NULL)",
            [],
            |r| r.get(0),
        )?;
        Ok(has_sessions)
    }

    pub fn has_active_session(&self) -> Result<bool, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let exists: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM active_session WHERE id = 1)",
            [],
            |r| r.get(0),
        )?;
        Ok(exists)
    }

    pub fn mark_all_local_dirty_for_first_sync(&self, now_ms: i64) -> Result<(), DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        tx.execute("UPDATE tags SET sync_dirty = 1", [])?;
        tx.execute("UPDATE interrupt_reasons SET sync_dirty = 1", [])?;
        tx.execute("UPDATE focus_sessions SET sync_dirty = 1", [])?;
        for key in SYNCED_SETTING_KEYS {
            let has_value: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM app_settings WHERE key = ?1)",
                params![key],
                |r| r.get(0),
            )?;
            if has_value {
                tx.execute(
                    "INSERT OR IGNORE INTO setting_sync_meta (key, updated_at_ms, sync_dirty)
                     VALUES (?1, ?2, 1)",
                    params![key, now_ms],
                )?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn collect_dirty_batch(&self, limit: usize) -> Result<SyncDirtyBatch, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut remaining = limit.max(1);

        let mut tag_stmt = conn.prepare(
            "SELECT id, name, color_key, created_at_ms, archived_at_ms, sort_order,
                    updated_at_ms, deleted_at_ms
             FROM tags
             WHERE sync_dirty = 1
             ORDER BY updated_at_ms ASC, id ASC
             LIMIT ?1",
        )?;
        let tags: Vec<SyncTagRecord> = tag_stmt
            .query_map(params![remaining as i64], |r| {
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
        drop(tag_stmt);
        remaining = remaining.saturating_sub(tags.len());

        let interrupt_reasons = if remaining > 0 {
            let mut r_stmt = conn.prepare(
                "SELECT id, name, created_at_ms, archived_at_ms, sort_order,
                        updated_at_ms, deleted_at_ms
                 FROM interrupt_reasons
                 WHERE sync_dirty = 1
                 ORDER BY updated_at_ms ASC, id ASC
                 LIMIT ?1",
            )?;
            let collected: Vec<SyncInterruptReasonRecord> = r_stmt
                .query_map(params![remaining as i64], |r| {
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
            drop(r_stmt);
            remaining = remaining.saturating_sub(collected.len());
            collected
        } else {
            Vec::new()
        };

        let sessions = if remaining > 0 {
            let mut s_stmt = conn.prepare(
                "SELECT id, tag_id, started_at_ms, ended_at_ms, planned_sec, actual_focus_sec,
                        overtime_sec, paused_sec, status, note, interrupt_reason_id,
                        updated_at_ms, deleted_at_ms
                 FROM focus_sessions
                 WHERE sync_dirty = 1
                 ORDER BY updated_at_ms ASC, id ASC
                 LIMIT ?1",
            )?;
            let collected: Vec<SyncSessionRecord> = s_stmt
                .query_map(params![remaining as i64], |r| {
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
            drop(s_stmt);
            remaining = remaining.saturating_sub(collected.len());
            collected
        } else {
            Vec::new()
        };

        let settings = if remaining > 0 {
            let mut st_stmt = conn.prepare(
                "SELECT m.key, s.value, m.updated_at_ms
                 FROM setting_sync_meta m
                 INNER JOIN app_settings s ON s.key = m.key
                 WHERE m.sync_dirty = 1
                 ORDER BY m.updated_at_ms ASC
                 LIMIT ?1",
            )?;
            let collected: Vec<SyncSettingRecord> = st_stmt
                .query_map(params![remaining as i64], |r| {
                    Ok(SyncSettingRecord {
                        key: r.get(0)?,
                        value: r.get(1)?,
                        updated_at_ms: r.get(2)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            collected
        } else {
            Vec::new()
        };

        Ok(SyncDirtyBatch {
            tags,
            interrupt_reasons,
            sessions,
            settings,
        })
    }

    // Only clears sync_dirty when updated_at_ms still matches the pushed revision so concurrent
    // local edits performed while a push is in flight are never silently dropped.
    // See ADR 2026-12-19-self-hosted-account-and-sync.
    pub fn mark_pushed_clean(
        &self,
        tags: &[(String, i64)],
        interrupt_reasons: &[(String, i64)],
        sessions: &[(String, i64)],
        settings: &[(String, i64)],
    ) -> Result<(), DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        for (id, updated_at_ms) in tags {
            tx.execute(
                "UPDATE tags SET sync_dirty = 0 WHERE id = ?1 AND updated_at_ms = ?2",
                params![id, updated_at_ms],
            )?;
        }
        for (id, updated_at_ms) in interrupt_reasons {
            tx.execute(
                "UPDATE interrupt_reasons SET sync_dirty = 0 WHERE id = ?1 AND updated_at_ms = ?2",
                params![id, updated_at_ms],
            )?;
        }
        for (id, updated_at_ms) in sessions {
            tx.execute(
                "UPDATE focus_sessions SET sync_dirty = 0 WHERE id = ?1 AND updated_at_ms = ?2",
                params![id, updated_at_ms],
            )?;
        }
        for (key, updated_at_ms) in settings {
            tx.execute(
                "UPDATE setting_sync_meta SET sync_dirty = 0 WHERE key = ?1 AND updated_at_ms = ?2",
                params![key, updated_at_ms],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn apply_remote_changes(
        &self,
        batch: &SyncChangesBatch,
        is_initial_pull: bool,
        now_ms: i64,
    ) -> Result<u64, DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        let mut applied_count: u64 = 0;

        // 1. Apply remote tags first (LWW). Temporarily resolving active name collisions so
        // partial unique index idx_tags_active_name never aborts the sync batch.
        for remote in &batch.tags {
            let trimmed_name = remote.name.trim();
            if remote.id.trim().is_empty() || trimmed_name.is_empty() {
                continue;
            }
            let color = if VALID_TAG_COLORS.contains(&remote.color_key.as_str()) {
                remote.color_key.as_str()
            } else {
                "stone"
            };
            let local: Option<(i64, Option<i64>)> = tx
                .query_row(
                    "SELECT updated_at_ms, deleted_at_ms FROM tags WHERE id = ?1",
                    params![remote.id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;

            let should_apply = match local {
                None => true,
                Some((local_updated, _)) => remote.updated_at_ms >= local_updated,
            };
            if !should_apply {
                continue;
            }

            if remote.deleted_at_ms.is_none() {
                // Canonical name merge if a different active local tag shares the same name.
                let colliding: Option<(String, i64, i64)> = tx
                    .query_row(
                        "SELECT id, created_at_ms, updated_at_ms FROM tags
                         WHERE LOWER(name) = LOWER(?1) AND id != ?2 AND deleted_at_ms IS NULL",
                        params![trimmed_name, remote.id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                    )
                    .optional()?;
                if let Some((local_id, local_created, local_updated)) = colliding {
                    let remote_wins_canonical = (remote.created_at_ms, remote.id.as_str())
                        < (local_created, local_id.as_str());
                    if remote_wins_canonical {
                        let loser_ts = next_updated_at(local_updated, now_ms);
                        tx.execute(
                            "UPDATE tags SET deleted_at_ms = ?1, updated_at_ms = ?1, sync_dirty = 1
                             WHERE id = ?2",
                            params![loser_ts, local_id],
                        )?;
                        Self::upsert_clean_tag(&tx, remote, trimmed_name, color)?;
                        tx.execute(
                            "UPDATE focus_sessions
                             SET tag_id = ?1, updated_at_ms = MAX(updated_at_ms + 1, ?3), sync_dirty = 1
                             WHERE tag_id = ?2",
                            params![remote.id, local_id, now_ms],
                        )?;
                        tx.execute(
                            "UPDATE active_session SET tag_id = ?1 WHERE id = 1 AND tag_id = ?2",
                            params![remote.id, local_id],
                        )?;
                    } else {
                        // Local tag is canonical winner: store remote as soft-deleted tombstone
                        // dirty so server converges on the same winner on the next push.
                        let mut loser = remote.clone();
                        let loser_ts = next_updated_at(remote.updated_at_ms, now_ms);
                        loser.deleted_at_ms = Some(loser_ts);
                        loser.updated_at_ms = loser_ts;
                        tx.execute(
                            "INSERT INTO tags
                                (id, name, color_key, created_at_ms, archived_at_ms, sort_order,
                                 updated_at_ms, deleted_at_ms, sync_dirty)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1)
                             ON CONFLICT(id) DO UPDATE SET
                                name = excluded.name,
                                color_key = excluded.color_key,
                                created_at_ms = excluded.created_at_ms,
                                archived_at_ms = excluded.archived_at_ms,
                                sort_order = excluded.sort_order,
                                updated_at_ms = excluded.updated_at_ms,
                                deleted_at_ms = excluded.deleted_at_ms,
                                sync_dirty = 1",
                            params![
                                loser.id,
                                trimmed_name,
                                color,
                                loser.created_at_ms,
                                loser.archived_at_ms,
                                loser.sort_order,
                                loser.updated_at_ms,
                                loser.deleted_at_ms,
                            ],
                        )?;
                        tx.execute(
                            "UPDATE focus_sessions
                             SET tag_id = ?1, updated_at_ms = MAX(updated_at_ms + 1, ?3), sync_dirty = 1
                             WHERE tag_id = ?2",
                            params![local_id, remote.id, now_ms],
                        )?;
                        tx.execute(
                            "UPDATE active_session SET tag_id = ?1 WHERE id = 1 AND tag_id = ?2",
                            params![local_id, remote.id],
                        )?;
                    }
                    applied_count += 1;
                    continue;
                }
            }

            Self::upsert_clean_tag(&tx, remote, trimmed_name, color)?;
            if remote.deleted_at_ms.is_some() {
                tx.execute(
                    "UPDATE focus_sessions
                     SET tag_id = NULL, updated_at_ms = MAX(updated_at_ms + 1, ?2), sync_dirty = 0
                     WHERE tag_id = ?1 AND deleted_at_ms IS NULL",
                    params![remote.id, remote.updated_at_ms],
                )?;
                tx.execute(
                    "UPDATE active_session SET tag_id = NULL WHERE id = 1 AND tag_id = ?1",
                    params![remote.id],
                )?;
            }
            applied_count += 1;
        }

        // 1b. Apply remote interrupt reasons (LWW). Intentionally bypasses the local 12-active
        // cap so offline multi-device creates never deadlock sync.
        // See ADR 2026-12-20-custom-interruption-reasons-and-review.
        for remote in &batch.interrupt_reasons {
            let trimmed_name = remote.name.trim();
            if remote.id.trim().is_empty() || trimmed_name.is_empty() {
                continue;
            }
            let local: Option<(i64, Option<i64>)> = tx
                .query_row(
                    "SELECT updated_at_ms, deleted_at_ms FROM interrupt_reasons WHERE id = ?1",
                    params![remote.id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            let should_apply = match local {
                None => true,
                Some((local_updated, _)) => remote.updated_at_ms >= local_updated,
            };
            if !should_apply {
                continue;
            }

            if remote.deleted_at_ms.is_none() {
                let colliding: Option<(String, i64, i64)> = tx
                    .query_row(
                        "SELECT id, created_at_ms, updated_at_ms FROM interrupt_reasons
                         WHERE LOWER(name) = LOWER(?1) AND id != ?2 AND deleted_at_ms IS NULL",
                        params![trimmed_name, remote.id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                    )
                    .optional()?;
                if let Some((local_id, local_created, local_updated)) = colliding {
                    let remote_wins_canonical = (remote.created_at_ms, remote.id.as_str())
                        < (local_created, local_id.as_str());
                    if remote_wins_canonical {
                        let loser_ts = next_updated_at(local_updated, now_ms);
                        tx.execute(
                            "UPDATE interrupt_reasons SET deleted_at_ms = ?1, updated_at_ms = ?1, sync_dirty = 1
                             WHERE id = ?2",
                            params![loser_ts, local_id],
                        )?;
                        Self::upsert_clean_interrupt_reason(&tx, remote, trimmed_name)?;
                        tx.execute(
                            "UPDATE focus_sessions
                             SET interrupt_reason_id = ?1, updated_at_ms = MAX(updated_at_ms + 1, ?3), sync_dirty = 1
                             WHERE interrupt_reason_id = ?2",
                            params![remote.id, local_id, now_ms],
                        )?;
                    } else {
                        let loser_ts = next_updated_at(remote.updated_at_ms, now_ms);
                        tx.execute(
                            "INSERT INTO interrupt_reasons
                                (id, name, created_at_ms, archived_at_ms, sort_order,
                                 updated_at_ms, deleted_at_ms, sync_dirty)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1)
                             ON CONFLICT(id) DO UPDATE SET
                                name = excluded.name,
                                created_at_ms = excluded.created_at_ms,
                                archived_at_ms = excluded.archived_at_ms,
                                sort_order = excluded.sort_order,
                                updated_at_ms = excluded.updated_at_ms,
                                deleted_at_ms = excluded.deleted_at_ms,
                                sync_dirty = 1",
                            params![
                                remote.id,
                                trimmed_name,
                                remote.created_at_ms,
                                remote.archived_at_ms,
                                remote.sort_order,
                                loser_ts,
                                Some(loser_ts),
                            ],
                        )?;
                        tx.execute(
                            "UPDATE focus_sessions
                             SET interrupt_reason_id = ?1, updated_at_ms = MAX(updated_at_ms + 1, ?3), sync_dirty = 1
                             WHERE interrupt_reason_id = ?2",
                            params![local_id, remote.id, now_ms],
                        )?;
                    }
                    applied_count += 1;
                    continue;
                }
            }

            Self::upsert_clean_interrupt_reason(&tx, remote, trimmed_name)?;
            if remote.deleted_at_ms.is_some() {
                tx.execute(
                    "UPDATE focus_sessions
                     SET interrupt_reason_id = NULL, updated_at_ms = MAX(updated_at_ms + 1, ?2), sync_dirty = 0
                     WHERE interrupt_reason_id = ?1 AND deleted_at_ms IS NULL",
                    params![remote.id, remote.updated_at_ms],
                )?;
            }
            applied_count += 1;
        }

        // 2. Apply remote sessions (LWW). Intentionally bypasses check_interval_overlap so
        // concurrent manual backfills across devices never deadlock sync.
        // See ADR 2026-12-19-self-hosted-account-and-sync.
        for remote in &batch.sessions {
            if remote.id.trim().is_empty()
                || remote.started_at_ms <= 0
                || remote.ended_at_ms < remote.started_at_ms
            {
                continue;
            }
            let local_updated: Option<i64> = tx
                .query_row(
                    "SELECT updated_at_ms FROM focus_sessions WHERE id = ?1",
                    params![remote.id],
                    |r| r.get(0),
                )
                .optional()?;
            if local_updated.is_some_and(|cur| remote.updated_at_ms < cur) {
                continue;
            }

            let safe_tag_id = if let Some(ref tid) = remote.tag_id {
                let live: bool = tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM tags WHERE id = ?1 AND deleted_at_ms IS NULL)",
                    params![tid],
                    |r| r.get(0),
                )?;
                if live {
                    Some(tid.as_str())
                } else {
                    None
                }
            } else {
                None
            };
            let normalized_note = normalize_note(remote.note.as_deref()).unwrap_or(None);
            let status = SessionStatus::from_db(&remote.status);
            let safe_interrupt_reason_id = if status == SessionStatus::EarlyEnded {
                if let Some(ref rid) = remote.interrupt_reason_id {
                    let live: bool = tx.query_row(
                        "SELECT EXISTS(SELECT 1 FROM interrupt_reasons WHERE id = ?1 AND deleted_at_ms IS NULL)",
                        params![rid],
                        |r| r.get(0),
                    )?;
                    if live {
                        Some(rid.as_str())
                    } else {
                        None
                    }
                } else {
                    None
                }
            } else {
                None
            };
            tx.execute(
                "INSERT INTO focus_sessions
                    (id, tag_id, started_at_ms, ended_at_ms, planned_sec,
                     actual_focus_sec, overtime_sec, paused_sec, status, note, interrupt_reason_id,
                     updated_at_ms, deleted_at_ms, sync_dirty)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 0)
                 ON CONFLICT(id) DO UPDATE SET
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
                    sync_dirty = 0",
                params![
                    remote.id,
                    safe_tag_id,
                    remote.started_at_ms,
                    remote.ended_at_ms,
                    remote.planned_sec as i64,
                    remote.actual_focus_sec as i64,
                    remote.overtime_sec as i64,
                    remote.paused_sec as i64,
                    status.as_str(),
                    normalized_note,
                    safe_interrupt_reason_id,
                    remote.updated_at_ms,
                    remote.deleted_at_ms,
                ],
            )?;
            applied_count += 1;
        }

        // 3. Apply portable settings only (cloud wins on initial pull; LWW thereafter).
        for remote in &batch.settings {
            if !SYNCED_SETTING_KEYS.contains(&remote.key.as_str()) {
                continue;
            }
            let local_meta: Option<i64> = tx
                .query_row(
                    "SELECT updated_at_ms FROM setting_sync_meta WHERE key = ?1",
                    params![remote.key],
                    |r| r.get(0),
                )
                .optional()?;
            if !is_initial_pull && local_meta.is_some_and(|cur| remote.updated_at_ms < cur) {
                continue;
            }
            let Some(normalized_value) =
                Self::normalize_portable_setting(&remote.key, &remote.value)
            else {
                continue;
            };
            tx.execute(
                "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![remote.key, normalized_value],
            )?;
            tx.execute(
                "INSERT INTO setting_sync_meta (key, updated_at_ms, sync_dirty)
                 VALUES (?1, ?2, 0)
                 ON CONFLICT(key) DO UPDATE SET updated_at_ms = excluded.updated_at_ms, sync_dirty = 0",
                params![remote.key, remote.updated_at_ms],
            )?;
            applied_count += 1;
        }

        // 4. Advance pull cursor atomically inside the same transaction.
        tx.execute(
            "UPDATE sync_state SET last_pulled_seq = ?1 WHERE id = 1",
            params![batch.latest_seq as i64],
        )?;
        tx.commit()?;
        Ok(applied_count)
    }

    fn upsert_clean_tag(
        tx: &rusqlite::Transaction<'_>,
        remote: &SyncTagRecord,
        trimmed_name: &str,
        color: &str,
    ) -> Result<(), DbError> {
        tx.execute(
            "INSERT INTO tags
                (id, name, color_key, created_at_ms, archived_at_ms, sort_order,
                 updated_at_ms, deleted_at_ms, sync_dirty)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0)
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                color_key = excluded.color_key,
                created_at_ms = excluded.created_at_ms,
                archived_at_ms = excluded.archived_at_ms,
                sort_order = excluded.sort_order,
                updated_at_ms = excluded.updated_at_ms,
                deleted_at_ms = excluded.deleted_at_ms,
                sync_dirty = 0",
            params![
                remote.id,
                trimmed_name,
                color,
                remote.created_at_ms,
                remote.archived_at_ms,
                remote.sort_order,
                remote.updated_at_ms,
                remote.deleted_at_ms,
            ],
        )?;
        Ok(())
    }

    fn upsert_clean_interrupt_reason(
        tx: &rusqlite::Transaction<'_>,
        remote: &SyncInterruptReasonRecord,
        trimmed_name: &str,
    ) -> Result<(), DbError> {
        tx.execute(
            "INSERT INTO interrupt_reasons
                (id, name, created_at_ms, archived_at_ms, sort_order,
                 updated_at_ms, deleted_at_ms, sync_dirty)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0)
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                created_at_ms = excluded.created_at_ms,
                archived_at_ms = excluded.archived_at_ms,
                sort_order = excluded.sort_order,
                updated_at_ms = excluded.updated_at_ms,
                deleted_at_ms = excluded.deleted_at_ms,
                sync_dirty = 0",
            params![
                remote.id,
                trimmed_name,
                remote.created_at_ms,
                remote.archived_at_ms,
                remote.sort_order,
                remote.updated_at_ms,
                remote.deleted_at_ms,
            ],
        )?;
        Ok(())
    }

    fn normalize_portable_setting(key: &str, raw: &str) -> Option<String> {
        match key {
            "grace_sec" => raw
                .parse::<u64>()
                .ok()
                .map(|s| s.min(MAX_GRACE_SEC).to_string()),
            "last_duration_min" => raw
                .parse::<u32>()
                .ok()
                .map(|m| m.clamp(MIN_DURATION_MIN, MAX_DURATION_MIN).to_string()),
            "last_timer_mode" => Some(TimerMode::from_db(raw).as_str().to_string()),
            "cue_mode" => Some(CueMode::from_db(raw).as_str().to_string()),
            "quick_durations_min" => serde_json::from_str::<Vec<u32>>(raw)
                .ok()
                .and_then(|v| serde_json::to_string(&normalize_quick_durations(&v)).ok()),
            _ => None,
        }
    }

    pub fn wipe_local_user_data(&self) -> Result<(), DbError> {
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let active: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM active_session WHERE id = 1)",
            [],
            |r| r.get(0),
        )?;
        if active {
            return Err(DbError::Invalid(
                "当前有进行中的专注，请先结束专注后再清除本机数据".to_string(),
            ));
        }
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM focus_sessions", [])?;
        tx.execute("DELETE FROM interrupt_reasons", [])?;
        tx.execute("DELETE FROM tags", [])?;
        tx.execute("DELETE FROM setting_sync_meta", [])?;
        tx.execute(
            "UPDATE sync_state
             SET last_pulled_seq = 0, last_synced_at_ms = NULL, last_sync_error = NULL,
                 last_owner_key = NULL, last_owner_username = NULL
             WHERE id = 1",
            [],
        )?;
        tx.commit()?;
        Ok(())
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
            interrupt_reason_id: None,
            interrupt_reason_name: None,
        }
    }

    #[test]
    fn stats_empty_database_returns_zeroed_payload() {
        let db = Database::open_in_memory().unwrap();
        let today = 1_766_102_400_000; // 2025-12-19 00:00:00Z
        let payload = db
            .get_stats(&StatsQuery {
                range_start_ms: Some(today - 4 * DAY_MS),
                range_end_ms: Some(today + 3 * DAY_MS),
                bucket_starts_ms: (0..7).map(|i| today - 4 * DAY_MS + i * DAY_MS).collect(),
                today_start_ms: today,
                tz_offset_min: 0,
                ..Default::default()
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
                range_start_ms: Some(today),
                range_end_ms: Some(today + DAY_MS),
                bucket_starts_ms: vec![today],
                today_start_ms: today,
                tz_offset_min: 0,
                ..Default::default()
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
                range_start_ms: Some(today_local),
                range_end_ms: Some(today_local + DAY_MS),
                bucket_starts_ms: vec![today_local],
                today_start_ms: today_local,
                tz_offset_min: 480,
                ..Default::default()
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
        db.delete_tag(&deleted_tag.id, 5_000).unwrap();

        let payload = db
            .get_stats(&StatsQuery {
                range_start_ms: Some(week_start),
                range_end_ms: Some(week_start + 3 * DAY_MS),
                bucket_starts_ms: vec![week_start, week_start + DAY_MS, today_local],
                today_start_ms: today_local,
                tz_offset_min: 480,
                ..Default::default()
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
            interrupt_reason_id: None,
            interrupt_reason_name: None,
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
                    interrupt_reason_id: None,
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
                    interrupt_reason_id: None,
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
                    interrupt_reason_id: None,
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
                    interrupt_reason_id: None,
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
        db.delete_session(&created.id, now).unwrap();
        db.delete_tag(&tag.id, now + 1).unwrap();

        // Restoring after the tag was deleted keeps session intact with tag_id = None.
        let restored = db.restore_session(&created, now).unwrap();
        assert_eq!(restored.id, created.id);
        assert_eq!(restored.tag_id, None);
        assert_eq!(restored.note.as_deref(), Some("复盘记录"));

        // Delete again and backfill an overlapping slot -> restore must reject.
        db.delete_session(&created.id, now + 2).unwrap();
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
        assert_eq!(p1.filtered_focus_sec, 6600);
        assert_eq!(p1.filtered_overtime_sec, 600);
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
        assert_eq!(p2.filtered_focus_sec, 6600);
        assert_eq!(p2.filtered_overtime_sec, 600);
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
        assert_eq!(search_res.filtered_focus_sec, 1500);
        assert_eq!(search_res.filtered_overtime_sec, 0);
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
        assert_eq!(status_res.filtered_focus_sec, 2100);
        assert_eq!(status_res.filtered_overtime_sec, 600);
        assert_eq!(status_res.sessions[0].id, "s-ot");
        assert_eq!(status_res.used_tag_ids, vec![t1.id]);
    }

    #[test]
    fn sync_migration_rebuilds_legacy_tags_and_allows_recreate_after_soft_delete() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "
            PRAGMA foreign_keys = ON;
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
                status TEXT NOT NULL,
                note TEXT NULL
            );
            INSERT INTO tags VALUES ('t1', '写作', 'amber', 1000, NULL, 0);
            INSERT INTO focus_sessions VALUES ('s1', 't1', 2000, 1502000, 1500, 1500, 0, 0, 'completed', NULL);
            ",
        )
        .unwrap();

        let db = Database::from_connection_for_test(conn).unwrap();
        assert_eq!(db.count_pending_changes().unwrap(), 2);

        // Soft-delete t1 and recreate same name "写作" cleanly.
        db.delete_tag("t1", 3000).unwrap();
        assert!(db.list_tags().unwrap().is_empty());
        let recreated = db.create_tag("写作", Some("sage"), 4000).unwrap();
        assert_ne!(recreated.id, "t1");
        assert_eq!(db.list_tags().unwrap().len(), 1);

        // Linked session stays intact with tag_id = None.
        let s1 = db.get_session_by_id("s1").unwrap().unwrap();
        assert_eq!(s1.tag_id, None);
        assert_eq!(s1.actual_focus_sec, 1500);
    }

    #[test]
    fn mark_pushed_clean_preserves_concurrent_local_edit() {
        let db = Database::open_in_memory().unwrap();
        let tag = db.create_tag("编码", Some("slate"), 1_000).unwrap();
        let dirty = db.collect_dirty_batch(100).unwrap();
        assert_eq!(dirty.tags.len(), 1);
        let pushed_ts = dirty.tags[0].updated_at_ms;

        // Simulate concurrent local edit before push ACK returns.
        db.update_tag(&tag.id, "深度编码", "sage").unwrap();
        db.mark_pushed_clean(&[(tag.id.clone(), pushed_ts)], &[], &[], &[])
            .unwrap();
        assert_eq!(db.count_pending_changes().unwrap(), 1);

        let dirty_after = db.collect_dirty_batch(100).unwrap();
        assert_eq!(dirty_after.tags[0].name, "深度编码");
        let new_ts = dirty_after.tags[0].updated_at_ms;
        db.mark_pushed_clean(&[(tag.id, new_ts)], &[], &[], &[])
            .unwrap();
        assert_eq!(db.count_pending_changes().unwrap(), 0);
    }

    #[test]
    fn apply_remote_changes_merges_canonical_tags_and_accepts_overlap() {
        let db = Database::open_in_memory().unwrap();
        let local_tag = db.create_tag("阅读", Some("sage"), 2_000).unwrap();
        db.create_manual_session(10_000, 30, Some(&local_tag.id), None, 2_000_000)
            .unwrap();

        // Remote tag with earlier created_at_ms wins canonical name "阅读",
        // and remote session overlaps local session (must be accepted without error!).
        let batch = SyncChangesBatch {
            server_time_ms: 5_000,
            latest_seq: 10,
            has_more: false,
            tags: vec![SyncTagRecord {
                id: "remote-older-tag".to_string(),
                name: "阅读".to_string(),
                color_key: "amber".to_string(),
                created_at_ms: 1_000,
                archived_at_ms: None,
                sort_order: 0,
                updated_at_ms: 3_000,
                deleted_at_ms: None,
            }],
            interrupt_reasons: Vec::new(),
            sessions: vec![SyncSessionRecord {
                id: "remote-overlap-sess".to_string(),
                tag_id: Some("remote-older-tag".to_string()),
                started_at_ms: 20_000,
                ended_at_ms: 1_820_000,
                planned_sec: 1800,
                actual_focus_sec: 1800,
                overtime_sec: 0,
                paused_sec: 0,
                status: "completed".to_string(),
                note: Some("来自另一台设备".to_string()),
                interrupt_reason_id: None,
                updated_at_ms: 4_000,
                deleted_at_ms: None,
            }],
            settings: vec![
                SyncSettingRecord {
                    key: "grace_sec".to_string(),
                    value: "60".to_string(),
                    updated_at_ms: 4_000,
                },
                // Device-local setting must be ignored even if server sends it.
                SyncSettingRecord {
                    key: "theme_mode".to_string(),
                    value: "dark".to_string(),
                    updated_at_ms: 9_999,
                },
            ],
        };

        let applied = db.apply_remote_changes(&batch, true, 5_000).unwrap();
        assert_eq!(applied, 3);
        let tags = db.list_tags().unwrap();
        assert_eq!(tags.len(), 1);
        assert_eq!(tags[0].id, "remote-older-tag");

        let history = db
            .get_history(&HistoryQuery {
                today_start_ms: 0,
                week_start_ms: 0,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(history.total_count, 2);
        assert!(history
            .sessions
            .iter()
            .all(|s| s.tag_id.as_deref() == Some("remote-older-tag")));

        let settings = db.get_settings().unwrap();
        assert_eq!(settings.grace_sec, 60);
        assert_eq!(settings.theme_mode, ThemeMode::System);
        assert_eq!(db.get_sync_state().unwrap().last_pulled_seq, 10);
    }

    #[test]
    fn wipe_local_user_data_blocks_during_active_session_and_splits_settings() {
        let db = Database::open_in_memory().unwrap();
        db.save_settings(&AppSettings {
            theme_mode: ThemeMode::Dark,
            keep_screen_on: true,
            focus_mode_enabled: true,
            focus_mode_dnd: true,
            auto_check_updates: false,
            close_to_tray: false,
            always_on_top: true,
            ..Default::default()
        })
        .unwrap();
        // Device-local settings must NOT mark setting_sync_meta dirty.
        assert_eq!(db.count_pending_changes().unwrap(), 0);
        let local_reloaded = db.get_settings().unwrap();
        assert!(!local_reloaded.close_to_tray);
        assert!(local_reloaded.always_on_top);

        db.save_settings(&AppSettings {
            theme_mode: ThemeMode::Dark,
            keep_screen_on: true,
            focus_mode_enabled: true,
            focus_mode_dnd: true,
            auto_check_updates: false,
            close_to_tray: false,
            always_on_top: true,
            grace_sec: 90,
            ..Default::default()
        })
        .unwrap();
        assert_eq!(db.count_pending_changes().unwrap(), 1);

        db.create_tag("工作", Some("slate"), 1000).unwrap();
        db.save_active_session(&ActiveSessionRecord {
            session_id: "act".to_string(),
            tag_id: None,
            started_at_ms: 1000,
            planned_sec: 1500,
            grace_sec: 30,
            paused_total_ms: 0,
            paused_at_ms: None,
            cue_fired: false,
        })
        .unwrap();
        assert!(db.wipe_local_user_data().is_err());

        db.clear_active_session().unwrap();
        db.wipe_local_user_data().unwrap();
        assert!(!db.has_local_user_data().unwrap());
    }

    #[test]
    fn legacy_sessions_migration_creates_empty_interrupt_reasons_table() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "
            CREATE TABLE tags (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                color_key TEXT NOT NULL DEFAULT 'stone',
                created_at_ms INTEGER NOT NULL,
                archived_at_ms INTEGER NULL,
                sort_order INTEGER NOT NULL DEFAULT 0,
                updated_at_ms INTEGER NOT NULL DEFAULT 0,
                deleted_at_ms INTEGER NULL,
                sync_dirty INTEGER NOT NULL DEFAULT 1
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
                status TEXT NOT NULL,
                note TEXT NULL,
                updated_at_ms INTEGER NOT NULL DEFAULT 0,
                deleted_at_ms INTEGER NULL,
                sync_dirty INTEGER NOT NULL DEFAULT 1
            );
            INSERT INTO focus_sessions
                (id, tag_id, started_at_ms, ended_at_ms, planned_sec, actual_focus_sec, overtime_sec, paused_sec, status, note, updated_at_ms, deleted_at_ms, sync_dirty)
            VALUES
                ('leg-1', NULL, 1000, 1001000, 1500, 1000, 0, 0, 'early_ended', '旧记录', 1001000, NULL, 0);
            ",
        )
        .unwrap();

        let db = Database::from_connection_for_test(conn).unwrap();
        assert!(db.list_interrupt_reasons().unwrap().is_empty());
        let fetched = db.get_session_by_id("leg-1").unwrap().unwrap();
        assert_eq!(fetched.interrupt_reason_id, None);
        assert_eq!(fetched.interrupt_reason_name, None);
    }

    #[test]
    fn interrupt_reason_crud_caps_archive_reorder_and_delete() {
        let db = Database::open_in_memory().unwrap();
        assert!(db.list_interrupt_reasons().unwrap().is_empty());

        assert!(db.create_interrupt_reason("   ", 1000).is_err());
        assert!(db
            .create_interrupt_reason("一二三四五六七八九十甲乙丙丁戊己庚", 1000)
            .is_err());

        let r1 = db.create_interrupt_reason("  临时会议  ", 1000).unwrap();
        assert_eq!(r1.name, "临时会议");
        assert!(db.create_interrupt_reason("临时会议", 1001).is_err());

        let r2 = db.create_interrupt_reason("突发消息", 1002).unwrap();
        for i in 3..=MAX_ACTIVE_INTERRUPT_REASONS {
            db.create_interrupt_reason(&format!("原因{i}"), 1000 + i as i64)
                .unwrap();
        }
        assert!(db.create_interrupt_reason("超额原因", 2000).is_err());

        // Archive frees a slot in the 12-active cap; unarchiving when full must fail.
        let archived = db
            .set_interrupt_reason_archived(&r1.id, true, 2001)
            .unwrap();
        assert!(archived.archived_at_ms.is_some());
        let r13 = db.create_interrupt_reason("新原因", 2002).unwrap();
        assert!(db
            .set_interrupt_reason_archived(&r1.id, false, 2003)
            .is_err());

        // Rename works case-insensitively uniqueness & reorder persists sort_order.
        let renamed = db.update_interrupt_reason(&r2.id, "紧急沟通").unwrap();
        assert_eq!(renamed.name, "紧急沟通");
        let mut reorder_ids = vec![r13.id.clone(), r2.id.clone()];
        for item in db.list_interrupt_reasons().unwrap() {
            if item.archived_at_ms.is_none() && item.id != r13.id && item.id != r2.id {
                reorder_ids.push(item.id);
            }
        }
        let reordered = db.reorder_interrupt_reasons(&reorder_ids).unwrap();
        let active_reordered: Vec<_> = reordered
            .iter()
            .filter(|r| r.archived_at_ms.is_none())
            .collect();
        assert_eq!(active_reordered[0].id, r13.id);
        assert_eq!(active_reordered[1].id, r2.id);

        // Delete clears linked session reason while preserving duration.
        let base = 1_766_102_400_000;
        let sess = FocusSession {
            id: "ee-del".to_string(),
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
            note: None,
            interrupt_reason_id: Some(r2.id.clone()),
            interrupt_reason_name: None,
        };
        db.insert_session(&sess).unwrap();
        db.delete_interrupt_reason(&r2.id, base + 700_000).unwrap();
        let after = db.get_session_by_id("ee-del").unwrap().unwrap();
        assert_eq!(after.interrupt_reason_id, None);
        assert_eq!(after.interrupt_reason_name, None);
        assert_eq!(after.actual_focus_sec, 600);
        // After deleting r2, active count is 11 -> restoring r1 succeeds.
        assert!(db
            .set_interrupt_reason_archived(&r1.id, false, base + 800_000)
            .is_ok());
    }

    #[test]
    fn history_filter_update_restore_and_stats_reconcile_interrupt_reasons() {
        let db = Database::open_in_memory().unwrap();
        let r_meeting = db.create_interrupt_reason("临时会议", 1000).unwrap();
        let r_phone = db.create_interrupt_reason("电话打断", 1001).unwrap();
        let base = 1_766_102_400_000;
        let now = base + 5 * DAY_MS;

        let make_early = |id: &str, offset_ms: i64, sec: u64, rid: Option<&str>| FocusSession {
            id: id.to_string(),
            tag_id: None,
            tag_name: None,
            tag_color_key: None,
            started_at_ms: base + offset_ms,
            ended_at_ms: base + offset_ms + (sec as i64) * 1000,
            planned_sec: 1500,
            actual_focus_sec: sec,
            overtime_sec: 0,
            paused_sec: 0,
            status: SessionStatus::EarlyEnded,
            note: None,
            interrupt_reason_id: rid.map(str::to_string),
            interrupt_reason_name: None,
        };
        db.insert_session(&make_early("ee-1", 0, 600, Some(&r_meeting.id)))
            .unwrap();
        db.insert_session(&make_early("ee-2", HOUR_MS, 700, Some(&r_meeting.id)))
            .unwrap();
        db.insert_session(&make_early("ee-3", 2 * HOUR_MS, 500, Some(&r_phone.id)))
            .unwrap();
        db.insert_session(&make_early("ee-4", 3 * HOUR_MS, 300, None))
            .unwrap();
        // Completed session ignores interrupt_reason_id even if supplied.
        let mut comp = make_session(
            "c-1",
            None,
            base + 4 * HOUR_MS,
            1500,
            0,
            SessionStatus::Completed,
        );
        comp.interrupt_reason_id = Some(r_phone.id.clone());
        db.insert_session(&comp).unwrap();
        assert_eq!(
            db.get_session_by_id("c-1")
                .unwrap()
                .unwrap()
                .interrupt_reason_id,
            None
        );

        db.set_interrupt_reason_archived(&r_phone.id, true, now)
            .unwrap();

        let filtered = db
            .get_history(&HistoryQuery {
                interrupt_reason_id: Some(r_meeting.id.clone()),
                today_start_ms: base,
                week_start_ms: base,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(filtered.total_count, 2);
        assert_eq!(filtered.used_interrupt_reason_ids.len(), 2);

        let unspec = db
            .get_history(&HistoryQuery {
                interrupt_reason_id: Some(UNSPECIFIED_INTERRUPT_REASON_ID.to_string()),
                today_start_ms: base,
                week_start_ms: base,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(unspec.total_count, 1);
        assert_eq!(unspec.sessions[0].id, "ee-4");

        let stats = db
            .get_stats(&StatsQuery {
                range_start_ms: Some(base),
                range_end_ms: Some(base + DAY_MS),
                bucket_starts_ms: vec![base],
                today_start_ms: base,
                tz_offset_min: 0,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(stats.status_breakdown.early_ended_count, 4);
        assert_eq!(stats.interrupt_reason_stats.len(), 3);
        assert_eq!(stats.interrupt_reason_stats[0].reason_id, r_meeting.id);
        assert_eq!(stats.interrupt_reason_stats[0].session_count, 2);
        assert_eq!(stats.interrupt_reason_stats[1].reason_id, r_phone.id);
        assert!(stats.interrupt_reason_stats[1].archived);
        assert_eq!(
            stats.interrupt_reason_stats[2].reason_id,
            UNSPECIFIED_INTERRUPT_REASON_ID
        );
        let total_from_reasons: u64 = stats
            .interrupt_reason_stats
            .iter()
            .map(|r| r.session_count)
            .sum();
        assert_eq!(total_from_reasons, stats.status_breakdown.early_ended_count);

        // Editing duration normalizes early_ended -> completed and clears interrupt_reason_id.
        let normalized = db
            .update_session(
                &UpdateSessionInput {
                    session_id: "ee-1".to_string(),
                    tag_id: None,
                    note: None,
                    new_started_at_ms: None,
                    new_duration_min: Some(25),
                    interrupt_reason_id: Some(r_meeting.id.clone()),
                },
                now,
            )
            .unwrap();
        assert_eq!(normalized.status, SessionStatus::Completed);
        assert_eq!(normalized.interrupt_reason_id, None);

        // Deleting & restoring after deleting the reason falls back to NULL safely.
        let ee3 = db.get_session_by_id("ee-3").unwrap().unwrap();
        db.delete_session("ee-3", now).unwrap();
        db.delete_interrupt_reason(&r_phone.id, now + 1).unwrap();
        let restored = db.restore_session(&ee3, now + 2).unwrap();
        assert_eq!(restored.interrupt_reason_id, None);
        assert_eq!(restored.status, SessionStatus::EarlyEnded);
    }

    #[test]
    fn stats_supports_matter_slicing_comparison_heatmap_weekdays_and_all_period() {
        let db = Database::open_in_memory().unwrap();
        let write_tag = db.create_tag("写作", Some("amber"), 1_000).unwrap();
        let code_tag = db.create_tag("编码", Some("sage"), 2_000).unwrap();
        let empty_tag = db.create_tag("空事项", Some("slate"), 3_000).unwrap();

        // 2025-12-19 00:00:00Z is Friday (weekday = 4 in 0=Mon..6=Sun).
        let today = local_midnight_ms(2025, 12, 19, 0);
        let prev_week_start = today - 11 * DAY_MS; // Mon 2025-12-08
        let cur_week_start = today - 4 * DAY_MS; // Mon 2025-12-15

        // Previous period: write_tag on Mon 2025-12-08 (1200s)
        db.insert_session(&make_session(
            "prev-1",
            Some(&write_tag.id),
            prev_week_start + 10 * HOUR_MS,
            1200,
            0,
            SessionStatus::Completed,
        ))
        .unwrap();
        // Current week: write_tag on Thu 2025-12-18 (2400s, paused 180s) & Fri 2025-12-19 (3600s, overtime 600s)
        let mut s_thu = make_session(
            "cur-1",
            Some(&write_tag.id),
            today - DAY_MS + 9 * HOUR_MS,
            2400,
            0,
            SessionStatus::Completed,
        );
        s_thu.paused_sec = 180;
        db.insert_session(&s_thu).unwrap();

        db.insert_session(&make_session(
            "cur-2",
            Some(&write_tag.id),
            today + 14 * HOUR_MS,
            3600,
            600,
            SessionStatus::Overtime,
        ))
        .unwrap();
        // Current week: code_tag on Fri 2025-12-19 (1500s)
        db.insert_session(&make_session(
            "cur-3",
            Some(&code_tag.id),
            today + 16 * HOUR_MS,
            1500,
            0,
            SessionStatus::Completed,
        ))
        .unwrap();

        // 1. All-matters current week with previous comparison + heatmap + tag segments
        let week_stats = db
            .get_stats(&StatsQuery {
                range_start_ms: Some(cur_week_start),
                range_end_ms: Some(cur_week_start + 7 * DAY_MS),
                bucket_starts_ms: (0..7).map(|i| cur_week_start + i * DAY_MS).collect(),
                today_start_ms: today,
                tz_offset_min: 0,
                prev_range_start_ms: Some(prev_week_start),
                prev_range_end_ms: Some(prev_week_start + 5 * DAY_MS),
                heatmap_start_ms: Some(prev_week_start),
                heatmap_end_ms: Some(cur_week_start + 7 * DAY_MS),
                tag_id: None,
            })
            .unwrap();

        assert!(week_stats.has_any_sessions_global);
        assert!(week_stats.has_any_sessions);
        assert_eq!(week_stats.total_focus_sec, 7500);
        assert_eq!(week_stats.total_paused_sec, 180);
        assert_eq!(week_stats.longest_session_sec, 3600);
        assert_eq!(week_stats.used_tag_ids.len(), 2);

        let prev_summary = week_stats.previous_summary.expect("previous summary");
        assert_eq!(prev_summary.total_focus_sec, 1200);
        assert_eq!(prev_summary.session_count, 1);

        // Weekday buckets: Thu=3 (2400s), Fri=4 (5100s)
        assert_eq!(week_stats.weekday_buckets[3].focus_sec, 2400);
        assert_eq!(week_stats.weekday_buckets[4].focus_sec, 5100);
        assert_eq!(week_stats.weekday_buckets[4].session_count, 2);

        // Trend bucket end & per-bucket tag segments on Friday (idx 4)
        let fri_bucket = &week_stats.trend_buckets[4];
        assert_eq!(fri_bucket.bucket_start_ms, today);
        assert_eq!(fri_bucket.bucket_end_ms, today + DAY_MS);
        assert_eq!(fri_bucket.tag_segments.len(), 2);
        assert_eq!(fri_bucket.tag_segments[0].tag_id, write_tag.id);
        assert_eq!(fri_bucket.tag_segments[0].focus_sec, 3600);
        assert_eq!(fri_bucket.tag_segments[1].tag_id, code_tag.id);
        assert_eq!(fri_bucket.tag_segments[1].focus_sec, 1500);

        // Heatmap has 3 active days (Dec 8, Dec 18, Dec 19)
        assert_eq!(week_stats.heatmap_days.len(), 3);
        assert_eq!(week_stats.heatmap_days[2].day_start_ms, today);
        assert_eq!(week_stats.heatmap_days[2].focus_sec, 5100);
        assert_eq!(week_stats.heatmap_days[2].session_count, 2);

        // 2. Matter-sliced stats for code_tag -> streak is 1 day, previous_summary is 0
        let code_stats = db
            .get_stats(&StatsQuery {
                range_start_ms: Some(cur_week_start),
                range_end_ms: Some(cur_week_start + 7 * DAY_MS),
                bucket_starts_ms: (0..7).map(|i| cur_week_start + i * DAY_MS).collect(),
                today_start_ms: today,
                tz_offset_min: 0,
                prev_range_start_ms: Some(prev_week_start),
                prev_range_end_ms: Some(prev_week_start + 5 * DAY_MS),
                heatmap_start_ms: Some(prev_week_start),
                heatmap_end_ms: Some(cur_week_start + 7 * DAY_MS),
                tag_id: Some(code_tag.id.clone()),
            })
            .unwrap();
        assert_eq!(code_stats.total_focus_sec, 1500);
        assert_eq!(code_stats.streak.current_streak_days, 1);
        assert_eq!(code_stats.heatmap_days.len(), 1);
        assert_eq!(code_stats.previous_summary.unwrap().total_focus_sec, 0);

        // 3. Zero-session matter preserves has_any_sessions_global=true while has_any_sessions=false
        let empty_matter_stats = db
            .get_stats(&StatsQuery {
                range_start_ms: Some(cur_week_start),
                range_end_ms: Some(cur_week_start + 7 * DAY_MS),
                bucket_starts_ms: (0..7).map(|i| cur_week_start + i * DAY_MS).collect(),
                today_start_ms: today,
                tz_offset_min: 0,
                tag_id: Some(empty_tag.id.clone()),
                ..Default::default()
            })
            .unwrap();
        assert!(empty_matter_stats.has_any_sessions_global);
        assert!(!empty_matter_stats.has_any_sessions);
        assert_eq!(empty_matter_stats.session_count, 0);

        // 4. All-time period: <= 24 months uses monthly buckets; > 24 months switches to yearly
        let all_month = db
            .get_stats(&StatsQuery {
                today_start_ms: today,
                tz_offset_min: 0,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(all_month.all_bucket_granularity.as_deref(), Some("month"));
        assert_eq!(all_month.trend_buckets.len(), 1);
        assert_eq!(all_month.total_focus_sec, 8700);
        assert_eq!(
            all_month.first_session_ms,
            Some(prev_week_start + 10 * HOUR_MS)
        );

        // Add an older session from 2022 -> span > 24 months -> yearly buckets (2022..=2025)
        db.insert_session(&make_session(
            "ancient-1",
            None,
            local_midnight_ms(2022, 6, 15, 0) + 10 * HOUR_MS,
            900,
            0,
            SessionStatus::Completed,
        ))
        .unwrap();
        let all_year = db
            .get_stats(&StatsQuery {
                today_start_ms: today,
                tz_offset_min: 0,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(all_year.all_bucket_granularity.as_deref(), Some("year"));
        assert_eq!(all_year.trend_buckets.len(), 4); // 2022, 2023, 2024, 2025
        assert_eq!(all_year.trend_buckets[0].planned_focus_sec, 900);
        assert_eq!(
            all_year.trend_buckets[3].planned_focus_sec + all_year.trend_buckets[3].overtime_sec,
            8700
        );
    }
}
