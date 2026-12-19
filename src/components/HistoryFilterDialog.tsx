import { useEffect, useId, useState } from "react";
import { motion } from "motion/react";
import { Search } from "lucide-react";
import { CenterDialog } from "./CenterDialog";
import { toLocalMonthInputValue } from "../lib/format";
import { hapticConfirm, hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import type { HistoryDatePreset, SessionStatusFilter } from "../types/focus";

export interface HistoryFilterState {
  datePreset: HistoryDatePreset;
  monthValue: string;
  statusFilter: SessionStatusFilter;
  search: string;
}

export function createDefaultHistoryFilters(
  nowMs: number = Date.now()
): HistoryFilterState {
  return {
    datePreset: "all",
    monthValue: toLocalMonthInputValue(nowMs),
    statusFilter: "all",
    search: "",
  };
}

export function hasActiveHistoryFilters(filters: HistoryFilterState): boolean {
  return (
    filters.datePreset !== "all" ||
    filters.statusFilter !== "all" ||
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
  now?: () => number;
  onApply: (next: HistoryFilterState) => void;
  onClose: () => void;
}

export function HistoryFilterDialog({
  open,
  value,
  now = () => Date.now(),
  onApply,
  onClose,
}: HistoryFilterDialogProps) {
  const [draft, setDraft] = useState<HistoryFilterState>(value);
  const [maxMonth, setMaxMonth] = useState("");
  const formId = useId();
  const monthId = useId();
  const searchId = useId();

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
            className="inline-flex h-10 items-center justify-center rounded-full px-3 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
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
              className="inline-flex h-10 items-center justify-center rounded-full px-4 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
            >
              取消
            </motion.button>
            <motion.button
              type="submit"
              form={formId}
              whileTap={SNAPPY_TAP}
              className="inline-flex h-10 items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover"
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
              const active = draft.datePreset === opt.value;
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
                      monthValue:
                        opt.value === "month" && !prev.monthValue
                          ? toLocalMonthInputValue(now())
                          : prev.monthValue,
                    }));
                  }}
                  className={`inline-flex min-h-[36px] items-center rounded-full px-3 text-xs transition-colors duration-150 ${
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

          {draft.datePreset === "month" && (
            <div className="mt-3">
              <label
                htmlFor={monthId}
                className="block text-xs font-medium text-text-muted"
              >
                选择月份
              </label>
              <input
                id={monthId}
                type="month"
                max={maxMonth || undefined}
                value={draft.monthValue}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, monthValue: e.target.value }))
                }
                className="tabular-digits mt-1.5 h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-sm text-text transition-colors duration-150 focus:border-text"
                style={{ boxShadow: "var(--shadow-inset)" }}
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
                    setDraft((prev) => ({ ...prev, statusFilter: opt.value }));
                  }}
                  className={`inline-flex min-h-[36px] items-center rounded-full px-3 text-xs transition-colors duration-150 ${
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
              type="search"
              value={draft.search}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, search: e.target.value }))
              }
              placeholder="输入关键词搜索备注…"
              className="h-11 w-full rounded-md border border-border-strong bg-surface pl-9 pr-3.5 text-sm text-text transition-colors duration-150 focus:border-text placeholder:text-text-muted"
              style={{ boxShadow: "var(--shadow-inset)" }}
            />
          </div>
        </div>
      </form>
    </CenterDialog>
  );
}
