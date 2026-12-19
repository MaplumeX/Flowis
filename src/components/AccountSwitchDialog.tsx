import { useState } from "react";
import { motion } from "motion/react";
import { AlertCircle } from "lucide-react";
import { hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import type { FocusBridge } from "../lib/tauriBridge";
import { CenterDialog } from "./CenterDialog";

interface AccountSwitchDialogProps {
  open: boolean;
  bridge: FocusBridge;
  previousUsername: string | null;
  targetUsername: string | null;
  isActiveFocus: boolean;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

export function AccountSwitchDialog({
  open,
  bridge,
  previousUsername,
  targetUsername,
  isActiveFocus,
  onConfirm,
  onClose,
}: AccountSwitchDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    if (submitting || isActiveFocus) return;
    hapticTap(bridge);
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "切换账号失败，请重试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CenterDialog
      open={open}
      onClose={() => {
        if (!submitting) {
          setError(null);
          onClose();
        }
      }}
      title="切换账号需清空本机数据"
      subtitle="避免不同账号的专注记录混在一起"
      dismissDisabled={submitting}
      footer={
        <div className="flex items-center justify-end gap-2">
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            disabled={submitting}
            onClick={() => {
              hapticTap(bridge);
              setError(null);
              onClose();
            }}
            className="inline-flex min-h-[42px] items-center justify-center rounded-full px-4 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-sunken hover:text-text disabled:opacity-50"
          >
            取消
          </motion.button>
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            disabled={submitting || isActiveFocus}
            onClick={() => void handleConfirm()}
            className="inline-flex min-h-[42px] items-center justify-center rounded-full bg-danger-cta px-4 text-sm font-semibold text-danger-cta-fg transition-opacity duration-150 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? "切换中…" : "清空本机数据并登录"}
          </motion.button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 py-1 text-sm leading-relaxed text-text-secondary">
        <p>
          当前设备保留了账号{" "}
          <span className="font-semibold text-text">
            {previousUsername || "上一账号"}
          </span>{" "}
          的本地数据。登录新账号{" "}
          <span className="font-semibold text-text">
            {targetUsername || "目标账号"}
          </span>{" "}
          前，需要先清空本机专注记录与事项，再拉取新账号的云端数据。
        </p>
        <p className="text-xs text-text-muted">
          原账号已同步至云端的数据不会受到影响，重新登录即可恢复。
        </p>
        {isActiveFocus && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-subtle px-3 py-2.5 text-xs text-danger-fg"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            <span>当前有进行中的专注，请先结束专注后再切换账号。</span>
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-subtle px-3 py-2.5 text-xs text-danger-fg"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            <span>{error}</span>
          </div>
        )}
      </div>
    </CenterDialog>
  );
}
