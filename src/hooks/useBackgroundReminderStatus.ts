import { useCallback, useEffect, useState } from "react";
import type { FocusBridge } from "../lib/tauriBridge";
import type { BackgroundReminderStatus } from "../types/focus";

export function useBackgroundReminderStatus(bridge: FocusBridge) {
  const [status, setStatus] = useState<BackgroundReminderStatus | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await bridge.getBackgroundReminderStatus();
      setStatus(next);
    } catch {
      // Non-fatal on platforms without background status APIs.
    }
  }, [bridge]);

  useEffect(() => {
    void refresh();
    const onResume = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [refresh]);

  return { status, refresh };
}
