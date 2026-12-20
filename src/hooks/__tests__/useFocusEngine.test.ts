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
});
