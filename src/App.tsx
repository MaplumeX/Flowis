import { useEffect, useState } from "react";
import { SettingsSheet } from "./components/SettingsSheet";
import { TopBar } from "./components/TopBar";
import { useFocusEngine } from "./hooks/useFocusEngine";
import { HistoryView } from "./views/HistoryView";
import { TimerView } from "./views/TimerView";

function readInitialView(): "timer" | "history" {
  if (typeof window === "undefined") return "timer";
  const hashBase = window.location.hash.split("?")[0];
  return hashBase === "#history" ? "history" : "timer";
}

export default function App() {
  const engine = useFocusEngine();
  const [view, setView] = useState<"timer" | "history">(readInitialView);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const onHashChange = () => setView(readInitialView());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const navigate = (next: "timer" | "history") => {
    setView(next);
    if (typeof window !== "undefined") {
      const targetHash = next === "history" ? "#history" : "";
      if (window.location.hash !== targetHash) {
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}${window.location.search}${targetHash}`
        );
      }
    }
  };

  const isActiveFocus = engine.snapshot.phase !== "idle";

  return (
    <main className="app-shell">
      <TopBar
        view={view}
        receded={view === "timer" && isActiveFocus}
        onNavigateHistory={() => navigate("history")}
        onNavigateTimer={() => navigate("timer")}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {view === "timer" ? (
        <TimerView
          loading={engine.loading}
          error={engine.error}
          tags={engine.tags}
          snapshot={engine.snapshot}
          selectedDurationMin={engine.selectedDurationMin}
          selectedTagId={engine.selectedTagId}
          busyAction={engine.busyAction}
          postFinish={engine.postFinish}
          onChangeDuration={engine.setSelectedDurationMin}
          onStart={engine.start}
          onPause={engine.pause}
          onResume={engine.resume}
          onFinish={engine.finish}
          onSelectTag={engine.selectTag}
          onAssignPostFinishTag={engine.assignPostFinishTag}
          onCreateTag={engine.createTag}
          onReload={engine.reload}
          onDismissPostFinish={engine.dismissPostFinish}
        />
      ) : (
        <HistoryView
          bridge={engine.bridge}
          tags={engine.tags}
          onUpdateTag={engine.updateTag}
          onDeleteTag={engine.deleteTag}
          onGoToTimer={() => navigate("timer")}
        />
      )}

      <SettingsSheet
        open={settingsOpen}
        bridge={engine.bridge}
        settings={engine.settings}
        onSave={engine.saveSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </main>
  );
}
