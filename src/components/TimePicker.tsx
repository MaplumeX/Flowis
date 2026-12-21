import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Clock } from "lucide-react";
import { hapticTap } from "../lib/haptics";
import { FloatingPopover } from "./FloatingPopover";

export interface TimePickerProps {
  id?: string;
  value: string; // HH:MM
  ariaLabel?: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  onChange: (value: string) => void;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);

function parseTimeStr(raw: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(raw.trim());
  if (!m) return { hour: 0, minute: 0 };
  const hour = Math.max(0, Math.min(23, Number(m[1])));
  const minute = Math.max(0, Math.min(59, Number(m[2])));
  return { hour, minute };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatTime(hour: number, minute: number): string {
  return `${pad2(hour)}:${pad2(minute)}`;
}

export function TimePicker({
  id,
  value,
  ariaLabel,
  ariaInvalid = false,
  ariaDescribedBy,
  onChange,
}: TimePickerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const hourInputRef = useRef<HTMLInputElement>(null);
  const minuteInputRef = useRef<HTMLInputElement>(null);
  const selectedHourRef = useRef<HTMLButtonElement>(null);
  const selectedMinuteRef = useRef<HTMLButtonElement>(null);

  const parsed = useMemo(() => parseTimeStr(value), [value]);
  const [hourDraft, setHourDraft] = useState(() => pad2(parsed.hour));
  const [minuteDraft, setMinuteDraft] = useState(() => pad2(parsed.minute));

  useEffect(() => {
    setHourDraft(pad2(parsed.hour));
    setMinuteDraft(pad2(parsed.minute));
  }, [parsed.hour, parsed.minute]);

  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      selectedHourRef.current?.scrollIntoView?.({ block: "center" });
      selectedMinuteRef.current?.scrollIntoView?.({ block: "center" });
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  const close = useCallback(() => setOpen(false), []);

  const commitTime = useCallback(
    (nextHour: number, nextMinute: number) => {
      const h = Math.max(0, Math.min(23, nextHour));
      const m = Math.max(0, Math.min(59, nextMinute));
      onChange(formatTime(h, m));
    },
    [onChange]
  );

  const handleHourInputChange = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 2);
    setHourDraft(digits);
    if (digits.length === 2) {
      const n = Math.min(23, Number(digits));
      commitTime(n, parsed.minute);
      minuteInputRef.current?.focus();
      minuteInputRef.current?.select();
    } else if (digits.length === 1 && Number(digits) > 2) {
      commitTime(Number(digits), parsed.minute);
    }
  };

  const handleMinuteInputChange = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 2);
    setMinuteDraft(digits);
    if (digits.length > 0) {
      const n = Math.min(59, Number(digits));
      commitTime(parsed.hour, n);
    }
  };

  const commitDraftsOnBlur = () => {
    const h =
      hourDraft.trim() === ""
        ? parsed.hour
        : Math.max(0, Math.min(23, Number(hourDraft)));
    const m =
      minuteDraft.trim() === ""
        ? parsed.minute
        : Math.max(0, Math.min(59, Number(minuteDraft)));
    setHourDraft(pad2(h));
    setMinuteDraft(pad2(m));
    commitTime(h, m);
  };

  const handleHourKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      commitTime((parsed.hour + 1) % 24, parsed.minute);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      commitTime((parsed.hour + 23) % 24, parsed.minute);
    } else if (e.key === "Enter") {
      e.preventDefault();
      commitDraftsOnBlur();
      setOpen(false);
    }
  };

  const handleMinuteKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      commitTime(parsed.hour, (parsed.minute + 1) % 60);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      commitTime(parsed.hour, (parsed.minute + 59) % 60);
    } else if (e.key === "Enter") {
      e.preventDefault();
      commitDraftsOnBlur();
      setOpen(false);
    }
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
        <span className="truncate">{value || "选择时间"}</span>
        <Clock
          className="h-4 w-4 shrink-0 text-text-muted"
          strokeWidth={1.85}
          aria-hidden="true"
        />
      </button>

      <FloatingPopover
        open={open}
        anchorRef={triggerRef}
        onClose={close}
        align="end"
        minWidth={228}
        role="dialog"
        ariaLabel="选择时间"
        className="p-3"
      >
        {/* Direct numeric input header for rapid desktop/mobile entry */}
        <div className="flex items-center justify-center gap-1.5 pb-2.5">
          <input
            ref={hourInputRef}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={2}
            aria-label="小时"
            value={hourDraft}
            onChange={(e) => handleHourInputChange(e.target.value)}
            onBlur={commitDraftsOnBlur}
            onKeyDown={handleHourKeyDown}
            className="tabular-digits h-9 w-12 rounded-[6px] border border-border-strong bg-surface text-center text-sm font-semibold text-text transition-colors duration-150 focus:border-text"
            style={{ boxShadow: "var(--shadow-inset)" }}
          />
          <span
            aria-hidden="true"
            className="text-sm font-semibold text-text-muted"
          >
            :
          </span>
          <input
            ref={minuteInputRef}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={2}
            aria-label="分钟"
            value={minuteDraft}
            onChange={(e) => handleMinuteInputChange(e.target.value)}
            onBlur={commitDraftsOnBlur}
            onKeyDown={handleMinuteKeyDown}
            className="tabular-digits h-9 w-12 rounded-[6px] border border-border-strong bg-surface text-center text-sm font-semibold text-text transition-colors duration-150 focus:border-text"
            style={{ boxShadow: "var(--shadow-inset)" }}
          />
        </div>

        {/* Two scrollable columns: hours & minutes */}
        <div className="grid grid-cols-2 gap-2 border-t border-border pt-2">
          <div className="flex flex-col">
            <span className="pb-1 text-center text-[11px] font-medium text-text-muted">
              时
            </span>
            <div className="max-h-[176px] overflow-y-auto overscroll-contain pr-0.5">
              <div className="flex flex-col gap-0.5">
                {HOURS.map((h) => {
                  const selected = h === parsed.hour;
                  return (
                    <button
                      key={h}
                      ref={selected ? selectedHourRef : undefined}
                      type="button"
                      aria-label={`${pad2(h)}时`}
                      aria-pressed={selected}
                      onClick={() => {
                        hapticTap();
                        commitTime(h, parsed.minute);
                      }}
                      className={`tabular-digits flex h-8 w-full items-center justify-center rounded-[6px] text-xs transition-colors duration-100 ${
                        selected
                          ? "bg-accent font-semibold text-accent-fg"
                          : "font-medium text-text-secondary hover:bg-accent-subtle hover:text-text"
                      }`}
                    >
                      {pad2(h)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-col border-l border-border pl-2">
            <span className="pb-1 text-center text-[11px] font-medium text-text-muted">
              分
            </span>
            <div className="max-h-[176px] overflow-y-auto overscroll-contain pr-0.5">
              <div className="flex flex-col gap-0.5">
                {MINUTES.map((m) => {
                  const selected = m === parsed.minute;
                  return (
                    <button
                      key={m}
                      ref={selected ? selectedMinuteRef : undefined}
                      type="button"
                      aria-label={`${pad2(m)}分`}
                      aria-pressed={selected}
                      onClick={() => {
                        hapticTap();
                        commitTime(parsed.hour, m);
                      }}
                      className={`tabular-digits flex h-8 w-full items-center justify-center rounded-[6px] text-xs transition-colors duration-100 ${
                        selected
                          ? "bg-accent font-semibold text-accent-fg"
                          : "font-medium text-text-secondary hover:bg-accent-subtle hover:text-text"
                      }`}
                    >
                      {pad2(m)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-2.5 flex justify-end border-t border-border pt-2">
          <button
            type="button"
            onClick={() => {
              hapticTap();
              setOpen(false);
              requestAnimationFrame(() => triggerRef.current?.focus());
            }}
            className="inline-flex h-7 items-center rounded-[6px] bg-accent px-3 text-xs font-semibold text-accent-fg transition-colors duration-150 hover:bg-accent-hover"
          >
            确定
          </button>
        </div>
      </FloatingPopover>
    </>
  );
}
