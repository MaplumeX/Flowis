import { useEffect, useRef } from "react";
import { getFocusBridge, type FocusBridge } from "../lib/tauriBridge";

export const ANDROID_BACK_EVENT = "flowis:android-back";

interface BackEntry {
  id: number;
  handler: () => void;
}

// Centralized LIFO stack guarantees the topmost modal sheet dismisses before underlying
// routes, and disables Android back interception at the root view so predictive back works.
// See ADR 2026-12-18-android-native-interaction-and-motion.
const stack: BackEntry[] = [];
let nextId = 1;
let listenersAttached = false;
let lastInterceptState: boolean | null = null;
let activeBridge: FocusBridge | null = null;

function syncIntercept(bridge: FocusBridge) {
  const enabled = stack.length > 0;
  if (lastInterceptState === enabled && activeBridge === bridge) return;
  lastInterceptState = enabled;
  activeBridge = bridge;
  void bridge.setBackIntercept(enabled).catch(() => {
    // Non-fatal outside Android WebView.
  });
}

function handleTopBack() {
  const top = stack[stack.length - 1];
  if (top) {
    top.handler();
  }
}

function onAndroidBack() {
  handleTopBack();
}

function onEscapeKeyDown(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.isComposing || stack.length === 0) return;
  e.preventDefault();
  handleTopBack();
}

function ensureGlobalListeners() {
  if (listenersAttached || typeof window === "undefined") return;
  listenersAttached = true;
  window.addEventListener(ANDROID_BACK_EVENT, onAndroidBack);
  window.addEventListener("keydown", onEscapeKeyDown);
}

function cleanupGlobalListenersIfEmpty() {
  if (!listenersAttached || stack.length > 0 || typeof window === "undefined") {
    return;
  }
  listenersAttached = false;
  window.removeEventListener(ANDROID_BACK_EVENT, onAndroidBack);
  window.removeEventListener("keydown", onEscapeKeyDown);
}

export function useAndroidBack(
  active: boolean,
  onBack: () => void,
  bridge?: FocusBridge
) {
  const handlerRef = useRef(onBack);
  handlerRef.current = onBack;

  useEffect(() => {
    if (!active) return;
    const resolvedBridge = bridge ?? getFocusBridge();
    const entry: BackEntry = {
      id: nextId++,
      handler: () => handlerRef.current(),
    };
    stack.push(entry);
    ensureGlobalListeners();
    syncIntercept(resolvedBridge);

    return () => {
      const idx = stack.findIndex((item) => item.id === entry.id);
      if (idx !== -1) {
        stack.splice(idx, 1);
      }
      syncIntercept(resolvedBridge);
      cleanupGlobalListenersIfEmpty();
    };
  }, [active, bridge]);
}
