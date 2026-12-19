import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, type PanInfo } from "motion/react";
import { AlertCircle, Bookmark, CheckCircle2, Info, Trash2, Undo2, X } from "lucide-react";
import { formatCompactDuration } from "../lib/format";
import { hapticTap } from "../lib/haptics";
import { SNAPPY_TAP, TOAST_VARIANTS } from "../lib/motion";
import type { FocusSession } from "../types/focus";

export const SNACKBAR_SHORT_DURATION_MS = 3500;
export const SNACKBAR_ACTION_DURATION_MS = 6000;
const SNACKBAR_RESUME_FLOOR_MS = 2500;

export type SnackbarItem =
  | {
      kind: "error";
      id: string;
      message: string;
      actionLabel?: string;
      onAction?: () => void;
    }
  | {
      kind: "post_finish";
      id: string;
      session: FocusSession;
      onAssignTag: () => void;
      onDismiss: () => void;
    }
  | {
      kind: "discarded_short";
      id: string;
      onDismiss: () => void;
    }
  | {
      kind: "session_deleted";
      id: string;
      session: FocusSession;
      onUndo: () => void;
      onDismiss: () => void;
    }
  | {
      kind: "update";
      id: string;
      version: string;
      onOpen: () => void;
      onAutoHide: () => void;
      onDismiss: () => void;
    };

export interface SnackbarCandidates {
  error: string | null;
  errorActionLabel?: string;
  onReloadError: () => void;
  deletedSession?: FocusSession | null;
  onUndoDeleteSession?: () => void;
  onDismissDeleteUndo?: () => void;
  postFinish: {
    session: FocusSession | null;
    discardedShort: boolean;
  } | null;
  onAssignPostFinishTag: () => void;
  onDismissPostFinish: () => void;
  updateVersion: string | null;
  suppressUpdate: boolean;
  onOpenUpdate: () => void;
  onAutoHideUpdate: () => void;
  onDismissUpdate: () => void;
}

// Single-slot priority arbitration: persistent error > delete undo > post-finish feedback > update notice.
// Delete undo outranks post-finish because reversing an explicit delete is immediately time-sensitive.
// See ADR 2026-12-19-floating-snackbar-host and ADR 2026-12-19-focus-record-management.
export function resolveActiveSnackbar({
  error,
  errorActionLabel = "重新加载",
  onReloadError,
  deletedSession,
  onUndoDeleteSession,
  onDismissDeleteUndo,
  postFinish,
  onAssignPostFinishTag,
  onDismissPostFinish,
  updateVersion,
  suppressUpdate,
  onOpenUpdate,
  onAutoHideUpdate,
  onDismissUpdate,
}: SnackbarCandidates): SnackbarItem | null {
  if (error) {
    return {
      kind: "error",
      id: `error-${error}`,
      message: error,
      actionLabel: errorActionLabel,
      onAction: onReloadError,
    };
  }

  if (deletedSession && onUndoDeleteSession && onDismissDeleteUndo) {
    return {
      kind: "session_deleted",
      id: `session-deleted-${deletedSession.id}`,
      session: deletedSession,
      onUndo: onUndoDeleteSession,
      onDismiss: onDismissDeleteUndo,
    };
  }

  if (postFinish?.discardedShort) {
    return {
      kind: "discarded_short",
      id: "post-finish-short",
      onDismiss: onDismissPostFinish,
    };
  }

  if (postFinish?.session) {
    return {
      kind: "post_finish",
      id: `post-finish-${postFinish.session.id}`,
      session: postFinish.session,
      onAssignTag: onAssignPostFinishTag,
      onDismiss: onDismissPostFinish,
    };
  }

  if (updateVersion && !suppressUpdate) {
    return {
      kind: "update",
      id: `update-${updateVersion}`,
      version: updateVersion,
      onOpen: onOpenUpdate,
      onAutoHide: onAutoHideUpdate,
      onDismiss: onDismissUpdate,
    };
  }

  return null;
}

function getAutoDismissMs(item: SnackbarItem): number | null {
  switch (item.kind) {
    case "error":
      return null;
    case "discarded_short":
      return SNACKBAR_SHORT_DURATION_MS;
    case "session_deleted":
    case "post_finish":
    case "update":
      return SNACKBAR_ACTION_DURATION_MS;
  }
}

function getTimeoutHandler(item: SnackbarItem): (() => void) | null {
  switch (item.kind) {
    case "error":
      return null;
    case "discarded_short":
    case "session_deleted":
    case "post_finish":
      return item.onDismiss;
    case "update":
      return item.onAutoHide;
  }
}

interface SnackbarHostProps {
  item: SnackbarItem | null;
  bottomOffset: string;
  timerPaused?: boolean;
}

export function SnackbarHost({
  item,
  bottomOffset,
  timerPaused = false,
}: SnackbarHostProps) {
  const [pointerPaused, setPointerPaused] = useState(false);
  const timeoutRef = useRef<number | null>(null);
  const remainingRef = useRef<number | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const trackedIdRef = useRef<string | null>(null);
  const wasPausedRef = useRef(false);
  const itemRef = useRef<SnackbarItem | null>(item);
  itemRef.current = item;

  const isPaused = timerPaused || pointerPaused;
  const itemId = item?.id ?? null;
  const autoDismissMs = item ? getAutoDismissMs(item) : null;

  useEffect(() => {
    const clearPending = () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };

    if (!itemId || autoDismissMs === null) {
      clearPending();
      trackedIdRef.current = itemId;
      remainingRef.current = null;
      startedAtRef.current = null;
      wasPausedRef.current = false;
      return;
    }

    if (trackedIdRef.current !== itemId) {
      trackedIdRef.current = itemId;
      remainingRef.current = autoDismissMs;
      startedAtRef.current = null;
      wasPausedRef.current = false;
    }

    if (isPaused) {
      if (startedAtRef.current !== null && remainingRef.current !== null) {
        const elapsed = Date.now() - startedAtRef.current;
        remainingRef.current = Math.max(0, remainingRef.current - elapsed);
        startedAtRef.current = null;
      }
      wasPausedRef.current = true;
      clearPending();
      return;
    }

    if (wasPausedRef.current) {
      wasPausedRef.current = false;
      if (remainingRef.current !== null && itemRef.current?.kind === "post_finish") {
        remainingRef.current = Math.max(
          remainingRef.current,
          SNACKBAR_RESUME_FLOOR_MS
        );
      }
    }

    const delay = remainingRef.current ?? autoDismissMs;
    remainingRef.current = delay;
    startedAtRef.current = Date.now();
    clearPending();
    timeoutRef.current = window.setTimeout(() => {
      timeoutRef.current = null;
      startedAtRef.current = null;
      remainingRef.current = 0;
      const current = itemRef.current;
      if (!current) return;
      const handler = getTimeoutHandler(current);
      handler?.();
    }, delay);

    return clearPending;
  }, [itemId, autoDismissMs, isPaused]);

  useEffect(() => {
    if (!itemId) {
      setPointerPaused(false);
    }
  }, [itemId]);

  const handleDragEnd = (
    dismiss: () => void,
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) => {
    setPointerPaused(false);
    const swipedDown = info.offset.y > 28 || info.velocity.y > 300;
    const swipedHorizontally =
      Math.abs(info.offset.x) > 64 || Math.abs(info.velocity.x) > 400;
    if (swipedDown || swipedHorizontally) {
      hapticTap();
      dismiss();
    }
  };

  const pauseProps = {
    onPointerEnter: () => setPointerPaused(true),
    onPointerLeave: () => setPointerPaused(false),
    onPointerDown: () => setPointerPaused(true),
    onPointerUp: () => setPointerPaused(false),
    onPointerCancel: () => setPointerPaused(false),
  };

  const focusRingClass = "focus-visible:outline-[var(--snackbar-fg)]";

  return (
    <div
      data-testid="snackbar-host"
      style={{ bottom: bottomOffset }}
      className="pointer-events-none absolute inset-x-0 z-40 flex justify-center px-5"
    >
      <AnimatePresence mode="wait">
        {item?.kind === "error" ? (
          <motion.div
            key={item.id}
            variants={TOAST_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            role="alert"
            aria-live="assertive"
            data-snackbar-kind="error"
            className="snackbar-panel pointer-events-auto flex min-h-[52px] w-full max-w-[440px] items-center justify-between gap-2 py-1.5 pl-4 pr-1.5 text-sm"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5">
              <AlertCircle
                className="h-4 w-4 shrink-0 text-snackbar-danger"
                strokeWidth={2}
                aria-hidden="true"
              />
              <span
                title={item.message}
                className="line-clamp-2 min-w-0 font-medium leading-snug text-snackbar-fg"
              >
                {item.message}
              </span>
            </div>
            {item.actionLabel && item.onAction && (
              <motion.button
                type="button"
                whileTap={SNAPPY_TAP}
                onClick={() => {
                  hapticTap();
                  item.onAction?.();
                }}
                className={`inline-flex min-h-[44px] shrink-0 items-center rounded-md px-3 text-xs font-semibold text-snackbar-danger transition-colors duration-150 snackbar-action ${focusRingClass}`}
              >
                {item.actionLabel}
              </motion.button>
            )}
          </motion.div>
        ) : item?.kind === "discarded_short" ? (
          <motion.div
            key={item.id}
            variants={TOAST_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            drag
            dragDirectionLock
            dragConstraints={{ top: 0, bottom: 80, left: -160, right: 160 }}
            dragElastic={{ top: 0.08, bottom: 0.4, left: 0.4, right: 0.4 }}
            dragSnapToOrigin
            onDragEnd={(e, info) => handleDragEnd(item.onDismiss, e, info)}
            {...pauseProps}
            role="status"
            aria-live="polite"
            data-snackbar-kind="discarded_short"
            className="snackbar-panel pointer-events-auto flex max-w-[440px] items-center gap-2.5 rounded-full px-4 py-3 text-sm"
          >
            <Info
              className="h-4 w-4 shrink-0 text-snackbar-muted"
              strokeWidth={1.9}
              aria-hidden="true"
            />
            <span className="truncate font-medium leading-snug text-snackbar-fg">
              不足 1 分钟，已直接放弃未记入记录
            </span>
          </motion.div>
        ) : item?.kind === "session_deleted" ? (
          <motion.div
            key={item.id}
            variants={TOAST_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            drag
            dragDirectionLock
            dragConstraints={{ top: 0, bottom: 80, left: -160, right: 160 }}
            dragElastic={{ top: 0.08, bottom: 0.4, left: 0.4, right: 0.4 }}
            dragSnapToOrigin
            onDragEnd={(e, info) => handleDragEnd(item.onDismiss, e, info)}
            {...pauseProps}
            role="status"
            aria-live="polite"
            data-snackbar-kind="session_deleted"
            className="snackbar-panel pointer-events-auto flex min-h-[52px] w-full max-w-[440px] items-center justify-between gap-2 py-1.5 pl-4 pr-1.5 text-sm"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5">
              <Trash2
                className="h-4 w-4 shrink-0 text-snackbar-muted"
                strokeWidth={1.9}
                aria-hidden="true"
              />
              <span className="truncate font-medium leading-snug text-snackbar-fg">
                已删除 {formatCompactDuration(item.session.actualFocusSec)} 专注记录
              </span>
            </div>
            <motion.button
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={() => {
                hapticTap();
                item.onUndo();
              }}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-md px-3 text-xs font-semibold text-snackbar-success transition-colors duration-150 snackbar-action ${focusRingClass}`}
            >
              <Undo2 className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
              <span>撤销</span>
            </motion.button>
          </motion.div>
        ) : item?.kind === "post_finish" ? (
          <motion.div
            key={item.id}
            variants={TOAST_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            drag
            dragDirectionLock
            dragConstraints={{ top: 0, bottom: 80, left: -160, right: 160 }}
            dragElastic={{ top: 0.08, bottom: 0.4, left: 0.4, right: 0.4 }}
            dragSnapToOrigin
            onDragEnd={(e, info) => handleDragEnd(item.onDismiss, e, info)}
            {...pauseProps}
            role="status"
            aria-live="polite"
            data-snackbar-kind="post_finish"
            className="snackbar-panel pointer-events-auto flex min-h-[52px] w-full max-w-[440px] items-center justify-between gap-2 py-1.5 pl-4 pr-1.5 text-sm"
          >
            {(() => {
              const focusText = formatCompactDuration(item.session.actualFocusSec);
              const overtimeText =
                item.session.overtimeSec > 0
                  ? `（含心流 +${formatCompactDuration(item.session.overtimeSec)}）`
                  : "";
              const summary = `已专注 ${focusText}${overtimeText}${
                item.session.tagName ? ` · ${item.session.tagName}` : ""
              }`;
              return (
                <>
                  <div className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5">
                    <CheckCircle2
                      className="h-4 w-4 shrink-0 text-snackbar-success"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    <span
                      title={summary}
                      className="truncate font-medium leading-snug text-snackbar-fg"
                    >
                      {summary}
                    </span>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap();
                      item.onAssignTag();
                    }}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-md px-3 text-xs font-semibold text-snackbar-success transition-colors duration-150 snackbar-action ${focusRingClass}`}
                  >
                    <Bookmark className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                    <span>{item.session.tagName ? "换事项" : "补选事项"}</span>
                  </motion.button>
                </>
              );
            })()}
          </motion.div>
        ) : item?.kind === "update" ? (
          <motion.div
            key={item.id}
            variants={TOAST_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            drag
            dragDirectionLock
            dragConstraints={{ top: 0, bottom: 80, left: -160, right: 160 }}
            dragElastic={{ top: 0.08, bottom: 0.4, left: 0.4, right: 0.4 }}
            dragSnapToOrigin
            onDragEnd={(e, info) => handleDragEnd(item.onDismiss, e, info)}
            {...pauseProps}
            role="status"
            aria-live="polite"
            data-snackbar-kind="update"
            className="snackbar-panel pointer-events-auto flex min-h-[52px] w-full max-w-[440px] items-center justify-between gap-1 py-1.5 pl-4 pr-1 text-sm"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-snackbar-success"
              />
              <span className="truncate font-medium leading-snug text-snackbar-fg">
                发现新版本 v{item.version}
              </span>
            </div>
            <div className="flex shrink-0 items-center">
              <motion.button
                type="button"
                whileTap={SNAPPY_TAP}
                onClick={() => {
                  hapticTap();
                  item.onOpen();
                }}
                className={`inline-flex min-h-[44px] items-center rounded-md px-3 text-xs font-semibold text-snackbar-success transition-colors duration-150 snackbar-action ${focusRingClass}`}
              >
                查看
              </motion.button>
              <motion.button
                type="button"
                whileTap={SNAPPY_TAP}
                aria-label="忽略更新提示"
                onClick={() => {
                  hapticTap();
                  item.onDismiss();
                }}
                className={`inline-flex h-11 w-11 items-center justify-center rounded-full text-snackbar-muted transition-colors duration-150 snackbar-action hover:text-snackbar-fg ${focusRingClass}`}
              >
                <X className="h-4 w-4" strokeWidth={1.9} />
              </motion.button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
