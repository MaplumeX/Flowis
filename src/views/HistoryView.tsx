import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Clock,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { DeleteSessionConfirmSheet } from "../components/DeleteSessionConfirmSheet";
import {
  DropdownSelect,
  type DropdownOption,
} from "../components/DropdownSelect";
import { MonthPicker } from "../components/MonthPicker";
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
  toLocalMonthInputValue,
} from "../lib/format";
import { useIsWideViewport } from "../hooks/useIsWideViewport";
import { hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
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
  type HistoryCustomDateRange,
  type HistoryDatePreset,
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
  initialCustomRange?: HistoryCustomDateRange | null;
  defaultDurationMin?: number;
  quickDurationsMin?: readonly number[];
  backfillOpen?: boolean;
  refreshTick?: number;
  onOpenBackfill?: () => void;
  onCloseBackfill?: () => void;
  onSessionDeleted?: (session: FocusSession) => void;
  onDataMutated?: () => void;
  onCreateInterruptReason?: (name: string) => Promise<InterruptReason>;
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
  filteredFocusSec: 0,
  filteredOvertimeSec: 0,
};

const STATUS_LABEL: Record<SessionStatusFilter, string> = {
  all: "全部状态",
  completed: "已完成",
  overtime: "含心流",
  early_ended: "提前结束",
};

const DATE_PRESET_OPTIONS: readonly {
  value: HistoryDatePreset;
  label: string;
}[] = [
  { value: "all", label: "全部时间" },
  { value: "today", label: "今天" },
  { value: "last_7d", label: "近 7 天" },
  { value: "last_30d", label: "近 30 天" },
  { value: "month", label: "指定月份" },
];

const STATUS_OPTIONS: readonly {
  value: SessionStatusFilter;
  label: string;
}[] = [
  { value: "all", label: "全部状态" },
  { value: "completed", label: "已完成" },
  { value: "overtime", label: "含心流" },
  { value: "early_ended", label: "提前结束" },
];

// Borderless editorial timeline view with a single hairline filter bar: replaces the
// horizontal pill carousel and boxed cards with compact inline dropdown triggers across
// mobile and desktop inside a bounded 720px reading column.
// See ADR 2026-12-21-history-daily-ledger-redesign.
export function HistoryView({
  bridge,
  tags,
  interruptReasons = [],
  previewStateOverride,
  initialFilter,
  initialStatusFilter,
  initialInterruptReasonId,
  initialCustomRange,
  defaultDurationMin = 25,
  quickDurationsMin = DEFAULT_QUICK_DURATIONS_MIN,
  backfillOpen: controlledBackfillOpen,
  refreshTick = 0,
  onOpenBackfill,
  onCloseBackfill,
  onSessionDeleted,
  onDataMutated,
  onCreateInterruptReason,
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
    customRange: initialCustomRange ?? null,
  }));
  const [filterDialogOpen, setFilterDialogOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialFilter !== undefined) {
      setSelectedFilter(initialFilter);
    }
  }, [initialFilter]);

  useEffect(() => {
    if (
      initialStatusFilter === undefined &&
      initialInterruptReasonId === undefined &&
      initialCustomRange === undefined
    ) {
      return;
    }
    setExtraFilters({
      ...createDefaultHistoryFilters(),
      statusFilter: initialStatusFilter ?? "all",
      interruptReasonId: initialInterruptReasonId ?? null,
      customRange: initialCustomRange ?? null,
    });
  }, [initialStatusFilter, initialInterruptReasonId, initialCustomRange]);

  useEffect(() => {
    if (isWide && filterDialogOpen) {
      setFilterDialogOpen(false);
    }
  }, [isWide, filterDialogOpen]);

  const [data, setData] = useState<HistoryPayload>(EMPTY_HISTORY);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [editingSession, setEditingSession] = useState<FocusSession | null>(
    null
  );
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
      const { rangeStartMs, rangeEndMs } = extraFilters.customRange
        ? {
            rangeStartMs: extraFilters.customRange.startMs,
            rangeEndMs: extraFilters.customRange.endMs,
          }
        : getHistoryDateRangeBounds(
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
      setHasLoadedOnce(false);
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
      setHasLoadedOnce(true);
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
      setHasLoadedOnce(true);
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
    if (
      loading ||
      loadingMore ||
      !data.hasMore ||
      data.sessions.length === 0
    ) {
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

  // Archived matters with historical sessions remain filterable while staying hidden from timer selection.
  // See ADR 2026-12-18-matter-management-and-dialog-redesign.
  const archivedFilterTags = useMemo(() => {
    const usedSet = new Set(data.usedTagIds);
    return tags.filter((t) => t.archivedAtMs !== null && usedSet.has(t.id));
  }, [tags, data.usedTagIds]);

  const selectedTag = useMemo(() => {
    if (!selectedFilter || selectedFilter === "__untagged__") return null;
    return tags.find((t) => t.id === selectedFilter) ?? null;
  }, [selectedFilter, tags]);

  const matterTriggerLabel = useMemo(() => {
    if (selectedFilter === null) return "全部事项";
    if (selectedFilter === "__untagged__") return "无事项";
    return selectedTag?.name ?? "全部事项";
  }, [selectedFilter, selectedTag]);

  const [localCreatedReasons, setLocalCreatedReasons] = useState<
    InterruptReason[]
  >([]);

  const effectiveInterruptReasons = useMemo(() => {
    if (localCreatedReasons.length === 0) return interruptReasons;
    const seen = new Set(interruptReasons.map((r) => r.id));
    return [
      ...interruptReasons,
      ...localCreatedReasons.filter((r) => !seen.has(r.id)),
    ];
  }, [interruptReasons, localCreatedReasons]);

  const activeInterruptReasons = useMemo(
    () => effectiveInterruptReasons.filter((r) => r.archivedAtMs === null),
    [effectiveInterruptReasons]
  );

  const archivedFilterReasons = useMemo(() => {
    const usedSet = new Set(data.usedInterruptReasonIds);
    return effectiveInterruptReasons.filter(
      (r) => r.archivedAtMs !== null && usedSet.has(r.id)
    );
  }, [effectiveInterruptReasons, data.usedInterruptReasonIds]);

  const showDesktopReasonSelect =
    (extraFilters.statusFilter === "all" ||
      extraFilters.statusFilter === "early_ended") &&
    (activeInterruptReasons.length > 0 ||
      archivedFilterReasons.length > 0 ||
      extraFilters.statusFilter === "early_ended");

  const reasonTriggerLabel = useMemo(() => {
    if (extraFilters.interruptReasonId === null) return "全部早退原因";
    if (extraFilters.interruptReasonId === UNSPECIFIED_INTERRUPT_REASON_ID) {
      return "未记录原因";
    }
    return (
      effectiveInterruptReasons.find(
        (r) => r.id === extraFilters.interruptReasonId
      )?.name ?? "全部早退原因"
    );
  }, [extraFilters.interruptReasonId, effectiveInterruptReasons]);

  const dateTriggerLabel = useMemo(
    () =>
      extraFilters.customRange
        ? extraFilters.customRange.label
        : getHistoryDatePresetLabel(
            extraFilters.datePreset,
            extraFilters.monthValue
          ),
    [extraFilters.customRange, extraFilters.datePreset, extraFilters.monthValue]
  );

  const hasExtraFilters = hasActiveHistoryFilters(extraFilters);
  const hasAnyFilter = selectedFilter !== null || hasExtraFilters;

  const activeFilterChips = useMemo(() => {
    const chips: string[] = [];
    if (extraFilters.customRange) {
      chips.push(extraFilters.customRange.label);
    } else if (extraFilters.datePreset !== "all") {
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
        const reasonName = effectiveInterruptReasons.find(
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
  }, [extraFilters, effectiveInterruptReasons]);

  const activeExtraFilterCount = activeFilterChips.length;
  const maxMonth = toLocalMonthInputValue(Date.now());

  const clearAllFilters = () => {
    setSelectedFilter(null);
    setExtraFilters(createDefaultHistoryFilters());
    setMobileSearchOpen(false);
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

  const handleCreateInterruptReason = useCallback(
    async (name: string) => {
      if (onCreateInterruptReason) {
        return await onCreateInterruptReason(name);
      }
      const created = await bridge.createInterruptReason(name);
      setLocalCreatedReasons((prev) =>
        prev.some((r) => r.id === created.id) ? prev : [...prev, created]
      );
      onDataMutated?.();
      return created;
    },
    [bridge, onCreateInterruptReason, onDataMutated]
  );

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

  const showInitialSkeleton = loading && !hasLoadedOnce;

  const isGlobalEmpty =
    !loading && !error && !hasAnyFilter && data.sessions.length === 0;

  const isFilteredEmpty =
    !loading && !error && hasAnyFilter && data.sessions.length === 0;

  const showMobileInlineSearch =
    !isWide && (mobileSearchOpen || extraFilters.search.trim().length > 0);

  const matterDropdownOptions = useMemo<DropdownOption[]>(() => {
    const opts: DropdownOption[] = [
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
    return opts;
  }, [activeFilterTags, archivedFilterTags]);

  const dateDropdownOptions = useMemo<DropdownOption[]>(() => {
    const base = DATE_PRESET_OPTIONS.map((opt) => ({
      value: opt.value,
      label: opt.label,
    }));
    if (extraFilters.customRange) {
      return [
        { value: "__custom__", label: extraFilters.customRange.label },
        ...base,
      ];
    }
    return base;
  }, [extraFilters.customRange]);

  const statusDropdownOptions = useMemo<DropdownOption[]>(
    () => STATUS_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label })),
    []
  );

  const reasonDropdownOptions = useMemo<DropdownOption[]>(() => {
    return [
      { value: "", label: "全部早退原因" },
      { value: UNSPECIFIED_INTERRUPT_REASON_ID, label: "未记录原因" },
      ...activeInterruptReasons.map((reason) => ({
        value: reason.id,
        label: reason.name,
      })),
      ...archivedFilterReasons.map((reason) => ({
        value: reason.id,
        label: `${reason.name}（已归档）`,
        archived: true,
        group: "已归档",
      })),
    ];
  }, [activeInterruptReasons, archivedFilterReasons]);

  const mobileSecondaryChips = useMemo(() => {
    const chips: string[] = [];
    if (extraFilters.statusFilter !== "all") {
      chips.push(STATUS_LABEL[extraFilters.statusFilter]);
    }
    if (extraFilters.interruptReasonId !== null) {
      if (extraFilters.interruptReasonId === UNSPECIFIED_INTERRUPT_REASON_ID) {
        chips.push("早退原因：未记录原因");
      } else {
        const reasonName = effectiveInterruptReasons.find(
          (r) => r.id === extraFilters.interruptReasonId
        )?.name;
        if (reasonName) {
          chips.push(`早退原因：${reasonName}`);
        }
      }
    }
    const trimmed = extraFilters.search.trim();
    if (trimmed && !showMobileInlineSearch) {
      chips.push(`备注含“${trimmed}”`);
    }
    return chips;
  }, [extraFilters, effectiveInterruptReasons, showMobileInlineSearch]);

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col gap-4 pt-3 pb-8">
      {/* Error banner */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-danger-border bg-danger-subtle px-4 py-3.5 text-sm text-danger-fg md:rounded-[8px]"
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
            className="inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 text-xs font-semibold text-danger-fg transition-colors duration-150 hover:bg-surface-raised/60 md:min-h-[32px] md:rounded-[6px]"
          >
            重新加载
          </motion.button>
        </div>
      )}

      {/* Global Empty State (hides filters & masthead per design system) */}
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
          {/* Borderless Editorial Masthead */}
          <SummaryCard
            summary={data.summary}
            loading={showInitialSkeleton}
            filtered={hasAnyFilter}
            filteredCount={data.totalCount}
            filteredFocusSec={data.filteredFocusSec}
            filteredOvertimeSec={data.filteredOvertimeSec}
            onClearFilters={clearAllFilters}
          />

          {/* Single Hairline Filter Toolbar (zero pill carousel, zero boxed cards) */}
          {showInitialSkeleton ? (
            <div
              className="flex items-center justify-between border-y border-border py-2.5"
              aria-hidden="true"
            >
              <div className="flex items-center gap-4">
                <div className="h-4 w-16 animate-pulse rounded-md bg-accent-subtle" />
                <div className="h-4 w-16 animate-pulse rounded-md bg-accent-subtle" />
              </div>
              <div className="h-4 w-12 animate-pulse rounded-md bg-accent-subtle" />
            </div>
          ) : (
            <div className="flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-y border-border py-1 md:py-1.5">
                {/* Left filter dropdown triggers */}
                <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
                  {isWide && onReturnToStats && (
                    <button
                      type="button"
                      onClick={onReturnToStats}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[6px] pr-2 text-xs font-medium text-text-secondary transition-colors duration-150 hover:text-text"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.85} />
                      <span>返回统计</span>
                    </button>
                  )}

                  {/* Matter custom dropdown */}
                  <DropdownSelect
                    ariaLabel="按事项筛选专注记录"
                    value={selectedFilter ?? ""}
                    options={matterDropdownOptions}
                    triggerLabel={matterTriggerLabel}
                    active={selectedFilter !== null}
                    maxTriggerWidthClass="max-w-[152px]"
                    minMenuWidth={196}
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
                      setSelectedFilter(val === "" ? null : val);
                    }}
                  />

                  {/* Time range custom dropdown */}
                  <DropdownSelect
                    ariaLabel="按时间范围筛选"
                    value={
                      extraFilters.customRange
                        ? "__custom__"
                        : extraFilters.datePreset
                    }
                    options={dateDropdownOptions}
                    triggerLabel={
                      isWide &&
                      !extraFilters.customRange &&
                      extraFilters.datePreset === "month"
                        ? "指定月份"
                        : dateTriggerLabel
                    }
                    active={
                      extraFilters.customRange !== null ||
                      extraFilters.datePreset !== "all"
                    }
                    maxTriggerWidthClass="max-w-[168px]"
                    minMenuWidth={156}
                    onChange={(val) => {
                      if (val === "__custom__") return;
                      hapticTap(bridge);
                      const nextPreset = val as HistoryDatePreset;
                      setExtraFilters((prev) => ({
                        ...prev,
                        datePreset: nextPreset,
                        customRange: null,
                        monthValue:
                          nextPreset === "month" && !prev.monthValue
                            ? toLocalMonthInputValue(Date.now())
                            : prev.monthValue,
                      }));
                    }}
                  />

                  {/* Desktop inline month picker when month preset active */}
                  {isWide &&
                    !extraFilters.customRange &&
                    extraFilters.datePreset === "month" && (
                    <MonthPicker
                      variant="inline"
                      ariaLabel="选择筛选月份"
                      max={maxMonth}
                      value={extraFilters.monthValue}
                      onChange={(nextMonth) =>
                        setExtraFilters((prev) => ({
                          ...prev,
                          monthValue: nextMonth,
                        }))
                      }
                    />
                  )}

                  {/* Desktop inline Status custom dropdown */}
                  {isWide && (
                    <DropdownSelect
                      ariaLabel="按状态筛选"
                      value={extraFilters.statusFilter}
                      options={statusDropdownOptions}
                      triggerLabel={STATUS_LABEL[extraFilters.statusFilter]}
                      active={extraFilters.statusFilter !== "all"}
                      minMenuWidth={148}
                      onChange={(val) => {
                        const nextStatus = val as SessionStatusFilter;
                        setExtraFilters((prev) => ({
                          ...prev,
                          statusFilter: nextStatus,
                          interruptReasonId:
                            nextStatus === "completed" ||
                            nextStatus === "overtime"
                              ? null
                              : prev.interruptReasonId,
                        }));
                      }}
                    />
                  )}

                  {/* Desktop inline Interruption Reason custom dropdown */}
                  {isWide && showDesktopReasonSelect && (
                    <DropdownSelect
                      ariaLabel="按早退原因筛选"
                      value={extraFilters.interruptReasonId ?? ""}
                      options={reasonDropdownOptions}
                      triggerLabel={reasonTriggerLabel}
                      active={extraFilters.interruptReasonId !== null}
                      maxTriggerWidthClass="max-w-[168px]"
                      minMenuWidth={184}
                      onChange={(val) => {
                        const nextVal = val || null;
                        setExtraFilters((prev) => ({
                          ...prev,
                          statusFilter:
                            nextVal !== null
                              ? "early_ended"
                              : prev.statusFilter,
                          interruptReasonId: nextVal,
                        }));
                      }}
                    />
                  )}
                </div>

                {/* Right controls: borderless search on desktop, compact search + filter on mobile */}
                {isWide ? (
                  <div className="relative flex h-8 w-[184px] shrink-0 items-center border-b border-transparent transition-colors duration-150 focus-within:border-text">
                    <Search
                      className="pointer-events-none absolute left-0.5 h-3.5 w-3.5 text-text-muted"
                      strokeWidth={1.85}
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      aria-label="搜索专注备注"
                      value={extraFilters.search}
                      placeholder="搜索备注…"
                      onChange={(e) =>
                        setExtraFilters((prev) => ({
                          ...prev,
                          search: e.target.value,
                        }))
                      }
                      className="h-full w-full bg-transparent pl-6 pr-6 text-xs text-text placeholder:text-text-muted"
                    />
                    {extraFilters.search && (
                      <button
                        type="button"
                        aria-label="清除搜索"
                        onClick={() =>
                          setExtraFilters((prev) => ({ ...prev, search: "" }))
                        }
                        className="absolute right-0 inline-flex h-5 w-5 items-center justify-center rounded-[6px] text-text-muted hover:bg-accent-subtle hover:text-text"
                      >
                        <X className="h-3 w-3" strokeWidth={2} />
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex shrink-0 items-center gap-1">
                    <motion.button
                      type="button"
                      whileTap={SNAPPY_TAP}
                      aria-label="展开备注搜索"
                      aria-expanded={showMobileInlineSearch}
                      onClick={() => {
                        hapticTap(bridge);
                        setMobileSearchOpen((prev) => {
                          const next = !prev;
                          if (next) {
                            requestAnimationFrame(() =>
                              mobileSearchInputRef.current?.focus()
                            );
                          }
                          return next;
                        });
                      }}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-[8px] transition-colors duration-150 ${
                        showMobileInlineSearch
                          ? "text-text"
                          : "text-text-muted hover:bg-accent-subtle hover:text-text"
                      }`}
                    >
                      <Search className="h-4 w-4" strokeWidth={1.85} />
                    </motion.button>

                    <motion.button
                      type="button"
                      whileTap={SNAPPY_TAP}
                      onClick={() => {
                        hapticTap(bridge);
                        setFilterDialogOpen(true);
                      }}
                      aria-label={
                        activeExtraFilterCount > 0
                          ? `筛选记录（已启用 ${activeExtraFilterCount} 项筛选）`
                          : "筛选记录"
                      }
                      className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-xs transition-colors duration-150 hover:bg-accent-subtle ${
                        activeExtraFilterCount > 0
                          ? "font-semibold text-text"
                          : "font-medium text-text-secondary hover:text-text"
                      }`}
                    >
                      <SlidersHorizontal
                        className="h-3.5 w-3.5 shrink-0"
                        strokeWidth={1.85}
                        aria-hidden="true"
                      />
                      <span>筛选</span>
                      {activeExtraFilterCount > 0 && (
                        <span className="tabular-digits inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-accent-fg">
                          {activeExtraFilterCount}
                        </span>
                      )}
                    </motion.button>
                  </div>
                )}
              </div>

              {/* Mobile expandable borderless search row */}
              {showMobileInlineSearch && (
                <div className="relative flex items-center gap-2 border-b border-border py-2">
                  <Search
                    className="h-3.5 w-3.5 shrink-0 text-text-muted"
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                  <input
                    ref={mobileSearchInputRef}
                    type="text"
                    inputMode="search"
                    aria-label="搜索专注备注"
                    value={extraFilters.search}
                    placeholder="搜索备注关键词…"
                    onChange={(e) =>
                      setExtraFilters((prev) => ({
                        ...prev,
                        search: e.target.value,
                      }))
                    }
                    className="h-7 min-w-0 flex-1 bg-transparent text-xs text-text placeholder:text-text-muted"
                  />
                  <button
                    type="button"
                    aria-label="清除搜索"
                    onClick={() => {
                      setExtraFilters((prev) => ({ ...prev, search: "" }));
                      setMobileSearchOpen(false);
                    }}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-text-muted hover:bg-accent-subtle hover:text-text"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                </div>
              )}

              {/* Mobile inline month picker when month preset active */}
              {!isWide && extraFilters.datePreset === "month" && (
                <div className="flex items-center justify-between gap-3 border-b border-border py-2 text-xs">
                  <span className="font-medium text-text-muted">指定月份</span>
                  <MonthPicker
                    variant="inline"
                    align="end"
                    ariaLabel="选择筛选月份"
                    max={maxMonth}
                    value={extraFilters.monthValue}
                    onChange={(nextMonth) =>
                      setExtraFilters((prev) => ({
                        ...prev,
                        monthValue: nextMonth,
                      }))
                    }
                  />
                </div>
              )}

              {/* Mobile secondary active filter text line (status / early-exit reason) */}
              {!isWide && mobileSecondaryChips.length > 0 && (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 py-1.5 text-xs text-text-muted"
                  aria-label="当前已启用的筛选条件"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                    {mobileSecondaryChips.map((chip) => (
                      <span
                        key={chip}
                        className="truncate font-medium text-text-secondary"
                      >
                        {chip}
                      </span>
                    ))}
                  </div>
                  <motion.button
                    type="button"
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap(bridge);
                      setExtraFilters(createDefaultHistoryFilters());
                      setMobileSearchOpen(false);
                    }}
                    className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-[6px] px-1.5 font-medium text-text-secondary transition-colors duration-150 hover:text-text"
                  >
                    <X className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                    <span>清除</span>
                  </motion.button>
                </div>
              )}
            </div>
          )}

          {/* Filtered Empty vs Borderless Session Timeline */}
          {isFilteredEmpty ? (
            <div className="flex flex-col items-center py-14 text-center">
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
                className="mt-4 inline-flex min-h-[38px] items-center rounded-full border border-border px-4 text-xs font-semibold text-text transition-colors duration-150 hover:bg-accent-subtle md:min-h-[32px] md:rounded-[8px]"
              >
                清除全部筛选
              </motion.button>
            </div>
          ) : (
            <SessionTimeline
              sessions={data.sessions}
              loading={showInitialSkeleton}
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
        interruptReasons={effectiveInterruptReasons}
        onCreateInterruptReason={handleCreateInterruptReason}
        quickDurationsMin={quickDurationsMin}
        onUpdate={handleUpdateSession}
        onRequestDelete={(session) => setPendingDeleteSession(session)}
        onClose={() => setEditingSession(null)}
      />

      {/* Multi-dimensional Filter Dialog (mobile only; desktop renders inline controls) */}
      {!isWide && (
        <HistoryFilterDialog
          open={filterDialogOpen}
          value={extraFilters}
          interruptReasons={effectiveInterruptReasons}
          usedInterruptReasonIds={data.usedInterruptReasonIds}
          onApply={setExtraFilters}
          onClose={() => setFilterDialogOpen(false)}
        />
      )}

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
