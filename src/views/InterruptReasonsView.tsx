import { useEffect, useMemo, useRef, useState } from "react";
import { Reorder, motion, useDragControls } from "motion/react";
import {
  AlertCircle,
  Archive,
  ArrowUpDown,
  Check,
  ChevronDown,
  Flag,
  GripVertical,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { DeleteInterruptReasonConfirmDialog } from "../components/DeleteInterruptReasonConfirmDialog";
import { InterruptReasonFormDialog } from "../components/InterruptReasonFormDialog";
import { hapticConfirm, hapticTap, hapticTick } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import {
  getPreviewStateOverride,
  type FocusBridge,
} from "../lib/tauriBridge";
import {
  MAX_ACTIVE_INTERRUPT_REASONS,
  type InterruptReason,
} from "../types/focus";

interface InterruptReasonsViewProps {
  bridge: FocusBridge;
  reasons: InterruptReason[];
  loading?: boolean;
  error?: string | null;
  previewStateOverride?: string | null;
  onCreateReason: (name: string) => Promise<InterruptReason>;
  onUpdateReason: (id: string, name: string) => Promise<InterruptReason>;
  onArchiveReason: (id: string, archived: boolean) => Promise<InterruptReason>;
  onReorderReasons: (ids: string[]) => Promise<InterruptReason[]>;
  onDeleteReason: (id: string) => Promise<void>;
  onReload?: () => Promise<void>;
}

interface SortableReasonRowProps {
  reason: InterruptReason;
  bridge: FocusBridge;
  onDragEnd: () => void;
}

// Binding useDragControls strictly to a dedicated touch-action: none handle prevents
// Android WebView vertical scroll collisions while reordering.
// See ADR 2026-12-20-custom-interruption-reasons-and-review.
function SortableReasonRow({
  reason,
  bridge,
  onDragEnd,
}: SortableReasonRowProps) {
  const dragControls = useDragControls();

  return (
    <Reorder.Item
      value={reason.id}
      dragListener={false}
      dragControls={dragControls}
      onDragEnd={onDragEnd}
      className="surface-card flex min-h-[56px] items-center justify-between gap-3 px-4 py-2.5"
    >
      <span
        className="min-w-0 truncate text-sm font-medium text-text"
        title={reason.name}
      >
        {reason.name}
      </span>

      <button
        type="button"
        onPointerDown={(e) => {
          hapticTick(bridge);
          dragControls.start(e);
        }}
        aria-label={`拖动排序 ${reason.name}`}
        className="inline-flex h-10 w-10 shrink-0 cursor-grab touch-none items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text active:cursor-grabbing md:h-8 md:w-8 md:rounded-[6px]"
      >
        <GripVertical className="h-4 w-4" strokeWidth={1.75} />
      </button>
    </Reorder.Item>
  );
}

export function InterruptReasonsView({
  bridge,
  reasons,
  loading = false,
  error = null,
  previewStateOverride,
  onCreateReason,
  onUpdateReason,
  onArchiveReason,
  onReorderReasons,
  onDeleteReason,
  onReload,
}: InterruptReasonsViewProps) {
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

  const effectiveLoading = loading || previewState === "loading";
  const effectiveError =
    previewState === "error"
      ? "暂时无法读取本地早退原因，请重试。"
      : error;
  const effectiveReasons = useMemo(
    () => (previewState === "empty" ? [] : reasons),
    [previewState, reasons]
  );

  const activeReasons = useMemo(
    () => effectiveReasons.filter((r) => r.archivedAtMs === null),
    [effectiveReasons]
  );
  const archivedReasons = useMemo(
    () => effectiveReasons.filter((r) => r.archivedAtMs !== null),
    [effectiveReasons]
  );

  const isAtCap = activeReasons.length >= MAX_ACTIVE_INTERRUPT_REASONS;

  const [isSorting, setIsSorting] = useState(false);
  const [draftOrderIds, setDraftOrderIds] = useState<string[]>([]);
  const draftOrderRef = useRef<string[]>([]);

  const [archivedExpanded, setArchivedExpanded] = useState(false);
  const [formState, setFormState] = useState<
    null | { mode: "create" } | { mode: "edit"; reason: InterruptReason }
  >(null);
  const [pendingDelete, setPendingDelete] = useState<InterruptReason | null>(
    null
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (activeReasons.length < 2 && isSorting) {
      setIsSorting(false);
    }
  }, [activeReasons.length, isSorting]);

  useEffect(() => {
    const ids = activeReasons.map((r) => r.id);
    setDraftOrderIds(ids);
    draftOrderRef.current = ids;
  }, [activeReasons]);

  const activeById = useMemo(
    () => new Map(activeReasons.map((r) => [r.id, r])),
    [activeReasons]
  );

  const toggleSortMode = () => {
    hapticTap(bridge);
    setActionError(null);
    if (!isSorting) {
      const ids = activeReasons.map((r) => r.id);
      setDraftOrderIds(ids);
      draftOrderRef.current = ids;
    }
    setIsSorting((prev) => !prev);
  };

  const handleLocalReorder = (nextIds: string[]) => {
    setDraftOrderIds(nextIds);
    draftOrderRef.current = nextIds;
  };

  const commitReorder = async () => {
    const nextActiveIds = draftOrderRef.current;
    const currentActiveIds = activeReasons.map((r) => r.id);
    const unchanged =
      nextActiveIds.length === currentActiveIds.length &&
      nextActiveIds.every((id, i) => id === currentActiveIds[i]);
    if (unchanged) return;

    setActionError(null);
    try {
      const fullIds = [
        ...nextActiveIds,
        ...archivedReasons.map((r) => r.id),
      ];
      await onReorderReasons(fullIds);
      hapticConfirm(bridge);
    } catch (e) {
      setDraftOrderIds(currentActiveIds);
      draftOrderRef.current = currentActiveIds;
      setActionError(
        e instanceof Error ? e.message : "保存早退原因排序失败，请重试"
      );
    }
  };

  const handleFormSubmit = async (name: string) => {
    setActionError(null);
    if (formState?.mode === "edit") {
      await onUpdateReason(formState.reason.id, name);
    } else {
      await onCreateReason(name);
    }
  };

  const handleArchiveToggle = async (
    reason: InterruptReason,
    archived: boolean
  ) => {
    setBusyId(reason.id);
    setActionError(null);
    try {
      await onArchiveReason(reason.id, archived);
      hapticConfirm(bridge);
    } catch (e) {
      setActionError(
        e instanceof Error
          ? e.message
          : archived
            ? "归档早退原因失败，请重试"
            : "恢复早退原因失败，请重试"
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    setActionError(null);
    try {
      await onDeleteReason(pendingDelete.id);
      setPendingDelete(null);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "删除早退原因失败，请重试");
    } finally {
      setDeleting(false);
    }
  };

  if (effectiveLoading) {
    return (
      <div
        className="flex flex-1 flex-col gap-5 pt-4 pb-8"
        aria-busy="true"
        aria-label="加载早退原因列表"
      >
        <div className="flex items-center justify-between">
          <div className="h-4 w-24 animate-pulse rounded-md bg-surface-sunken" />
          <div className="h-10 w-24 animate-pulse rounded-full bg-surface-sunken" />
        </div>
        <div className="surface-card flex flex-col divide-y divide-border">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex h-14 items-center justify-between px-4">
              <div className="h-4 w-28 animate-pulse rounded-md bg-surface-sunken" />
              <div className="flex gap-2">
                <div className="h-8 w-8 animate-pulse rounded-full bg-surface-sunken" />
                <div className="h-8 w-8 animate-pulse rounded-full bg-surface-sunken" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const displayError = effectiveError ?? actionError;
  const isGlobalEmpty =
    !effectiveError &&
    activeReasons.length === 0 &&
    archivedReasons.length === 0;

  return (
    <div className="flex flex-1 flex-col gap-6 pt-4 pb-8">
      {displayError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-danger-border bg-danger-subtle px-4 py-3.5 text-sm text-danger-fg"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
            <span className="font-medium leading-snug">{displayError}</span>
          </div>
          {effectiveError && onReload && (
            <motion.button
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={() => {
                hapticTap(bridge);
                void onReload();
              }}
              className="inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 text-xs font-semibold text-danger-fg transition-colors duration-150 hover:bg-surface-raised/60"
            >
              重新加载
            </motion.button>
          )}
        </div>
      )}

      {isGlobalEmpty ? (
        <section
          aria-label="空早退原因状态"
          className="flex flex-1 flex-col items-center justify-center px-4 py-16 text-center"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-border bg-accent-subtle text-text-muted">
            <Flag className="h-7 w-7" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <h2 className="mt-5 text-lg font-semibold text-text">
            还没有自定义早退原因
          </h2>
          <p className="mt-2 max-w-[280px] text-sm text-text-secondary">
            提前结束倒计时时可选用，方便在统计中复盘高频打断。
          </p>
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={() => {
              hapticTap(bridge);
              setFormState({ mode: "create" });
            }}
            className="mt-6 inline-flex h-[48px] items-center justify-center gap-1.5 rounded-full bg-accent px-6 text-sm font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover md:h-[40px] md:rounded-[8px] md:px-5"
            style={{ boxShadow: "var(--shadow-sm)" }}
          >
            <Plus className="h-4 w-4" strokeWidth={2} />
            <span>新建原因</span>
          </motion.button>
        </section>
      ) : !effectiveError ? (
        <>
          {/* Action header */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <p className="tabular-digits px-1 text-xs font-semibold tracking-wide text-text-muted">
                {isSorting
                  ? "按住右侧手柄拖动调整顺序"
                  : `使用中 · ${activeReasons.length}/${MAX_ACTIVE_INTERRUPT_REASONS}`}
              </p>

              <div className="flex items-center gap-2">
                {activeReasons.length >= 2 && (
                  <motion.button
                    type="button"
                    whileTap={SNAPPY_TAP}
                    onClick={toggleSortMode}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors duration-150 md:min-h-[32px] md:rounded-[8px] md:px-3 ${
                      isSorting
                        ? "bg-accent text-accent-fg hover:bg-accent-hover"
                        : "border border-border-strong bg-surface-raised text-text-secondary hover:bg-accent-subtle hover:text-text"
                    }`}
                  >
                    {isSorting ? (
                      <>
                        <Check className="h-3.5 w-3.5" strokeWidth={2} />
                        <span>完成</span>
                      </>
                    ) : (
                      <>
                        <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>排序</span>
                      </>
                    )}
                  </motion.button>
                )}

                {!isSorting && (
                  <motion.button
                    type="button"
                    disabled={isAtCap}
                    whileTap={isAtCap ? undefined : SNAPPY_TAP}
                    onClick={() => {
                      hapticTap(bridge);
                      setFormState({ mode: "create" });
                    }}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors duration-150 md:min-h-[32px] md:rounded-[8px] md:px-3 ${
                      isAtCap
                        ? "cursor-not-allowed bg-disabled-bg text-disabled-fg"
                        : "bg-accent text-accent-fg hover:bg-accent-hover"
                    }`}
                    style={isAtCap ? undefined : { boxShadow: "var(--shadow-sm)" }}
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>新建</span>
                  </motion.button>
                )}
              </div>
            </div>

            {isAtCap && !isSorting && (
              <p className="px-1 text-xs text-text-muted">
                已达 {MAX_ACTIVE_INTERRUPT_REASONS} 个活跃上限，可先归档或删除后再添加。
              </p>
            )}
          </div>

          {/* Active list */}
          {activeReasons.length === 0 ? (
            <div className="surface-card flex flex-col items-center px-6 py-8 text-center">
              <p className="text-sm font-medium text-text-secondary">
                当前没有使用中的早退原因
              </p>
            </div>
          ) : isSorting ? (
            <Reorder.Group
              axis="y"
              values={draftOrderIds}
              onReorder={handleLocalReorder}
              className="m-0 flex list-none flex-col gap-2 p-0"
              aria-label="拖动排序早退原因"
            >
              {draftOrderIds.map((id) => {
                const reason = activeById.get(id);
                if (!reason) return null;
                return (
                  <SortableReasonRow
                    key={reason.id}
                    reason={reason}
                    bridge={bridge}
                    onDragEnd={() => void commitReorder()}
                  />
                );
              })}
            </Reorder.Group>
          ) : (
            <ul
              className="surface-card m-0 flex list-none flex-col divide-y divide-border p-0"
              aria-label="早退原因列表"
            >
              {activeReasons.map((reason) => {
                const isBusy = busyId === reason.id;
                return (
                  <li
                    key={reason.id}
                    className="flex min-h-[56px] items-center justify-between gap-2 px-4 py-2"
                  >
                    <span
                      className="min-w-0 truncate text-sm font-medium text-text"
                      title={reason.name}
                    >
                      {reason.name}
                    </span>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <motion.button
                        type="button"
                        disabled={isBusy}
                        whileTap={SNAPPY_TAP}
                        onClick={() => {
                          hapticTap(bridge);
                          setFormState({ mode: "edit", reason });
                        }}
                        aria-label={`编辑早退原因 ${reason.name}`}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-40 md:h-8 md:w-8 md:rounded-[6px]"
                      >
                        <Pencil className="h-4 w-4" strokeWidth={1.75} />
                      </motion.button>

                      <motion.button
                        type="button"
                        disabled={isBusy}
                        whileTap={SNAPPY_TAP}
                        onClick={() => void handleArchiveToggle(reason, true)}
                        aria-label={`归档早退原因 ${reason.name}`}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-40 md:h-8 md:w-8 md:rounded-[6px]"
                      >
                        <Archive className="h-4 w-4" strokeWidth={1.75} />
                      </motion.button>

                      <motion.button
                        type="button"
                        disabled={isBusy}
                        whileTap={SNAPPY_TAP}
                        onClick={() => {
                          hapticTap(bridge);
                          setPendingDelete(reason);
                        }}
                        aria-label={`删除早退原因 ${reason.name}`}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-danger-subtle hover:text-danger-fg disabled:opacity-40 md:h-8 md:w-8 md:rounded-[6px]"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                      </motion.button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Collapsible Archived section */}
          {archivedReasons.length > 0 && !isSorting && (
            <section aria-label="已归档早退原因" className="flex flex-col gap-2">
              <button
                type="button"
                aria-expanded={archivedExpanded}
                onClick={() => {
                  hapticTap(bridge);
                  setArchivedExpanded((prev) => !prev);
                }}
                className="flex min-h-[44px] w-full items-center justify-between rounded-md px-1 text-xs font-semibold tracking-wide text-text-muted transition-colors duration-150 hover:text-text-secondary"
              >
                <span>已归档 · {archivedReasons.length}</span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform duration-200 ${
                    archivedExpanded ? "rotate-180" : ""
                  }`}
                  strokeWidth={1.75}
                />
              </button>

              {archivedExpanded && (
                <ul className="surface-card m-0 flex list-none flex-col divide-y divide-border p-0">
                  {archivedReasons.map((reason) => {
                    const isBusy = busyId === reason.id;
                    return (
                      <li
                        key={reason.id}
                        className="flex min-h-[56px] items-center justify-between gap-2 px-4 py-2"
                      >
                        <span
                          className="min-w-0 truncate text-sm font-medium text-text-secondary"
                          title={reason.name}
                        >
                          {reason.name}
                        </span>

                        <div className="flex shrink-0 items-center gap-1">
                          <motion.button
                            type="button"
                            disabled={isBusy}
                            whileTap={SNAPPY_TAP}
                            onClick={() =>
                              void handleArchiveToggle(reason, false)
                            }
                            aria-label={`恢复早退原因 ${reason.name}`}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-full px-3 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-40 md:min-h-[30px] md:rounded-[6px] md:px-2.5"
                          >
                            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                            <span>恢复</span>
                          </motion.button>

                          <motion.button
                            type="button"
                            disabled={isBusy}
                            whileTap={SNAPPY_TAP}
                            onClick={() => {
                              hapticTap(bridge);
                              setPendingDelete(reason);
                            }}
                            aria-label={`删除早退原因 ${reason.name}`}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-danger-subtle hover:text-danger-fg disabled:opacity-40 md:h-8 md:w-8 md:rounded-[6px]"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                          </motion.button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
        </>
      ) : null}

      <InterruptReasonFormDialog
        open={formState !== null}
        mode={formState?.mode ?? "create"}
        initialReason={formState?.mode === "edit" ? formState.reason : null}
        onSubmit={handleFormSubmit}
        onClose={() => setFormState(null)}
      />

      <DeleteInterruptReasonConfirmDialog
        reason={pendingDelete}
        deleting={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
