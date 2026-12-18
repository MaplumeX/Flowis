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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub theme_mode: ThemeMode,
    pub grace_sec: u64,
    pub cue_mode: CueMode,
    pub keep_screen_on: bool,
    pub last_duration_min: u32,
    #[serde(default)]
    pub focus_mode_enabled: bool,
    #[serde(default)]
    pub focus_mode_dnd: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme_mode: ThemeMode::System,
            grace_sec: 30,
            cue_mode: CueMode::SoundVibrate,
            keep_screen_on: false,
            last_duration_min: 25,
            focus_mode_enabled: false,
            focus_mode_dnd: false,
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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPayload {
    pub summary: HistorySummary,
    pub sessions: Vec<FocusSession>,
    pub used_tag_ids: Vec<String>,
}
