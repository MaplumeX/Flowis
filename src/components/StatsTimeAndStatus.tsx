import { useMemo } from "react";
import { useReducedMotion } from "motion/react";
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
import { formatMinutesAxis, formatPercent } from "../lib/stats";
import type { HourlyBucket, StatusBreakdown } from "../types/focus";

interface StatsTimeAndStatusProps {
  hourlyBuckets: HourlyBucket[];
  statusBreakdown: StatusBreakdown;
  loading: boolean;
}

interface HourlyDatum {
  hour: number;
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

export function StatsTimeAndStatus({
  hourlyBuckets,
  statusBreakdown,
  loading,
}: StatsTimeAndStatusProps) {
  const prefersReducedMotion = useReducedMotion();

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

  const peakHour = useMemo(() => {
    let best: HourlyBucket | null = null;
    for (const b of hourlyBuckets) {
      if (b.focusSec > 0 && (!best || b.focusSec > best.focusSec)) {
        best = b;
      }
    }
    return best;
  }, [hourlyBuckets]);

  if (loading) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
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

  const totalCount =
    statusBreakdown.completedCount +
    statusBreakdown.overtimeCount +
    statusBreakdown.earlyEndedCount;

  const statusRows = [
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

  return (
    <div className="flex flex-col gap-4">
      {/* 24-hour distribution */}
      <section aria-label="24 小时时段分布" className="surface-card p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-text">专注时段分布</h2>
          {peakHour && (
            <span className="tabular-digits text-xs text-text-muted">
              高峰 {String(peakHour.hour).padStart(2, "0")}:00
            </span>
          )}
        </div>

        <div className="mt-4 h-[156px] w-full min-w-0">
          <ResponsiveContainer
            width="100%"
            height={156}
            minWidth={0}
            initialDimension={{ width: 320, height: 156 }}
          >
            {/* Disable Recharts default keyboard focus layer so chart taps never draw focus boxes. See ADR 2026-12-19-suppress-focus-outlines. */}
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
          </ResponsiveContainer>
        </div>
      </section>

      {/* Session status distribution */}
      <section aria-label="会话状态分布" className="surface-card p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-text">会话状态</h2>
          <span className="tabular-digits text-xs text-text-muted">
            共 {totalCount} 次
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

        <div className="mt-4 flex flex-col gap-2.5">
          {statusRows.map((row) => (
            <div
              key={row.key}
              className="flex items-center justify-between gap-3 text-sm"
            >
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: row.color }}
                  aria-hidden="true"
                />
                <span className="text-text-secondary">{row.label}</span>
              </div>

              <div className="flex items-baseline gap-3">
                <span className="tabular-digits text-xs text-text-muted">
                  {formatCompactDuration(row.focusSec)}
                </span>
                <span className="tabular-digits w-14 text-right text-sm font-semibold text-text">
                  {row.count} 次
                </span>
                <span className="tabular-digits w-9 text-right text-xs font-medium text-text-muted">
                  {formatPercent(row.count, totalCount)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
