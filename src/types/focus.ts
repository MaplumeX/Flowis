export type TagColorKey = "stone" | "amber" | "sage" | "slate" | "clay" | "plum";

export interface Tag {
  id: string;
  name: string;
  colorKey: TagColorKey;
  createdAtMs: number;
  archivedAtMs: number | null;
  sortOrder: number;
}

export interface InterruptReason {
  id: string;
  name: string;
  createdAtMs: number;
  archivedAtMs: number | null;
  sortOrder: number;
}

export type SessionStatus = "completed" | "overtime" | "early_ended";

export interface FocusSession {
  id: string;
  tagId: string | null;
  tagName: string | null;
  tagColorKey: TagColorKey | null;
  startedAtMs: number;
  endedAtMs: number;
  plannedSec: number;
  actualFocusSec: number;
  overtimeSec: number;
  pausedSec: number;
  status: SessionStatus;
  note: string | null;
  interruptReasonId: string | null;
  interruptReasonName: string | null;
}

export type SessionStatusFilter = "all" | SessionStatus;
export type HistoryDatePreset = "all" | "today" | "last_7d" | "last_30d" | "month";

export interface HistoryCustomDateRange {
  startMs: number;
  endMs: number;
  label: string;
}

export interface HistoryDrilldownFilter {
  tagId: string | null;
  statusFilter?: SessionStatusFilter;
  interruptReasonId?: string | null;
  customRange?: HistoryCustomDateRange | null;
}

export interface HistoryQuery {
  tagId: string | null;
  statusFilter?: SessionStatusFilter;
  interruptReasonId?: string | null;
  rangeStartMs?: number | null;
  rangeEndMs?: number | null;
  search?: string | null;
  todayStartMs: number;
  weekStartMs: number;
  cursorStartedAtMs?: number | null;
  cursorId?: string | null;
  limit?: number;
}

export interface UpdateSessionInput {
  sessionId: string;
  tagId: string | null;
  note: string | null;
  newStartedAtMs?: number | null;
  newDurationMin?: number | null;
  interruptReasonId?: string | null;
}

export type ThemeMode = "system" | "light" | "dark";
export type CueMode = "sound_vibrate" | "vibrate" | "silent";
export type TimerMode = "countdown" | "count_up";
export type HapticKind = "tick" | "tap" | "confirm" | "heavy";

export const DEFAULT_GRACE_SEC = 30;
export const MAX_GRACE_SEC = 3600;
export const MIN_DURATION_MIN = 1;
export const MAX_DURATION_MIN = 120;
export const MAX_QUICK_DURATIONS = 6;
export const MAX_NOTE_LENGTH = 200;
export const MAX_ACTIVE_INTERRUPT_REASONS = 12;
export const MAX_INTERRUPT_REASON_LEN = 16;
export const UNSPECIFIED_INTERRUPT_REASON_ID = "__none__";
export const HISTORY_PAGE_SIZE = 50;
export const DEFAULT_QUICK_DURATIONS_MIN: readonly number[] = [15, 25, 45, 60];

// Keeps quick anchors valid for the 1-120m ruler and prevents duplicate keys/layoutId collisions.
// See ADR 2026-12-19-configurable-quick-durations.
export function normalizeQuickDurations(raw: readonly number[]): number[] {
  const unique = new Set<number>();
  for (const value of raw) {
    if (!Number.isFinite(value)) continue;
    const rounded = Math.round(value);
    if (rounded <= 0) continue;
    unique.add(Math.max(MIN_DURATION_MIN, Math.min(MAX_DURATION_MIN, rounded)));
  }
  const normalized = Array.from(unique)
    .sort((a, b) => a - b)
    .slice(0, MAX_QUICK_DURATIONS);
  return normalized.length > 0 ? normalized : [...DEFAULT_QUICK_DURATIONS_MIN];
}

export function isDefaultQuickDurations(values: readonly number[]): boolean {
  return (
    values.length === DEFAULT_QUICK_DURATIONS_MIN.length &&
    values.every((v, i) => v === DEFAULT_QUICK_DURATIONS_MIN[i])
  );
}

export interface AppSettings {
  themeMode: ThemeMode;
  graceSec: number;
  cueMode: CueMode;
  keepScreenOn: boolean;
  lastDurationMin: number;
  lastTimerMode: TimerMode;
  quickDurationsMin: number[];
  focusModeEnabled: boolean;
  focusModeDnd: boolean;
  autoCheckUpdates: boolean;
  closeToTray: boolean;
  alwaysOnTop: boolean;
}

export type PlatformKind = "android" | "windows" | "macos" | "linux" | "web";

export interface PlatformInfo {
  platform: PlatformKind;
  isDesktop: boolean;
  supportsTray: boolean;
  supportsAlwaysOnTop: boolean;
  supportsNativeNotification: boolean;
  supportsAndroidPermissions: boolean;
  supportsUpdater: boolean;
}

export interface BackgroundReminderStatus {
  supported: boolean;
  notificationGranted: boolean;
  batteryOptimizationIgnored: boolean;
  dndGranted: boolean;
}

export type TimerPhase =
  | "idle"
  | "focusing"
  | "paused"
  | "grace_overtime"
  | "overtime";

export interface TimerSnapshot {
  phase: TimerPhase;
  timerMode: TimerMode;
  sessionId: string | null;
  tagId: string | null;
  startedAtMs: number | null;
  plannedSec: number;
  graceSec: number;
  elapsedFocusSec: number;
  remainingSec: number;
  overtimeSec: number;
  pausedSec: number;
  pausedFromPhase: TimerPhase | null;
  cueJustTriggered: boolean;
}

export interface FinishResult {
  saved: boolean;
  discardedShort: boolean;
  session: FocusSession | null;
}

export interface HistorySummary {
  todayFocusSec: number;
  todayOvertimeSec: number;
  todaySessions: number;
  weekFocusSec: number;
  weekOvertimeSec: number;
  weekSessions: number;
}

export interface HistoryPayload {
  summary: HistorySummary;
  sessions: FocusSession[];
  usedTagIds: string[];
  usedInterruptReasonIds: string[];
  hasMore: boolean;
  totalCount: number;
  filteredFocusSec: number;
  filteredOvertimeSec: number;
}

export type StatsPeriod = "week" | "month" | "year" | "all";
export type AllBucketGranularity = "month" | "year";

export interface StatsQuery {
  rangeStartMs?: number | null;
  rangeEndMs?: number | null;
  bucketStartsMs: number[];
  todayStartMs: number;
  tzOffsetMin: number;
  prevRangeStartMs?: number | null;
  prevRangeEndMs?: number | null;
  heatmapStartMs?: number | null;
  heatmapEndMs?: number | null;
  tagId?: string | null;
}

export interface TrendTagSegment {
  tagId: string;
  focusSec: number;
}

export interface TrendBucket {
  bucketStartMs: number;
  bucketEndMs: number;
  plannedFocusSec: number;
  overtimeSec: number;
  sessionCount: number;
  tagSegments: TrendTagSegment[];
}

export interface TagStatItem {
  tagId: string;
  name: string;
  colorKey: TagColorKey;
  archived: boolean;
  totalFocusSec: number;
  overtimeSec: number;
  sessionCount: number;
}

export interface HourlyBucket {
  hour: number;
  focusSec: number;
  sessionCount: number;
}

export interface WeekdayBucket {
  /** 0 = Monday .. 6 = Sunday */
  weekday: number;
  focusSec: number;
  sessionCount: number;
}

export interface HeatmapDay {
  dayStartMs: number;
  focusSec: number;
  sessionCount: number;
}

export interface PreviousPeriodSummary {
  totalFocusSec: number;
  totalOvertimeSec: number;
  sessionCount: number;
  activeDays: number;
}

export interface StatusBreakdown {
  completedCount: number;
  completedFocusSec: number;
  overtimeCount: number;
  overtimeFocusSec: number;
  earlyEndedCount: number;
  earlyEndedFocusSec: number;
}

export interface StreakSummary {
  currentStreakDays: number;
  longestStreakDays: number;
  totalActiveDays: number;
  activeToday: boolean;
}

export interface InterruptReasonStatItem {
  reasonId: string;
  name: string;
  archived: boolean;
  sessionCount: number;
  totalFocusSec: number;
}

export interface StatsPayload {
  hasAnySessionsGlobal: boolean;
  hasAnySessions: boolean;
  firstSessionMs: number | null;
  totalFocusSec: number;
  totalOvertimeSec: number;
  totalPausedSec: number;
  longestSessionSec: number;
  sessionCount: number;
  activeDaysInRange: number;
  allBucketGranularity: AllBucketGranularity | null;
  previousSummary: PreviousPeriodSummary | null;
  trendBuckets: TrendBucket[];
  tagStats: TagStatItem[];
  hourlyBuckets: HourlyBucket[];
  weekdayBuckets: WeekdayBucket[];
  heatmapDays: HeatmapDay[];
  statusBreakdown: StatusBreakdown;
  streak: StreakSummary;
  interruptReasonStats: InterruptReasonStatItem[];
  usedTagIds: string[];
}

export const TAG_COLOR_KEYS: readonly TagColorKey[] = [
  "stone",
  "amber",
  "sage",
  "slate",
  "clay",
  "plum",
];

export const TAG_COLOR_VAR: Record<TagColorKey, string> = {
  stone: "var(--tag-stone)",
  amber: "var(--tag-amber)",
  sage: "var(--tag-sage)",
  slate: "var(--tag-slate)",
  clay: "var(--tag-clay)",
  plum: "var(--tag-plum)",
};
