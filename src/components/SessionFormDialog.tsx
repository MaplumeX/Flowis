import { useCallback, useId, useMemo, useState } from "react";
import { motion } from "motion/react";
import {
  AlertCircle,
  Archive,
  Plus,
  Sparkles,
  TimerOff,
  Trash2,
} from "lucide-react";
import { CenterDialog } from "./CenterDialog";
import { DatePicker } from "./DatePicker";
import { TimePicker } from "./TimePicker";
import { useAndroidBack } from "../hooks/useAndroidBack";
import {
  formatClockTime,
  formatCompactDuration,
  parseLocalDateTimeMs,
  toLocalDateInputValue,
  toLocalTimeInputValue,
} from "../lib/format";
import { hapticConfirm, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import {
  DEFAULT_QUICK_DURATIONS_MIN,
  MAX_ACTIVE_INTERRUPT_REASONS,
  MAX_DURATION_MIN,
  MAX_INTERRUPT_REASON_LEN,
  MAX_NOTE_LENGTH,
  MIN_DURATION_MIN,
  TAG_COLOR_VAR,
  type FocusSession,
  type InterruptReason,
  type Tag,
  type UpdateSessionInput,
} from "../types/focus";

export type SessionFormDialogProps =
  | {
      mode: "create";
      open: boolean;
      tags: Tag[];
      defaultDurationMin?: number;
      quickDurationsMin?: readonly number[];
      initialTagId?: string | null;
      now?: () => number;
      onCreate: (
        startedAtMs: number,
        durationMin: number,
        tagId: string | null,
        note: string | null
      ) => Promise<void>;
      onClose: () => void;
    }
  | {
      mode: "edit";
      open: boolean;
      session: FocusSession | null;
      tags: Tag[];
      interruptReasons?: InterruptReason[];
      onCreateInterruptReason?: (name: string) => Promise<InterruptReason>;
      quickDurationsMin?: readonly number[];
      now?: () => number;
      onUpdate: (input: UpdateSessionInput) => Promise<void>;
      onRequestDelete: (session: FocusSession) => void;
      onClose: () => void;
    };

interface SessionFormState {
  syncKey: string | null;
  todayDateStr: string;
  dateValue: string;
  timeValue: string;
  durationInput: string;
  selectedTagId: string | null;
  selectedInterruptReasonId: string | null;
  noteValue: string;
  initialStartMs: number | null;
  startTouched: boolean;
  durationTouched: boolean;
  formError: string | null;
}

const EMPTY_FORM_STATE: SessionFormState = {
  syncKey: null,
  todayDateStr: "",
  dateValue: "",
  timeValue: "",
  durationInput: "25",
  selectedTagId: null,
  selectedInterruptReasonId: null,
  noteValue: "",
  initialStartMs: null,
  startTouched: false,
  durationTouched: false,
  formError: null,
};

function buildInitialFormState(
  syncKey: string | null,
  props: SessionFormDialogProps,
  activeTags: Tag[],
  now: () => number
): SessionFormState {
  if (syncKey === null) {
    return EMPTY_FORM_STATE;
  }

  const currentMs = now();
  const todayDateStr = toLocalDateInputValue(currentMs);

  if (props.mode === "edit" && props.session) {
    const startDate = toLocalDateInputValue(props.session.startedAtMs);
    const startTime = toLocalTimeInputValue(props.session.startedAtMs);
    const approxDuration = Math.max(
      MIN_DURATION_MIN,
      Math.round(props.session.actualFocusSec / 60)
    );
    return {
      syncKey,
      todayDateStr,
      dateValue: startDate,
      timeValue: startTime,
      durationInput: String(approxDuration),
      selectedTagId: props.session.tagId,
      selectedInterruptReasonId:
        props.session.status === "early_ended"
          ? props.session.interruptReasonId
          : null,
      noteValue: props.session.note ?? "",
      initialStartMs: parseLocalDateTimeMs(startDate, startTime),
      startTouched: false,
      durationTouched: false,
      formError: null,
    };
  }

  if (props.mode === "create") {
    const clampedDuration = Math.max(
      MIN_DURATION_MIN,
      Math.min(MAX_DURATION_MIN, Math.round(props.defaultDurationMin || 25))
    );
    const defaultStartMs = currentMs - clampedDuration * 60_000;
    const validInitialTag =
      props.initialTagId && activeTags.some((t) => t.id === props.initialTagId)
        ? props.initialTagId
        : null;
    return {
      syncKey,
      todayDateStr,
      dateValue: toLocalDateInputValue(defaultStartMs),
      timeValue: toLocalTimeInputValue(defaultStartMs),
      durationInput: String(clampedDuration),
      selectedTagId: validInitialTag,
      selectedInterruptReasonId: null,
      noteValue: "",
      initialStartMs: null,
      startTouched: false,
      durationTouched: false,
      formError: null,
    };
  }

  return EMPTY_FORM_STATE;
}

export function SessionFormDialog(props: SessionFormDialogProps) {
  const {
    mode,
    open,
    tags,
    quickDurationsMin = DEFAULT_QUICK_DURATIONS_MIN,
    now = () => Date.now(),
    onClose,
  } = props;

  const editingSession = mode === "edit" ? props.session : null;
  const onCreateInterruptReason =
    mode === "edit" ? props.onCreateInterruptReason : undefined;
  const interruptReasons = useMemo(
    () => (mode === "edit" ? props.interruptReasons ?? [] : []),
    [mode, props]
  );

  const activeTags = useMemo(
    () => tags.filter((t) => t.archivedAtMs === null),
    [tags]
  );

  // Preserve an already-archived matter chip in edit mode so editing a note never drops it silently.
  const archivedCurrentTag = useMemo(() => {
    if (!editingSession?.tagId) return null;
    return (
      tags.find(
        (t) => t.id === editingSession.tagId && t.archivedAtMs !== null
      ) ?? null
    );
  }, [editingSession, tags]);

  const isDialogOpen = open && (mode === "create" || editingSession !== null);
  const syncKey = isDialogOpen
    ? mode === "edit"
      ? `edit:${editingSession!.id}`
      : "create"
    : null;

  const [formState, setFormState] = useState<SessionFormState>(() =>
    buildInitialFormState(syncKey, props, activeTags, now)
  );
  const [submitting, setSubmitting] = useState(false);
  const [inlineAddOpen, setInlineAddOpen] = useState(false);
  const [newReasonName, setNewReasonName] = useState("");
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [creatingReason, setCreatingReason] = useState(false);
  const [createdReasons, setCreatedReasons] = useState<InterruptReason[]>([]);

  // Sync form fields during render when opening or switching sessions so the dialog
  // never paints stale state from a previously opened record on its first frame.
  if (formState.syncKey !== syncKey) {
    if (syncKey === null) {
      setFormState((prev) => ({ ...prev, syncKey: null }));
    } else {
      setFormState(buildInitialFormState(syncKey, props, activeTags, now));
    }
    setInlineAddOpen(false);
    setNewReasonName("");
    setInlineError(null);
    setCreatingReason(false);
    setCreatedReasons([]);
  }

  const mergedInterruptReasons = useMemo(() => {
    if (createdReasons.length === 0) return interruptReasons;
    const seen = new Set(interruptReasons.map((r) => r.id));
    return [
      ...interruptReasons,
      ...createdReasons.filter((r) => !seen.has(r.id)),
    ];
  }, [interruptReasons, createdReasons]);

  const activeInterruptReasons = useMemo(
    () => mergedInterruptReasons.filter((r) => r.archivedAtMs === null),
    [mergedInterruptReasons]
  );

  const archivedCurrentReason = useMemo(() => {
    if (!editingSession?.interruptReasonId) return null;
    return (
      mergedInterruptReasons.find(
        (r) =>
          r.id === editingSession.interruptReasonId && r.archivedAtMs !== null
      ) ?? null
    );
  }, [editingSession, mergedInterruptReasons]);

  const isAtReasonCap =
    activeInterruptReasons.length >= MAX_ACTIVE_INTERRUPT_REASONS;

  const {
    todayDateStr,
    dateValue,
    timeValue,
    durationInput,
    selectedTagId,
    selectedInterruptReasonId,
    noteValue,
    initialStartMs,
    startTouched,
    durationTouched,
    formError,
  } = formState;

  const patchForm = (patch: Partial<SessionFormState>) => {
    setFormState((prev) => ({ ...prev, ...patch }));
  };

  const formId = useId();
  const dateId = useId();
  const timeId = useId();
  const durationId = useId();
  const newReasonInputId = useId();
  const inlineErrorId = useId();
  const noteId = useId();
  const errorId = useId();

  const closeInlineAdd = useCallback(() => {
    setInlineAddOpen(false);
    setNewReasonName("");
    setInlineError(null);
  }, []);

  useAndroidBack(
    isDialogOpen &&
      mode === "edit" &&
      editingSession?.status === "early_ended" &&
      !durationTouched &&
      inlineAddOpen &&
      !creatingReason,
    closeInlineAdd
  );

  const handleInlineCreateReason = async () => {
    if (!onCreateInterruptReason || creatingReason) return;
    const trimmed = newReasonName.trim();
    if (!trimmed) {
      setInlineError("请输入早退原因名称");
      return;
    }
    if (Array.from(trimmed).length > MAX_INTERRUPT_REASON_LEN) {
      setInlineError(`早退原因不能超过 ${MAX_INTERRUPT_REASON_LEN} 个字符`);
      return;
    }
    if (isAtReasonCap) {
      setInlineError(
        `最多保留 ${MAX_ACTIVE_INTERRUPT_REASONS} 个活跃早退原因，请先归档或删除后再添加`
      );
      return;
    }
    setCreatingReason(true);
    setInlineError(null);
    try {
      const created = await onCreateInterruptReason(trimmed);
      hapticConfirm();
      setCreatedReasons((prev) =>
        prev.some((r) => r.id === created.id) ? prev : [...prev, created]
      );
      patchForm({ selectedInterruptReasonId: created.id });
      setNewReasonName("");
      setInlineAddOpen(false);
    } catch (err) {
      setInlineError(
        err instanceof Error ? err.message : "新增早退原因失败，请重试"
      );
    } finally {
      setCreatingReason(false);
    }
  };

  const parsedDuration = useMemo(() => {
    if (!/^\d+$/.test(durationInput.trim())) return null;
    const val = Number(durationInput.trim());
    if (!Number.isInteger(val)) return null;
    return val;
  }, [durationInput]);

  const isCountUpSession = Boolean(editingSession && editingSession.plannedSec === 0);
  const hasOvertimeOrPause = Boolean(
    editingSession && (editingSession.overtimeSec > 0 || editingSession.pausedSec > 0)
  );
  const hasSpecialMetrics = Boolean(
    editingSession &&
      (isCountUpSession ||
        hasOvertimeOrPause ||
        editingSession.status === "early_ended")
  );

  const previewText = useMemo(() => {
    const startMs = parseLocalDateTimeMs(dateValue, timeValue);
    if (startMs === null) return null;

    if (mode === "edit" && editingSession && !durationTouched) {
      const effectiveStart =
        startTouched && initialStartMs !== null && startMs !== initialStartMs
          ? startMs
          : editingSession.startedAtMs;
      const delta = effectiveStart - editingSession.startedAtMs;
      const endMs = editingSession.endedAtMs + delta;
      const startDateKey = toLocalDateInputValue(effectiveStart);
      const endDateKey = toLocalDateInputValue(endMs);
      const endLabel =
        endDateKey !== startDateKey
          ? `次日 ${formatClockTime(endMs)}`
          : formatClockTime(endMs);
      return `记录时段 ${formatClockTime(effectiveStart)} – ${endLabel}（${formatCompactDuration(editingSession.actualFocusSec)}）`;
    }

    if (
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
  }, [
    mode,
    editingSession,
    dateValue,
    timeValue,
    parsedDuration,
    durationTouched,
    startTouched,
    initialStartMs,
  ]);

  const noteCharCount = Array.from(noteValue.trim()).length;
  const noteOverLimit = noteCharCount > MAX_NOTE_LENGTH;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const startedAtMs = parseLocalDateTimeMs(dateValue, timeValue);
    if (startedAtMs === null) {
      patchForm({ formError: "请选择有效的日期和开始时间。" });
      return;
    }
    if (noteOverLimit) {
      patchForm({ formError: `备注不能超过 ${MAX_NOTE_LENGTH} 个字符。` });
      return;
    }
    const trimmedNote = noteValue.trim() || null;

    if (mode === "create") {
      if (
        parsedDuration === null ||
        parsedDuration < MIN_DURATION_MIN ||
        parsedDuration > MAX_DURATION_MIN
      ) {
        patchForm({
          formError: `时长需为 ${MIN_DURATION_MIN}–${MAX_DURATION_MIN} 之间的整数分钟。`,
        });
        return;
      }
      const endedAtMs = startedAtMs + parsedDuration * 60_000;
      if (endedAtMs > now()) {
        patchForm({ formError: "补记结束时间不能晚于当前时间。" });
        return;
      }
      setSubmitting(true);
      patchForm({ formError: null });
      try {
        await props.onCreate(
          startedAtMs,
          parsedDuration,
          selectedTagId,
          trimmedNote
        );
        hapticConfirm();
        onClose();
      } catch (err) {
        patchForm({
          formError:
            err instanceof Error ? err.message : "保存补记记录失败，请重试。",
        });
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!editingSession) return;

    // Only include newDurationMin when explicitly edited so real-timer overtime/pause data
    // (including sessions longer than 120m) is never wiped. See ADR 2026-12-19-focus-record-management.
    const nextDurationMin = durationTouched ? parsedDuration : null;
    if (durationTouched) {
      if (
        nextDurationMin === null ||
        nextDurationMin < MIN_DURATION_MIN ||
        nextDurationMin > MAX_DURATION_MIN
      ) {
        patchForm({
          formError: `时长需为 ${MIN_DURATION_MIN}–${MAX_DURATION_MIN} 之间的整数分钟。`,
        });
        return;
      }
    }

    const startChanged =
      startTouched && initialStartMs !== null && startedAtMs !== initialStartMs;
    const nextStartedAtMs = startChanged ? startedAtMs : null;

    const effectiveStart = nextStartedAtMs ?? editingSession.startedAtMs;
    const projectedEnd =
      nextDurationMin !== null
        ? effectiveStart + nextDurationMin * 60_000
        : editingSession.endedAtMs + (effectiveStart - editingSession.startedAtMs);
    if ((startChanged || durationTouched) && projectedEnd > now()) {
      patchForm({ formError: "结束时间不能晚于当前时间。" });
      return;
    }

    setSubmitting(true);
    patchForm({ formError: null });
    try {
      await props.onUpdate({
        sessionId: editingSession.id,
        tagId: selectedTagId,
        note: trimmedNote,
        newStartedAtMs: nextStartedAtMs,
        newDurationMin: nextDurationMin,
        interruptReasonId:
          editingSession.status === "early_ended" && !durationTouched
            ? selectedInterruptReasonId
            : null,
      });
      hapticConfirm();
      onClose();
    } catch (err) {
      patchForm({
        formError:
          err instanceof Error ? err.message : "保存修改失败，请重试。",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CenterDialog
      open={isDialogOpen}
      onClose={onClose}
      dismissDisabled={submitting || creatingReason}
      maxHeightClassName="max-h-[86dvh]"
      title={mode === "create" ? "补记专注" : "编辑专注记录"}
      footer={
        <div
          className={`flex items-center gap-2 ${
            mode === "edit" ? "justify-between" : "justify-end"
          }`}
        >
          {mode === "edit" && editingSession && (
            <motion.button
              type="button"
              disabled={submitting || creatingReason}
              whileTap={SNAPPY_TAP}
              onClick={() => {
                hapticTap();
                props.onRequestDelete(editingSession);
              }}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-medium text-danger-fg transition-colors duration-150 hover:bg-danger-subtle disabled:opacity-50 md:h-9 md:rounded-[8px]"
            >
              <Trash2 className="h-4 w-4" strokeWidth={1.85} aria-hidden="true" />
              <span>删除</span>
            </motion.button>
          )}

          <div className="flex items-center gap-2">
            <motion.button
              type="button"
              disabled={submitting || creatingReason}
              whileTap={SNAPPY_TAP}
              onClick={() => {
                hapticTap();
                onClose();
              }}
              className="inline-flex h-10 items-center justify-center rounded-full px-4 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-50 md:h-9 md:rounded-[8px]"
            >
              取消
            </motion.button>
            <motion.button
              type="submit"
              form={formId}
              disabled={submitting || creatingReason}
              whileTap={SNAPPY_TAP}
              className="inline-flex h-10 items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover disabled:opacity-50 md:h-9 md:rounded-[8px] md:px-4"
            >
              {submitting
                ? "保存中…"
                : mode === "create"
                  ? "保存记录"
                  : "保存修改"}
            </motion.button>
          </div>
        </div>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-col gap-5 py-1"
      >
        {/* Read-only session metrics in edit mode */}
        {mode === "edit" && editingSession && hasSpecialMetrics && (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-surface-sunken px-3 py-2 text-xs text-text-secondary md:rounded-[8px]">
            {isCountUpSession && (
              <span className="font-medium text-text-secondary">正计时</span>
            )}
            {editingSession.status === "overtime" && editingSession.overtimeSec > 0 && (
              <span className="tabular-digits inline-flex items-center gap-1 rounded-full bg-flow-subtle px-2 py-0.5 font-medium text-flow-fg md:rounded-[6px]">
                <Sparkles className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                <span>心流 +{formatCompactDuration(editingSession.overtimeSec)}</span>
              </span>
            )}
            {editingSession.status === "early_ended" && (
              <span className="tabular-digits inline-flex items-center gap-1 rounded-full border border-early-border bg-early-subtle px-2 py-0.5 font-medium text-early-fg md:rounded-[6px]">
                <TimerOff
                  className="h-3 w-3 shrink-0"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span>
                  {editingSession.plannedSec > 0
                    ? `提前结束 · ${formatCompactDuration(editingSession.actualFocusSec)} / ${formatCompactDuration(editingSession.plannedSec)}`
                    : "提前结束"}
                </span>
              </span>
            )}
            {editingSession.pausedSec > 0 && (
              <span className="tabular-digits text-text-muted">
                暂停 {formatCompactDuration(editingSession.pausedSec)}
              </span>
            )}
          </div>
        )}

        {/* Date & start time */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={dateId}
              className="block text-xs font-medium text-text-secondary"
            >
              日期
            </label>
            <DatePicker
              id={dateId}
              max={todayDateStr || undefined}
              value={dateValue}
              ariaInvalid={Boolean(formError)}
              ariaDescribedBy={formError ? errorId : undefined}
              onChange={(nextDate) => {
                patchForm({
                  dateValue: nextDate,
                  startTouched: true,
                  ...(formError ? { formError: null } : {}),
                });
              }}
            />
          </div>

          <div>
            <label
              htmlFor={timeId}
              className="block text-xs font-medium text-text-secondary"
            >
              开始时间
            </label>
            <TimePicker
              id={timeId}
              value={timeValue}
              ariaInvalid={Boolean(formError)}
              ariaDescribedBy={formError ? errorId : undefined}
              onChange={(nextTime) => {
                patchForm({
                  timeValue: nextTime,
                  startTouched: true,
                  ...(formError ? { formError: null } : {}),
                });
              }}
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
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={3}
            value={durationInput}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, "").slice(0, 3);
              patchForm({
                durationInput: digits,
                durationTouched: true,
                ...(formError ? { formError: null } : {}),
              });
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                const step = e.shiftKey ? 5 : 1;
                const current = Number.parseInt(durationInput.trim(), 10);
                const base = Number.isNaN(current) ? MIN_DURATION_MIN : current;
                const next = Math.max(
                  MIN_DURATION_MIN,
                  Math.min(MAX_DURATION_MIN, base + (e.key === "ArrowUp" ? step : -step))
                );
                patchForm({
                  durationInput: String(next),
                  durationTouched: true,
                  ...(formError ? { formError: null } : {}),
                });
              }
            }}
            placeholder="1–120"
            aria-invalid={formError ? "true" : "false"}
            aria-describedby={formError ? errorId : undefined}
            className="tabular-digits mt-2 h-11 w-full rounded-md border border-border-strong bg-surface px-3.5 text-sm text-text transition-colors duration-150 focus:border-text placeholder:text-text-muted md:h-10 md:rounded-[8px]"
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
                    patchForm({
                      durationInput: String(min),
                      durationTouched: true,
                      ...(formError ? { formError: null } : {}),
                    });
                  }}
                  aria-pressed={active}
                  className={`tabular-digits inline-flex min-h-[36px] items-center justify-center rounded-full px-3 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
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

          {mode === "edit" && durationTouched && hasSpecialMetrics && (
            <p className="mt-1.5 text-xs leading-relaxed text-danger-fg">
              {isCountUpSession && !hasOvertimeOrPause
                ? "修改时长后将转为固定时长记录。"
                : isCountUpSession
                  ? "修改时长后将转为固定时长记录，原有暂停数据会被清除。"
                  : editingSession?.status === "early_ended" &&
                      (selectedInterruptReasonId !== null ||
                        editingSession.interruptReasonId !== null)
                    ? editingSession.pausedSec > 0
                      ? "修改时长后将按新时长重新记录，原有早退原因与暂停数据会被清除。"
                      : "修改时长后将按新时长重新记录，原有早退原因会被清除。"
                    : "修改时长后将按新时长重新记录，原有心流与暂停数据会被清除。"}
            </p>
          )}
        </div>

        {/* Matter selection */}
        <fieldset className="border-0 p-0">
          <legend className="text-xs font-medium text-text-secondary">
            关联事项
          </legend>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <motion.button
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={() => {
                hapticTap();
                patchForm({ selectedTagId: null });
              }}
              aria-pressed={selectedTagId === null}
              className={`inline-flex min-h-[36px] items-center rounded-full px-3 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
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
                    patchForm({ selectedTagId: tag.id });
                  }}
                  aria-pressed={active}
                  className={`inline-flex min-h-[36px] max-w-[148px] items-center gap-1.5 rounded-full px-3 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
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

            {archivedCurrentTag && (
              <motion.button
                type="button"
                title={`${archivedCurrentTag.name}（已归档）`}
                whileTap={SNAPPY_TAP}
                onClick={() => {
                  hapticTap();
                  patchForm({ selectedTagId: archivedCurrentTag.id });
                }}
                aria-pressed={selectedTagId === archivedCurrentTag.id}
                className={`inline-flex min-h-[36px] max-w-[160px] items-center gap-1.5 rounded-full px-3 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                  selectedTagId === archivedCurrentTag.id
                    ? "bg-accent font-semibold text-accent-fg"
                    : "border border-border bg-surface font-medium text-text-muted hover:text-text-secondary"
                }`}
              >
                <Archive className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="truncate">{archivedCurrentTag.name}</span>
              </motion.button>
            )}
          </div>
        </fieldset>

        {/* Interruption Reason selection (early_ended edit only) */}
        {mode === "edit" &&
          editingSession?.status === "early_ended" &&
          !durationTouched &&
          (activeInterruptReasons.length > 0 ||
            archivedCurrentReason !== null ||
            Boolean(onCreateInterruptReason)) && (
            <fieldset className="border-0 p-0">
              <div className="flex items-baseline justify-between gap-2">
                <legend className="text-xs font-medium text-text-secondary">
                  提前结束原因
                </legend>
                {onCreateInterruptReason && isAtReasonCap && (
                  <span className="text-xs text-text-muted">
                    已达 {MAX_ACTIVE_INTERRUPT_REASONS} 个上限
                  </span>
                )}
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <motion.button
                  type="button"
                  disabled={submitting || creatingReason}
                  whileTap={SNAPPY_TAP}
                  onClick={() => {
                    hapticTap();
                    patchForm({ selectedInterruptReasonId: null });
                  }}
                  aria-pressed={selectedInterruptReasonId === null}
                  className={`inline-flex min-h-[36px] items-center rounded-full px-3 text-xs transition-colors duration-150 disabled:opacity-50 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                    selectedInterruptReasonId === null
                      ? "bg-accent font-semibold text-accent-fg"
                      : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                  }`}
                >
                  未选择
                </motion.button>

                {activeInterruptReasons.map((reason) => {
                  const active = selectedInterruptReasonId === reason.id;
                  return (
                    <motion.button
                      key={reason.id}
                      type="button"
                      disabled={submitting || creatingReason}
                      title={reason.name}
                      whileTap={SNAPPY_TAP}
                      onClick={() => {
                        hapticTap();
                        patchForm({ selectedInterruptReasonId: reason.id });
                      }}
                      aria-pressed={active}
                      className={`inline-flex min-h-[36px] max-w-[160px] items-center rounded-full px-3 text-xs transition-colors duration-150 disabled:opacity-50 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                        active
                          ? "bg-accent font-semibold text-accent-fg"
                          : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                      }`}
                    >
                      <span className="truncate">{reason.name}</span>
                    </motion.button>
                  );
                })}

                {archivedCurrentReason && (
                  <motion.button
                    type="button"
                    disabled={submitting || creatingReason}
                    title={`${archivedCurrentReason.name}（已归档）`}
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap();
                      patchForm({
                        selectedInterruptReasonId: archivedCurrentReason.id,
                      });
                    }}
                    aria-pressed={
                      selectedInterruptReasonId === archivedCurrentReason.id
                    }
                    className={`inline-flex min-h-[36px] max-w-[168px] items-center gap-1.5 rounded-full px-3 text-xs transition-colors duration-150 disabled:opacity-50 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                      selectedInterruptReasonId === archivedCurrentReason.id
                        ? "bg-accent font-semibold text-accent-fg"
                        : "border border-border bg-surface font-medium text-text-muted hover:text-text-secondary"
                    }`}
                  >
                    <Archive
                      className="h-3 w-3 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {archivedCurrentReason.name}
                    </span>
                  </motion.button>
                )}

                {onCreateInterruptReason && !isAtReasonCap && !inlineAddOpen && (
                  <motion.button
                    type="button"
                    disabled={submitting || creatingReason}
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap();
                      setInlineError(null);
                      setInlineAddOpen(true);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-dashed border-border-strong bg-surface-raised px-3 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-50 md:min-h-[30px] md:rounded-[6px] md:px-2.5"
                  >
                    <Plus
                      className="h-3.5 w-3.5"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    <span>新增原因</span>
                  </motion.button>
                )}
              </div>

              {onCreateInterruptReason && inlineAddOpen && (
                <div className="mt-3 flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <label htmlFor={newReasonInputId} className="sr-only">
                      新早退原因名称
                    </label>
                    <input
                      id={newReasonInputId}
                      type="text"
                      autoFocus
                      disabled={creatingReason}
                      value={newReasonName}
                      maxLength={MAX_INTERRUPT_REASON_LEN}
                      onChange={(e) => {
                        setNewReasonName(e.target.value);
                        if (inlineError) setInlineError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.stopPropagation();
                          void handleInlineCreateReason();
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          e.nativeEvent.stopPropagation();
                          closeInlineAdd();
                        }
                      }}
                      placeholder={`输入原因（最多 ${MAX_INTERRUPT_REASON_LEN} 字）`}
                      aria-invalid={inlineError ? "true" : "false"}
                      aria-describedby={inlineError ? inlineErrorId : undefined}
                      className={`h-11 min-w-0 flex-1 rounded-md border bg-surface px-3 text-sm text-text transition-colors duration-150 placeholder:text-text-muted md:h-9 md:rounded-[8px] ${
                        inlineError
                          ? "border-danger-border"
                          : "border-border-strong focus:border-text"
                      }`}
                      style={{ boxShadow: "var(--shadow-inset)" }}
                    />
                    <motion.button
                      type="button"
                      disabled={creatingReason || !newReasonName.trim()}
                      whileTap={SNAPPY_TAP}
                      onClick={() => void handleInlineCreateReason()}
                      className="inline-flex h-11 shrink-0 items-center justify-center rounded-full bg-accent px-4 text-xs font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover disabled:opacity-50 md:h-9 md:rounded-[8px] md:px-3.5"
                    >
                      {creatingReason ? "添加中…" : "添加"}
                    </motion.button>
                    <motion.button
                      type="button"
                      disabled={creatingReason}
                      whileTap={SNAPPY_TAP}
                      onClick={() => {
                        hapticTap();
                        closeInlineAdd();
                      }}
                      className="inline-flex h-11 shrink-0 items-center justify-center rounded-full px-2.5 text-xs font-medium text-text-secondary transition-colors duration-150 hover:text-text md:h-9 md:rounded-[8px]"
                    >
                      取消
                    </motion.button>
                  </div>
                  {inlineError && (
                    <p
                      id={inlineErrorId}
                      role="alert"
                      className="text-xs font-medium text-danger-fg"
                    >
                      {inlineError}
                    </p>
                  )}
                </div>
              )}
            </fieldset>
          )}

        {/* Optional Note */}
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor={noteId}
              className="text-xs font-medium text-text-secondary"
            >
              备注
            </label>
            <span
              className={`tabular-digits text-xs ${
                noteOverLimit ? "font-medium text-danger-fg" : "text-text-muted"
              }`}
            >
              {noteCharCount}/{MAX_NOTE_LENGTH}
            </span>
          </div>
          <textarea
            id={noteId}
            rows={3}
            value={noteValue}
            onChange={(e) => {
              patchForm({
                noteValue: e.target.value,
                ...(formError ? { formError: null } : {}),
              });
            }}
            placeholder="记下这段专注的产出或想法…"
            aria-invalid={noteOverLimit || formError ? "true" : "false"}
            aria-describedby={formError ? errorId : undefined}
            className={`mt-2 w-full resize-none rounded-md border bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-text transition-colors duration-150 placeholder:text-text-muted md:rounded-[8px] ${
              noteOverLimit
                ? "border-danger-border"
                : "border-border-strong focus:border-text"
            }`}
            style={{ boxShadow: "var(--shadow-inset)" }}
          />
        </div>

        {formError && (
          <div
            id={errorId}
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-subtle px-3 py-2.5 text-xs font-medium leading-relaxed text-danger-fg md:rounded-[8px]"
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
