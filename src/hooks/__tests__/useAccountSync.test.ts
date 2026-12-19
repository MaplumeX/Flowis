import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import { useAccountSync } from "../useAccountSync";

describe("useAccountSync", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, "", "/");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("coalesces debounced mutation syncs strictly during idle phase and refreshes silently on pull", async () => {
    const bridge = createMockBridge({
      initialAccountState: {
        loggedIn: true,
        serverUrl: "https://flowis.example.com",
        httpSecurity: "https",
        userId: "u1",
        username: "alice",
        lastOwnerUsername: "alice",
      },
    });
    const syncSpy = vi.spyOn(bridge, "syncNow").mockResolvedValue({
      pushedCount: 1,
      pulledCount: 2,
      latestSeq: 5,
      syncedAtMs: Date.now(),
      accountState: {
        ...(await bridge.getAccountState()),
        lastSyncedAtMs: Date.now(),
        pendingChanges: 0,
      },
    });
    const onRemoteDataApplied = vi.fn();

    const { result, rerender } = renderHook(
      ({ isActiveFocus }) =>
        useAccountSync({
          bridge,
          settingsLoaded: true,
          isActiveFocus,
          onRemoteDataApplied,
        }),
      { initialProps: { isActiveFocus: false } }
    );

    // Wait for initial state load + initial idle sync
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(syncSpy).toHaveBeenCalledTimes(1);
    expect(onRemoteDataApplied).toHaveBeenCalledTimes(1);

    // Multiple mutations coalesce into a single debounced sync
    act(() => {
      result.current.scheduleMutationSync();
      vi.advanceTimersByTime(1000);
      result.current.scheduleMutationSync();
      vi.advanceTimersByTime(2400);
    });
    expect(syncSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(200);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(syncSpy).toHaveBeenCalledTimes(2);

    // Entering active focus blocks automatic sync until returning to idle
    rerender({ isActiveFocus: true });
    act(() => {
      result.current.scheduleMutationSync();
      vi.advanceTimersByTime(5000);
    });
    expect(syncSpy).toHaveBeenCalledTimes(2);

    // Returning to idle flushes the deferred sync immediately
    await act(async () => {
      rerender({ isActiveFocus: false });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(syncSpy).toHaveBeenCalledTimes(3);
  });

  it("does not auto-sync when logged out or during active focus on startup", async () => {
    const bridge = createMockBridge({
      initialAccountState: {
        loggedIn: true,
        serverUrl: "https://flowis.example.com",
        httpSecurity: "https",
        userId: "u1",
        username: "alice",
      },
    });
    const syncSpy = vi.spyOn(bridge, "syncNow");

    renderHook(() =>
      useAccountSync({
        bridge,
        settingsLoaded: true,
        isActiveFocus: true,
        onRemoteDataApplied: vi.fn(),
      })
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(5000);
    });
    expect(syncSpy).not.toHaveBeenCalled();
  });

  it("surfaces manual sync error and keeps silent errors quiet", async () => {
    const bridge = createMockBridge({
      initialAccountState: {
        loggedIn: true,
        serverUrl: "https://flowis.example.com",
        httpSecurity: "https",
        userId: "u1",
        username: "alice",
      },
    });
    vi.spyOn(bridge, "syncNow").mockRejectedValue(
      new Error("无法连接到服务器")
    );

    const { result } = renderHook(() =>
      useAccountSync({
        bridge,
        settingsLoaded: true,
        isActiveFocus: false,
        onRemoteDataApplied: vi.fn(),
      })
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    // Silent startup failure must not surface error banner.
    expect(result.current.syncError).toBeNull();

    // Explicit manual sync surfaces actionable error copy.
    await act(async () => {
      await result.current.syncNow();
    });
    expect(result.current.syncError).toContain("无法连接到服务器");
  });
});
