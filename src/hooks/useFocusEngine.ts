import { useCallback, useEffect, useRef, useState } from "react";
import {
  getFocusBridge,
  getPreviewStateOverride,
  isTauriRuntime,
  type FocusBridge,
} from "../lib/tauriBridge";
import { playGentleCue } from "../lib/sound";
import {
  DEFAULT_GRACE_SEC,
  DEFAULT_QUICK_DURATIONS_MIN,
  MAX_DURATION_MIN,
  MIN_DURATION_MIN,
  type AppSettings,
  type FinishResult,
  type FocusSession,
  type InterruptReason,
  type PlatformInfo,
  type Tag,
  type TagColorKey,
  type ThemeMode,
  type TimerMode,
  type TimerSnapshot,
} from "../types/focus";

const DEFAULT_PLATFORM_INFO: PlatformInfo = {
  platform: "web",
  isDesktop: false,
  supportsTray: false,
  supportsAlwaysOnTop: false,
  supportsNativeNotification: false,
  supportsAndroidPermissions: false,
  supportsUpdater: false,
};

const DEFAULT_SETTINGS: AppSettings = {
  themeMode: "system",
  graceSec: DEFAULT_GRACE_SEC,
  cueMode: "sound_vibrate",
  keepScreenOn: false,
  lastDurationMin: 25,
  lastTimerMode: "countdown",
  quickDurationsMin: [...DEFAULT_QUICK_DURATIONS_MIN],
  focusModeEnabled: false,
  focusModeDnd: false,
  autoCheckUpdates: true,
  closeToTray: true,
  alwaysOnTop: false,
};

export interface UseFocusEngineOptions {
  onTrayRequestFinish?: () => void;
  onCloseWhileFocusing?: () => void;
}

const THEME_COLORS: Record<"light" | "dark", string> = {
  light: "#f4f5f6",
  dark: "#14171a",
};
let themeSwitchEpoch = 0;

function applyThemeToDocument(mode: ThemeMode): "light" | "dark" {
  const prefersDark =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const resolved: "light" | "dark" =
    mode === "system" ? (prefersDark ? "dark" : "light") : mode;
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    const prev = root.dataset.theme;
    const changed = Boolean(prev) && prev !== resolved;
    if (changed) {
      // Suppress 150ms utility color transitions during the atomic theme swap frame.
      // See ADR 2026-12-19-unified-light-dark-design-language.
      root.dataset.themeSwitching = "true";
    }
    root.dataset.theme = resolved;
    const themeColor = THEME_COLORS[resolved];
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute("content", themeColor);
    });
    if (changed) {
      const epoch = ++themeSwitchEpoch;
      if (
        typeof window !== "undefined" &&
        typeof window.requestAnimationFrame === "function"
      ) {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            if (epoch === themeSwitchEpoch) {
              delete root.dataset.themeSwitching;
            }
          });
        });
      } else {
        delete root.dataset.themeSwitching;
      }
    }
  }
  return resolved;
}

export function useFocusEngine(
  customBridge?: FocusBridge,
  options?: UseFocusEngineOptions
) {
  const bridgeRef = useRef<FocusBridge>(customBridge ?? getFocusBridge());
  const previewState = customBridge ? null : getPreviewStateOverride();
  const onTrayRequestFinishRef = useRef(options?.onTrayRequestFinish);
  onTrayRequestFinishRef.current = options?.onTrayRequestFinish;
  const onCloseWhileFocusingRef = useRef(options?.onCloseWhileFocusing);
  onCloseWhileFocusingRef.current = options?.onCloseWhileFocusing;
  const lastCuePlayedAtRef = useRef(0);

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [platformInfo, setPlatformInfo] = useState<PlatformInfo>(
    DEFAULT_PLATFORM_INFO
  );
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  const [dndGranted, setDndGranted] = useState<boolean>(false);
  const [immersiveActive, setImmersiveActive] = useState<boolean>(false);
  const [tags, setTags] = useState<Tag[]>([]);
  const [interruptReasons, setInterruptReasons] = useState<InterruptReason[]>(
    []
  );
  const [snapshot, setSnapshot] = useState<TimerSnapshot>({
    phase: "idle",
    timerMode: "countdown",
    sessionId: null,
    tagId: null,
    startedAtMs: null,
    plannedSec: 1500,
    graceSec: DEFAULT_GRACE_SEC,
    elapsedFocusSec: 0,
    remainingSec: 1500,
    overtimeSec: 0,
    pausedSec: 0,
    pausedFromPhase: null,
    cueJustTriggered: false,
  });
  const [selectedDurationMin, setSelectedDurationMinState] = useState<number>(25);
  const selectedDurationMinRef = useRef<number>(25);
  const setSelectedDurationMin = useCallback((next: number) => {
    if (!Number.isFinite(next)) return;
    const clamped = Math.max(
      MIN_DURATION_MIN,
      Math.min(MAX_DURATION_MIN, Math.round(next))
    );
    selectedDurationMinRef.current = clamped;
    setSelectedDurationMinState(clamped);
  }, []);
  const [selectedTimerMode, setSelectedTimerModeState] =
    useState<TimerMode>("countdown");
  const [selectedTagId, setSelectedTagId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<boolean>(false);
  const [postFinish, setPostFinish] = useState<{
    session: FocusSession | null;
    discardedShort: boolean;
  } | null>(null);

  const loadAll = useCallback(async () => {
    if (previewState === "loading") {
      setLoading(true);
      setError(null);
      return;
    }
    if (previewState === "error") {
      setLoading(false);
      setError("暂时无法读取本地专注数据，请重试。");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [
        loadedSettings,
        loadedTags,
        loadedReasons,
        loadedSnap,
        reminderStatus,
        loadedPlatform,
      ] = await Promise.all([
        bridgeRef.current.getSettings(),
        bridgeRef.current.listTags(),
        bridgeRef.current.listInterruptReasons(),
        bridgeRef.current.getTimerSnapshot(),
        bridgeRef.current.getBackgroundReminderStatus().catch(() => null),
        bridgeRef.current.getPlatformInfo().catch(() => DEFAULT_PLATFORM_INFO),
      ]);
      setPlatformInfo(loadedPlatform);
      setSettings(loadedSettings);
      settingsRef.current = loadedSettings;
      setDndGranted(Boolean(reminderStatus?.supported && reminderStatus?.dndGranted));
      setTags(loadedTags);
      setInterruptReasons(loadedReasons);
      setSnapshot(loadedSnap);
      selectedDurationMinRef.current = loadedSettings.lastDurationMin;
      setSelectedDurationMinState(loadedSettings.lastDurationMin);
      setSelectedTimerModeState(loadedSettings.lastTimerMode);
      if (loadedSnap.phase !== "idle") {
        setSelectedTagId(loadedSnap.tagId);
        // Cold relaunch into an active session restores immersive view when Focus Mode is enabled.
        // See ADR 2026-12-18-immersive-focus-mode-and-dnd.
        setImmersiveActive(loadedSettings.focusModeEnabled);
      } else {
        setImmersiveActive(false);
      }
      const resolved = applyThemeToDocument(loadedSettings.themeMode);
      void bridgeRef.current.setSystemBarsTheme(resolved === "dark").catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : "暂时无法读取本地专注数据");
    } finally {
      setLoading(false);
    }
  }, [previewState]);

  // Silent refresh after background sync pull avoids flashing full-screen loading skeletons.
  // See ADR 2026-12-19-self-hosted-account-and-sync.
  const refreshLocalData = useCallback(async () => {
    if (previewState === "loading" || previewState === "error") return;
    try {
      const [loadedSettings, loadedTags, loadedReasons, loadedSnap] =
        await Promise.all([
          bridgeRef.current.getSettings(),
          bridgeRef.current.listTags(),
          bridgeRef.current.listInterruptReasons(),
          bridgeRef.current.getTimerSnapshot(),
        ]);
      setSettings(loadedSettings);
      settingsRef.current = loadedSettings;
      setTags(loadedTags);
      setInterruptReasons(loadedReasons);
      setSnapshot(loadedSnap);
      if (loadedSnap.phase === "idle") {
        selectedDurationMinRef.current = loadedSettings.lastDurationMin;
        setSelectedDurationMinState(loadedSettings.lastDurationMin);
        setSelectedTimerModeState(loadedSettings.lastTimerMode);
      }
    } catch {
      // Non-fatal background refresh failure; next manual reload or tick recovers.
    }
  }, [previewState]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    if (previewState === "loading" || previewState === "error") return;
    const syncDndStatus = () => {
      void bridgeRef.current
        .getBackgroundReminderStatus()
        .then((status) => {
          setDndGranted(Boolean(status.supported && status.dndGranted));
        })
        .catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") syncDndStatus();
    };
    window.addEventListener("focus", syncDndStatus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", syncDndStatus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [previewState]);

  // Listen to Rust desktop runtime events (audio chime, tray updates, close guard).
  // See ADR 2026-12-20-desktop-client-runtime-and-release-pipeline.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    const unlisteners: Array<() => void> = [];

    void import("@tauri-apps/api/event")
      .then(async ({ listen }) => {
        const list = await Promise.all([
          listen("flowis:cue-triggered", () => {
            const now = Date.now();
            if (now - lastCuePlayedAtRef.current < 1500) return;
            lastCuePlayedAtRef.current = now;
            playGentleCue("sound_vibrate");
          }),
          listen("flowis:timer-updated", () => {
            void refreshLocalData();
          }),
          listen("flowis:settings-updated", () => {
            void refreshLocalData();
          }),
          listen("flowis:tray-request-finish", () => {
            onTrayRequestFinishRef.current?.();
          }),
          listen("flowis:close-while-focusing", () => {
            onCloseWhileFocusingRef.current?.();
          }),
        ]);
        if (!active) {
          list.forEach((fn) => fn());
        } else {
          unlisteners.push(...list);
        }
      })
      .catch(() => {
        // Ignore outside full Tauri event runtime.
      });

    return () => {
      active = false;
      unlisteners.forEach((fn) => fn());
    };
  }, [refreshLocalData]);

  useEffect(() => {
    const syncTheme = (mode: ThemeMode) => {
      const resolved = applyThemeToDocument(mode);
      void bridgeRef.current.setSystemBarsTheme(resolved === "dark").catch(() => {});
    };
    syncTheme(settings.themeMode);
    if (
      settings.themeMode !== "system" ||
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => syncTheme("system");
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, [settings.themeMode]);

  const refreshSnapshot = useCallback(async () => {
    if (previewState === "loading" || previewState === "error") return;
    try {
      const next = await bridgeRef.current.getTimerSnapshot();
      setSnapshot(next);
      if (next.cueJustTriggered && !isTauriRuntime()) {
        playGentleCue(settings.cueMode);
      }
    } catch {
      // Non-fatal tick read failure; next tick or explicit action recovers.
    }
  }, [previewState, settings.cueMode]);

  // Poll authoritative Rust snapshot while a session is active, and immediately on resume visibility.
  useEffect(() => {
    if (snapshot.phase === "idle") return;
    const id = window.setInterval(() => {
      void refreshSnapshot();
    }, 500);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshSnapshot();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [snapshot.phase, refreshSnapshot]);

  const start = useCallback(async () => {
    setBusyAction(true);
    setError(null);
    setPostFinish(null);
    try {
      const mode = selectedTimerMode;
      const durationMin = selectedDurationMinRef.current;
      const next =
        mode === "count_up"
          ? await bridgeRef.current.startCountUp(selectedTagId)
          : await bridgeRef.current.startFocus(durationMin, selectedTagId);
      setSnapshot(next);
      setSettings((prev) => {
        const updated = {
          ...prev,
          lastTimerMode: mode,
          lastDurationMin:
            mode === "countdown" ? durationMin : prev.lastDurationMin,
        };
        settingsRef.current = updated;
        return updated;
      });
      if (settingsRef.current.focusModeEnabled) {
        setImmersiveActive(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "启动专注失败");
    } finally {
      setBusyAction(false);
    }
  }, [selectedTimerMode, selectedTagId]);

  const pause = useCallback(async () => {
    setBusyAction(true);
    try {
      const next = await bridgeRef.current.pauseFocus();
      setSnapshot(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "暂停失败");
    } finally {
      setBusyAction(false);
    }
  }, []);

  const resume = useCallback(async () => {
    setBusyAction(true);
    try {
      const next = await bridgeRef.current.resumeFocus();
      setSnapshot(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "继续失败");
    } finally {
      setBusyAction(false);
    }
  }, []);

  const finish = useCallback(
    async (
      interruptReasonId: string | null = null,
      note: string | null = null
    ): Promise<FinishResult | null> => {
      setBusyAction(true);
      setError(null);
      try {
        const res = await bridgeRef.current.finishFocus(
          interruptReasonId,
          note
        );
        const nextSnap = await bridgeRef.current.getTimerSnapshot();
        setImmersiveActive(false);
        setSnapshot(nextSnap);
        setPostFinish({
          session: res.session,
          discardedShort: res.discardedShort,
        });
        return res;
      } catch (e) {
        setError(e instanceof Error ? e.message : "保存专注记录失败，请重试");
        return null;
      } finally {
        setBusyAction(false);
      }
    },
    []
  );

  const selectTag = useCallback(
    async (tagId: string | null) => {
      setSelectedTagId(tagId);
      if (snapshot.phase !== "idle") {
        try {
          const next = await bridgeRef.current.updateActiveTag(tagId);
          setSnapshot(next);
        } catch (e) {
          setError(e instanceof Error ? e.message : "更新事项失败");
        }
      }
    },
    [snapshot.phase]
  );

  const assignPostFinishTag = useCallback(
    async (sessionId: string, tagId: string | null) => {
      try {
        const updated = await bridgeRef.current.updateSessionTag(
          sessionId,
          tagId
        );
        setPostFinish((prev) =>
          prev ? { ...prev, session: updated } : null
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : "补选事项失败");
      }
    },
    []
  );

  const createTag = useCallback(
    async (name: string, colorKey: TagColorKey): Promise<Tag> => {
      const created = await bridgeRef.current.createTag(name, colorKey);
      setTags((prev) => [...prev, created]);
      return created;
    },
    []
  );

  const updateTag = useCallback(
    async (id: string, name: string, colorKey: TagColorKey): Promise<Tag> => {
      const updated = await bridgeRef.current.updateTag(id, name, colorKey);
      setTags((prev) => prev.map((t) => (t.id === id ? updated : t)));
      return updated;
    },
    []
  );

  const archiveTag = useCallback(
    async (id: string, archived: boolean): Promise<Tag> => {
      const updated = await bridgeRef.current.setTagArchived(id, archived);
      setTags((prev) => prev.map((t) => (t.id === id ? updated : t)));
      if (archived && snapshot.phase === "idle") {
        setSelectedTagId((prev) => (prev === id ? null : prev));
      }
      return updated;
    },
    [snapshot.phase]
  );

  const reorderTags = useCallback(async (ids: string[]): Promise<Tag[]> => {
    const next = await bridgeRef.current.reorderTags(ids);
    setTags(next);
    return next;
  }, []);

  const deleteTag = useCallback(async (id: string) => {
    await bridgeRef.current.deleteTag(id);
    setTags((prev) => prev.filter((t) => t.id !== id));
    setSelectedTagId((prev) => (prev === id ? null : prev));
    const nextSnap = await bridgeRef.current.getTimerSnapshot();
    setSnapshot(nextSnap);
  }, []);

  const createInterruptReason = useCallback(
    async (name: string): Promise<InterruptReason> => {
      const created = await bridgeRef.current.createInterruptReason(name);
      setInterruptReasons((prev) => [...prev, created]);
      return created;
    },
    []
  );

  const updateInterruptReason = useCallback(
    async (id: string, name: string): Promise<InterruptReason> => {
      const updated = await bridgeRef.current.updateInterruptReason(id, name);
      setInterruptReasons((prev) =>
        prev.map((r) => (r.id === id ? updated : r))
      );
      return updated;
    },
    []
  );

  const archiveInterruptReason = useCallback(
    async (id: string, archived: boolean): Promise<InterruptReason> => {
      const updated = await bridgeRef.current.setInterruptReasonArchived(
        id,
        archived
      );
      setInterruptReasons((prev) =>
        prev.map((r) => (r.id === id ? updated : r))
      );
      return updated;
    },
    []
  );

  const reorderInterruptReasons = useCallback(
    async (ids: string[]): Promise<InterruptReason[]> => {
      const next = await bridgeRef.current.reorderInterruptReasons(ids);
      setInterruptReasons(next);
      return next;
    },
    []
  );

  const deleteInterruptReason = useCallback(async (id: string) => {
    await bridgeRef.current.deleteInterruptReason(id);
    setInterruptReasons((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const saveSettings = useCallback(async (next: AppSettings) => {
    const saved = await bridgeRef.current.updateSettings(next);
    settingsRef.current = saved;
    setSettings(saved);
    setSelectedTimerModeState(saved.lastTimerMode);
    applyThemeToDocument(saved.themeMode);
  }, []);

  const setSelectedTimerMode = useCallback(
    async (mode: TimerMode) => {
      setSelectedTimerModeState(mode);
      if (settingsRef.current.lastTimerMode === mode) return;
      try {
        await saveSettings({
          ...settingsRef.current,
          lastTimerMode: mode,
        });
      } catch {
        // Non-fatal mode preference save failure; active session start also persists it.
      }
    },
    [saveSettings]
  );

  const toggleFocusMode = useCallback(async () => {
    const next: AppSettings = {
      ...settingsRef.current,
      focusModeEnabled: !settingsRef.current.focusModeEnabled,
    };
    await saveSettings(next);
  }, [saveSettings]);

  const toggleKeepScreenOn = useCallback(async () => {
    const next: AppSettings = {
      ...settingsRef.current,
      keepScreenOn: !settingsRef.current.keepScreenOn,
    };
    await saveSettings(next);
  }, [saveSettings]);

  const toggleAlwaysOnTop = useCallback(async () => {
    const nextVal = !settingsRef.current.alwaysOnTop;
    const next: AppSettings = {
      ...settingsRef.current,
      alwaysOnTop: nextVal,
    };
    await saveSettings(next);
    await bridgeRef.current.setAlwaysOnTop(nextVal).catch(() => {});
  }, [saveSettings]);

  const hideToTray = useCallback(async () => {
    await bridgeRef.current.hideToTray().catch(() => {});
  }, []);

  const exitApp = useCallback(async () => {
    await bridgeRef.current.exitApp().catch(() => {});
  }, []);

  const enterImmersive = useCallback(() => {
    setImmersiveActive(true);
  }, []);

  const exitImmersive = useCallback(() => {
    setImmersiveActive(false);
  }, []);

  const dismissPostFinish = useCallback(() => setPostFinish(null), []);

  const dndActive =
    snapshot.phase !== "idle" &&
    settings.focusModeEnabled &&
    settings.focusModeDnd &&
    dndGranted;

  return {
    bridge: bridgeRef.current,
    loading,
    error,
    platformInfo,
    settings,
    dndGranted,
    dndActive,
    immersiveActive,
    tags,
    interruptReasons,
    snapshot,
    selectedDurationMin,
    setSelectedDurationMin,
    selectedTimerMode,
    setSelectedTimerMode,
    selectedTagId,
    busyAction,
    postFinish,
    reload: loadAll,
    refreshLocalData,
    start,
    pause,
    resume,
    finish,
    selectTag,
    assignPostFinishTag,
    createTag,
    updateTag,
    archiveTag,
    reorderTags,
    deleteTag,
    createInterruptReason,
    updateInterruptReason,
    archiveInterruptReason,
    reorderInterruptReasons,
    deleteInterruptReason,
    saveSettings,
    toggleFocusMode,
    toggleKeepScreenOn,
    toggleAlwaysOnTop,
    hideToTray,
    exitApp,
    enterImmersive,
    exitImmersive,
    dismissPostFinish,
  };
}
