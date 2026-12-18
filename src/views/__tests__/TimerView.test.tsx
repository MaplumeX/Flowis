import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TimerSnapshot } from "../../types/focus";
import { TimerView } from "../TimerView";

function makeSnapshot(overrides: Partial<TimerSnapshot> = {}): TimerSnapshot {
  return {
    phase: "idle",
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
    ...overrides,
  };
}

function renderTimerView(
  snapshot: TimerSnapshot,
  overrides: Partial<React.ComponentProps<typeof TimerView>> = {}
) {
  const props: React.ComponentProps<typeof TimerView> = {
    loading: false,
    error: null,
    tags: [],
    snapshot,
    selectedDurationMin: 25,
    selectedTagId: null,
    busyAction: false,
    postFinish: null,
    onChangeDuration: vi.fn(),
    onStart: vi.fn().mockResolvedValue(undefined),
    onPause: vi.fn().mockResolvedValue(undefined),
    onResume: vi.fn().mockResolvedValue(undefined),
    onFinish: vi.fn().mockResolvedValue(undefined),
    onSelectTag: vi.fn().mockResolvedValue(undefined),
    onAssignPostFinishTag: vi.fn().mockResolvedValue(undefined),
    onOpenMatters: vi.fn(),
    onReload: vi.fn().mockResolvedValue(undefined),
    onDismissPostFinish: vi.fn(),
    ...overrides,
  };
  return {
    ...render(<TimerView {...props} />),
    props,
  };
}

describe("TimerView", () => {
  it.each([
    ["focusing", makeSnapshot({ phase: "focusing", elapsedFocusSec: 120, remainingSec: 1380 })],
    ["grace_overtime", makeSnapshot({ phase: "grace_overtime", elapsedFocusSec: 1510, remainingSec: 0, overtimeSec: 10 })],
    ["overtime", makeSnapshot({ phase: "overtime", elapsedFocusSec: 1600, remainingSec: 0, overtimeSec: 100 })],
  ] as const)(
    "shows only pause and hides finish while timing (%s)",
    (_label, snapshot) => {
      const { props } = renderTimerView(snapshot);

      const pauseButton = screen.getByRole("button", { name: "暂停" });
      expect(pauseButton).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /结束/ })).not.toBeInTheDocument();

      fireEvent.click(pauseButton);
      expect(props.onPause).toHaveBeenCalledTimes(1);
    }
  );

  it("shows finish button with non-square flag icon only when paused from focusing", () => {
    const { props } = renderTimerView(
      makeSnapshot({
        phase: "paused",
        pausedFromPhase: "focusing",
        elapsedFocusSec: 120,
        remainingSec: 1380,
      })
    );

    const finishButton = screen.getByRole("button", { name: "结束" });
    expect(finishButton).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "继续专注" })).toBeInTheDocument();
    expect(finishButton.querySelector("svg")?.classList.contains("lucide-flag")).toBe(true);
    expect(finishButton.querySelector("svg")?.classList.contains("lucide-square")).toBe(false);

    // Clicking finish while paused in countdown opens early-finish confirmation sheet
    fireEvent.click(finishButton);
    expect(screen.getByText("提前结束本次专注？")).toBeInTheDocument();
    expect(props.onFinish).not.toHaveBeenCalled();
  });

  it("finishes directly when clicking finish while paused in grace or overtime", () => {
    const { props } = renderTimerView(
      makeSnapshot({
        phase: "paused",
        pausedFromPhase: "overtime",
        elapsedFocusSec: 1620,
        remainingSec: 0,
        overtimeSec: 120,
      })
    );

    fireEvent.click(screen.getByRole("button", { name: "结束" }));
    expect(props.onFinish).toHaveBeenCalledTimes(1);
  });
});
