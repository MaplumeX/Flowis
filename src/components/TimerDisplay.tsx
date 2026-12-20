import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, Pause, Pencil, Sparkles } from "lucide-react";
import {
  formatCompactDuration,
  formatGraceRemaining,
  formatTimerDigits,
} from "../lib/format";
import {
  BADGE_SWAP_VARIANTS,
  EMPHASIZED_DECEL,
  SNAPPY_TAP,
} from "../lib/motion";
import type { TimerMode, TimerSnapshot } from "../types/focus";

interface TimerDisplayProps {
  snapshot: TimerSnapshot;
  selectedDurationMin: number;
  selectedTimerMode?: TimerMode;
  loading: boolean;
  immersive?: boolean;
  controlsVisible?: boolean;
  disabled?: boolean;
  editing?: boolean;
  editPreviewMin?: number | null;
  editOutOfRange?: boolean;
  onStartEdit?: () => void;
  onWheelAdjust?: (deltaMin: number) => void;
}

export function TimerDisplay({
  snapshot,
  selectedDurationMin,
  selectedTimerMode = "countdown",
  loading,
  immersive = false,
  controlsVisible = true,
  disabled = false,
  editing = false,
  editPreviewMin = null,
  editOutOfRange = false,
  onStartEdit,
  onWheelAdjust,
}: TimerDisplayProps) {
  const isIdle = snapshot.phase === "idle";
  const isCountUp = isIdle
    ? selectedTimerMode === "count_up"
    : snapshot.timerMode === "count_up";
  const canStartEdit =
    !loading &&
    isIdle &&
    !isCountUp &&
    !immersive &&
    !disabled &&
    Boolean(onStartEdit);

  if (loading) {
    return (
      <div
        className="flex flex-col items-center justify-center py-6"
        aria-busy="true"
        aria-label="加载计时状态"
      >
        <div className="h-6 w-24 animate-pulse rounded-full bg-accent-subtle" />
        <div className="mt-5 h-[68px] w-48 animate-pulse rounded-md bg-accent-subtle" />
        <div className="mt-5 h-1 w-40 animate-pulse rounded-full bg-accent-subtle" />
      </div>
    );
  }

  const effectivePhase =
    snapshot.phase === "paused" && snapshot.pausedFromPhase
      ? snapshot.pausedFromPhase
      : snapshot.phase;

  const isPaused = snapshot.phase === "paused";
  const isOvertime = !isCountUp && effectivePhase === "overtime";
  const isGrace = !isCountUp && effectivePhase === "grace_overtime";

  let digitsText: string;
  if (isIdle) {
    const idleDurationMin =
      editing && editPreviewMin != null ? editPreviewMin : selectedDurationMin;
    digitsText = isCountUp
      ? "00:00"
      : formatTimerDigits(idleDurationMin * 60);
  } else if (isCountUp) {
    digitsText = formatTimerDigits(snapshot.elapsedFocusSec);
  } else if (isOvertime) {
    digitsText = `+${formatTimerDigits(snapshot.overtimeSec)}`;
  } else if (isGrace) {
    digitsText = "00:00";
  } else {
    digitsText = formatTimerDigits(snapshot.remainingSec);
  }

  const progressRatio =
    isIdle || snapshot.plannedSec <= 0
      ? 0
      : Math.min(1, snapshot.elapsedFocusSec / snapshot.plannedSec);
  const graceRemainingSec = isGrace
    ? Math.max(0, snapshot.graceSec - snapshot.overtimeSec)
    : 0;
  const graceProgressRatio =
    isGrace && snapshot.graceSec > 0
      ? Math.min(1, graceRemainingSec / snapshot.graceSec)
      : 0;
  const graceRemainingLabel = formatGraceRemaining(graceRemainingSec);

  const badgeKey = isPaused
    ? isCountUp
      ? "paused-count-up"
      : isOvertime
        ? "paused-overtime"
        : isGrace
          ? "paused-grace"
          : "paused"
    : isCountUp
      ? isIdle
        ? "idle-count-up"
        : "count-up"
      : isOvertime
        ? "overtime"
        : isGrace
          ? "grace"
          : !isIdle
            ? "focusing"
            : "idle";

  const isWideDigits = digitsText.length > 5;
  const hideRestingBadge =
    immersive && !controlsVisible && !isPaused && !isOvertime && !isGrace;

  return (
    <div className="flex flex-col items-center justify-center select-none">
      {/* Fixed-height status badge slot prevents vertical layout shift across phase transitions */}
      <div
        className="flex h-8 items-center justify-center transition-opacity duration-250"
        style={{ opacity: hideRestingBadge ? 0 : 1 }}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={badgeKey}
            variants={BADGE_SWAP_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            className="flex items-center justify-center"
          >
            {isPaused ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-subtle px-3 py-1 text-xs font-medium text-text-secondary">
                <Pause className="h-3.5 w-3.5" strokeWidth={2} />
                <span>
                  {isOvertime ? (
                    "心流已暂停"
                  ) : isGrace ? (
                    <>
                      已达目标 · 已暂停（剩{" "}
                      <span className="tabular-digits">
                        {graceRemainingLabel}
                      </span>
                      ）
                    </>
                  ) : (
                    "已暂停"
                  )}
                </span>
              </span>
            ) : isOvertime ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-flow-border bg-flow-subtle px-3 py-1 text-xs font-medium text-flow-fg">
                <Sparkles className="h-3.5 w-3.5" strokeWidth={2} />
                <span>
                  心流延续中 · 目标 {Math.round(snapshot.plannedSec / 60)}m 已达成
                </span>
              </span>
            ) : isGrace ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-flow-border bg-flow-subtle px-3 py-1 text-xs font-medium text-flow-fg">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                <span>
                  已达目标 · 缓冲剩余{" "}
                  <span className="tabular-digits">{graceRemainingLabel}</span>
                </span>
              </span>
            ) : isCountUp && !isIdle ? (
              <span className="text-xs font-medium tracking-wide text-text-muted">
                正计时中
              </span>
            ) : !isIdle && !isCountUp ? (
              <span className="text-xs font-medium tracking-wide text-text-muted">
                专注中 · 目标 {Math.round(snapshot.plannedSec / 60)} 分钟
              </span>
            ) : null}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Main tabular time readout */}
      <div
        className={`tabular-digits mt-3 font-semibold leading-none tracking-tight transition-colors duration-300 ${
          isOvertime
            ? "text-flow-digits"
            : editing && editOutOfRange
              ? "text-danger-fg"
              : "text-text"
        } ${
          immersive
            ? isWideDigits
              ? "immersive-digits-wide"
              : "immersive-digits"
            : "timer-digits-main flex min-h-[76px] items-center justify-center md:min-h-[112px]"
        }`}
        onWheel={(e) => {
          if (!canStartEdit || editing || !onWheelAdjust) return;
          const dominant =
            Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
          if (dominant === 0) return;
          onWheelAdjust(dominant > 0 ? 1 : -1);
        }}
        role="timer"
        aria-live="off"
      >
        {canStartEdit && !editing ? (
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={onStartEdit}
            aria-label={`编辑倒计时时长，当前 ${selectedDurationMin} 分钟`}
            title="点击直接编辑倒计时时长"
            className="group relative inline-flex min-h-[56px] items-center justify-center rounded-lg px-7 py-1 transition-colors duration-150 hover:bg-accent-subtle active:bg-accent-subtle"
          >
            <span className="tabular-digits font-semibold leading-none tracking-tight text-text">
              {digitsText}
            </span>
            <Pencil
              className="pointer-events-none absolute right-1.5 bottom-2 h-4 w-4 text-text-muted opacity-65 transition-opacity duration-150 group-hover:opacity-100"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </motion.button>
        ) : (
          digitsText
        )}
      </div>

      {/* Subtle hairline progress bar while active (GPU scaleX only, zero layout animation) */}
      <div className="mt-4 flex h-6 flex-col items-center justify-center">
        <AnimatePresence mode="wait" initial={false}>
          {!isIdle && isCountUp ? (
            <motion.p
              key="active-count-up"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: EMPHASIZED_DECEL }}
              className="tabular-digits text-xs text-text-muted transition-opacity duration-250"
              style={{ opacity: immersive && !controlsVisible ? 0 : 1 }}
              aria-hidden={immersive && !controlsVisible}
            >
              已累计专注 {formatCompactDuration(snapshot.elapsedFocusSec)}
            </motion.p>
          ) : !isIdle ? (
            <motion.div
              key="active-progress"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: EMPHASIZED_DECEL }}
              className="flex flex-col items-center gap-2"
            >
              <div
                className={`h-[3px] overflow-hidden rounded-full bg-accent-subtle ${
                  immersive ? "w-52" : "w-44"
                }`}
              >
                <div
                  className={`h-full w-full origin-left rounded-full transition-transform duration-300 ${
                    isOvertime || isGrace ? "bg-flow-cta" : "bg-accent"
                  }`}
                  style={{
                    transform: `scaleX(${
                      isOvertime
                        ? 1
                        : isGrace
                          ? graceProgressRatio
                          : progressRatio
                    })`,
                  }}
                />
              </div>
              <p
                className="tabular-digits text-xs text-text-muted transition-opacity duration-250"
                style={{ opacity: immersive && !controlsVisible ? 0 : 1 }}
                aria-hidden={immersive && !controlsVisible}
              >
                {isOvertime
                  ? `本次累计专注 ${formatCompactDuration(snapshot.elapsedFocusSec)}`
                  : isGrace
                    ? `缓冲期内结束按 ${Math.round(snapshot.plannedSec / 60)} 分钟记`
                    : `已专注 ${formatCompactDuration(snapshot.elapsedFocusSec)}`}
              </p>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}
