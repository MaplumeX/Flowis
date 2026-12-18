import { useState } from "react";
import { motion } from "motion/react";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { BottomSheet } from "./BottomSheet";
import { hapticConfirm, hapticHeavy, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import {
  TAG_COLOR_KEYS,
  TAG_COLOR_VAR,
  type Tag,
  type TagColorKey,
} from "../types/focus";

interface TagManageSheetProps {
  open: boolean;
  tags: Tag[];
  onUpdateTag: (
    id: string,
    name: string,
    colorKey: TagColorKey
  ) => Promise<void>;
  onDeleteTag: (id: string) => Promise<void>;
  onClose: () => void;
}

export function TagManageSheet({
  open,
  tags,
  onUpdateTag,
  onDeleteTag,
  onClose,
}: TagManageSheetProps) {
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState<TagColorKey>("stone");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleClose = () => {
    setEditingTagId(null);
    setError(null);
    onClose();
  };

  const beginEdit = (tag: Tag) => {
    hapticTap();
    setEditingTagId(tag.id);
    setEditName(tag.name);
    setEditColor(tag.colorKey);
    setError(null);
  };

  const saveEdit = async (tagId: string) => {
    const trimmed = editName.trim();
    if (!trimmed) {
      setError("标签名称不能为空");
      return;
    }
    setBusy(true);
    try {
      await onUpdateTag(tagId, trimmed, editColor);
      hapticConfirm();
      setEditingTagId(null);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "更新标签失败");
    } finally {
      setBusy(false);
    }
  };

  const removeTag = async (tagId: string) => {
    setBusy(true);
    try {
      await onDeleteTag(tagId);
      hapticHeavy();
      if (editingTagId === tagId) {
        setEditingTagId(null);
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除标签失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      dismissDisabled={busy}
      title="管理标签"
      subtitle="删除标签仅解除关联，保留历史专注时长"
      maxHeightClassName="max-h-[80dvh]"
    >
      {error && (
        <p
          role="alert"
          className="mb-3 rounded-md border border-danger-border bg-danger-subtle px-3.5 py-2.5 text-xs font-medium text-danger-fg"
        >
          {error}
        </p>
      )}

      {tags.length === 0 ? (
        <div className="rounded-md bg-surface-sunken px-4 py-6 text-center text-sm text-text-secondary">
          暂无自定义标签，可在开始专注前新建标签。
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0 pb-2">
          {tags.map((tag) => {
            const isEditing = editingTagId === tag.id;
            return (
              <li
                key={tag.id}
                className="rounded-md bg-surface-sunken px-3.5 py-2.5"
              >
                {isEditing ? (
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        aria-label="编辑标签名称"
                        maxLength={24}
                        className="h-10 min-w-0 flex-1 rounded-md border border-border-strong bg-surface px-3 text-sm text-text"
                        style={{ boxShadow: "var(--shadow-inset)" }}
                      />
                      <motion.button
                        type="button"
                        disabled={busy}
                        whileTap={SNAPPY_TAP}
                        onClick={() => void saveEdit(tag.id)}
                        aria-label="保存标签修改"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-fg disabled:opacity-50"
                      >
                        <Check className="h-4 w-4" strokeWidth={2} />
                      </motion.button>
                      <motion.button
                        type="button"
                        disabled={busy}
                        whileTap={SNAPPY_TAP}
                        onClick={() => {
                          hapticTap();
                          setEditingTagId(null);
                          setError(null);
                        }}
                        aria-label="取消编辑"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full text-text-muted hover:bg-surface-raised"
                      >
                        <X className="h-4 w-4" strokeWidth={1.75} />
                      </motion.button>
                    </div>
                    <div className="flex items-center gap-2">
                      {TAG_COLOR_KEYS.map((ck) => (
                        <motion.button
                          key={ck}
                          type="button"
                          whileTap={SNAPPY_TAP}
                          onClick={() => {
                            hapticTap();
                            setEditColor(ck);
                          }}
                          aria-label={`切换标签颜色为 ${ck}`}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-full ${
                            editColor === ck
                              ? "ring-2 ring-text ring-offset-2 ring-offset-surface-sunken"
                              : ""
                          }`}
                        >
                          <span
                            className="h-3.5 w-3.5 rounded-full"
                            style={{ backgroundColor: TAG_COLOR_VAR[ck] }}
                          />
                        </motion.button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2.5 text-sm font-medium text-text">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: TAG_COLOR_VAR[tag.colorKey],
                        }}
                      />
                      <span className="truncate">{tag.name}</span>
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <motion.button
                        type="button"
                        disabled={busy}
                        whileTap={SNAPPY_TAP}
                        onClick={() => beginEdit(tag)}
                        aria-label={`编辑标签 ${tag.name}`}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-surface-raised hover:text-text"
                      >
                        <Pencil className="h-4 w-4" strokeWidth={1.75} />
                      </motion.button>
                      <motion.button
                        type="button"
                        disabled={busy}
                        whileTap={SNAPPY_TAP}
                        onClick={() => void removeTag(tag.id)}
                        aria-label={`删除标签 ${tag.name}`}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-danger-subtle hover:text-danger-fg"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                      </motion.button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </BottomSheet>
  );
}
