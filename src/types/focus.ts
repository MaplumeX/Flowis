export type TagColorKey = "stone" | "amber" | "sage" | "slate" | "clay" | "plum";

export interface Tag {
  id: string;
  name: string;
  colorKey: TagColorKey;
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
}

export type ThemeMode = "system" | "light" | "dark";
export type CueMode = "sound_vibrate" | "vibrate" | "silent";
export type HapticKind = "tick" | "tap" | "confirm" | "heavy";

export const DEFAULT_GRACE_SEC = 30;
export const MAX_GRACE_SEC = 3600;

export interface AppSettings {
  themeMode: ThemeMode;
  graceSec: number;
  cueMode: CueMode;
  keepScreenOn: boolean;
  lastDurationMin: number;
  focusModeEnabled: boolean;
  focusModeDnd: boolean;
  autoCheckUpdates: boolean;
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
}

export type StatsPeriod = "week" | "month" | "year";

export interface StatsQuery {
  rangeStartMs: number;
  rangeEndMs: number;
  bucketStartsMs: number[];
  todayStartMs: number;
  tzOffsetMin: number;
}

export interface TrendBucket {
  bucketStartMs: number;
  plannedFocusSec: number;
  overtimeSec: number;
  sessionCount: number;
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

export interface StatsPayload {
  hasAnySessions: boolean;
  totalFocusSec: number;
  totalOvertimeSec: number;
  sessionCount: number;
  activeDaysInRange: number;
  trendBuckets: TrendBucket[];
  tagStats: TagStatItem[];
  hourlyBuckets: HourlyBucket[];
  statusBreakdown: StatusBreakdown;
  streak: StreakSummary;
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
