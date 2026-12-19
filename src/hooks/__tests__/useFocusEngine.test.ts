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
});
