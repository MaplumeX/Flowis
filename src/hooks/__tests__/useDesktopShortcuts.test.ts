import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDesktopShortcuts } from "../useDesktopShortcuts";

function fireKey(
  key: string,
  init?: KeyboardEventInit,
  target: EventTarget = window
) {
  const event = new KeyboardEvent("keydown", {
    key,
    code: key === " " ? "Space" : undefined,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

describe("useDesktopShortcuts", () => {
  it("maps Space on timer root tab for idle/focusing/paused/overtime and skips grace_overtime", () => {
    const onStart = vi.fn();
    const onPause = vi.fn();
    const onResume = vi.fn();
    const onSelectTab = vi.fn();

    const { rerender } = renderHook(
      (props: { phase: "idle" | "focusing" | "paused" | "grace_overtime" | "overtime" }) =>
        useDesktopShortcuts({
          enabled: true,
          activeTab: "timer",
          hasPushedRoute: false,
          immersiveActive: false,
          phase: props.phase,
          busyAction: false,
          onSelectTab,
          onStart,
          onPause,
          onResume,
        }),
      { initialProps: { phase: "idle" as "idle" | "focusing" | "paused" | "grace_overtime" | "overtime" } }
    );

    fireKey(" ");
    expect(onStart).toHaveBeenCalledTimes(1);

    rerender({ phase: "focusing" });
    fireKey(" ");
    expect(onPause).toHaveBeenCalledTimes(1);

    rerender({ phase: "paused" });
    fireKey(" ");
    expect(onResume).toHaveBeenCalledTimes(1);

    rerender({ phase: "overtime" });
    fireKey(" ");
    expect(onPause).toHaveBeenCalledTimes(2);

    rerender({ phase: "grace_overtime" });
    fireKey(" ");
    expect(onPause).toHaveBeenCalledTimes(2);
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("switches root tabs with Ctrl/Cmd+1..4 unless in immersive mode", () => {
    const onSelectTab = vi.fn();
    const { rerender } = renderHook(
      ({ immersiveActive }: { immersiveActive: boolean }) =>
        useDesktopShortcuts({
          enabled: true,
          activeTab: "timer",
          hasPushedRoute: false,
          immersiveActive,
          phase: "idle",
          busyAction: false,
          onSelectTab,
          onStart: vi.fn(),
          onPause: vi.fn(),
          onResume: vi.fn(),
        }),
      { initialProps: { immersiveActive: false } }
    );

    fireKey("2", { ctrlKey: true });
    fireKey("3", { metaKey: true });
    fireKey("4", { ctrlKey: true });
    fireKey("1", { metaKey: true });
    expect(onSelectTab.mock.calls).toEqual([
      ["history"],
      ["stats"],
      ["me"],
      ["timer"],
    ]);

    rerender({ immersiveActive: true });
    fireKey("2", { ctrlKey: true });
    expect(onSelectTab).toHaveBeenCalledTimes(4);
  });

  it("supports Ctrl/Cmd+4 matters and Ctrl/Cmd+5 or Comma settings callbacks", () => {
    const onSelectTab = vi.fn();
    const onOpenMatters = vi.fn();
    const onOpenSettings = vi.fn();

    renderHook(() =>
      useDesktopShortcuts({
        enabled: true,
        activeTab: "timer",
        isOnTimerWorkspace: true,
        hasPushedRoute: false,
        immersiveActive: false,
        phase: "idle",
        busyAction: false,
        onSelectTab,
        onOpenMatters,
        onOpenSettings,
        onStart: vi.fn(),
        onPause: vi.fn(),
        onResume: vi.fn(),
      })
    );

    fireKey("4", { ctrlKey: true });
    fireKey("5", { metaKey: true });
    fireKey(",", { ctrlKey: true });
    expect(onOpenMatters).toHaveBeenCalledTimes(1);
    expect(onOpenSettings).toHaveBeenCalledTimes(2);
    expect(onSelectTab).not.toHaveBeenCalled();
  });

  it("ignores shortcuts inside editable controls and open modals", () => {
    const onStart = vi.fn();
    const onSelectTab = vi.fn();
    renderHook(() =>
      useDesktopShortcuts({
        enabled: true,
        activeTab: "timer",
        hasPushedRoute: false,
        immersiveActive: false,
        phase: "idle",
        busyAction: false,
        onSelectTab,
        onStart,
        onPause: vi.fn(),
        onResume: vi.fn(),
      })
    );

    const input = document.createElement("input");
    document.body.appendChild(input);
    fireKey(" ", {}, input);
    fireKey("2", { ctrlKey: true }, input);
    expect(onStart).not.toHaveBeenCalled();
    expect(onSelectTab).not.toHaveBeenCalled();
    input.remove();

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);
    fireKey(" ");
    fireKey("2", { ctrlKey: true });
    expect(onStart).not.toHaveBeenCalled();
    expect(onSelectTab).not.toHaveBeenCalled();
    dialog.remove();
  });
});
