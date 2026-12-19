import { useEffect, useId, useState } from "react";
import { motion } from "motion/react";
import { CenterDialog } from "./CenterDialog";
import { hapticConfirm, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import {
  TAG_COLOR_KEYS,
  TAG_COLOR_VAR,
  type Tag,
  type TagColorKey,
} from "../types/focus";

interface MatterFormDialogProps {
  open: boolean;
  mode: "create" | "edit";
  initialTag?: Tag | null;
  onSubmit: (name: string, colorKey: TagColorKey) => Promise<void>;
  onClose: () => void;
}

const COLOR_LABELS: Record<TagColorKey, string> = {
  stone: "暖石",
  amber: "琥珀",
  sage: "松绿",
  slate: "雾蓝",
  clay: "陶土",
  plum: "微梅",
};

export function MatterFormDialog({
  open,
  mode,
  initialTag = null,
  onSubmit,
  onClose,
}: MatterFormDialogProps) {
  const [name, setName] = useState("");
  const [colorKey, setColorKey] = useState<TagColorKey>("sage");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const formId = useId();
  const inputId = useId();
  const errorId = useId();

  useEffect(() => {
    if (!open) return;
    if (mode === "edit" && initialTag) {
      setName(initialTag.name);
      setColorKey(initialTag.colorKey);
    } else {
      setName("");
      setColorKey("sage");
    }
    setFormError(null);
  }, [open, mode, initialTag]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError("请输入事项名称，例如「深度阅读」或「产品写作」。");
      return;
    }
    if (trimmed.length > 24) {
      setFormError("事项名称请控制在 24 个字符以内。");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      await onSubmit(trimmed, colorKey);
      hapticConfirm();
      onClose();
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : mode === "create"
            ? "创建事项失败，请重试。"
            : "保存事项失败，请重试。"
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
      title={mode === "create" ? "新建事项" : "编辑事项"}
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
      <form id={formId} onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-5 py-1">
        <div>
          <label
            htmlFor={inputId}
            className="block text-xs font-medium text-text-secondary"
          >
            事项名称
          </label>
          <input
            id={inputId}
            type="text"
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="例如：深度阅读、产品写作"
            maxLength={24}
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

        <fieldset className="border-0 p-0">
          <legend className="text-xs font-medium text-text-secondary">
            圆点颜色
          </legend>
          <div className="mt-2.5 flex items-center gap-2">
            {TAG_COLOR_KEYS.map((key) => {
              const active = colorKey === key;
              return (
                <motion.button
                  key={key}
                  type="button"
                  whileTap={SNAPPY_TAP}
                  onClick={() => {
                    hapticTap();
                    setColorKey(key);
                  }}
                  aria-label={`颜色：${COLOR_LABELS[key]}`}
                  aria-pressed={active}
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-transform duration-150 ${
                    active
                      ? "scale-105 ring-2 ring-text ring-offset-2 ring-offset-surface-raised"
                      : ""
                  }`}
                >
                  <span
                    className="h-4 w-4 rounded-full"
                    style={{ backgroundColor: TAG_COLOR_VAR[key] }}
                  />
                </motion.button>
              );
            })}
          </div>
        </fieldset>
      </form>
    </CenterDialog>
  );
}
