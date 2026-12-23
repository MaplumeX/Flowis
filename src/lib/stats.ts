import type {
  AllBucketGranularity,
  HistoryCustomDateRange,
  StatsPeriod,
  StatsQuery,
  StatusBreakdown,
  TrendBucket,
} from "../types/focus";

export const WEEKDAY_SHORT_ZH = [
  "周一",
  "周二",
  "周三",
  "周四",
  "周五",
  "周六",
  "周日",
] as const;

const DAY_MS = 86_400_000;

export interface StatsHeatmapSpec {
  startMs: number;
  endMs: number;
  weekCount: number;
  /** Bounds of the target period highlighted inside the heatmap (calendar year for `year` mode). */
  yearFilter: number | null;
  subtitle: string;
}

export interface StatsPeriodSpec {
  period: StatsPeriod;
  offset: number;
  label: string;
  bucketLabels: string[];
  totalDays: number;
  elapsedDays: number;
  isCurrent: boolean;
  heatmap: StatsHeatmapSpec;
  drilldownRange: HistoryCustomDateRange | null;
  query: StatsQuery;
}

export function getLocalMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function getMondayOfWeek(date: Date): Date {
  const midnight = getLocalMidnight(date);
  const dow = midnight.getDay();
  const diff = dow === 0 ? 6 : dow - 1;
  return new Date(
    midnight.getFullYear(),
    midnight.getMonth(),
    midnight.getDate() - diff
  );
}

function buildRollingHeatmapSpec(todayStart: Date): StatsHeatmapSpec {
  const currentWeekMonday = getMondayOfWeek(todayStart);
  const endDate = new Date(
    currentWeekMonday.getFullYear(),
    currentWeekMonday.getMonth(),
    currentWeekMonday.getDate() + 7
  );
  const weekCount = 52;
  const startDate = new Date(
    currentWeekMonday.getFullYear(),
    currentWeekMonday.getMonth(),
    currentWeekMonday.getDate() - (weekCount - 1) * 7
  );
  return {
    startMs: startDate.getTime(),
    endMs: endDate.getTime(),
    weekCount,
    yearFilter: null,
    subtitle: "近 52 周",
  };
}

function buildYearHeatmapSpec(year: number): StatsHeatmapSpec {
  const jan1 = new Date(year, 0, 1);
  const dec31 = new Date(year, 11, 31);
  const startMonday = getMondayOfWeek(jan1);
  const endMonday = getMondayOfWeek(dec31);
  const endDate = new Date(
    endMonday.getFullYear(),
    endMonday.getMonth(),
    endMonday.getDate() + 7
  );
  const weekCount = Math.round(
    (endDate.getTime() - startMonday.getTime()) / (7 * DAY_MS)
  );
  return {
    startMs: startMonday.getTime(),
    endMs: endDate.getTime(),
    weekCount,
    yearFilter: year,
    subtitle: `${year}年`,
  };
}

export function buildStatsPeriod(
  period: StatsPeriod,
  offset: number,
  now: Date = new Date(),
  tagId: string | null = null
): StatsPeriodSpec {
  const safeOffset = period === "all" ? 0 : Math.min(0, Math.trunc(offset));
  const todayStart = getLocalMidnight(now);
  const todayStartMs = todayStart.getTime();
  // Negate JS getTimezoneOffset() so UTC+8 becomes +480 to match Rust get_stats expectations.
  // See ADR 2026-12-19-focus-statistics-view.
  const tzOffsetMin = -now.getTimezoneOffset();
  const isCurrent = safeOffset === 0;

  if (period === "all") {
    const heatmap = buildRollingHeatmapSpec(todayStart);
    return {
      period,
      offset: 0,
      label: "全部记录",
      bucketLabels: [],
      totalDays: 0,
      elapsedDays: 0,
      isCurrent: true,
      heatmap,
      drilldownRange: null,
      query: {
        rangeStartMs: null,
        rangeEndMs: null,
        bucketStartsMs: [],
        todayStartMs,
        tzOffsetMin,
        prevRangeStartMs: null,
        prevRangeEndMs: null,
        heatmapStartMs: heatmap.startMs,
        heatmapEndMs: heatmap.endMs,
        tagId,
      },
    };
  }

  if (period === "week") {
    const dayOfWeek = todayStart.getDay(); // 0 = Sun, 1 = Mon ...
    const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const rangeStart = new Date(
      todayStart.getFullYear(),
      todayStart.getMonth(),
      todayStart.getDate() - diffToMonday + safeOffset * 7
    );
    const rangeEnd = new Date(
      rangeStart.getFullYear(),
      rangeStart.getMonth(),
      rangeStart.getDate() + 7
    );
    const bucketStartsMs: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      bucketStartsMs.push(
        new Date(
          rangeStart.getFullYear(),
          rangeStart.getMonth(),
          rangeStart.getDate() + i
        ).getTime()
      );
    }
    const endDisplay = new Date(
      rangeStart.getFullYear(),
      rangeStart.getMonth(),
      rangeStart.getDate() + 6
    );
    const rangeShort = `${formatMonthDay(rangeStart)}–${formatMonthDay(endDisplay)}`;
    const label = isCurrent ? `本周 · ${rangeShort}` : `${formatMonthDay(rangeStart)} – ${formatMonthDay(endDisplay)}`;
    const elapsedDays = isCurrent ? diffToMonday + 1 : 7;

    // Compare active current week against the same elapsed weekday window in the previous week.
    // See ADR 2026-12-23-enhanced-focus-statistics.
    const prevStart = new Date(
      rangeStart.getFullYear(),
      rangeStart.getMonth(),
      rangeStart.getDate() - 7
    );
    const prevEnd = new Date(
      prevStart.getFullYear(),
      prevStart.getMonth(),
      prevStart.getDate() + elapsedDays
    );
    const heatmap = buildRollingHeatmapSpec(todayStart);

    return {
      period,
      offset: safeOffset,
      label,
      bucketLabels: [...WEEKDAY_SHORT_ZH],
      totalDays: 7,
      elapsedDays,
      isCurrent,
      heatmap,
      drilldownRange: {
        startMs: rangeStart.getTime(),
        endMs: rangeEnd.getTime(),
        label: isCurrent ? `本周 ${rangeShort}` : rangeShort,
      },
      query: {
        rangeStartMs: rangeStart.getTime(),
        rangeEndMs: rangeEnd.getTime(),
        bucketStartsMs,
        todayStartMs,
        tzOffsetMin,
        prevRangeStartMs: prevStart.getTime(),
        prevRangeEndMs: prevEnd.getTime(),
        heatmapStartMs: heatmap.startMs,
        heatmapEndMs: heatmap.endMs,
        tagId,
      },
    };
  }

  if (period === "month") {
    const rangeStart = new Date(
      todayStart.getFullYear(),
      todayStart.getMonth() + safeOffset,
      1
    );
    const rangeEnd = new Date(
      rangeStart.getFullYear(),
      rangeStart.getMonth() + 1,
      1
    );
    const daysInMonth = new Date(
      rangeStart.getFullYear(),
      rangeStart.getMonth() + 1,
      0
    ).getDate();
    const bucketStartsMs: number[] = [];
    const bucketLabels: string[] = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
      bucketStartsMs.push(
        new Date(rangeStart.getFullYear(), rangeStart.getMonth(), day).getTime()
      );
      bucketLabels.push(String(day));
    }
    const label = `${rangeStart.getFullYear()}年${rangeStart.getMonth() + 1}月`;
    const elapsedDays = isCurrent ? todayStart.getDate() : daysInMonth;

    const prevStart = new Date(
      rangeStart.getFullYear(),
      rangeStart.getMonth() - 1,
      1
    );
    const prevDaysInMonth = new Date(
      prevStart.getFullYear(),
      prevStart.getMonth() + 1,
      0
    ).getDate();
    const prevElapsed = isCurrent
      ? Math.min(elapsedDays, prevDaysInMonth)
      : prevDaysInMonth;
    const prevEnd = new Date(
      prevStart.getFullYear(),
      prevStart.getMonth(),
      1 + prevElapsed
    );
    const heatmap = buildRollingHeatmapSpec(todayStart);

    return {
      period,
      offset: safeOffset,
      label,
      bucketLabels,
      totalDays: daysInMonth,
      elapsedDays,
      isCurrent,
      heatmap,
      drilldownRange: {
        startMs: rangeStart.getTime(),
        endMs: rangeEnd.getTime(),
        label,
      },
      query: {
        rangeStartMs: rangeStart.getTime(),
        rangeEndMs: rangeEnd.getTime(),
        bucketStartsMs,
        todayStartMs,
        tzOffsetMin,
        prevRangeStartMs: prevStart.getTime(),
        prevRangeEndMs: prevEnd.getTime(),
        heatmapStartMs: heatmap.startMs,
        heatmapEndMs: heatmap.endMs,
        tagId,
      },
    };
  }

  // period === "year"
  const year = todayStart.getFullYear() + safeOffset;
  const rangeStart = new Date(year, 0, 1);
  const rangeEnd = new Date(year + 1, 0, 1);
  const bucketStartsMs: number[] = [];
  const bucketLabels: string[] = [];
  for (let m = 0; m < 12; m += 1) {
    bucketStartsMs.push(new Date(year, m, 1).getTime());
    bucketLabels.push(`${m + 1}月`);
  }
  const totalDays = Math.round(
    (rangeEnd.getTime() - rangeStart.getTime()) / DAY_MS
  );
  const elapsedDays = isCurrent
    ? Math.max(
        1,
        Math.round((todayStartMs - rangeStart.getTime()) / DAY_MS) + 1
      )
    : totalDays;

  const prevStart = new Date(year - 1, 0, 1);
  const prevTotalDays = Math.round(
    (rangeStart.getTime() - prevStart.getTime()) / DAY_MS
  );
  const prevElapsed = isCurrent
    ? Math.min(elapsedDays, prevTotalDays)
    : prevTotalDays;
  const prevEnd = new Date(year - 1, 0, 1 + prevElapsed);
  const heatmap = buildYearHeatmapSpec(year);
  const label = `${year}年`;

  return {
    period,
    offset: safeOffset,
    label,
    bucketLabels,
    totalDays,
    elapsedDays,
    isCurrent,
    heatmap,
    drilldownRange: {
      startMs: rangeStart.getTime(),
      endMs: rangeEnd.getTime(),
      label,
    },
    query: {
      rangeStartMs: rangeStart.getTime(),
      rangeEndMs: rangeEnd.getTime(),
      bucketStartsMs,
      todayStartMs,
      tzOffsetMin,
      prevRangeStartMs: prevStart.getTime(),
      prevRangeEndMs: prevEnd.getTime(),
      heatmapStartMs: heatmap.startMs,
      heatmapEndMs: heatmap.endMs,
      tagId,
    },
  };
}

function formatMonthDay(d: Date): string {
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function formatAllPeriodSpanLabel(
  firstSessionMs: number | null
): string {
  if (firstSessionMs === null) return "全部记录";
  const d = new Date(firstSessionMs);
  return `${d.getFullYear()}年${d.getMonth() + 1}月 至今`;
}

export function computeAllPeriodElapsedDays(
  firstSessionMs: number | null,
  todayStartMs: number
): number {
  if (firstSessionMs === null) return 0;
  const firstDay = getLocalMidnight(new Date(firstSessionMs)).getTime();
  return Math.max(1, Math.round((todayStartMs - firstDay) / DAY_MS) + 1);
}

export function buildAllPeriodBucketLabels(
  buckets: readonly TrendBucket[],
  granularity: AllBucketGranularity | null
): string[] {
  if (buckets.length === 0) return [];
  if (granularity === "year") {
    return buckets.map((b) => `${new Date(b.bucketStartMs).getFullYear()}年`);
  }
  const years = new Set(
    buckets.map((b) => new Date(b.bucketStartMs).getFullYear())
  );
  const multiYear = years.size > 1;
  return buckets.map((b) => {
    const d = new Date(b.bucketStartMs);
    const m = d.getMonth() + 1;
    if (!multiYear) return `${m}月`;
    const shortYear = String(d.getFullYear()).slice(-2);
    return `${shortYear}/${m}月`;
  });
}

export function formatTrendBucketRangeLabel(
  bucket: TrendBucket,
  period: StatsPeriod,
  allGranularity: AllBucketGranularity | null
): string {
  const start = new Date(bucket.bucketStartMs);
  if (period === "year" || (period === "all" && allGranularity === "month")) {
    return `${start.getFullYear()}年${start.getMonth() + 1}月`;
  }
  if (period === "all" && allGranularity === "year") {
    return `${start.getFullYear()}年`;
  }
  return `${start.getFullYear()}/${start.getMonth() + 1}/${start.getDate()}`;
}

export function formatHeatmapDayLabel(dayStartMs: number): string {
  const d = new Date(dayStartMs);
  const dow = d.getDay();
  const weekday = WEEKDAY_SHORT_ZH[dow === 0 ? 6 : dow - 1];
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 · ${weekday}`;
}

export function formatHeatmapRangeLabel(dayStartMs: number): string {
  const d = new Date(dayStartMs);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

export type PeriodDeltaKind = "up" | "down" | "flat" | "new" | "none";

export interface PeriodDeltaInfo {
  kind: PeriodDeltaKind;
  label: string;
}

export function computePeriodDelta(
  currentSec: number,
  previousSec: number | null,
  isCurrent: boolean
): PeriodDeltaInfo {
  if (previousSec === null) {
    return { kind: "none", label: "" };
  }
  const prefix = isCurrent ? "较上期同期" : "较上期";
  if (previousSec <= 0) {
    if (currentSec <= 0) {
      return { kind: "none", label: "" };
    }
    return { kind: "new", label: `${prefix}新增` };
  }
  const diff = currentSec - previousSec;
  const pct = Math.round((diff / previousSec) * 100);
  if (pct === 0) {
    return { kind: "flat", label: `${prefix}持平` };
  }
  if (pct > 0) {
    return { kind: "up", label: `${prefix} +${pct}%` };
  }
  return { kind: "down", label: `${prefix} ${pct}%` };
}

export function computeCompletionRate(status: StatusBreakdown): {
  completedTotal: number;
  totalCount: number;
  percentLabel: string;
} {
  const completedTotal = status.completedCount + status.overtimeCount;
  const totalCount = completedTotal + status.earlyEndedCount;
  return {
    completedTotal,
    totalCount,
    percentLabel: formatPercent(completedTotal, totalCount),
  };
}

/**
 * Fixed daily focus intensity levels (0..4) keep heatmap shades semantically consistent
 * across periods and matter filters.
 * See ADR 2026-12-23-enhanced-focus-statistics.
 */
export function computeHeatmapLevel(focusSec: number): 0 | 1 | 2 | 3 | 4 {
  if (focusSec <= 0) return 0;
  if (focusSec < 1800) return 1; // < 30m
  if (focusSec < 3600) return 2; // 30m..59m
  if (focusSec < 7200) return 3; // 60m..119m
  return 4; // >= 2h
}

export function formatMinutesAxis(seconds: number): string {
  if (seconds <= 0) return "0";
  const mins = Math.round(seconds / 60);
  if (mins >= 60) {
    const hrs = mins / 60;
    return Number.isInteger(hrs) ? `${hrs}h` : `${hrs.toFixed(1)}h`;
  }
  return `${mins}m`;
}

export function formatPercent(part: number, total: number): string {
  if (total <= 0 || part <= 0) return "0%";
  const pct = (part / total) * 100;
  if (pct > 0 && pct < 1) return "<1%";
  return `${Math.round(pct)}%`;
}

export function computeDailyAverageSec(
  totalFocusSec: number,
  elapsedDays: number
): number {
  if (totalFocusSec <= 0 || elapsedDays <= 0) return 0;
  return Math.round(totalFocusSec / elapsedDays);
}

export function computeAverageSessionSec(
  totalFocusSec: number,
  sessionCount: number
): number {
  if (totalFocusSec <= 0 || sessionCount <= 0) return 0;
  return Math.round(totalFocusSec / sessionCount);
}
