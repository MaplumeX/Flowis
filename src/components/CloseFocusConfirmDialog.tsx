import { motion } from "motion/react";
import { CenterDialog } from "./CenterDialog";
import { SNAPPY_TAP } from "../lib/motion";

interface CloseFocusConfirmDialogProps {
  open: boolean;
  onMinimizeToTray: () => void;
  onExitApp: () => void;
  onCancel: () => void;
}

export function CloseFocusConfirmDialog({
  open,
  onMinimizeToTray,
  onExitApp,
  onCancel,
}: CloseFocusConfirmDialogProps) {
  return (
    <CenterDialog open={open} title="当前正在专注中" onClose={onCancel}>
      <p className="text-sm leading-relaxed text-text-secondary">
        退出应用将停止后台托盘计时与到点提醒；下次打开 Flowis 时会自动恢复本次专注进度。
      </p>

      <div className="mt-5 flex flex-col gap-2">
        <motion.button
          type="button"
          whileTap={SNAPPY_TAP}
          onClick={onMinimizeToTray}
          className="inline-flex h-[44px] w-full items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover md:h-[38px] md:rounded-[8px]"
        >
          最小化到托盘
        </motion.button>
        <motion.button
          type="button"
          whileTap={SNAPPY_TAP}
          onClick={onExitApp}
          className="inline-flex h-[44px] w-full items-center justify-center rounded-full border border-border-strong bg-surface-raised px-5 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text md:h-[38px] md:rounded-[8px]"
        >
          退出应用
        </motion.button>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex h-[40px] w-full items-center justify-center rounded-full text-xs font-medium text-text-muted transition-colors duration-150 hover:bg-surface-sunken hover:text-text md:h-[34px] md:rounded-[8px]"
        >
          取消
        </button>
      </div>
    </CenterDialog>
  );
}
