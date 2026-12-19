import { useId, useState } from "react";
import { motion } from "motion/react";
import { AlertCircle } from "lucide-react";
import { hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import type { FocusBridge } from "../lib/tauriBridge";
import { CenterDialog } from "./CenterDialog";

interface ChangePasswordDialogProps {
  open: boolean;
  bridge: FocusBridge;
  onSubmit: (currentPassword: string, newPassword: string) => Promise<void>;
  onSuccess: () => void;
  onClose: () => void;
}

export function ChangePasswordDialog({
  open,
  bridge,
  onSubmit,
  onSuccess,
  onClose,
}: ChangePasswordDialogProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const curId = useId();
  const newId = useId();
  const confirmId = useId();
  const errId = useId();

  const resetAndClose = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!currentPassword) {
      setError("请输入当前密码");
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      setError("新密码长度需在 8–128 个字符之间");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码不一致");
      return;
    }
    hapticTap(bridge);
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(currentPassword, newPassword);
      resetAndClose();
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "修改密码失败，请重试");
    } finally {
      setSubmitting(false);
    }
  };

  const formId = useId();

  return (
    <CenterDialog
      open={open}
      onClose={() => {
        if (!submitting) resetAndClose();
      }}
      title="修改密码"
      subtitle="修改后，其他已登录设备将需要重新登录"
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
            className="inline-flex min-h-[42px] items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
          >
            {submitting ? "保存中…" : "确认修改"}
          </motion.button>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="flex flex-col gap-4 py-1">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={curId} className="text-xs font-medium text-text-secondary">
            当前密码
          </label>
          <input
            id={curId}
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            aria-invalid={error ? "true" : "false"}
            aria-describedby={error ? errId : undefined}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-sm text-text focus-visible:border-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text"
            style={{ boxShadow: "var(--shadow-inset)" }}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={newId} className="text-xs font-medium text-text-secondary">
            新密码（8–128 位）
          </label>
          <input
            id={newId}
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-sm text-text focus-visible:border-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text"
            style={{ boxShadow: "var(--shadow-inset)" }}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor={confirmId} className="text-xs font-medium text-text-secondary">
            确认新密码
          </label>
          <input
            id={confirmId}
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-sm text-text focus-visible:border-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text"
            style={{ boxShadow: "var(--shadow-inset)" }}
          />
        </div>

        {error && (
          <div
            id={errId}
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
