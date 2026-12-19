import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ANDROID_BACK_EVENT } from "../../hooks/useAndroidBack";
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

describe("TimerDisplay inline countdown editing", () => {
  it("renders idle countdown edit button and commits valid values via Enter, confirm button, and blur", () => {
    const onChangeDuration = vi.fn();
    render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        snapshot={makeSnapshot({ phase: "idle" })}
        onChangeDuration={onChangeDuration}
      />
    );

    expect(screen.getByRole("timer")).toHaveTextContent("25:00");
    const editBtn = screen.getByRole("button", {
      name: "编辑倒计时时长，当前 25 分钟",
    });

    // Enter commits
    fireEvent.click(editBtn);
    const input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    expect(input).toHaveFocus();
    expect(input).toHaveValue("25");
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
    expect(screen.getByText("输入 1–120 分钟")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "40" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChangeDuration).toHaveBeenCalledWith(40);
    expect(screen.getByRole("timer")).toHaveTextContent("25:00");

    // Confirm button commits
    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
    );
    const input2 = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input2, { target: { value: "35" } });
    fireEvent.click(screen.getByRole("button", { name: "确认时长" }));
    expect(onChangeDuration).toHaveBeenCalledWith(35);

    // Blur commits
    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
    );
    const input3 = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input3, { target: { value: "50" } });
    fireEvent.blur(input3);
    expect(onChangeDuration).toHaveBeenCalledWith(50);
    expect(onChangeDuration).toHaveBeenCalledTimes(3);
  });

  it("strips non-digits and clamps out-of-range values with inline alert", () => {
    const onChangeDuration = vi.fn();
    render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        snapshot={makeSnapshot({ phase: "idle" })}
        onChangeDuration={onChangeDuration}
      />
    );

    // Strips non-digits
    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
    );
    let input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "3a8分" } });
    expect(input).toHaveValue("38");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChangeDuration).toHaveBeenCalledWith(38);

    // 0 shows alert and clamps to 1
    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
    );
    input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "0" } });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "支持 1–120 分钟，确认后自动调整"
    );
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChangeDuration).toHaveBeenCalledWith(1);

    // 180 shows alert and clamps to 120
    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
    );
    input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "180" } });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "支持 1–120 分钟，确认后自动调整"
    );
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChangeDuration).toHaveBeenCalledWith(120);
  });

  it("ignores empty input and cancels on Escape and Android back", () => {
    const onChangeDuration = vi.fn();
    render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={25}
        snapshot={makeSnapshot({ phase: "idle" })}
        onChangeDuration={onChangeDuration}
      />
    );

    // Empty input on blur does not invoke onChangeDuration
    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
    );
    let input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(onChangeDuration).not.toHaveBeenCalled();

    // Empty input on confirm button does not invoke onChangeDuration
    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
    );
    input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "确认时长" }));
    expect(onChangeDuration).not.toHaveBeenCalled();

    // Escape cancels without committing
    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
    );
    input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "55" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onChangeDuration).not.toHaveBeenCalled();
    expect(screen.getByRole("timer")).toHaveTextContent("25:00");

    // Android back cancels without committing
    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
    );
    input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "60" } });
    act(() => {
      window.dispatchEvent(new Event(ANDROID_BACK_EVENT));
    });
    expect(onChangeDuration).not.toHaveBeenCalled();
    expect(screen.getByRole("timer")).toHaveTextContent("25:00");
  });

  it("supports ArrowUp/ArrowDown and Shift step adjustments clamped to 1–120", () => {
    const onChangeDuration = vi.fn();
    render(
      <TimerDisplay
        loading={false}
        selectedDurationMin={2}
        snapshot={makeSnapshot({ phase: "idle" })}
        onChangeDuration={onChangeDuration}
      />
    );

    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 2 分钟" })
    );
    const input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveValue("3");
    fireEvent.keyDown(input, { key: "ArrowUp", shiftKey: true });
    expect(input).toHaveValue("8");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveValue("7");
    fireEvent.keyDown(input, { key: "ArrowDown", shiftKey: true });
    expect(input).toHaveValue("2");
    fireEvent.keyDown(input, { key: "ArrowDown", shiftKey: true });
    expect(input).toHaveValue("1");

    fireEvent.change(input, { target: { value: "118" } });
    fireEvent.keyDown(input, { key: "ArrowUp", shiftKey: true });
    expect(input).toHaveValue("120");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChangeDuration).toHaveBeenCalledWith(120);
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
        onChangeDuration={vi.fn()}
      />
    );

    expect(
      screen.queryByRole("button", { name: /编辑倒计时时长/ })
    ).not.toBeInTheDocument();
  });
});
