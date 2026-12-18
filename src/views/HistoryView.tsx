import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  Clock,
  Pencil,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { SessionTimeline } from "../components/SessionTimeline";
import { SummaryCard } from "../components/SummaryCard";
import { formatDurationZh, getLocalDayAndWeekBounds } from "../lib/format";
import {
  getPreviewStateOverride,
  type FocusBridge,
} from "../lib/tauriBridge";
import {
  TAG_COLOR_KEYS,
  TAG_COLOR_VAR,
  type FocusSession,
  type HistoryPayload,
  type Tag,
  type TagColorKey,
} from "../types/focus";

interface HistoryViewProps {
  bridge: FocusBridge;
  tags: Tag[];
  previewStateOverride?: string | null;
  onUpdateTag: (
    id: string,
    name: string,
    colorKey: TagColorKey
  ) => Promise<Tag>;
  onDeleteTag: (id: string) => Promise<void>;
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
};

export function HistoryView({
  bridge,
  tags,
  previewStateOverride,
  onUpdateTag,
  onDeleteTag,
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

  const [selectedFilter, setSelectedFilter] = useState<string | null>(null);
  const [data, setData] = useState<HistoryPayload>(EMPTY_HISTORY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pendingDeleteSession, setPendingDeleteSession] =
    useState<FocusSession | null>(null);
  const [deletingSession, setDeletingSession] = useState(false);

  const [manageTagsOpen, setManageTagsOpen] = useState(false);
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState<TagColorKey>("stone");
  const [tagManageError, setTagManageError] = useState<string | null>(null);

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
  }, [loadHistory]);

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

  const beginEditTag = (tag: Tag) => {
    setEditingTagId(tag.id);
    setEditName(tag.name);
    setEditColor(tag.colorKey);
    setTagManageError(null);
  };

  const saveEditTag = async (tagId: string) => {
    const trimmed = editName.trim();
    if (!trimmed) {
      setTagManageError("标签名称不能为空");
      return;
    }
    try {
      await onUpdateTag(tagId, trimmed, editColor);
      setEditingTagId(null);
      setTagManageError(null);
      await loadHistory();
    } catch (e) {
      setTagManageError(e instanceof Error ? e.message : "更新标签失败");
    }
  };

  const removeTag = async (tagId: string) => {
    try {
      await onDeleteTag(tagId);
      if (selectedFilter === tagId) {
        setSelectedFilter(null);
      }
      if (editingTagId === tagId) {
        setEditingTagId(null);
      }
      await loadHistory();
    } catch (e) {
      setTagManageError(e instanceof Error ? e.message : "删除标签失败");
    }
  };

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
          <button
            type="button"
            onClick={() => void loadHistory()}
            className="inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 text-xs font-semibold text-danger-fg transition-colors duration-150 hover:bg-surface-raised/60"
          >
            重新加载
          </button>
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
          <button
            type="button"
            onClick={onGoToTimer}
            className="mt-6 inline-flex h-[48px] items-center justify-center rounded-full bg-accent px-7 text-sm font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover"
            style={{ boxShadow: "var(--shadow-sm)" }}
          >
            去专注
          </button>
        </section>
      ) : !error ? (
        <>
          {/* Today & Week Unified Summary Card */}
          <SummaryCard summary={data.summary} loading={loading} />

          {/* Tag Filter Bar (visible once there are sessions or active filters) */}
          {!loading && (
            <div className="flex items-center gap-2">
              <div
                className="flex flex-1 items-center gap-2 overflow-x-auto py-0.5"
                role="tablist"
                aria-label="按标签筛选专注记录"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedFilter === null}
                  onClick={() => setSelectedFilter(null)}
                  className={`inline-flex min-h-[40px] shrink-0 items-center rounded-full px-3.5 text-xs transition-colors duration-150 ${
                    selectedFilter === null
                      ? "bg-accent font-semibold text-accent-fg"
                      : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                  }`}
                >
                  全部
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedFilter === "__untagged__"}
                  onClick={() => setSelectedFilter("__untagged__")}
                  className={`inline-flex min-h-[40px] shrink-0 items-center rounded-full px-3.5 text-xs transition-colors duration-150 ${
                    selectedFilter === "__untagged__"
                      ? "bg-accent font-semibold text-accent-fg"
                      : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                  }`}
                >
                  无标签
                </button>

                {tags.map((tag) => {
                  const active = selectedFilter === tag.id;
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      title={tag.name}
                      onClick={() => setSelectedFilter(tag.id)}
                      className={`inline-flex min-h-[40px] max-w-[140px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs transition-colors duration-150 ${
                        active
                          ? "bg-accent font-semibold text-accent-fg"
                          : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                      }`}
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: active
                            ? "currentColor"
                            : TAG_COLOR_VAR[tag.colorKey],
                        }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{tag.name}</span>
                    </button>
                  );
                })}
              </div>

              {tags.length > 0 && (
                <button
                  type="button"
                  onClick={() => setManageTagsOpen((v) => !v)}
                  aria-expanded={manageTagsOpen}
                  aria-label="管理标签"
                  className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors duration-150 ${
                    manageTagsOpen
                      ? "bg-accent-subtle text-text"
                      : "text-text-muted hover:bg-accent-subtle hover:text-text"
                  }`}
                >
                  <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />
                </button>
              )}
            </div>
          )}

          {/* Inline Tag Management Drawer */}
          {manageTagsOpen && tags.length > 0 && (
            <section
              aria-label="标签管理"
              className="surface-card flex flex-col gap-3 p-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-text">管理标签</h3>
                  <p className="text-xs text-text-muted">
                    删除标签仅解除关联，保留历史专注时长
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setManageTagsOpen(false);
                    setEditingTagId(null);
                  }}
                  aria-label="收起标签管理"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full text-text-muted hover:bg-accent-subtle hover:text-text"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>

              {tagManageError && (
                <p role="alert" className="text-xs font-medium text-danger-fg">
                  {tagManageError}
                </p>
              )}

              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {tags.map((tag) => {
                  const isEditing = editingTagId === tag.id;
                  return (
                    <li
                      key={tag.id}
                      className="rounded-md bg-surface-sunken px-3 py-2"
                    >
                      {isEditing ? (
                        <div className="flex flex-col gap-2.5">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              aria-label="编辑标签名称"
                              maxLength={24}
                              className="h-10 min-w-0 flex-1 rounded-md border border-border-strong bg-surface px-3 text-sm text-text"
                              style={{ boxShadow: "var(--shadow-inset)" }}
                            />
                            <button
                              type="button"
                              onClick={() => void saveEditTag(tag.id)}
                              aria-label="保存标签修改"
                              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-fg"
                            >
                              <Check className="h-4 w-4" strokeWidth={2} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTagId(null)}
                              aria-label="取消编辑"
                              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-text-muted hover:bg-surface-raised"
                            >
                              <X className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                          </div>
                          <div className="flex items-center gap-2">
                            {TAG_COLOR_KEYS.map((ck) => (
                              <button
                                key={ck}
                                type="button"
                                onClick={() => setEditColor(ck)}
                                aria-label={`切换标签颜色为 ${ck}`}
                                className={`inline-flex h-7 w-7 items-center justify-center rounded-full ${
                                  editColor === ck
                                    ? "ring-2 ring-text ring-offset-2 ring-offset-surface-sunken"
                                    : ""
                                }`}
                              >
                                <span
                                  className="h-3.5 w-3.5 rounded-full"
                                  style={{ backgroundColor: TAG_COLOR_VAR[ck] }}
                                />
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-text">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: TAG_COLOR_VAR[tag.colorKey],
                              }}
                            />
                            <span className="truncate">{tag.name}</span>
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => beginEditTag(tag)}
                              aria-label={`编辑标签 ${tag.name}`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-text-muted hover:bg-surface-raised hover:text-text"
                            >
                              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeTag(tag.id)}
                              aria-label={`删除标签 ${tag.name}`}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-text-muted hover:bg-danger-subtle hover:text-danger-fg"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Filtered Empty vs Session Timeline */}
          {isFilteredEmpty ? (
            <div className="surface-card flex flex-col items-center px-6 py-10 text-center">
              <p className="text-sm font-medium text-text-secondary">
                该筛选条件下暂无专注记录
              </p>
              <button
                type="button"
                onClick={() => setSelectedFilter(null)}
                className="mt-4 inline-flex min-h-[40px] items-center rounded-full bg-accent-subtle px-5 text-xs font-semibold text-text transition-colors duration-150 hover:bg-border"
              >
                查看全部记录
              </button>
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
      {pendingDeleteSession && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-session-title"
        >
          <div
            className="fixed inset-0"
            style={{ backgroundColor: "var(--surface-scrim)" }}
            onClick={() => setPendingDeleteSession(null)}
            aria-hidden="true"
          />
          <div className="sheet-panel relative z-10 w-full max-w-[440px] rounded-b-none px-6 pt-6 pb-[max(24px,env(safe-area-inset-bottom))] sm:rounded-b-lg">
            <h2
              id="delete-session-title"
              className="text-lg font-semibold text-text"
            >
              删除这条专注记录？
            </h2>
            <p className="mt-2 text-sm text-text-secondary">
              将移除这段 {formatDurationZh(pendingDeleteSession.actualFocusSec)}{" "}
              的记录，今日与本周统计会同步扣减，删除后无法撤销。
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={deletingSession}
                onClick={() => setPendingDeleteSession(null)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-border-strong px-5 text-sm font-medium text-text-secondary hover:bg-accent-subtle hover:text-text"
              >
                取消
              </button>
              <button
                type="button"
                disabled={deletingSession}
                onClick={() => void handleConfirmDeleteSession()}
                className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-danger-cta px-5 text-sm font-semibold text-danger-cta-fg disabled:opacity-50"
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
