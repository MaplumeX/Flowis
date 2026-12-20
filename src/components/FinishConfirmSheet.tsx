import { motion } from "motion/react";
import { BottomSheet } from "./BottomSheet";
import { formatDurationZh } from "../lib/format";
import { hapticConfirm, hapticHeavy, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";

interface FinishConfirmSheetProps {
  open: boolean;
  elapsedFocusSec: number;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function FinishConfirmSheet({
  open,
  elapsedFocusSec,
  busy,
  onConfirm,
  onCancel,
}: FinishConfirmSheetProps) {
  const isShortDiscard = elapsedFocusSec < 60;

  return (
    <BottomSheet
      open={open}
      onClose={onCancel}
      dismissDisabled={busy}
      ariaLabelledBy="finish-confirm-title"
    >
      <div className="pt-1">
        <h2
          id="finish-confirm-title"
          className="text-lg font-semibold text-text"
        >
          {isShortDiscard ? "放弃本次专注？" : "提前结束本次专注？"}
        </h2>
        <p className="mt-2 text-sm text-text-secondary">
          {isShortDiscard
            ? `当前仅专注 ${Math.max(1, elapsedFocusSec)} 秒，不足 1 分钟将直接放弃，不会计入历史记录。`
            : `当前已专注 ${formatDurationZh(elapsedFocusSec)}，提前结束仍会为你保存这段记录。`}
        </p>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <motion.button
            type="button"
            disabled={busy}
            whileTap={SNAPPY_TAP}
            onClick={() => {
              hapticTap();
              onCancel();
            }}
            className="inline-flex min-h-[48px] items-center justify-center rounded-full border border-border-strong bg-surface-raised px-5 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text md:min-h-[38px] md:rounded-[8px]"
          >
            继续专注
          </motion.button>
          <motion.button
            type="button"
            disabled={busy}
            whileTap={SNAPPY_TAP}
            onClick={() => {
              if (isShortDiscard) {
                hapticHeavy();
              } else {
                hapticConfirm();
              }
              onConfirm();
            }}
            className={`inline-flex min-h-[48px] items-center justify-center rounded-full px-5 text-sm font-semibold transition-colors duration-150 disabled:opacity-50 md:min-h-[38px] md:rounded-[8px] ${
              isShortDiscard
                ? "bg-danger-cta text-danger-cta-fg"
                : "bg-accent text-accent-fg hover:bg-accent-hover"
            }`}
          >
            {isShortDiscard ? "放弃本次" : "结束并保存"}
          </motion.button>
        </div>
      </div>
    </BottomSheet>
  );
}
