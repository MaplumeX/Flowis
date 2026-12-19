import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { TopBar, type AppRoute } from "./components/TopBar";
import { useAndroidBack } from "./hooks/useAndroidBack";
import { useFocusEngine } from "./hooks/useFocusEngine";
import { hapticTap } from "./lib/haptics";
import {
  DECK_POP_TRANSITION,
  DECK_PUSHED_SCREEN_VARIANTS,
  DECK_PUSH_TRANSITION,
  DECK_ROOT_SCREEN_VARIANTS,
} from "./lib/motion";
import { HistoryView } from "./views/HistoryView";
import { MattersView } from "./views/MattersView";
import { SettingsView } from "./views/SettingsView";
import { StatsView } from "./views/StatsView";
import { TimerView } from "./views/TimerView";

function readInitialRoute(): AppRoute {
  if (typeof window === "undefined") return "timer";
  const hashBase = window.location.hash.split("?")[0];
  if (hashBase === "#matters") return "matters";
  if (hashBase === "#history") return "history";
  if (hashBase === "#stats") return "stats";
  if (hashBase === "#settings") return "settings";
  return "timer";
}

function buildInitialStack(): AppRoute[] {
  const initial = readInitialRoute();
  return initial === "timer" ? ["timer"] : ["timer", initial];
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
  const topIndex = stack.length - 1;
  const pushedRoutes = stack.slice(1);
  const showImmersive =
    engine.immersiveActive && topIndex === 0 && isActiveFocus;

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
              error={engine.error}
              tags={engine.tags}
              snapshot={engine.snapshot}
              selectedDurationMin={engine.selectedDurationMin}
              quickDurationsMin={engine.settings.quickDurationsMin}
              selectedTagId={engine.selectedTagId}
              busyAction={engine.busyAction}
              postFinish={engine.postFinish}
              focusModeEnabled={engine.settings.focusModeEnabled}
              keepScreenOn={engine.settings.keepScreenOn}
              immersiveActive={showImmersive}
              dndActive={engine.dndActive}
              onChangeDuration={engine.setSelectedDurationMin}
              onStart={engine.start}
              onPause={engine.pause}
              onResume={engine.resume}
              onFinish={engine.finish}
              onSelectTag={engine.selectTag}
              onAssignPostFinishTag={engine.assignPostFinishTag}
              onToggleFocusMode={engine.toggleFocusMode}
              onToggleKeepScreenOn={engine.toggleKeepScreenOn}
              onExitImmersive={engine.exitImmersive}
              onOpenMatters={() => pushRoute("matters")}
              onReload={engine.reload}
              onDismissPostFinish={engine.dismissPostFinish}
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
                  onNavigateSettings={
                    route === "history"
                      ? () => pushRoute("settings")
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
                      onCreateTag={engine.createTag}
                      onUpdateTag={engine.updateTag}
                      onArchiveTag={engine.archiveTag}
                      onReorderTags={engine.reorderTags}
                      onDeleteTag={engine.deleteTag}
                      onReload={engine.reload}
                    />
                  ) : route === "history" ? (
                    <HistoryView
                      bridge={engine.bridge}
                      tags={engine.tags}
                      initialFilter={historyInitialFilter}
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
                  ) : (
                    <SettingsView
                      bridge={engine.bridge}
                      settings={engine.settings}
                      loading={engine.loading}
                      error={engine.error}
                      onSave={engine.saveSettings}
                      onReload={engine.reload}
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
      </main>
    </MotionConfig>
  );
}
