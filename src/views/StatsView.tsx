import { useCallback, useEffect, useMemo, useState } from "react";
import { LayoutGroup, motion } from "motion/react";
import {
  AlertCircle,
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { StatsInterruptBreakdown } from "../components/StatsInterruptBreakdown";
import { StatsMatterBreakdown } from "../components/StatsMatterBreakdown";
import { StatsOverviewCard } from "../components/StatsOverviewCard";
import { StatsTimeAndStatus } from "../components/StatsTimeAndStatus";
import { StatsTrendChart } from "../components/StatsTrendChart";
import { hapticTap } from "../lib/haptics";
import { INDICATOR_SPRING, SNAPPY_TAP } from "../lib/motion";
import { buildStatsPeriod } from "../lib/stats";
import {
  getPreviewStateOverride,
  type FocusBridge,
} from "../lib/tauriBridge";
import type { StatsPayload, StatsPeriod } from "../types/focus";

interface StatsViewProps {
  bridge: FocusBridge;
  previewStateOverride?: string | null;
  onSelectMatterHistory: (tagId: string) => void;
  onSelectInterruptReasonHistory?: (reasonId: string) => void;
  onGoToTimer: () => void;
}

const PERIOD_OPTIONS: Array<{ value: StatsPeriod; label: string }> = [
  { value: "week", label: "周" },
  { value: "month", label: "月" },
  { value: "year", label: "年" },
];

const EMPTY_STATS: StatsPayload = {
  hasAnySessions: false,
  totalFocusSec: 0,
  totalOvertimeSec: 0,
  sessionCount: 0,
  activeDaysInRange: 0,
  trendBuckets: [],
  tagStats: [],
  hourlyBuckets: Array.from({ length: 24 }, (_, hour) => ({
    hour,
    focusSec: 0,
    sessionCount: 0,
  })),
  statusBreakdown: {
    completedCount: 0,
    completedFocusSec: 0,
    overtimeCount: 0,
    overtimeFocusSec: 0,
    earlyEndedCount: 0,
    earlyEndedFocusSec: 0,
  },
  streak: {
    currentStreakDays: 0,
    longestStreakDays: 0,
    totalActiveDays: 0,
    activeToday: false,
  },
  interruptReasonStats: [],
};

export function StatsView({
  bridge,
  previewStateOverride,
  onSelectMatterHistory,
  onSelectInterruptReasonHistory,
  onGoToTimer,
}: StatsViewProps) {
  const [hashPreviewState, setHashPreviewState] = useState<string | null>(() =>
    getPreviewStateOverride()
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onHash = () => setHashPreviewState(getPreviewStateOverride());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const previewState =
    previewStateOverride !== undefined
      ? previewStateOverride
      : hashPreviewState;

  const [period, setPeriod] = useState<StatsPeriod>("week");
  const [offset, setOffset] = useState(0);
  const [stats, setStats] = useState<StatsPayload>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const periodSpec = useMemo(
    () => buildStatsPeriod(period, offset),
    [period, offset]
  );

  const loadStats = useCallback(async () => {
    if (previewState === "loading") {
      setLoading(true);
      setError(null);
      return;
    }
    if (previewState === "error") {
      setLoading(false);
      setError("暂时无法读取本地数据，请重试。");
      return;
    }
    if (previewState === "empty") {
      setLoading(false);
      setError(null);
      setStats(EMPTY_STATS);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const payload = await bridge.getStats(periodSpec.query);
      setStats(payload);
    } catch (e) {
      setError(e instanceof Error ? e.message : "暂时无法读取本地数据");
    } finally {
      setLoading(false);
    }
  }, [bridge, periodSpec.query, previewState]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const isGlobalEmpty = !loading && !error && !stats.hasAnySessions;
  const isPeriodEmpty =
    !loading && !error && stats.hasAnySessions && stats.sessionCount === 0;

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-1 flex-col gap-5 pt-3 pb-10">
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-danger-border bg-danger-subtle px-4 py-3.5 text-sm text-danger-fg"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
            <span className="font-medium leading-snug">{error}</span>
          </div>
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={() => {
              hapticTap(bridge);
              void loadStats();
            }}
            className="inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 text-xs font-semibold text-danger-fg transition-colors duration-150 hover:bg-surface-raised/60"
          >
            重新加载
          </motion.button>
        </div>
      )}

      {isGlobalEmpty ? (
        <section
          aria-label="空统计状态"
          className="flex flex-1 flex-col items-center justify-center px-4 py-16 text-center"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-border bg-accent-subtle text-text-muted">
            <BarChart3 className="h-7 w-7" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <h2 className="mt-5 text-lg font-semibold text-text">
            还没有专注记录
          </h2>
          <p className="mt-2 max-w-[280px] text-sm text-text-secondary">
            开始第一段专注后，这里会慢慢累积。
          </p>
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={() => {
              hapticTap(bridge);
              onGoToTimer();
            }}
            className="mt-6 inline-flex h-[48px] items-center justify-center rounded-full bg-accent px-7 text-sm font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover md:h-[40px] md:rounded-[8px] md:px-6"
            style={{ boxShadow: "var(--shadow-sm)" }}
          >
            去专注
          </motion.button>
        </section>
      ) : !error ? (
        <>
          {/* Period segmented control + prev/next pagination (single compact row on desktop) */}
          <div className="flex flex-col gap-3 md:flex-row-reverse md:items-center md:justify-between">
            <LayoutGroup id="stats-period-tabs">
              <div
                role="tablist"
                aria-label="选择统计周期"
                className="grid grid-cols-3 rounded-full border border-border bg-surface-sunken p-1 md:w-[162px] md:shrink-0 md:rounded-[8px] md:p-0.5"
              >
                {PERIOD_OPTIONS.map((opt) => {
                  const active = period === opt.value;
                  return (
                    <motion.button
                      key={opt.value}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      whileTap={SNAPPY_TAP}
                      onClick={() => {
                        hapticTap(bridge);
                        setPeriod(opt.value);
                        setOffset(0);
                      }}
                      className={`relative inline-flex min-h-[40px] items-center justify-center rounded-full text-sm transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:text-xs ${
                        active
                          ? "font-semibold text-text"
                          : "font-medium text-text-muted hover:text-text-secondary"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layout="position"
                          layoutId="stats-period-indicator"
                          transition={INDICATOR_SPRING}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-full bg-surface-raised md:rounded-[6px]"
                          style={{ boxShadow: "var(--shadow-sm)" }}
                        />
                      )}
                      <span className="relative z-10">{opt.label}</span>
                    </motion.button>
                  );
                })}
              </div>
            </LayoutGroup>

            <div className="flex items-center justify-between gap-2 px-1 md:justify-start md:px-0">
              <motion.button
                type="button"
                whileTap={SNAPPY_TAP}
                onClick={() => {
                  hapticTap(bridge);
                  setOffset((prev) => prev - 1);
                }}
                aria-label="上一期"
                className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text md:h-8 md:w-8 md:rounded-[8px]"
              >
                <ChevronLeft className="h-5 w-5 md:h-4 md:w-4" strokeWidth={1.8} />
              </motion.button>

              <p className="tabular-digits text-sm font-semibold text-text md:min-w-[132px] md:text-center">
                {periodSpec.label}
              </p>

              <motion.button
                type="button"
                whileTap={periodSpec.isCurrent ? undefined : SNAPPY_TAP}
                disabled={periodSpec.isCurrent}
                onClick={() => {
                  hapticTap(bridge);
                  setOffset((prev) => Math.min(0, prev + 1));
                }}
                aria-label="下一期"
                className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:cursor-not-allowed disabled:text-disabled-fg disabled:hover:bg-transparent md:h-8 md:w-8 md:rounded-[8px]"
              >
                <ChevronRight className="h-5 w-5 md:h-4 md:w-4" strokeWidth={1.8} />
              </motion.button>
            </div>
          </div>

          <StatsOverviewCard
            stats={stats}
            elapsedDays={periodSpec.elapsedDays}
            loading={loading}
          />

          {isPeriodEmpty ? (
            <section className="surface-card flex flex-col items-center px-6 py-10 text-center">
              <CalendarDays
                className="h-8 w-8 text-text-muted"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-medium text-text-secondary">
                该周期暂无专注记录
              </p>
              {!periodSpec.isCurrent && (
                <motion.button
                  type="button"
                  whileTap={SNAPPY_TAP}
                  onClick={() => {
                    hapticTap(bridge);
                    setOffset(0);
                  }}
                  className="mt-4 inline-flex min-h-[40px] items-center rounded-full bg-accent-subtle px-5 text-xs font-semibold text-text transition-colors duration-150 hover:bg-border md:min-h-[34px] md:rounded-[8px] md:px-4"
                >
                  回到当前周期
                </motion.button>
              )}
            </section>
          ) : (
            <>
              <StatsTrendChart
                period={period}
                buckets={stats.trendBuckets}
                bucketLabels={periodSpec.bucketLabels}
                totalOvertimeSec={stats.totalOvertimeSec}
                loading={loading}
              />

              <div className="grid grid-cols-1 gap-5 min-[960px]:grid-cols-2 min-[960px]:items-start">
                <StatsMatterBreakdown
                  items={stats.tagStats}
                  totalFocusSec={stats.totalFocusSec}
                  loading={loading}
                  onSelectTag={(tagId) => {
                    hapticTap(bridge);
                    onSelectMatterHistory(tagId);
                  }}
                />

                <StatsTimeAndStatus
                  hourlyBuckets={stats.hourlyBuckets}
                  statusBreakdown={stats.statusBreakdown}
                  loading={loading}
                />
              </div>

              {!loading &&
                onSelectInterruptReasonHistory &&
                stats.statusBreakdown.earlyEndedCount > 0 &&
                stats.interruptReasonStats.length > 0 && (
                  <StatsInterruptBreakdown
                    items={stats.interruptReasonStats}
                    totalEarlyEndedCount={stats.statusBreakdown.earlyEndedCount}
                    onSelectReason={(reasonId) => {
                      hapticTap(bridge);
                      onSelectInterruptReasonHistory(reasonId);
                    }}
                  />
                )}
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
