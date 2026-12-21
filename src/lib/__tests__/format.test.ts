import { describe, expect, it } from "vitest";
import {
  formatCompactDuration,
  formatDurationZh,
  formatGraceRemaining,
  formatTimerDigits,
  getHistoryDatePresetLabel,
  getHistoryDateRangeBounds,
  getLocalDayAndWeekBounds,
  groupSessionsByDate,
  parseLocalDateTimeMs,
  toLocalDateInputValue,
  toLocalMonthInputValue,
  toLocalTimeInputValue,
} from "../format";
import type { FocusSession } from "../../types/focus";

describe("format utilities", () => {
  it("formats MM:SS up to 99:59 and switches to H:MM:SS at >= 100 minutes", () => {
    expect(formatTimerDigits(0)).toBe("00:00");
    expect(formatTimerDigits(65)).toBe("01:05");
    expect(formatTimerDigits(25 * 60)).toBe("25:00");
    expect(formatTimerDigits(99 * 60 + 59)).toBe("99:59");
    expect(formatTimerDigits(100 * 60)).toBe("1:40:00");
    expect(formatTimerDigits(120 * 60)).toBe("2:00:00");
  });

  it("formats compact and Chinese durations cleanly", () => {
    expect(formatCompactDuration(0)).toBe("0m");
    expect(formatCompactDuration(42)).toBe("42s");
    expect(formatCompactDuration(1500)).toBe("25m");
    expect(formatCompactDuration(5400)).toBe("1h 30m");

    expect(formatDurationZh(45)).toBe("45 秒");
    expect(formatDurationZh(1500)).toBe("25 分钟");
    expect(formatDurationZh(3600)).toBe("1 小时");
    expect(formatDurationZh(5400)).toBe("1 小时 30 分钟");
  });

  it("formats grace remaining seconds concisely and clamps negatives", () => {
    expect(formatGraceRemaining(-5)).toBe("0s");
    expect(formatGraceRemaining(0)).toBe("0s");
    expect(formatGraceRemaining(23.9)).toBe("23s");
    expect(formatGraceRemaining(59)).toBe("59s");
    expect(formatGraceRemaining(60)).toBe("01:00");
    expect(formatGraceRemaining(90)).toBe("01:30");
    expect(formatGraceRemaining(3600)).toBe("60:00");
  });

  it("computes local Monday-based week bounds and groups sessions by date", () => {
    const wednesday = new Date(2026, 11, 16, 14, 30, 0); // Wed Dec 16 2026
    const { todayStartMs, weekStartMs } = getLocalDayAndWeekBounds(wednesday);
    expect(new Date(todayStartMs).getDate()).toBe(16);
    expect(new Date(weekStartMs).getDay()).toBe(1); // Monday
    expect(new Date(weekStartMs).getDate()).toBe(14);

    const makeSession = (
      id: string,
      startedAtMs: number,
      sec: number,
      overtimeSec = 0
    ): FocusSession => ({
      id,
      tagId: null,
      tagName: null,
      tagColorKey: null,
      startedAtMs,
      endedAtMs: startedAtMs + sec * 1000,
      plannedSec: sec - overtimeSec,
      actualFocusSec: sec,
      overtimeSec,
      pausedSec: 0,
      status: overtimeSec > 0 ? "overtime" : "completed",
      note: null,
      interruptReasonId: null,
      interruptReasonName: null,
    });

    const groups = groupSessionsByDate(
      [
        makeSession("a", new Date(2026, 11, 16, 10, 0).getTime(), 1500, 300),
        makeSession("b", new Date(2026, 11, 15, 20, 0).getTime(), 1800),
        makeSession("c", new Date(2026, 11, 10, 9, 0).getTime(), 1200),
      ],
      wednesday
    );

    expect(groups).toHaveLength(3);
    expect(groups[0].label).toBe("今天");
    expect(groups[0].totalSec).toBe(1500);
    expect(groups[0].totalOvertimeSec).toBe(300);
    expect(groups[1].label).toBe("昨天");
    expect(groups[1].totalOvertimeSec).toBe(0);
    expect(groups[2].label).toContain("12月10日");
  });

  it("formats and parses local date/time inputs including midnight rollover", () => {
    const afterMidnight = new Date(2026, 11, 19, 0, 10, 0).getTime();
    const rolledBack = afterMidnight - 25 * 60_000;

    expect(toLocalDateInputValue(rolledBack)).toBe("2026-12-18");
    expect(toLocalTimeInputValue(rolledBack)).toBe("23:45");
    expect(parseLocalDateTimeMs("2026-12-18", "23:45")).toBe(rolledBack);

    expect(parseLocalDateTimeMs("2026-02-30", "10:00")).toBeNull();
    expect(parseLocalDateTimeMs("2026-12-19", "25:00")).toBeNull();
    expect(parseLocalDateTimeMs("", "10:00")).toBeNull();
  });

  it("computes local history date-range presets and labels accurately", () => {
    const now = new Date(2026, 11, 19, 15, 0, 0); // Dec 19, 2026
    expect(getHistoryDateRangeBounds("all", "2026-12", now)).toEqual({
      rangeStartMs: null,
      rangeEndMs: null,
    });
    expect(getHistoryDateRangeBounds("today", "2026-12", now)).toEqual({
      rangeStartMs: new Date(2026, 11, 19).getTime(),
      rangeEndMs: new Date(2026, 11, 20).getTime(),
    });
    expect(getHistoryDateRangeBounds("last_7d", "2026-12", now)).toEqual({
      rangeStartMs: new Date(2026, 11, 13).getTime(),
      rangeEndMs: new Date(2026, 11, 20).getTime(),
    });
    expect(getHistoryDateRangeBounds("last_30d", "2026-12", now)).toEqual({
      rangeStartMs: new Date(2026, 10, 20).getTime(),
      rangeEndMs: new Date(2026, 11, 20).getTime(),
    });
    expect(getHistoryDateRangeBounds("month", "2026-11", now)).toEqual({
      rangeStartMs: new Date(2026, 10, 1).getTime(),
      rangeEndMs: new Date(2026, 11, 1).getTime(),
    });
    expect(toLocalMonthInputValue(now.getTime())).toBe("2026-12");
    expect(getHistoryDatePresetLabel("month", "2026-03")).toBe("2026年3月");
  });
});
