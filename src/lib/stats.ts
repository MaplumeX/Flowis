import type { StatsPeriod, StatsQuery } from "../types/focus";

const WEEKDAY_SHORT_ZH = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

export interface StatsPeriodSpec {
  period: StatsPeriod;
  offset: number;
  label: string;
  bucketLabels: string[];
  totalDays: number;
  elapsedDays: number;
  isCurrent: boolean;
  query: StatsQuery;
}

export function getLocalMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function buildStatsPeriod(
  period: StatsPeriod,
  offset: number,
  now: Date = new Date()
): StatsPeriodSpec {
  const safeOffset = Math.min(0, Math.trunc(offset));
  const todayStart = getLocalMidnight(now);
  const todayStartMs = todayStart.getTime();
  // Negate JS getTimezoneOffset() so UTC+8 becomes +480 to match Rust get_stats expectations.
  // See ADR 2026-12-19-focus-statistics-view.
  const tzOffsetMin = -now.getTimezoneOffset();
  const isCurrent = safeOffset === 0;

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
    const label = isCurrent
      ? `本周 · ${formatMonthDay(rangeStart)}–${formatMonthDay(endDisplay)}`
      : `${formatMonthDay(rangeStart)} – ${formatMonthDay(endDisplay)}`;
    const elapsedDays = isCurrent ? diffToMonday + 1 : 7;

    return {
      period,
      offset: safeOffset,
      label,
      bucketLabels: [...WEEKDAY_SHORT_ZH],
      totalDays: 7,
      elapsedDays,
      isCurrent,
      query: {
        rangeStartMs: rangeStart.getTime(),
        rangeEndMs: rangeEnd.getTime(),
        bucketStartsMs,
        todayStartMs,
        tzOffsetMin,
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

    return {
      period,
      offset: safeOffset,
      label,
      bucketLabels,
      totalDays: daysInMonth,
      elapsedDays,
      isCurrent,
      query: {
        rangeStartMs: rangeStart.getTime(),
        rangeEndMs: rangeEnd.getTime(),
        bucketStartsMs,
        todayStartMs,
        tzOffsetMin,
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
    (rangeEnd.getTime() - rangeStart.getTime()) / 86_400_000
  );
  const elapsedDays = isCurrent
    ? Math.max(
        1,
        Math.round((todayStartMs - rangeStart.getTime()) / 86_400_000) + 1
      )
    : totalDays;

  return {
    period,
    offset: safeOffset,
    label: `${year}年`,
    bucketLabels,
    totalDays,
    elapsedDays,
    isCurrent,
    query: {
      rangeStartMs: rangeStart.getTime(),
      rangeEndMs: rangeEnd.getTime(),
      bucketStartsMs,
      todayStartMs,
      tzOffsetMin,
    },
  };
}

function formatMonthDay(d: Date): string {
  return `${d.getMonth() + 1}/${d.getDate()}`;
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
