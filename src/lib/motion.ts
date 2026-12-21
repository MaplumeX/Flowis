import type { Transition, Variants } from "motion/react";

// All transitions animate GPU-composited transform and opacity only so mobile WebView stays at 60fps
// and never violates layout-animation guardrails.
// See ADR 2026-12-18-android-native-interaction-and-motion.

export const EMPHASIZED_EASE: [number, number, number, number] = [0.2, 0, 0, 1];
export const EMPHASIZED_DECEL: [number, number, number, number] = [0.05, 0.7, 0.1, 1];
export const EMPHASIZED_ACCEL: [number, number, number, number] = [0.3, 0, 0.8, 0.15];

export const SHEET_SPRING: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 38,
  mass: 0.9,
};

export const SHEET_EXIT_TRANSITION: Transition = {
  duration: 0.2,
  ease: EMPHASIZED_ACCEL,
};

export const SHEET_SCRIM_TRANSITION: Transition = {
  duration: 0.22,
  ease: EMPHASIZED_EASE,
};

export const INDICATOR_SPRING: Transition = {
  type: "spring",
  stiffness: 520,
  damping: 38,
  mass: 0.7,
};

export const CONTROL_SPRING: Transition = {
  type: "spring",
  stiffness: 460,
  damping: 34,
  mass: 0.8,
};

export const SNAPPY_TAP = {
  scale: 0.97,
  transition: { duration: 0.08, ease: EMPHASIZED_EASE },
} as const;

export const CARD_TAP = {
  scale: 0.985,
  transition: { duration: 0.08, ease: EMPHASIZED_EASE },
} as const;

export const DECK_PUSH_TRANSITION: Transition = {
  duration: 0.28,
  ease: EMPHASIZED_EASE,
};

export const DECK_POP_TRANSITION: Transition = {
  duration: 0.24,
  ease: EMPHASIZED_EASE,
};

/**
 * Native Android opaque deck push/pop transition:
 * Pushed screens slide in/out strictly along X at full opacity (zero translucent ghosting),
 * while the covered underlying screen shifts gently (-18%) behind a subtle dim scrim.
 */
export const DECK_PUSHED_SCREEN_VARIANTS: Variants = {
  initial: { x: "100%" },
  active: {
    x: "0%",
    transition: DECK_PUSH_TRANSITION,
  },
  covered: {
    x: "-18%",
    transition: DECK_PUSH_TRANSITION,
  },
  exit: {
    x: "100%",
    transition: DECK_POP_TRANSITION,
  },
};

export const DECK_ROOT_SCREEN_VARIANTS: Variants = {
  active: {
    x: "0%",
    transition: DECK_POP_TRANSITION,
  },
  covered: {
    x: "-18%",
    transition: DECK_PUSH_TRANSITION,
  },
};

// Opacity-only swap keeps root tab switches fast and free of layout motion.
// See ADR 2026-12-19-bottom-tab-navigation-and-me-hub.
export const TAB_SWAP_VARIANTS: Variants = {
  initial: { opacity: 0 },
  animate: {
    opacity: 1,
    transition: { duration: 0.15, ease: EMPHASIZED_EASE },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.1, ease: EMPHASIZED_EASE },
  },
};

export const STAGE_SWAP_VARIANTS: Variants = {
  initial: { opacity: 0, y: 10 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.24, ease: EMPHASIZED_DECEL },
  },
  exit: {
    opacity: 0,
    y: -8,
    transition: { duration: 0.16, ease: EMPHASIZED_ACCEL },
  },
};

export const BADGE_SWAP_VARIANTS: Variants = {
  initial: { opacity: 0, y: 6, scale: 0.96 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.22, ease: EMPHASIZED_DECEL },
  },
  exit: {
    opacity: 0,
    y: -6,
    scale: 0.96,
    transition: { duration: 0.14, ease: EMPHASIZED_ACCEL },
  },
};

// Bottom-anchored Material 3 Snackbar enter/exit (transform & opacity only).
// See ADR 2026-12-19-floating-snackbar-host.
export const TOAST_VARIANTS: Variants = {
  initial: { opacity: 0, y: 16, scale: 0.96 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: CONTROL_SPRING,
  },
  exit: {
    opacity: 0,
    y: 12,
    scale: 0.97,
    transition: { duration: 0.16, ease: EMPHASIZED_ACCEL },
  },
};

export const DIALOG_PANEL_VARIANTS: Variants = {
  initial: { opacity: 0, scale: 0.96, y: 8 },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: CONTROL_SPRING,
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    y: 6,
    transition: { duration: 0.16, ease: EMPHASIZED_ACCEL },
  },
};

export const POPOVER_VARIANTS: Variants = {
  initial: { opacity: 0, scale: 0.97, y: -4 },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { duration: 0.14, ease: EMPHASIZED_DECEL },
  },
  exit: {
    opacity: 0,
    scale: 0.97,
    y: -3,
    transition: { duration: 0.1, ease: EMPHASIZED_ACCEL },
  },
};
