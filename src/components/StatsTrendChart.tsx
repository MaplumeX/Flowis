import { useEffect, useMemo, useState } from "react";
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
import { formatMinutesAxis, formatTrendBucketRangeLabel } from "../lib/stats";
import {
  TAG_COLOR_VAR,
  type AllBucketGranularity,
  type HistoryCustomDateRange,
  type StatsPeriod,
  type TagStatItem,
  type TrendBucket,
} from "../types/focus";

type TrendStackMode = "flow" | "matter";

interface MatterSeriesSpec {
  dataKey: string;
  tagId: string;
  name: string;
  color: string;
}

interface StatsTrendChartProps {
  period: StatsPeriod;
  allGranularity?: AllBucketGranularity | null;
  buckets: TrendBucket[];
  bucketLabels: string[];
  tagStats?: TagStatItem[];
  totalOvertimeSec: number;
  isMatterFiltered?: boolean;
  loading: boolean;
  onSelectBucket?: (range: HistoryCustomDateRange) => void;
}

interface TrendDatum {
  label: string;
  bucket: TrendBucket;
  plannedMin: number;
  overtimeMin: number;
  plannedSec: number;
  overtimeSec: number;
  totalSec: number;
  sessionCount: number;
  matterBreakdown: Array<{ name: string; color: string; sec: number }>;
  [key: string]: unknown;
}

interface TooltipPayloadItem {
  payload?: TrendDatum;
}

function TrendTooltip({
  active,
  payload,
  mode,
  clickable,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  mode: TrendStackMode;
  clickable: boolean;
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
      {mode === "flow" && item.overtimeSec > 0 && (
        <p className="tabular-digits mt-0.5 text-flow-fg">
          含心流 +{formatCompactDuration(item.overtimeSec)}
        </p>
      )}
      {mode === "matter" && item.matterBreakdown.length > 0 && (
        <div className="mt-1.5 flex flex-col gap-0.5 border-t border-border pt-1.5">
          {item.matterBreakdown.map((seg) => (
            <div
              key={seg.name}
              className="flex items-center justify-between gap-3"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5 text-text-secondary">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: seg.color }}
                  aria-hidden="true"
                />
                <span className="truncate max-w-[112px]">{seg.name}</span>
              </span>
              <span className="tabular-digits font-medium text-text">
                {formatCompactDuration(seg.sec)}
              </span>
            </div>
          ))}
        </div>
      )}
      {clickable && item.sessionCount > 0 && (
        <p className="mt-1 text-[11px] text-text-muted">点击柱子查看记录</p>
      )}
    </div>
  );
}

export function StatsTrendChart({
  period,
  allGranularity = null,
  buckets,
  bucketLabels,
  tagStats = [],
  totalOvertimeSec,
  isMatterFiltered = false,
  loading,
  onSelectBucket,
}: StatsTrendChartProps) {
  const prefersReducedMotion = useReducedMotion();
  const [stackMode, setStackMode] = useState<TrendStackMode>("flow");

  const canSwitchMatterMode = !isMatterFiltered && tagStats.length > 0;
  useEffect(() => {
    if (!canSwitchMatterMode && stackMode !== "flow") {
      setStackMode("flow");
    }
  }, [canSwitchMatterMode, stackMode]);

  const activeMode: TrendStackMode = canSwitchMatterMode ? stackMode : "flow";

  const matterSeries = useMemo<MatterSeriesSpec[]>(() => {
    if (tagStats.length === 0) return [];
    const topFive = tagStats.slice(0, 5).map((item, idx) => ({
      dataKey: `matter_${idx}`,
      tagId: item.tagId,
      name: item.name,
      color: TAG_COLOR_VAR[item.colorKey] ?? TAG_COLOR_VAR.stone,
    }));
    if (tagStats.length > 5) {
      topFive.push({
        dataKey: "matter_other",
        tagId: "__other__",
        name: "其他",
        color: "var(--text-muted)",
      });
    }
    return topFive;
  }, [tagStats]);

  const data = useMemo<TrendDatum[]>(() => {
    const topTagToSeries = new Map<string, MatterSeriesSpec>();
    for (const spec of matterSeries) {
      if (spec.tagId !== "__other__") {
        topTagToSeries.set(spec.tagId, spec);
      }
    }

    return buckets.map((b, idx) => {
      const datum: TrendDatum = {
        label: bucketLabels[idx] ?? String(idx + 1),
        bucket: b,
        plannedMin: Number((b.plannedFocusSec / 60).toFixed(1)),
        overtimeMin: Number((b.overtimeSec / 60).toFixed(1)),
        plannedSec: b.plannedFocusSec,
        overtimeSec: b.overtimeSec,
        totalSec: b.plannedFocusSec + b.overtimeSec,
        sessionCount: b.sessionCount,
        matterBreakdown: [],
      };

      if (matterSeries.length > 0) {
        const seriesSec = new Map<string, number>();
        for (const spec of matterSeries) {
          seriesSec.set(spec.dataKey, 0);
        }
        for (const seg of b.tagSegments ?? []) {
          const matched = topTagToSeries.get(seg.tagId);
          const key = matched ? matched.dataKey : "matter_other";
          if (seriesSec.has(key)) {
            seriesSec.set(key, (seriesSec.get(key) ?? 0) + seg.focusSec);
          }
        }
        const breakdown: Array<{ name: string; color: string; sec: number }> = [];
        for (const spec of matterSeries) {
          const sec = seriesSec.get(spec.dataKey) ?? 0;
          datum[spec.dataKey] = Number((sec / 60).toFixed(1));
          if (sec > 0) {
            breakdown.push({ name: spec.name, color: spec.color, sec });
          }
        }
        datum.matterBreakdown = breakdown;
      }

      return datum;
    });
  }, [buckets, bucketLabels, matterSeries]);

  if (loading) {
    return (
      <section className="surface-card p-5" aria-busy="true" aria-label="加载趋势图">
        <div className="h-4 w-24 animate-pulse rounded-md bg-surface-sunken" />
        <div className="mt-4 h-[200px] w-full animate-pulse rounded-md bg-surface-sunken" />
      </section>
    );
  }

  const hasOvertime = totalOvertimeSec > 0;
  const xInterval =
    period === "month"
      ? 4
      : period === "year"
        ? 1
        : period === "all"
          ? buckets.length > 14
            ? Math.max(1, Math.ceil(buckets.length / 8) - 1)
            : buckets.length > 8
              ? 1
              : 0
          : 0;

  const handleBarSelect = (barPayload: unknown) => {
    if (!onSelectBucket || !barPayload || typeof barPayload !== "object") return;
    const candidate =
      "payload" in barPayload &&
      barPayload.payload &&
      typeof barPayload.payload === "object"
        ? (barPayload.payload as Partial<TrendDatum>)
        : (barPayload as Partial<TrendDatum>);
    if (
      !candidate.bucket ||
      typeof candidate.sessionCount !== "number" ||
      candidate.sessionCount <= 0
    ) {
      return;
    }
    onSelectBucket({
      startMs: candidate.bucket.bucketStartMs,
      endMs: candidate.bucket.bucketEndMs,
      label: formatTrendBucketRangeLabel(
        candidate.bucket,
        period,
        allGranularity
      ),
    });
  };

  return (
    <section aria-label="专注趋势图" className="surface-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-text">专注趋势</h2>

        {canSwitchMatterMode && (
          <div
            role="tablist"
            aria-label="切换趋势堆叠维度"
            className="inline-flex items-center rounded-full bg-surface-sunken p-0.5 text-xs md:rounded-[6px]"
          >
            {(
              [
                { value: "flow", label: "计划与心流" },
                { value: "matter", label: "按事项" },
              ] as const
            ).map((opt) => {
              const active = activeMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStackMode(opt.value)}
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
        )}
      </div>

      {/* Legend */}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-text-muted">
        {activeMode === "flow" ? (
          <>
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
          </>
        ) : (
          matterSeries.map((spec) => (
            <span
              key={spec.dataKey}
              className="inline-flex max-w-[120px] items-center gap-1.5"
              title={spec.name}
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                style={{ backgroundColor: spec.color }}
                aria-hidden="true"
              />
              <span className="truncate">{spec.name}</span>
            </span>
          ))
        )}
      </div>

      {/* Fixed height container prevents zero-height Recharts renders in flex/headless audits */}
      <div className="mt-3 h-[200px] w-full min-w-0">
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
            barCategoryGap={
              period === "month" || buckets.length > 16 ? "18%" : "32%"
            }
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
              content={
                <TrendTooltip
                  mode={activeMode}
                  clickable={Boolean(onSelectBucket)}
                />
              }
            />
            {activeMode === "flow" ? (
              <>
                <Bar
                  dataKey="plannedMin"
                  stackId="focus"
                  fill="var(--text-secondary)"
                  radius={hasOvertime ? [0, 0, 0, 0] : [3, 3, 0, 0]}
                  maxBarSize={28}
                  cursor={onSelectBucket ? "pointer" : undefined}
                  onClick={handleBarSelect}
                  isAnimationActive={!prefersReducedMotion}
                />
                <Bar
                  dataKey="overtimeMin"
                  stackId="focus"
                  fill="var(--flow-digits)"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={28}
                  cursor={onSelectBucket ? "pointer" : undefined}
                  onClick={handleBarSelect}
                  isAnimationActive={!prefersReducedMotion}
                />
              </>
            ) : (
              matterSeries.map((spec, idx) => (
                <Bar
                  key={spec.dataKey}
                  dataKey={spec.dataKey}
                  stackId="matter"
                  fill={spec.color}
                  radius={
                    idx === matterSeries.length - 1
                      ? [3, 3, 0, 0]
                      : [0, 0, 0, 0]
                  }
                  maxBarSize={28}
                  cursor={onSelectBucket ? "pointer" : undefined}
                  onClick={handleBarSelect}
                  isAnimationActive={!prefersReducedMotion}
                />
              ))
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
