use std::time::{SystemTime, UNIX_EPOCH};

use uuid::Uuid;

use crate::db::{Database, DbError};
use crate::models::{
    ActiveSessionRecord, FinishResult, FocusSession, SessionStatus, TimerMode, TimerPhase,
    TimerSnapshot,
};

pub const MIN_SAVABLE_FOCUS_SEC: u64 = 60;

pub fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

// Computing elapsed duration strictly from persisted epoch timestamps with backward clock-jump
// clamping prevents Android WebView suspension from drifting or losing session time.
// See ADR 2026-12-18-flowis-core-and-overtime-engine.
fn compute_metrics(rec: &ActiveSessionRecord, now_ms: i64) -> (u64, u64, TimerPhase, TimerPhase) {
    let ref_ms = rec.paused_at_ms.unwrap_or(now_ms);
    let raw_span_ms = (ref_ms - rec.started_at_ms).max(0);
    let effective_ms = (raw_span_ms - rec.paused_total_ms).max(0);
    let elapsed_sec = (effective_ms / 1000) as u64;

    let current_pause_ms = rec
        .paused_at_ms
        .map(|paused_at| (now_ms - paused_at).max(0))
        .unwrap_or(0);
    let paused_sec = ((rec.paused_total_ms + current_pause_ms).max(0) / 1000) as u64;

    // Count-up sessions encode planned_sec = 0 so both tables stay migration-free and
    // never enter grace/overtime phases. See ADR 2026-12-19-count-up-timer-mode.
    let base_phase = if rec.planned_sec == 0 || elapsed_sec < rec.planned_sec {
        TimerPhase::Focusing
    } else if rec.grace_sec > 0 && elapsed_sec < rec.planned_sec.saturating_add(rec.grace_sec) {
        TimerPhase::GraceOvertime
    } else {
        TimerPhase::Overtime
    };

    let current_phase = if rec.paused_at_ms.is_some() {
        TimerPhase::Paused
    } else {
        base_phase.clone()
    };

    (elapsed_sec, paused_sec, current_phase, base_phase)
}

pub struct FocusEngine;

impl FocusEngine {
    pub fn snapshot(db: &Database, now_ms: i64) -> Result<TimerSnapshot, DbError> {
        let settings = db.get_settings()?;
        let Some(mut rec) = db.load_active_session()? else {
            return Ok(TimerSnapshot {
                phase: TimerPhase::Idle,
                timer_mode: settings.last_timer_mode,
                session_id: None,
                tag_id: None,
                started_at_ms: None,
                planned_sec: (settings.last_duration_min as u64) * 60,
                grace_sec: settings.grace_sec,
                elapsed_focus_sec: 0,
                remaining_sec: (settings.last_duration_min as u64) * 60,
                overtime_sec: 0,
                paused_sec: 0,
                paused_from_phase: None,
                cue_just_triggered: false,
            });
        };

        let is_count_up = rec.planned_sec == 0;
        let (elapsed_sec, paused_sec, phase, base_phase) = compute_metrics(&rec, now_ms);

        // Fire the single end-of-countdown cue once when crossing planned_sec (countdown only).
        let mut cue_just_triggered = false;
        if !is_count_up
            && rec.paused_at_ms.is_none()
            && elapsed_sec >= rec.planned_sec
            && !rec.cue_fired
        {
            rec.cue_fired = true;
            cue_just_triggered = true;
            db.save_active_session(&rec)?;
        }

        let remaining_sec = if is_count_up {
            0
        } else {
            rec.planned_sec.saturating_sub(elapsed_sec)
        };
        let overtime_sec = if is_count_up {
            0
        } else {
            elapsed_sec.saturating_sub(rec.planned_sec)
        };
        let paused_from_phase = if phase == TimerPhase::Paused {
            Some(base_phase)
        } else {
            None
        };

        Ok(TimerSnapshot {
            phase,
            timer_mode: if is_count_up {
                TimerMode::CountUp
            } else {
                TimerMode::Countdown
            },
            session_id: Some(rec.session_id),
            tag_id: rec.tag_id,
            started_at_ms: Some(rec.started_at_ms),
            planned_sec: rec.planned_sec,
            grace_sec: rec.grace_sec,
            elapsed_focus_sec: elapsed_sec,
            remaining_sec,
            overtime_sec,
            paused_sec,
            paused_from_phase,
            cue_just_triggered,
        })
    }

    pub fn start(
        db: &Database,
        planned_min: u32,
        tag_id: Option<String>,
        now_ms: i64,
    ) -> Result<TimerSnapshot, DbError> {
        let clamped_min = planned_min.clamp(1, 120);
        let settings = db.get_settings()?;
        db.set_last_duration_min(clamped_min)?;
        db.set_last_timer_mode(TimerMode::Countdown)?;

        let rec = ActiveSessionRecord {
            session_id: Uuid::new_v4().to_string(),
            tag_id,
            started_at_ms: now_ms,
            planned_sec: (clamped_min as u64) * 60,
            grace_sec: settings.grace_sec,
            paused_total_ms: 0,
            paused_at_ms: None,
            cue_fired: false,
        };
        db.save_active_session(&rec)?;
        Self::snapshot(db, now_ms)
    }

    pub fn start_count_up(
        db: &Database,
        tag_id: Option<String>,
        now_ms: i64,
    ) -> Result<TimerSnapshot, DbError> {
        db.set_last_timer_mode(TimerMode::CountUp)?;

        // planned_sec = 0 encodes an open-ended count-up session without adding SQLite columns.
        // See ADR 2026-12-19-count-up-timer-mode.
        let rec = ActiveSessionRecord {
            session_id: Uuid::new_v4().to_string(),
            tag_id,
            started_at_ms: now_ms,
            planned_sec: 0,
            grace_sec: 0,
            paused_total_ms: 0,
            paused_at_ms: None,
            cue_fired: false,
        };
        db.save_active_session(&rec)?;
        Self::snapshot(db, now_ms)
    }

    pub fn pause(db: &Database, now_ms: i64) -> Result<TimerSnapshot, DbError> {
        let Some(mut rec) = db.load_active_session()? else {
            return Err(DbError::Invalid("当前没有进行中的专注".to_string()));
        };
        if rec.paused_at_ms.is_none() {
            rec.paused_at_ms = Some(now_ms);
            db.save_active_session(&rec)?;
        }
        Self::snapshot(db, now_ms)
    }

    pub fn resume(db: &Database, now_ms: i64) -> Result<TimerSnapshot, DbError> {
        let Some(mut rec) = db.load_active_session()? else {
            return Err(DbError::Invalid("当前没有进行中的专注".to_string()));
        };
        if let Some(paused_at) = rec.paused_at_ms.take() {
            rec.paused_total_ms += (now_ms - paused_at).max(0);
            db.save_active_session(&rec)?;
        }
        Self::snapshot(db, now_ms)
    }

    pub fn update_active_tag(
        db: &Database,
        tag_id: Option<String>,
        now_ms: i64,
    ) -> Result<TimerSnapshot, DbError> {
        let Some(mut rec) = db.load_active_session()? else {
            return Self::snapshot(db, now_ms);
        };
        rec.tag_id = tag_id;
        db.save_active_session(&rec)?;
        Self::snapshot(db, now_ms)
    }

    pub fn finish(
        db: &Database,
        now_ms: i64,
        interrupt_reason_id: Option<String>,
        note: Option<String>,
    ) -> Result<FinishResult, DbError> {
        let Some(rec) = db.load_active_session()? else {
            return Ok(FinishResult {
                saved: false,
                discarded_short: false,
                session: None,
            });
        };

        let (elapsed_sec, paused_sec, _phase, base_phase) = compute_metrics(&rec, now_ms);

        // Early sessions under 60s are discarded cleanly so accidental taps never pollute history.
        // See ADR 2026-12-18-flowis-core-and-overtime-engine.
        if base_phase == TimerPhase::Focusing && elapsed_sec < MIN_SAVABLE_FOCUS_SEC {
            db.clear_active_session()?;
            return Ok(FinishResult {
                saved: false,
                discarded_short: true,
                session: None,
            });
        }

        let is_count_up = rec.planned_sec == 0;
        let (actual_focus_sec, overtime_sec, status) = if is_count_up {
            (elapsed_sec, 0, SessionStatus::Completed)
        } else {
            match base_phase {
                TimerPhase::Focusing => (elapsed_sec, 0, SessionStatus::EarlyEnded),
                // Finishing inside the grace window records standard completion without artificial overtime.
                TimerPhase::GraceOvertime => (rec.planned_sec, 0, SessionStatus::Completed),
                TimerPhase::Overtime => {
                    let overtime = elapsed_sec.saturating_sub(rec.planned_sec);
                    let st = if overtime > 0 {
                        SessionStatus::Overtime
                    } else {
                        SessionStatus::Completed
                    };
                    (elapsed_sec, overtime, st)
                }
                TimerPhase::Idle | TimerPhase::Paused => {
                    (elapsed_sec, 0, SessionStatus::EarlyEnded)
                }
            }
        };

        // Validate note and interrupt_reason_id before clearing active_session so invalid input
        // never discards a running session. Non-early_ended finishes ignore both fields.
        // See ADR 2026-12-20-custom-interruption-reasons-and-review.
        let (final_reason_id, final_note) = if status == SessionStatus::EarlyEnded {
            let clean_note = crate::db::normalize_note(note.as_deref())?;
            let clean_reason = interrupt_reason_id
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            if let Some(ref rid) = clean_reason {
                db.ensure_interrupt_reason_exists(rid)?;
            }
            (clean_reason, clean_note)
        } else {
            (None, None)
        };

        let new_session = FocusSession {
            id: rec.session_id,
            tag_id: rec.tag_id,
            tag_name: None,
            tag_color_key: None,
            started_at_ms: rec.started_at_ms,
            ended_at_ms: now_ms.max(rec.started_at_ms),
            planned_sec: rec.planned_sec,
            actual_focus_sec,
            overtime_sec,
            paused_sec,
            status,
            note: final_note,
            interrupt_reason_id: final_reason_id,
            interrupt_reason_name: None,
        };
        let saved = db.insert_session(&new_session)?;
        db.clear_active_session()?;
        Ok(FinishResult {
            saved: true,
            discarded_short: false,
            session: Some(saved),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AppSettings, CueMode, ThemeMode};

    const T0: i64 = 1_700_000_000_000;

    #[test]
    fn countdown_grace_and_seamless_overtime_flow() {
        let db = Database::open_in_memory().unwrap();
        let snap = FocusEngine::start(&db, 25, None, T0).unwrap();
        assert_eq!(snap.phase, TimerPhase::Focusing);
        assert_eq!(snap.planned_sec, 1500);
        assert_eq!(snap.remaining_sec, 1500);
        assert!(!snap.cue_just_triggered);

        // Mid-countdown
        let snap = FocusEngine::snapshot(&db, T0 + 600_000).unwrap();
        assert_eq!(snap.phase, TimerPhase::Focusing);
        assert_eq!(snap.remaining_sec, 900);
        assert!(!snap.cue_just_triggered);

        // Exact 00:00 -> GraceOvertime + single cue trigger
        let snap = FocusEngine::snapshot(&db, T0 + 1_500_000).unwrap();
        assert_eq!(snap.phase, TimerPhase::GraceOvertime);
        assert_eq!(snap.remaining_sec, 0);
        assert!(snap.cue_just_triggered);

        // Still in grace window (20s past 00:00): cue must NOT trigger again
        let snap = FocusEngine::snapshot(&db, T0 + 1_520_000).unwrap();
        assert_eq!(snap.phase, TimerPhase::GraceOvertime);
        assert!(!snap.cue_just_triggered);

        // Past 30s grace window (45s past 00:00) -> explicit Overtime preserving all 45s
        let snap = FocusEngine::snapshot(&db, T0 + 1_545_000).unwrap();
        assert_eq!(snap.phase, TimerPhase::Overtime);
        assert_eq!(snap.overtime_sec, 45);
        assert_eq!(snap.elapsed_focus_sec, 1545);

        // Finish during overtime
        let res = FocusEngine::finish(&db, T0 + 1_800_000, None, None).unwrap();
        assert!(res.saved);
        assert!(!res.discarded_short);
        let session = res.session.unwrap();
        assert_eq!(session.status, SessionStatus::Overtime);
        assert_eq!(session.actual_focus_sec, 1800);
        assert_eq!(session.overtime_sec, 300);

        // Returns to Idle
        let idle = FocusEngine::snapshot(&db, T0 + 1_801_000).unwrap();
        assert_eq!(idle.phase, TimerPhase::Idle);
    }

    #[test]
    fn finishing_within_grace_window_records_standard_completion() {
        let db = Database::open_in_memory().unwrap();
        FocusEngine::start(&db, 10, None, T0).unwrap();
        // 10m + 15s (within 30s default grace)
        let res = FocusEngine::finish(&db, T0 + 615_000, None, None).unwrap();
        let session = res.session.unwrap();
        assert_eq!(session.status, SessionStatus::Completed);
        assert_eq!(session.actual_focus_sec, 600);
        assert_eq!(session.overtime_sec, 0);
    }

    #[test]
    fn zero_grace_window_transitions_directly_to_overtime() {
        let db = Database::open_in_memory().unwrap();
        db.save_settings(&AppSettings {
            grace_sec: 0,
            ..Default::default()
        })
        .unwrap();
        FocusEngine::start(&db, 1, None, T0).unwrap();
        let snap = FocusEngine::snapshot(&db, T0 + 60_000).unwrap();
        assert_eq!(snap.phase, TimerPhase::Overtime);
        assert!(snap.cue_just_triggered);
    }

    #[test]
    fn pause_excludes_paused_duration_and_preserves_phase() {
        let db = Database::open_in_memory().unwrap();
        FocusEngine::start(&db, 20, None, T0).unwrap();

        // Focus 5m, pause 10m, resume, focus 5m -> total elapsed focus should be 10m
        let paused = FocusEngine::pause(&db, T0 + 300_000).unwrap();
        assert_eq!(paused.phase, TimerPhase::Paused);
        assert_eq!(paused.paused_from_phase, Some(TimerPhase::Focusing));

        let still_paused = FocusEngine::snapshot(&db, T0 + 900_000).unwrap();
        assert_eq!(still_paused.elapsed_focus_sec, 300);
        assert_eq!(still_paused.paused_sec, 600);

        let resumed = FocusEngine::resume(&db, T0 + 900_000).unwrap();
        assert_eq!(resumed.phase, TimerPhase::Focusing);
        assert_eq!(resumed.elapsed_focus_sec, 300);

        let after_more = FocusEngine::snapshot(&db, T0 + 1_200_000).unwrap();
        assert_eq!(after_more.elapsed_focus_sec, 600);
        assert_eq!(after_more.remaining_sec, 600);
        assert_eq!(after_more.paused_sec, 600);
    }

    #[test]
    fn early_exit_under_60s_discards_and_over_60s_saves() {
        let db = Database::open_in_memory().unwrap();
        FocusEngine::start(&db, 25, None, T0).unwrap();
        let discarded = FocusEngine::finish(&db, T0 + 45_000, None, None).unwrap();
        assert!(!discarded.saved);
        assert!(discarded.discarded_short);
        assert!(discarded.session.is_none());

        FocusEngine::start(&db, 25, None, T0 + 100_000).unwrap();
        let saved = FocusEngine::finish(&db, T0 + 220_000, None, None).unwrap();
        assert!(saved.saved);
        assert!(!saved.discarded_short);
        let s = saved.session.unwrap();
        assert_eq!(s.status, SessionStatus::EarlyEnded);
        assert_eq!(s.actual_focus_sec, 120);
    }

    #[test]
    fn backward_clock_jump_clamps_to_zero() {
        let db = Database::open_in_memory().unwrap();
        FocusEngine::start(&db, 25, None, T0).unwrap();
        let snap = FocusEngine::snapshot(&db, T0 - 50_000).unwrap();
        assert_eq!(snap.elapsed_focus_sec, 0);
        assert_eq!(snap.remaining_sec, 1500);
    }

    #[test]
    fn deleting_tag_preserves_session_history_and_post_finish_rebind_works() {
        let db = Database::open_in_memory().unwrap();
        let tag = db.create_tag("写作", Some("amber"), T0).unwrap();
        FocusEngine::start(&db, 15, None, T0).unwrap();
        let finished = FocusEngine::finish(&db, T0 + 960_000, None, None).unwrap();
        let sid = finished.session.unwrap().id;

        // Post-finish tag assignment
        let rebound = db.update_session_tag(&sid, Some(&tag.id)).unwrap();
        assert_eq!(rebound.tag_name.as_deref(), Some("写作"));

        // Delete tag -> session remains with tag_id = None
        db.delete_tag(&tag.id, T0 + 1_000_000).unwrap();
        let history = db
            .get_history(&crate::models::HistoryQuery {
                today_start_ms: T0 - 1000,
                week_start_ms: T0 - 1000,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(history.sessions.len(), 1);
        assert_eq!(history.sessions[0].tag_id, None);
        assert_eq!(history.summary.today_focus_sec, 960);
        assert_eq!(history.summary.today_overtime_sec, 60);
    }

    #[test]
    fn settings_roundtrip_and_cold_restart_recovery() {
        let db = Database::open_in_memory().unwrap();
        let saved = db
            .save_settings(&AppSettings {
                theme_mode: ThemeMode::Dark,
                grace_sec: 60,
                cue_mode: CueMode::Vibrate,
                keep_screen_on: true,
                last_duration_min: 45,
                last_timer_mode: TimerMode::CountUp,
                quick_durations_min: vec![10, 25, 50],
                focus_mode_enabled: true,
                focus_mode_dnd: true,
                auto_check_updates: false,
                close_to_tray: false,
                always_on_top: true,
            })
            .unwrap();
        assert_eq!(db.get_settings().unwrap(), saved);

        // Simulate active session surviving cold restart
        FocusEngine::start(&db, 30, None, T0).unwrap();
        let recovered = FocusEngine::snapshot(&db, T0 + 2_000_000).unwrap();
        assert_eq!(recovered.phase, TimerPhase::Overtime);
        assert_eq!(recovered.overtime_sec, 200);
    }

    #[test]
    fn additive_migration_upgrades_legacy_tags_table_and_backfills_sort_order() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "
            CREATE TABLE tags (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                color_key TEXT NOT NULL DEFAULT 'stone',
                created_at_ms INTEGER NOT NULL
            );
            INSERT INTO tags (id, name, color_key, created_at_ms) VALUES
                ('legacy-b', '阅读', 'sage', 2000),
                ('legacy-a', '写作', 'amber', 1000);
            ",
        )
        .unwrap();

        let db = Database::from_connection_for_test(conn).unwrap();
        let tags = db.list_tags().unwrap();
        assert_eq!(tags.len(), 2);
        assert_eq!(tags[0].id, "legacy-a");
        assert_eq!(tags[0].sort_order, 0);
        assert_eq!(tags[0].archived_at_ms, None);
        assert_eq!(tags[1].id, "legacy-b");
        assert_eq!(tags[1].sort_order, 1);
        assert_eq!(tags[1].archived_at_ms, None);
    }

    #[test]
    fn archive_restore_reorder_and_used_tag_ids_work_end_to_end() {
        let db = Database::open_in_memory().unwrap();
        let first = db.create_tag("深度阅读", Some("sage"), T0).unwrap();
        let second = db.create_tag("产品写作", Some("amber"), T0 + 10).unwrap();
        let third = db.create_tag("代码架构", Some("slate"), T0 + 20).unwrap();
        assert_eq!(first.sort_order, 0);
        assert_eq!(second.sort_order, 1);
        assert_eq!(third.sort_order, 2);

        // Reorder: third -> first -> second
        let reordered = db
            .reorder_tags(&[third.id.clone(), first.id.clone(), second.id.clone()])
            .unwrap();
        assert_eq!(reordered[0].id, third.id);
        assert_eq!(reordered[1].id, first.id);
        assert_eq!(reordered[2].id, second.id);

        // Record a session under `first`, then archive `first`
        FocusEngine::start(&db, 10, Some(first.id.clone()), T0).unwrap();
        FocusEngine::finish(&db, T0 + 600_000, None, None).unwrap();

        let archived = db.set_tag_archived(&first.id, true, T0 + 700_000).unwrap();
        assert_eq!(archived.archived_at_ms, Some(T0 + 700_000));

        // Even when filtered to another tag, `used_tag_ids` still reports `first`
        let filtered = db
            .get_history(&crate::models::HistoryQuery {
                tag_id: Some(second.id.clone()),
                today_start_ms: T0 - 1000,
                week_start_ms: T0 - 1000,
                ..Default::default()
            })
            .unwrap();
        assert!(filtered.sessions.is_empty());
        assert_eq!(filtered.used_tag_ids, vec![first.id.clone()]);

        // Restoring clears archived_at_ms
        let restored = db.set_tag_archived(&first.id, false, T0 + 800_000).unwrap();
        assert_eq!(restored.archived_at_ms, None);

        // Validation errors use "事项" terminology
        let dup_err = db.create_tag("深度阅读", None, T0 + 900_000).unwrap_err();
        assert!(dup_err.to_string().contains("已存在同名事项"));
    }

    #[test]
    fn custom_grace_window_persists_and_clamps() {
        let db = Database::open_in_memory().unwrap();

        // Default is 30 seconds
        assert_eq!(db.get_settings().unwrap().grace_sec, 30);

        // Arbitrary user-entered grace window (e.g. 45s) persists and governs transitions
        let saved = db
            .save_settings(&AppSettings {
                grace_sec: 45,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(saved.grace_sec, 45);
        assert_eq!(db.get_settings().unwrap().grace_sec, 45);

        FocusEngine::start(&db, 1, None, T0).unwrap();
        let in_grace = FocusEngine::snapshot(&db, T0 + 100_000).unwrap();
        assert_eq!(in_grace.phase, TimerPhase::GraceOvertime);
        let in_overtime = FocusEngine::snapshot(&db, T0 + 105_000).unwrap();
        assert_eq!(in_overtime.phase, TimerPhase::Overtime);
        assert_eq!(in_overtime.overtime_sec, 45);

        // Values above MAX_GRACE_SEC clamp cleanly
        let clamped = db
            .save_settings(&AppSettings {
                grace_sec: 9999,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(clamped.grace_sec, crate::db::MAX_GRACE_SEC);
        assert_eq!(
            db.get_settings().unwrap().grace_sec,
            crate::db::MAX_GRACE_SEC
        );
    }

    #[test]
    fn focus_mode_settings_default_false_and_roundtrip() {
        let db = Database::open_in_memory().unwrap();
        let defaults = db.get_settings().unwrap();
        assert!(!defaults.focus_mode_enabled);
        assert!(!defaults.focus_mode_dnd);

        let saved = db
            .save_settings(&AppSettings {
                focus_mode_enabled: true,
                focus_mode_dnd: false,
                ..defaults
            })
            .unwrap();
        assert!(saved.focus_mode_enabled);
        assert!(!saved.focus_mode_dnd);
        assert_eq!(db.get_settings().unwrap(), saved);

        // Deserializing legacy JSON without focusMode* or quickDurationsMin keys defaults cleanly.
        let legacy: AppSettings = serde_json::from_str(
            r#"{"themeMode":"light","graceSec":30,"cueMode":"silent","keepScreenOn":false,"lastDurationMin":25}"#,
        )
        .unwrap();
        assert!(!legacy.focus_mode_enabled);
        assert!(!legacy.focus_mode_dnd);
        assert_eq!(legacy.quick_durations_min, vec![15, 25, 45, 60]);
    }

    #[test]
    fn quick_durations_persist_normalize_and_fallback() {
        let db = Database::open_in_memory().unwrap();
        assert_eq!(
            db.get_settings().unwrap().quick_durations_min,
            vec![15, 25, 45, 60]
        );

        // Deduplicates, sorts ascending, drops 0, clamps >120, and caps at 6
        let saved = db
            .save_settings(&AppSettings {
                quick_durations_min: vec![90, 0, 15, 15, 5, 200, 30, 45, 60, 75],
                ..Default::default()
            })
            .unwrap();
        assert_eq!(saved.quick_durations_min, vec![5, 15, 30, 45, 60, 75]);
        assert_eq!(
            db.get_settings().unwrap().quick_durations_min,
            vec![5, 15, 30, 45, 60, 75]
        );

        // Clamping >120 merges into 120 without duplicates
        let clamped = db
            .save_settings(&AppSettings {
                quick_durations_min: vec![120, 200, 10],
                ..Default::default()
            })
            .unwrap();
        assert_eq!(clamped.quick_durations_min, vec![10, 120]);

        // Empty or all-zero list falls back to default presets
        let fallback = db
            .save_settings(&AppSettings {
                quick_durations_min: vec![0],
                ..Default::default()
            })
            .unwrap();
        assert_eq!(fallback.quick_durations_min, vec![15, 25, 45, 60]);

        // Corrupted JSON in app_settings falls back cleanly to defaults
        assert_eq!(
            crate::db::normalize_quick_durations(&[]),
            vec![15, 25, 45, 60]
        );
        let legacy: AppSettings = serde_json::from_str(
            r#"{"themeMode":"dark","graceSec":30,"cueMode":"silent","keepScreenOn":true,"lastDurationMin":45}"#,
        )
        .unwrap();
        assert_eq!(legacy.quick_durations_min, vec![15, 25, 45, 60]);
    }

    #[test]
    fn count_up_lifecycle_pause_cold_restart_and_short_discard() {
        let db = Database::open_in_memory().unwrap();
        let tag = db.create_tag("文献阅读", Some("sage"), T0).unwrap();

        // Default idle mode is countdown
        let initial = FocusEngine::snapshot(&db, T0).unwrap();
        assert_eq!(initial.phase, TimerPhase::Idle);
        assert_eq!(initial.timer_mode, TimerMode::Countdown);

        // Start count-up and discard under 60s
        let started = FocusEngine::start_count_up(&db, Some(tag.id.clone()), T0).unwrap();
        assert_eq!(started.phase, TimerPhase::Focusing);
        assert_eq!(started.timer_mode, TimerMode::CountUp);
        assert_eq!(started.planned_sec, 0);
        assert_eq!(started.grace_sec, 0);
        assert_eq!(started.remaining_sec, 0);
        assert_eq!(started.overtime_sec, 0);
        assert!(!started.cue_just_triggered);
        assert_eq!(
            db.get_settings().unwrap().last_timer_mode,
            TimerMode::CountUp
        );

        let discarded = FocusEngine::finish(&db, T0 + 45_000, None, None).unwrap();
        assert!(!discarded.saved);
        assert!(discarded.discarded_short);
        assert!(discarded.session.is_none());

        // Idle remembers last_timer_mode = CountUp
        let idle_after = FocusEngine::snapshot(&db, T0 + 46_000).unwrap();
        assert_eq!(idle_after.phase, TimerPhase::Idle);
        assert_eq!(idle_after.timer_mode, TimerMode::CountUp);

        // Run past 60m with a pause excluded; never triggers cue/grace/overtime
        FocusEngine::start_count_up(&db, Some(tag.id.clone()), T0 + 100_000).unwrap();
        let paused = FocusEngine::pause(&db, T0 + 100_000 + 1_800_000).unwrap();
        assert_eq!(paused.phase, TimerPhase::Paused);
        assert_eq!(paused.timer_mode, TimerMode::CountUp);
        assert_eq!(paused.paused_from_phase, Some(TimerPhase::Focusing));
        assert_eq!(paused.elapsed_focus_sec, 1800);

        let resumed = FocusEngine::resume(&db, T0 + 100_000 + 2_400_000).unwrap();
        assert_eq!(resumed.phase, TimerPhase::Focusing);
        assert_eq!(resumed.elapsed_focus_sec, 1800);
        assert_eq!(resumed.paused_sec, 600);

        // Cold restart recovery at 75m elapsed active focus
        let recovered = FocusEngine::snapshot(&db, T0 + 100_000 + 5_100_000).unwrap();
        assert_eq!(recovered.phase, TimerPhase::Focusing);
        assert_eq!(recovered.timer_mode, TimerMode::CountUp);
        assert_eq!(recovered.elapsed_focus_sec, 4500);
        assert_eq!(recovered.remaining_sec, 0);
        assert_eq!(recovered.overtime_sec, 0);
        assert!(!recovered.cue_just_triggered);

        // Finish saves as Completed with planned_sec = 0 and overtime_sec = 0
        let finished = FocusEngine::finish(&db, T0 + 100_000 + 5_100_000, None, None).unwrap();
        assert!(finished.saved);
        assert!(!finished.discarded_short);
        let session = finished.session.unwrap();
        assert_eq!(session.status, SessionStatus::Completed);
        assert_eq!(session.planned_sec, 0);
        assert_eq!(session.actual_focus_sec, 4500);
        assert_eq!(session.overtime_sec, 0);
        assert_eq!(session.paused_sec, 600);

        // History and stats aggregate count-up cleanly into regular focus & completed bucket
        let history = db
            .get_history(&crate::models::HistoryQuery {
                today_start_ms: T0 - 1000,
                week_start_ms: T0 - 1000,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(history.sessions.len(), 1);
        assert_eq!(history.sessions[0].planned_sec, 0);
        assert_eq!(history.summary.today_focus_sec, 4500);
        assert_eq!(history.summary.today_overtime_sec, 0);

        let stats = db
            .get_stats(&crate::models::StatsQuery {
                range_start_ms: Some(T0 - 1000),
                range_end_ms: Some(T0 + 86_400_000),
                bucket_starts_ms: vec![T0 - 1000],
                today_start_ms: T0 - 1000,
                tz_offset_min: 0,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(stats.total_focus_sec, 4500);
        assert_eq!(stats.total_overtime_sec, 0);
        assert_eq!(stats.trend_buckets[0].planned_focus_sec, 4500);
        assert_eq!(stats.trend_buckets[0].overtime_sec, 0);
        assert_eq!(stats.status_breakdown.completed_count, 1);
        assert_eq!(stats.status_breakdown.completed_focus_sec, 4500);
        assert_eq!(stats.streak.current_streak_days, 1);

        // Starting a countdown flips last_timer_mode back to Countdown
        let countdown = FocusEngine::start(&db, 25, None, T0 + 6_000_000).unwrap();
        assert_eq!(countdown.timer_mode, TimerMode::Countdown);
        assert_eq!(
            db.get_settings().unwrap().last_timer_mode,
            TimerMode::Countdown
        );

        // Legacy JSON without lastTimerMode defaults cleanly to Countdown
        let legacy: AppSettings = serde_json::from_str(
            r#"{"themeMode":"dark","graceSec":30,"cueMode":"silent","keepScreenOn":true,"lastDurationMin":45}"#,
        )
        .unwrap();
        assert_eq!(legacy.last_timer_mode, TimerMode::Countdown);
    }

    #[test]
    fn finish_persists_reason_on_early_end_and_keeps_active_on_validation_error() {
        let db = Database::open_in_memory().unwrap();
        let reason = db.create_interrupt_reason("临时会议", T0).unwrap();

        // Validation error (>200 chars note) must NOT clear active_session.
        FocusEngine::start(&db, 25, None, T0).unwrap();
        let too_long = "长".repeat(crate::db::MAX_NOTE_LENGTH + 1);
        assert!(
            FocusEngine::finish(&db, T0 + 120_000, Some(reason.id.clone()), Some(too_long),)
                .is_err()
        );
        assert!(db.load_active_session().unwrap().is_some());

        // Nonexistent reason must also fail without clearing active_session.
        assert!(
            FocusEngine::finish(&db, T0 + 120_000, Some("missing-reason".to_string()), None,)
                .is_err()
        );
        assert!(db.load_active_session().unwrap().is_some());

        // Valid early end persists both reason and trimmed note.
        let res = FocusEngine::finish(
            &db,
            T0 + 120_000,
            Some(reason.id.clone()),
            Some("  临时拉会  ".to_string()),
        )
        .unwrap();
        let s = res.session.unwrap();
        assert_eq!(s.status, SessionStatus::EarlyEnded);
        assert_eq!(s.interrupt_reason_id.as_deref(), Some(reason.id.as_str()));
        assert_eq!(s.interrupt_reason_name.as_deref(), Some("临时会议"));
        assert_eq!(s.note.as_deref(), Some("临时拉会"));
        assert!(db.load_active_session().unwrap().is_none());

        // Completed/grace/count-up ignore supplied reason and note.
        FocusEngine::start(&db, 10, None, T0 + 200_000).unwrap();
        let comp = FocusEngine::finish(
            &db,
            T0 + 810_000,
            Some(reason.id.clone()),
            Some("should ignore".to_string()),
        )
        .unwrap()
        .session
        .unwrap();
        assert_eq!(comp.status, SessionStatus::Completed);
        assert_eq!(comp.interrupt_reason_id, None);
        assert_eq!(comp.note, None);
    }
}
