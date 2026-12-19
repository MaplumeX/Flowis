import { useId, useState } from "react";
import { motion } from "motion/react";
import { AlertCircle } from "lucide-react";
import { hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import type { FocusBridge } from "../lib/tauriBridge";
import { CenterDialog } from "./CenterDialog";

interface DeleteAccountDialogProps {
  open: boolean;
  bridge: FocusBridge;
  username: string | null;
  isActiveFocus: boolean;
  onConfirm: (password: string, clearLocalData: boolean) => Promise<void>;
  onClose: () => void;
}

export function DeleteAccountDialog({
  open,
  bridge,
  username,
  isActiveFocus,
  onConfirm,
  onClose,
}: DeleteAccountDialogProps) {
  const [password, setPassword] = useState("");
  const [clearLocal, setClearLocal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const formId = useId();
  const pwId = useId();
  const checkId = useId();

  const resetAndClose = () => {
    setPassword("");
    setClearLocal(false);
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!password) {
      setError("请输入当前密码以确认注销");
      return;
    }
    hapticTap(bridge);
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(password, isActiveFocus ? false : clearLocal);
      resetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "注销账号失败，请重试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CenterDialog
      open={open}
      onClose={() => {
        if (!submitting) resetAndClose();
      }}
      title="永久注销账号？"
      subtitle={
        username ? `将永久删除服务器上的账号 ${username} 及其全部云端数据` : "此操作不可撤销"
      }
      dismissDisabled={submitting}
      footer={
        <div className="flex items-center justify-end gap-2">
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            disabled={submitting}
            onClick={() => {
              hapticTap(bridge);
              resetAndClose();
            }}
            className="inline-flex min-h-[42px] items-center justify-center rounded-full px-4 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-sunken hover:text-text disabled:opacity-50"
          >
            取消
          </motion.button>
          <motion.button
            type="submit"
            form={formId}
            whileTap={SNAPPY_TAP}
            disabled={submitting}
            className="inline-flex min-h-[42px] items-center justify-center rounded-full bg-danger-cta px-5 text-sm font-semibold text-danger-cta-fg transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
          >
            {submitting ? "注销中…" : "确认注销"}
          </motion.button>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="flex flex-col gap-3.5 py-1">
        <p className="text-xs leading-relaxed text-text-secondary">
          注销后服务器上的事项、专注记录与设备会话将立即级联删除，无法恢复。
        </p>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={pwId} className="text-xs font-medium text-text-secondary">
            输入当前密码确认
          </label>
          <input
            id={pwId}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-sm text-text focus-visible:border-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text"
            style={{ boxShadow: "var(--shadow-inset)" }}
          />
        </div>

        <label
          htmlFor={checkId}
          className={`flex items-start gap-2.5 rounded-md bg-surface-sunken px-3 py-2.5 text-xs ${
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
          <span className="leading-relaxed text-text-secondary">
            {isActiveFocus
              ? "当前有进行中的专注，暂不能同时清除本机数据。"
              : "同时清除本机专注记录与事项（不勾选则保留在本机离线使用）。"}
          </span>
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
      </form>
    </CenterDialog>
  );
}
