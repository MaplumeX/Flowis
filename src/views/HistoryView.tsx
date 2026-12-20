import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LayoutGroup, motion } from "motion/react";
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Clock,
  ListFilter,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { DeleteSessionConfirmSheet } from "../components/DeleteSessionConfirmSheet";
import {
  HistoryFilterDialog,
  createDefaultHistoryFilters,
  hasActiveHistoryFilters,
  type HistoryFilterState,
} from "../components/HistoryFilterDialog";
import { SessionFormDialog } from "../components/SessionFormDialog";
import { SessionTimeline } from "../components/SessionTimeline";
import { SummaryCard } from "../components/SummaryCard";
import {
  getHistoryDatePresetLabel,
  getHistoryDateRangeBounds,
  getLocalDayAndWeekBounds,
} from "../lib/format";
import { useIsWideViewport } from "../hooks/useIsWideViewport";
import { hapticTap } from "../lib/haptics";
import { INDICATOR_SPRING, SNAPPY_TAP } from "../lib/motion";
import {
  getPreviewStateOverride,
  type FocusBridge,
} from "../lib/tauriBridge";
import {
  DEFAULT_QUICK_DURATIONS_MIN,
  HISTORY_PAGE_SIZE,
  TAG_COLOR_VAR,
  UNSPECIFIED_INTERRUPT_REASON_ID,
  type FocusSession,
  type HistoryPayload,
  type InterruptReason,
  type SessionStatusFilter,
  type Tag,
  type UpdateSessionInput,
} from "../types/focus";

interface HistoryViewProps {
  bridge: FocusBridge;
  tags: Tag[];
  interruptReasons?: InterruptReason[];
  previewStateOverride?: string | null;
  initialFilter?: string | null;
  initialStatusFilter?: SessionStatusFilter;
  initialInterruptReasonId?: string | null;
  defaultDurationMin?: number;
  quickDurationsMin?: readonly number[];
  backfillOpen?: boolean;
  refreshTick?: number;
  onOpenBackfill?: () => void;
  onCloseBackfill?: () => void;
  onSessionDeleted?: (session: FocusSession) => void;
  onDataMutated?: () => void;
  onOpenMatters: () => void;
  onGoToTimer: () => void;
  onReturnToStats?: () => void;
}

const EMPTY_HISTORY: HistoryPayload = {
  summary: {
    todayFocusSec: 0,
    todayOvertimeSec: 0,
    todaySessions: 0,
    weekFocusSec: 0,
    weekOvertimeSec: 0,
    weekSessions: 0,
  },
  sessions: [],
  usedTagIds: [],
  usedInterruptReasonIds: [],
  hasMore: false,
  totalCount: 0,
};

const STATUS_LABEL: Record<SessionStatusFilter, string> = {
  all: "全部状态",
  completed: "已完成",
  overtime: "含心流",
  early_ended: "提前结束",
};

export function HistoryView({
  bridge,
  tags,
  interruptReasons = [],
  previewStateOverride,
  initialFilter,
  initialStatusFilter,
  initialInterruptReasonId,
  defaultDurationMin = 25,
  quickDurationsMin = DEFAULT_QUICK_DURATIONS_MIN,
  backfillOpen: controlledBackfillOpen,
  refreshTick = 0,
  onOpenBackfill,
  onCloseBackfill,
  onSessionDeleted,
  onDataMutated,
  onOpenMatters,
  onGoToTimer,
  onReturnToStats,
}: HistoryViewProps) {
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

  const [selectedFilter, setSelectedFilter] = useState<string | null>(
    initialFilter ?? null
  );
  const [extraFilters, setExtraFilters] = useState<HistoryFilterState>(() => ({
    ...createDefaultHistoryFilters(),
    statusFilter: initialStatusFilter ?? "all",
    interruptReasonId: initialInterruptReasonId ?? null,
  }));
  const [filterDialogOpen, setFilterDialogOpen] = useState(false);

  useEffect(() => {
    if (initialFilter !== undefined) {
      setSelectedFilter(initialFilter);
    }
  }, [initialFilter]);

  useEffect(() => {
    if (
      initialStatusFilter === undefined &&
      initialInterruptReasonId === undefined
    ) {
      return;
    }
    setExtraFilters({
      ...createDefaultHistoryFilters(),
      statusFilter: initialStatusFilter ?? "all",
      interruptReasonId: initialInterruptReasonId ?? null,
    });
  }, [initialStatusFilter, initialInterruptReasonId]);

  const [data, setData] = useState<HistoryPayload>(EMPTY_HISTORY);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [editingSession, setEditingSession] = useState<FocusSession | null>(null);
  const [pendingDeleteSession, setPendingDeleteSession] =
    useState<FocusSession | null>(null);
  const [deletingSession, setDeletingSession] = useState(false);
  const [localBackfillOpen, setLocalBackfillOpen] = useState(false);
  const requestSeqRef = useRef(0);

  const isBackfillOpen =
    controlledBackfillOpen !== undefined
      ? controlledBackfillOpen
      : localBackfillOpen;

  const openBackfill = useCallback(() => {
    if (onOpenBackfill) {
      onOpenBackfill();
    } else {
      setLocalBackfillOpen(true);
    }
  }, [onOpenBackfill]);

  const closeBackfill = useCallback(() => {
    if (onCloseBackfill) {
      onCloseBackfill();
    } else {
      setLocalBackfillOpen(false);
    }
  }, [onCloseBackfill]);

  const buildQuery = useCallback(
    (cursor?: { startedAtMs: number; id: string }) => {
      const now = new Date();
      const { todayStartMs, weekStartMs } = getLocalDayAndWeekBounds(now);
      const { rangeStartMs, rangeEndMs } = getHistoryDateRangeBounds(
        extraFilters.datePreset,
        extraFilters.monthValue,
        now
      );
      return {
        tagId: selectedFilter,
        statusFilter: extraFilters.statusFilter,
        interruptReasonId: extraFilters.interruptReasonId,
        rangeStartMs,
        rangeEndMs,
        search: extraFilters.search.trim() || null,
        todayStartMs,
        weekStartMs,
        cursorStartedAtMs: cursor?.startedAtMs ?? null,
        cursorId: cursor?.id ?? null,
        limit: HISTORY_PAGE_SIZE,
      };
    },
    [extraFilters, selectedFilter]
  );

  const loadHistory = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoadMoreError(null);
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
      setData(EMPTY_HISTORY);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const payload = await bridge.getHistory(buildQuery());
      if (seq !== requestSeqRef.current) return;
      setData(payload);
    } catch (e) {
      if (seq !== requestSeqRef.current) return;
      setError(e instanceof Error ? e.message : "暂时无法读取本地数据");
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [bridge, buildQuery, previewState]);

  const handleLoadMore = useCallback(async () => {
    if (loading || loadingMore || !data.hasMore || data.sessions.length === 0) {
      return;
    }
    const seq = requestSeqRef.current;
    const last = data.sessions[data.sessions.length - 1];
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const next = await bridge.getHistory(
        buildQuery({ startedAtMs: last.startedAtMs, id: last.id })
      );
      if (seq !== requestSeqRef.current) return;
      setData((prev) => {
        const seen = new Set(prev.sessions.map((s) => s.id));
        const merged = [
          ...prev.sessions,
          ...next.sessions.filter((s) => !seen.has(s.id)),
        ];
        return {
          ...next,
          sessions: merged,
        };
      });
    } catch (e) {
      if (seq !== requestSeqRef.current) return;
      setLoadMoreError(e instanceof Error ? e.message : "加载更多记录失败");
    } finally {
      if (seq === requestSeqRef.current) {
        setLoadingMore(false);
      }
    }
  }, [bridge, buildQuery, data.hasMore, data.sessions, loading, loadingMore]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, tags, refreshTick]);

  useEffect(() => {
    if (
      selectedFilter !== null &&
      selectedFilter !== "__untagged__" &&
      !tags.some((t) => t.id === selectedFilter)
    ) {
      setSelectedFilter(null);
    }
  }, [selectedFilter, tags]);

  const activeFilterTags = useMemo(
    () => tags.filter((t) => t.archivedAtMs === null),
    [tags]
  );

  // Archived matters with historical sessions remain filterable at the tail of the rail
  // while staying hidden from daily timer selection.
  // See ADR 2026-12-18-matter-management-and-dialog-redesign.
  const archivedFilterTags = useMemo(() => {
    const usedSet = new Set(data.usedTagIds);
    return tags.filter((t) => t.archivedAtMs !== null && usedSet.has(t.id));
  }, [tags, data.usedTagIds]);

  const hasExtraFilters = hasActiveHistoryFilters(extraFilters);
  const hasAnyFilter = selectedFilter !== null || hasExtraFilters;

  const activeFilterChips = useMemo(() => {
    const chips: string[] = [];
    if (extraFilters.datePreset !== "all") {
      chips.push(
        getHistoryDatePresetLabel(
          extraFilters.datePreset,
          extraFilters.monthValue
        )
      );
    }
    if (extraFilters.statusFilter !== "all") {
      chips.push(STATUS_LABEL[extraFilters.statusFilter]);
    }
    if (extraFilters.interruptReasonId !== null) {
      if (extraFilters.interruptReasonId === UNSPECIFIED_INTERRUPT_REASON_ID) {
        chips.push("早退原因：未记录原因");
      } else {
        const reasonName = interruptReasons.find(
          (r) => r.id === extraFilters.interruptReasonId
        )?.name;
        if (reasonName) {
          chips.push(`早退原因：${reasonName}`);
        }
      }
    }
    const trimmedSearch = extraFilters.search.trim();
    if (trimmedSearch) {
      chips.push(`备注含“${trimmedSearch}”`);
    }
    return chips;
  }, [extraFilters, interruptReasons]);

  const clearAllFilters = () => {
    setSelectedFilter(null);
    setExtraFilters(createDefaultHistoryFilters());
  };

  const handleConfirmDeleteSession = async () => {
    if (!pendingDeleteSession) return;
    const deleted = pendingDeleteSession;
    setDeletingSession(true);
    try {
      await bridge.deleteSession(deleted.id);
      setPendingDeleteSession(null);
      setEditingSession(null);
      onSessionDeleted?.(deleted);
      onDataMutated?.();
      await loadHistory();
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除记录失败，请重试");
    } finally {
      setDeletingSession(false);
    }
  };

  const handleSubmitBackfill = async (
    startedAtMs: number,
    durationMin: number,
    tagId: string | null,
    note: string | null
  ) => {
    await bridge.createManualSession(startedAtMs, durationMin, tagId, note);
    onDataMutated?.();
    const filterExcludesNew =
      (selectedFilter === "__untagged__" && tagId !== null) ||
      (selectedFilter !== null &&
        selectedFilter !== "__untagged__" &&
        selectedFilter !== tagId) ||
      hasExtraFilters;
    if (filterExcludesNew) {
      clearAllFilters();
    } else {
      await loadHistory();
    }
  };

  const handleUpdateSession = async (input: UpdateSessionInput) => {
    await bridge.updateSession(input);
    onDataMutated?.();
    await loadHistory();
  };

  const initialBackfillTagId = useMemo(() => {
    if (
      selectedFilter !== null &&
      selectedFilter !== "__untagged__" &&
      activeFilterTags.some((t) => t.id === selectedFilter)
    ) {
      return selectedFilter;
    }
    return null;
  }, [selectedFilter, activeFilterTags]);

  const isGlobalEmpty =
    !loading && !error && !hasAnyFilter && data.sessions.length === 0;

  const isFilteredEmpty =
    !loading && !error && hasAnyFilter && data.sessions.length === 0;

  return (
    <div className="mx-auto flex w-full max-w-[820px] flex-1 flex-col gap-6 pt-4 pb-8">
      {/* Error banner */}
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
              void loadHistory();
            }}
            className="inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 text-xs font-semibold text-danger-fg transition-colors duration-150 hover:bg-surface-raised/60"
          >
            重新加载
          </motion.button>
        </div>
      )}

      {/* Global Empty State (hides filters & redundant summary per design system) */}
      {isGlobalEmpty ? (
        <section
          aria-label="空记录状态"
          className="flex flex-1 flex-col items-center justify-center px-4 py-16 text-center"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-border bg-accent-subtle text-text-muted">
            <Clock className="h-7 w-7" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <h2 className="mt-5 text-lg font-semibold text-text">
            还没有专注记录
          </h2>
          <p className="mt-2 max-w-[260px] text-sm text-text-secondary">
            选一个顺手的时长，开始第一段专注。
          </p>
          <div className="mt-6 flex items-center gap-3">
            <motion.button
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={() => {
                hapticTap(bridge);
                onGoToTimer();
              }}
              className="inline-flex h-[48px] items-center justify-center rounded-full bg-accent px-7 text-sm font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover md:h-[40px] md:rounded-[8px] md:px-6"
              style={{ boxShadow: "var(--shadow-sm)" }}
            >
              去专注
            </motion.button>
            <motion.button
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={() => {
                hapticTap(bridge);
                openBackfill();
              }}
              className="inline-flex h-[48px] items-center justify-center rounded-full border border-border bg-surface-raised px-6 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text md:h-[40px] md:rounded-[8px] md:px-5"
            >
              补记一条
            </motion.button>
          </div>
        </section>
      ) : !error ? (
        <>
          {/* Today & Week Unified Summary Card */}
          <SummaryCard summary={data.summary} loading={loading} />

          {/* Matter Filter Bar + Desktop Inline Search/Status Toolbar */}
          {!loading && (
            <div className="flex flex-col gap-2.5">
              {/* Inline desktop search + status filter row (mutually exclusive with mobile icon controls) */}
              {isWide && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    {onReturnToStats && (
                      <button
                        type="button"
                        onClick={onReturnToStats}
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[8px] border border-border bg-surface-raised px-2.5 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.85} />
                        <span>返回统计</span>
                      </button>
                    )}

                    <div className="relative flex h-8 w-56 items-center rounded-[8px] border border-border-strong bg-surface-raised transition-colors duration-150 focus-within:border-text">
                      <Search
                        className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-text-muted"
                        strokeWidth={1.85}
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        aria-label="搜索专注备注"
                        value={extraFilters.search}
                        placeholder="搜索备注关键词…"
                        onChange={(e) =>
                          setExtraFilters((prev) => ({
                            ...prev,
                            search: e.target.value,
                          }))
                        }
                        className="h-full w-full bg-transparent pl-8 pr-7 text-xs text-text placeholder:text-text-muted"
                      />
                      {extraFilters.search && (
                        <button
                          type="button"
                          aria-label="清除搜索"
                          onClick={() =>
                            setExtraFilters((prev) => ({ ...prev, search: "" }))
                          }
                          className="absolute right-1.5 inline-flex h-5 w-5 items-center justify-center rounded-[6px] text-text-muted hover:bg-surface-sunken hover:text-text"
                        >
                          <X className="h-3 w-3" strokeWidth={2} />
                        </button>
                      )}
                    </div>

                    <div
                      role="group"
                      aria-label="按状态筛选"
                      className="inline-flex items-center gap-0.5 rounded-[8px] border border-border bg-surface-sunken p-0.5"
                    >
                      {(
                        [
                          { value: "all", label: "全部" },
                          { value: "completed", label: "已完成" },
                          { value: "overtime", label: "含心流" },
                          { value: "early_ended", label: "提前结束" },
                        ] as const
                      ).map((opt) => {
                        const active = extraFilters.statusFilter === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setExtraFilters((prev) => ({
                                ...prev,
                                statusFilter: opt.value,
                              }))
                            }
                            className={`inline-flex h-7 items-center rounded-[6px] px-2.5 text-xs transition-colors duration-150 ${
                              active
                                ? "bg-surface-raised font-semibold text-text"
                                : "font-medium text-text-muted hover:text-text-secondary"
                            }`}
                            style={
                              active ? { boxShadow: "var(--shadow-sm)" } : undefined
                            }
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setFilterDialogOpen(true)}
                    className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[8px] border px-2.5 text-xs font-medium transition-colors duration-150 ${
                      extraFilters.datePreset !== "all" ||
                      extraFilters.interruptReasonId !== null
                        ? "border-border-strong bg-accent-subtle text-text"
                        : "border-border bg-surface-raised text-text-secondary hover:bg-accent-subtle hover:text-text"
                    }`}
                  >
                    <ListFilter className="h-3.5 w-3.5" strokeWidth={1.85} />
                    <span>
                      {extraFilters.datePreset !== "all"
                        ? getHistoryDatePresetLabel(
                            extraFilters.datePreset,
                            extraFilters.monthValue
                          )
                        : "更多筛选"}
                    </span>
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1.5">
                <LayoutGroup id="history-tag-filters">
                  <div
                    className="no-scrollbar flex flex-1 items-center gap-2 overflow-x-auto py-0.5 md:gap-1.5"
                    role="tablist"
                    aria-label="按事项筛选专注记录"
                  >
                    <motion.button
                      type="button"
                      role="tab"
                      aria-selected={selectedFilter === null}
                      whileTap={SNAPPY_TAP}
                      onClick={() => {
                        hapticTap(bridge);
                        setSelectedFilter(null);
                      }}
                      className={`relative inline-flex min-h-[40px] shrink-0 items-center rounded-full px-3.5 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                        selectedFilter === null
                          ? "font-semibold text-accent-fg"
                          : "bg-accent-subtle font-medium text-text-secondary hover:text-text"
                      }`}
                    >
                      {selectedFilter === null && (
                        <motion.span
                          layout="position"
                          layoutId="history-filter-active"
                          transition={INDICATOR_SPRING}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-full bg-accent md:rounded-[6px]"
                        />
                      )}
                      <span className="relative z-10">全部</span>
                    </motion.button>

                    <motion.button
                      type="button"
                      role="tab"
                      aria-selected={selectedFilter === "__untagged__"}
                      whileTap={SNAPPY_TAP}
                      onClick={() => {
                        hapticTap(bridge);
                        setSelectedFilter("__untagged__");
                      }}
                      className={`relative inline-flex min-h-[40px] shrink-0 items-center rounded-full px-3.5 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                        selectedFilter === "__untagged__"
                          ? "font-semibold text-accent-fg"
                          : "bg-accent-subtle font-medium text-text-secondary hover:text-text"
                      }`}
                    >
                      {selectedFilter === "__untagged__" && (
                        <motion.span
                          layout="position"
                          layoutId="history-filter-active"
                          transition={INDICATOR_SPRING}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-full bg-accent md:rounded-[6px]"
                        />
                      )}
                      <span className="relative z-10">无事项</span>
                    </motion.button>

                    {activeFilterTags.map((tag) => {
                      const active = selectedFilter === tag.id;
                      return (
                        <motion.button
                          key={tag.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          title={tag.name}
                          whileTap={SNAPPY_TAP}
                          onClick={() => {
                            hapticTap(bridge);
                            setSelectedFilter(tag.id);
                          }}
                          className={`relative inline-flex min-h-[40px] max-w-[140px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                            active
                              ? "font-semibold text-accent-fg"
                              : "bg-accent-subtle font-medium text-text-secondary hover:text-text"
                          }`}
                        >
                          {active && (
                            <motion.span
                              layout="position"
                              layoutId="history-filter-active"
                              transition={INDICATOR_SPRING}
                              aria-hidden="true"
                              className="absolute inset-0 rounded-full bg-accent md:rounded-[6px]"
                            />
                          )}
                          <span
                            className="relative z-10 h-2 w-2 shrink-0 rounded-full"
                            style={{
                              backgroundColor: active
                                ? "currentColor"
                                : TAG_COLOR_VAR[tag.colorKey],
                            }}
                            aria-hidden="true"
                          />
                          <span className="relative z-10 truncate">{tag.name}</span>
                        </motion.button>
                      );
                    })}

                    {archivedFilterTags.map((tag) => {
                      const active = selectedFilter === tag.id;
                      return (
                        <motion.button
                          key={tag.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          title={`${tag.name}（已归档）`}
                          whileTap={SNAPPY_TAP}
                          onClick={() => {
                            hapticTap(bridge);
                            setSelectedFilter(tag.id);
                          }}
                          className={`relative inline-flex min-h-[40px] max-w-[152px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                            active
                              ? "font-semibold text-accent-fg"
                              : "border border-border bg-surface font-medium text-text-muted hover:text-text-secondary"
                          }`}
                        >
                          {active && (
                            <motion.span
                              layout="position"
                              layoutId="history-filter-active"
                              transition={INDICATOR_SPRING}
                              aria-hidden="true"
                              className="absolute inset-0 rounded-full bg-accent md:rounded-[6px]"
                            />
                          )}
                          <Archive
                            className="relative z-10 h-3 w-3 shrink-0"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                          <span className="relative z-10 truncate">{tag.name}</span>
                        </motion.button>
                      );
                    })}
                  </div>
                </LayoutGroup>

                {!isWide && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    <motion.button
                      type="button"
                      whileTap={SNAPPY_TAP}
                      onClick={() => {
                        hapticTap(bridge);
                        setFilterDialogOpen(true);
                      }}
                      aria-label={
                        hasExtraFilters ? "筛选记录（已启用筛选条件）" : "筛选记录"
                      }
                      title="筛选"
                      className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors duration-150 hover:bg-accent-subtle hover:text-text ${
                        hasExtraFilters ? "text-text" : "text-text-muted"
                      }`}
                    >
                      <ListFilter className="h-4 w-4" strokeWidth={1.85} />
                      {hasExtraFilters && (
                        <span
                          aria-hidden="true"
                          className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-accent ring-2 ring-surface"
                        />
                      )}
                    </motion.button>

                    <motion.button
                      type="button"
                      whileTap={SNAPPY_TAP}
                      onClick={() => {
                        hapticTap(bridge);
                        onOpenMatters();
                      }}
                      aria-label="管理事项"
                      title="管理事项"
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
                    >
                      <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />
                    </motion.button>
                  </div>
                )}
              </div>

              {activeFilterChips.length > 0 && (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-sunken px-3 py-2 text-xs text-text-secondary md:rounded-[8px]"
                  aria-label="当前已启用的筛选条件"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {activeFilterChips.map((chip) => (
                      <span
                        key={chip}
                        className="truncate rounded-full bg-surface-raised px-2.5 py-0.5 font-medium text-text-secondary md:rounded-[6px]"
                      >
                        {chip}
                      </span>
                    ))}
                    <span className="tabular-digits text-text-muted">
                      共 {data.totalCount} 条
                    </span>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap(bridge);
                      setExtraFilters(createDefaultHistoryFilters());
                    }}
                    className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-full px-2 font-medium text-text-secondary transition-colors duration-150 hover:text-text md:rounded-[6px]"
                  >
                    <X className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                    <span>清除</span>
                  </motion.button>
                </div>
              )}
            </div>
          )}

          {/* Filtered Empty vs Session Timeline */}
          {isFilteredEmpty ? (
            <div className="surface-card flex flex-col items-center px-6 py-10 text-center">
              <p className="text-sm font-medium text-text-secondary">
                该筛选条件下暂无专注记录
              </p>
              <motion.button
                type="button"
                whileTap={SNAPPY_TAP}
                onClick={() => {
                  hapticTap(bridge);
                  clearAllFilters();
                }}
                className="mt-4 inline-flex min-h-[40px] items-center rounded-full bg-accent-subtle px-5 text-xs font-semibold text-text transition-colors duration-150 hover:bg-border md:min-h-[34px] md:rounded-[8px] md:px-4"
              >
                清除全部筛选
              </motion.button>
            </div>
          ) : (
            <SessionTimeline
              sessions={data.sessions}
              loading={loading}
              hasMore={data.hasMore}
              loadingMore={loadingMore}
              loadMoreError={loadMoreError}
              onSelectSession={setEditingSession}
              onLoadMore={() => void handleLoadMore()}
            />
          )}
        </>
      ) : null}

      {/* Manual Backfill Session Dialog */}
      <SessionFormDialog
        mode="create"
        open={isBackfillOpen}
        tags={tags}
        defaultDurationMin={defaultDurationMin}
        quickDurationsMin={quickDurationsMin}
        initialTagId={initialBackfillTagId}
        onCreate={handleSubmitBackfill}
        onClose={closeBackfill}
      />

      {/* Edit Session Dialog */}
      <SessionFormDialog
        mode="edit"
        open={editingSession !== null}
        session={editingSession}
        tags={tags}
        interruptReasons={interruptReasons}
        quickDurationsMin={quickDurationsMin}
        onUpdate={handleUpdateSession}
        onRequestDelete={(session) => setPendingDeleteSession(session)}
        onClose={() => setEditingSession(null)}
      />

      {/* Multi-dimensional Filter Dialog */}
      <HistoryFilterDialog
        open={filterDialogOpen}
        value={extraFilters}
        interruptReasons={interruptReasons}
        usedInterruptReasonIds={data.usedInterruptReasonIds}
        onApply={setExtraFilters}
        onClose={() => setFilterDialogOpen(false)}
      />

      {/* Delete Session Confirmation Sheet */}
      <DeleteSessionConfirmSheet
        session={pendingDeleteSession}
        deleting={deletingSession}
        onConfirm={() => void handleConfirmDeleteSession()}
        onCancel={() => setPendingDeleteSession(null)}
      />
    </div>
  );
}
