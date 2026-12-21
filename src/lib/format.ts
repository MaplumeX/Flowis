import type { FocusSession, HistoryDatePreset } from "../types/focus";

// Switches from MM:SS to H:MM:SS at >= 100m; keeping MM:SS past 99:59 overflows 400px viewports.
// See ADR 2026-12-18-flowis-design-system.
export function formatTimerDigits(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe >= 6000) {
    const hours = Math.floor(safe / 3600);
    const minutes = Math.floor((safe % 3600) / 60);
    const seconds = safe % 60;
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function formatDurationZh(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe < 60) {
    return `${safe} 秒`;
  }
  const totalMinutes = Math.round(safe / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) {
    return `${minutes} 分钟`;
  }
  if (minutes === 0) {
    return `${hours} 小时`;
  }
  return `${hours} 小时 ${minutes} 分钟`;
}

export function formatCompactDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe === 0) return "0m";
  if (safe < 60) return `${safe}s`;
  const totalMinutes = Math.floor(safe / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function formatGraceRemaining(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe < 60) {
    return `${safe}s`;
  }
  return formatTimerDigits(safe);
}

export function formatClockTime(epochMs: number): string {
  const d = new Date(epochMs);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function formatTimeRange(startMs: number, endMs: number): string {
  return `${formatClockTime(startMs)} – ${formatClockTime(endMs)}`;
}

export function getLocalDayAndWeekBounds(now: Date = new Date()): {
  todayStartMs: number;
  weekStartMs: number;
} {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayOfWeek = todayStart.getDay(); // 0 = Sun, 1 = Mon ...
  const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const weekStart = new Date(
    todayStart.getFullYear(),
    todayStart.getMonth(),
    todayStart.getDate() - diffToMonday
  );
  return {
    todayStartMs: todayStart.getTime(),
    weekStartMs: weekStart.getTime(),
  };
}

export interface SessionDateGroup {
  dateKey: string;
  label: string;
  totalSec: number;
  totalOvertimeSec: number;
  sessions: FocusSession[];
}

const WEEKDAY_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function groupSessionsByDate(
  sessions: FocusSession[],
  now: Date = new Date()
): SessionDateGroup[] {
  const todayKey = toDateKey(now);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterdayKey = toDateKey(yesterday);

  const map = new Map<string, SessionDateGroup>();
  for (const s of sessions) {
    const d = new Date(s.startedAtMs);
    const key = toDateKey(d);
    let group = map.get(key);
    if (!group) {
      let label: string;
      if (key === todayKey) {
        label = "今天";
      } else if (key === yesterdayKey) {
        label = "昨天";
      } else {
        label = `${d.getMonth() + 1}月${d.getDate()}日 ${WEEKDAY_ZH[d.getDay()]}`;
      }
      group = {
        dateKey: key,
        label,
        totalSec: 0,
        totalOvertimeSec: 0,
        sessions: [],
      };
      map.set(key, group);
    }
    group.sessions.push(s);
    group.totalSec += s.actualFocusSec;
    group.totalOvertimeSec += s.overtimeSec;
  }
  return Array.from(map.values());
}

function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function toLocalDateInputValue(epochMs: number): string {
  return toDateKey(new Date(epochMs));
}

export function toLocalTimeInputValue(epochMs: number): string {
  return formatClockTime(epochMs);
}

export function parseLocalDateTimeMs(
  dateValue: string,
  timeValue: string
): number | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue.trim());
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(timeValue.trim());
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }

  const d = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d.getTime();
}

export function toLocalMonthInputValue(epochMs: number): string {
  const d = new Date(epochMs);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function getHistoryDateRangeBounds(
  preset: HistoryDatePreset,
  monthValue: string,
  now: Date = new Date()
): { rangeStartMs: number | null; rangeEndMs: number | null } {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrowStart = new Date(
    todayStart.getFullYear(),
    todayStart.getMonth(),
    todayStart.getDate() + 1
  );

  if (preset === "today") {
    return {
      rangeStartMs: todayStart.getTime(),
      rangeEndMs: tomorrowStart.getTime(),
    };
  }
  if (preset === "last_7d") {
    const start = new Date(
      todayStart.getFullYear(),
      todayStart.getMonth(),
      todayStart.getDate() - 6
    );
    return {
      rangeStartMs: start.getTime(),
      rangeEndMs: tomorrowStart.getTime(),
    };
  }
  if (preset === "last_30d") {
    const start = new Date(
      todayStart.getFullYear(),
      todayStart.getMonth(),
      todayStart.getDate() - 29
    );
    return {
      rangeStartMs: start.getTime(),
      rangeEndMs: tomorrowStart.getTime(),
    };
  }
  if (preset === "month") {
    const m = /^(\d{4})-(\d{2})$/.exec(monthValue.trim());
    if (m) {
      const year = Number(m[1]);
      const month = Number(m[2]);
      if (month >= 1 && month <= 12) {
        const start = new Date(year, month - 1, 1);
        const end = new Date(year, month, 1);
        return { rangeStartMs: start.getTime(), rangeEndMs: end.getTime() };
      }
    }
  }
  return { rangeStartMs: null, rangeEndMs: null };
}

export function getHistoryDatePresetLabel(
  preset: HistoryDatePreset,
  monthValue: string
): string {
  switch (preset) {
    case "today":
      return "今天";
    case "last_7d":
      return "近 7 天";
    case "last_30d":
      return "近 30 天";
    case "month": {
      const m = /^(\d{4})-(\d{2})$/.exec(monthValue.trim());
      if (m) {
        return `${m[1]}年${Number(m[2])}月`;
      }
      return "指定月份";
    }
    default:
      return "全部时间";
  }
}
