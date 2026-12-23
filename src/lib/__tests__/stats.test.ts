import { describe, expect, it } from "vitest";
import {
  buildAllPeriodBucketLabels,
  buildStatsPeriod,
  computeAllPeriodElapsedDays,
  computeAverageSessionSec,
  computeCompletionRate,
  computeDailyAverageSec,
  computeHeatmapLevel,
  computePeriodDelta,
  formatAllPeriodSpanLabel,
  formatMinutesAxis,
  formatPercent,
} from "../stats";

describe("stats period helpers", () => {
  it("builds Monday-start natural weeks with same-elapsed previous comparison and rolling 52w heatmap", () => {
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
    expect(new Date(current.query.rangeStartMs!).getDay()).toBe(1); // Monday
    expect(current.heatmap.weekCount).toBe(52);
    expect(new Date(current.heatmap.startMs).getDay()).toBe(1);

    // Same-elapsed previous week is 6 days long (Mon..Sat of prior week)
    expect(
      (current.query.prevRangeEndMs! - current.query.prevRangeStartMs!) /
        86_400_000
    ).toBe(6);

    const prev = buildStatsPeriod("week", -1, now);
    expect(prev.isCurrent).toBe(false);
    expect(prev.elapsedDays).toBe(7);
    expect(prev.query.rangeEndMs).toBe(current.query.rangeStartMs);
    expect(
      (prev.query.prevRangeEndMs! - prev.query.prevRangeStartMs!) / 86_400_000
    ).toBe(7);
  });

  it("builds natural month, year, and all-time period specs accurately", () => {
    const now = new Date(2026, 11, 19, 9, 0, 0);
    const month = buildStatsPeriod("month", 0, now);
    expect(month.label).toBe("2026年12月");
    expect(month.totalDays).toBe(31);
    expect(month.elapsedDays).toBe(19);
    expect(month.query.bucketStartsMs).toHaveLength(31);
    expect(month.drilldownRange?.label).toBe("2026年12月");

    const prevMonth = buildStatsPeriod("month", -1, now);
    expect(prevMonth.label).toBe("2026年11月");
    expect(prevMonth.totalDays).toBe(30);
    expect(prevMonth.elapsedDays).toBe(30);

    const year = buildStatsPeriod("year", 0, now);
    expect(year.label).toBe("2026年");
    expect(year.totalDays).toBe(365);
    expect(year.query.bucketStartsMs).toHaveLength(12);
    expect(year.elapsedDays).toBe(353);
    expect(year.heatmap.yearFilter).toBe(2026);
    expect(year.heatmap.weekCount).toBeGreaterThanOrEqual(52);

    const all = buildStatsPeriod("all", -3, now, "tag-reading");
    expect(all.offset).toBe(0);
    expect(all.query.rangeStartMs).toBeNull();
    expect(all.query.rangeEndMs).toBeNull();
    expect(all.query.prevRangeStartMs).toBeNull();
    expect(all.query.tagId).toBe("tag-reading");
    expect(all.drilldownRange).toBeNull();
    expect(all.heatmap.weekCount).toBe(52);
  });

  it("computes period deltas, completion rate, heatmap levels, and all-period labels", () => {
    expect(computePeriodDelta(3600, null, true)).toEqual({
      kind: "none",
      label: "",
    });
    expect(computePeriodDelta(3600, 0, true)).toEqual({
      kind: "new",
      label: "较上期同期新增",
    });
    expect(computePeriodDelta(0, 0, false)).toEqual({
      kind: "none",
      label: "",
    });
    expect(computePeriodDelta(4500, 3000, true)).toEqual({
      kind: "up",
      label: "较上期同期 +50%",
    });
    expect(computePeriodDelta(1500, 3000, false)).toEqual({
      kind: "down",
      label: "较上期 -50%",
    });
    expect(computePeriodDelta(3000, 3005, false)).toEqual({
      kind: "flat",
      label: "较上期持平",
    });

    expect(
      computeCompletionRate({
        completedCount: 3,
        completedFocusSec: 4500,
        overtimeCount: 1,
        overtimeFocusSec: 2100,
        earlyEndedCount: 1,
        earlyEndedFocusSec: 900,
      })
    ).toEqual({
      completedTotal: 4,
      totalCount: 5,
      percentLabel: "80%",
    });

    expect(computeHeatmapLevel(0)).toBe(0);
    expect(computeHeatmapLevel(900)).toBe(1);
    expect(computeHeatmapLevel(1800)).toBe(2);
    expect(computeHeatmapLevel(3600)).toBe(3);
    expect(computeHeatmapLevel(7200)).toBe(4);

    const decStart = new Date(2026, 11, 1).getTime();
    const janStart = new Date(2027, 0, 1).getTime();
    expect(formatAllPeriodSpanLabel(decStart)).toBe("2026年12月 至今");
    expect(
      computeAllPeriodElapsedDays(decStart, new Date(2026, 11, 19).getTime())
    ).toBe(19);
    expect(
      buildAllPeriodBucketLabels(
        [
          {
            bucketStartMs: decStart,
            bucketEndMs: janStart,
            plannedFocusSec: 1500,
            overtimeSec: 0,
            sessionCount: 1,
            tagSegments: [],
          },
          {
            bucketStartMs: janStart,
            bucketEndMs: new Date(2027, 1, 1).getTime(),
            plannedFocusSec: 1500,
            overtimeSec: 0,
            sessionCount: 1,
            tagSegments: [],
          },
        ],
        "month"
      )
    ).toEqual(["26/12月", "27/1月"]);
  });

  it("formats axis ticks, percentages, daily and session averages safely", () => {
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
    expect(computeAverageSessionSec(5400, 3)).toBe(1800);
    expect(computeAverageSessionSec(0, 0)).toBe(0);
  });
});
