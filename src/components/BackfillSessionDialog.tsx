import { useEffect, useId, useMemo, useState } from "react";
import { motion } from "motion/react";
import { AlertCircle } from "lucide-react";
import { CenterDialog } from "./CenterDialog";
import {
  formatClockTime,
  parseLocalDateTimeMs,
  toLocalDateInputValue,
  toLocalTimeInputValue,
} from "../lib/format";
import { hapticConfirm, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import {
  DEFAULT_QUICK_DURATIONS_MIN,
  MAX_DURATION_MIN,
  MIN_DURATION_MIN,
  TAG_COLOR_VAR,
  type Tag,
} from "../types/focus";

interface BackfillSessionDialogProps {
  open: boolean;
  tags: Tag[];
  defaultDurationMin?: number;
  quickDurationsMin?: readonly number[];
  initialTagId?: string | null;
  now?: () => number;
  onSubmit: (
    startedAtMs: number,
    durationMin: number,
    tagId: string | null
  ) => Promise<void>;
  onClose: () => void;
}

export function BackfillSessionDialog({
  open,
  tags,
  defaultDurationMin = 25,
  quickDurationsMin = DEFAULT_QUICK_DURATIONS_MIN,
  initialTagId = null,
  now = () => Date.now(),
  onSubmit,
  onClose,
}: BackfillSessionDialogProps) {
  const activeTags = useMemo(
    () => tags.filter((t) => t.archivedAtMs === null),
    [tags]
  );

  const [todayDateStr, setTodayDateStr] = useState("");
  const [dateValue, setDateValue] = useState("");
  const [timeValue, setTimeValue] = useState("");
  const [durationInput, setDurationInput] = useState("25");
  const [selectedTagId, setSelectedTagId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const formId = useId();
  const dateId = useId();
  const timeId = useId();
  const durationId = useId();
  const errorId = useId();

  useEffect(() => {
    if (!open) return;
    const currentMs = now();
    const clampedDuration = Math.max(
      MIN_DURATION_MIN,
      Math.min(MAX_DURATION_MIN, Math.round(defaultDurationMin || 25))
    );
    const defaultStartMs = currentMs - clampedDuration * 60_000;
    const validInitialTag =
      initialTagId && activeTags.some((t) => t.id === initialTagId)
        ? initialTagId
        : null;

    setTodayDateStr(toLocalDateInputValue(currentMs));
    setDateValue(toLocalDateInputValue(defaultStartMs));
    setTimeValue(toLocalTimeInputValue(defaultStartMs));
    setDurationInput(String(clampedDuration));
    setSelectedTagId(validInitialTag);
    setFormError(null);
    // Re-initialize only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const parsedDuration = useMemo(() => {
    if (!/^\d+$/.test(durationInput.trim())) return null;
    const val = Number(durationInput.trim());
    if (!Number.isInteger(val)) return null;
    return val;
  }, [durationInput]);

  const previewText = useMemo(() => {
    const startMs = parseLocalDateTimeMs(dateValue, timeValue);
    if (
      startMs === null ||
      parsedDuration === null ||
      parsedDuration < MIN_DURATION_MIN ||
      parsedDuration > MAX_DURATION_MIN
    ) {
      return null;
    }
    const endMs = startMs + parsedDuration * 60_000;
    const endDateStr = toLocalDateInputValue(endMs);
    const endLabel =
      endDateStr !== dateValue
        ? `次日 ${formatClockTime(endMs)}`
        : formatClockTime(endMs);
    return `将记录 ${formatClockTime(startMs)} – ${endLabel}（${parsedDuration} 分钟）`;
  }, [dateValue, timeValue, parsedDuration]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const startedAtMs = parseLocalDateTimeMs(dateValue, timeValue);
    if (startedAtMs === null) {
      setFormError("请选择有效的日期和开始时间。");
      return;
    }
    if (
      parsedDuration === null ||
      parsedDuration < MIN_DURATION_MIN ||
      parsedDuration > MAX_DURATION_MIN
    ) {
      setFormError(
        `时长需为 ${MIN_DURATION_MIN}–${MAX_DURATION_MIN} 之间的整数分钟。`
      );
      return;
    }
    const endedAtMs = startedAtMs + parsedDuration * 60_000;
    if (endedAtMs > now()) {
      setFormError("补记结束时间不能晚于当前时间。");
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      await onSubmit(startedAtMs, parsedDuration, selectedTagId);
      hapticConfirm();
      onClose();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "保存补记记录失败，请重试。"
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
      title="补记专注"
      subtitle="补记已完成的专注时段，计入汇总、统计与连胜"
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
            {submitting ? "保存中…" : "保存记录"}
          </motion.button>
        </div>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-col gap-5 py-1"
      >
        {/* Date & start time */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={dateId}
              className="block text-xs font-medium text-text-secondary"
            >
              日期
            </label>
            <input
              id={dateId}
              type="date"
              max={todayDateStr || undefined}
              value={dateValue}
              onChange={(e) => {
                setDateValue(e.target.value);
                if (formError) setFormError(null);
              }}
              aria-invalid={formError ? "true" : "false"}
              aria-describedby={formError ? errorId : undefined}
              className="tabular-digits mt-2 h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-sm text-text"
              style={{ boxShadow: "var(--shadow-inset)" }}
            />
          </div>

          <div>
            <label
              htmlFor={timeId}
              className="block text-xs font-medium text-text-secondary"
            >
              开始时间
            </label>
            <input
              id={timeId}
              type="time"
              value={timeValue}
              onChange={(e) => {
                setTimeValue(e.target.value);
                if (formError) setFormError(null);
              }}
              aria-invalid={formError ? "true" : "false"}
              aria-describedby={formError ? errorId : undefined}
              className="tabular-digits mt-2 h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-sm text-text"
              style={{ boxShadow: "var(--shadow-inset)" }}
            />
          </div>
        </div>

        {/* Duration + quick chips */}
        <div>
          <label
            htmlFor={durationId}
            className="block text-xs font-medium text-text-secondary"
          >
            专注时长（分钟）
          </label>
          <input
            id={durationId}
            type="number"
            inputMode="numeric"
            min={MIN_DURATION_MIN}
            max={MAX_DURATION_MIN}
            step={1}
            value={durationInput}
            onChange={(e) => {
              setDurationInput(e.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="1–120"
            aria-invalid={formError ? "true" : "false"}
            aria-describedby={formError ? errorId : undefined}
            className="tabular-digits mt-2 h-11 w-full rounded-md border border-border-strong bg-surface px-3.5 text-sm text-text placeholder:text-text-muted"
            style={{ boxShadow: "var(--shadow-inset)" }}
          />

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {quickDurationsMin.map((min) => {
              const active = parsedDuration === min;
              return (
                <motion.button
                  key={min}
                  type="button"
                  whileTap={SNAPPY_TAP}
                  onClick={() => {
                    hapticTap();
                    setDurationInput(String(min));
                    if (formError) setFormError(null);
                  }}
                  aria-pressed={active}
                  className={`tabular-digits inline-flex min-h-[36px] items-center justify-center rounded-full px-3 text-xs transition-colors duration-150 ${
                    active
                      ? "bg-accent font-semibold text-accent-fg"
                      : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                  }`}
                >
                  {min}m
                </motion.button>
              );
            })}
          </div>

          {previewText && (
            <p className="tabular-digits mt-2.5 text-xs text-text-muted">
              {previewText}
            </p>
          )}
        </div>

        {/* Matter selection */}
        <fieldset className="border-0 p-0">
          <legend className="text-xs font-medium text-text-secondary">
            关联事项（可选）
          </legend>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <motion.button
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={() => {
                hapticTap();
                setSelectedTagId(null);
              }}
              aria-pressed={selectedTagId === null}
              className={`inline-flex min-h-[36px] items-center rounded-full px-3 text-xs transition-colors duration-150 ${
                selectedTagId === null
                  ? "bg-accent font-semibold text-accent-fg"
                  : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
              }`}
            >
              无事项
            </motion.button>

            {activeTags.map((tag) => {
              const active = selectedTagId === tag.id;
              return (
                <motion.button
                  key={tag.id}
                  type="button"
                  title={tag.name}
                  whileTap={SNAPPY_TAP}
                  onClick={() => {
                    hapticTap();
                    setSelectedTagId(tag.id);
                  }}
                  aria-pressed={active}
                  className={`inline-flex min-h-[36px] max-w-[148px] items-center gap-1.5 rounded-full px-3 text-xs transition-colors duration-150 ${
                    active
                      ? "bg-accent font-semibold text-accent-fg"
                      : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                  }`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor: active
                        ? "currentColor"
                        : TAG_COLOR_VAR[tag.colorKey],
                    }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{tag.name}</span>
                </motion.button>
              );
            })}
          </div>
        </fieldset>

        {formError && (
          <div
            id={errorId}
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-subtle px-3 py-2.5 text-xs font-medium leading-relaxed text-danger-fg"
          >
            <AlertCircle
              className="mt-0.5 h-3.5 w-3.5 shrink-0"
              strokeWidth={2}
              aria-hidden="true"
            />
            <span>{formError}</span>
          </div>
        )}
      </form>
    </CenterDialog>
  );
}
