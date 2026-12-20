import { useEffect, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import {
  BellOff,
  Flag,
  Focus,
  Minimize2,
  Pause,
  Play,
  Sun,
} from "lucide-react";
import { DurationEditor, type DurationEditorHandle, type DurationPreview } from "../components/DurationEditor";
import { DurationRuler } from "../components/DurationRuler";
import {
  FinishConfirmSheet,
  type FinishConfirmPayload,
} from "../components/FinishConfirmSheet";
import { MatterPickerDialog } from "../components/MatterPickerDialog";
import { TagPill } from "../components/TagPill";
import { TimerDisplay } from "../components/TimerDisplay";
import { hapticConfirm, hapticTap } from "../lib/haptics";
import { INDICATOR_SPRING, SNAPPY_TAP, STAGE_SWAP_VARIANTS } from "../lib/motion";
import {
  TAG_COLOR_VAR,
  type InterruptReason,
  type Tag,
  type TimerMode,
  type TimerSnapshot,
} from "../types/focus";

const IMMERSIVE_IDLE_HIDE_MS = 3000;
const TIMER_MODE_OPTIONS: readonly { value: TimerMode; label: string }[] = [
  { value: "countdown", label: "倒计时" },
  { value: "count_up", label: "正计时" },
];

interface TimerViewProps {
  loading: boolean;
  tags: Tag[];
  interruptReasons?: InterruptReason[];
  snapshot: TimerSnapshot;
  selectedDurationMin: number;
  selectedTimerMode?: TimerMode;
  quickDurationsMin?: readonly number[];
  selectedTagId: string | null;
  busyAction: boolean;
  focusModeEnabled?: boolean;
  keepScreenOn?: boolean;
  isDesktop?: boolean;
  immersiveActive?: boolean;
  dndActive?: boolean;
  trayFinishSignal?: number;
  onChangeDuration: (minutes: number) => void;
  onChangeTimerMode?: (mode: TimerMode) => void | Promise<void>;
  onStart: () => Promise<void>;
  onPause: () => Promise<void>;
  onResume: () => Promise<void>;
  onFinish: (
    interruptReasonId?: string | null,
    note?: string | null
  ) => Promise<unknown>;
  onCreateInterruptReason?: (name: string) => Promise<InterruptReason>;
  onSelectTag: (tagId: string | null) => Promise<void>;
  onToggleFocusMode?: () => Promise<void>;
  onToggleKeepScreenOn?: () => Promise<void>;
  onExitImmersive?: () => void;
  onOpenMatters: () => void;
}

export function TimerView({
  loading,
  tags,
  interruptReasons = [],
  snapshot,
  selectedDurationMin,
  selectedTimerMode = "countdown",
  quickDurationsMin,
  selectedTagId,
  busyAction,
  focusModeEnabled = false,
  keepScreenOn = false,
  isDesktop = false,
  immersiveActive = false,
  dndActive = false,
  trayFinishSignal = 0,
  onChangeDuration,
  onChangeTimerMode,
  onStart,
  onPause,
  onResume,
  onFinish,
  onCreateInterruptReason,
  onSelectTag,
  onToggleFocusMode,
  onToggleKeepScreenOn,
  onExitImmersive,
  onOpenMatters,
}: TimerViewProps) {
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [confirmFinishOpen, setConfirmFinishOpen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [revealTick, setRevealTick] = useState(0);
  const [editingDuration, setEditingDuration] = useState(false);
  const [editPreview, setEditPreview] = useState<DurationPreview | null>(null);
  const durationEditorRef = useRef<DurationEditorHandle>(null);

  const isIdle = snapshot.phase === "idle";
  const isPaused = snapshot.phase === "paused";
  const isCountUp = isIdle
    ? selectedTimerMode === "count_up"
    : snapshot.timerMode === "count_up";
  const canEditDuration =
    !loading && isIdle && !isCountUp && !immersiveActive && !busyAction;
  const showDurationEditor = canEditDuration && editingDuration;

  useEffect(() => {
    if (!canEditDuration && editingDuration) {
      setEditingDuration(false);
      setEditPreview(null);
    }
  }, [canEditDuration, editingDuration]);

  const handleStartDurationEdit = () => {
    if (!canEditDuration || editingDuration) return;
    hapticTap();
    setEditPreview({ minutes: selectedDurationMin, outOfRange: false });
    setEditingDuration(true);
  };

  const handleDurationCommit = (minutes: number) => {
    if (minutes !== selectedDurationMin) {
      onChangeDuration(minutes);
    }
    setEditingDuration(false);
    setEditPreview(null);
  };

  const handleDurationCancel = () => {
    setEditingDuration(false);
    setEditPreview(null);
  };
  const effectivePhase =
    isPaused && snapshot.pausedFromPhase
      ? snapshot.pausedFromPhase
      : snapshot.phase;
  const isOvertime = !isCountUp && effectivePhase === "overtime";
  const isGrace = !isCountUp && effectivePhase === "grace_overtime";

  const activeTagId = isIdle ? selectedTagId : snapshot.tagId;
  const activeTag = tags.find((t) => t.id === activeTagId) ?? null;

  const hasOpenModal = tagPickerOpen || confirmFinishOpen;
  const showControls = !immersiveActive || isPaused || hasOpenModal || controlsVisible;
  const lastTraySignalRef = useRef(trayFinishSignal);

  useEffect(() => {
    if (trayFinishSignal > lastTraySignalRef.current) {
      lastTraySignalRef.current = trayFinishSignal;
      if (!isIdle) {
        setConfirmFinishOpen(true);
      }
    }
  }, [trayFinishSignal, isIdle]);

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
    if (isCountUp) {
      // Count-up has no unreached goal: only warn when discarding < 60s; >= 60s saves directly.
      // See ADR 2026-12-19-count-up-timer-mode.
      if (snapshot.elapsedFocusSec < 60) {
        hapticTap();
        setConfirmFinishOpen(true);
      } else {
        hapticConfirm();
        void onFinish();
      }
      return;
    }
    if (effectivePhase === "focusing") {
      hapticTap();
      setConfirmFinishOpen(true);
    } else {
      hapticConfirm();
      void onFinish();
    }
  };

  const handleConfirmEarlyFinish = async (payload?: FinishConfirmPayload) => {
    setConfirmFinishOpen(false);
    await onFinish(payload?.interruptReasonId ?? null, payload?.note ?? null);
  };

  const handleTagSelect = async (tagId: string | null) => {
    await onSelectTag(tagId);
  };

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
          : isGrace
            ? "running-grace"
            : "running";

  return (
    <div
      className={`relative mx-auto flex w-full flex-1 flex-col justify-between pt-2 pb-3 ${
        immersiveActive ? "max-w-none" : "max-w-[560px]"
      }`}
      data-testid="timer-stage"
      data-immersive-controls={
        immersiveActive ? (showControls ? "visible" : "hidden") : undefined
      }
      onClick={handleImmersiveStageClick}
    >
      {/* Immersive floating control overlay (non-immersive feedback moved to root SnackbarHost) */}
      {/* See ADR 2026-12-19-floating-snackbar-host. */}
      {immersiveActive && (
        <div
          data-testid="immersive-top-overlay"
          aria-hidden={!showControls}
          className={`absolute inset-x-0 top-3 z-20 flex min-h-[48px] items-center justify-between gap-2 transition-[opacity,transform] duration-250 ${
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
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-accent-subtle px-3 text-xs font-medium text-text-secondary"
                aria-label="免打扰已开启"
              >
                <BellOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>免打扰中</span>
              </span>
            )}

            {!isDesktop && onToggleKeepScreenOn && (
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
      )}

      {/* Main center stage: Mode switcher (idle) + Tag pill + Timer digits + Ruler (countdown idle) */}
      <section
        aria-label="专注计时舞台"
        className={`flex flex-1 flex-col items-center justify-center ${
          immersiveActive ? "gap-4 py-2" : isIdle ? "gap-4 py-2" : "gap-7 py-4"
        }`}
      >
        {/* Mode Switcher (idle only, keeps timer header clean and free of controls) */}
        {/* See ADR 2026-12-19-count-up-timer-mode and ADR 2026-12-19-bottom-tab-navigation-and-me-hub. */}
        {!loading && isIdle && onChangeTimerMode && (
          <LayoutGroup id="timer-mode-switch">
            <div
              role="group"
              aria-label="计时模式"
              className="inline-grid grid-cols-2 gap-1 rounded-full border border-border bg-surface-sunken p-1 md:rounded-[8px] md:p-0.5"
            >
              {TIMER_MODE_OPTIONS.map((opt) => {
                const active = selectedTimerMode === opt.value;
                return (
                  <motion.button
                    key={opt.value}
                    type="button"
                    disabled={busyAction}
                    aria-pressed={active}
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      if (active) return;
                      hapticTap();
                      void onChangeTimerMode(opt.value);
                    }}
                    className={`relative min-h-[36px] rounded-full px-4 text-xs transition-colors duration-150 disabled:opacity-50 md:min-h-[30px] md:rounded-[6px] md:px-3.5 ${
                      active
                        ? "font-semibold text-text"
                        : "font-medium text-text-secondary hover:text-text"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layout="position"
                        layoutId="timer-mode-thumb"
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
        )}

        {/* Optional Tag Pill */}
        {loading ? (
          <div className="h-11 w-32 animate-pulse rounded-full bg-accent-subtle" />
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
            onClick={() => setTagPickerOpen(true)}
            subtle={!isIdle}
          />
        )}

        {/* Large Tabular Digits & Phase Badge */}
        <TimerDisplay
          snapshot={snapshot}
          selectedDurationMin={selectedDurationMin}
          selectedTimerMode={selectedTimerMode}
          loading={loading}
          immersive={immersiveActive}
          controlsVisible={showControls}
          disabled={busyAction}
          editing={showDurationEditor}
          editPreviewMin={editPreview?.minutes ?? null}
          editOutOfRange={editPreview?.outOfRange ?? false}
          onStartEdit={handleStartDurationEdit}
          onWheelAdjust={(deltaMin) => {
            if (!canEditDuration || showDurationEditor) return;
            onChangeDuration(selectedDurationMin + deltaMin);
          }}
        />

        {/* Horizontal Precision Dial (glides out cleanly once focus starts or in count-up mode) */}
        <div
          className={`flex w-full items-center justify-center ${
            immersiveActive ? "min-h-[32px]" : "min-h-[120px]"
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
                <div className="h-12 w-full animate-pulse rounded-md bg-accent-subtle" />
                <div className="flex gap-2">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-10 w-14 animate-pulse rounded-full bg-accent-subtle"
                    />
                  ))}
                </div>
              </motion.div>
            ) : isIdle && !isCountUp ? (
              <motion.div
                key="stage-ruler"
                variants={STAGE_SWAP_VARIANTS}
                initial="initial"
                animate="animate"
                exit="exit"
                className="w-full"
              >
                {showDurationEditor ? (
                  <DurationEditor
                    ref={durationEditorRef}
                    initialMinutes={selectedDurationMin}
                    onPreviewChange={setEditPreview}
                    onCommit={handleDurationCommit}
                    onCancel={handleDurationCancel}
                  />
                ) : (
                  <DurationRuler
                    value={selectedDurationMin}
                    quickAnchors={quickDurationsMin}
                    onChange={onChangeDuration}
                    disabled={busyAction}
                  />
                )}
              </motion.div>
            ) : null}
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
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-xs transition-colors duration-150 disabled:opacity-50 md:min-h-[32px] md:rounded-[8px] md:px-3 ${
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
              <div className="h-[52px] w-full max-w-[260px] animate-pulse rounded-full bg-accent-subtle md:h-[42px] md:max-w-[200px] md:rounded-[8px]" />
            ) : isIdle ? (
              <motion.button
                type="button"
                disabled={busyAction}
                whileTap={SNAPPY_TAP}
                onClick={() => {
                  durationEditorRef.current?.commitPendingEdit();
                  hapticConfirm();
                  void onStart();
                }}
                className="inline-flex h-[52px] w-full max-w-[260px] items-center justify-center gap-2 rounded-full bg-accent px-8 text-base font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover disabled:opacity-50 md:h-[42px] md:max-w-[200px] md:rounded-[8px] md:px-6 md:text-sm"
                style={{ boxShadow: "var(--shadow-sm)" }}
              >
                <Play
                  className="h-[18px] w-[18px] fill-current md:h-4 md:w-4"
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
                  className="inline-flex h-[50px] items-center justify-center gap-1.5 rounded-full border border-border-strong bg-surface-raised px-6 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-50 md:h-[42px] md:rounded-[8px] md:px-5"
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
                  className={`inline-flex h-[50px] min-w-[164px] items-center justify-center gap-2 rounded-full px-7 text-base font-semibold transition-colors duration-150 disabled:opacity-50 md:h-[42px] md:min-w-[144px] md:rounded-[8px] md:px-5 md:text-sm ${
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
            ) : isGrace ? (
              <motion.button
                type="button"
                tabIndex={showControls ? 0 : -1}
                disabled={busyAction}
                whileTap={SNAPPY_TAP}
                onClick={handleRequestFinish}
                className="inline-flex h-[50px] min-w-[164px] items-center justify-center gap-2 rounded-full border border-flow-border bg-surface-raised px-7 text-sm font-semibold text-flow-fg transition-colors duration-150 hover:bg-flow-subtle disabled:opacity-50 md:h-[42px] md:min-w-[144px] md:rounded-[8px] md:px-5"
                style={{ boxShadow: "var(--shadow-sm)" }}
              >
                <Flag className="h-4 w-4" strokeWidth={1.75} />
                <span>结束</span>
              </motion.button>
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
                className={`inline-flex h-[50px] min-w-[164px] items-center justify-center gap-2 rounded-full border bg-surface-raised px-7 text-sm font-semibold transition-colors duration-150 disabled:opacity-50 md:h-[42px] md:min-w-[144px] md:rounded-[8px] md:px-5 ${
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

        {!loading && isIdle && !immersiveActive && (
          <p className="hidden text-[11px] font-medium text-text-muted md:block">
            {isCountUp
              ? "按 Space 开始专注"
              : "按 Space 开始专注 · 滚轮微调时长"}
          </p>
        )}
      </div>

      {/* Pure Matter Selection Dialog (no drawer, no inline creation) */}
      <MatterPickerDialog
        open={tagPickerOpen}
        title="选择事项"
        tags={tags}
        selectedTagId={activeTagId}
        onSelect={handleTagSelect}
        onOpenManage={onOpenMatters}
        onClose={() => setTagPickerOpen(false)}
      />

      {/* Early Finish Confirmation Sheet */}
      <FinishConfirmSheet
        open={confirmFinishOpen}
        elapsedFocusSec={snapshot.elapsedFocusSec}
        busy={busyAction}
        interruptReasons={interruptReasons}
        onCreateInterruptReason={onCreateInterruptReason}
        onConfirm={(payload) => void handleConfirmEarlyFinish(payload)}
        onCancel={() => setConfirmFinishOpen(false)}
      />
    </div>
  );
}
