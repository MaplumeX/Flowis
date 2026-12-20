import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ANDROID_BACK_EVENT } from "../../hooks/useAndroidBack";
import type { TimerSnapshot } from "../../types/focus";
import { TimerView } from "../TimerView";

function makeSnapshot(overrides: Partial<TimerSnapshot> = {}): TimerSnapshot {
  return {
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
    ...overrides,
  };
}

function renderTimerView(
  snapshot: TimerSnapshot,
  overrides: Partial<React.ComponentProps<typeof TimerView>> = {}
) {
  const props: React.ComponentProps<typeof TimerView> = {
    loading: false,
    tags: [],
    snapshot,
    selectedDurationMin: 25,
    selectedTagId: null,
    busyAction: false,
    onChangeDuration: vi.fn(),
    onStart: vi.fn().mockResolvedValue(undefined),
    onPause: vi.fn().mockResolvedValue(undefined),
    onResume: vi.fn().mockResolvedValue(undefined),
    onFinish: vi.fn().mockResolvedValue(undefined),
    onSelectTag: vi.fn().mockResolvedValue(undefined),
    onOpenMatters: vi.fn(),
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

  it("shows only direct finish and hides pause during grace_overtime", () => {
    const { props } = renderTimerView(
      makeSnapshot({
        phase: "grace_overtime",
        elapsedFocusSec: 1510,
        remainingSec: 0,
        overtimeSec: 10,
      })
    );

    const finishButton = screen.getByRole("button", { name: "结束" });
    expect(finishButton).toBeInTheDocument();
    expect(finishButton.querySelector("svg")?.classList.contains("lucide-flag")).toBe(true);
    expect(screen.queryByRole("button", { name: "暂停" })).not.toBeInTheDocument();

    fireEvent.click(finishButton);
    expect(screen.queryByText("提前结束本次专注？")).not.toBeInTheDocument();
    expect(props.onFinish).toHaveBeenCalledTimes(1);
    expect(props.onPause).not.toHaveBeenCalled();
  });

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

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders idle focus mode toggle pill and notifies preference changes", () => {
    const onToggleFocusMode = vi.fn().mockResolvedValue(undefined);
    renderTimerView(makeSnapshot({ phase: "idle" }), {
      focusModeEnabled: true,
      onToggleFocusMode,
    });

    const toggle = screen.getByRole("button", { name: /专注模式/ });
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(toggle);
    expect(onToggleFocusMode).toHaveBeenCalledTimes(1);
  });

  it("auto-hides immersive controls after 3s while running and reveals them on stage tap", () => {
    vi.useFakeTimers();
    const onExitImmersive = vi.fn();
    const onToggleKeepScreenOn = vi.fn().mockResolvedValue(undefined);

    renderTimerView(
      makeSnapshot({
        phase: "focusing",
        elapsedFocusSec: 120,
        remainingSec: 1380,
      }),
      {
        immersiveActive: true,
        dndActive: true,
        keepScreenOn: true,
        onExitImmersive,
        onToggleKeepScreenOn,
      }
    );

    const stage = screen.getByTestId("timer-stage");
    expect(stage).toHaveAttribute("data-immersive-controls", "visible");
    expect(screen.getByText("免打扰中")).toBeInTheDocument();

    const keepOnBtn = screen.getByRole("button", { name: "切换屏幕常亮" });
    expect(keepOnBtn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(keepOnBtn);
    expect(onToggleKeepScreenOn).toHaveBeenCalledTimes(1);

    // 3s inactivity hides immersive overlays
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(stage).toHaveAttribute("data-immersive-controls", "hidden");

    // Tapping empty stage reveals overlays again
    fireEvent.click(stage);
    expect(stage).toHaveAttribute("data-immersive-controls", "visible");

    // Exiting immersive fullscreen does not pause or finish the timer
    fireEvent.click(screen.getByRole("button", { name: "退出全屏" }));
    expect(onExitImmersive).toHaveBeenCalledTimes(1);
  });

  it("keeps immersive controls visible while paused and exits on Escape", () => {
    vi.useFakeTimers();
    const onExitImmersive = vi.fn();

    renderTimerView(
      makeSnapshot({
        phase: "paused",
        pausedFromPhase: "overtime",
        elapsedFocusSec: 1620,
        remainingSec: 0,
        overtimeSec: 120,
      }),
      {
        immersiveActive: true,
        onExitImmersive,
      }
    );

    const stage = screen.getByTestId("timer-stage");
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(stage).toHaveAttribute("data-immersive-controls", "visible");
    expect(screen.getByRole("button", { name: "结束" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "继续专注" })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onExitImmersive).toHaveBeenCalledTimes(1);
  });

  it("renders configured quick durations and invokes onChangeDuration on tap", () => {
    const { props } = renderTimerView(makeSnapshot({ phase: "idle" }), {
      quickDurationsMin: [10, 20, 50, 90],
      selectedDurationMin: 20,
    });

    expect(screen.getByRole("button", { name: "10m" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "20m" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.queryByRole("button", { name: "15m" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "90m" }));
    expect(props.onChangeDuration).toHaveBeenCalledWith(90);
  });

  it("switches between countdown and count-up in idle state and hides DurationRuler in count-up", () => {
    const onChangeTimerMode = vi.fn();
    const { unmount } = renderTimerView(makeSnapshot({ phase: "idle" }), {
      selectedTimerMode: "countdown",
      onChangeTimerMode,
    });

    const countUpBtn = screen.getByRole("button", { name: "正计时" });
    expect(screen.getByRole("button", { name: "倒计时" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByRole("button", { name: "25m" })).toBeInTheDocument();

    fireEvent.click(countUpBtn);
    expect(onChangeTimerMode).toHaveBeenCalledWith("count_up");
    unmount();

    renderTimerView(makeSnapshot({ phase: "idle", timerMode: "count_up" }), {
      selectedTimerMode: "count_up",
      onChangeTimerMode,
    });
    expect(screen.getByRole("button", { name: "正计时" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.queryByRole("button", { name: "25m" })).not.toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent("00:00");
  });

  it("shows only pause while count-up runs, warns <60s on paused finish, and saves >=60s directly", () => {
    const { unmount: unmountRunning } = renderTimerView(
      makeSnapshot({
        phase: "focusing",
        timerMode: "count_up",
        plannedSec: 0,
        graceSec: 0,
        elapsedFocusSec: 120,
        remainingSec: 0,
      })
    );

    expect(screen.queryByRole("group", { name: "计时模式" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "暂停" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /结束/ })).not.toBeInTheDocument();
    unmountRunning();

    // Paused under 60s -> opens discard confirm sheet
    const shortPaused = renderTimerView(
      makeSnapshot({
        phase: "paused",
        pausedFromPhase: "focusing",
        timerMode: "count_up",
        plannedSec: 0,
        graceSec: 0,
        elapsedFocusSec: 30,
        remainingSec: 0,
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "结束" }));
    expect(screen.getByText("放弃本次专注？")).toBeInTheDocument();
    expect(shortPaused.props.onFinish).not.toHaveBeenCalled();
    shortPaused.unmount();

    // Paused >= 60s -> finishes directly without modal
    const longPaused = renderTimerView(
      makeSnapshot({
        phase: "paused",
        pausedFromPhase: "focusing",
        timerMode: "count_up",
        plannedSec: 0,
        graceSec: 0,
        elapsedFocusSec: 120,
        remainingSec: 0,
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "结束" }));
    expect(screen.queryByText("提前结束本次专注？")).not.toBeInTheDocument();
    expect(longPaused.props.onFinish).toHaveBeenCalledTimes(1);
  });

  it("supports direct inline countdown editing and commits before starting", () => {
    const onChangeDuration = vi.fn();
    const onStart = vi.fn().mockResolvedValue(undefined);
    const callOrder: string[] = [];
    onChangeDuration.mockImplementation((min: number) => {
      callOrder.push(`change:${min}`);
    });
    onStart.mockImplementation(async () => {
      callOrder.push("start");
    });

    renderTimerView(makeSnapshot({ phase: "idle" }), {
      selectedDurationMin: 25,
      onChangeDuration,
      onStart,
    });

    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
    );
    const input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "42" } });
    fireEvent.click(screen.getByRole("button", { name: "开始专注" }));

    expect(callOrder).toEqual(["change:42", "start"]);
  });

  it("closes inline edit mode cleanly when switching to count-up", async () => {
    const onChangeTimerMode = vi.fn();
    const { rerender } = renderTimerView(makeSnapshot({ phase: "idle" }), {
      selectedDurationMin: 25,
      selectedTimerMode: "countdown",
      onChangeTimerMode,
    });

    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
    );
    expect(
      screen.getByRole("textbox", { name: "倒计时时长（分钟）" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "正计时" }));
    expect(onChangeTimerMode).toHaveBeenCalledWith("count_up");

    rerender(
      <TimerView
        loading={false}
        tags={[]}
        snapshot={makeSnapshot({ phase: "idle", timerMode: "count_up" })}
        selectedDurationMin={25}
        selectedTimerMode="count_up"
        selectedTagId={null}
        busyAction={false}
        onChangeDuration={vi.fn()}
        onChangeTimerMode={onChangeTimerMode}
        onStart={vi.fn().mockResolvedValue(undefined)}
        onPause={vi.fn().mockResolvedValue(undefined)}
        onResume={vi.fn().mockResolvedValue(undefined)}
        onFinish={vi.fn().mockResolvedValue(undefined)}
        onSelectTag={vi.fn().mockResolvedValue(undefined)}
        onOpenMatters={vi.fn()}
      />
    );

    await waitFor(() =>
      expect(
        screen.queryByRole("textbox", { name: "倒计时时长（分钟）" })
      ).not.toBeInTheDocument()
    );
    expect(screen.getByRole("timer")).toHaveTextContent("00:00");
  });
});

describe("TimerView duration editor", () => {
  it("keeps big digits as a live draft readout and swaps the ruler for the editor", () => {
    renderTimerView(makeSnapshot({ phase: "idle" }), {
      selectedDurationMin: 25,
    });

    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
    );
    const input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    expect(input).toHaveFocus();
    expect(input).toHaveValue("25");
    expect(screen.getByText("输入 1–120 分钟")).toBeInTheDocument();
    expect(
      screen.queryByRole("slider", { name: "选择专注时长（分钟）" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /编辑倒计时时长/ })
    ).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "42" } });
    expect(screen.getByRole("timer")).toHaveTextContent("42:00");
  });

  it("commits valid values via Enter, confirm button, and blur", () => {
    const onChangeDuration = vi.fn();
    renderTimerView(makeSnapshot({ phase: "idle" }), {
      selectedDurationMin: 25,
      onChangeDuration,
    });

    const openEditor = () =>
      fireEvent.click(
        screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
      );

    openEditor();
    let input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "40" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChangeDuration).toHaveBeenCalledWith(40);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent("25:00");
    expect(
      screen.getByRole("slider", { name: "选择专注时长（分钟）" })
    ).toBeInTheDocument();

    openEditor();
    input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "35" } });
    fireEvent.click(screen.getByRole("button", { name: "确认时长" }));
    expect(onChangeDuration).toHaveBeenCalledWith(35);

    openEditor();
    input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "50" } });
    fireEvent.blur(input);
    expect(onChangeDuration).toHaveBeenCalledWith(50);
    expect(onChangeDuration).toHaveBeenCalledTimes(3);
  });

  it("strips non-digits and clamps out-of-range values with inline alert", () => {
    const onChangeDuration = vi.fn();
    renderTimerView(makeSnapshot({ phase: "idle" }), {
      selectedDurationMin: 25,
      onChangeDuration,
    });

    const openEditor = () =>
      fireEvent.click(
        screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
      );

    openEditor();
    let input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "3a8分" } });
    expect(input).toHaveValue("38");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChangeDuration).toHaveBeenCalledWith(38);

    openEditor();
    input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "0" } });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "支持 1–120 分钟，确认后自动调整"
    );
    const timer = screen.getByRole("timer");
    expect(timer).toHaveTextContent("00:00");
    expect(timer.className).toContain("text-danger-fg");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChangeDuration).toHaveBeenCalledWith(1);

    openEditor();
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
    renderTimerView(makeSnapshot({ phase: "idle" }), {
      selectedDurationMin: 25,
      onChangeDuration,
    });

    const openEditor = () =>
      fireEvent.click(
        screen.getByRole("button", { name: "编辑倒计时时长，当前 25 分钟" })
      );

    // Empty input on blur exits without committing
    openEditor();
    let input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "" } });
    expect(screen.getByRole("timer")).toHaveTextContent("25:00");
    fireEvent.blur(input);
    expect(onChangeDuration).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    // Empty input on confirm exits without committing
    openEditor();
    input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "确认时长" }));
    expect(onChangeDuration).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    // Escape cancels without committing
    openEditor();
    input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.change(input, { target: { value: "55" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onChangeDuration).not.toHaveBeenCalled();
    expect(screen.getByRole("timer")).toHaveTextContent("25:00");
    expect(
      screen.getByRole("slider", { name: "选择专注时长（分钟）" })
    ).toBeInTheDocument();

    // Android back cancels without committing
    openEditor();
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
    renderTimerView(makeSnapshot({ phase: "idle" }), {
      selectedDurationMin: 2,
      onChangeDuration,
    });

    fireEvent.click(
      screen.getByRole("button", { name: "编辑倒计时时长，当前 2 分钟" })
    );
    const input = screen.getByRole("textbox", { name: "倒计时时长（分钟）" });
    fireEvent.keyDown(input, { key: "ArrowUp" });
    expect(input).toHaveValue("3");
    expect(screen.getByRole("timer")).toHaveTextContent("03:00");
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
});
