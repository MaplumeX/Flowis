import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, CheckCircle2, Pause, Pencil, Sparkles } from "lucide-react";
import { useAndroidBack } from "../hooks/useAndroidBack";
import {
  formatCompactDuration,
  formatGraceRemaining,
  formatTimerDigits,
} from "../lib/format";
import { hapticConfirm, hapticTap } from "../lib/haptics";
import {
  BADGE_SWAP_VARIANTS,
  EMPHASIZED_DECEL,
  SNAPPY_TAP,
} from "../lib/motion";
import {
  MAX_DURATION_MIN,
  MIN_DURATION_MIN,
  type TimerMode,
  type TimerSnapshot,
} from "../types/focus";

export interface TimerDisplayHandle {
  commitPendingEdit: () => void;
}

interface TimerDisplayProps {
  ref?: Ref<TimerDisplayHandle>;
  snapshot: TimerSnapshot;
  selectedDurationMin: number;
  selectedTimerMode?: TimerMode;
  loading: boolean;
  immersive?: boolean;
  controlsVisible?: boolean;
  disabled?: boolean;
  onChangeDuration?: (minutes: number) => void;
}

export function TimerDisplay({
  ref,
  snapshot,
  selectedDurationMin,
  selectedTimerMode = "countdown",
  loading,
  immersive = false,
  controlsVisible = true,
  disabled = false,
  onChangeDuration,
}: TimerDisplayProps) {
  const isIdle = snapshot.phase === "idle";
  const isCountUp = isIdle
    ? selectedTimerMode === "count_up"
    : snapshot.timerMode === "count_up";
  const canEditDuration =
    !loading &&
    isIdle &&
    !isCountUp &&
    !immersive &&
    !disabled &&
    Boolean(onChangeDuration);

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(() => String(selectedDurationMin));
  const editingRef = useRef(false);
  const draftRef = useRef(draft);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef(false);
  const hintId = useId();

  const enterEditMode = useCallback(() => {
    if (!canEditDuration || editingRef.current) return;
    hapticTap();
    const initial = String(selectedDurationMin);
    draftRef.current = initial;
    setDraft(initial);
    editingRef.current = true;
    setIsEditing(true);
  }, [canEditDuration, selectedDurationMin]);

  const commitEdit = useCallback(
    (source: "confirm" | "blur" | "external" = "confirm") => {
      if (!editingRef.current) return;
      editingRef.current = false;
      setIsEditing(false);

      const trimmed = draftRef.current.trim();
      if (!trimmed) return;
      const parsed = Number.parseInt(trimmed, 10);
      if (Number.isNaN(parsed)) return;

      const clamped = Math.max(
        MIN_DURATION_MIN,
        Math.min(MAX_DURATION_MIN, parsed)
      );
      if (clamped !== selectedDurationMin) {
        if (source === "confirm") {
          hapticConfirm();
        } else if (source === "blur") {
          hapticTap();
        }
        onChangeDuration?.(clamped);
      } else if (source === "confirm") {
        hapticTap();
      }
    },
    [onChangeDuration, selectedDurationMin]
  );

  const cancelEdit = useCallback(() => {
    if (!editingRef.current) return;
    editingRef.current = false;
    setIsEditing(false);
    hapticTap();
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      commitPendingEdit: () => commitEdit("external"),
    }),
    [commitEdit]
  );

  const showEditor = isEditing && canEditDuration;
  useAndroidBack(showEditor, cancelEdit);

  useEffect(() => {
    if (!showEditor) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [showEditor]);

  useEffect(() => {
    if (!isEditing && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      triggerRef.current?.focus();
    }
  }, [isEditing]);

  useEffect(() => {
    if (!canEditDuration && editingRef.current) {
      editingRef.current = false;
      setIsEditing(false);
    }
  }, [canEditDuration]);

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

  const handleDraftChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const sanitized = e.target.value.replace(/\D/g, "").slice(0, 3);
    draftRef.current = sanitized;
    setDraft(sanitized);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      restoreFocusRef.current = true;
      commitEdit("confirm");
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      restoreFocusRef.current = true;
      cancelEdit();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const step = e.shiftKey ? 5 : 1;
      const parsed = Number.parseInt(draftRef.current.trim(), 10);
      const base = Number.isNaN(parsed) ? selectedDurationMin : parsed;
      const next = Math.max(
        MIN_DURATION_MIN,
        Math.min(MAX_DURATION_MIN, base + (e.key === "ArrowUp" ? step : -step))
      );
      const nextStr = String(next);
      draftRef.current = nextStr;
      setDraft(nextStr);
    }
  };

  const handleEditorBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    commitEdit("blur");
  };

  const parsedDraft =
    draft.trim() === "" ? null : Number.parseInt(draft.trim(), 10);
  const isOutOfRange =
    parsedDraft !== null &&
    (parsedDraft < MIN_DURATION_MIN || parsedDraft > MAX_DURATION_MIN);

  const effectivePhase =
    snapshot.phase === "paused" && snapshot.pausedFromPhase
      ? snapshot.pausedFromPhase
      : snapshot.phase;

  const isPaused = snapshot.phase === "paused";
  const isOvertime = !isCountUp && effectivePhase === "overtime";
  const isGrace = !isCountUp && effectivePhase === "grace_overtime";

  let digitsText: string;
  if (isIdle) {
    digitsText = isCountUp
      ? "00:00"
      : formatTimerDigits(selectedDurationMin * 60);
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
          isOvertime ? "text-flow-digits" : "text-text"
        } ${
          immersive
            ? isWideDigits
              ? "immersive-digits-wide"
              : "immersive-digits"
            : "flex min-h-[76px] items-center justify-center"
        }`}
        style={
          immersive || showEditor || canEditDuration
            ? undefined
            : { fontSize: "clamp(56px, 16vw, 72px)" }
        }
        role={showEditor ? undefined : "timer"}
        aria-live={showEditor ? undefined : "off"}
      >
        {showEditor ? (
          <div
            onBlur={handleEditorBlur}
            className="inline-flex items-center justify-center gap-2.5"
          >
            <div
              className={`inline-flex items-baseline rounded-lg border bg-surface-raised px-3.5 py-1 transition-colors duration-150 focus-within:border-text has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-text ${
                isOutOfRange ? "border-danger-border" : "border-border-strong"
              }`}
              style={{ boxShadow: "var(--shadow-inset)" }}
            >
              <input
                ref={inputRef}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoFocus
                value={draft}
                aria-label="倒计时时长（分钟）"
                aria-describedby={hintId}
                aria-invalid={isOutOfRange ? "true" : "false"}
                onChange={handleDraftChange}
                onKeyDown={handleInputKeyDown}
                className="tabular-digits w-[3.2ch] bg-transparent text-center font-semibold leading-none tracking-tight text-text focus-visible:outline-none"
                style={{ fontSize: "clamp(48px, 14vw, 64px)" }}
              />
              <span
                aria-hidden="true"
                className="ml-1.5 select-none text-base font-medium text-text-muted"
              >
                分钟
              </span>
            </div>
            <motion.button
              type="button"
              whileTap={SNAPPY_TAP}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => commitEdit("confirm")}
              aria-label="确认时长"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-accent-fg transition-colors duration-150 hover:bg-accent-hover"
            >
              <Check className="h-5 w-5" strokeWidth={2.2} />
            </motion.button>
          </div>
        ) : canEditDuration ? (
          <motion.button
            ref={triggerRef}
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={enterEditMode}
            aria-label={`编辑倒计时时长，当前 ${selectedDurationMin} 分钟`}
            title="点击直接编辑倒计时时长"
            className="group relative inline-flex min-h-[56px] items-center justify-center rounded-lg px-7 py-1 transition-colors duration-150 hover:bg-accent-subtle active:bg-accent-subtle"
          >
            <span
              className="tabular-digits font-semibold leading-none tracking-tight text-text"
              style={{ fontSize: "clamp(56px, 16vw, 72px)" }}
            >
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
          {showEditor ? (
            <motion.p
              key="editing-hint"
              id={hintId}
              role={isOutOfRange ? "alert" : undefined}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: EMPHASIZED_DECEL }}
              className={
                isOutOfRange
                  ? "text-xs font-medium text-danger-fg"
                  : "text-xs text-text-muted"
              }
            >
              {isOutOfRange
                ? `支持 ${MIN_DURATION_MIN}–${MAX_DURATION_MIN} 分钟，确认后自动调整`
                : `输入 ${MIN_DURATION_MIN}–${MAX_DURATION_MIN} 分钟`}
            </motion.p>
          ) : !isIdle && isCountUp ? (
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
