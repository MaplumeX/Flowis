import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  BellOff,
  Flag,
  Focus,
  Minimize2,
  Pause,
  Play,
  Sun,
  X,
} from "lucide-react";
import { DurationRuler } from "../components/DurationRuler";
import { FinishConfirmSheet } from "../components/FinishConfirmSheet";
import { MatterPickerDialog } from "../components/MatterPickerDialog";
import { PostFinishToast } from "../components/PostFinishToast";
import { TagPill } from "../components/TagPill";
import { TimerDisplay } from "../components/TimerDisplay";
import { hapticConfirm, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP, STAGE_SWAP_VARIANTS, TOAST_VARIANTS } from "../lib/motion";
import {
  TAG_COLOR_VAR,
  type FocusSession,
  type Tag,
  type TimerSnapshot,
} from "../types/focus";

const IMMERSIVE_IDLE_HIDE_MS = 3000;

interface TimerViewProps {
  loading: boolean;
  error: string | null;
  tags: Tag[];
  snapshot: TimerSnapshot;
  selectedDurationMin: number;
  quickDurationsMin?: readonly number[];
  selectedTagId: string | null;
  busyAction: boolean;
  postFinish: {
    session: FocusSession | null;
    discardedShort: boolean;
  } | null;
  focusModeEnabled?: boolean;
  keepScreenOn?: boolean;
  immersiveActive?: boolean;
  dndActive?: boolean;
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
  onToggleFocusMode?: () => Promise<void>;
  onToggleKeepScreenOn?: () => Promise<void>;
  onExitImmersive?: () => void;
  onOpenMatters: () => void;
  onReload: () => Promise<void>;
  onDismissPostFinish: () => void;
  updateAvailableVersion?: string | null;
  onOpenAbout?: () => void;
  onDismissUpdateBanner?: () => void;
}

export function TimerView({
  loading,
  error,
  tags,
  snapshot,
  selectedDurationMin,
  quickDurationsMin,
  selectedTagId,
  busyAction,
  postFinish,
  focusModeEnabled = false,
  keepScreenOn = false,
  immersiveActive = false,
  dndActive = false,
  onChangeDuration,
  onStart,
  onPause,
  onResume,
  onFinish,
  onSelectTag,
  onAssignPostFinishTag,
  onToggleFocusMode,
  onToggleKeepScreenOn,
  onExitImmersive,
  onOpenMatters,
  onReload,
  onDismissPostFinish,
  updateAvailableVersion = null,
  onOpenAbout,
  onDismissUpdateBanner,
}: TimerViewProps) {
  const [tagSheetMode, setTagSheetMode] = useState<
    null | "current" | "post_finish"
  >(null);
  const [confirmFinishOpen, setConfirmFinishOpen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [revealTick, setRevealTick] = useState(0);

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

  const hasOpenModal = tagSheetMode !== null || confirmFinishOpen;
  const showControls = !immersiveActive || isPaused || hasOpenModal || controlsVisible;

  // Auto-hide immersive controls after 3s of inactivity while running; keep visible while
  // paused or displaying a modal so Finish/Resume and dialogs never shift unexpectedly.
  // See ADR 2026-12-18-immersive-focus-mode-and-dnd.
  useEffect(() => {
    if (!immersiveActive) {
      setControlsVisible(true);
      return;
    }
    if (isPaused || hasOpenModal) {
      setControlsVisible(true);
      return;
    }
    if (!controlsVisible) return;
    const timer = window.setTimeout(() => {
      setControlsVisible(false);
    }, IMMERSIVE_IDLE_HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [immersiveActive, isPaused, hasOpenModal, controlsVisible, revealTick]);

  useEffect(() => {
    if (!immersiveActive || hasOpenModal || !onExitImmersive) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        hapticTap();
        onExitImmersive();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [immersiveActive, hasOpenModal, onExitImmersive]);

  const handleImmersiveStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!immersiveActive) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, [role='dialog']")) {
      setRevealTick((t) => t + 1);
      return;
    }
    if (isPaused) {
      setControlsVisible(true);
      return;
    }
    if (controlsVisible) {
      setControlsVisible(false);
    } else {
      setControlsVisible(true);
      setRevealTick((t) => t + 1);
    }
  };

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
        : isOvertime
          ? "running-overtime"
          : "running";

  return (
    <div
      className="flex flex-1 flex-col justify-between pt-3 pb-4"
      data-testid="timer-stage"
      data-immersive-controls={
        immersiveActive ? (showControls ? "visible" : "hidden") : undefined
      }
      onClick={handleImmersiveStageClick}
    >
      {/* Top feedback slot (Immersive floating bar, Error alert, or Post-finish feedback) */}
      <div className="min-h-[48px]">
        {immersiveActive ? (
          <div
            data-testid="immersive-top-overlay"
            aria-hidden={!showControls}
            className={`flex min-h-[48px] items-center justify-between gap-2 transition-[opacity,transform] duration-250 ${
              showControls
                ? "translate-y-0 opacity-100"
                : "pointer-events-none -translate-y-2 opacity-0"
            }`}
          >
            <motion.button
              type="button"
              tabIndex={showControls ? 0 : -1}
              whileTap={SNAPPY_TAP}
              onClick={() => {
                hapticTap();
                onExitImmersive?.();
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-border bg-surface-raised px-3.5 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
              aria-label="退出全屏"
            >
              <Minimize2 className="h-4 w-4" strokeWidth={1.75} />
              <span>退出全屏</span>
            </motion.button>

            <div className="flex items-center gap-2">
              {dndActive && (
                <span
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-surface-sunken px-3 text-xs font-medium text-text-secondary"
                  aria-label="免打扰已开启"
                >
                  <BellOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>免打扰中</span>
                </span>
              )}

              {onToggleKeepScreenOn && (
                <motion.button
                  type="button"
                  tabIndex={showControls ? 0 : -1}
                  whileTap={SNAPPY_TAP}
                  aria-pressed={keepScreenOn}
                  aria-label="切换屏幕常亮"
                  onClick={() => {
                    hapticTap();
                    setRevealTick((t) => t + 1);
                    void onToggleKeepScreenOn();
                  }}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors duration-150 ${
                    keepScreenOn
                      ? "border-border-strong bg-accent-subtle text-text"
                      : "border-border bg-surface-raised text-text-secondary hover:text-text"
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" strokeWidth={1.9} />
                  <span>{keepScreenOn ? "常亮 · 开" : "常亮"}</span>
                </motion.button>
              )}
            </div>
          </div>
        ) : (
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
            ) : isIdle && updateAvailableVersion && onOpenAbout ? (
              <motion.div
                key="timer-update-hint"
                variants={TOAST_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                className="flex items-center justify-between gap-2 rounded-full border border-border bg-surface-raised py-1.5 pl-3.5 pr-1.5 text-xs text-text-secondary"
                style={{ boxShadow: "var(--shadow-sm)" }}
              >
                <button
                  type="button"
                  onClick={() => {
                    hapticTap();
                    onOpenAbout();
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left transition-colors duration-150 hover:text-text"
                >
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: "var(--flow-digits)" }}
                  />
                  <span className="truncate font-medium">
                    发现新版本 v{updateAvailableVersion} · 查看
                  </span>
                </button>
                {onDismissUpdateBanner && (
                  <button
                    type="button"
                    aria-label="暂时忽略更新提示"
                    onClick={() => {
                      hapticTap();
                      onDismissUpdateBanner();
                    }}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-surface-sunken hover:text-text"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                )}
              </motion.div>
            ) : null}
          </AnimatePresence>
        )}
      </div>

      {/* Main center stage: Tag pill + Timer digits + Ruler (when idle) */}
      <section
        aria-label="专注计时舞台"
        className={`flex flex-1 flex-col items-center justify-center ${
          immersiveActive ? "gap-4 py-2" : "gap-7 py-4"
        }`}
      >
        {/* Optional Tag Pill */}
        {loading ? (
          <div className="h-11 w-32 animate-pulse rounded-full bg-surface-sunken" />
        ) : immersiveActive && !showControls ? (
          <div className="flex min-h-[44px] items-center justify-center">
            {activeTag && (
              <span
                title={activeTag.name}
                className="inline-flex max-w-[240px] items-center gap-2 text-sm font-medium text-text-muted"
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: TAG_COLOR_VAR[activeTag.colorKey] }}
                  aria-hidden="true"
                />
                <span className="truncate">{activeTag.name}</span>
              </span>
            )}
          </div>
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
          immersive={immersiveActive}
          controlsVisible={showControls}
        />

        {/* Horizontal Precision Dial (glides out cleanly once focus starts) */}
        <div
          className={`flex w-full items-center justify-center ${
            immersiveActive ? "min-h-[32px]" : "min-h-[132px]"
          }`}
        >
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
                  quickAnchors={quickDurationsMin}
                  onChange={onChangeDuration}
                  disabled={busyAction}
                />
              </motion.div>
            ) : (
              <motion.div
                key={`stage-hint-${effectivePhase}-${isPaused ? "p" : "r"}-${immersiveActive ? "i" : "n"}`}
                variants={STAGE_SWAP_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                className="text-center text-xs text-text-muted transition-opacity duration-250"
                style={{ opacity: showControls ? 1 : 0 }}
                aria-hidden={!showControls}
              >
                {isPaused
                  ? isGrace
                    ? "缓冲期内结束仍记为按时完成"
                    : "暂停时段不会计入有效专注时长"
                  : isOvertime
                    ? "保持专注节奏，准备好了可先暂停再结束"
                    : isGrace
                      ? "未操作将在缓冲结束后自动切入心流正向计时"
                      : immersiveActive
                        ? "轻触屏幕空白处可收起或唤出控制"
                        : "可随时点击上方事项补充或更换分类"}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>

      {/* Bottom Action Bar: 1 primary CTA hierarchy with smooth stage swaps */}
      <div
        data-testid="immersive-bottom-overlay"
        aria-hidden={immersiveActive && !showControls}
        className={`flex min-h-[60px] flex-col items-center justify-center gap-3 pt-2 transition-[opacity,transform] duration-250 ${
          immersiveActive && !showControls
            ? "pointer-events-none translate-y-2 opacity-0"
            : "translate-y-0 opacity-100"
        }`}
      >
        {!loading && isIdle && onToggleFocusMode && (
          <motion.button
            type="button"
            disabled={busyAction}
            whileTap={SNAPPY_TAP}
            aria-pressed={focusModeEnabled}
            onClick={() => {
              hapticTap();
              void onToggleFocusMode();
            }}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-xs transition-colors duration-150 disabled:opacity-50 ${
              focusModeEnabled
                ? "border-border-strong bg-accent-subtle font-semibold text-text"
                : "border-border bg-surface-raised font-medium text-text-secondary hover:text-text"
            }`}
          >
            <Focus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.9} />
            <span>{focusModeEnabled ? "专注模式 · 开" : "专注模式"}</span>
            {focusModeEnabled && (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                aria-hidden="true"
              />
            )}
          </motion.button>
        )}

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
                  <Flag className="h-4 w-4" strokeWidth={1.75} />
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
            ) : (
              <motion.button
                type="button"
                tabIndex={showControls ? 0 : -1}
                disabled={busyAction}
                whileTap={SNAPPY_TAP}
                onClick={() => {
                  hapticTap();
                  void onPause();
                }}
                className={`inline-flex h-[50px] min-w-[164px] items-center justify-center gap-2 rounded-full border bg-surface-raised px-7 text-sm font-semibold transition-colors duration-150 disabled:opacity-50 ${
                  isOvertime
                    ? "border-flow-border text-flow-fg hover:bg-flow-subtle"
                    : "border-border-strong text-text hover:bg-accent-subtle"
                }`}
                style={{ boxShadow: "var(--shadow-sm)" }}
              >
                <Pause className="h-4 w-4" strokeWidth={2} />
                <span>暂停</span>
              </motion.button>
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
