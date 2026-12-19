import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { MatterPickerDialog } from "./components/MatterPickerDialog";
import {
  SnackbarHost,
  resolveActiveSnackbar,
} from "./components/SnackbarHost";
import { TopBar, type AppRoute } from "./components/TopBar";
import { useAccountSync } from "./hooks/useAccountSync";
import { useAndroidBack } from "./hooks/useAndroidBack";
import { useAppUpdater } from "./hooks/useAppUpdater";
import { useFocusEngine } from "./hooks/useFocusEngine";
import { hapticTap } from "./lib/haptics";
import {
  DECK_POP_TRANSITION,
  DECK_PUSHED_SCREEN_VARIANTS,
  DECK_PUSH_TRANSITION,
  DECK_ROOT_SCREEN_VARIANTS,
} from "./lib/motion";
import { AboutView } from "./views/AboutView";
import { AccountView } from "./views/AccountView";
import { HistoryView } from "./views/HistoryView";
import { MattersView } from "./views/MattersView";
import { SettingsView } from "./views/SettingsView";
import { StatsView } from "./views/StatsView";
import type { FocusSession } from "./types/focus";
import { TimerView } from "./views/TimerView";

function readInitialRoute(): AppRoute {
  if (typeof window === "undefined") return "timer";
  const hashBase = window.location.hash.split("?")[0];
  if (hashBase === "#matters") return "matters";
  if (hashBase === "#history") return "history";
  if (hashBase === "#stats") return "stats";
  if (hashBase === "#settings") return "settings";
  if (hashBase === "#about") return "about";
  if (hashBase === "#account") return "account";
  return "timer";
}

function buildInitialStack(): AppRoute[] {
  const initial = readInitialRoute();
  if (initial === "timer") return ["timer"];
  if (initial === "about") return ["timer", "settings", "about"];
  if (initial === "account") return ["timer", "settings", "account"];
  return ["timer", initial];
}

function syncHashForRoute(route: AppRoute) {
  if (typeof window === "undefined") return;
  const targetHash = route === "timer" ? "" : `#${route}`;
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
  const engine = useFocusEngine();
  const [stack, setStack] = useState<AppRoute[]>(buildInitialStack);
  const [historyInitialFilter, setHistoryInitialFilter] = useState<
    string | null
  >(null);
  const [historyBackfillOpen, setHistoryBackfillOpen] = useState(false);
  const [postFinishPickerOpen, setPostFinishPickerOpen] = useState(false);
  const [updateAutoHiddenVersion, setUpdateAutoHiddenVersion] = useState<
    string | null
  >(null);
  const [deletedSessionUndo, setDeletedSessionUndo] =
    useState<FocusSession | null>(null);
  const [undoError, setUndoError] = useState<string | null>(null);
  const [historyRefreshTick, setHistoryRefreshTick] = useState(0);

  useEffect(() => {
    const onHashChange = () => {
      const next = readInitialRoute();
      setStack((prev) => {
        const cur = prev[prev.length - 1];
        if (cur === next) return prev;
        if (next === "timer") return ["timer"];
        return ["timer", next];
      });
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const pushRoute = useCallback(
    (next: AppRoute) => {
      hapticTap(engine.bridge);
      setStack((prev) => {
        const cur = prev[prev.length - 1];
        if (cur === next) return prev;
        if (next === "timer") {
          syncHashForRoute("timer");
          return ["timer"];
        }
        syncHashForRoute(next);
        return [...prev, next];
      });
    },
    [engine.bridge]
  );

  const popRoute = useCallback(() => {
    hapticTap(engine.bridge);
    setStack((prev) => {
      if (prev.length <= 1) return prev;
      const nextStack = prev.slice(0, -1);
      syncHashForRoute(nextStack[nextStack.length - 1]);
      return nextStack;
    });
  }, [engine.bridge]);

  const openHistoryWithFilter = useCallback(
    (tagId: string | null) => {
      setHistoryInitialFilter(tagId);
      pushRoute("history");
    },
    [pushRoute]
  );

  const isActiveFocus = engine.snapshot.phase !== "idle";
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
  });
  const topIndex = stack.length - 1;
  const topRoute = stack[topIndex];
  const pushedRoutes = stack.slice(1);
  const showImmersive =
    engine.immersiveActive && topIndex === 0 && isActiveFocus;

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
  }, [deletedSessionUndo, engine.bridge]);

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

  // Clear TimerView's bottom CTA bar (idle toggle + CTA ~128px; active/paused CTA ~74px)
  // while hugging safe-area bottom on pushed secondary routes.
  // See ADR 2026-12-19-floating-snackbar-host.
  const snackbarBottomOffset =
    topIndex === 0 && !showImmersive
      ? !engine.loading && !isActiveFocus
        ? "calc(max(24px, env(safe-area-inset-bottom)) + 140px)"
        : "calc(max(24px, env(safe-area-inset-bottom)) + 86px)"
      : "max(16px, env(safe-area-inset-bottom))";

  useAndroidBack(stack.length > 1, popRoute, engine.bridge);
  // Register immersive exit above root so Android Back leaves fullscreen before exiting Flowis.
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

  return (
    <MotionConfig reducedMotion="user">
      <main
        className="app-viewport"
        data-immersive={showImmersive ? "true" : undefined}
      >
        {/* Root Timer screen stays mounted underneath for zero-flash, zero-ghosting parallax */}
        <motion.div
          variants={DECK_ROOT_SCREEN_VARIANTS}
          initial={false}
          animate={topIndex > 0 ? "covered" : "active"}
          aria-hidden={topIndex > 0}
          className={`app-screen z-0 ${topIndex > 0 ? "pointer-events-none" : ""}`}
        >
          {!showImmersive && (
            <TopBar
              view="timer"
              receded={isActiveFocus}
              activeFocus={isActiveFocus}
              hasUpdate={updater.hasUpdate}
              onEnterImmersive={engine.enterImmersive}
              onNavigateMatters={() => pushRoute("matters")}
              onNavigateHistory={() => openHistoryWithFilter(null)}
              onNavigateStats={() => pushRoute("stats")}
              onNavigateSettings={() => pushRoute("settings")}
            />
          )}
          <div className="app-screen-body">
            <TimerView
              loading={engine.loading}
              tags={engine.tags}
              snapshot={engine.snapshot}
              selectedDurationMin={engine.selectedDurationMin}
              selectedTimerMode={engine.selectedTimerMode}
              quickDurationsMin={engine.settings.quickDurationsMin}
              selectedTagId={engine.selectedTagId}
              busyAction={engine.busyAction}
              focusModeEnabled={engine.settings.focusModeEnabled}
              keepScreenOn={engine.settings.keepScreenOn}
              immersiveActive={showImmersive}
              dndActive={engine.dndActive}
              onChangeDuration={engine.setSelectedDurationMin}
              onChangeTimerMode={engine.setSelectedTimerMode}
              onStart={engine.start}
              onPause={engine.pause}
              onResume={engine.resume}
              onFinish={async () => {
                const res = await engine.finish();
                if (res?.saved) {
                  accountSync.scheduleMutationSync();
                }
                return res;
              }}
              onSelectTag={engine.selectTag}
              onToggleFocusMode={engine.toggleFocusMode}
              onToggleKeepScreenOn={engine.toggleKeepScreenOn}
              onExitImmersive={engine.exitImmersive}
              onOpenMatters={() => pushRoute("matters")}
            />
          </div>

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

        {/* Pushed opaque secondary screens (History, Settings) */}
        <AnimatePresence initial={false}>
          {pushedRoutes.map((route, offset) => {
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
                  onBack={popRoute}
                  onBackfill={
                    route === "history"
                      ? () => {
                          hapticTap(engine.bridge);
                          setHistoryBackfillOpen(true);
                        }
                      : undefined
                  }
                />
                <div className="app-screen-body">
                  {route === "matters" ? (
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
                  ) : route === "history" ? (
                    <HistoryView
                      bridge={engine.bridge}
                      tags={engine.tags}
                      initialFilter={historyInitialFilter}
                      defaultDurationMin={engine.settings.lastDurationMin}
                      quickDurationsMin={engine.settings.quickDurationsMin}
                      backfillOpen={historyBackfillOpen}
                      refreshTick={historyRefreshTick}
                      onOpenBackfill={() => setHistoryBackfillOpen(true)}
                      onCloseBackfill={() => setHistoryBackfillOpen(false)}
                      onSessionDeleted={handleSessionDeleted}
                      onDataMutated={accountSync.scheduleMutationSync}
                      onOpenMatters={() => pushRoute("matters")}
                      onOpenStats={() => pushRoute("stats")}
                      onGoToTimer={() => pushRoute("timer")}
                    />
                  ) : route === "stats" ? (
                    <StatsView
                      bridge={engine.bridge}
                      onSelectMatterHistory={(tagId) =>
                        openHistoryWithFilter(tagId)
                      }
                      onGoToTimer={() => pushRoute("timer")}
                    />
                  ) : route === "about" ? (
                    <AboutView
                      bridge={engine.bridge}
                      appVersion={updater.appVersion}
                      autoCheckUpdates={engine.settings.autoCheckUpdates}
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
                      onCheckUpdates={() => updater.checkForUpdates({ silent: false })}
                      onDownloadAndInstall={updater.startDownloadAndInstall}
                      onReopenInstaller={updater.reopenInstaller}
                      onCancelDownload={updater.cancelDownload}
                      onOpenPermissionSettings={updater.openPermissionSettings}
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
                  ) : (
                    <SettingsView
                      bridge={engine.bridge}
                      settings={engine.settings}
                      loading={engine.loading}
                      error={engine.error}
                      appVersion={updater.appVersion}
                      hasUpdate={updater.hasUpdate}
                      accountState={accountSync.accountState}
                      accountSyncing={accountSync.syncing}
                      onSave={async (next) => {
                        await engine.saveSettings(next);
                        accountSync.scheduleMutationSync();
                      }}
                      onReload={engine.reload}
                      onOpenAbout={() => pushRoute("about")}
                      onOpenAccount={() => pushRoute("account")}
                    />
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

        {/* Root-level floating Material 3 Snackbar host (z-40, below z-50 modals) */}
        <SnackbarHost
          item={activeSnackbar}
          bottomOffset={snackbarBottomOffset}
          timerPaused={postFinishPickerOpen}
        />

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
      </main>
    </MotionConfig>
  );
}
