import { getFocusBridge, type FocusBridge } from "./tauriBridge";
import type { HapticKind } from "../types/focus";

const TICK_MIN_INTERVAL_MS = 22;
let lastTickAt = 0;

function fireHaptic(kind: HapticKind, bridge?: FocusBridge) {
  const target = bridge ?? getFocusBridge();
  void target.performHaptic(kind).catch(() => {
    // Haptics are progressive enhancement; never disrupt interactions on unsupported platforms.
  });
}

export function hapticTick(bridge?: FocusBridge) {
  const now = Date.now();
  if (now - lastTickAt < TICK_MIN_INTERVAL_MS) return;
  lastTickAt = now;
  fireHaptic("tick", bridge);
}

export function hapticTap(bridge?: FocusBridge) {
  fireHaptic("tap", bridge);
}

export function hapticConfirm(bridge?: FocusBridge) {
  fireHaptic("confirm", bridge);
}

export function hapticHeavy(bridge?: FocusBridge) {
  fireHaptic("heavy", bridge);
}
