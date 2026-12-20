import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { motion } from "motion/react";
import { Check } from "lucide-react";
import { useAndroidBack } from "../hooks/useAndroidBack";
import { hapticConfirm, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import {
  MAX_DURATION_MIN,
  MIN_DURATION_MIN,
} from "../types/focus";

export interface DurationEditorHandle {
  commitPendingEdit: () => void;
}

export interface DurationPreview {
  minutes: number | null;
  outOfRange: boolean;
}

interface DurationEditorProps {
  ref?: Ref<DurationEditorHandle>;
  initialMinutes: number;
  onPreviewChange: (preview: DurationPreview) => void;
  onCommit: (minutes: number) => void;
  onCancel: () => void;
}

function clampMinutes(n: number): number {
  return Math.max(MIN_DURATION_MIN, Math.min(MAX_DURATION_MIN, n));
}

function parsePreview(text: string): DurationPreview {
  const trimmed = text.trim();
  if (!trimmed) return { minutes: null, outOfRange: false };
  const parsed = Number.parseInt(trimmed, 10);
  if (Number.isNaN(parsed)) return { minutes: null, outOfRange: false };
  return {
    minutes: parsed,
    outOfRange: parsed < MIN_DURATION_MIN || parsed > MAX_DURATION_MIN,
  };
}

// Compact numeric editor swapped into the ruler slot while editing idle countdown
// minutes; the big digits stay a live readout of the draft.
export function DurationEditor({
  ref,
  initialMinutes,
  onPreviewChange,
  onCommit,
  onCancel,
}: DurationEditorProps) {
  const [draft, setDraft] = useState(() => String(initialMinutes));
  const draftRef = useRef(draft);
  const doneRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();

  const applyDraft = useCallback(
    (next: string) => {
      draftRef.current = next;
      setDraft(next);
      onPreviewChange(parsePreview(next));
    },
    [onPreviewChange]
  );

  const cancelEdit = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    hapticTap();
    onCancel();
  }, [onCancel]);

  const commitEdit = useCallback(
    (source: "confirm" | "blur" | "external" = "confirm") => {
      if (doneRef.current) return;
      doneRef.current = true;

      const trimmed = draftRef.current.trim();
      const parsed = trimmed ? Number.parseInt(trimmed, 10) : Number.NaN;
      if (Number.isNaN(parsed)) {
        hapticTap();
        onCancel();
        return;
      }

      const clamped = clampMinutes(parsed);
      if (clamped !== initialMinutes) {
        if (source === "confirm") {
          hapticConfirm();
        } else if (source === "blur") {
          hapticTap();
        }
      } else if (source === "confirm") {
        hapticTap();
      }
      onCommit(clamped);
    },
    [initialMinutes, onCancel, onCommit]
  );

  useImperativeHandle(
    ref,
    () => ({
      commitPendingEdit: () => commitEdit("external"),
    }),
    [commitEdit]
  );

  useAndroidBack(true, cancelEdit);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const handleDraftChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const sanitized = e.target.value.replace(/\D/g, "").slice(0, 3);
    applyDraft(sanitized);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      commitEdit("confirm");
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cancelEdit();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const step = e.shiftKey ? 5 : 1;
      const parsed = Number.parseInt(draftRef.current.trim(), 10);
      const base = Number.isNaN(parsed) ? initialMinutes : parsed;
      const next = clampMinutes(base + (e.key === "ArrowUp" ? step : -step));
      applyDraft(String(next));
    }
  };

  const handleEditorBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    commitEdit("blur");
  };

  const parsedDraft =
    draft.trim() === "" ? null : Number.parseInt(draft.trim(), 10);
  const isOutOfRange =
    parsedDraft !== null &&
    (parsedDraft < MIN_DURATION_MIN ||
      parsedDraft > MAX_DURATION_MIN);

  return (
    <div
      onBlur={handleEditorBlur}
      className="flex flex-col items-center gap-2.5"
    >
      <div className="flex items-center justify-center gap-2">
        <div
          className={`flex h-11 w-[124px] shrink-0 items-center rounded-md border bg-surface px-3 transition-colors duration-150 ${
            isOutOfRange
              ? "border-danger-border"
              : "border-border-strong focus-within:border-text"
          }`}
          style={{ boxShadow: "var(--shadow-inset)" }}
        >
          <input
            ref={inputRef}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoFocus
            value={draft}
            aria-label="倒计时时长（分钟）"
            aria-describedby={hintId}
            aria-invalid={isOutOfRange ? "true" : "false"}
            onChange={handleDraftChange}
            onKeyDown={handleInputKeyDown}
            className="tabular-digits w-full min-w-0 bg-transparent text-right text-sm font-semibold text-text caret-text placeholder:font-normal placeholder:text-text-muted selection:bg-transparent"
          />
          <span
            aria-hidden="true"
            className="ml-1.5 shrink-0 select-none text-xs font-medium text-text-muted"
          >
            分钟
          </span>
        </div>
        <motion.button
          type="button"
          whileTap={SNAPPY_TAP}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => commitEdit("confirm")}
          aria-label="确认时长"
          className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-border-strong bg-surface-raised pl-4 pr-5 text-sm font-semibold text-text transition-colors duration-150 hover:bg-accent-subtle"
          style={{ boxShadow: "var(--shadow-sm)" }}
        >
          <Check className="h-4 w-4" strokeWidth={2.2} />
          <span>确认</span>
        </motion.button>
      </div>
      <p
        id={hintId}
        role={isOutOfRange ? "alert" : undefined}
        className={
          isOutOfRange
            ? "text-xs font-medium text-danger-fg"
            : "text-xs text-text-muted"
        }
      >
        {isOutOfRange
          ? `支持 ${MIN_DURATION_MIN}–${MAX_DURATION_MIN} 分钟，确认后自动调整`
          : `输入 ${MIN_DURATION_MIN}–${MAX_DURATION_MIN} 分钟`}
      </p>
    </div>
  );
}
