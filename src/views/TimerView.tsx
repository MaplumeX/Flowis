import { useState } from "react";
import { AlertCircle, Pause, Play, Square } from "lucide-react";
import { DurationRuler } from "../components/DurationRuler";
import { FinishConfirmSheet } from "../components/FinishConfirmSheet";
import { PostFinishToast } from "../components/PostFinishToast";
import { TagPickerSheet } from "../components/TagPickerSheet";
import { TagPill } from "../components/TagPill";
import { TimerDisplay } from "../components/TimerDisplay";
import type {
  FocusSession,
  Tag,
  TagColorKey,
  TimerSnapshot,
} from "../types/focus";

interface TimerViewProps {
  loading: boolean;
  error: string | null;
  tags: Tag[];
  snapshot: TimerSnapshot;
  selectedDurationMin: number;
  selectedTagId: string | null;
  busyAction: boolean;
  postFinish: {
    session: FocusSession | null;
    discardedShort: boolean;
  } | null;
  onChangeDuration: (minutes: number) => void;
  onStart: () => Promise<void>;
  onPause: () => Promise<void>;
  onResume: () => Promise<void>;
  onFinish: () => Promise<unknown>;
  onSelectTag: (tagId: string | null) => Promise<void>;
  onAssignPostFinishTag: (
    sessionId: string,
    tagId: string | null
  ) => Promise<void>;
  onCreateTag: (name: string, colorKey: TagColorKey) => Promise<Tag>;
  onReload: () => Promise<void>;
  onDismissPostFinish: () => void;
}

export function TimerView({
  loading,
  error,
  tags,
  snapshot,
  selectedDurationMin,
  selectedTagId,
  busyAction,
  postFinish,
  onChangeDuration,
  onStart,
  onPause,
  onResume,
  onFinish,
  onSelectTag,
  onAssignPostFinishTag,
  onCreateTag,
  onReload,
  onDismissPostFinish,
}: TimerViewProps) {
  const [tagSheetMode, setTagSheetMode] = useState<
    null | "current" | "post_finish"
  >(null);
  const [confirmFinishOpen, setConfirmFinishOpen] = useState(false);

  const isIdle = snapshot.phase === "idle";
  const isPaused = snapshot.phase === "paused";
  const effectivePhase =
    isPaused && snapshot.pausedFromPhase
      ? snapshot.pausedFromPhase
      : snapshot.phase;
  const isOvertime = effectivePhase === "overtime";
  const isGrace = effectivePhase === "grace_overtime";

  const activeTagId = isIdle ? selectedTagId : snapshot.tagId;
  const activeTag = tags.find((t) => t.id === activeTagId) ?? null;

  const handleRequestFinish = () => {
    if (effectivePhase === "focusing") {
      setConfirmFinishOpen(true);
    } else {
      void onFinish();
    }
  };

  const handleConfirmEarlyFinish = async () => {
    setConfirmFinishOpen(false);
    await onFinish();
  };

  const handleTagSelect = async (tagId: string | null) => {
    if (tagSheetMode === "post_finish" && postFinish?.session) {
      await onAssignPostFinishTag(postFinish.session.id, tagId);
    } else {
      await onSelectTag(tagId);
    }
  };

  const pickerSelectedId =
    tagSheetMode === "post_finish"
      ? (postFinish?.session?.tagId ?? null)
      : activeTagId;

  return (
    <div className="flex flex-1 flex-col justify-between pt-3 pb-4">
      {/* Top feedback slot (Error alert or Post-finish feedback) */}
      <div className="min-h-[48px]">
        {error ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-md border border-danger-border bg-danger-subtle px-4 py-3 text-sm text-danger-fg"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
              <span className="font-medium leading-snug">{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void onReload()}
              className="inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 text-xs font-semibold text-danger-fg transition-colors duration-150 hover:bg-surface-raised/60"
            >
              重新加载
            </button>
          </div>
        ) : isIdle && postFinish ? (
          <PostFinishToast
            session={postFinish.session}
            discardedShort={postFinish.discardedShort}
            onAssignTag={() => setTagSheetMode("post_finish")}
            onDismiss={onDismissPostFinish}
          />
        ) : null}
      </div>

      {/* Main center stage: Tag pill + Timer digits + Ruler (when idle) */}
      <section
        aria-label="专注计时舞台"
        className="flex flex-1 flex-col items-center justify-center gap-7 py-4"
      >
        {/* Optional Tag Pill */}
        {loading ? (
          <div className="h-11 w-32 animate-pulse rounded-full bg-surface-sunken" />
        ) : (
          <TagPill
            tag={activeTag}
            onClick={() => setTagSheetMode("current")}
            subtle={!isIdle}
          />
        )}

        {/* Large Tabular Digits & Phase Badge */}
        <TimerDisplay
          snapshot={snapshot}
          selectedDurationMin={selectedDurationMin}
          loading={loading}
        />

        {/* Horizontal Precision Dial (recedes cleanly once focus starts) */}
        <div className="flex min-h-[132px] w-full items-center justify-center">
          {loading ? (
            <div className="flex w-full flex-col items-center gap-4">
              <div className="h-12 w-full animate-pulse rounded-md bg-surface-sunken" />
              <div className="flex gap-2">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-10 w-14 animate-pulse rounded-full bg-surface-sunken"
                  />
                ))}
              </div>
            </div>
          ) : isIdle ? (
            <DurationRuler
              value={selectedDurationMin}
              onChange={onChangeDuration}
              disabled={busyAction}
            />
          ) : (
            <div className="text-center text-xs text-text-muted">
              {isOvertime
                ? "保持专注节奏，准备好了再点击结束"
                : isGrace
                  ? "未操作将在缓冲结束后自动切入心流正向计时"
                  : isPaused
                    ? "暂停时段不会计入有效专注时长"
                    : "可随时点击上方标签补充或更换分类"}
            </div>
          )}
        </div>
      </section>

      {/* Bottom Action Bar: 1 primary CTA hierarchy */}
      <div className="flex min-h-[60px] items-center justify-center gap-3 pt-2">
        {loading ? (
          <div className="h-[52px] w-full max-w-[260px] animate-pulse rounded-full bg-surface-sunken" />
        ) : isIdle ? (
          <button
            type="button"
            disabled={busyAction}
            onClick={() => void onStart()}
            className="inline-flex h-[52px] w-full max-w-[260px] items-center justify-center gap-2 rounded-full bg-accent px-8 text-base font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover disabled:opacity-50"
            style={{ boxShadow: "var(--shadow-sm)" }}
          >
            <Play className="h-[18px] w-[18px] fill-current" strokeWidth={1.75} />
            <span>开始专注</span>
          </button>
        ) : isPaused ? (
          <>
            <button
              type="button"
              disabled={busyAction}
              onClick={handleRequestFinish}
              className="inline-flex h-[50px] items-center justify-center gap-1.5 rounded-full border border-border-strong bg-surface-raised px-6 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-50"
            >
              <Square className="h-4 w-4" strokeWidth={1.75} />
              <span>结束</span>
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void onResume()}
              className={`inline-flex h-[50px] min-w-[164px] items-center justify-center gap-2 rounded-full px-7 text-base font-semibold transition-colors duration-150 disabled:opacity-50 ${
                isOvertime
                  ? "bg-flow-cta text-flow-cta-fg hover:bg-flow-cta-hover"
                  : "bg-accent text-accent-fg hover:bg-accent-hover"
              }`}
              style={{ boxShadow: "var(--shadow-sm)" }}
            >
              <Play className="h-4 w-4 fill-current" strokeWidth={1.75} />
              <span>继续专注</span>
            </button>
          </>
        ) : isOvertime || isGrace ? (
          <>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void onPause()}
              className="inline-flex h-[50px] items-center justify-center gap-1.5 rounded-full border border-border-strong bg-surface-raised px-5 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-50"
            >
              <Pause className="h-4 w-4" strokeWidth={1.75} />
              <span>暂停</span>
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={handleRequestFinish}
              className={`inline-flex h-[50px] min-w-[172px] items-center justify-center gap-2 rounded-full px-7 text-base font-semibold transition-colors duration-150 disabled:opacity-50 ${
                isOvertime
                  ? "bg-flow-cta text-flow-cta-fg hover:bg-flow-cta-hover"
                  : "bg-accent text-accent-fg hover:bg-accent-hover"
              }`}
              style={{ boxShadow: "var(--shadow-sm)" }}
            >
              <Square className="h-4 w-4 fill-current" strokeWidth={1.75} />
              <span>结束专注</span>
            </button>
          </>
        ) : (
          /* Focusing countdown: calm, non-distracting controls */
          <>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void onPause()}
              className="inline-flex h-[50px] min-w-[136px] items-center justify-center gap-2 rounded-full border border-border-strong bg-surface-raised px-6 text-sm font-semibold text-text transition-colors duration-150 hover:bg-accent-subtle disabled:opacity-50"
              style={{ boxShadow: "var(--shadow-sm)" }}
            >
              <Pause className="h-4 w-4" strokeWidth={2} />
              <span>暂停</span>
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={handleRequestFinish}
              className="inline-flex h-[50px] items-center justify-center gap-1.5 rounded-full px-5 text-sm font-medium text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-50"
            >
              <Square className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>结束</span>
            </button>
          </>
        )}
      </div>

      {/* Tag Picker Sheet */}
      <TagPickerSheet
        open={tagSheetMode !== null}
        title={tagSheetMode === "post_finish" ? "为刚才的专注补选标签" : "专注标签"}
        tags={tags}
        selectedTagId={pickerSelectedId}
        onSelect={handleTagSelect}
        onCreateTag={onCreateTag}
        onClose={() => setTagSheetMode(null)}
      />

      {/* Early Finish Confirmation Sheet */}
      <FinishConfirmSheet
        open={confirmFinishOpen}
        elapsedFocusSec={snapshot.elapsedFocusSec}
        busy={busyAction}
        onConfirm={() => void handleConfirmEarlyFinish()}
        onCancel={() => setConfirmFinishOpen(false)}
      />
    </div>
  );
}
