import { useEffect, useId, useState } from "react";
import { motion } from "motion/react";
import { Archive, Search } from "lucide-react";
import { CenterDialog } from "./CenterDialog";
import { MonthPicker } from "./MonthPicker";
import { toLocalMonthInputValue } from "../lib/format";
import { hapticConfirm, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import {
  UNSPECIFIED_INTERRUPT_REASON_ID,
  type HistoryCustomDateRange,
  type HistoryDatePreset,
  type InterruptReason,
  type SessionStatusFilter,
} from "../types/focus";

export interface HistoryFilterState {
  datePreset: HistoryDatePreset;
  monthValue: string;
  customRange: HistoryCustomDateRange | null;
  statusFilter: SessionStatusFilter;
  interruptReasonId: string | null;
  search: string;
}

export function createDefaultHistoryFilters(
  nowMs: number = Date.now()
): HistoryFilterState {
  return {
    datePreset: "all",
    monthValue: toLocalMonthInputValue(nowMs),
    customRange: null,
    statusFilter: "all",
    interruptReasonId: null,
    search: "",
  };
}

export function hasActiveHistoryFilters(filters: HistoryFilterState): boolean {
  return (
    filters.datePreset !== "all" ||
    filters.customRange !== null ||
    filters.statusFilter !== "all" ||
    filters.interruptReasonId !== null ||
    filters.search.trim().length > 0
  );
}

const DATE_PRESETS: readonly { value: HistoryDatePreset; label: string }[] = [
  { value: "all", label: "全部时间" },
  { value: "today", label: "今天" },
  { value: "last_7d", label: "近 7 天" },
  { value: "last_30d", label: "近 30 天" },
  { value: "month", label: "指定月份" },
];

const STATUS_OPTIONS: readonly { value: SessionStatusFilter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "completed", label: "已完成" },
  { value: "overtime", label: "含心流" },
  { value: "early_ended", label: "提前结束" },
];

interface HistoryFilterDialogProps {
  open: boolean;
  value: HistoryFilterState;
  interruptReasons?: InterruptReason[];
  usedInterruptReasonIds?: string[];
  now?: () => number;
  onApply: (next: HistoryFilterState) => void;
  onClose: () => void;
}

export function HistoryFilterDialog({
  open,
  value,
  interruptReasons = [],
  usedInterruptReasonIds = [],
  now = () => Date.now(),
  onApply,
  onClose,
}: HistoryFilterDialogProps) {
  const [draft, setDraft] = useState<HistoryFilterState>(value);
  const [maxMonth, setMaxMonth] = useState("");
  const formId = useId();
  const monthId = useId();
  const searchId = useId();

  const activeReasons = interruptReasons.filter((r) => r.archivedAtMs === null);
  const usedReasonSet = new Set(usedInterruptReasonIds);
  const archivedFilterReasons = interruptReasons.filter(
    (r) => r.archivedAtMs !== null && usedReasonSet.has(r.id)
  );
  const showReasonFilter =
    (draft.statusFilter === "all" || draft.statusFilter === "early_ended") &&
    (activeReasons.length > 0 ||
      archivedFilterReasons.length > 0 ||
      draft.statusFilter === "early_ended");

  useEffect(() => {
    if (!open) return;
    setDraft(value);
    setMaxMonth(toLocalMonthInputValue(now()));
    // Re-sync draft only when opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    hapticConfirm();
    onApply({
      ...draft,
      search: draft.search.trim(),
    });
    onClose();
  };

  return (
    <CenterDialog
      open={open}
      onClose={onClose}
      title="筛选记录"
      footer={
        <div className="flex items-center justify-between gap-2">
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={() => {
              hapticTap();
              setDraft(createDefaultHistoryFilters(now()));
            }}
            className="inline-flex h-10 items-center justify-center rounded-full px-3 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text md:h-9 md:rounded-[8px]"
          >
            重置
          </motion.button>
          <div className="flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={() => {
                hapticTap();
                onClose();
              }}
              className="inline-flex h-10 items-center justify-center rounded-full px-4 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text md:h-9 md:rounded-[8px]"
            >
              取消
            </motion.button>
            <motion.button
              type="submit"
              form={formId}
              whileTap={SNAPPY_TAP}
              className="inline-flex h-10 items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover md:h-9 md:rounded-[8px] md:px-4"
            >
              应用筛选
            </motion.button>
          </div>
        </div>
      }
    >
      <form
        id={formId}
        onSubmit={handleSubmit}
        className="flex flex-col gap-5 py-1"
      >
        {/* Date presets */}
        <fieldset className="border-0 p-0">
          <legend className="text-xs font-medium text-text-secondary">
            时间范围
          </legend>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {DATE_PRESETS.map((opt) => {
              const active =
                draft.customRange === null && draft.datePreset === opt.value;
              return (
                <motion.button
                  key={opt.value}
                  type="button"
                  whileTap={SNAPPY_TAP}
                  aria-pressed={active}
                  onClick={() => {
                    hapticTap();
                    setDraft((prev) => ({
                      ...prev,
                      datePreset: opt.value,
                      customRange: null,
                      monthValue:
                        opt.value === "month" && !prev.monthValue
                          ? toLocalMonthInputValue(now())
                          : prev.monthValue,
                    }));
                  }}
                  className={`inline-flex min-h-[36px] items-center rounded-full px-3 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                    active
                      ? "bg-accent font-semibold text-accent-fg"
                      : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                  }`}
                >
                  {opt.label}
                </motion.button>
              );
            })}
          </div>

          {draft.customRange !== null && (
            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-md border border-border bg-surface-sunken px-3 py-2 text-xs">
              <span className="truncate font-medium text-text">
                已限定区间：{draft.customRange.label}
              </span>
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  setDraft((prev) => ({ ...prev, customRange: null }));
                }}
                className="shrink-0 font-semibold text-text-secondary transition-colors duration-150 hover:text-text"
              >
                清除区间
              </button>
            </div>
          )}

          {draft.datePreset === "month" && (
            <div className="mt-3">
              <label
                htmlFor={monthId}
                className="block text-xs font-medium text-text-muted"
              >
                选择月份
              </label>
              <MonthPicker
                id={monthId}
                variant="field"
                ariaLabel="选择月份"
                max={maxMonth || undefined}
                value={draft.monthValue}
                onChange={(nextMonth) =>
                  setDraft((prev) => ({ ...prev, monthValue: nextMonth }))
                }
              />
            </div>
          )}
        </fieldset>

        {/* Status filter */}
        <fieldset className="border-0 p-0">
          <legend className="text-xs font-medium text-text-secondary">
            记录状态
          </legend>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {STATUS_OPTIONS.map((opt) => {
              const active = draft.statusFilter === opt.value;
              return (
                <motion.button
                  key={opt.value}
                  type="button"
                  whileTap={SNAPPY_TAP}
                  aria-pressed={active}
                  onClick={() => {
                    hapticTap();
                    setDraft((prev) => ({
                      ...prev,
                      statusFilter: opt.value,
                      interruptReasonId:
                        opt.value === "completed" || opt.value === "overtime"
                          ? null
                          : prev.interruptReasonId,
                    }));
                  }}
                  className={`inline-flex min-h-[36px] items-center rounded-full px-3 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                    active
                      ? "bg-accent font-semibold text-accent-fg"
                      : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                  }`}
                >
                  {opt.label}
                </motion.button>
              );
            })}
          </div>
        </fieldset>

        {/* Interruption Reason filter */}
        {showReasonFilter && (
          <fieldset className="border-0 p-0">
            <legend className="text-xs font-medium text-text-secondary">
              早退原因
            </legend>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <motion.button
                type="button"
                whileTap={SNAPPY_TAP}
                aria-pressed={draft.interruptReasonId === null}
                onClick={() => {
                  hapticTap();
                  setDraft((prev) => ({ ...prev, interruptReasonId: null }));
                }}
                className={`inline-flex min-h-[36px] items-center rounded-full px-3 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                  draft.interruptReasonId === null
                    ? "bg-accent font-semibold text-accent-fg"
                    : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                }`}
              >
                全部
              </motion.button>

              <motion.button
                type="button"
                whileTap={SNAPPY_TAP}
                aria-pressed={
                  draft.interruptReasonId === UNSPECIFIED_INTERRUPT_REASON_ID
                }
                onClick={() => {
                  hapticTap();
                  setDraft((prev) => ({
                    ...prev,
                    statusFilter: "early_ended",
                    interruptReasonId: UNSPECIFIED_INTERRUPT_REASON_ID,
                  }));
                }}
                className={`inline-flex min-h-[36px] items-center rounded-full px-3 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                  draft.interruptReasonId === UNSPECIFIED_INTERRUPT_REASON_ID
                    ? "bg-accent font-semibold text-accent-fg"
                    : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                }`}
              >
                未记录原因
              </motion.button>

              {activeReasons.map((reason) => {
                const active = draft.interruptReasonId === reason.id;
                return (
                  <motion.button
                    key={reason.id}
                    type="button"
                    title={reason.name}
                    whileTap={SNAPPY_TAP}
                    aria-pressed={active}
                    onClick={() => {
                      hapticTap();
                      setDraft((prev) => ({
                        ...prev,
                        statusFilter: "early_ended",
                        interruptReasonId: reason.id,
                      }));
                    }}
                    className={`inline-flex min-h-[36px] max-w-[160px] items-center rounded-full px-3 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                      active
                        ? "bg-accent font-semibold text-accent-fg"
                        : "bg-surface-sunken font-medium text-text-secondary hover:text-text"
                    }`}
                  >
                    <span className="truncate">{reason.name}</span>
                  </motion.button>
                );
              })}

              {archivedFilterReasons.map((reason) => {
                const active = draft.interruptReasonId === reason.id;
                return (
                  <motion.button
                    key={reason.id}
                    type="button"
                    title={`${reason.name}（已归档）`}
                    whileTap={SNAPPY_TAP}
                    aria-pressed={active}
                    onClick={() => {
                      hapticTap();
                      setDraft((prev) => ({
                        ...prev,
                        statusFilter: "early_ended",
                        interruptReasonId: reason.id,
                      }));
                    }}
                    className={`inline-flex min-h-[36px] max-w-[168px] items-center gap-1.5 rounded-full px-3 text-xs transition-colors duration-150 md:min-h-[30px] md:rounded-[6px] md:px-2.5 ${
                      active
                        ? "bg-accent font-semibold text-accent-fg"
                        : "border border-border bg-surface font-medium text-text-muted hover:text-text-secondary"
                    }`}
                  >
                    <Archive
                      className="h-3 w-3 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="truncate">{reason.name}</span>
                  </motion.button>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* Note keyword search */}
        <div>
          <label
            htmlFor={searchId}
            className="block text-xs font-medium text-text-secondary"
          >
            备注关键词
          </label>
          <div className="relative mt-2">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <input
              id={searchId}
              type="text"
              inputMode="search"
              value={draft.search}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, search: e.target.value }))
              }
              placeholder="输入关键词搜索备注…"
              className="h-11 w-full rounded-md border border-border-strong bg-surface pl-9 pr-3.5 text-sm text-text transition-colors duration-150 focus:border-text placeholder:text-text-muted md:h-10 md:rounded-[8px]"
              style={{ boxShadow: "var(--shadow-inset)" }}
            />
          </div>
        </div>
      </form>
    </CenterDialog>
  );
}
