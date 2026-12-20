import { useEffect, useId, useMemo, useState } from "react";
import { motion } from "motion/react";
import { Plus } from "lucide-react";
import { BottomSheet } from "./BottomSheet";
import { formatDurationZh } from "../lib/format";
import { hapticConfirm, hapticHeavy, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import {
  MAX_ACTIVE_INTERRUPT_REASONS,
  MAX_INTERRUPT_REASON_LEN,
  MAX_NOTE_LENGTH,
  type InterruptReason,
} from "../types/focus";

export interface FinishConfirmPayload {
  interruptReasonId: string | null;
  note: string | null;
}

interface FinishConfirmSheetProps {
  open: boolean;
  elapsedFocusSec: number;
  busy: boolean;
  interruptReasons?: InterruptReason[];
  onCreateInterruptReason?: (name: string) => Promise<InterruptReason>;
  onConfirm: (payload?: FinishConfirmPayload) => void;
  onCancel: () => void;
}

export function FinishConfirmSheet({
  open,
  elapsedFocusSec,
  busy,
  interruptReasons = [],
  onCreateInterruptReason,
  onConfirm,
  onCancel,
}: FinishConfirmSheetProps) {
  const isShortDiscard = elapsedFocusSec < 60;
  const activeReasons = useMemo(
    () => interruptReasons.filter((r) => r.archivedAtMs === null),
    [interruptReasons]
  );

  const [selectedReasonId, setSelectedReasonId] = useState<string | null>(null);
  const [noteValue, setNoteValue] = useState("");
  const [inlineAddOpen, setInlineAddOpen] = useState(false);
  const [newReasonName, setNewReasonName] = useState("");
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [creatingReason, setCreatingReason] = useState(false);

  const newReasonInputId = useId();
  const inlineErrorId = useId();
  const noteInputId = useId();
  const noteErrorId = useId();

  useEffect(() => {
    if (!open) return;
    setSelectedReasonId(null);
    setNoteValue("");
    setInlineAddOpen(false);
    setNewReasonName("");
    setInlineError(null);
    setCreatingReason(false);
  }, [open]);

  const noteCharCount = Array.from(noteValue.trim()).length;
  const noteOverLimit = !isShortDiscard && noteCharCount > MAX_NOTE_LENGTH;
  const isAtReasonCap = activeReasons.length >= MAX_ACTIVE_INTERRUPT_REASONS;

  const handleInlineCreate = async () => {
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
      setSelectedReasonId(created.id);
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

  const footer = (
    <div className="grid grid-cols-2 gap-3">
      <motion.button
        type="button"
        disabled={busy || creatingReason}
        whileTap={SNAPPY_TAP}
        onClick={() => {
          hapticTap();
          onCancel();
        }}
        className="inline-flex min-h-[48px] items-center justify-center rounded-full border border-border-strong bg-surface-raised px-5 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-50 md:min-h-[38px] md:rounded-[8px]"
      >
        继续专注
      </motion.button>
      <motion.button
        type="button"
        disabled={busy || creatingReason || noteOverLimit}
        whileTap={SNAPPY_TAP}
        onClick={() => {
          if (isShortDiscard) {
            hapticHeavy();
            onConfirm();
          } else {
            hapticConfirm();
            onConfirm({
              interruptReasonId: selectedReasonId,
              note: noteValue.trim() || null,
            });
          }
        }}
        className={`inline-flex min-h-[48px] items-center justify-center rounded-full px-5 text-sm font-semibold transition-colors duration-150 disabled:opacity-50 ${
          isShortDiscard
            ? "bg-danger-cta text-danger-cta-fg"
            : "bg-accent text-accent-fg hover:bg-accent-hover"
        }`}
      >
        {isShortDiscard ? "放弃本次" : "结束并保存"}
      </motion.button>
    </div>
  );

  return (
    <BottomSheet
      open={open}
      onClose={onCancel}
      dismissDisabled={busy || creatingReason}
      ariaLabelledBy="finish-confirm-title"
      footer={footer}
    >
      <div className="pt-1 pb-2">
        <h2
          id="finish-confirm-title"
          className="text-lg font-semibold text-text"
        >
          {isShortDiscard ? "放弃本次专注？" : "提前结束本次专注？"}
        </h2>
        <p className="mt-2 text-sm text-text-secondary">
          {isShortDiscard
            ? `当前仅专注 ${Math.max(1, elapsedFocusSec)} 秒，不足 1 分钟将直接放弃，不会计入历史记录。`
            : `当前已专注 ${formatDurationZh(elapsedFocusSec)}，提前结束仍会为你保存这段记录。`}
        </p>

        {!isShortDiscard && (
          <div className="mt-5 flex flex-col gap-4">
            <fieldset className="border-0 p-0">
              <div className="flex items-baseline justify-between gap-2">
                <legend className="text-xs font-medium text-text-secondary">
                  提前结束原因（选填）
                </legend>
                {isAtReasonCap && (
                  <span className="text-xs text-text-muted">
                    已达 {MAX_ACTIVE_INTERRUPT_REASONS} 个上限
                  </span>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {activeReasons.map((reason) => {
                  const selected = selectedReasonId === reason.id;
                  return (
                    <motion.button
                      key={reason.id}
                      type="button"
                      disabled={busy || creatingReason}
                      aria-pressed={selected}
                      title={reason.name}
                      whileTap={SNAPPY_TAP}
                      onClick={() => {
                        hapticTap();
                        setSelectedReasonId((prev) =>
                          prev === reason.id ? null : reason.id
                        );
                      }}
                      className={`inline-flex min-h-[36px] max-w-full items-center rounded-full px-3 text-xs transition-colors duration-150 disabled:opacity-50 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                        selected
                          ? "bg-accent font-semibold text-accent-fg"
                          : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                      }`}
                    >
                      <span className="truncate">{reason.name}</span>
                    </motion.button>
                  );
                })}

                {onCreateInterruptReason && !isAtReasonCap && !inlineAddOpen && (
                  <motion.button
                    type="button"
                    disabled={busy || creatingReason}
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap();
                      setInlineError(null);
                      setInlineAddOpen(true);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-dashed border-border-strong bg-surface-raised px-3 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-50 md:min-h-[30px] md:rounded-[6px] md:px-2.5"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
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
                          void handleInlineCreate();
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          setInlineAddOpen(false);
                          setNewReasonName("");
                          setInlineError(null);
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
                      onClick={() => void handleInlineCreate()}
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
                        setInlineAddOpen(false);
                        setNewReasonName("");
                        setInlineError(null);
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

            <div>
              <div className="flex items-baseline justify-between gap-2">
                <label
                  htmlFor={noteInputId}
                  className="text-xs font-medium text-text-secondary"
                >
                  补充说明（选填）
                </label>
                {noteCharCount > 160 && (
                  <span
                    className={`tabular-digits text-xs ${
                      noteOverLimit ? "font-medium text-danger-fg" : "text-text-muted"
                    }`}
                  >
                    {noteCharCount}/{MAX_NOTE_LENGTH}
                  </span>
                )}
              </div>
              <input
                id={noteInputId}
                type="text"
                disabled={busy}
                value={noteValue}
                onChange={(e) => setNoteValue(e.target.value)}
                placeholder="补充说明（选填）"
                aria-invalid={noteOverLimit ? "true" : "false"}
                aria-describedby={noteOverLimit ? noteErrorId : undefined}
                className={`mt-2 h-11 w-full rounded-md border bg-surface px-3.5 text-sm text-text transition-colors duration-150 placeholder:text-text-muted md:h-9 md:rounded-[8px] ${
                  noteOverLimit
                    ? "border-danger-border"
                    : "border-border-strong focus:border-text"
                }`}
                style={{ boxShadow: "var(--shadow-inset)" }}
              />
              {noteOverLimit && (
                <p
                  id={noteErrorId}
                  role="alert"
                  className="mt-1.5 text-xs font-medium text-danger-fg"
                >
                  备注不能超过 {MAX_NOTE_LENGTH} 个字符。
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
