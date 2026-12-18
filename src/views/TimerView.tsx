import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, Pause, Play, Square } from "lucide-react";
import { DurationRuler } from "../components/DurationRuler";
import { FinishConfirmSheet } from "../components/FinishConfirmSheet";
import { MatterPickerDialog } from "../components/MatterPickerDialog";
import { PostFinishToast } from "../components/PostFinishToast";
import { TagPill } from "../components/TagPill";
import { TimerDisplay } from "../components/TimerDisplay";
import { hapticConfirm, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP, STAGE_SWAP_VARIANTS, TOAST_VARIANTS } from "../lib/motion";
import type {
  FocusSession,
  Tag,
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
  onOpenMatters: () => void;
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
  onOpenMatters,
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
      hapticTap();
      setConfirmFinishOpen(true);
    } else {
      hapticConfirm();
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

  const ctaKey = loading
    ? "loading"
    : isIdle
      ? "idle"
      : isPaused
        ? isOvertime
          ? "paused-overtime"
          : "paused"
        : isOvertime || isGrace
          ? isOvertime
            ? "overtime"
            : "grace"
          : "focusing";

  return (
    <div className="flex flex-1 flex-col justify-between pt-3 pb-4">
      {/* Top feedback slot (Error alert or Post-finish feedback) */}
      <div className="min-h-[48px]">
        <AnimatePresence mode="wait">
          {error ? (
            <motion.div
              key="timer-error"
              variants={TOAST_VARIANTS}
              initial="initial"
              animate="animate"
              exit="exit"
              role="alert"
              className="flex items-center justify-between gap-3 rounded-md border border-danger-border bg-danger-subtle px-4 py-3 text-sm text-danger-fg"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
                <span className="font-medium leading-snug">{error}</span>
              </div>
              <motion.button
                type="button"
                whileTap={SNAPPY_TAP}
                onClick={() => {
                  hapticTap();
                  void onReload();
                }}
                className="inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 text-xs font-semibold text-danger-fg transition-colors duration-150 hover:bg-surface-raised/60"
              >
                重新加载
              </motion.button>
            </motion.div>
          ) : isIdle && postFinish ? (
            <PostFinishToast
              key="timer-post-finish"
              session={postFinish.session}
              discardedShort={postFinish.discardedShort}
              onAssignTag={() => setTagSheetMode("post_finish")}
              onDismiss={onDismissPostFinish}
            />
          ) : null}
        </AnimatePresence>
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

        {/* Horizontal Precision Dial (glides out cleanly once focus starts) */}
        <div className="flex min-h-[132px] w-full items-center justify-center">
          <AnimatePresence mode="wait" initial={false}>
            {loading ? (
              <motion.div
                key="stage-loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex w-full flex-col items-center gap-4"
              >
                <div className="h-12 w-full animate-pulse rounded-md bg-surface-sunken" />
                <div className="flex gap-2">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-10 w-14 animate-pulse rounded-full bg-surface-sunken"
                    />
                  ))}
                </div>
              </motion.div>
            ) : isIdle ? (
              <motion.div
                key="stage-ruler"
                variants={STAGE_SWAP_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                className="w-full"
              >
                <DurationRuler
                  value={selectedDurationMin}
                  onChange={onChangeDuration}
                  disabled={busyAction}
                />
              </motion.div>
            ) : (
              <motion.div
                key={`stage-hint-${effectivePhase}-${isPaused ? "p" : "r"}`}
                variants={STAGE_SWAP_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                className="text-center text-xs text-text-muted"
              >
                {isOvertime
                  ? "保持专注节奏，准备好了再点击结束"
                  : isGrace
                    ? "未操作将在缓冲结束后自动切入心流正向计时"
                    : isPaused
                      ? "暂停时段不会计入有效专注时长"
                      : "可随时点击上方事项补充或更换分类"}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>

      {/* Bottom Action Bar: 1 primary CTA hierarchy with smooth stage swaps */}
      <div className="flex min-h-[60px] items-center justify-center pt-2">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={ctaKey}
            variants={STAGE_SWAP_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            className="flex w-full items-center justify-center gap-3"
          >
            {loading ? (
              <div className="h-[52px] w-full max-w-[260px] animate-pulse rounded-full bg-surface-sunken" />
            ) : isIdle ? (
              <motion.button
                type="button"
                disabled={busyAction}
                whileTap={SNAPPY_TAP}
                onClick={() => {
                  hapticConfirm();
                  void onStart();
                }}
                className="inline-flex h-[52px] w-full max-w-[260px] items-center justify-center gap-2 rounded-full bg-accent px-8 text-base font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover disabled:opacity-50"
                style={{ boxShadow: "var(--shadow-sm)" }}
              >
                <Play
                  className="h-[18px] w-[18px] fill-current"
                  strokeWidth={1.75}
                />
                <span>开始专注</span>
              </motion.button>
            ) : isPaused ? (
              <>
                <motion.button
                  type="button"
                  disabled={busyAction}
                  whileTap={SNAPPY_TAP}
                  onClick={handleRequestFinish}
                  className="inline-flex h-[50px] items-center justify-center gap-1.5 rounded-full border border-border-strong bg-surface-raised px-6 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-50"
                >
                  <Square className="h-4 w-4" strokeWidth={1.75} />
                  <span>结束</span>
                </motion.button>
                <motion.button
                  type="button"
                  disabled={busyAction}
                  whileTap={SNAPPY_TAP}
                  onClick={() => {
                    hapticConfirm();
                    void onResume();
                  }}
                  className={`inline-flex h-[50px] min-w-[164px] items-center justify-center gap-2 rounded-full px-7 text-base font-semibold transition-colors duration-150 disabled:opacity-50 ${
                    isOvertime
                      ? "bg-flow-cta text-flow-cta-fg hover:bg-flow-cta-hover"
                      : "bg-accent text-accent-fg hover:bg-accent-hover"
                  }`}
                  style={{ boxShadow: "var(--shadow-sm)" }}
                >
                  <Play className="h-4 w-4 fill-current" strokeWidth={1.75} />
                  <span>继续专注</span>
                </motion.button>
              </>
            ) : isOvertime || isGrace ? (
              <>
                <motion.button
                  type="button"
                  disabled={busyAction}
                  whileTap={SNAPPY_TAP}
                  onClick={() => {
                    hapticTap();
                    void onPause();
                  }}
                  className="inline-flex h-[50px] items-center justify-center gap-1.5 rounded-full border border-border-strong bg-surface-raised px-5 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-50"
                >
                  <Pause className="h-4 w-4" strokeWidth={1.75} />
                  <span>暂停</span>
                </motion.button>
                <motion.button
                  type="button"
                  disabled={busyAction}
                  whileTap={SNAPPY_TAP}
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
                </motion.button>
              </>
            ) : (
              <>
                <motion.button
                  type="button"
                  disabled={busyAction}
                  whileTap={SNAPPY_TAP}
                  onClick={() => {
                    hapticTap();
                    void onPause();
                  }}
                  className="inline-flex h-[50px] min-w-[136px] items-center justify-center gap-2 rounded-full border border-border-strong bg-surface-raised px-6 text-sm font-semibold text-text transition-colors duration-150 hover:bg-accent-subtle disabled:opacity-50"
                  style={{ boxShadow: "var(--shadow-sm)" }}
                >
                  <Pause className="h-4 w-4" strokeWidth={2} />
                  <span>暂停</span>
                </motion.button>
                <motion.button
                  type="button"
                  disabled={busyAction}
                  whileTap={SNAPPY_TAP}
                  onClick={handleRequestFinish}
                  className="inline-flex h-[50px] items-center justify-center gap-1.5 rounded-full px-5 text-sm font-medium text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-50"
                >
                  <Square className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>结束</span>
                </motion.button>
              </>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Pure Matter Selection Dialog (no drawer, no inline creation) */}
      <MatterPickerDialog
        open={tagSheetMode !== null}
        title={
          tagSheetMode === "post_finish" ? "为刚才的专注补选事项" : "选择事项"
        }
        tags={tags}
        selectedTagId={pickerSelectedId}
        onSelect={handleTagSelect}
        onOpenManage={onOpenMatters}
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
