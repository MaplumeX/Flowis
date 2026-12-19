import { useCallback, useEffect, useMemo, useState } from "react";
import { LayoutGroup, motion } from "motion/react";
import { AlertCircle, Archive, Clock, SlidersHorizontal } from "lucide-react";
import { BackfillSessionDialog } from "../components/BackfillSessionDialog";
import { DeleteSessionConfirmSheet } from "../components/DeleteSessionConfirmSheet";
import { SessionTimeline } from "../components/SessionTimeline";
import { SummaryCard } from "../components/SummaryCard";
import { getLocalDayAndWeekBounds } from "../lib/format";
import { hapticTap } from "../lib/haptics";
import { INDICATOR_SPRING, SNAPPY_TAP } from "../lib/motion";
import {
  getPreviewStateOverride,
  type FocusBridge,
} from "../lib/tauriBridge";
import {
  DEFAULT_QUICK_DURATIONS_MIN,
  TAG_COLOR_VAR,
  type FocusSession,
  type HistoryPayload,
  type Tag,
} from "../types/focus";

interface HistoryViewProps {
  bridge: FocusBridge;
  tags: Tag[];
  previewStateOverride?: string | null;
  initialFilter?: string | null;
  defaultDurationMin?: number;
  quickDurationsMin?: readonly number[];
  backfillOpen?: boolean;
  onOpenBackfill?: () => void;
  onCloseBackfill?: () => void;
  onOpenMatters: () => void;
  onOpenStats?: () => void;
  onGoToTimer: () => void;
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
};

export function HistoryView({
  bridge,
  tags,
  previewStateOverride,
  initialFilter,
  defaultDurationMin = 25,
  quickDurationsMin = DEFAULT_QUICK_DURATIONS_MIN,
  backfillOpen: controlledBackfillOpen,
  onOpenBackfill,
  onCloseBackfill,
  onOpenMatters,
  onOpenStats,
  onGoToTimer,
}: HistoryViewProps) {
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

  useEffect(() => {
    if (initialFilter !== undefined) {
      setSelectedFilter(initialFilter);
    }
  }, [initialFilter]);
  const [data, setData] = useState<HistoryPayload>(EMPTY_HISTORY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pendingDeleteSession, setPendingDeleteSession] =
    useState<FocusSession | null>(null);
  const [deletingSession, setDeletingSession] = useState(false);
  const [localBackfillOpen, setLocalBackfillOpen] = useState(false);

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

  const loadHistory = useCallback(async () => {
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
      const { todayStartMs, weekStartMs } = getLocalDayAndWeekBounds();
      const payload = await bridge.getHistory(
        selectedFilter,
        todayStartMs,
        weekStartMs
      );
      setData(payload);
    } catch (e) {
      setError(e instanceof Error ? e.message : "暂时无法读取本地数据");
    } finally {
      setLoading(false);
    }
  }, [bridge, previewState, selectedFilter]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, tags]);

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

  const handleConfirmDeleteSession = async () => {
    if (!pendingDeleteSession) return;
    setDeletingSession(true);
    try {
      await bridge.deleteSession(pendingDeleteSession.id);
      setPendingDeleteSession(null);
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
    tagId: string | null
  ) => {
    await bridge.createManualSession(startedAtMs, durationMin, tagId);
    const filterExcludesNew =
      (selectedFilter === "__untagged__" && tagId !== null) ||
      (selectedFilter !== null &&
        selectedFilter !== "__untagged__" &&
        selectedFilter !== tagId);
    if (filterExcludesNew) {
      setSelectedFilter(null);
    } else {
      await loadHistory();
    }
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
    !loading &&
    !error &&
    selectedFilter === null &&
    data.sessions.length === 0;

  const isFilteredEmpty =
    !loading &&
    !error &&
    selectedFilter !== null &&
    data.sessions.length === 0;

  return (
    <div className="flex flex-1 flex-col gap-6 pt-4 pb-8">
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
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-sunken text-text-muted">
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
              className="inline-flex h-[48px] items-center justify-center rounded-full bg-accent px-7 text-sm font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover"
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
              className="inline-flex h-[48px] items-center justify-center rounded-full border border-border bg-surface-raised px-6 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
            >
              补记一条
            </motion.button>
          </div>
        </section>
      ) : !error ? (
        <>
          {/* Today & Week Unified Summary Card */}
          <SummaryCard
            summary={data.summary}
            loading={loading}
            onOpenStats={
              onOpenStats
                ? () => {
                    hapticTap(bridge);
                    onOpenStats();
                  }
                : undefined
            }
          />

          {/* Matter Filter Bar (visible once there are sessions or active filters) */}
          {!loading && (
            <div className="flex items-center gap-2">
              <LayoutGroup id="history-tag-filters">
                <div
                  className="no-scrollbar flex flex-1 items-center gap-2 overflow-x-auto py-0.5"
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
                    className={`relative inline-flex min-h-[40px] shrink-0 items-center rounded-full px-3.5 text-xs transition-colors duration-150 ${
                      selectedFilter === null
                        ? "font-semibold text-accent-fg"
                        : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                    }`}
                  >
                    {selectedFilter === null && (
                      <motion.span
                        layout="position"
                        layoutId="history-filter-active"
                        transition={INDICATOR_SPRING}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-full bg-accent"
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
                    className={`relative inline-flex min-h-[40px] shrink-0 items-center rounded-full px-3.5 text-xs transition-colors duration-150 ${
                      selectedFilter === "__untagged__"
                        ? "font-semibold text-accent-fg"
                        : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                    }`}
                  >
                    {selectedFilter === "__untagged__" && (
                      <motion.span
                        layout="position"
                        layoutId="history-filter-active"
                        transition={INDICATOR_SPRING}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-full bg-accent"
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
                        className={`relative inline-flex min-h-[40px] max-w-[140px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs transition-colors duration-150 ${
                          active
                            ? "font-semibold text-accent-fg"
                            : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                        }`}
                      >
                        {active && (
                          <motion.span
                            layout="position"
                            layoutId="history-filter-active"
                            transition={INDICATOR_SPRING}
                            aria-hidden="true"
                            className="absolute inset-0 rounded-full bg-accent"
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
                        className={`relative inline-flex min-h-[40px] max-w-[152px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs transition-colors duration-150 ${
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
                            className="absolute inset-0 rounded-full bg-accent"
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

              <motion.button
                type="button"
                whileTap={SNAPPY_TAP}
                onClick={() => {
                  hapticTap(bridge);
                  onOpenMatters();
                }}
                aria-label="管理事项"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
              >
                <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />
              </motion.button>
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
                  setSelectedFilter(null);
                }}
                className="mt-4 inline-flex min-h-[40px] items-center rounded-full bg-accent-subtle px-5 text-xs font-semibold text-text transition-colors duration-150 hover:bg-border"
              >
                查看全部记录
              </motion.button>
            </div>
          ) : (
            <SessionTimeline
              sessions={data.sessions}
              loading={loading}
              onRequestDelete={setPendingDeleteSession}
            />
          )}
        </>
      ) : null}

      {/* Delete Session Confirmation Sheet */}
      <DeleteSessionConfirmSheet
        session={pendingDeleteSession}
        deleting={deletingSession}
        onConfirm={() => void handleConfirmDeleteSession()}
        onCancel={() => setPendingDeleteSession(null)}
      />

      {/* Manual Backfill Session Dialog */}
      <BackfillSessionDialog
        open={isBackfillOpen}
        tags={tags}
        defaultDurationMin={defaultDurationMin}
        quickDurationsMin={quickDurationsMin}
        initialTagId={initialBackfillTagId}
        onSubmit={handleSubmitBackfill}
        onClose={closeBackfill}
      />
    </div>
  );
}
