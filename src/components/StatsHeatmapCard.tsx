import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useIsWideViewport } from "../hooks/useIsWideViewport";
import { formatCompactDuration } from "../lib/format";
import {
  computeHeatmapLevel,
  formatHeatmapDayLabel,
  formatHeatmapRangeLabel,
  type StatsHeatmapSpec,
} from "../lib/stats";
import type { HeatmapDay, HistoryCustomDateRange } from "../types/focus";

const DAY_MS = 86_400_000;
const MOBILE_ROLLING_WEEKS = 18;
const HEAT_COLOR_VARS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "var(--heat-0)",
  1: "var(--heat-1)",
  2: "var(--heat-2)",
  3: "var(--heat-3)",
  4: "var(--heat-4)",
};

const WEEKDAY_ROW_LABELS: ReadonlyArray<{ row: number; label: string }> = [
  { row: 0, label: "一" },
  { row: 2, label: "三" },
  { row: 4, label: "五" },
  { row: 6, label: "日" },
];

interface StatsHeatmapCardProps {
  heatmapSpec: StatsHeatmapSpec;
  days: HeatmapDay[];
  todayStartMs: number;
  loading: boolean;
  activeMatterName?: string | null;
  onSelectDay: (range: HistoryCustomDateRange) => void;
}

interface GridCell {
  dayStartMs: number;
  focusSec: number;
  sessionCount: number;
  level: 0 | 1 | 2 | 3 | 4;
  outOfBounds: boolean;
  isToday: boolean;
}

export function StatsHeatmapCard({
  heatmapSpec,
  days,
  todayStartMs,
  loading,
  activeMatterName,
  onSelectDay,
}: StatsHeatmapCardProps) {
  const isWide = useIsWideViewport();
  const [selectedDayMs, setSelectedDayMs] = useState<number | null>(null);
  const [hoveredDayMs, setHoveredDayMs] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Clear selection when switching heatmap range or matter filter
  useEffect(() => {
    setSelectedDayMs(null);
    setHoveredDayMs(null);
  }, [heatmapSpec.startMs, heatmapSpec.endMs, activeMatterName]);

  const dayMap = useMemo(() => {
    const map = new Map<number, HeatmapDay>();
    for (const d of days) {
      map.set(d.dayStartMs, d);
    }
    return map;
  }, [days]);

  const isMobileYearScroll = !isWide && heatmapSpec.yearFilter !== null;
  const visibleWeekCount =
    !isWide && heatmapSpec.yearFilter === null
      ? Math.min(MOBILE_ROLLING_WEEKS, heatmapSpec.weekCount)
      : heatmapSpec.weekCount;

  const visibleStartMs = useMemo(() => {
    const skippedWeeks = heatmapSpec.weekCount - visibleWeekCount;
    return heatmapSpec.startMs + skippedWeeks * 7 * DAY_MS;
  }, [heatmapSpec.startMs, heatmapSpec.weekCount, visibleWeekCount]);

  // Auto-scroll mobile full-year heatmap to the current/latest area on mount/year change
  useEffect(() => {
    if (!isMobileYearScroll || !scrollRef.current) return;
    scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
  }, [isMobileYearScroll, heatmapSpec.startMs]);

  const { columns, monthHeaders, activeCountInWindow } = useMemo(() => {
    const cols: GridCell[][] = [];
    const headers: Array<{ weekIdx: number; label: string }> = [];
    let activeDaysCount = 0;
    let lastLabeledMonth = -1;
    let lastLabelCol = -4;

    for (let w = 0; w < visibleWeekCount; w += 1) {
      const weekStart = visibleStartMs + w * 7 * DAY_MS;
      const weekCells: GridCell[] = [];

      let monthCandidate: number | null = null;
      for (let r = 0; r < 7; r += 1) {
        const dayStartMs = weekStart + r * DAY_MS;
        const date = new Date(dayStartMs);
        const isFuture = dayStartMs > todayStartMs;
        const outsideYear =
          heatmapSpec.yearFilter !== null &&
          date.getFullYear() !== heatmapSpec.yearFilter;
        const outOfBounds = isFuture || outsideYear;

        const stat = outOfBounds ? undefined : dayMap.get(dayStartMs);
        const focusSec = stat?.focusSec ?? 0;
        const sessionCount = stat?.sessionCount ?? 0;
        if (!outOfBounds && sessionCount > 0) {
          activeDaysCount += 1;
        }
        if (
          monthCandidate === null &&
          !outsideYear &&
          date.getDate() <= 7
        ) {
          monthCandidate = date.getMonth() + 1;
        }

        weekCells.push({
          dayStartMs,
          focusSec,
          sessionCount,
          level: outOfBounds ? 0 : computeHeatmapLevel(focusSec),
          outOfBounds,
          isToday: dayStartMs === todayStartMs,
        });
      }

      if (
        monthCandidate !== null &&
        monthCandidate !== lastLabeledMonth &&
        w - lastLabelCol >= 3
      ) {
        headers.push({ weekIdx: w, label: `${monthCandidate}月` });
        lastLabeledMonth = monthCandidate;
        lastLabelCol = w;
      }

      cols.push(weekCells);
    }

    return {
      columns: cols,
      monthHeaders: headers,
      activeCountInWindow: activeDaysCount,
    };
  }, [
    dayMap,
    heatmapSpec.yearFilter,
    todayStartMs,
    visibleStartMs,
    visibleWeekCount,
  ]);

  if (loading) {
    return (
      <section
        className="surface-card p-5"
        aria-busy="true"
        aria-label="加载专注热力图"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="h-4 w-32 animate-pulse rounded-md bg-surface-sunken" />
          <div className="h-3.5 w-24 animate-pulse rounded-md bg-surface-sunken" />
        </div>
        <div className="mt-4 h-[108px] w-full animate-pulse rounded-md bg-surface-sunken" />
      </section>
    );
  }

  const activeDayMs = selectedDayMs ?? hoveredDayMs;
  const activeDayStat =
    activeDayMs !== null ? dayMap.get(activeDayMs) ?? null : null;

  const subtitle =
    heatmapSpec.yearFilter !== null
      ? `${heatmapSpec.yearFilter}年`
      : isWide
        ? "近 52 周"
        : `近 ${visibleWeekCount} 周`;

  return (
    <section aria-label="专注热力图" className="surface-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="text-sm font-semibold text-text">
            {activeMatterName ? `${activeMatterName} · 专注热力图` : "专注热力图"}
          </h2>
          <span className="tabular-digits text-xs text-text-muted">
            {subtitle} · 活跃 {activeCountInWindow} 天
          </span>
        </div>

        <div
          className="flex items-center gap-1 text-[11px] text-text-muted"
          aria-hidden="true"
        >
          <span>少</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className="h-2.5 w-2.5 rounded-[2px]"
              style={{ backgroundColor: HEAT_COLOR_VARS[lvl] }}
            />
          ))}
          <span>多</span>
        </div>
      </div>

      {/* Responsive grid: 18w fluid on mobile rolling, horizontal scroll on mobile year, full 52w fluid on desktop */}
      <div
        ref={scrollRef}
        className={`mt-3.5 ${
          isMobileYearScroll ? "overflow-x-auto pb-1 no-scrollbar" : ""
        }`}
      >
        <div
          className={`flex items-start gap-1.5 ${
            isMobileYearScroll ? "min-w-[660px]" : "w-full"
          }`}
        >
          {/* Weekday axis labels */}
          <div
            className="grid shrink-0 grid-rows-7 gap-[3px] pt-4 text-[10px] leading-none text-text-muted"
            aria-hidden="true"
          >
            {Array.from({ length: 7 }, (_, row) => {
              const found = WEEKDAY_ROW_LABELS.find((item) => item.row === row);
              return (
                <span
                  key={row}
                  className="flex h-[11px] items-center justify-end pr-0.5 md:h-[12px]"
                >
                  {found?.label ?? ""}
                </span>
              );
            })}
          </div>

          {/* Month header + 7-row day cells */}
          <div className="min-w-0 flex-1">
            <div
              className="relative mb-1 h-3 text-[10px] leading-none text-text-muted"
              aria-hidden="true"
            >
              {monthHeaders.map((hdr) => (
                <span
                  key={`${hdr.weekIdx}-${hdr.label}`}
                  className="absolute top-0 whitespace-nowrap"
                  style={{
                    left: `${(hdr.weekIdx / visibleWeekCount) * 100}%`,
                  }}
                >
                  {hdr.label}
                </span>
              ))}
            </div>

            <div
              role="grid"
              aria-label={`${subtitle}每日专注强度网格`}
              className="grid gap-[3px]"
              style={{
                gridTemplateColumns: `repeat(${visibleWeekCount}, minmax(0, 1fr))`,
              }}
            >
              {columns.map((week, wIdx) => (
                <div key={wIdx} role="row" className="grid grid-rows-7 gap-[3px]">
                  {week.map((cell) => {
                    if (cell.outOfBounds) {
                      return (
                        <span
                          key={cell.dayStartMs}
                          aria-hidden="true"
                          className="h-[11px] w-full rounded-[2px] opacity-0 md:h-[12px]"
                        />
                      );
                    }
                    const isSelected = selectedDayMs === cell.dayStartMs;
                    const dayLabel = formatHeatmapDayLabel(cell.dayStartMs);
                    const cellAria =
                      cell.sessionCount > 0
                        ? `${dayLabel}，专注 ${formatCompactDuration(cell.focusSec)}，${cell.sessionCount} 次`
                        : `${dayLabel}，无专注记录`;

                    return (
                      <button
                        key={cell.dayStartMs}
                        type="button"
                        aria-label={cellAria}
                        aria-pressed={isSelected}
                        onMouseEnter={() => setHoveredDayMs(cell.dayStartMs)}
                        onMouseLeave={() =>
                          setHoveredDayMs((prev) =>
                            prev === cell.dayStartMs ? null : prev
                          )
                        }
                        onClick={() =>
                          setSelectedDayMs((prev) =>
                            prev === cell.dayStartMs ? null : cell.dayStartMs
                          )
                        }
                        className={`h-[11px] w-full rounded-[2px] transition-transform duration-150 md:h-[12px] ${
                          isSelected
                            ? "ring-2 ring-text ring-offset-1 ring-offset-surface-raised"
                            : cell.isToday
                              ? "ring-1 ring-text-muted/70"
                              : ""
                        }`}
                        style={{ backgroundColor: HEAT_COLOR_VARS[cell.level] }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Fixed-height inline detail strip prevents layout jump on hover/click */}
      <div className="mt-3 flex min-h-[32px] flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
        {activeDayMs !== null ? (
          <>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="font-medium text-text">
                {formatHeatmapDayLabel(activeDayMs)}
              </span>
              {activeDayStat && activeDayStat.sessionCount > 0 ? (
                <span className="tabular-digits text-text-secondary">
                  {formatCompactDuration(activeDayStat.focusSec)} ·{" "}
                  {activeDayStat.sessionCount} 次
                </span>
              ) : (
                <span className="text-text-muted">无专注记录</span>
              )}
            </div>

            {activeDayStat && activeDayStat.sessionCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  onSelectDay({
                    startMs: activeDayMs,
                    endMs: activeDayMs + DAY_MS,
                    label: formatHeatmapRangeLabel(activeDayMs),
                  })
                }
                className="inline-flex min-h-[32px] items-center gap-0.5 rounded-full px-2.5 text-xs font-semibold text-text transition-colors duration-150 hover:bg-surface-sunken md:min-h-[28px] md:rounded-[6px]"
              >
                <span>查看当日记录</span>
                <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              </button>
            )}
          </>
        ) : (
          <span className="text-text-muted">
            点击任意活跃日期可查看当日详情并跳转记录
          </span>
        )}
      </div>
    </section>
  );
}
