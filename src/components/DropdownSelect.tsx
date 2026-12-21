import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Archive, Check, ChevronDown } from "lucide-react";
import { hapticTap } from "../lib/haptics";
import { FloatingPopover } from "./FloatingPopover";

export interface DropdownOption {
  value: string;
  label: string;
  colorVar?: string;
  archived?: boolean;
  group?: string;
}

export interface DropdownSelectProps {
  value: string;
  options: DropdownOption[];
  ariaLabel: string;
  triggerLabel?: string;
  triggerLeading?: ReactNode;
  active?: boolean;
  align?: "start" | "end";
  minMenuWidth?: number;
  maxTriggerWidthClass?: string;
  triggerClassName?: string;
  onChange: (value: string) => void;
}

export function DropdownSelect({
  value,
  options,
  ariaLabel,
  triggerLabel,
  triggerLeading,
  active = false,
  align = "start",
  minMenuWidth = 172,
  maxTriggerWidthClass = "",
  triggerClassName = "",
  onChange,
}: DropdownSelectProps) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const listboxId = useId();

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? options[0],
    [options, value]
  );

  const selectedIndex = useMemo(
    () => Math.max(0, options.findIndex((opt) => opt.value === value)),
    [options, value]
  );

  const closeMenu = useCallback(() => {
    setOpen(false);
  }, []);

  const openMenu = useCallback(() => {
    hapticTap();
    setHighlightedIndex(selectedIndex);
    setOpen(true);
  }, [selectedIndex]);

  const handleSelect = useCallback(
    (nextValue: string) => {
      hapticTap();
      onChange(nextValue);
      setOpen(false);
      requestAnimationFrame(() => triggerRef.current?.focus());
    },
    [onChange]
  );

  useEffect(() => {
    if (!open || highlightedIndex < 0) return;
    optionRefs.current[highlightedIndex]?.scrollIntoView?.({
      block: "nearest",
    });
  }, [highlightedIndex, open]);

  const handleTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (options.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setHighlightedIndex((prev) => (prev + 1) % options.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        openMenu();
      } else {
        setHighlightedIndex((prev) =>
          prev <= 0 ? options.length - 1 : prev - 1
        );
      }
    } else if (e.key === "Home" && open) {
      e.preventDefault();
      setHighlightedIndex(0);
    } else if (e.key === "End" && open) {
      e.preventDefault();
      setHighlightedIndex(options.length - 1);
    } else if ((e.key === "Enter" || e.key === " ") && open) {
      e.preventDefault();
      const target = options[highlightedIndex];
      if (target) {
        handleSelect(target.value);
      }
    } else if (e.key === "Tab" && open) {
      setOpen(false);
    }
  };

  const displayLabel = triggerLabel ?? selectedOption?.label ?? "";

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => {
          if (open) {
            closeMenu();
          } else {
            openMenu();
          }
        }}
        onKeyDown={handleTriggerKeyDown}
        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-[6px] text-xs transition-colors duration-150 md:min-h-[32px] ${maxTriggerWidthClass} ${
          active || open
            ? "font-semibold text-text"
            : "font-medium text-text-secondary hover:text-text"
        } ${triggerClassName}`}
      >
        {triggerLeading}
        <span className="truncate">{displayLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-text-muted transition-transform duration-150 ${
            open ? "rotate-180 text-text" : ""
          }`}
          strokeWidth={1.85}
          aria-hidden="true"
        />
      </button>

      <FloatingPopover
        open={open}
        anchorRef={triggerRef}
        onClose={closeMenu}
        align={align}
        minWidth={minMenuWidth}
        role="listbox"
        ariaLabel={ariaLabel}
        className="p-1"
      >
        <div
          id={listboxId}
          className="max-h-[280px] overflow-y-auto overscroll-contain"
        >
          {options.map((opt, idx) => {
            const isSelected = opt.value === value;
            const isHighlighted = idx === highlightedIndex;
            const prevGroup = idx > 0 ? options[idx - 1]?.group : undefined;
            const showGroupHeader =
              Boolean(opt.group) && opt.group !== prevGroup;

            return (
              <div key={opt.value}>
                {showGroupHeader && (
                  <div className="mt-1 border-t border-border px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-text-muted">
                    {opt.group}
                  </div>
                )}
                <button
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => handleSelect(opt.value)}
                  className={`flex min-h-[36px] w-full items-center justify-between gap-2.5 rounded-[6px] px-2.5 py-1.5 text-left text-xs transition-colors duration-100 md:min-h-[32px] ${
                    isHighlighted
                      ? "bg-accent-subtle text-text"
                      : "text-text-secondary hover:bg-accent-subtle hover:text-text"
                  } ${isSelected ? "font-semibold text-text" : "font-medium"}`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {opt.archived ? (
                      <Archive
                        className="h-3.5 w-3.5 shrink-0 text-text-muted"
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                    ) : opt.colorVar ? (
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: opt.colorVar }}
                      />
                    ) : null}
                    <span className="truncate">{opt.label}</span>
                  </span>
                  {isSelected && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-text"
                      strokeWidth={2.2}
                      aria-hidden="true"
                    />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </FloatingPopover>
    </>
  );
}
