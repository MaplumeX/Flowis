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
import { formatMinutesAxis } from "../lib/stats";
import type { StatsPeriod, TrendBucket } from "../types/focus";

interface StatsTrendChartProps {
  period: StatsPeriod;
  buckets: TrendBucket[];
  bucketLabels: string[];
  totalOvertimeSec: number;
  loading: boolean;
}

interface TrendDatum {
  label: string;
  plannedMin: number;
  overtimeMin: number;
  plannedSec: number;
  overtimeSec: number;
  totalSec: number;
  sessionCount: number;
}

interface TooltipPayloadItem {
  payload?: TrendDatum;
}

function TrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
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
        总计 {formatCompactDuration(item.totalSec)} · {item.sessionCount} 次
      </p>
      {item.overtimeSec > 0 && (
        <p className="tabular-digits mt-0.5 text-flow-fg">
          含心流 +{formatCompactDuration(item.overtimeSec)}
        </p>
      )}
    </div>
  );
}

export function StatsTrendChart({
  period,
  buckets,
  bucketLabels,
  totalOvertimeSec,
  loading,
}: StatsTrendChartProps) {
  const prefersReducedMotion = useReducedMotion();

  const data = useMemo<TrendDatum[]>(
    () =>
      buckets.map((b, idx) => ({
        label: bucketLabels[idx] ?? String(idx + 1),
        plannedMin: Number((b.plannedFocusSec / 60).toFixed(1)),
        overtimeMin: Number((b.overtimeSec / 60).toFixed(1)),
        plannedSec: b.plannedFocusSec,
        overtimeSec: b.overtimeSec,
        totalSec: b.plannedFocusSec + b.overtimeSec,
        sessionCount: b.sessionCount,
      })),
    [buckets, bucketLabels]
  );

  if (loading) {
    return (
      <section className="surface-card p-5" aria-busy="true" aria-label="加载趋势图">
        <div className="h-4 w-24 animate-pulse rounded-md bg-surface-sunken" />
        <div className="mt-4 h-[200px] w-full animate-pulse rounded-md bg-surface-sunken" />
      </section>
    );
  }

  const hasOvertime = totalOvertimeSec > 0;
  const xInterval = period === "month" ? 4 : period === "year" ? 1 : 0;

  return (
    <section aria-label="专注趋势图" className="surface-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-text">专注趋势</h2>
        <div className="flex items-center gap-3 text-xs text-text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-[3px]"
              style={{ backgroundColor: "var(--text-secondary)" }}
              aria-hidden="true"
            />
            计划内
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-[3px]"
              // Uses --flow-digits rather than --flow-cta so light-mode bars keep >= 4.5:1 contrast on white cards.
              // See ADR 2026-12-19-graphite-lime-color-system.
              style={{ backgroundColor: "var(--flow-digits)" }}
              aria-hidden="true"
            />
            超时心流
          </span>
        </div>
      </div>

      {/* Fixed height container prevents zero-height Recharts renders in flex/headless audits */}
      <div className="mt-4 h-[200px] w-full min-w-0">
        <ResponsiveContainer
          width="100%"
          height={200}
          minWidth={0}
          initialDimension={{ width: 320, height: 200 }}
        >
          {/* Disable Recharts default keyboard focus layer so chart taps never draw focus boxes. See ADR 2026-12-19-suppress-focus-outlines. */}
          <BarChart
            accessibilityLayer={false}
            data={data}
            margin={{ top: 6, right: 4, left: -16, bottom: 0 }}
            barCategoryGap={period === "month" ? "18%" : "32%"}
          >
            <CartesianGrid
              vertical={false}
              stroke="var(--border)"
              strokeDasharray="3 3"
            />
            <XAxis
              dataKey="label"
              interval={xInterval}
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
              content={<TrendTooltip />}
            />
            <Bar
              dataKey="plannedMin"
              stackId="focus"
              fill="var(--text-secondary)"
              radius={hasOvertime ? [0, 0, 0, 0] : [3, 3, 0, 0]}
              maxBarSize={28}
              isAnimationActive={!prefersReducedMotion}
            />
            <Bar
              dataKey="overtimeMin"
              stackId="focus"
              fill="var(--flow-digits)"
              radius={[3, 3, 0, 0]}
              maxBarSize={28}
              isAnimationActive={!prefersReducedMotion}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
