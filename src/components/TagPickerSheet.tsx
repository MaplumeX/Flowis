import { useId, useState } from "react";
import { motion } from "motion/react";
import { Check, Plus } from "lucide-react";
import { BottomSheet } from "./BottomSheet";
import { hapticConfirm, hapticTap } from "../lib/haptics";
import { CARD_TAP, SNAPPY_TAP } from "../lib/motion";
import {
  TAG_COLOR_KEYS,
  TAG_COLOR_VAR,
  type Tag,
  type TagColorKey,
} from "../types/focus";

interface TagPickerSheetProps {
  open: boolean;
  title?: string;
  tags: Tag[];
  selectedTagId: string | null;
  onSelect: (tagId: string | null) => void | Promise<void>;
  onCreateTag: (name: string, colorKey: TagColorKey) => Promise<Tag>;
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

export function TagPickerSheet({
  open,
  title = "专注标签",
  tags,
  selectedTagId,
  onSelect,
  onCreateTag,
  onClose,
}: TagPickerSheetProps) {
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState<TagColorKey>("sage");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const inputId = useId();
  const errorId = useId();

  const handleSelect = async (tagId: string | null) => {
    hapticTap();
    await onSelect(tagId);
    onClose();
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setFormError("请输入标签名称，例如「写作」或「阅读」。");
      return;
    }
    if (trimmed.length > 24) {
      setFormError("标签名称请控制在 24 个字符以内。");
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const created = await onCreateTag(trimmed, newColor);
      hapticConfirm();
      setNewName("");
      await onSelect(created.id);
      onClose();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "创建标签失败，请重试。"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const createForm = (
    <form onSubmit={handleCreate}>
      <label
        htmlFor={inputId}
        className="block text-xs font-medium text-text-secondary"
      >
        新建标签
      </label>
      <div className="mt-2 flex items-center gap-2">
        <input
          id={inputId}
          type="text"
          value={newName}
          onChange={(e) => {
            setNewName(e.target.value);
            if (formError) setFormError(null);
          }}
          placeholder="例如：深度阅读、写作"
          maxLength={24}
          aria-invalid={formError ? "true" : "false"}
          aria-describedby={formError ? errorId : undefined}
          className="h-11 min-w-0 flex-1 rounded-md border border-border-strong bg-surface px-3.5 text-sm text-text placeholder:text-text-muted"
          style={{ boxShadow: "var(--shadow-inset)" }}
        />
        <motion.button
          type="submit"
          disabled={submitting}
          whileTap={SNAPPY_TAP}
          className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover disabled:opacity-50"
        >
          <Plus className="h-4 w-4" strokeWidth={2} />
          <span>创建</span>
        </motion.button>
      </div>

      {/* Swatch selector */}
      <fieldset className="mt-3 flex items-center gap-2 border-0 p-0">
        <legend className="sr-only">选择标签圆点颜色</legend>
        {TAG_COLOR_KEYS.map((key) => {
          const active = newColor === key;
          return (
            <motion.button
              key={key}
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={() => {
                hapticTap();
                setNewColor(key);
              }}
              aria-label={`颜色：${COLOR_LABELS[key]}`}
              aria-pressed={active}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition-transform duration-150 ${
                active
                  ? "scale-110 ring-2 ring-text ring-offset-2 ring-offset-surface-raised"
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
      </fieldset>

      {formError && (
        <p
          id={errorId}
          role="alert"
          className="mt-2 text-xs font-medium text-danger-fg"
        >
          {formError}
        </p>
      )}
    </form>
  );

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={title}
      subtitle="标签仅用于事后归类，不选也可直接开始"
      maxHeightClassName="max-h-[82dvh]"
      footer={createForm}
    >
      <div className="flex flex-col gap-1.5 pb-2">
        {/* Tagless option */}
        <motion.button
          type="button"
          whileTap={CARD_TAP}
          onClick={() => void handleSelect(null)}
          className={`flex min-h-[48px] w-full items-center justify-between rounded-md px-3.5 text-left text-sm transition-colors duration-150 ${
            selectedTagId === null
              ? "bg-accent-subtle font-semibold text-text"
              : "font-medium text-text-secondary hover:bg-accent-subtle"
          }`}
        >
          <span className="flex items-center gap-2.5">
            <span
              className="h-2.5 w-2.5 rounded-full border border-border-strong"
              aria-hidden="true"
            />
            <span>无标签</span>
          </span>
          {selectedTagId === null && (
            <Check className="h-4 w-4 text-text" strokeWidth={2} />
          )}
        </motion.button>

        {tags.length === 0 ? (
          <div className="mt-2 rounded-md bg-surface-sunken px-4 py-4 text-sm text-text-secondary">
            还没有自定义标签。在下方输入一个词即可创建并选中。
          </div>
        ) : (
          tags.map((tag) => {
            const selected = tag.id === selectedTagId;
            return (
              <motion.button
                key={tag.id}
                type="button"
                whileTap={CARD_TAP}
                onClick={() => void handleSelect(tag.id)}
                title={tag.name}
                className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-md px-3.5 text-left text-sm transition-colors duration-150 ${
                  selected
                    ? "bg-accent-subtle font-semibold text-text"
                    : "font-medium text-text-secondary hover:bg-accent-subtle"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: TAG_COLOR_VAR[tag.colorKey],
                    }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{tag.name}</span>
                </span>
                {selected && (
                  <Check
                    className="h-4 w-4 shrink-0 text-text"
                    strokeWidth={2}
                  />
                )}
              </motion.button>
            );
          })
        )}
      </div>
    </BottomSheet>
  );
}
