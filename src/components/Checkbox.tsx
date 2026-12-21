import { motion } from "motion/react";
import { Check } from "lucide-react";
import { CONTROL_SPRING } from "../lib/motion";

export interface CheckboxProps {
  id: string;
  checked: boolean;
  disabled?: boolean;
  variant?: "default" | "danger";
  onChange: (checked: boolean) => void;
  className?: string;
}

export function Checkbox({
  id,
  checked,
  disabled = false,
  variant = "default",
  onChange,
  className = "",
}: CheckboxProps) {
  const checkedStyle =
    variant === "danger"
      ? "border-danger-cta bg-danger-cta text-danger-cta-fg"
      : "border-accent bg-accent text-accent-fg";

  return (
    <span
      className={`relative inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center ${className}`}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none flex h-[18px] w-[18px] items-center justify-center rounded-[5px] border transition-colors duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus-ring)] peer-disabled:opacity-50 ${
          checked
            ? checkedStyle
            : "border-border-strong bg-surface peer-hover:border-text-muted"
        }`}
        style={checked ? undefined : { boxShadow: "var(--shadow-inset)" }}
      >
        <motion.span
          initial={false}
          animate={
            checked
              ? { opacity: 1, scale: 1 }
              : { opacity: 0, scale: 0.6 }
          }
          transition={CONTROL_SPRING}
          className="inline-flex items-center justify-center"
        >
          <Check className="h-3 w-3" strokeWidth={3} />
        </motion.span>
      </span>
    </span>
  );
}
