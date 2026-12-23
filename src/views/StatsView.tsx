import { useCallback, useEffect, useMemo, useState } from "react";
import { LayoutGroup, motion } from "motion/react";
import {
  AlertCircle,
  Archive,
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  DropdownSelect,
  type DropdownOption,
} from "../components/DropdownSelect";
import { StatsHeatmapCard } from "../components/StatsHeatmapCard";
import { StatsInterruptBreakdown } from "../components/StatsInterruptBreakdown";
import { StatsMatterBreakdown } from "../components/StatsMatterBreakdown";
import { StatsOverviewCard } from "../components/StatsOverviewCard";
import { StatsTimeAndStatus } from "../components/StatsTimeAndStatus";
import { StatsTrendChart } from "../components/StatsTrendChart";
import { useIsWideViewport } from "../hooks/useIsWideViewport";
import { hapticTap } from "../lib/haptics";
import { INDICATOR_SPRING, SNAPPY_TAP } from "../lib/motion";
import {
  buildAllPeriodBucketLabels,
  buildStatsPeriod,
  computeAllPeriodElapsedDays,
  formatAllPeriodSpanLabel,
} from "../lib/stats";
import {
  getPreviewStateOverride,
  type FocusBridge,
} from "../lib/tauriBridge";
import {
  TAG_COLOR_VAR,
  type HistoryDrilldownFilter,
  type SessionStatus,
  type StatsPayload,
  type StatsPeriod,
  type Tag,
} from "../types/focus";

interface StatsViewProps {
  bridge: FocusBridge;
  tags?: Tag[];
  previewStateOverride?: string | null;
  onDrillDownHistory?: (filter: HistoryDrilldownFilter) => void;
  onSelectMatterHistory?: (tagId: string) => void;
  onSelectInterruptReasonHistory?: (reasonId: string) => void;
  onGoToTimer: () => void;
}

const PERIOD_OPTIONS: Array<{ value: StatsPeriod; label: string }> = [
  { value: "week", label: "周" },
  { value: "month", label: "月" },
  { value: "year", label: "年" },
  { value: "all", label: "全部" },
];

const EMPTY_STATS: StatsPayload = {
  hasAnySessionsGlobal: false,
  hasAnySessions: false,
  firstSessionMs: null,
  totalFocusSec: 0,
  totalOvertimeSec: 0,
  totalPausedSec: 0,
  longestSessionSec: 0,
  sessionCount: 0,
  activeDaysInRange: 0,
  allBucketGranularity: null,
  previousSummary: null,
  trendBuckets: [],
  tagStats: [],
  hourlyBuckets: Array.from({ length: 24 }, (_, hour) => ({
    hour,
    focusSec: 0,
    sessionCount: 0,
  })),
  weekdayBuckets: Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    focusSec: 0,
    sessionCount: 0,
  })),
  heatmapDays: [],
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
  usedTagIds: [],
};

export function StatsView({
  bridge,
  tags = [],
  previewStateOverride,
  onDrillDownHistory,
  onSelectMatterHistory,
  onSelectInterruptReasonHistory,
  onGoToTimer,
}: StatsViewProps) {
  const isWide = useIsWideViewport();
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
  const [selectedTagId, setSelectedTagId] = useState<string | null>(null);
  const [stats, setStats] = useState<StatsPayload>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Clear deleted matter filter gracefully if tags reload without it
  useEffect(() => {
    if (
      selectedTagId !== null &&
      selectedTagId !== "__untagged__" &&
      tags.length > 0 &&
      !tags.some((t) => t.id === selectedTagId)
    ) {
      setSelectedTagId(null);
    }
  }, [selectedTagId, tags]);

  const periodSpec = useMemo(
    () => buildStatsPeriod(period, offset, new Date(), selectedTagId),
    [period, offset, selectedTagId]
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

  const activeFilterTags = useMemo(
    () => tags.filter((t) => t.archivedAtMs === null),
    [tags]
  );

  const archivedFilterTags = useMemo(() => {
    const usedSet = new Set(stats.usedTagIds);
    return tags.filter((t) => t.archivedAtMs !== null && usedSet.has(t.id));
  }, [tags, stats.usedTagIds]);

  const selectedTag = useMemo(() => {
    if (!selectedTagId || selectedTagId === "__untagged__") return null;
    return tags.find((t) => t.id === selectedTagId) ?? null;
  }, [selectedTagId, tags]);

  const activeMatterName = useMemo(() => {
    if (selectedTagId === null) return null;
    if (selectedTagId === "__untagged__") return "无事项";
    return selectedTag?.name ?? null;
  }, [selectedTagId, selectedTag]);

  const matterDropdownOptions = useMemo<DropdownOption[]>(() => {
    return [
      { value: "", label: "全部事项" },
      { value: "__untagged__", label: "无事项" },
      ...activeFilterTags.map((tag) => ({
        value: tag.id,
        label: tag.name,
        colorVar: TAG_COLOR_VAR[tag.colorKey],
      })),
      ...archivedFilterTags.map((tag) => ({
        value: tag.id,
        label: `${tag.name}（已归档）`,
        archived: true,
        group: "已归档",
      })),
    ];
  }, [activeFilterTags, archivedFilterTags]);

  const isMatterFiltered = selectedTagId !== null;
  const isGlobalEmpty = !loading && !error && !stats.hasAnySessionsGlobal;
  const isMatterEmpty =
    !loading &&
    !error &&
    stats.hasAnySessionsGlobal &&
    isMatterFiltered &&
    !stats.hasAnySessions;
  const isPeriodEmpty =
    !loading &&
    !error &&
    stats.hasAnySessions &&
    stats.sessionCount === 0;

  const effectiveElapsedDays =
    period === "all"
      ? computeAllPeriodElapsedDays(
          stats.firstSessionMs,
          periodSpec.query.todayStartMs
        )
      : periodSpec.elapsedDays;

  const periodDisplayLabel =
    period === "all"
      ? formatAllPeriodSpanLabel(stats.firstSessionMs)
      : periodSpec.label;

  const trendBucketLabels = useMemo(() => {
    if (period === "all") {
      return buildAllPeriodBucketLabels(
        stats.trendBuckets,
        stats.allBucketGranularity
      );
    }
    return periodSpec.bucketLabels;
  }, [
    period,
    periodSpec.bucketLabels,
    stats.allBucketGranularity,
    stats.trendBuckets,
  ]);

  const triggerDrilldown = useCallback(
    (filter: HistoryDrilldownFilter) => {
      hapticTap(bridge);
      if (onDrillDownHistory) {
        onDrillDownHistory(filter);
        return;
      }
      if (filter.interruptReasonId && onSelectInterruptReasonHistory) {
        onSelectInterruptReasonHistory(filter.interruptReasonId);
        return;
      }
      if (filter.tagId && onSelectMatterHistory) {
        onSelectMatterHistory(filter.tagId);
      }
    },
    [
      bridge,
      onDrillDownHistory,
      onSelectInterruptReasonHistory,
      onSelectMatterHistory,
    ]
  );

  const handleSelectStatus = useCallback(
    (status: SessionStatus) => {
      triggerDrilldown({
        tagId: selectedTagId,
        statusFilter: status,
        customRange: periodSpec.drilldownRange,
      });
    },
    [periodSpec.drilldownRange, selectedTagId, triggerDrilldown]
  );

  const canDrillStatusOrRange = Boolean(onDrillDownHistory);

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
          {/* Period tabs + pagination + compact matter dropdown */}
          <div className="flex flex-col gap-2.5 md:flex-row-reverse md:items-center md:justify-between md:gap-3">
            <div className="flex items-center gap-2.5">
              <LayoutGroup id="stats-period-tabs">
                <div
                  role="tablist"
                  aria-label="选择统计周期"
                  className="grid flex-1 grid-cols-4 rounded-full border border-border bg-surface-sunken p-1 md:w-[216px] md:flex-none md:shrink-0 md:rounded-[8px] md:p-0.5"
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

              {/* Desktop inline matter filter */}
              {isWide && (
                <div className="flex items-center">
                  <DropdownSelect
                    ariaLabel="按事项筛选统计"
                    value={selectedTagId ?? ""}
                    options={matterDropdownOptions}
                    triggerLabel={activeMatterName ?? "全部事项"}
                    active={isMatterFiltered}
                    align="end"
                    maxTriggerWidthClass="max-w-[148px]"
                    minMenuWidth={196}
                    triggerClassName="rounded-[8px] border border-border bg-surface-raised px-2.5 h-[34px]"
                    triggerLeading={
                      selectedTag ? (
                        selectedTag.archivedAtMs !== null ? (
                          <Archive
                            className="h-3 w-3 shrink-0 text-text-muted"
                            strokeWidth={1.8}
                            aria-hidden="true"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                TAG_COLOR_VAR[selectedTag.colorKey],
                            }}
                          />
                        )
                      ) : undefined
                    }
                    onChange={(val) => {
                      hapticTap(bridge);
                      setSelectedTagId(val === "" ? null : val);
                    }}
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 md:justify-start">
              <div className="flex min-w-0 items-center gap-1 md:gap-2">
                {period !== "all" && (
                  <motion.button
                    type="button"
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap(bridge);
                      setOffset((prev) => prev - 1);
                    }}
                    aria-label="上一期"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text md:h-8 md:w-8 md:rounded-[8px]"
                  >
                    <ChevronLeft className="h-5 w-5 md:h-4 md:w-4" strokeWidth={1.8} />
                  </motion.button>
                )}

                <p className="tabular-digits truncate text-sm font-semibold text-text md:min-w-[132px] md:text-center">
                  {periodDisplayLabel}
                </p>

                {period !== "all" && (
                  <motion.button
                    type="button"
                    whileTap={periodSpec.isCurrent ? undefined : SNAPPY_TAP}
                    disabled={periodSpec.isCurrent}
                    onClick={() => {
                      hapticTap(bridge);
                      setOffset((prev) => Math.min(0, prev + 1));
                    }}
                    aria-label="下一期"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:cursor-not-allowed disabled:text-disabled-fg disabled:hover:bg-transparent md:h-8 md:w-8 md:rounded-[8px]"
                  >
                    <ChevronRight className="h-5 w-5 md:h-4 md:w-4" strokeWidth={1.8} />
                  </motion.button>
                )}
              </div>

              {/* Mobile matter filter */}
              {!isWide && (
                <div className="flex shrink-0 items-center">
                  <DropdownSelect
                    ariaLabel="按事项筛选统计"
                    value={selectedTagId ?? ""}
                    options={matterDropdownOptions}
                    triggerLabel={activeMatterName ?? "全部事项"}
                    active={isMatterFiltered}
                    align="end"
                    maxTriggerWidthClass="max-w-[116px]"
                    minMenuWidth={188}
                    triggerClassName="rounded-full border border-border bg-surface-raised px-3 min-h-[38px]"
                    triggerLeading={
                      selectedTag ? (
                        selectedTag.archivedAtMs !== null ? (
                          <Archive
                            className="h-3 w-3 shrink-0 text-text-muted"
                            strokeWidth={1.8}
                            aria-hidden="true"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor:
                                TAG_COLOR_VAR[selectedTag.colorKey],
                            }}
                          />
                        )
                      ) : undefined
                    }
                    onChange={(val) => {
                      hapticTap(bridge);
                      setSelectedTagId(val === "" ? null : val);
                    }}
                  />
                </div>
              )}
            </div>
          </div>

          {isMatterEmpty ? (
            <section className="surface-card flex flex-col items-center px-6 py-12 text-center">
              <CalendarDays
                className="h-8 w-8 text-text-muted"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <p className="mt-3 text-sm font-medium text-text-secondary">
                「{activeMatterName ?? "该事项"}」暂无专注记录
              </p>
              <motion.button
                type="button"
                whileTap={SNAPPY_TAP}
                onClick={() => {
                  hapticTap(bridge);
                  setSelectedTagId(null);
                }}
                className="mt-4 inline-flex min-h-[40px] items-center rounded-full bg-accent-subtle px-5 text-xs font-semibold text-text transition-colors duration-150 hover:bg-border md:min-h-[34px] md:rounded-[8px] md:px-4"
              >
                查看全部事项
              </motion.button>
            </section>
          ) : (
            <>
              <StatsOverviewCard
                stats={stats}
                elapsedDays={effectiveElapsedDays}
                isCurrent={periodSpec.isCurrent}
                activeMatterName={activeMatterName}
                loading={loading}
              />

              <StatsHeatmapCard
                heatmapSpec={periodSpec.heatmap}
                days={stats.heatmapDays}
                todayStartMs={periodSpec.query.todayStartMs}
                loading={loading}
                activeMatterName={activeMatterName}
                onSelectDay={(dayRange) =>
                  triggerDrilldown({
                    tagId: selectedTagId,
                    customRange: dayRange,
                  })
                }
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
                    allGranularity={stats.allBucketGranularity}
                    buckets={stats.trendBuckets}
                    bucketLabels={trendBucketLabels}
                    tagStats={stats.tagStats}
                    totalOvertimeSec={stats.totalOvertimeSec}
                    isMatterFiltered={isMatterFiltered}
                    loading={loading}
                    onSelectBucket={
                      canDrillStatusOrRange
                        ? (bucketRange) =>
                            triggerDrilldown({
                              tagId: selectedTagId,
                              customRange: bucketRange,
                            })
                        : undefined
                    }
                  />

                  {isMatterFiltered ? (
                    <StatsTimeAndStatus
                      hourlyBuckets={stats.hourlyBuckets}
                      weekdayBuckets={stats.weekdayBuckets}
                      statusBreakdown={stats.statusBreakdown}
                      totalPausedSec={stats.totalPausedSec}
                      totalFocusSec={stats.totalFocusSec}
                      horizontalOnWide
                      loading={loading}
                      onSelectStatus={
                        canDrillStatusOrRange ? handleSelectStatus : undefined
                      }
                    />
                  ) : (
                    <div className="grid grid-cols-1 gap-5 min-[960px]:grid-cols-2 min-[960px]:items-start">
                      <StatsMatterBreakdown
                        items={stats.tagStats}
                        totalFocusSec={stats.totalFocusSec}
                        loading={loading}
                        onSelectTag={(tagId) =>
                          triggerDrilldown({
                            tagId,
                            customRange: periodSpec.drilldownRange,
                          })
                        }
                      />

                      <StatsTimeAndStatus
                        hourlyBuckets={stats.hourlyBuckets}
                        weekdayBuckets={stats.weekdayBuckets}
                        statusBreakdown={stats.statusBreakdown}
                        totalPausedSec={stats.totalPausedSec}
                        totalFocusSec={stats.totalFocusSec}
                        loading={loading}
                        onSelectStatus={
                          canDrillStatusOrRange ? handleSelectStatus : undefined
                        }
                      />
                    </div>
                  )}

                  {!loading &&
                    (onDrillDownHistory || onSelectInterruptReasonHistory) &&
                    stats.statusBreakdown.earlyEndedCount > 0 &&
                    stats.interruptReasonStats.length > 0 && (
                      <StatsInterruptBreakdown
                        items={stats.interruptReasonStats}
                        totalEarlyEndedCount={
                          stats.statusBreakdown.earlyEndedCount
                        }
                        onSelectReason={(reasonId) =>
                          triggerDrilldown({
                            tagId: selectedTagId,
                            statusFilter: "early_ended",
                            interruptReasonId: reasonId,
                            customRange: periodSpec.drilldownRange,
                          })
                        }
                      />
                    )}
                </>
              )}
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
