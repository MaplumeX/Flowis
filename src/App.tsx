import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { BottomNav, type RootTab } from "./components/BottomNav";
import { CloseFocusConfirmDialog } from "./components/CloseFocusConfirmDialog";
import {
  DesktopSidebar,
  type DesktopDestination,
} from "./components/DesktopSidebar";
import { MatterPickerDialog } from "./components/MatterPickerDialog";
import {
  SnackbarHost,
  resolveActiveSnackbar,
} from "./components/SnackbarHost";
import { TopBar, type PushedRoute } from "./components/TopBar";
import { useAccountSync } from "./hooks/useAccountSync";
import { useAndroidBack } from "./hooks/useAndroidBack";
import { useAppUpdater } from "./hooks/useAppUpdater";
import { useDesktopShortcuts } from "./hooks/useDesktopShortcuts";
import { useFocusEngine } from "./hooks/useFocusEngine";
import { useIsWideViewport } from "./hooks/useIsWideViewport";
import { hapticTap } from "./lib/haptics";
import {
  DECK_POP_TRANSITION,
  DECK_PUSHED_SCREEN_VARIANTS,
  DECK_PUSH_TRANSITION,
  DECK_ROOT_SCREEN_VARIANTS,
  TAB_SWAP_VARIANTS,
} from "./lib/motion";
import { AboutView } from "./views/AboutView";
import { AccountView } from "./views/AccountView";
import {
  DesktopSettingsView,
  type DesktopSettingsSection,
} from "./views/DesktopSettingsView";
import { HistoryView } from "./views/HistoryView";
import { InterruptReasonsView } from "./views/InterruptReasonsView";
import { MattersView } from "./views/MattersView";
import { MeView } from "./views/MeView";
import { SettingsDisplayView } from "./views/SettingsDisplayView";
import { SettingsFocusView } from "./views/SettingsFocusView";
import { SettingsSystemView } from "./views/SettingsSystemView";
import { StatsView } from "./views/StatsView";
import type { FocusSession, SessionStatusFilter } from "./types/focus";
import { TimerView } from "./views/TimerView";

interface NavigationState {
  tab: RootTab;
  stack: PushedRoute[];
}

interface HistoryDrilldownFilter {
  tagId: string | null;
  statusFilter?: SessionStatusFilter;
  interruptReasonId?: string | null;
}

const DESKTOP_VIEW_VARIANTS = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.12 } },
  exit: { opacity: 0, transition: { duration: 0.08 } },
};

function deriveDesktopView(nav: NavigationState): {
  destination: DesktopDestination;
  settingsSection: DesktopSettingsSection;
  historyFromStats: boolean;
} {
  const top = nav.stack[nav.stack.length - 1];
  if (top === "matters") {
    return {
      destination: "matters",
      settingsSection: "focus",
      historyFromStats: false,
    };
  }
  if (top === "history") {
    return {
      destination: "history",
      settingsSection: "focus",
      historyFromStats: nav.tab === "stats",
    };
  }
  if (top === "settings-interrupt-reasons") {
    return {
      destination: "settings",
      settingsSection: "interrupt-reasons",
      historyFromStats: false,
    };
  }
  if (top === "settings-display") {
    return {
      destination: "settings",
      settingsSection: "display",
      historyFromStats: false,
    };
  }
  if (top === "account") {
    return {
      destination: "settings",
      settingsSection: "account",
      historyFromStats: false,
    };
  }
  if (top === "about") {
    return {
      destination: "settings",
      settingsSection: "about",
      historyFromStats: false,
    };
  }
  if (top === "settings-focus" || top === "settings-system" || nav.tab === "me") {
    return {
      destination: "settings",
      settingsSection: "focus",
      historyFromStats: false,
    };
  }
  return {
    destination: nav.tab,
    settingsSection: "focus",
    historyFromStats: false,
  };
}

function readInitialNavigation(): NavigationState {
  if (typeof window === "undefined") {
    return { tab: "timer", stack: [] };
  }
  const hashBase = window.location.hash.split("?")[0];
  if (hashBase === "#history") return { tab: "history", stack: [] };
  if (hashBase === "#stats") return { tab: "stats", stack: [] };
  if (hashBase === "#me" || hashBase === "#settings") {
    return { tab: "me", stack: [] };
  }
  if (hashBase === "#matters") return { tab: "me", stack: ["matters"] };
  if (hashBase === "#account") return { tab: "me", stack: ["account"] };
  if (hashBase === "#about") return { tab: "me", stack: ["about"] };
  if (hashBase === "#settings/focus") {
    return { tab: "me", stack: ["settings-focus"] };
  }
  if (hashBase === "#settings/interrupt-reasons") {
    return {
      tab: "me",
      stack: ["settings-focus", "settings-interrupt-reasons"],
    };
  }
  if (hashBase === "#settings/display") {
    return { tab: "me", stack: ["settings-display"] };
  }
  if (hashBase === "#settings/system") {
    return { tab: "me", stack: ["settings-system"] };
  }
  return { tab: "timer", stack: [] };
}

function hashForDestination(destination: RootTab | PushedRoute): string {
  switch (destination) {
    case "timer":
      return "";
    case "settings-focus":
      return "#settings/focus";
    case "settings-interrupt-reasons":
      return "#settings/interrupt-reasons";
    case "settings-display":
      return "#settings/display";
    case "settings-system":
      return "#settings/system";
    default:
      return `#${destination}`;
  }
}

function syncHashForDestination(destination: RootTab | PushedRoute) {
  if (typeof window === "undefined") return;
  const targetHash = hashForDestination(destination);
  const currentBase = window.location.hash.split("?")[0];
  if (currentBase !== targetHash) {
    const querySuffix = window.location.hash.includes("?")
      ? `?${window.location.hash.split("?")[1]}`
      : "";
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}${targetHash}${targetHash ? querySuffix : ""}`
    );
  }
}

export default function App() {
  const isWide = useIsWideViewport();
  const [nav, setNav] = useState<NavigationState>(readInitialNavigation);
  const [trayFinishSignal, setTrayFinishSignal] = useState(0);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);

  const handleTrayRequestFinish = useCallback(() => {
    setNav(() => {
      syncHashForDestination("timer");
      return { tab: "timer", stack: [] };
    });
    setTrayFinishSignal((n) => n + 1);
  }, []);

  const handleCloseWhileFocusing = useCallback(() => {
    setCloseConfirmOpen(true);
  }, []);

  const engine = useFocusEngine(undefined, {
    onTrayRequestFinish: handleTrayRequestFinish,
    onCloseWhileFocusing: handleCloseWhileFocusing,
  });
  const [drilldownHistoryFilter, setDrilldownHistoryFilter] =
    useState<HistoryDrilldownFilter>({ tagId: null });
  const [tabHistoryBackfillOpen, setTabHistoryBackfillOpen] = useState(false);
  const [pushedHistoryBackfillOpen, setPushedHistoryBackfillOpen] =
    useState(false);
  const [postFinishPickerOpen, setPostFinishPickerOpen] = useState(false);
  const [updateAutoHiddenVersion, setUpdateAutoHiddenVersion] = useState<
    string | null
  >(null);
  const [deletedSessionUndo, setDeletedSessionUndo] =
    useState<FocusSession | null>(null);
  const [undoError, setUndoError] = useState<string | null>(null);
  const [historyRefreshTick, setHistoryRefreshTick] = useState(0);

  const activeTab = nav.tab;
  const pushedStack = nav.stack;

  useEffect(() => {
    const onHashChange = () => {
      const next = readInitialNavigation();
      setNav((prev) => {
        if (
          prev.tab === next.tab &&
          prev.stack.length === next.stack.length &&
          prev.stack.every((item, idx) => item === next.stack[idx])
        ) {
          return prev;
        }
        return next;
      });
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const switchTab = useCallback(
    (nextTab: RootTab) => {
      hapticTap(engine.bridge);
      setNav((prev) => {
        if (prev.tab === nextTab && prev.stack.length === 0) return prev;
        syncHashForDestination(nextTab);
        return { tab: nextTab, stack: [] };
      });
    },
    [engine.bridge]
  );

  const pushRoute = useCallback(
    (next: PushedRoute) => {
      hapticTap(engine.bridge);
      setNav((prev) => {
        const cur = prev.stack[prev.stack.length - 1];
        if (cur === next) return prev;
        syncHashForDestination(next);
        return { ...prev, stack: [...prev.stack, next] };
      });
    },
    [engine.bridge]
  );

  const popRoute = useCallback(() => {
    hapticTap(engine.bridge);
    setNav((prev) => {
      if (prev.stack.length === 0) return prev;
      const nextStack = prev.stack.slice(0, -1);
      const nextDestination =
        nextStack.length > 0 ? nextStack[nextStack.length - 1] : prev.tab;
      syncHashForDestination(nextDestination);
      return { ...prev, stack: nextStack };
    });
  }, [engine.bridge]);

  const openHistoryDrilldown = useCallback(
    (next: HistoryDrilldownFilter) => {
      setDrilldownHistoryFilter(next);
      setPushedHistoryBackfillOpen(false);
      pushRoute("history");
    },
    [pushRoute]
  );

  const isActiveFocus = engine.snapshot.phase !== "idle";
  const isDesktop = engine.platformInfo.isDesktop;
  const accountSync = useAccountSync({
    bridge: engine.bridge,
    settingsLoaded: !engine.loading && !engine.error,
    isActiveFocus,
    onRemoteDataApplied: () => {
      void engine.refreshLocalData();
      setHistoryRefreshTick((tick) => tick + 1);
    },
  });
  const updater = useAppUpdater({
    bridge: engine.bridge,
    autoCheckEnabled: engine.settings.autoCheckUpdates,
    settingsLoaded: !engine.loading && !engine.error,
    isActiveFocus,
    isDesktop,
  });

  const hasAccountAttention = Boolean(
    accountSync.accountState.loggedIn &&
      (accountSync.accountState.sessionExpired ||
        accountSync.accountState.lastSyncError)
  );
  const topIndex = pushedStack.length;
  const topRoute: RootTab | PushedRoute =
    topIndex > 0 ? pushedStack[topIndex - 1] : activeTab;
  const showImmersive =
    engine.immersiveActive && topIndex === 0 && activeTab === "timer" && isActiveFocus;

  useEffect(() => {
    if (!engine.postFinish?.session && postFinishPickerOpen) {
      setPostFinishPickerOpen(false);
    }
  }, [engine.postFinish?.session, postFinishPickerOpen]);

  const activeUpdateVersion =
    updater.showIdleBanner &&
    updater.availableUpdate?.version !== updateAutoHiddenVersion
      ? (updater.availableUpdate?.version ?? null)
      : null;

  const handleSessionDeleted = useCallback((session: FocusSession) => {
    setUndoError(null);
    setDeletedSessionUndo(session);
  }, []);

  const handleUndoDeleteSession = useCallback(async () => {
    if (!deletedSessionUndo) return;
    const target = deletedSessionUndo;
    setDeletedSessionUndo(null);
    try {
      await engine.bridge.restoreSession(target);
      setUndoError(null);
      setHistoryRefreshTick((tick) => tick + 1);
      accountSync.scheduleMutationSync();
    } catch (err) {
      setUndoError(
        err instanceof Error ? err.message : "撤销删除失败，请重试"
      );
    }
  }, [deletedSessionUndo, engine.bridge, accountSync]);

  const activeSnackbar = resolveActiveSnackbar({
    error: engine.error ?? undoError,
    errorActionLabel: engine.error ? "重新加载" : "知道了",
    onReloadError: () => {
      if (engine.error) {
        void engine.reload();
      } else {
        setUndoError(null);
      }
    },
    deletedSession: deletedSessionUndo,
    onUndoDeleteSession: () => void handleUndoDeleteSession(),
    onDismissDeleteUndo: () => setDeletedSessionUndo(null),
    postFinish: engine.postFinish,
    onAssignPostFinishTag: () => setPostFinishPickerOpen(true),
    onDismissPostFinish: engine.dismissPostFinish,
    updateVersion: activeUpdateVersion,
    suppressUpdate: topRoute === "about" || showImmersive,
    onOpenUpdate: () => {
      if (updater.availableUpdate?.version) {
        setUpdateAutoHiddenVersion(updater.availableUpdate.version);
      }
      pushRoute("about");
    },
    onAutoHideUpdate: () => {
      if (updater.availableUpdate?.version) {
        setUpdateAutoHiddenVersion(updater.availableUpdate.version);
      }
    },
    onDismissUpdate: updater.dismissBanner,
  });

  const openDesktopDestination = useCallback(
    (dest: DesktopDestination) => {
      hapticTap(engine.bridge);
      if (dest === "matters") {
        syncHashForDestination("matters");
        setNav({ tab: "me", stack: ["matters"] });
      } else if (dest === "settings") {
        syncHashForDestination("settings-focus");
        setNav({ tab: "me", stack: ["settings-focus"] });
      } else {
        syncHashForDestination(dest);
        setNav({ tab: dest, stack: [] });
      }
    },
    [engine.bridge]
  );

  const openDesktopSettingsSection = useCallback(
    (section: DesktopSettingsSection) => {
      hapticTap(engine.bridge);
      const route: PushedRoute =
        section === "interrupt-reasons"
          ? "settings-interrupt-reasons"
          : section === "display"
            ? "settings-display"
            : section === "account"
              ? "account"
              : section === "about"
                ? "about"
                : "settings-focus";
      syncHashForDestination(route);
      setNav({ tab: "me", stack: [route] });
    },
    [engine.bridge]
  );

  const desktopView = deriveDesktopView(nav);
  const activeMatterCount = engine.tags.filter(
    (t) => t.archivedAtMs === null
  ).length;

  // Clear BottomNav (65px with top hairline) on narrow screens, and sit cleanly inside the
  // right desktop stage shell on >= 768px screens while clearing TimerView's bottom CTA stack.
  // See ADR 2026-12-19-floating-snackbar-host, ADR 2026-12-19-bottom-tab-navigation-and-me-hub,
  // and ADR 2026-12-20-responsive-desktop-shell-and-keyboard-focus.
  const snackbarBottomOffset = isWide
    ? showImmersive
      ? "24px"
      : desktopView.destination === "timer"
        ? !engine.loading && !isActiveFocus
          ? "168px"
          : "126px"
        : "24px"
    : topIndex > 0 || showImmersive
      ? "max(16px, env(safe-area-inset-bottom))"
      : activeTab === "timer"
        ? !engine.loading && !isActiveFocus
          ? "calc(env(safe-area-inset-bottom) + 218px)"
          : "calc(env(safe-area-inset-bottom) + 164px)"
        : "calc(env(safe-area-inset-bottom) + 77px)";

  useDesktopShortcuts({
    enabled: !engine.loading && !closeConfirmOpen,
    activeTab,
    isOnTimerWorkspace: isWide
      ? desktopView.destination === "timer"
      : activeTab === "timer" && topIndex === 0,
    hasPushedRoute: topIndex > 0,
    immersiveActive: showImmersive,
    phase: engine.snapshot.phase,
    busyAction: engine.busyAction,
    onSelectTab: switchTab,
    onOpenMatters: isWide ? () => openDesktopDestination("matters") : undefined,
    onOpenSettings: isWide
      ? () => openDesktopDestination("settings")
      : undefined,
    onStart: engine.start,
    onPause: engine.pause,
    onResume: engine.resume,
  });

  // LIFO back priority: modal/sheet > immersive fullscreen > pushed route > non-timer tab -> timer.
  // See ADR 2026-12-19-bottom-tab-navigation-and-me-hub.
  useAndroidBack(
    !isWide && pushedStack.length === 0 && activeTab !== "timer",
    () => switchTab("timer"),
    engine.bridge
  );
  useAndroidBack(
    !isWide && pushedStack.length > 0,
    popRoute,
    engine.bridge
  );
  // Register immersive exit above root so Android Back / Esc leaves fullscreen first.
  // See ADR 2026-12-18-immersive-focus-mode-and-dnd.
  useAndroidBack(showImmersive, engine.exitImmersive, engine.bridge);

  useEffect(() => {
    void engine.bridge.setImmersiveMode(showImmersive).catch(() => {});
    return () => {
      if (showImmersive) {
        void engine.bridge.setImmersiveMode(false).catch(() => {});
      }
    };
  }, [engine.bridge, showImmersive]);

  const handleSaveSettings = useCallback(
    async (next: typeof engine.settings) => {
      await engine.saveSettings(next);
      accountSync.scheduleMutationSync();
    },
    [engine.saveSettings, accountSync]
  );

  const handleFinishSession = useCallback(
    async (interruptReasonId?: string | null, note?: string | null) => {
      const res = await engine.finish(interruptReasonId, note);
      if (res?.saved) {
        accountSync.scheduleMutationSync();
      }
      return res;
    },
    [engine.finish, accountSync]
  );

  const handleCreateInterruptReason = useCallback(
    async (name: string) => {
      const created = await engine.createInterruptReason(name);
      accountSync.scheduleMutationSync();
      return created;
    },
    [engine.createInterruptReason, accountSync]
  );

  const handleUpdateInterruptReason = useCallback(
    async (id: string, name: string) => {
      const updated = await engine.updateInterruptReason(id, name);
      accountSync.scheduleMutationSync();
      return updated;
    },
    [engine.updateInterruptReason, accountSync]
  );

  const handleArchiveInterruptReason = useCallback(
    async (id: string, archived: boolean) => {
      const updated = await engine.archiveInterruptReason(id, archived);
      accountSync.scheduleMutationSync();
      return updated;
    },
    [engine.archiveInterruptReason, accountSync]
  );

  const handleReorderInterruptReasons = useCallback(
    async (ids: string[]) => {
      const next = await engine.reorderInterruptReasons(ids);
      accountSync.scheduleMutationSync();
      return next;
    },
    [engine.reorderInterruptReasons, accountSync]
  );

  const handleDeleteInterruptReason = useCallback(
    async (id: string) => {
      await engine.deleteInterruptReason(id);
      accountSync.scheduleMutationSync();
    },
    [engine.deleteInterruptReason, accountSync]
  );

  const renderMattersContent = () => (
    <MattersView
      bridge={engine.bridge}
      tags={engine.tags}
      loading={engine.loading}
      error={engine.error}
      onCreateTag={async (name, colorKey) => {
        const created = await engine.createTag(name, colorKey);
        accountSync.scheduleMutationSync();
        return created;
      }}
      onUpdateTag={async (id, name, colorKey) => {
        const updated = await engine.updateTag(id, name, colorKey);
        accountSync.scheduleMutationSync();
        return updated;
      }}
      onArchiveTag={async (id, archived) => {
        const updated = await engine.archiveTag(id, archived);
        accountSync.scheduleMutationSync();
        return updated;
      }}
      onReorderTags={async (ids) => {
        const reordered = await engine.reorderTags(ids);
        accountSync.scheduleMutationSync();
        return reordered;
      }}
      onDeleteTag={async (id) => {
        await engine.deleteTag(id);
        accountSync.scheduleMutationSync();
      }}
      onReload={engine.reload}
    />
  );

  return (
    <MotionConfig reducedMotion="user">
      <main
        className="app-viewport"
        data-immersive={showImmersive ? "true" : undefined}
      >
        {isWide ? (
          <>
            {!showImmersive && (
              <DesktopSidebar
                activeDestination={desktopView.destination}
                activeMatterCount={activeMatterCount}
                snapshot={engine.snapshot}
                receded={isActiveFocus && desktopView.destination === "timer"}
                hasUpdate={updater.hasUpdate}
                accountState={accountSync.accountState}
                accountSyncing={accountSync.syncing}
                supportsAlwaysOnTop={engine.platformInfo.supportsAlwaysOnTop}
                alwaysOnTop={engine.settings.alwaysOnTop}
                onSelectDestination={openDesktopDestination}
                onOpenAccountSettings={() => openDesktopSettingsSection("account")}
                onToggleAlwaysOnTop={() => {
                  hapticTap(engine.bridge);
                  void engine.toggleAlwaysOnTop();
                }}
              />
            )}

            <div className="app-stage-shell">
              <div className="app-screen z-0">
                {!showImmersive && (
                  <TopBar
                    view={desktopView.destination}
                    variant="root"
                    receded={desktopView.destination === "timer" && isActiveFocus}
                    activeFocus={desktopView.destination === "timer" && isActiveFocus}
                    hideRootWordmark
                    onEnterImmersive={engine.enterImmersive}
                    onBackfill={
                      desktopView.destination === "history"
                        ? () => {
                            hapticTap(engine.bridge);
                            if (desktopView.historyFromStats) {
                              setPushedHistoryBackfillOpen(true);
                            } else {
                              setTabHistoryBackfillOpen(true);
                            }
                          }
                        : undefined
                    }
                  />
                )}
                <div className="app-screen-body app-screen-body-tab">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.div
                      key={desktopView.destination}
                      variants={DESKTOP_VIEW_VARIANTS}
                      initial="initial"
                      animate="animate"
                      exit="exit"
                      className="flex flex-1 flex-col"
                    >
                      {desktopView.destination === "timer" ? (
                        <TimerView
                          loading={engine.loading}
                          tags={engine.tags}
                          interruptReasons={engine.interruptReasons}
                          snapshot={engine.snapshot}
                          selectedDurationMin={engine.selectedDurationMin}
                          selectedTimerMode={engine.selectedTimerMode}
                          quickDurationsMin={engine.settings.quickDurationsMin}
                          selectedTagId={engine.selectedTagId}
                          busyAction={engine.busyAction}
                          focusModeEnabled={engine.settings.focusModeEnabled}
                          keepScreenOn={engine.settings.keepScreenOn}
                          isDesktop={isDesktop}
                          immersiveActive={showImmersive}
                          dndActive={engine.dndActive}
                          trayFinishSignal={trayFinishSignal}
                          onChangeDuration={engine.setSelectedDurationMin}
                          onChangeTimerMode={engine.setSelectedTimerMode}
                          onStart={engine.start}
                          onPause={engine.pause}
                          onResume={engine.resume}
                          onFinish={handleFinishSession}
                          onCreateInterruptReason={handleCreateInterruptReason}
                          onSelectTag={engine.selectTag}
                          onToggleFocusMode={engine.toggleFocusMode}
                          onToggleKeepScreenOn={engine.toggleKeepScreenOn}
                          onExitImmersive={engine.exitImmersive}
                          onOpenMatters={() => openDesktopDestination("matters")}
                        />
                      ) : desktopView.destination === "history" ? (
                        <HistoryView
                          bridge={engine.bridge}
                          tags={engine.tags}
                          interruptReasons={engine.interruptReasons}
                          initialFilter={
                            desktopView.historyFromStats
                              ? drilldownHistoryFilter.tagId
                              : undefined
                          }
                          initialStatusFilter={
                            desktopView.historyFromStats
                              ? drilldownHistoryFilter.statusFilter
                              : undefined
                          }
                          initialInterruptReasonId={
                            desktopView.historyFromStats
                              ? drilldownHistoryFilter.interruptReasonId
                              : undefined
                          }
                          defaultDurationMin={engine.settings.lastDurationMin}
                          quickDurationsMin={engine.settings.quickDurationsMin}
                          backfillOpen={
                            desktopView.historyFromStats
                              ? pushedHistoryBackfillOpen
                              : tabHistoryBackfillOpen
                          }
                          refreshTick={historyRefreshTick}
                          onOpenBackfill={() => {
                            if (desktopView.historyFromStats) {
                              setPushedHistoryBackfillOpen(true);
                            } else {
                              setTabHistoryBackfillOpen(true);
                            }
                          }}
                          onCloseBackfill={() => {
                            if (desktopView.historyFromStats) {
                              setPushedHistoryBackfillOpen(false);
                            } else {
                              setTabHistoryBackfillOpen(false);
                            }
                          }}
                          onSessionDeleted={handleSessionDeleted}
                          onDataMutated={accountSync.scheduleMutationSync}
                          onOpenMatters={() => openDesktopDestination("matters")}
                          onGoToTimer={() => openDesktopDestination("timer")}
                          onReturnToStats={
                            desktopView.historyFromStats
                              ? () => openDesktopDestination("stats")
                              : undefined
                          }
                        />
                      ) : desktopView.destination === "stats" ? (
                        <StatsView
                          bridge={engine.bridge}
                          onSelectMatterHistory={(tagId) =>
                            openHistoryDrilldown({ tagId })
                          }
                          onSelectInterruptReasonHistory={(reasonId) =>
                            openHistoryDrilldown({
                              tagId: null,
                              statusFilter: "early_ended",
                              interruptReasonId: reasonId,
                            })
                          }
                          onGoToTimer={() => openDesktopDestination("timer")}
                        />
                      ) : desktopView.destination === "matters" ? (
                        renderMattersContent()
                      ) : (
                        <DesktopSettingsView
                          activeSection={desktopView.settingsSection}
                          onSelectSection={openDesktopSettingsSection}
                          bridge={engine.bridge}
                          settings={engine.settings}
                          interruptReasons={engine.interruptReasons}
                          platformInfo={engine.platformInfo}
                          loading={engine.loading}
                          error={engine.error}
                          hasUpdate={updater.hasUpdate}
                          hasAccountAttention={hasAccountAttention}
                          isActiveFocus={isActiveFocus}
                          onSaveSettings={handleSaveSettings}
                          onCreateInterruptReason={handleCreateInterruptReason}
                          onUpdateInterruptReason={handleUpdateInterruptReason}
                          onArchiveInterruptReason={handleArchiveInterruptReason}
                          onReorderInterruptReasons={handleReorderInterruptReasons}
                          onDeleteInterruptReason={handleDeleteInterruptReason}
                          onReload={engine.reload}
                          updater={updater}
                          account={accountSync}
                        />
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>

              {/* Floating Material 3 Snackbar host scoped inside right stage shell (z-40) */}
              <SnackbarHost
                item={activeSnackbar}
                bottomOffset={snackbarBottomOffset}
                timerPaused={postFinishPickerOpen}
              />
            </div>
          </>
        ) : (
          <div className="app-stage-shell">
            {/* Root 4-tab shell stays mounted underneath pushed screens for smooth parallax */}
            <motion.div
              variants={DECK_ROOT_SCREEN_VARIANTS}
              initial={false}
              animate={topIndex > 0 ? "covered" : "active"}
              aria-hidden={topIndex > 0}
              className={`app-screen z-0 ${topIndex > 0 ? "pointer-events-none" : ""}`}
            >
              {!showImmersive && (
                <TopBar
                  view={activeTab}
                  variant="root"
                  receded={activeTab === "timer" && isActiveFocus}
                  activeFocus={activeTab === "timer" && isActiveFocus}
                  onEnterImmersive={engine.enterImmersive}
                  onBackfill={
                    activeTab === "history"
                      ? () => {
                          hapticTap(engine.bridge);
                          setTabHistoryBackfillOpen(true);
                        }
                      : undefined
                  }
                />
              )}
              <div
                className={
                  showImmersive
                    ? "app-screen-body"
                    : "app-screen-body app-screen-body-tab"
                }
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={activeTab}
                    variants={TAB_SWAP_VARIANTS}
                    initial="initial"
                    animate="animate"
                    exit="exit"
                    className="flex flex-1 flex-col"
                  >
                    {activeTab === "timer" ? (
                      <TimerView
                        loading={engine.loading}
                        tags={engine.tags}
                        interruptReasons={engine.interruptReasons}
                        snapshot={engine.snapshot}
                        selectedDurationMin={engine.selectedDurationMin}
                        selectedTimerMode={engine.selectedTimerMode}
                        quickDurationsMin={engine.settings.quickDurationsMin}
                        selectedTagId={engine.selectedTagId}
                        busyAction={engine.busyAction}
                        focusModeEnabled={engine.settings.focusModeEnabled}
                        keepScreenOn={engine.settings.keepScreenOn}
                        isDesktop={isDesktop}
                        immersiveActive={showImmersive}
                        dndActive={engine.dndActive}
                        trayFinishSignal={trayFinishSignal}
                        onChangeDuration={engine.setSelectedDurationMin}
                        onChangeTimerMode={engine.setSelectedTimerMode}
                        onStart={engine.start}
                        onPause={engine.pause}
                        onResume={engine.resume}
                        onFinish={handleFinishSession}
                        onCreateInterruptReason={handleCreateInterruptReason}
                        onSelectTag={engine.selectTag}
                        onToggleFocusMode={engine.toggleFocusMode}
                        onToggleKeepScreenOn={engine.toggleKeepScreenOn}
                        onExitImmersive={engine.exitImmersive}
                        onOpenMatters={() => pushRoute("matters")}
                      />
                    ) : activeTab === "history" ? (
                      <HistoryView
                        bridge={engine.bridge}
                        tags={engine.tags}
                        interruptReasons={engine.interruptReasons}
                        defaultDurationMin={engine.settings.lastDurationMin}
                        quickDurationsMin={engine.settings.quickDurationsMin}
                        backfillOpen={tabHistoryBackfillOpen}
                        refreshTick={historyRefreshTick}
                        onOpenBackfill={() => setTabHistoryBackfillOpen(true)}
                        onCloseBackfill={() => setTabHistoryBackfillOpen(false)}
                        onSessionDeleted={handleSessionDeleted}
                        onDataMutated={accountSync.scheduleMutationSync}
                        onOpenMatters={() => pushRoute("matters")}
                        onGoToTimer={() => switchTab("timer")}
                      />
                    ) : activeTab === "stats" ? (
                      <StatsView
                        bridge={engine.bridge}
                        onSelectMatterHistory={(tagId) =>
                          openHistoryDrilldown({ tagId })
                        }
                        onSelectInterruptReasonHistory={(reasonId) =>
                          openHistoryDrilldown({
                            tagId: null,
                            statusFilter: "early_ended",
                            interruptReasonId: reasonId,
                          })
                        }
                        onGoToTimer={() => switchTab("timer")}
                      />
                    ) : (
                      <MeView
                        bridge={engine.bridge}
                        settings={engine.settings}
                        tags={engine.tags}
                        loading={engine.loading}
                        error={engine.error}
                        appVersion={updater.appVersion}
                        hasUpdate={updater.hasUpdate}
                        isDesktop={isDesktop}
                        accountState={accountSync.accountState}
                        accountSyncing={accountSync.syncing}
                        onReload={engine.reload}
                        onOpenAccount={() => pushRoute("account")}
                        onOpenMatters={() => pushRoute("matters")}
                        onOpenSettingsFocus={() => pushRoute("settings-focus")}
                        onOpenSettingsDisplay={() => pushRoute("settings-display")}
                        onOpenSettingsSystem={() => pushRoute("settings-system")}
                        onOpenAbout={() => pushRoute("about")}
                      />
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>

              {!isWide && !showImmersive && (
                <BottomNav
                  activeTab={activeTab}
                  receded={isActiveFocus}
                  hasUpdate={updater.hasUpdate}
                  hasAccountAttention={hasAccountAttention}
                  onSelectTab={switchTab}
                />
              )}

              {/* Subtle dim scrim over root when covered by a pushed secondary screen */}
              <motion.div
                aria-hidden="true"
                initial={false}
                animate={{ opacity: topIndex > 0 ? 1 : 0 }}
                transition={topIndex > 0 ? DECK_PUSH_TRANSITION : DECK_POP_TRANSITION}
                className="pointer-events-none absolute inset-0 z-30"
                style={{ backgroundColor: "var(--surface-deck-dim)" }}
              />
            </motion.div>

            {/* Pushed opaque secondary screens covering right stage shell */}
            <AnimatePresence initial={false}>
              {pushedStack.map((route, offset) => {
                const stackIndex = offset + 1;
                const isCovered = stackIndex < topIndex;
                const screenKey = `${stackIndex}-${route}`;

                return (
                  <motion.div
                    key={screenKey}
                    variants={DECK_PUSHED_SCREEN_VARIANTS}
                    initial="initial"
                    animate={isCovered ? "covered" : "active"}
                    exit="exit"
                    aria-hidden={isCovered}
                    style={{ zIndex: stackIndex * 10 }}
                    className={`app-screen app-screen-pushed ${
                      isCovered ? "pointer-events-none" : ""
                    }`}
                  >
                    <TopBar
                      view={route}
                      variant="pushed"
                      onBack={popRoute}
                      onBackfill={
                        route === "history"
                          ? () => {
                              hapticTap(engine.bridge);
                              setPushedHistoryBackfillOpen(true);
                            }
                          : undefined
                      }
                    />
                    <div className="app-screen-body">
                      {route === "matters" ? (
                        renderMattersContent()
                      ) : route === "history" ? (
                        <HistoryView
                          bridge={engine.bridge}
                          tags={engine.tags}
                          interruptReasons={engine.interruptReasons}
                          initialFilter={drilldownHistoryFilter.tagId}
                          initialStatusFilter={
                            drilldownHistoryFilter.statusFilter
                          }
                          initialInterruptReasonId={
                            drilldownHistoryFilter.interruptReasonId
                          }
                          defaultDurationMin={engine.settings.lastDurationMin}
                          quickDurationsMin={engine.settings.quickDurationsMin}
                          backfillOpen={pushedHistoryBackfillOpen}
                          refreshTick={historyRefreshTick}
                          onOpenBackfill={() =>
                            setPushedHistoryBackfillOpen(true)
                          }
                          onCloseBackfill={() =>
                            setPushedHistoryBackfillOpen(false)
                          }
                          onSessionDeleted={handleSessionDeleted}
                          onDataMutated={accountSync.scheduleMutationSync}
                          onOpenMatters={() => pushRoute("matters")}
                          onGoToTimer={() => switchTab("timer")}
                        />
                      ) : route === "about" ? (
                        <AboutView
                          bridge={engine.bridge}
                          appVersion={updater.appVersion}
                          autoCheckUpdates={engine.settings.autoCheckUpdates}
                          isDesktop={isDesktop}
                          status={updater.status}
                          availableUpdate={updater.availableUpdate}
                          progress={updater.progress}
                          errorMessage={updater.errorMessage}
                          lastCheckedAt={updater.lastCheckedAt}
                          onToggleAutoCheck={async (next) => {
                            await engine.saveSettings({
                              ...engine.settings,
                              autoCheckUpdates: next,
                            });
                          }}
                          onCheckUpdates={() =>
                            updater.checkForUpdates({ silent: false })
                          }
                          onDownloadAndInstall={updater.startDownloadAndInstall}
                          onReopenInstaller={updater.reopenInstaller}
                          onCancelDownload={updater.cancelDownload}
                          onOpenPermissionSettings={
                            updater.openPermissionSettings
                          }
                          onOpenExternalUrl={updater.openExternalUrl}
                        />
                      ) : route === "account" ? (
                        <AccountView
                          bridge={engine.bridge}
                          accountState={accountSync.accountState}
                          syncing={accountSync.syncing}
                          syncError={accountSync.syncError}
                          previewState={accountSync.previewState}
                          isActiveFocus={isActiveFocus}
                          onProbeServer={accountSync.probeServer}
                          onRegister={accountSync.register}
                          onLogin={accountSync.login}
                          onSyncNow={accountSync.syncNow}
                          onLogout={accountSync.logout}
                          onChangePassword={accountSync.changePassword}
                          onListSessions={accountSync.listSessions}
                          onRevokeSession={accountSync.revokeSession}
                          onDeleteAccount={accountSync.deleteAccount}
                        />
                      ) : route === "settings-focus" ? (
                        <SettingsFocusView
                          bridge={engine.bridge}
                          settings={engine.settings}
                          interruptReasons={engine.interruptReasons}
                          isDesktop={isDesktop}
                          loading={engine.loading}
                          error={engine.error}
                          onSave={handleSaveSettings}
                          onOpenInterruptReasons={() =>
                            pushRoute("settings-interrupt-reasons")
                          }
                          onReload={engine.reload}
                        />
                      ) : route === "settings-interrupt-reasons" ? (
                        <InterruptReasonsView
                          bridge={engine.bridge}
                          reasons={engine.interruptReasons}
                          loading={engine.loading}
                          error={engine.error}
                          onCreateReason={handleCreateInterruptReason}
                          onUpdateReason={handleUpdateInterruptReason}
                          onArchiveReason={handleArchiveInterruptReason}
                          onReorderReasons={handleReorderInterruptReasons}
                          onDeleteReason={handleDeleteInterruptReason}
                          onReload={engine.reload}
                        />
                      ) : route === "settings-display" ? (
                        <SettingsDisplayView
                          bridge={engine.bridge}
                          settings={engine.settings}
                          platformInfo={engine.platformInfo}
                          loading={engine.loading}
                          error={engine.error}
                          onSave={handleSaveSettings}
                          onReload={engine.reload}
                        />
                      ) : (
                        <SettingsSystemView bridge={engine.bridge} />
                      )}
                    </div>

                    <motion.div
                      aria-hidden="true"
                      initial={false}
                      animate={{ opacity: isCovered ? 1 : 0 }}
                      transition={
                        isCovered ? DECK_PUSH_TRANSITION : DECK_POP_TRANSITION
                      }
                      className="pointer-events-none absolute inset-0 z-30"
                      style={{ backgroundColor: "var(--surface-deck-dim)" }}
                    />
                  </motion.div>
                );
              })}
            </AnimatePresence>

            {/* Floating Material 3 Snackbar host scoped inside stage shell (z-40) */}
            <SnackbarHost
              item={activeSnackbar}
              bottomOffset={snackbarBottomOffset}
              timerPaused={postFinishPickerOpen}
            />
          </div>
        )}

        {/* Post-finish matter picker sits at z-50 above the floating Snackbar and pauses its timer */}
        <MatterPickerDialog
          open={postFinishPickerOpen && Boolean(engine.postFinish?.session)}
          title="为刚才的专注补选事项"
          tags={engine.tags}
          selectedTagId={engine.postFinish?.session?.tagId ?? null}
          onSelect={async (tagId) => {
            if (engine.postFinish?.session) {
              await engine.assignPostFinishTag(
                engine.postFinish.session.id,
                tagId
              );
              accountSync.scheduleMutationSync();
            }
          }}
          onOpenManage={() => {
            setPostFinishPickerOpen(false);
            pushRoute("matters");
          }}
          onClose={() => setPostFinishPickerOpen(false)}
        />

        <CloseFocusConfirmDialog
          open={closeConfirmOpen}
          onMinimizeToTray={() => {
            setCloseConfirmOpen(false);
            void engine.hideToTray();
          }}
          onExitApp={() => {
            setCloseConfirmOpen(false);
            void engine.exitApp();
          }}
          onCancel={() => setCloseConfirmOpen(false)}
        />
      </main>
    </MotionConfig>
  );
}
