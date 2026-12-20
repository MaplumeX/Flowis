import { motion } from "motion/react";
import { CenterDialog } from "./CenterDialog";
import { hapticHeavy, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import type { InterruptReason } from "../types/focus";

interface DeleteInterruptReasonConfirmDialogProps {
  reason: InterruptReason | null;
  deleting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DeleteInterruptReasonConfirmDialog({
  reason,
  deleting,
  onConfirm,
  onCancel,
}: DeleteInterruptReasonConfirmDialogProps) {
  return (
    <CenterDialog
      open={reason !== null}
      onClose={onCancel}
      dismissDisabled={deleting}
      title="删除这项早退原因？"
      subtitle="删除后仅解除关联，已记录的历史专注时长会完整保留。"
      footer={
        <div className="flex items-center justify-end gap-2">
          <motion.button
            type="button"
            disabled={deleting}
            whileTap={SNAPPY_TAP}
            onClick={() => {
              hapticTap();
              onCancel();
            }}
            className="inline-flex h-10 items-center justify-center rounded-full px-4 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-50"
          >
            取消
          </motion.button>
          <motion.button
            type="button"
            disabled={deleting}
            whileTap={SNAPPY_TAP}
            onClick={() => {
              hapticHeavy();
              onConfirm();
            }}
            className="inline-flex h-10 items-center justify-center rounded-full bg-danger-cta px-5 text-sm font-semibold text-danger-cta-fg transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
          >
            确认删除
          </motion.button>
        </div>
      }
    >
      {reason && (
        <div className="my-1 flex items-center gap-2.5 rounded-md bg-surface-sunken px-3.5 py-3">
          <span
            className="truncate text-sm font-medium text-text"
            title={reason.name}
          >
            {reason.name}
          </span>
          {reason.archivedAtMs !== null && (
            <span className="ml-auto shrink-0 rounded-full bg-surface-raised px-2 py-0.5 text-xs font-medium text-text-muted">
              已归档
            </span>
          )}
        </div>
      )}
    </CenterDialog>
  );
}
