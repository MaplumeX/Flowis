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
#[serde(rename_all = "camelCase")]
pub struct InterruptReason {
    pub id: String,
    pub name: String,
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
    #[serde(default)]
    pub interrupt_reason_id: Option<String>,
    #[serde(default)]
    pub interrupt_reason_name: Option<String>,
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
    // Device-local desktop preferences; excluded from SYNCED_SETTING_KEYS so they never
    // sync to Android clients. See ADR 2026-12-20-desktop-client-runtime-and-release-pipeline.
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    #[serde(default)]
    pub always_on_top: bool,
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
            close_to_tray: true,
            always_on_top: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub platform: String,
    pub is_desktop: bool,
    pub supports_tray: bool,
    pub supports_always_on_top: bool,
    pub supports_native_notification: bool,
    pub supports_android_permissions: bool,
    pub supports_updater: bool,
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
    #[serde(default)]
    pub interrupt_reason_id: Option<String>,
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
    #[serde(default)]
    pub interrupt_reason_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPayload {
    pub summary: HistorySummary,
    pub sessions: Vec<FocusSession>,
    pub used_tag_ids: Vec<String>,
    #[serde(default)]
    pub used_interrupt_reason_ids: Vec<String>,
    pub has_more: bool,
    pub total_count: u64,
    #[serde(default)]
    pub filtered_focus_sec: u64,
    #[serde(default)]
    pub filtered_overtime_sec: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StatsQuery {
    #[serde(default)]
    pub range_start_ms: Option<i64>,
    #[serde(default)]
    pub range_end_ms: Option<i64>,
    #[serde(default)]
    pub bucket_starts_ms: Vec<i64>,
    pub today_start_ms: i64,
    pub tz_offset_min: i32,
    #[serde(default)]
    pub prev_range_start_ms: Option<i64>,
    #[serde(default)]
    pub prev_range_end_ms: Option<i64>,
    #[serde(default)]
    pub heatmap_start_ms: Option<i64>,
    #[serde(default)]
    pub heatmap_end_ms: Option<i64>,
    #[serde(default)]
    pub tag_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TrendTagSegment {
    pub tag_id: String,
    pub focus_sec: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TrendBucket {
    pub bucket_start_ms: i64,
    pub bucket_end_ms: i64,
    pub planned_focus_sec: u64,
    pub overtime_sec: u64,
    pub session_count: u64,
    #[serde(default)]
    pub tag_segments: Vec<TrendTagSegment>,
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
pub struct WeekdayBucket {
    /// 0 = Monday .. 6 = Sunday
    pub weekday: u8,
    pub focus_sec: u64,
    pub session_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HeatmapDay {
    pub day_start_ms: i64,
    pub focus_sec: u64,
    pub session_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PreviousPeriodSummary {
    pub total_focus_sec: u64,
    pub total_overtime_sec: u64,
    pub session_count: u64,
    pub active_days: u64,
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
pub struct InterruptReasonStatItem {
    pub reason_id: String,
    pub name: String,
    pub archived: bool,
    pub session_count: u64,
    pub total_focus_sec: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StatsPayload {
    pub has_any_sessions_global: bool,
    pub has_any_sessions: bool,
    pub first_session_ms: Option<i64>,
    pub total_focus_sec: u64,
    pub total_overtime_sec: u64,
    pub total_paused_sec: u64,
    pub longest_session_sec: u64,
    pub session_count: u64,
    pub active_days_in_range: u64,
    pub all_bucket_granularity: Option<String>,
    pub previous_summary: Option<PreviousPeriodSummary>,
    pub trend_buckets: Vec<TrendBucket>,
    pub tag_stats: Vec<TagStatItem>,
    pub hourly_buckets: Vec<HourlyBucket>,
    pub weekday_buckets: Vec<WeekdayBucket>,
    pub heatmap_days: Vec<HeatmapDay>,
    pub status_breakdown: StatusBreakdown,
    pub streak: StreakSummary,
    #[serde(default)]
    pub interrupt_reason_stats: Vec<InterruptReasonStatItem>,
    #[serde(default)]
    pub used_tag_ids: Vec<String>,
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

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncDirtyBatch {
    pub tags: Vec<SyncTagRecord>,
    #[serde(default)]
    pub interrupt_reasons: Vec<SyncInterruptReasonRecord>,
    pub sessions: Vec<SyncSessionRecord>,
    pub settings: Vec<SyncSettingRecord>,
}

impl SyncDirtyBatch {
    pub fn is_empty(&self) -> bool {
        self.tags.is_empty()
            && self.interrupt_reasons.is_empty()
            && self.sessions.is_empty()
            && self.settings.is_empty()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncChangesBatch {
    pub server_time_ms: i64,
    pub latest_seq: u64,
    pub has_more: bool,
    pub tags: Vec<SyncTagRecord>,
    #[serde(default)]
    pub interrupt_reasons: Vec<SyncInterruptReasonRecord>,
    pub sessions: Vec<SyncSessionRecord>,
    pub settings: Vec<SyncSettingRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncStateRecord {
    pub server_url: Option<String>,
    pub allow_insecure_http: bool,
    pub user_id: Option<String>,
    pub username: Option<String>,
    pub device_id: String,
    pub logged_in: bool,
    pub session_expired: bool,
    pub last_pulled_seq: u64,
    pub last_synced_at_ms: Option<i64>,
    pub last_sync_error: Option<String>,
    pub last_owner_key: Option<String>,
    pub last_owner_username: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum HttpSecurityLevel {
    Https,
    LanHttp,
    PublicHttp,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AccountState {
    pub logged_in: bool,
    pub server_url: Option<String>,
    pub http_security: Option<HttpSecurityLevel>,
    pub allow_insecure_http: bool,
    pub user_id: Option<String>,
    pub username: Option<String>,
    pub device_id: String,
    pub pending_changes: u64,
    pub last_synced_at_ms: Option<i64>,
    pub last_sync_error: Option<String>,
    pub session_expired: bool,
    pub last_owner_username: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ServerInfo {
    pub service: String,
    pub api_version: u32,
    pub server_version: String,
    pub registration_allowed: bool,
    pub invite_code_required: bool,
    pub normalized_url: String,
    pub http_security: HttpSecurityLevel,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncResult {
    pub pushed_count: u64,
    pub pulled_count: u64,
    pub latest_seq: u64,
    pub synced_at_ms: i64,
    pub account_state: AccountState,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AuthActionResult {
    pub status: String,
    pub previous_username: Option<String>,
    pub target_username: Option<String>,
    pub account_state: Option<AccountState>,
    pub sync_result: Option<SyncResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AuthDeviceSession {
    pub id: String,
    pub device_id: String,
    pub device_name: String,
    pub created_at_ms: i64,
    pub last_used_at_ms: i64,
    pub expires_at_ms: i64,
    pub is_current: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RegisterAccountInput {
    pub server_url: String,
    #[serde(default)]
    pub allow_insecure_http: bool,
    pub username: String,
    pub password: String,
    pub invite_code: Option<String>,
    pub device_name: Option<String>,
    #[serde(default)]
    pub confirm_local_wipe: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LoginAccountInput {
    pub server_url: String,
    #[serde(default)]
    pub allow_insecure_http: bool,
    pub username: String,
    pub password: String,
    pub device_name: Option<String>,
    #[serde(default)]
    pub confirm_local_wipe: bool,
}
