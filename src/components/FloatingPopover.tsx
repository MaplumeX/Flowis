import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { useAndroidBack } from "../hooks/useAndroidBack";
import { POPOVER_VARIANTS } from "../lib/motion";

const VIEWPORT_PADDING = 12;
const ANCHOR_GAP = 6;

export interface FloatingPopoverProps {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  align?: "start" | "end";
  minWidth?: number;
  matchAnchorWidth?: boolean;
  role?: "listbox" | "dialog";
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}

interface PopoverPosition {
  top: number;
  left: number;
  width?: number;
  placement: "bottom" | "top";
}

export function FloatingPopover({
  open,
  anchorRef,
  onClose,
  align = "start",
  minWidth = 180,
  matchAnchorWidth = false,
  role = "dialog",
  ariaLabel,
  className = "",
  children,
}: FloatingPopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<PopoverPosition | null>(null);

  useAndroidBack(open, onClose);

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor || typeof window === "undefined") return;
    const rect = anchor.getBoundingClientRect();
    const panel = panelRef.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const measuredWidth = panel?.offsetWidth || 0;
    const targetWidth = matchAnchorWidth
      ? Math.max(rect.width, minWidth)
      : Math.max(measuredWidth, minWidth);
    const clampedWidth = Math.min(targetWidth, vw - VIEWPORT_PADDING * 2);
    const panelHeight = panel?.offsetHeight || 240;

    let left =
      align === "end" ? rect.right - clampedWidth : rect.left;
    left = Math.max(
      VIEWPORT_PADDING,
      Math.min(left, vw - clampedWidth - VIEWPORT_PADDING)
    );

    const spaceBelow = vh - rect.bottom - ANCHOR_GAP - VIEWPORT_PADDING;
    const spaceAbove = rect.top - ANCHOR_GAP - VIEWPORT_PADDING;
    let placement: "bottom" | "top" = "bottom";
    let top = rect.bottom + ANCHOR_GAP;

    if (panelHeight > spaceBelow && spaceAbove > spaceBelow) {
      placement = "top";
      top = Math.max(VIEWPORT_PADDING, rect.top - ANCHOR_GAP - panelHeight);
    } else if (top + panelHeight > vh - VIEWPORT_PADDING) {
      top = Math.max(VIEWPORT_PADDING, vh - VIEWPORT_PADDING - panelHeight);
    }

    setPos({
      top,
      left,
      width: matchAnchorWidth ? clampedWidth : undefined,
      placement,
    });
  }, [align, anchorRef, matchAnchorWidth, minWidth]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    return () => cancelAnimationFrame(raf);
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open || typeof window === "undefined") return;

    const handleOutside = (e: Event) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };

    const handleScrollOrResize = (e: Event) => {
      const target = e.target as Node | null;
      if (target && panelRef.current?.contains(target)) return;
      updatePosition();
    };

    document.addEventListener("mousedown", handleOutside, true);
    document.addEventListener("touchstart", handleOutside, true);
    window.addEventListener("resize", handleScrollOrResize);
    window.addEventListener("scroll", handleScrollOrResize, true);
    return () => {
      document.removeEventListener("mousedown", handleOutside, true);
      document.removeEventListener("touchstart", handleOutside, true);
      window.removeEventListener("resize", handleScrollOrResize);
      window.removeEventListener("scroll", handleScrollOrResize, true);
    };
  }, [anchorRef, onClose, open, updatePosition]);

  const content = (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panelRef}
          role={role}
          aria-label={ariaLabel}
          variants={POPOVER_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          style={{
            position: "fixed",
            top: pos ? `${pos.top}px` : "-9999px",
            left: pos ? `${pos.left}px` : "-9999px",
            minWidth: `${minWidth}px`,
            width: pos?.width ? `${pos.width}px` : undefined,
            maxWidth: `calc(100vw - ${VIEWPORT_PADDING * 2}px)`,
            transformOrigin:
              pos?.placement === "top"
                ? align === "end"
                  ? "bottom right"
                  : "bottom left"
                : align === "end"
                  ? "top right"
                  : "top left",
            boxShadow: "var(--shadow-md)",
          }}
          className={`z-[60] rounded-md border border-border bg-surface-raised text-text md:rounded-[10px] ${className}`}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === "undefined") {
    return content;
  }

  return createPortal(content, document.body);
}
