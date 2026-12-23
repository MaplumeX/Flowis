import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ChevronRight } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatCompactDuration } from "../lib/format";
import { SNAPPY_TAP } from "../lib/motion";
import {
  WEEKDAY_SHORT_ZH,
  computeCompletionRate,
  formatMinutesAxis,
  formatPercent,
} from "../lib/stats";
import type {
  HourlyBucket,
  SessionStatus,
  StatusBreakdown,
  WeekdayBucket,
} from "../types/focus";

type RhythmMode = "hourly" | "weekday";

interface StatsTimeAndStatusProps {
  hourlyBuckets: HourlyBucket[];
  weekdayBuckets?: WeekdayBucket[];
  statusBreakdown: StatusBreakdown;
  totalPausedSec?: number;
  totalFocusSec?: number;
  horizontalOnWide?: boolean;
  loading: boolean;
  onSelectStatus?: (status: SessionStatus) => void;
}

interface HourlyDatum {
  hour: number;
  label: string;
  focusMin: number;
  focusSec: number;
  sessionCount: number;
}

interface WeekdayDatum {
  weekday: number;
  label: string;
  focusMin: number;
  focusSec: number;
  sessionCount: number;
}

function HourlyTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: HourlyDatum }>;
}) {
  if (!active || !payload?.length || !payload[0].payload) return null;
  const item = payload[0].payload;
  const rangeLabel = `${String(item.hour).padStart(2, "0")}:00–${String((item.hour + 1) % 24).padStart(2, "0")}:00`;
  return (
    <div
      className="rounded-md border border-border bg-surface-raised px-3 py-2 text-xs"
      style={{ boxShadow: "var(--shadow-md)" }}
    >
      <p className="font-semibold text-text tabular-digits">{rangeLabel}</p>
      <p className="tabular-digits mt-1 text-text-secondary">
        {formatCompactDuration(item.focusSec)} · {item.sessionCount} 次
      </p>
    </div>
  );
}

function WeekdayTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: WeekdayDatum }>;
}) {
  if (!active || !payload?.length || !payload[0].payload) return null;
  const item = payload[0].payload;
  return (
    <div
      className="rounded-md border border-border bg-surface-raised px-3 py-2 text-xs"
      style={{ boxShadow: "var(--shadow-md)" }}
    >
      <p className="font-semibold text-text">{item.label}</p>
      <p className="tabular-digits mt-1 text-text-secondary">
        {formatCompactDuration(item.focusSec)} · {item.sessionCount} 次
      </p>
    </div>
  );
}

const DEFAULT_WEEKDAY_BUCKETS: WeekdayBucket[] = Array.from(
  { length: 7 },
  (_, weekday) => ({ weekday, focusSec: 0, sessionCount: 0 })
);

export function StatsTimeAndStatus({
  hourlyBuckets,
  weekdayBuckets = DEFAULT_WEEKDAY_BUCKETS,
  statusBreakdown,
  totalPausedSec = 0,
  totalFocusSec = 0,
  horizontalOnWide = false,
  loading,
  onSelectStatus,
}: StatsTimeAndStatusProps) {
  const prefersReducedMotion = useReducedMotion();
  const [rhythmMode, setRhythmMode] = useState<RhythmMode>("hourly");

  const hourlyData = useMemo<HourlyDatum[]>(
    () =>
      hourlyBuckets.map((b) => ({
        hour: b.hour,
        label: String(b.hour),
        focusMin: Number((b.focusSec / 60).toFixed(1)),
        focusSec: b.focusSec,
        sessionCount: b.sessionCount,
      })),
    [hourlyBuckets]
  );

  const weekdayData = useMemo<WeekdayDatum[]>(
    () =>
      weekdayBuckets.map((b) => ({
        weekday: b.weekday,
        label: WEEKDAY_SHORT_ZH[b.weekday] ?? String(b.weekday),
        focusMin: Number((b.focusSec / 60).toFixed(1)),
        focusSec: b.focusSec,
        sessionCount: b.sessionCount,
      })),
    [weekdayBuckets]
  );

  const peakHour = useMemo(() => {
    let best: HourlyBucket | null = null;
    for (const b of hourlyBuckets) {
      if (b.focusSec > 0 && (!best || b.focusSec > best.focusSec)) {
        best = b;
      }
    }
    return best;
  }, [hourlyBuckets]);

  const peakWeekday = useMemo(() => {
    let best: WeekdayBucket | null = null;
    for (const b of weekdayBuckets) {
      if (b.focusSec > 0 && (!best || b.focusSec > best.focusSec)) {
        best = b;
      }
    }
    return best;
  }, [weekdayBuckets]);

  if (loading) {
    return (
      <div
        className={
          horizontalOnWide
            ? "grid grid-cols-1 gap-5 min-[960px]:grid-cols-2 min-[960px]:items-start"
            : "flex flex-col gap-4"
        }
        aria-busy="true"
      >
        <div className="surface-card p-5">
          <div className="h-4 w-28 animate-pulse rounded-md bg-surface-sunken" />
          <div className="mt-4 h-[156px] w-full animate-pulse rounded-md bg-surface-sunken" />
        </div>
        <div className="surface-card p-5">
          <div className="h-4 w-24 animate-pulse rounded-md bg-surface-sunken" />
          <div className="mt-4 h-3 w-full animate-pulse rounded-full bg-surface-sunken" />
          <div className="mt-4 h-16 w-full animate-pulse rounded-md bg-surface-sunken" />
        </div>
      </div>
    );
  }

  const completion = computeCompletionRate(statusBreakdown);
  const totalCount = completion.totalCount;

  const statusRows: Array<{
    key: SessionStatus;
    label: string;
    count: number;
    focusSec: number;
    color: string;
  }> = [
    {
      key: "completed",
      label: "正常完成",
      count: statusBreakdown.completedCount,
      focusSec: statusBreakdown.completedFocusSec,
      color: "var(--success-fg)",
    },
    {
      key: "overtime",
      label: "心流超时",
      count: statusBreakdown.overtimeCount,
      focusSec: statusBreakdown.overtimeFocusSec,
      // Uses --flow-digits rather than --flow-cta so light-mode indicators stay readable on white cards.
      // See ADR 2026-12-19-graphite-lime-color-system.
      color: "var(--flow-digits)",
    },
    {
      key: "early_ended",
      label: "提前结束",
      count: statusBreakdown.earlyEndedCount,
      focusSec: statusBreakdown.earlyEndedFocusSec,
      // Uses warm amber --early-mark to stay visually distinct from neutral notes and lime flow.
      // See ADR 2026-12-21-early-ended-visual-semantics.
      color: "var(--early-mark)",
    },
  ];

  const pauseShareLabel = formatPercent(
    totalPausedSec,
    totalFocusSec + totalPausedSec
  );

  return (
    <div
      className={
        horizontalOnWide
          ? "grid grid-cols-1 gap-5 min-[960px]:grid-cols-2 min-[960px]:items-start"
          : "flex flex-col gap-4"
      }
    >
      {/* 24-hour / weekday rhythm distribution */}
      <section aria-label="24 小时时段分布" className="surface-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <h2 className="text-sm font-semibold text-text">专注时段分布</h2>
            {rhythmMode === "hourly" && peakHour && (
              <span className="tabular-digits text-xs text-text-muted">
                高峰 {String(peakHour.hour).padStart(2, "0")}:00
              </span>
            )}
            {rhythmMode === "weekday" && peakWeekday && (
              <span className="text-xs text-text-muted">
                高峰 {WEEKDAY_SHORT_ZH[peakWeekday.weekday]}
              </span>
            )}
          </div>

          <div
            role="tablist"
            aria-label="切换时段分布维度"
            className="inline-flex items-center rounded-full bg-surface-sunken p-0.5 text-xs md:rounded-[6px]"
          >
            {(
              [
                { value: "hourly", label: "24 小时" },
                { value: "weekday", label: "星期" },
              ] as const
            ).map((opt) => {
              const active = rhythmMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setRhythmMode(opt.value)}
                  className={`inline-flex min-h-[30px] items-center rounded-full px-2.5 transition-colors duration-150 md:min-h-[26px] md:rounded-[5px] ${
                    active
                      ? "bg-surface-raised font-semibold text-text"
                      : "font-medium text-text-muted hover:text-text-secondary"
                  }`}
                  style={active ? { boxShadow: "var(--shadow-sm)" } : undefined}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 h-[156px] w-full min-w-0">
          <ResponsiveContainer
            width="100%"
            height={156}
            minWidth={0}
            initialDimension={{ width: 320, height: 156 }}
          >
            {rhythmMode === "hourly" ? (
              /* Disable Recharts default keyboard focus layer so chart taps never draw focus boxes. See ADR 2026-12-19-suppress-focus-outlines. */
              <BarChart
                accessibilityLayer={false}
                data={hourlyData}
                margin={{ top: 6, right: 4, left: -16, bottom: 0 }}
                barCategoryGap="16%"
              >
                <CartesianGrid
                  vertical={false}
                  stroke="var(--border)"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="label"
                  ticks={["0", "6", "12", "18", "23"]}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                  dy={4}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  width={48}
                  allowDecimals={false}
                  tickFormatter={(v: number) => formatMinutesAxis(v * 60)}
                  tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ fill: "var(--surface-sunken)", opacity: 0.6 }}
                  content={<HourlyTooltip />}
                />
                <Bar
                  dataKey="focusMin"
                  fill="var(--text-muted)"
                  radius={[2, 2, 0, 0]}
                  maxBarSize={14}
                  isAnimationActive={!prefersReducedMotion}
                />
              </BarChart>
            ) : (
              <BarChart
                accessibilityLayer={false}
                data={weekdayData}
                margin={{ top: 6, right: 4, left: -16, bottom: 0 }}
                barCategoryGap="28%"
              >
                <CartesianGrid
                  vertical={false}
                  stroke="var(--border)"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                  dy={4}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  width={48}
                  allowDecimals={false}
                  tickFormatter={(v: number) => formatMinutesAxis(v * 60)}
                  tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ fill: "var(--surface-sunken)", opacity: 0.6 }}
                  content={<WeekdayTooltip />}
                />
                <Bar
                  dataKey="focusMin"
                  fill="var(--text-secondary)"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={24}
                  isAnimationActive={!prefersReducedMotion}
                />
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      </section>

      {/* Session status distribution */}
      <section aria-label="会话状态分布" className="surface-card p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-text">会话状态</h2>
          <span className="tabular-digits text-xs text-text-muted">
            {totalCount > 0 ? `完成率 ${completion.percentLabel} · ` : ""}共{" "}
            {totalCount} 次
          </span>
        </div>

        <div className="mt-4 flex h-2.5 w-full overflow-hidden rounded-full bg-surface-sunken gap-0.5">
          {statusRows.map((row) =>
            row.count > 0 ? (
              <div
                key={row.key}
                className="h-full"
                style={{
                  width: `${(row.count / totalCount) * 100}%`,
                  backgroundColor: row.color,
                }}
              />
            ) : null
          )}
        </div>

        <div className="mt-3 flex flex-col gap-0.5">
          {statusRows.map((row) => {
            const clickable = Boolean(onSelectStatus) && row.count > 0;
            const inner = (
              <>
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: row.color }}
                    aria-hidden="true"
                  />
                  <span className="text-text-secondary">{row.label}</span>
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="tabular-digits text-xs text-text-muted">
                    {formatCompactDuration(row.focusSec)}
                  </span>
                  <span className="tabular-digits w-14 text-right text-sm font-semibold text-text">
                    {row.count} 次
                  </span>
                  <span className="tabular-digits w-9 text-right text-xs font-medium text-text-muted">
                    {formatPercent(row.count, totalCount)}
                  </span>
                  {clickable ? (
                    <ChevronRight
                      className="h-4 w-4 text-text-muted transition-transform duration-150 group-hover:translate-x-0.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  ) : (
                    onSelectStatus && (
                      <span className="w-4 shrink-0" aria-hidden="true" />
                    )
                  )}
                </div>
              </>
            );

            if (clickable) {
              return (
                <motion.button
                  key={row.key}
                  type="button"
                  whileTap={SNAPPY_TAP}
                  onClick={() => onSelectStatus?.(row.key)}
                  aria-label={`查看「${row.label}」的专注记录`}
                  className="group -mx-2 flex min-h-[40px] items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-150 hover:bg-surface-sunken/70"
                >
                  {inner}
                </motion.button>
              );
            }

            return (
              <div
                key={row.key}
                className="-mx-2 flex min-h-[40px] items-center justify-between gap-3 px-2 py-1.5 text-sm"
              >
                {inner}
              </div>
            );
          })}
        </div>

        {totalPausedSec > 0 && (
          <div className="mt-3 flex items-baseline justify-between gap-2 border-t border-border pt-3 text-xs text-text-muted">
            <span>累计暂停</span>
            <span className="tabular-digits font-medium text-text-secondary">
              {formatCompactDuration(totalPausedSec)} · 占总耗时{" "}
              {pauseShareLabel}
            </span>
          </div>
        )}
      </section>
    </div>
  );
}
