import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { hapticTap } from "../lib/haptics";
import { FloatingPopover } from "./FloatingPopover";

export interface MonthPickerProps {
  id?: string;
  value: string; // YYYY-MM
  max?: string; // YYYY-MM
  ariaLabel?: string;
  variant?: "inline" | "field";
  align?: "start" | "end";
  onChange: (value: string) => void;
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function parseYearMonth(raw: string): { year: number; month: number } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

function formatYearMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function formatDisplayMonth(raw: string): string {
  const parsed = parseYearMonth(raw);
  if (!parsed) return "选择月份";
  return `${parsed.year}年${parsed.month}月`;
}

export function MonthPicker({
  id,
  value,
  max,
  ariaLabel = "选择筛选月份",
  variant = "field",
  align = "start",
  onChange,
}: MonthPickerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const nowParts = useMemo(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  }, []);

  const parsedValue = useMemo(() => parseYearMonth(value), [value]);
  const parsedMax = useMemo(() => (max ? parseYearMonth(max) : null), [max]);

  const [viewYear, setViewYear] = useState(
    () => parsedValue?.year ?? parsedMax?.year ?? nowParts.year
  );

  useEffect(() => {
    if (open) {
      setViewYear(parsedValue?.year ?? parsedMax?.year ?? nowParts.year);
    }
  }, [nowParts.year, open, parsedMax?.year, parsedValue?.year]);

  const close = useCallback(() => setOpen(false), []);

  const isDisabledMonth = (year: number, month: number): boolean => {
    if (!parsedMax) return false;
    return (
      year > parsedMax.year ||
      (year === parsedMax.year && month > parsedMax.month)
    );
  };

  const canGoNextYear = !parsedMax || viewYear < parsedMax.year;
  const canGoPrevYear = viewYear > 2000;

  const currentMonthValue = formatYearMonth(nowParts.year, nowParts.month);
  const isCurrentMonthDisabled = isDisabledMonth(nowParts.year, nowParts.month);

  const selectMonth = (year: number, month: number) => {
    if (isDisabledMonth(year, month)) return;
    hapticTap();
    onChange(formatYearMonth(year, month));
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const triggerClasses =
    variant === "inline"
      ? "tabular-digits inline-flex h-7 shrink-0 items-center gap-1.5 border-b border-border-strong bg-transparent px-1 text-xs font-medium text-text transition-colors duration-150 hover:border-text"
      : "tabular-digits mt-1.5 flex h-11 w-full items-center justify-between gap-2 rounded-md border border-border-strong bg-surface px-3 text-sm text-text transition-colors duration-150 hover:border-text-muted md:h-10 md:rounded-[8px]";

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-value={value}
        onClick={() => {
          hapticTap();
          setOpen((prev) => !prev);
        }}
        className={triggerClasses}
        style={
          variant === "field" ? { boxShadow: "var(--shadow-inset)" } : undefined
        }
      >
        <span>{formatDisplayMonth(value)}</span>
        <Calendar
          className="h-3.5 w-3.5 shrink-0 text-text-muted"
          strokeWidth={1.85}
          aria-hidden="true"
        />
      </button>

      <FloatingPopover
        open={open}
        anchorRef={triggerRef}
        onClose={close}
        align={align}
        minWidth={244}
        role="dialog"
        ariaLabel={ariaLabel}
        className="p-3"
      >
        <div className="flex items-center justify-between gap-2 pb-2.5">
          <button
            type="button"
            disabled={!canGoPrevYear}
            aria-label="上一年"
            onClick={() => {
              hapticTap();
              setViewYear((y) => Math.max(2000, y - 1));
            }}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={2} />
          </button>
          <span className="tabular-digits text-xs font-semibold text-text">
            {viewYear} 年
          </span>
          <button
            type="button"
            disabled={!canGoNextYear}
            aria-label="下一年"
            onClick={() => {
              hapticTap();
              setViewYear((y) => y + 1);
            }}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {MONTHS.map((m) => {
            const disabled = isDisabledMonth(viewYear, m);
            const selected =
              parsedValue?.year === viewYear && parsedValue?.month === m;
            const isThisMonth =
              nowParts.year === viewYear && nowParts.month === m;

            return (
              <button
                key={m}
                type="button"
                disabled={disabled}
                aria-pressed={selected}
                aria-label={`${viewYear}年${m}月`}
                onClick={() => selectMonth(viewYear, m)}
                className={`tabular-digits inline-flex h-9 items-center justify-center rounded-[6px] text-xs transition-colors duration-100 ${
                  selected
                    ? "bg-accent font-semibold text-accent-fg"
                    : disabled
                      ? "cursor-not-allowed text-[var(--disabled-fg)]"
                      : isThisMonth
                        ? "border border-border-strong font-semibold text-text hover:bg-accent-subtle"
                        : "font-medium text-text-secondary hover:bg-accent-subtle hover:text-text"
                }`}
              >
                {m}月
              </button>
            );
          })}
        </div>

        {!isCurrentMonthDisabled && value !== currentMonthValue && (
          <div className="mt-2.5 flex justify-end border-t border-border pt-2">
            <button
              type="button"
              onClick={() => selectMonth(nowParts.year, nowParts.month)}
              className="inline-flex h-7 items-center rounded-[6px] px-2 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
            >
              回到本月
            </button>
          </div>
        )}
      </FloatingPopover>
    </>
  );
}
