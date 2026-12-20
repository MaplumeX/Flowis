import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  animate,
  motion,
  useDragControls,
  useMotionValue,
  useTransform,
  type PanInfo,
} from "motion/react";
import { useAndroidBack } from "../hooks/useAndroidBack";
import { useIsWideViewport } from "../hooks/useIsWideViewport";
import { CenterDialog } from "./CenterDialog";
import { hapticTap } from "../lib/haptics";
import {
  SHEET_EXIT_TRANSITION,
  SHEET_SCRIM_TRANSITION,
  SHEET_SPRING,
} from "../lib/motion";

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  dismissDisabled?: boolean;
  maxHeightClassName?: string;
  children: ReactNode;
  footer?: ReactNode;
}

interface SheetContentProps {
  onClose: () => void;
  title?: string;
  subtitle?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  dismissDisabled: boolean;
  maxHeightClassName: string;
  children: ReactNode;
  footer?: ReactNode;
}

function SheetContent({
  onClose,
  title,
  subtitle,
  ariaLabel,
  ariaLabelledBy,
  dismissDisabled,
  maxHeightClassName,
  children,
  footer,
}: SheetContentProps) {
  const dragControls = useDragControls();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const pointerHandoffRef = useRef<{
    pointerId: number;
    startY: number;
    handedOff: boolean;
  } | null>(null);

  // Drag offset lives solely on the inner draggable layer so mount/unmount y:"100%"↔0
  // animations and scrim fade-in/out never fight a MotionValue.
  const dragY = useMotionValue(0);
  const scrimDragOpacity = useTransform(dragY, [0, 320], [1, 0]);

  const handleDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) => {
    if (dismissDisabled) {
      void animate(dragY, 0, SHEET_SPRING);
      return;
    }
    const panelHeight = panelRef.current?.offsetHeight ?? 320;
    const distanceThreshold = Math.min(140, panelHeight * 0.3);
    const shouldDismiss =
      info.offset.y > distanceThreshold ||
      (info.velocity.y > 500 && info.offset.y > 16);

    if (shouldDismiss) {
      hapticTap();
      onClose();
    } else {
      void animate(dragY, 0, SHEET_SPRING);
    }
  };

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dismissDisabled) return;
    dragControls.start(e);
  };

  const handleBodyPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dismissDisabled) return;
    const el = scrollBodyRef.current;
    if (!el || el.scrollTop > 0) {
      pointerHandoffRef.current = null;
      return;
    }
    pointerHandoffRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      handedOff: false,
    };
  };

  const handleBodyPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerHandoffRef.current;
    const el = scrollBodyRef.current;
    if (!st || st.handedOff || st.pointerId !== e.pointerId || !el) return;
    const dy = e.clientY - st.startY;
    if (dy < -4 || el.scrollTop > 0) {
      pointerHandoffRef.current = null;
      return;
    }
    if (dy > 6) {
      st.handedOff = true;
      dragControls.start(e);
    }
  };

  const clearBodyPointer = () => {
    pointerHandoffRef.current = null;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel ?? title}
      aria-labelledby={ariaLabelledBy}
    >
      {/* Outer scrim handles mount/unmount opacity fade; inner scrim links live to dragY */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={SHEET_SCRIM_TRANSITION}
        className="fixed inset-0"
        onClick={() => {
          if (!dismissDisabled) {
            hapticTap();
            onClose();
          }
        }}
        aria-hidden="true"
      >
        <motion.div
          className="h-full w-full"
          style={{
            backgroundColor: "var(--surface-scrim)",
            opacity: scrimDragOpacity,
          }}
        />
      </motion.div>

      {/* Outer motion wrapper owns pure enter/exit slide-up & slide-down */}
      <motion.div
        initial={{ y: "100%" }}
        animate={{ y: 0, transition: SHEET_SPRING }}
        exit={{ y: "100%", transition: SHEET_EXIT_TRANSITION }}
        className="relative z-10 flex w-full max-w-[480px] justify-center"
      >
        {/* Inner draggable sheet panel owns pointer drag + rubber-band physics */}
        <motion.div
          ref={panelRef}
          drag={dismissDisabled ? false : "y"}
          dragControls={dragControls}
          dragListener={false}
          dragConstraints={{ top: 0 }}
          dragElastic={{ top: 0.14, bottom: 0.65 }}
          onDragEnd={handleDragEnd}
          style={{ y: dragY }}
          className={`sheet-panel relative flex ${maxHeightClassName} w-full flex-col`}
        >
          {/* Drag handle & optional header */}
          <div
            onPointerDown={handleHeaderPointerDown}
            className="flex shrink-0 cursor-grab flex-col items-center px-6 pt-3 pb-2 touch-none active:cursor-grabbing"
          >
            <div
              className="mb-3 h-1 w-9 rounded-full bg-border-strong"
              aria-hidden="true"
            />
            {(title || subtitle) && (
              <div className="w-full pb-1 text-left">
                {title && (
                  <h2
                    id={ariaLabelledBy}
                    className="text-base font-semibold text-text"
                  >
                    {title}
                  </h2>
                )}
                {subtitle && (
                  <p className="mt-0.5 text-xs text-text-muted">{subtitle}</p>
                )}
              </div>
            )}
          </div>

          {/* Scrollable body with scroll-top downward drag handoff */}
          <div
            ref={scrollBodyRef}
            onPointerDown={handleBodyPointerDown}
            onPointerMove={handleBodyPointerMove}
            onPointerUp={clearBodyPointer}
            onPointerCancel={clearBodyPointer}
            className={`flex-1 overflow-y-auto px-6 ${
              footer
                ? "py-2"
                : "pt-2 pb-[max(24px,env(safe-area-inset-bottom))]"
            }`}
            style={{ overscrollBehavior: "contain" }}
          >
            {children}
          </div>

          {/* Optional pinned footer (e.g., inline create form) */}
          {footer && (
            <div className="shrink-0 border-t border-border px-6 pt-4 pb-[max(20px,env(safe-area-inset-bottom))]">
              {footer}
            </div>
          )}

          {/* Bottom overscroll skirt prevents backdrop bleed during upward rubber-band drag */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-full h-24 bg-surface-raised"
          />
        </motion.div>
      </motion.div>
    </div>
  );
}

// Unified Android modal bottom sheet portaled to document.body so parent deck transforms
// never clip fixed positioning, with 28px top corners, drag-to-dismiss physics, and back stack.
// See ADR 2026-12-18-android-native-interaction-and-motion.
export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  ariaLabel,
  ariaLabelledBy,
  dismissDisabled = false,
  maxHeightClassName = "max-h-[84dvh]",
  children,
  footer,
}: BottomSheetProps) {
  const isWide = useIsWideViewport();
  // On desktop (>= 768px), delegate to CenterDialog so confirmations never slide up like
  // mobile drawers; keep back-stack and scroll locking owned solely by the active branch.
  useAndroidBack(!isWide && open && !dismissDisabled, onClose);

  useEffect(() => {
    if (isWide || !open || typeof document === "undefined") return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isWide, open]);

  if (isWide) {
    return (
      <CenterDialog
        open={open}
        onClose={onClose}
        title={title}
        subtitle={subtitle}
        ariaLabel={ariaLabel}
        ariaLabelledBy={ariaLabelledBy}
        dismissDisabled={dismissDisabled}
        footer={footer}
      >
        {children}
      </CenterDialog>
    );
  }

  const content = (
    <AnimatePresence>
      {open && (
        <SheetContent
          key="bottom-sheet-active"
          onClose={onClose}
          title={title}
          subtitle={subtitle}
          ariaLabel={ariaLabel}
          ariaLabelledBy={ariaLabelledBy}
          dismissDisabled={dismissDisabled}
          maxHeightClassName={maxHeightClassName}
          footer={footer}
        >
          {children}
        </SheetContent>
      )}
    </AnimatePresence>
  );

  if (typeof document === "undefined") {
    return content;
  }

  return createPortal(content, document.body);
}
