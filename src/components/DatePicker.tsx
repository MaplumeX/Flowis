import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { hapticTap } from "../lib/haptics";
import { FloatingPopover } from "./FloatingPopover";

export interface DatePickerProps {
  id?: string;
  value: string; // YYYY-MM-DD
  max?: string; // YYYY-MM-DD
  ariaLabel?: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  onChange: (value: string) => void;
}

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

function parseDateStr(raw: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function toDateStr(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

interface CalendarCell {
  dateStr: string;
  day: number;
  inCurrentMonth: boolean;
}

function buildCalendarGrid(year: number, month: number): CalendarCell[] {
  const firstDay = new Date(year, month - 1, 1);
  // Monday = 0 ... Sunday = 6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  const prevMonthDate = new Date(year, month - 1, 0);
  const prevYear = prevMonthDate.getFullYear();
  const prevMonth = prevMonthDate.getMonth() + 1;
  const daysInPrevMonth = prevMonthDate.getDate();

  const cells: CalendarCell[] = [];
  for (let i = startOffset - 1; i >= 0; i--) {
    const d = daysInPrevMonth - i;
    cells.push({
      dateStr: toDateStr(prevYear, prevMonth, d),
      day: d,
      inCurrentMonth: false,
    });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      dateStr: toDateStr(year, month, d),
      day: d,
      inCurrentMonth: true,
    });
  }
  const nextMonthStart = new Date(year, month, 1);
  const nextYear = nextMonthStart.getFullYear();
  const nextMonth = nextMonthStart.getMonth() + 1;
  let nextDay = 1;
  while (cells.length < 42) {
    cells.push({
      dateStr: toDateStr(nextYear, nextMonth, nextDay),
      day: nextDay,
      inCurrentMonth: false,
    });
    nextDay++;
  }
  return cells;
}

export function DatePicker({
  id,
  value,
  max,
  ariaLabel,
  ariaInvalid = false,
  ariaDescribedBy,
  onChange,
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const parsedValue = useMemo(() => parseDateStr(value), [value]);
  const parsedMax = useMemo(() => (max ? parseDateStr(max) : null), [max]);

  const todayStr = useMemo(() => {
    if (max && parsedMax) return max;
    const d = new Date();
    return toDateStr(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }, [max, parsedMax]);

  const yesterdayStr = useMemo(() => {
    const base = parseDateStr(todayStr);
    if (!base) return "";
    const d = new Date(base.year, base.month - 1, base.day - 1);
    return toDateStr(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }, [todayStr]);

  const [viewYear, setViewYear] = useState(
    () => parsedValue?.year ?? parsedMax?.year ?? new Date().getFullYear()
  );
  const [viewMonth, setViewMonth] = useState(
    () => parsedValue?.month ?? parsedMax?.month ?? new Date().getMonth() + 1
  );

  useEffect(() => {
    if (open) {
      const target = parsedValue ?? parsedMax;
      if (target) {
        setViewYear(target.year);
        setViewMonth(target.month);
      }
    }
  }, [open, parsedMax, parsedValue]);

  const close = useCallback(() => setOpen(false), []);

  const cells = useMemo(
    () => buildCalendarGrid(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const canGoNextMonth = useMemo(() => {
    if (!parsedMax) return true;
    return (
      viewYear < parsedMax.year ||
      (viewYear === parsedMax.year && viewMonth < parsedMax.month)
    );
  }, [parsedMax, viewMonth, viewYear]);

  const stepMonth = (delta: -1 | 1) => {
    hapticTap();
    const next = new Date(viewYear, viewMonth - 1 + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth() + 1);
  };

  const handleSelectDate = (dateStr: string) => {
    if (max && dateStr > max) return;
    hapticTap();
    onChange(dateStr);
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={ariaInvalid ? "true" : "false"}
        aria-describedby={ariaDescribedBy}
        data-value={value}
        onClick={() => {
          hapticTap();
          setOpen((prev) => !prev);
        }}
        className={`tabular-digits mt-2 flex h-11 w-full items-center justify-between gap-2 rounded-md border bg-surface px-3 text-sm text-text transition-colors duration-150 md:h-10 md:rounded-[8px] ${
          open
            ? "border-text"
            : ariaInvalid
              ? "border-danger-border"
              : "border-border-strong hover:border-text-muted"
        }`}
        style={{ boxShadow: "var(--shadow-inset)" }}
      >
        <span className="truncate">{value || "选择日期"}</span>
        <Calendar
          className="h-4 w-4 shrink-0 text-text-muted"
          strokeWidth={1.85}
          aria-hidden="true"
        />
      </button>

      <FloatingPopover
        open={open}
        anchorRef={triggerRef}
        onClose={close}
        align="start"
        minWidth={276}
        role="dialog"
        ariaLabel="选择日期"
        className="p-3"
      >
        <div className="flex items-center justify-between gap-2 pb-2.5">
          <button
            type="button"
            aria-label="上个月"
            onClick={() => stepMonth(-1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={2} />
          </button>
          <span className="tabular-digits text-xs font-semibold text-text">
            {viewYear} 年 {viewMonth} 月
          </span>
          <button
            type="button"
            disabled={!canGoNextMonth}
            aria-label="下个月"
            onClick={() => stepMonth(1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-0.5 pb-1 text-center">
          {WEEKDAYS.map((wd) => (
            <span
              key={wd}
              className="py-1 text-[11px] font-medium text-text-muted"
            >
              {wd}
            </span>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-0.5">
          {cells.map((cell) => {
            const disabled = Boolean(max && cell.dateStr > max);
            const selected = cell.dateStr === value;
            const isToday = cell.dateStr === todayStr;

            return (
              <button
                key={cell.dateStr}
                type="button"
                disabled={disabled}
                aria-label={cell.dateStr}
                aria-pressed={selected}
                onClick={() => handleSelectDate(cell.dateStr)}
                className={`tabular-digits inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-xs transition-colors duration-100 ${
                  selected
                    ? "bg-accent font-semibold text-accent-fg"
                    : disabled
                      ? "cursor-not-allowed text-[var(--disabled-fg)]"
                      : isToday
                        ? "border border-border-strong font-semibold text-text hover:bg-accent-subtle"
                        : cell.inCurrentMonth
                          ? "font-medium text-text hover:bg-accent-subtle"
                          : "font-normal text-text-muted/60 hover:bg-accent-subtle hover:text-text-secondary"
                }`}
              >
                {cell.day}
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border pt-2">
          <div className="flex items-center gap-1.5">
            {yesterdayStr && (!max || yesterdayStr <= max) && (
              <button
                type="button"
                onClick={() => handleSelectDate(yesterdayStr)}
                className="inline-flex h-7 items-center rounded-[6px] px-2 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
              >
                昨天
              </button>
            )}
            {(!max || todayStr <= max) && (
              <button
                type="button"
                onClick={() => handleSelectDate(todayStr)}
                className="inline-flex h-7 items-center rounded-[6px] px-2 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
              >
                今天
              </button>
            )}
          </div>
          <span className="tabular-digits text-[11px] text-text-muted">
            {value}
          </span>
        </div>
      </FloatingPopover>
    </>
  );
}
