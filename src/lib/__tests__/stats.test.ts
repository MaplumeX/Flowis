import { describe, expect, it } from "vitest";
import {
  buildStatsPeriod,
  computeDailyAverageSec,
  formatMinutesAxis,
  formatPercent,
} from "../stats";

describe("stats period helpers", () => {
  it("builds Monday-start natural weeks and prevents future offsets", () => {
    // 2026-12-19 is Saturday
    const now = new Date(2026, 11, 19, 14, 30, 0);
    const current = buildStatsPeriod("week", 2, now);

    expect(current.offset).toBe(0);
    expect(current.isCurrent).toBe(true);
    expect(current.totalDays).toBe(7);
    expect(current.elapsedDays).toBe(6); // Mon..Sat
    expect(current.bucketLabels).toEqual([
      "周一",
      "周二",
      "周三",
      "周四",
      "周五",
      "周六",
      "周日",
    ]);
    expect(current.query.bucketStartsMs).toHaveLength(7);
    expect(new Date(current.query.rangeStartMs).getDay()).toBe(1); // Monday

    const prev = buildStatsPeriod("week", -1, now);
    expect(prev.isCurrent).toBe(false);
    expect(prev.elapsedDays).toBe(7);
    expect(prev.query.rangeEndMs).toBe(current.query.rangeStartMs);
  });

  it("builds natural month and year buckets with accurate elapsed days", () => {
    const now = new Date(2026, 11, 19, 9, 0, 0);
    const month = buildStatsPeriod("month", 0, now);
    expect(month.label).toBe("2026年12月");
    expect(month.totalDays).toBe(31);
    expect(month.elapsedDays).toBe(19);
    expect(month.query.bucketStartsMs).toHaveLength(31);

    const prevMonth = buildStatsPeriod("month", -1, now);
    expect(prevMonth.label).toBe("2026年11月");
    expect(prevMonth.totalDays).toBe(30);
    expect(prevMonth.elapsedDays).toBe(30);

    const year = buildStatsPeriod("year", 0, now);
    expect(year.label).toBe("2026年");
    expect(year.totalDays).toBe(365);
    expect(year.query.bucketStartsMs).toHaveLength(12);
    expect(year.elapsedDays).toBe(353);
  });

  it("formats axis ticks, percentages, and daily averages safely", () => {
    expect(formatMinutesAxis(0)).toBe("0");
    expect(formatMinutesAxis(1500)).toBe("25m");
    expect(formatMinutesAxis(3600)).toBe("1h");
    expect(formatMinutesAxis(5400)).toBe("1.5h");

    expect(formatPercent(0, 0)).toBe("0%");
    expect(formatPercent(1, 500)).toBe("<1%");
    expect(formatPercent(1, 4)).toBe("25%");

    expect(computeDailyAverageSec(0, 7)).toBe(0);
    expect(computeDailyAverageSec(3600, 0)).toBe(0);
    expect(computeDailyAverageSec(3600, 3)).toBe(1200);
  });
});
