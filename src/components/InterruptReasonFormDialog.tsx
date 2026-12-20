import { useEffect, useId, useState } from "react";
import { motion } from "motion/react";
import { CenterDialog } from "./CenterDialog";
import { hapticConfirm, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import {
  MAX_INTERRUPT_REASON_LEN,
  type InterruptReason,
} from "../types/focus";

interface InterruptReasonFormDialogProps {
  open: boolean;
  mode: "create" | "edit";
  initialReason?: InterruptReason | null;
  onSubmit: (name: string) => Promise<void>;
  onClose: () => void;
}

export function InterruptReasonFormDialog({
  open,
  mode,
  initialReason = null,
  onSubmit,
  onClose,
}: InterruptReasonFormDialogProps) {
  const [name, setName] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const formId = useId();
  const inputId = useId();
  const errorId = useId();

  useEffect(() => {
    if (!open) return;
    setName(mode === "edit" && initialReason ? initialReason.name : "");
    setFormError(null);
  }, [open, mode, initialReason]);

  const charCount = Array.from(name.trim()).length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError("请输入早退原因名称，例如「临时会议」或「突发消息」。");
      return;
    }
    if (Array.from(trimmed).length > MAX_INTERRUPT_REASON_LEN) {
      setFormError(`早退原因请控制在 ${MAX_INTERRUPT_REASON_LEN} 个字符以内。`);
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      await onSubmit(trimmed);
      hapticConfirm();
      onClose();
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : mode === "create"
            ? "新建早退原因失败，请重试。"
            : "保存早退原因失败，请重试。"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CenterDialog
      open={open}
      onClose={onClose}
      dismissDisabled={submitting}
      title={mode === "create" ? "新建早退原因" : "编辑早退原因"}
      footer={
        <div className="flex items-center justify-end gap-2">
          <motion.button
            type="button"
            disabled={submitting}
            whileTap={SNAPPY_TAP}
            onClick={() => {
              hapticTap();
              onClose();
            }}
            className="inline-flex h-10 items-center justify-center rounded-full px-4 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-50"
          >
            取消
          </motion.button>
          <motion.button
            type="submit"
            form={formId}
            disabled={submitting}
            whileTap={SNAPPY_TAP}
            className="inline-flex h-10 items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover disabled:opacity-50"
          >
            {mode === "create" ? "创建" : "保存"}
          </motion.button>
        </div>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-col gap-3 py-1"
      >
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor={inputId}
              className="block text-xs font-medium text-text-secondary"
            >
              原因名称
            </label>
            <span className="tabular-digits text-xs text-text-muted">
              {charCount}/{MAX_INTERRUPT_REASON_LEN}
            </span>
          </div>
          <input
            id={inputId}
            type="text"
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="例如：临时会议、突发消息"
            maxLength={MAX_INTERRUPT_REASON_LEN}
            aria-invalid={formError ? "true" : "false"}
            aria-describedby={formError ? errorId : undefined}
            className={`mt-2 h-11 w-full rounded-md border bg-surface px-3.5 text-sm text-text transition-colors duration-150 placeholder:text-text-muted ${
              formError
                ? "border-danger-border"
                : "border-border-strong focus:border-text"
            }`}
            style={{ boxShadow: "var(--shadow-inset)" }}
          />
          {formError && (
            <p
              id={errorId}
              role="alert"
              className="mt-2 text-xs font-medium text-danger-fg"
            >
              {formError}
            </p>
          )}
        </div>
      </form>
    </CenterDialog>
  );
}
