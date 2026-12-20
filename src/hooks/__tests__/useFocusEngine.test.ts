import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import { useFocusEngine } from "../useFocusEngine";

describe("useFocusEngine", () => {
  it("uses the latest selectedDurationMin ref when start() is called in the same tick", async () => {
    const bridge = createMockBridge();
    const startFocusSpy = vi.spyOn(bridge, "startFocus");

    const { result } = renderHook(() => useFocusEngine(bridge));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    await act(async () => {
      result.current.setSelectedDurationMin(42);
      await result.current.start();
    });

    expect(startFocusSpy).toHaveBeenCalledWith(42, null);
    expect(result.current.snapshot.plannedSec).toBe(2520);
    expect(result.current.settings.lastDurationMin).toBe(42);
  });

  it("loads platformInfo and toggles alwaysOnTop via bridge", async () => {
    const bridge = createMockBridge({
      platformInfo: {
        platform: "windows",
        isDesktop: true,
        supportsTray: true,
        supportsAlwaysOnTop: true,
        supportsNativeNotification: true,
        supportsAndroidPermissions: false,
        supportsUpdater: true,
      },
    });
    const pinSpy = vi.spyOn(bridge, "setAlwaysOnTop");

    const { result } = renderHook(() => useFocusEngine(bridge));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.platformInfo.isDesktop).toBe(true);
    expect(result.current.settings.alwaysOnTop).toBe(false);

    await act(async () => {
      await result.current.toggleAlwaysOnTop();
    });

    expect(pinSpy).toHaveBeenCalledWith(true);
    expect(result.current.settings.alwaysOnTop).toBe(true);
  });

  it("loads and mutates custom interrupt reasons and forwards finish payload", async () => {
    let clock = 1_700_000_000_000;
    const bridge = createMockBridge({ empty: true, now: () => clock });
    const finishSpy = vi.spyOn(bridge, "finishFocus");

    const { result } = renderHook(() => useFocusEngine(bridge));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.interruptReasons).toEqual([]);

    let createdId = "";
    await act(async () => {
      const created = await result.current.createInterruptReason("临时打断");
      createdId = created.id;
    });
    expect(result.current.interruptReasons).toHaveLength(1);

    await act(async () => {
      await result.current.start();
    });
    clock += 120_000;
    await act(async () => {
      await result.current.finish(createdId, "接快递");
    });

    expect(finishSpy).toHaveBeenCalledWith(createdId, "接快递");
    expect(result.current.postFinish?.session?.interruptReasonId).toBe(
      createdId
    );
    expect(result.current.postFinish?.session?.note).toBe("接快递");
  });
});
