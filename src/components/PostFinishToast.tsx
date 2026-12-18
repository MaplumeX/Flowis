import { motion, type PanInfo } from "motion/react";
import { CheckCircle2, Info, Tag as TagIcon, X } from "lucide-react";
import { formatCompactDuration } from "../lib/format";
import { hapticTap } from "../lib/haptics";
import { SNAPPY_TAP, TOAST_VARIANTS } from "../lib/motion";
import type { FocusSession } from "../types/focus";

interface PostFinishToastProps {
  session: FocusSession | null;
  discardedShort: boolean;
  onAssignTag: () => void;
  onDismiss: () => void;
}

export function PostFinishToast({
  session,
  discardedShort,
  onAssignTag,
  onDismiss,
}: PostFinishToastProps) {
  if (!discardedShort && !session) return null;

  const handleDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) => {
    if (info.offset.y < -28 || info.velocity.y < -300) {
      hapticTap();
      onDismiss();
    }
  };

  if (discardedShort) {
    return (
      <motion.div
        key="toast-short"
        variants={TOAST_VARIANTS}
        initial="initial"
        animate="animate"
        exit="exit"
        drag="y"
        dragConstraints={{ top: -80, bottom: 0 }}
        dragElastic={{ top: 0.4, bottom: 0.1 }}
        dragSnapToOrigin
        onDragEnd={handleDragEnd}
        role="status"
        className="surface-card flex items-center justify-between gap-3 px-4 py-3 text-sm text-text-secondary"
      >
        <div className="flex items-center gap-2.5">
          <Info className="h-4 w-4 shrink-0 text-text-muted" strokeWidth={1.75} />
          <span>不足 1 分钟，已直接放弃未记入记录</span>
        </div>
        <motion.button
          type="button"
          whileTap={SNAPPY_TAP}
          onClick={() => {
            hapticTap();
            onDismiss();
          }}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-text-muted hover:bg-accent-subtle hover:text-text"
          aria-label="关闭提示"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </motion.button>
      </motion.div>
    );
  }

  if (!session) return null;

  const focusText = formatCompactDuration(session.actualFocusSec);
  const overtimeText =
    session.overtimeSec > 0
      ? `（含心流 +${formatCompactDuration(session.overtimeSec)}）`
      : "";

  return (
    <motion.div
      key={`toast-${session.id}`}
      variants={TOAST_VARIANTS}
      initial="initial"
      animate="animate"
      exit="exit"
      drag="y"
      dragConstraints={{ top: -80, bottom: 0 }}
      dragElastic={{ top: 0.4, bottom: 0.1 }}
      dragSnapToOrigin
      onDragEnd={handleDragEnd}
      role="status"
      className="flex items-center justify-between gap-2 rounded-md border border-success-border bg-success-subtle px-4 py-3 text-sm text-success-fg"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={2} />
        <span className="truncate font-medium">
          已专注 {focusText}
          {overtimeText}
          {session.tagName ? ` · ${session.tagName}` : ""}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <motion.button
          type="button"
          whileTap={SNAPPY_TAP}
          onClick={() => {
            hapticTap();
            onAssignTag();
          }}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-full px-3 text-xs font-semibold text-success-fg transition-colors duration-150 hover:bg-surface-raised/60"
        >
          <TagIcon className="h-3.5 w-3.5" strokeWidth={2} />
          <span>{session.tagName ? "换标签" : "补选标签"}</span>
        </motion.button>
        <motion.button
          type="button"
          whileTap={SNAPPY_TAP}
          onClick={() => {
            hapticTap();
            onDismiss();
          }}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full text-success-fg transition-colors duration-150 hover:bg-surface-raised/60"
          aria-label="收起完成反馈"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </motion.button>
      </div>
    </motion.div>
  );
}
