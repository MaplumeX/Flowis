import { useId, useState } from "react";
import { motion } from "motion/react";
import { AlertCircle } from "lucide-react";
import { hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import type { FocusBridge } from "../lib/tauriBridge";
import { BottomSheet } from "./BottomSheet";

interface LogoutConfirmSheetProps {
  open: boolean;
  bridge: FocusBridge;
  username: string | null;
  isActiveFocus: boolean;
  onConfirm: (clearLocalData: boolean) => Promise<void>;
  onClose: () => void;
}

export function LogoutConfirmSheet({
  open,
  bridge,
  username,
  isActiveFocus,
  onConfirm,
  onClose,
}: LogoutConfirmSheetProps) {
  const [clearLocal, setClearLocal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checkId = useId();

  const handleConfirm = async () => {
    if (submitting) return;
    hapticTap(bridge);
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(isActiveFocus ? false : clearLocal);
      setClearLocal(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "退出登录失败，请重试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        if (!submitting) {
          setError(null);
          setClearLocal(false);
          onClose();
        }
      }}
      title="退出同步账号？"
      subtitle={
        username ? `当前账号：${username}` : "退出后应用将继续以离线模式运行"
      }
      dismissDisabled={submitting}
      footer={
        <div className="flex flex-col gap-2">
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            disabled={submitting}
            onClick={() => void handleConfirm()}
            className={
              clearLocal && !isActiveFocus
                ? "inline-flex min-h-[46px] w-full items-center justify-center rounded-full bg-danger-cta px-5 text-sm font-semibold text-danger-cta-fg transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
                : "inline-flex min-h-[46px] w-full items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
            }
          >
            {submitting ? "正在退出…" : clearLocal && !isActiveFocus ? "退出并清除本机数据" : "退出登录"}
          </motion.button>
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            disabled={submitting}
            onClick={() => {
              hapticTap(bridge);
              setError(null);
              setClearLocal(false);
              onClose();
            }}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-full text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-sunken hover:text-text disabled:opacity-50"
          >
            取消
          </motion.button>
        </div>
      }
    >
      <div className="flex flex-col gap-3 pb-2">
        <p className="text-sm leading-relaxed text-text-secondary">
          默认保留本机专注记录与事项，你可以继续离线使用。下次登录同一账号可自动续传。
        </p>

        <label
          htmlFor={checkId}
          className={`flex items-start gap-3 rounded-md bg-surface-sunken px-3.5 py-3 text-sm ${
            isActiveFocus ? "cursor-not-allowed opacity-60" : "cursor-pointer"
          }`}
        >
          <input
            id={checkId}
            type="checkbox"
            checked={isActiveFocus ? false : clearLocal}
            disabled={isActiveFocus || submitting}
            onChange={(e) => setClearLocal(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--danger-cta)]"
          />
          <div className="min-w-0">
            <p className="font-medium text-text">同时清除本机数据</p>
            <p className="mt-0.5 text-xs text-text-muted">
              {isActiveFocus
                ? "当前有进行中的专注，请先结束专注后再清除本机数据。"
                : "仅清除此设备上的记录与事项，不影响已同步的云端数据。"}
            </p>
          </div>
        </label>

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
    </BottomSheet>
  );
}
