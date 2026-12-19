use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: String,
    pub name: String,
    pub color_key: String,
    pub created_at_ms: i64,
    pub archived_at_ms: Option<i64>,
    pub sort_order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SessionStatus {
    Completed,
    Overtime,
    EarlyEnded,
}

impl SessionStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Completed => "completed",
            Self::Overtime => "overtime",
            Self::EarlyEnded => "early_ended",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "overtime" => Self::Overtime,
            "early_ended" => Self::EarlyEnded,
            _ => Self::Completed,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FocusSession {
    pub id: String,
    pub tag_id: Option<String>,
    pub tag_name: Option<String>,
    pub tag_color_key: Option<String>,
    pub started_at_ms: i64,
    pub ended_at_ms: i64,
    pub planned_sec: u64,
    pub actual_focus_sec: u64,
    pub overtime_sec: u64,
    pub paused_sec: u64,
    pub status: SessionStatus,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ThemeMode {
    System,
    Light,
    Dark,
}

impl ThemeMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::System => "system",
            Self::Light => "light",
            Self::Dark => "dark",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "light" => Self::Light,
            "dark" => Self::Dark,
            _ => Self::System,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CueMode {
    SoundVibrate,
    Vibrate,
    Silent,
}

impl CueMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::SoundVibrate => "sound_vibrate",
            Self::Vibrate => "vibrate",
            Self::Silent => "silent",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "vibrate" => Self::Vibrate,
            "silent" => Self::Silent,
            _ => Self::SoundVibrate,
        }
    }
}

fn default_true() -> bool {
    true
}

pub const DEFAULT_QUICK_DURATIONS_MIN: [u32; 4] = [15, 25, 45, 60];

pub fn default_quick_durations_min() -> Vec<u32> {
    DEFAULT_QUICK_DURATIONS_MIN.to_vec()
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TimerMode {
    #[default]
    Countdown,
    CountUp,
}

impl TimerMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Countdown => "countdown",
            Self::CountUp => "count_up",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "count_up" => Self::CountUp,
            _ => Self::Countdown,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub theme_mode: ThemeMode,
    pub grace_sec: u64,
    pub cue_mode: CueMode,
    pub keep_screen_on: bool,
    pub last_duration_min: u32,
    #[serde(default)]
    pub last_timer_mode: TimerMode,
    #[serde(default = "default_quick_durations_min")]
    pub quick_durations_min: Vec<u32>,
    #[serde(default)]
    pub focus_mode_enabled: bool,
    #[serde(default)]
    pub focus_mode_dnd: bool,
    #[serde(default = "default_true")]
    pub auto_check_updates: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme_mode: ThemeMode::System,
            grace_sec: 30,
            cue_mode: CueMode::SoundVibrate,
            keep_screen_on: false,
            last_duration_min: 25,
            last_timer_mode: TimerMode::Countdown,
            quick_durations_min: default_quick_durations_min(),
            focus_mode_enabled: false,
            focus_mode_dnd: false,
            auto_check_updates: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TimerPhase {
    Idle,
    Focusing,
    Paused,
    GraceOvertime,
    Overtime,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActiveSessionRecord {
    pub session_id: String,
    pub tag_id: Option<String>,
    pub started_at_ms: i64,
    pub planned_sec: u64,
    pub grace_sec: u64,
    pub paused_total_ms: i64,
    pub paused_at_ms: Option<i64>,
    pub cue_fired: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TimerSnapshot {
    pub phase: TimerPhase,
    #[serde(default)]
    pub timer_mode: TimerMode,
    pub session_id: Option<String>,
    pub tag_id: Option<String>,
    pub started_at_ms: Option<i64>,
    pub planned_sec: u64,
    pub grace_sec: u64,
    pub elapsed_focus_sec: u64,
    pub remaining_sec: u64,
    pub overtime_sec: u64,
    pub paused_sec: u64,
    pub paused_from_phase: Option<TimerPhase>,
    pub cue_just_triggered: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FinishResult {
    pub saved: bool,
    pub discarded_short: bool,
    pub session: Option<FocusSession>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HistorySummary {
    pub today_focus_sec: u64,
    pub today_overtime_sec: u64,
    pub today_sessions: u64,
    pub week_focus_sec: u64,
    pub week_overtime_sec: u64,
    pub week_sessions: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryQuery {
    pub tag_id: Option<String>,
    pub status_filter: Option<String>,
    pub range_start_ms: Option<i64>,
    pub range_end_ms: Option<i64>,
    pub search: Option<String>,
    pub today_start_ms: i64,
    pub week_start_ms: i64,
    pub cursor_started_at_ms: Option<i64>,
    pub cursor_id: Option<String>,
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSessionInput {
    pub session_id: String,
    pub tag_id: Option<String>,
    pub note: Option<String>,
    pub new_started_at_ms: Option<i64>,
    pub new_duration_min: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPayload {
    pub summary: HistorySummary,
    pub sessions: Vec<FocusSession>,
    pub used_tag_ids: Vec<String>,
    pub has_more: bool,
    pub total_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StatsQuery {
    pub range_start_ms: i64,
    pub range_end_ms: i64,
    pub bucket_starts_ms: Vec<i64>,
    pub today_start_ms: i64,
    pub tz_offset_min: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TrendBucket {
    pub bucket_start_ms: i64,
    pub planned_focus_sec: u64,
    pub overtime_sec: u64,
    pub session_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TagStatItem {
    pub tag_id: String,
    pub name: String,
    pub color_key: String,
    pub archived: bool,
    pub total_focus_sec: u64,
    pub overtime_sec: u64,
    pub session_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HourlyBucket {
    pub hour: u8,
    pub focus_sec: u64,
    pub session_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StatusBreakdown {
    pub completed_count: u64,
    pub completed_focus_sec: u64,
    pub overtime_count: u64,
    pub overtime_focus_sec: u64,
    pub early_ended_count: u64,
    pub early_ended_focus_sec: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StreakSummary {
    pub current_streak_days: u64,
    pub longest_streak_days: u64,
    pub total_active_days: u64,
    pub active_today: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StatsPayload {
    pub has_any_sessions: bool,
    pub total_focus_sec: u64,
    pub total_overtime_sec: u64,
    pub session_count: u64,
    pub active_days_in_range: u64,
    pub trend_buckets: Vec<TrendBucket>,
    pub tag_stats: Vec<TagStatItem>,
    pub hourly_buckets: Vec<HourlyBucket>,
    pub status_breakdown: StatusBreakdown,
    pub streak: StreakSummary,
}
