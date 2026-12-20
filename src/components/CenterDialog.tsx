import { useEffect, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { useAndroidBack } from "../hooks/useAndroidBack";
import { hapticTap } from "../lib/haptics";
import { DIALOG_PANEL_VARIANTS, SHEET_SCRIM_TRANSITION } from "../lib/motion";

export interface CenterDialogProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  headerAction?: ReactNode;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  dismissDisabled?: boolean;
  maxHeightClassName?: string;
  children: ReactNode;
  footer?: ReactNode;
}

// Centered modal dialog replaces bottom drawers for matter selection and CRUD without
// clipping under deck transforms, sharing LIFO Android back-stack dismissal.
// See ADR 2026-12-18-matter-management-and-dialog-redesign.
export function CenterDialog({
  open,
  onClose,
  title,
  subtitle,
  headerAction,
  ariaLabel,
  ariaLabelledBy,
  dismissDisabled = false,
  maxHeightClassName = "max-h-[78dvh]",
  children,
  footer,
}: CenterDialogProps) {
  const titleId = useId();
  useAndroidBack(open && !dismissDisabled, onClose);

  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const content = (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-5"
          role="dialog"
          aria-modal="true"
          aria-label={!title ? ariaLabel : undefined}
          aria-labelledby={title ? titleId : ariaLabelledBy}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={SHEET_SCRIM_TRANSITION}
            className="fixed inset-0"
            style={{ backgroundColor: "var(--surface-scrim)" }}
            onClick={() => {
              if (!dismissDisabled) {
                hapticTap();
                onClose();
              }
            }}
            aria-hidden="true"
          />

          <motion.div
            key="center-dialog-panel"
            variants={DIALOG_PANEL_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            className={`dialog-panel relative z-10 flex ${maxHeightClassName} w-full max-w-[380px] flex-col overflow-hidden`}
          >
            {(title || subtitle || headerAction) && (
              <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-5 pb-3">
                <div className="min-w-0">
                  {title && (
                    <h2
                      id={titleId}
                      className="text-base font-semibold leading-snug text-text"
                    >
                      {title}
                    </h2>
                  )}
                  {subtitle && (
                    <p className="mt-1 text-xs leading-relaxed text-text-muted">
                      {subtitle}
                    </p>
                  )}
                </div>
                {headerAction && (
                  <div className="shrink-0">{headerAction}</div>
                )}
              </div>
            )}

            <div
              className={`flex-1 overflow-y-auto px-5 ${
                footer ? "py-1.5" : "pt-1.5 pb-5"
              }`}
              style={{ overscrollBehavior: "contain" }}
            >
              {children}
            </div>

            {footer && (
              <div className="shrink-0 border-t border-border px-5 py-3.5">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  if (typeof document === "undefined") {
    return content;
  }

  return createPortal(content, document.body);
}
