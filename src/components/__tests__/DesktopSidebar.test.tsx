import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TimerSnapshot } from "../../types/focus";
import { DesktopSidebar } from "../DesktopSidebar";

const IDLE_SNAPSHOT: TimerSnapshot = {
  phase: "idle",
  timerMode: "countdown",
  sessionId: null,
  tagId: null,
  startedAtMs: null,
  plannedSec: 1500,
  graceSec: 30,
  elapsedFocusSec: 0,
  remainingSec: 1500,
  overtimeSec: 0,
  pausedSec: 0,
  pausedFromPhase: null,
  cueJustTriggered: false,
};

describe("DesktopSidebar", () => {
  it("renders direct desktop destinations, matter count, pin button, account status, and update dot", () => {
    const onSelectDestination = vi.fn();
    const onOpenAccountSettings = vi.fn();
    const onToggleAlwaysOnTop = vi.fn();

    render(
      <DesktopSidebar
        activeDestination="stats"
        activeMatterCount={4}
        snapshot={{
          ...IDLE_SNAPSHOT,
          phase: "overtime",
          elapsedFocusSec: 1625,
          remainingSec: 0,
          overtimeSec: 125,
        }}
        hasUpdate
        supportsAlwaysOnTop
        alwaysOnTop={false}
        accountState={{
          loggedIn: true,
          serverUrl: "https://flowis.example.com",
          httpSecurity: "https",
          allowInsecureHttp: false,
          userId: "u1",
          username: "maplume",
          deviceId: "d1",
          pendingChanges: 0,
          lastSyncedAtMs: 1000,
          lastSyncError: null,
          sessionExpired: false,
          lastOwnerUsername: "maplume",
        }}
        onSelectDestination={onSelectDestination}
        onOpenAccountSettings={onOpenAccountSettings}
        onToggleAlwaysOnTop={onToggleAlwaysOnTop}
      />
    );

    expect(screen.getByRole("button", { name: "统计" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    expect(screen.queryByRole("button", { name: "我的" })).not.toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar-timer-badge")).toHaveTextContent("+02:05");
    expect(screen.getByText("maplume")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar-update-dot")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /事项/ }));
    expect(onSelectDestination).toHaveBeenCalledWith("matters");

    fireEvent.click(screen.getByRole("button", { name: /设置/ }));
    expect(onSelectDestination).toHaveBeenCalledWith("settings");

    fireEvent.click(screen.getByRole("button", { name: /maplume/ }));
    expect(onOpenAccountSettings).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "窗口置顶" }));
    expect(onToggleAlwaysOnTop).toHaveBeenCalledTimes(1);
  });

  it("hides live timer badge when already on the timer workspace and supports focus recession", () => {
    render(
      <DesktopSidebar
        activeDestination="timer"
        activeMatterCount={0}
        snapshot={{
          ...IDLE_SNAPSHOT,
          phase: "focusing",
          remainingSec: 1200,
        }}
        receded
        onSelectDestination={vi.fn()}
        onOpenAccountSettings={vi.fn()}
      />
    );

    expect(screen.getByTestId("desktop-sidebar")).toHaveAttribute(
      "data-receded",
      "true"
    );
    expect(screen.queryByTestId("sidebar-timer-badge")).not.toBeInTheDocument();
    expect(screen.getByText("本地离线模式")).toBeInTheDocument();
  });
});
