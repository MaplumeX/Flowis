import { describe, expect, it } from "vitest";
import { buildStatsPeriod } from "../stats";
import { createMockBridge } from "../tauriBridge";

describe("createMockBridge state machine parity", () => {
  it("supports tagless start, grace completion, overtime flow, and post-finish tag assignment", async () => {
    let clock = 1_700_000_000_000;
    const bridge = createMockBridge({ empty: true, now: () => clock });

    // Start 25m without tag
    const started = await bridge.startFocus(25, null);
    expect(started.phase).toBe("focusing");
    expect(started.remainingSec).toBe(1500);
    expect(started.tagId).toBeNull();

    // Advance into grace window (25m + 10s)
    clock += 1510 * 1000;
    const grace = await bridge.getTimerSnapshot();
    expect(grace.phase).toBe("grace_overtime");
    expect(grace.cueJustTriggered).toBe(true);

    // Advance past grace window (25m + 90s) -> overtime includes full 90s
    clock += 80 * 1000;
    const overtime = await bridge.getTimerSnapshot();
    expect(overtime.phase).toBe("overtime");
    expect(overtime.overtimeSec).toBe(90);
    expect(overtime.cueJustTriggered).toBe(false);

    // Finish and verify overtime session saved
    const finished = await bridge.finishFocus();
    expect(finished.saved).toBe(true);
    expect(finished.session?.status).toBe("overtime");
    expect(finished.session?.overtimeSec).toBe(90);
    expect(finished.session?.actualFocusSec).toBe(1590);

    // Create tag and assign retroactively
    const tag = await bridge.createTag("心流写作", "amber");
    const updated = await bridge.updateSessionTag(finished.session!.id, tag.id);
    expect(updated.tagName).toBe("心流写作");

    // Deleting tag keeps historical session intact
    await bridge.deleteTag(tag.id);
    const history = await bridge.getHistory(null, 0, 0);
    expect(history.sessions).toHaveLength(1);
    expect(history.sessions[0].tagId).toBeNull();
    expect(history.sessions[0].actualFocusSec).toBe(1590);
  });

  it("discards sessions ended early before 60 seconds and excludes paused time", async () => {
    let clock = 1_700_000_000_000;
    const bridge = createMockBridge({ empty: true, now: () => clock });

    await bridge.startFocus(10, null);
    clock += 20 * 1000;
    await bridge.pauseFocus();
    clock += 300 * 1000; // 5m paused should not count toward focus
    await bridge.resumeFocus();
    clock += 15 * 1000; // total effective focus = 35s

    const snap = await bridge.getTimerSnapshot();
    expect(snap.elapsedFocusSec).toBe(35);

    const res = await bridge.finishFocus();
    expect(res.saved).toBe(false);
    expect(res.discardedShort).toBe(true);
  });

  it("supports archiving, restoring, reordering matters, and tracking usedTagIds", async () => {
    let clock = 1_700_000_000_000;
    const bridge = createMockBridge({ empty: true, now: () => clock });

    const a = await bridge.createTag("阅读", "sage");
    clock += 1000;
    const b = await bridge.createTag("写作", "amber");
    clock += 1000;
    const c = await bridge.createTag("架构", "slate");

    // Duplicate check uses "事项" copy
    await expect(bridge.createTag("阅读", "stone")).rejects.toThrow(
      "已存在同名事项"
    );

    // Reorder active matters
    const reordered = await bridge.reorderTags([c.id, a.id, b.id]);
    expect(reordered.map((t) => t.id)).toEqual([c.id, a.id, b.id]);

    // Record a session under `a`, then archive `a`
    await bridge.startFocus(10, a.id);
    clock += 600 * 1000;
    await bridge.finishFocus();

    const archived = await bridge.setTagArchived(a.id, true);
    expect(archived.archivedAtMs).not.toBeNull();

    // Even when filtering by `b`, `usedTagIds` still includes archived `a`
    const history = await bridge.getHistory(b.id, 0, 0);
    expect(history.sessions).toHaveLength(0);
    expect(history.usedTagIds).toEqual([a.id]);

    // Restoring clears archivedAtMs
    const restored = await bridge.setTagArchived(a.id, false);
    expect(restored.archivedAtMs).toBeNull();
  });

  it("persists focusModeEnabled/focusModeDnd, supports immersive preview, and toggles mock DND access", async () => {
    const bridge = createMockBridge({
      backgroundReminderStatus: {
        supported: true,
        notificationGranted: true,
        batteryOptimizationIgnored: true,
        dndGranted: false,
      },
    });

    const initial = await bridge.getSettings();
    expect(initial.focusModeEnabled).toBe(false);
    expect(initial.focusModeDnd).toBe(false);

    const updated = await bridge.updateSettings({
      ...initial,
      focusModeEnabled: true,
      focusModeDnd: true,
    });
    expect(updated.focusModeEnabled).toBe(true);
    expect(updated.focusModeDnd).toBe(true);

    const beforeDnd = await bridge.getBackgroundReminderStatus();
    expect(beforeDnd.dndGranted).toBe(false);
    await bridge.openDndSettings();
    const afterDnd = await bridge.getBackgroundReminderStatus();
    expect(afterDnd.dndGranted).toBe(true);

    const immersiveBridge = createMockBridge({ immersive: true });
    const immSettings = await immersiveBridge.getSettings();
    const immSnap = await immersiveBridge.getTimerSnapshot();
    expect(immSettings.focusModeEnabled).toBe(true);
    expect(immSnap.phase).toBe("focusing");
  });

  it("computes rich mock stats with stacked buckets, archived tags, statuses, and streak", async () => {
    const fixedNow = new Date(2026, 11, 19, 15, 0, 0).getTime(); // Saturday
    const bridge = createMockBridge({
      richHistory: true,
      now: () => fixedNow,
    });
    const spec = buildStatsPeriod("week", 0, new Date(fixedNow));
    const stats = await bridge.getStats(spec.query);

    expect(stats.hasAnySessions).toBe(true);
    expect(stats.sessionCount).toBe(6);
    expect(stats.totalOvertimeSec).toBe(1500);
    expect(stats.statusBreakdown.overtimeCount).toBe(3);
    expect(stats.statusBreakdown.completedCount).toBe(2);
    expect(stats.statusBreakdown.earlyEndedCount).toBe(1);
    expect(stats.tagStats.some((t) => t.tagId === "__untagged__")).toBe(true);
    expect(stats.tagStats.some((t) => t.archived)).toBe(true);
    expect(stats.streak.currentStreakDays).toBe(5);
    expect(stats.streak.activeToday).toBe(true);
    expect(stats.hourlyBuckets).toHaveLength(24);
    expect(stats.trendBuckets).toHaveLength(7);
  });

  it("persists autoCheckUpdates and mirrors Android updater mock permission flow", async () => {
    const bridge = createMockBridge({
      updateCheckResult: {
        supported: true,
        latestVersion: "0.2.0",
        pubDate: "2026-12-19T03:00:00.000Z",
        notes: "- 新增关于页",
        apkUrl:
          "https://github.com/MaplumeX/Flowis/releases/download/v0.2.0/Flowis-v0.2.0-arm64-v8a.apk",
        sha256: "a".repeat(64),
        size: 1024,
        releasePageUrl: "https://github.com/MaplumeX/Flowis/releases/tag/v0.2.0",
      },
      installPermissionGranted: false,
    });

    const settings = await bridge.getSettings();
    expect(settings.autoCheckUpdates).toBe(true);
    const saved = await bridge.updateSettings({
      ...settings,
      autoCheckUpdates: false,
    });
    expect(saved.autoCheckUpdates).toBe(false);

    const check = await bridge.checkAppUpdate("https://github.com/MaplumeX/Flowis/releases/latest/download/latest.json");
    expect(check.supported).toBe(true);
    expect(check.latestVersion).toBe("0.2.0");

    expect(await bridge.canInstallPackages()).toBe(false);
    const blocked = await bridge.downloadAndInstallUpdate(
      check.apkUrl!,
      check.sha256!,
      check.size,
    );
    expect(blocked.status).toBe("needs_permission");

    await bridge.openUnknownSourcesSettings();
    expect(await bridge.canInstallPackages()).toBe(true);
    const launched = await bridge.downloadAndInstallUpdate(
      check.apkUrl!,
      check.sha256!,
      check.size,
    );
    expect(launched.status).toBe("installer_launched");
  });

  it("validates manual session backfill bounds, future time, and overlaps in mock bridge", async () => {
    const base = new Date(2026, 11, 19, 10, 0, 0).getTime();
    const now = base + 120 * 60_000;
    const bridge = createMockBridge({ empty: true, now: () => now });
    const tag = await bridge.createTag("复盘", "slate");

    // Valid session ending exactly at now
    const s1 = await bridge.createManualSession(base + 90 * 60_000, 30, tag.id);
    expect(s1.status).toBe("completed");
    expect(s1.actualFocusSec).toBe(1800);
    expect(s1.overtimeSec).toBe(0);
    expect(s1.pausedSec).toBe(0);
    expect(s1.tagName).toBe("复盘");

    // Back-to-back session allowed
    const s2 = await bridge.createManualSession(base + 65 * 60_000, 25, null);
    expect(s2.endedAtMs).toBe(s1.startedAtMs);

    // Invalid duration / future / missing tag rejected
    await expect(bridge.createManualSession(base, 0, null)).rejects.toThrow("1–120");
    await expect(bridge.createManualSession(base, 121, null)).rejects.toThrow("1–120");
    await expect(
      bridge.createManualSession(now - 10 * 60_000, 20, null)
    ).rejects.toThrow("不能晚于当前时间");
    await expect(
      bridge.createManualSession(base, 20, "missing-tag")
    ).rejects.toThrow("事项不存在");

    // Overlap with existing session rejected
    await expect(
      bridge.createManualSession(base + 80 * 60_000, 15, null)
    ).rejects.toThrow("重叠");

    // Active session overlap rejected; ending right at active start is allowed
    let clock = base + 60 * 60_000;
    const live = createMockBridge({ empty: true, now: () => clock });
    await live.startFocus(25, null); // started at +60m
    clock += 15 * 60_000; // now is +75m
    await expect(
      live.createManualSession(base + 50 * 60_000, 10, null)
    ).resolves.toMatchObject({ status: "completed" });
    await expect(
      live.createManualSession(base + 60 * 60_000, 10, null)
    ).rejects.toThrow("进行中的专注重叠");
  });
});
