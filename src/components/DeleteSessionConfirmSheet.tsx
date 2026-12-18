import { motion } from "motion/react";
import { BottomSheet } from "./BottomSheet";
import { formatDurationZh } from "../lib/format";
import { hapticHeavy, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import type { FocusSession } from "../types/focus";

interface DeleteSessionConfirmSheetProps {
  session: FocusSession | null;
  deleting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DeleteSessionConfirmSheet({
  session,
  deleting,
  onConfirm,
  onCancel,
}: DeleteSessionConfirmSheetProps) {
  return (
    <BottomSheet
      open={session !== null}
      onClose={onCancel}
      dismissDisabled={deleting}
      ariaLabelledBy="delete-session-title"
    >
      {session && (
        <div className="pt-1">
          <h2
            id="delete-session-title"
            className="text-lg font-semibold text-text"
          >
            删除这条专注记录？
          </h2>
          <p className="mt-2 text-sm text-text-secondary">
            将移除这段 {formatDurationZh(session.actualFocusSec)}{" "}
            的记录，今日与本周统计会同步扣减，删除后无法撤销。
          </p>

          <div className="mt-6 grid grid-cols-2 gap-3">
            <motion.button
              type="button"
              disabled={deleting}
              whileTap={SNAPPY_TAP}
              onClick={() => {
                hapticTap();
                onCancel();
              }}
              className="inline-flex min-h-[48px] items-center justify-center rounded-full border border-border-strong bg-surface-raised px-5 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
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
              className="inline-flex min-h-[48px] items-center justify-center rounded-full bg-danger-cta px-5 text-sm font-semibold text-danger-cta-fg transition-opacity duration-150 disabled:opacity-50"
            >
              确认删除
            </motion.button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
