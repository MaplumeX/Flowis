import { motion } from "motion/react";
import { Check, SlidersHorizontal } from "lucide-react";
import { CenterDialog } from "./CenterDialog";
import { hapticTap } from "../lib/haptics";
import { CARD_TAP, SNAPPY_TAP } from "../lib/motion";
import { TAG_COLOR_VAR, type Tag } from "../types/focus";

interface MatterPickerDialogProps {
  open: boolean;
  title?: string;
  tags: Tag[];
  selectedTagId: string | null;
  onSelect: (tagId: string | null) => void | Promise<void>;
  onOpenManage: () => void;
  onClose: () => void;
}

// Pure matter selection dialog: intentionally omits inline creation forms and archived
// matters so daily picking stays fast and distraction-free.
// See ADR 2026-12-18-matter-management-and-dialog-redesign.
export function MatterPickerDialog({
  open,
  title = "选择事项",
  tags,
  selectedTagId,
  onSelect,
  onOpenManage,
  onClose,
}: MatterPickerDialogProps) {
  const activeTags = tags.filter((t) => t.archivedAtMs === null);

  const handleSelect = async (tagId: string | null) => {
    hapticTap();
    await onSelect(tagId);
    onClose();
  };

  const handleOpenManage = () => {
    hapticTap();
    onClose();
    onOpenManage();
  };

  return (
    <CenterDialog
      open={open}
      onClose={onClose}
      title={title}
      subtitle="事项仅用于事后归类，不选也可直接开始"
      maxHeightClassName="max-h-[72dvh]"
      headerAction={
        <motion.button
          type="button"
          whileTap={SNAPPY_TAP}
          onClick={handleOpenManage}
          className="-mr-2 -mt-1 inline-flex min-h-[36px] items-center gap-1 rounded-full px-3 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>管理</span>
        </motion.button>
      }
    >
      <div className="flex flex-col gap-1.5">
        {/* Matterless option */}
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
            <span>无事项</span>
          </span>
          {selectedTagId === null && (
            <Check className="h-4 w-4 shrink-0 text-text" strokeWidth={2} />
          )}
        </motion.button>

        {activeTags.length === 0 ? (
          <div className="mt-2 flex flex-col items-center rounded-md bg-surface-sunken px-4 py-5 text-center">
            <p className="text-sm font-medium text-text-secondary">
              还没有进行中的事项
            </p>
            <p className="mt-1 text-xs text-text-muted">
              前往事项管理页新建常用事项，方便开始前快速归类。
            </p>
            <motion.button
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={handleOpenManage}
              className="mt-3.5 inline-flex min-h-[40px] items-center justify-center rounded-full border border-border-strong bg-surface-raised px-4 text-xs font-semibold text-text transition-colors duration-150 hover:bg-accent-subtle"
            >
              前往事项管理
            </motion.button>
          </div>
        ) : (
          activeTags.map((tag) => {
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
    </CenterDialog>
  );
}
