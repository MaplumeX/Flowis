import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TimerSnapshot } from "../../types/focus";
import { TimerDisplay } from "../TimerDisplay";

function makeSnapshot(overrides: Partial<TimerSnapshot> = {}): TimerSnapshot {
  return {
    phase: "idle",
    timerMode: "countdown",
    sessionId: "s-1",
    tagId: null,
    startedAtMs: 1_700_000_000_000,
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

describe("TimerDisplay grace countdown", () => {
  it("keeps 00:00 digits and shows shrinking grace countdown (< 60s) in badge and bar", () => {
    const { container } = render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        snapshot={makeSnapshot({
          phase: "grace_overtime",
          graceSec: 30,
          elapsedFocusSec: 1512,
          remainingSec: 0,
          overtimeSec: 12,
        })}
      />
    );

    expect(screen.getByRole("timer")).toHaveTextContent("00:00");
    expect(screen.getByText(/已达目标 · 缓冲剩余/)).toHaveTextContent(
      "已达目标 · 缓冲剩余 18s"
    );
    expect(screen.getByText("缓冲期内结束按 25 分钟记")).toBeInTheDocument();

    const bar = container.querySelector(".bg-flow-cta") as HTMLElement | null;
    expect(bar).not.toBeNull();
    expect(bar?.style.transform).toBe(`scaleX(${18 / 30})`);
  });

  it("formats grace countdown >= 60s as MM:SS and clamps negative overflow to 0", () => {
    const { container, rerender } = render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        snapshot={makeSnapshot({
          phase: "grace_overtime",
          graceSec: 90,
          elapsedFocusSec: 1515,
          remainingSec: 0,
          overtimeSec: 15,
        })}
      />
    );

    expect(screen.getByText(/已达目标 · 缓冲剩余/)).toHaveTextContent(
      "已达目标 · 缓冲剩余 01:15"
    );
    let bar = container.querySelector(".bg-flow-cta") as HTMLElement | null;
    expect(bar?.style.transform).toBe(`scaleX(${75 / 90})`);

    rerender(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        snapshot={makeSnapshot({
          phase: "grace_overtime",
          graceSec: 0,
          elapsedFocusSec: 1505,
          remainingSec: 0,
          overtimeSec: 5,
        })}
      />
    );

    expect(screen.getByText(/已达目标 · 缓冲剩余/)).toHaveTextContent(
      "已达目标 · 缓冲剩余 0s"
    );
    bar = container.querySelector(".bg-flow-cta") as HTMLElement | null;
    expect(bar?.style.transform).toBe("scaleX(0)");
  });

  it("shows frozen remaining grace countdown when paused during grace", () => {
    const { container } = render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        snapshot={makeSnapshot({
          phase: "paused",
          pausedFromPhase: "grace_overtime",
          graceSec: 30,
          elapsedFocusSec: 1510,
          remainingSec: 0,
          overtimeSec: 10,
        })}
      />
    );

    expect(screen.getByRole("timer")).toHaveTextContent("00:00");
    expect(screen.getByText(/已达目标 · 已暂停/)).toHaveTextContent(
      "已达目标 · 已暂停（剩 20s）"
    );

    const bar = container.querySelector(".bg-flow-cta") as HTMLElement | null;
    expect(bar?.style.transform).toBe(`scaleX(${20 / 30})`);
  });

  it("preserves +MM:SS digits and full bar once overtime begins", () => {
    const { container } = render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        snapshot={makeSnapshot({
          phase: "overtime",
          graceSec: 30,
          elapsedFocusSec: 1545,
          remainingSec: 0,
          overtimeSec: 45,
        })}
      />
    );

    expect(screen.getByRole("timer")).toHaveTextContent("+00:45");
    expect(screen.getByText("心流延续中 · 目标 25m 已达成")).toBeInTheDocument();

    const bar = container.querySelector(".bg-flow-cta") as HTMLElement | null;
    expect(bar?.style.transform).toBe("scaleX(1)");
  });

  it("renders count-up idle at 00:00 and active >= 100m as H:MM:SS without progress bar or lime", () => {
    const idleRender = render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        selectedTimerMode="count_up"
        snapshot={makeSnapshot({
          phase: "idle",
          timerMode: "count_up",
        })}
      />
    );

    expect(screen.getByRole("timer")).toHaveTextContent("00:00");
    expect(screen.queryByText("正计时模式")).not.toBeInTheDocument();
    expect(screen.queryByText("不设目标时长，结束时记录实际专注")).not.toBeInTheDocument();
    idleRender.unmount();

    const { container } = render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        selectedTimerMode="count_up"
        snapshot={makeSnapshot({
          phase: "focusing",
          timerMode: "count_up",
          plannedSec: 0,
          graceSec: 0,
          elapsedFocusSec: 6305,
          remainingSec: 0,
          overtimeSec: 0,
        })}
      />
    );

    const timer = screen.getByRole("timer");
    expect(timer).toHaveTextContent("1:45:05");
    expect(timer.className).not.toContain("text-flow-digits");
    expect(screen.getByText("正计时中")).toBeInTheDocument();
    expect(screen.getByText("已累计专注 1h 45m")).toBeInTheDocument();
    expect(container.querySelector(".bg-flow-cta")).toBeNull();
    expect(container.querySelector(".bg-accent")).toBeNull();
  });
});

describe("TimerDisplay idle countdown editing trigger", () => {
  it("starts editing from the idle countdown digits button", () => {
    const onStartEdit = vi.fn();
    render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        snapshot={makeSnapshot({ phase: "idle" })}
        onStartEdit={onStartEdit}
      />
    );

    expect(screen.getByRole("timer")).toHaveTextContent("25:00");
    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
    );
    expect(onStartEdit).toHaveBeenCalledTimes(1);
  });

  it("stays a readout of the draft while editing and hides the edit trigger", () => {
    render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        snapshot={makeSnapshot({ phase: "idle" })}
        editing
        editPreviewMin={42}
        editOutOfRange={false}
        onStartEdit={vi.fn()}
      />
    );

    expect(screen.getByRole("timer")).toHaveTextContent("42:00");
    expect(
      screen.queryByRole("button", { name: /编辑倒计时时长/ })
    ).not.toBeInTheDocument();
  });

  it("marks out-of-range draft digits with danger foreground", () => {
    render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        snapshot={makeSnapshot({ phase: "idle" })}
        editing
        editPreviewMin={180}
        editOutOfRange
        onStartEdit={vi.fn()}
      />
    );

    const timer = screen.getByRole("timer");
    expect(timer).toHaveTextContent("3:00:00");
    expect(timer.className).toContain("text-danger-fg");
  });

  it.each([
    ["count_up idle", "count_up" as const, makeSnapshot({ phase: "idle", timerMode: "count_up" }), false],
    ["focusing", "countdown" as const, makeSnapshot({ phase: "focusing", elapsedFocusSec: 10, remainingSec: 1490 }), false],
    ["paused", "countdown" as const, makeSnapshot({ phase: "paused", pausedFromPhase: "focusing", elapsedFocusSec: 10, remainingSec: 1490 }), false],
    ["grace_overtime", "countdown" as const, makeSnapshot({ phase: "grace_overtime", elapsedFocusSec: 1510, remainingSec: 0, overtimeSec: 10 }), false],
    ["overtime", "countdown" as const, makeSnapshot({ phase: "overtime", elapsedFocusSec: 1550, remainingSec: 0, overtimeSec: 50 }), false],
    ["disabled idle countdown", "countdown" as const, makeSnapshot({ phase: "idle" }), true],
  ])("is non-editable in %s state", (_label, mode, snapshot, disabled) => {
    render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        selectedTimerMode={mode}
        snapshot={snapshot}
        disabled={disabled}
        onStartEdit={vi.fn()}
      />
    );

    expect(
      screen.queryByRole("button", { name: /编辑倒计时时长/ })
    ).not.toBeInTheDocument();
  });
});
