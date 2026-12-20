import { useEffect } from "react";
import type { RootTab } from "../components/BottomNav";
import type { TimerPhase } from "../types/focus";

interface UseDesktopShortcutsOptions {
  enabled: boolean;
  activeTab: RootTab;
  isOnTimerWorkspace?: boolean;
  hasPushedRoute: boolean;
  immersiveActive: boolean;
  phase: TimerPhase;
  busyAction: boolean;
  onSelectTab: (tab: RootTab) => void;
  onOpenMatters?: () => void;
  onOpenSettings?: () => void;
  onStart: () => void | Promise<void>;
  onPause: () => void | Promise<void>;
  onResume: () => void | Promise<void>;
}

const TAB_HOTKEYS: Record<string, RootTab> = {
  "1": "timer",
  "2": "history",
  "3": "stats",
  "4": "me",
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

function hasOpenModal(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector('[role="dialog"], [role="alertdialog"]')
  );
}

// Desktop keyboard shortcuts stay inactive inside editable controls and open modals.
// Escape is intentionally NOT handled here because useAndroidBack owns LIFO dismissal
// across modals -> immersive fullscreen -> pushed routes -> root tab.
// See ADR 2026-12-20-responsive-desktop-shell-and-keyboard-focus.
export function useDesktopShortcuts({
  enabled,
  activeTab,
  isOnTimerWorkspace,
  hasPushedRoute,
  immersiveActive,
  phase,
  busyAction,
  onSelectTab,
  onOpenMatters,
  onOpenSettings,
  onStart,
  onPause,
  onResume,
}: UseDesktopShortcutsOptions) {
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey) return;
      if (isEditableTarget(event.target) || hasOpenModal()) return;

      // Ctrl/Cmd + 1..5 / Comma switches desktop workspaces outside immersive fullscreen.
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey) {
        if (immersiveActive) return;
        if (event.key === "," || event.key === "5") {
          event.preventDefault();
          if (onOpenSettings) {
            onOpenSettings();
          } else {
            onSelectTab("me");
          }
          return;
        }
        if (event.key === "4" && onOpenMatters) {
          event.preventDefault();
          onOpenMatters();
          return;
        }
        const nextTab = TAB_HOTKEYS[event.key];
        if (nextTab) {
          event.preventDefault();
          onSelectTab(nextTab);
        }
        return;
      }

      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.code !== "Space" && event.key !== " ") return;
      const onTimer =
        isOnTimerWorkspace !== undefined
          ? isOnTimerWorkspace
          : activeTab === "timer" && !hasPushedRoute;
      if (!onTimer || busyAction) return;

      // Allow Space to activate buttons/links normally rather than double-firing timer actions.
      if (
        event.target instanceof HTMLElement &&
        event.target.closest("button, a, [role='tab'], [role='switch']")
      ) {
        return;
      }

      // Grace window deliberately omits Space binding to prevent accidental session ending.
      if (phase === "idle") {
        event.preventDefault();
        void onStart();
      } else if (phase === "focusing" || phase === "overtime") {
        event.preventDefault();
        void onPause();
      } else if (phase === "paused") {
        event.preventDefault();
        void onResume();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    enabled,
    activeTab,
    isOnTimerWorkspace,
    hasPushedRoute,
    immersiveActive,
    phase,
    busyAction,
    onSelectTab,
    onOpenMatters,
    onOpenSettings,
    onStart,
    onPause,
    onResume,
  ]);
}
