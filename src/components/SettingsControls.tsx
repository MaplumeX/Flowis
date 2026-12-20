import { useId } from "react";
import { LayoutGroup, motion } from "motion/react";
import { AlertCircle } from "lucide-react";
import { CONTROL_SPRING, INDICATOR_SPRING, SNAPPY_TAP } from "../lib/motion";

interface SegmentedControlProps<T extends string | number> {
  groupId: string;
  options: { value: T; label: string }[];
  value: T;
  disabled?: boolean;
  tabular?: boolean;
  columnsClass: string;
  onChange: (value: T) => void;
}

export function SegmentedControl<T extends string | number>({
  groupId,
  options,
  value,
  disabled = false,
  tabular = false,
  columnsClass,
  onChange,
}: SegmentedControlProps<T>) {
  const scopeId = useId();
  return (
    <LayoutGroup id={`${groupId}-${scopeId}`}>
      <div
        className={`mt-3 grid ${columnsClass} gap-1 rounded-md bg-surface-sunken p-1 md:rounded-[8px] md:p-0.5`}
      >
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <motion.button
              key={String(opt.value)}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              whileTap={SNAPPY_TAP}
              onClick={() => onChange(opt.value)}
              className={`relative min-h-[42px] rounded-md px-2 text-xs transition-colors duration-150 md:min-h-[34px] md:rounded-[6px] ${
                tabular ? "tabular-digits" : ""
              } ${
                active
                  ? "font-semibold text-text"
                  : "font-medium text-text-secondary hover:text-text"
              }`}
            >
              {active && (
                <motion.span
                  layout="position"
                  layoutId="segment-active-thumb"
                  transition={INDICATOR_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-md bg-surface-raised md:rounded-[6px]"
                  style={{ boxShadow: "var(--shadow-sm)" }}
                />
              )}
              <span className="relative z-10">{opt.label}</span>
            </motion.button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}

export function SettingSwitch({
  checked,
  label,
  disabled = false,
  onToggle,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors duration-200 disabled:opacity-50 ${
        checked ? "bg-accent" : "bg-border-strong"
      }`}
    >
      <motion.span
        initial={false}
        animate={{ x: checked ? 24 : 0 }}
        transition={CONTROL_SPRING}
        className="h-6 w-6 rounded-full transition-colors duration-200"
        style={{
          backgroundColor: checked
            ? "var(--accent-fg)"
            : "var(--switch-thumb-off)",
          boxShadow: "var(--shadow-sm)",
        }}
      />
    </button>
  );
}

export function SettingsLoadingSkeleton({
  label = "加载应用设置",
  cards = 3,
}: {
  label?: string;
  cards?: number;
}) {
  return (
    <div
      className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-5 pt-4 pb-8"
      aria-busy="true"
      aria-label={label}
    >
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="surface-card flex flex-col gap-3 p-4">
          <div className="h-4 w-24 animate-pulse rounded-md bg-surface-sunken" />
          <div className="h-11 w-full animate-pulse rounded-md bg-surface-sunken" />
        </div>
      ))}
    </div>
  );
}

export function SettingsErrorBanner({
  error,
  onReload,
}: {
  error: string;
  onReload?: () => Promise<void>;
}) {
  return (
    <div
      role="alert"
      className="flex items-center justify-between gap-3 rounded-md border border-danger-border bg-danger-subtle px-4 py-3.5 text-sm text-danger-fg"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
        <span className="font-medium leading-snug">{error}</span>
      </div>
      {onReload && (
        <motion.button
          type="button"
          whileTap={SNAPPY_TAP}
          onClick={() => void onReload()}
          className="inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 text-xs font-semibold text-danger-fg transition-colors duration-150 hover:bg-surface-raised/60"
        >
          重新加载
        </motion.button>
      )}
    </div>
  );
}
