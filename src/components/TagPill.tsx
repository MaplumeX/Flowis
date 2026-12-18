import { motion } from "motion/react";
import { ChevronDown, Tag as TagIcon } from "lucide-react";
import { hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import { TAG_COLOR_VAR, type Tag } from "../types/focus";

interface TagPillProps {
  tag: Tag | null;
  onClick: () => void;
  disabled?: boolean;
  subtle?: boolean;
}

export function TagPill({
  tag,
  onClick,
  disabled = false,
  subtle = false,
}: TagPillProps) {
  return (
    <motion.button
      type="button"
      whileTap={SNAPPY_TAP}
      onClick={() => {
        hapticTap();
        onClick();
      }}
      disabled={disabled}
      title={tag ? tag.name : "选择或新建标签（可选）"}
      className={`inline-flex min-h-[44px] max-w-[240px] items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors duration-150 ${
        subtle
          ? "bg-surface-sunken text-text-secondary hover:text-text"
          : "surface-card text-text-secondary hover:text-text"
      }`}
    >
      {tag ? (
        <span
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: TAG_COLOR_VAR[tag.colorKey] }}
          aria-hidden="true"
        />
      ) : (
        <TagIcon
          className="h-3.5 w-3.5 shrink-0 text-text-muted"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      )}
      <span className="truncate">{tag ? tag.name : "无标签"}</span>
      <ChevronDown
        className="h-3.5 w-3.5 shrink-0 text-text-muted"
        strokeWidth={1.75}
        aria-hidden="true"
      />
    </motion.button>
  );
}
