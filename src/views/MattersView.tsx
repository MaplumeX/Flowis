import { useEffect, useMemo, useRef, useState } from "react";
import { Reorder, motion, useDragControls } from "motion/react";
import {
  AlertCircle,
  Archive,
  ArrowUpDown,
  Bookmark,
  Check,
  ChevronDown,
  GripVertical,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { DeleteMatterConfirmDialog } from "../components/DeleteMatterConfirmDialog";
import { MatterFormDialog } from "../components/MatterFormDialog";
import { hapticConfirm, hapticTap, hapticTick } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import {
  getPreviewStateOverride,
  type FocusBridge,
} from "../lib/tauriBridge";
import { TAG_COLOR_VAR, type Tag, type TagColorKey } from "../types/focus";

interface MattersViewProps {
  bridge: FocusBridge;
  tags: Tag[];
  loading?: boolean;
  error?: string | null;
  previewStateOverride?: string | null;
  onCreateTag: (name: string, colorKey: TagColorKey) => Promise<Tag>;
  onUpdateTag: (
    id: string,
    name: string,
    colorKey: TagColorKey
  ) => Promise<Tag>;
  onArchiveTag: (id: string, archived: boolean) => Promise<Tag>;
  onReorderTags: (ids: string[]) => Promise<Tag[]>;
  onDeleteTag: (id: string) => Promise<void>;
  onReload?: () => Promise<void>;
}

interface SortableMatterRowProps {
  tag: Tag;
  bridge: FocusBridge;
  onDragEnd: () => void;
}

// Binding useDragControls strictly to a dedicated touch-action: none handle prevents
// Android WebView vertical scroll collisions while reordering inside .app-screen-body.
// See ADR 2026-12-18-matter-management-and-dialog-redesign.
function SortableMatterRow({
  tag,
  bridge,
  onDragEnd,
}: SortableMatterRowProps) {
  const dragControls = useDragControls();

  return (
    <Reorder.Item
      value={tag.id}
      dragListener={false}
      dragControls={dragControls}
      onDragEnd={onDragEnd}
      className="surface-card flex min-h-[56px] items-center justify-between gap-3 px-4 py-2.5"
    >
      <span className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-text">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: TAG_COLOR_VAR[tag.colorKey] }}
          aria-hidden="true"
        />
        <span className="truncate" title={tag.name}>
          {tag.name}
        </span>
      </span>

      <button
        type="button"
        onPointerDown={(e) => {
          hapticTick(bridge);
          dragControls.start(e);
        }}
        aria-label={`拖动排序 ${tag.name}`}
        className="inline-flex h-10 w-10 shrink-0 cursor-grab touch-none items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text active:cursor-grabbing md:h-8 md:w-8 md:rounded-[6px]"
      >
        <GripVertical className="h-4 w-4" strokeWidth={1.75} />
      </button>
    </Reorder.Item>
  );
}

// Dedicated full-screen matter management destination with centered CRUD dialogs,
// collapsible archive recovery, and explicit sort-mode drag handles.
// See ADR 2026-12-18-matter-management-and-dialog-redesign.
export function MattersView({
  bridge,
  tags,
  loading = false,
  error = null,
  previewStateOverride,
  onCreateTag,
  onUpdateTag,
  onArchiveTag,
  onReorderTags,
  onDeleteTag,
  onReload,
}: MattersViewProps) {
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
      ? "暂时无法读取本地事项数据，请重试。"
      : error;
  const effectiveTags = useMemo(
    () => (previewState === "empty" ? [] : tags),
    [previewState, tags]
  );

  const activeTags = useMemo(
    () => effectiveTags.filter((t) => t.archivedAtMs === null),
    [effectiveTags]
  );
  const archivedTags = useMemo(
    () => effectiveTags.filter((t) => t.archivedAtMs !== null),
    [effectiveTags]
  );

  const [isSorting, setIsSorting] = useState(false);
  const [draftOrderIds, setDraftOrderIds] = useState<string[]>([]);
  const draftOrderRef = useRef<string[]>([]);

  const [archivedExpanded, setArchivedExpanded] = useState(false);
  const [formState, setFormState] = useState<
    null | { mode: "create" } | { mode: "edit"; tag: Tag }
  >(null);
  const [pendingDelete, setPendingDelete] = useState<Tag | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (activeTags.length < 2 && isSorting) {
      setIsSorting(false);
    }
  }, [activeTags.length, isSorting]);

  useEffect(() => {
    const ids = activeTags.map((t) => t.id);
    setDraftOrderIds(ids);
    draftOrderRef.current = ids;
  }, [activeTags]);

  const activeById = useMemo(
    () => new Map(activeTags.map((t) => [t.id, t])),
    [activeTags]
  );

  const toggleSortMode = () => {
    hapticTap(bridge);
    setActionError(null);
    if (!isSorting) {
      const ids = activeTags.map((t) => t.id);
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
    const currentActiveIds = activeTags.map((t) => t.id);
    const unchanged =
      nextActiveIds.length === currentActiveIds.length &&
      nextActiveIds.every((id, i) => id === currentActiveIds[i]);
    if (unchanged) return;

    setActionError(null);
    try {
      const fullIds = [
        ...nextActiveIds,
        ...archivedTags.map((t) => t.id),
      ];
      await onReorderTags(fullIds);
      hapticConfirm(bridge);
    } catch (e) {
      setDraftOrderIds(currentActiveIds);
      draftOrderRef.current = currentActiveIds;
      setActionError(e instanceof Error ? e.message : "保存事项排序失败，请重试");
    }
  };

  const handleFormSubmit = async (name: string, colorKey: TagColorKey) => {
    setActionError(null);
    if (formState?.mode === "edit") {
      await onUpdateTag(formState.tag.id, name, colorKey);
    } else {
      await onCreateTag(name, colorKey);
    }
  };

  const handleArchiveToggle = async (tag: Tag, archived: boolean) => {
    setBusyId(tag.id);
    setActionError(null);
    try {
      await onArchiveTag(tag.id, archived);
      hapticConfirm(bridge);
    } catch (e) {
      setActionError(
        e instanceof Error
          ? e.message
          : archived
            ? "归档事项失败，请重试"
            : "恢复事项失败，请重试"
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
      await onDeleteTag(pendingDelete.id);
      setPendingDelete(null);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "删除事项失败，请重试");
    } finally {
      setDeleting(false);
    }
  };

  if (effectiveLoading) {
    return (
      <div
        className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 pt-4 pb-8"
        aria-busy="true"
        aria-label="加载事项列表"
      >
        <div className="flex items-center justify-between">
          <div className="h-4 w-20 animate-pulse rounded-md bg-surface-sunken" />
          <div className="h-10 w-24 animate-pulse rounded-full bg-surface-sunken" />
        </div>
        <div className="surface-card flex flex-col divide-y divide-border">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex h-14 items-center justify-between px-4">
              <div className="flex items-center gap-2.5">
                <div className="h-2.5 w-2.5 animate-pulse rounded-full bg-surface-sunken" />
                <div className="h-4 w-28 animate-pulse rounded-md bg-surface-sunken" />
              </div>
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
  const isGlobalEmpty = !effectiveError && activeTags.length === 0 && archivedTags.length === 0;

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-6 pt-4 pb-8">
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
          aria-label="空事项状态"
          className="flex flex-1 flex-col items-center justify-center px-4 py-16 text-center"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-border bg-accent-subtle text-text-muted">
            <Bookmark className="h-7 w-7" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <h2 className="mt-5 text-lg font-semibold text-text">
            还没有专注事项
          </h2>
          <p className="mt-2 max-w-[280px] text-sm text-text-secondary">
            创建常做的事项，开始专注前快速归类。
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
            <span>新建事项</span>
          </motion.button>
        </section>
      ) : !effectiveError ? (
        <>
          {/* Action header */}
          <div className="flex items-center justify-between gap-3">
            <p className="px-1 text-xs font-semibold tracking-wide text-text-muted">
              {isSorting
                ? "按住右侧手柄拖动调整顺序"
                : `进行中 · ${activeTags.length}`}
            </p>

            <div className="flex items-center gap-2">
              {activeTags.length >= 2 && (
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
                  whileTap={SNAPPY_TAP}
                  onClick={() => {
                    hapticTap(bridge);
                    setFormState({ mode: "create" });
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover md:min-h-[32px] md:rounded-[8px] md:px-3"
                  style={{ boxShadow: "var(--shadow-sm)" }}
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>新建事项</span>
                </motion.button>
              )}
            </div>
          </div>

          {/* Active matters list */}
          {activeTags.length === 0 ? (
            <div className="surface-card flex flex-col items-center px-6 py-8 text-center">
              <p className="text-sm font-medium text-text-secondary">
                当前没有进行中的事项
              </p>
            </div>
          ) : isSorting ? (
            <Reorder.Group
              axis="y"
              values={draftOrderIds}
              onReorder={handleLocalReorder}
              className="m-0 flex list-none flex-col gap-2 p-0"
              aria-label="拖动排序进行中事项"
            >
              {draftOrderIds.map((id) => {
                const tag = activeById.get(id);
                if (!tag) return null;
                return (
                  <SortableMatterRow
                    key={tag.id}
                    tag={tag}
                    bridge={bridge}
                    onDragEnd={() => void commitReorder()}
                  />
                );
              })}
            </Reorder.Group>
          ) : (
            <ul
              className="surface-card m-0 flex list-none flex-col divide-y divide-border p-0"
              aria-label="进行中事项列表"
            >
              {activeTags.map((tag) => {
                const isBusy = busyId === tag.id;
                return (
                  <li
                    key={tag.id}
                    className="flex min-h-[56px] items-center justify-between gap-2 px-4 py-2"
                  >
                    <span className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-text">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: TAG_COLOR_VAR[tag.colorKey] }}
                        aria-hidden="true"
                      />
                      <span className="truncate" title={tag.name}>
                        {tag.name}
                      </span>
                    </span>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <motion.button
                        type="button"
                        disabled={isBusy}
                        whileTap={SNAPPY_TAP}
                        onClick={() => {
                          hapticTap(bridge);
                          setFormState({ mode: "edit", tag });
                        }}
                        aria-label={`编辑事项 ${tag.name}`}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-40 md:h-8 md:w-8 md:rounded-[6px]"
                      >
                        <Pencil className="h-4 w-4" strokeWidth={1.75} />
                      </motion.button>

                      <motion.button
                        type="button"
                        disabled={isBusy}
                        whileTap={SNAPPY_TAP}
                        onClick={() => void handleArchiveToggle(tag, true)}
                        aria-label={`归档事项 ${tag.name}`}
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
                          setPendingDelete(tag);
                        }}
                        aria-label={`删除事项 ${tag.name}`}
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
          {archivedTags.length > 0 && !isSorting && (
            <section aria-label="已归档事项" className="flex flex-col gap-2">
              <button
                type="button"
                aria-expanded={archivedExpanded}
                onClick={() => {
                  hapticTap(bridge);
                  setArchivedExpanded((prev) => !prev);
                }}
                className="flex min-h-[44px] w-full items-center justify-between rounded-md px-1 text-xs font-semibold tracking-wide text-text-muted transition-colors duration-150 hover:text-text-secondary"
              >
                <span>已归档 · {archivedTags.length}</span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform duration-200 ${
                    archivedExpanded ? "rotate-180" : ""
                  }`}
                  strokeWidth={1.75}
                />
              </button>

              {archivedExpanded && (
                <ul className="surface-card m-0 flex list-none flex-col divide-y divide-border p-0">
                  {archivedTags.map((tag) => {
                    const isBusy = busyId === tag.id;
                    return (
                      <li
                        key={tag.id}
                        className="flex min-h-[56px] items-center justify-between gap-2 px-4 py-2"
                      >
                        <span className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-text-secondary">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full opacity-70"
                            style={{
                              backgroundColor: TAG_COLOR_VAR[tag.colorKey],
                            }}
                            aria-hidden="true"
                          />
                          <span className="truncate" title={tag.name}>
                            {tag.name}
                          </span>
                        </span>

                        <div className="flex shrink-0 items-center gap-1">
                          <motion.button
                            type="button"
                            disabled={isBusy}
                            whileTap={SNAPPY_TAP}
                            onClick={() => void handleArchiveToggle(tag, false)}
                            aria-label={`恢复事项 ${tag.name}`}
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
                              setPendingDelete(tag);
                            }}
                            aria-label={`删除事项 ${tag.name}`}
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

      {/* Create / Edit centered dialog */}
      <MatterFormDialog
        open={formState !== null}
        mode={formState?.mode ?? "create"}
        initialTag={formState?.mode === "edit" ? formState.tag : null}
        onSubmit={handleFormSubmit}
        onClose={() => setFormState(null)}
      />

      {/* Delete confirmation centered dialog */}
      <DeleteMatterConfirmDialog
        tag={pendingDelete}
        deleting={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
