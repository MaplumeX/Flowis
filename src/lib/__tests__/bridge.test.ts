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
    const history = await bridge.getHistory({
      tagId: null,
      todayStartMs: 0,
      weekStartMs: 0,
    });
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
    const history = await bridge.getHistory({
      tagId: b.id,
      todayStartMs: 0,
      weekStartMs: 0,
    });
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

  it("supports note updates, start-time shifting, duration normalization, pagination, search, and undo restore", async () => {
    const base = new Date(2026, 11, 19, 9, 0, 0).getTime();
    let clock = base + 300 * 60_000;
    const bridge = createMockBridge({ empty: true, now: () => clock });
    const t1 = await bridge.createTag("深度阅读", "sage");

    // Seed a real overtime session via live timer (25m + 10m = 35m)
    clock = base;
    await bridge.startFocus(25, t1.id);
    clock += 35 * 60_000;
    const finished = await bridge.finishFocus();
    const otId = finished.session!.id;
    clock = base + 300 * 60_000;

    // 1) Update note only -> preserves overtime/status
    const noteUpdated = await bridge.updateSession({
      sessionId: otId,
      tagId: t1.id,
      note: "  核心结论笔记  ",
    });
    expect(noteUpdated.note).toBe("核心结论笔记");
    expect(noteUpdated.overtimeSec).toBe(600);
    expect(noteUpdated.status).toBe("overtime");

    // 2) Shift start time only -> keeps overtime/status and shifts end
    const shifted = await bridge.updateSession({
      sessionId: otId,
      tagId: t1.id,
      note: "核心结论笔记",
      newStartedAtMs: base + 10 * 60_000,
    });
    expect(shifted.endedAtMs).toBe(base + 45 * 60_000);
    expect(shifted.overtimeSec).toBe(600);

    // 3) Explicitly change duration -> normalizes to completed
    const normalized = await bridge.updateSession({
      sessionId: otId,
      tagId: null,
      note: "",
      newStartedAtMs: base + 10 * 60_000,
      newDurationMin: 40,
    });
    expect(normalized.status).toBe("completed");
    expect(normalized.actualFocusSec).toBe(2400);
    expect(normalized.overtimeSec).toBe(0);
    expect(normalized.note).toBeNull();

    // 4) Backfill sessions for pagination & search
    clock = base + 300 * 60_000;
    await bridge.createManualSession(base + 100 * 60_000, 20, t1.id, "项目 A 复盘");
    await bridge.createManualSession(base + 140 * 60_000, 25, t1.id, "项目 B 复盘");
    const page1 = await bridge.getHistory({
      tagId: null,
      todayStartMs: base,
      weekStartMs: base,
      limit: 2,
    });
    expect(page1.totalCount).toBe(3);
    expect(page1.hasMore).toBe(true);
    const last = page1.sessions[page1.sessions.length - 1];
    const page2 = await bridge.getHistory({
      tagId: null,
      todayStartMs: base,
      weekStartMs: base,
      cursorStartedAtMs: last.startedAtMs,
      cursorId: last.id,
      limit: 2,
    });
    expect(page2.hasMore).toBe(false);
    expect(page2.sessions).toHaveLength(1);

    const searchRes = await bridge.getHistory({
      tagId: null,
      search: "项目 a",
      todayStartMs: base,
      weekStartMs: base,
    });
    expect(searchRes.totalCount).toBe(1);
    expect(searchRes.sessions[0].note).toBe("项目 A 复盘");

    // 5) Delete & restore with deleted tag nulled; overlapping restore rejected
    const target = searchRes.sessions[0];
    await bridge.deleteSession(target.id);
    await bridge.deleteTag(t1.id);
    const restored = await bridge.restoreSession(target);
    expect(restored.id).toBe(target.id);
    expect(restored.tagId).toBeNull();
    expect(restored.note).toBe("项目 A 复盘");

    await bridge.deleteSession(target.id);
    await bridge.createManualSession(base + 105 * 60_000, 10, null, null);
    await expect(bridge.restoreSession(target)).rejects.toThrow("重叠");
  });

  it("supports open-ended count-up sessions, <60s discard, stats aggregation, and lastTimerMode persistence", async () => {
    let clock = 1_700_000_000_000;
    const bridge = createMockBridge({ empty: true, now: () => clock });
    const tag = await bridge.createTag("自由阅读", "sage");

    // Default idle mode is countdown
    expect((await bridge.getTimerSnapshot()).timerMode).toBe("countdown");

    // Short count-up (< 60s) discards without saving
    const shortStart = await bridge.startCountUp(tag.id);
    expect(shortStart.phase).toBe("focusing");
    expect(shortStart.timerMode).toBe("count_up");
    expect(shortStart.plannedSec).toBe(0);
    expect(shortStart.remainingSec).toBe(0);
    expect(shortStart.overtimeSec).toBe(0);
    expect(shortStart.cueJustTriggered).toBe(false);
    expect((await bridge.getSettings()).lastTimerMode).toBe("count_up");

    clock += 40_000;
    const shortFinish = await bridge.finishFocus();
    expect(shortFinish.saved).toBe(false);
    expect(shortFinish.discardedShort).toBe(true);
    expect((await bridge.getTimerSnapshot()).timerMode).toBe("count_up");

    // Long count-up (>= 60m) with pause excluded, never triggers cue/grace/overtime
    await bridge.startCountUp(tag.id);
    clock += 1800_000;
    await bridge.pauseFocus();
    clock += 600_000;
    await bridge.resumeFocus();
    clock += 2400_000; // total active focus = 4200s (70m)

    const running = await bridge.getTimerSnapshot();
    expect(running.phase).toBe("focusing");
    expect(running.timerMode).toBe("count_up");
    expect(running.elapsedFocusSec).toBe(4200);
    expect(running.pausedSec).toBe(600);
    expect(running.overtimeSec).toBe(0);
    expect(running.cueJustTriggered).toBe(false);

    const saved = await bridge.finishFocus();
    expect(saved.saved).toBe(true);
    expect(saved.session?.status).toBe("completed");
    expect(saved.session?.plannedSec).toBe(0);
    expect(saved.session?.actualFocusSec).toBe(4200);
    expect(saved.session?.overtimeSec).toBe(0);

    const period = buildStatsPeriod("week", 0, new Date(clock));
    const stats = await bridge.getStats(period.query);
    expect(stats.totalFocusSec).toBe(4200);
    expect(stats.totalOvertimeSec).toBe(0);
    expect(stats.statusBreakdown.completedCount).toBe(1);
    expect(stats.statusBreakdown.completedFocusSec).toBe(4200);

    // Switching back to countdown updates lastTimerMode
    await bridge.startFocus(25, null);
    expect((await bridge.getSettings()).lastTimerMode).toBe("countdown");
  });

  it("supports mock account probe, HTTP classification, login/logout, and switch guard", async () => {
    const bridge = createMockBridge({ richHistory: true });

    await expect(
      bridge.probeSyncServer("http://192.168.1.20:8080", false)
    ).rejects.toThrow("局域网未加密 HTTP");
    const info = await bridge.probeSyncServer("http://192.168.1.20:8080/", true);
    expect(info.httpSecurity).toBe("lan_http");
    expect(info.normalizedUrl).toBe("http://192.168.1.20:8080");

    const reg = await bridge.registerAccount({
      serverUrl: "https://flowis.example.com",
      allowInsecureHttp: false,
      username: "alice",
      password: "password-123",
    });
    expect(reg.status).toBe("ok");
    expect(reg.accountState?.loggedIn).toBe(true);

    // Logout keeping local data
    const afterLogout = await bridge.logoutAccount(false);
    expect(afterLogout.loggedIn).toBe(false);
    expect(afterLogout.lastOwnerUsername).toBe("alice");

    // Switching to another account triggers wipe confirmation guard
    const guarded = await bridge.loginAccount({
      serverUrl: "https://flowis.example.com",
      allowInsecureHttp: false,
      username: "bob",
      password: "password-123",
    });
    expect(guarded.status).toBe("requires_local_wipe_confirmation");
    expect(guarded.previousUsername).toBe("alice");

    const confirmed = await bridge.loginAccount({
      serverUrl: "https://flowis.example.com",
      allowInsecureHttp: false,
      username: "bob",
      password: "password-123",
      confirmLocalWipe: true,
    });
    expect(confirmed.status).toBe("ok");
    expect(confirmed.accountState?.username).toBe("bob");
  });

  it("persists device-local desktop settings and exposes platformInfo", async () => {
    const bridge = createMockBridge({
      platformInfo: {
        platform: "linux",
        isDesktop: true,
        supportsTray: true,
        supportsAlwaysOnTop: true,
        supportsNativeNotification: true,
        supportsAndroidPermissions: false,
        supportsUpdater: false,
      },
    });

    expect((await bridge.getPlatformInfo()).isDesktop).toBe(true);
    const initial = await bridge.getSettings();
    expect(initial.closeToTray).toBe(true);
    expect(initial.alwaysOnTop).toBe(false);

    await bridge.setAlwaysOnTop(true);
    expect((await bridge.getSettings()).alwaysOnTop).toBe(true);

    const saved = await bridge.updateSettings({
      ...initial,
      closeToTray: false,
      alwaysOnTop: true,
    });
    expect(saved.closeToTray).toBe(false);
    expect(saved.alwaysOnTop).toBe(true);
    await expect(bridge.hideToTray()).resolves.toBeUndefined();
    await expect(bridge.exitApp()).resolves.toBeUndefined();
  });

  it("mirrors Rust rules for custom interrupt reasons, caps, early-end capture, filtering, and stats", async () => {
    let clock = new Date(2026, 11, 20, 10, 0, 0).getTime();
    const bridge = createMockBridge({ empty: true, now: () => clock });
    expect(await bridge.listInterruptReasons()).toEqual([]);

    await expect(bridge.createInterruptReason("  ")).rejects.toThrow("不能为空");
    await expect(
      bridge.createInterruptReason("一二三四五六七八九十甲乙丙丁戊己庚")
    ).rejects.toThrow("16");

    const r1 = await bridge.createInterruptReason("  临时会议  ");
    expect(r1.name).toBe("临时会议");
    await expect(bridge.createInterruptReason("临时会议")).rejects.toThrow(
      "已存在同名早退原因"
    );

    const r2 = await bridge.createInterruptReason("突发消息");
    for (let i = 3; i <= 12; i += 1) {
      await bridge.createInterruptReason(`原因${i}`);
    }
    await expect(bridge.createInterruptReason("超额")).rejects.toThrow("12");

    // Archive frees one slot; restoring while full fails
    await bridge.setInterruptReasonArchived(r1.id, true);
    const r13 = await bridge.createInterruptReason("新原因");
    await expect(
      bridge.setInterruptReasonArchived(r1.id, false)
    ).rejects.toThrow("12");

    // Reorder persists sortOrder
    const activeIds = (await bridge.listInterruptReasons())
      .filter((r) => r.archivedAtMs === null)
      .map((r) => r.id);
    const swapped = [
      r13.id,
      r2.id,
      ...activeIds.filter((id) => id !== r13.id && id !== r2.id),
    ];
    const reordered = (await bridge.reorderInterruptReasons(swapped)).filter(
      (r) => r.archivedAtMs === null
    );
    expect(reordered[0].id).toBe(r13.id);
    expect(reordered[1].id).toBe(r2.id);

    // Validation failure on finishFocus preserves active session
    await bridge.startFocus(25, null);
    clock += 120_000;
    await expect(
      bridge.finishFocus(r2.id, "长".repeat(201))
    ).rejects.toThrow("200");
    expect((await bridge.getTimerSnapshot()).phase).toBe("focusing");

    // Valid early-end persists reason + trimmed note
    const ee1 = (await bridge.finishFocus(r2.id, "  紧急沟通  ")).session!;
    expect(ee1.status).toBe("early_ended");
    expect(ee1.interruptReasonId).toBe(r2.id);
    expect(ee1.interruptReasonName).toBe("突发消息");
    expect(ee1.note).toBe("紧急沟通");

    // Unspecified early-end
    clock += 300_000;
    await bridge.startFocus(25, null);
    clock += 120_000;
    const ee2 = (await bridge.finishFocus(null, null)).session!;
    expect(ee2.interruptReasonId).toBeNull();

    // Filter history by reason & __none__
    const filtered = await bridge.getHistory({
      tagId: null,
      interruptReasonId: r2.id,
      todayStartMs: clock - 86_400_000,
      weekStartMs: clock - 86_400_000,
    });
    expect(filtered.totalCount).toBe(1);
    expect(filtered.filteredFocusSec).toBe(120);
    expect(filtered.filteredOvertimeSec).toBe(0);
    expect(filtered.sessions[0].id).toBe(ee1.id);
    expect(filtered.usedInterruptReasonIds).toEqual([r2.id]);

    const unspec = await bridge.getHistory({
      tagId: null,
      interruptReasonId: "__none__",
      todayStartMs: clock - 86_400_000,
      weekStartMs: clock - 86_400_000,
    });
    expect(unspec.totalCount).toBe(1);
    expect(unspec.filteredFocusSec).toBe(120);
    expect(unspec.filteredOvertimeSec).toBe(0);
    expect(unspec.sessions[0].id).toBe(ee2.id);

    // Stats reconcile counts and place __none__ last
    const period = buildStatsPeriod("week", 0, new Date(clock));
    const stats = await bridge.getStats(period.query);
    expect(stats.statusBreakdown.earlyEndedCount).toBe(2);
    expect(stats.interruptReasonStats.map((x) => x.reasonId)).toEqual([
      r2.id,
      "__none__",
    ]);

    // Deleting r2 clears linked session reason while preserving duration
    await bridge.deleteInterruptReason(r2.id);
    const afterDel = await bridge.getHistory({
      tagId: null,
      interruptReasonId: "__none__",
      todayStartMs: clock - 86_400_000,
      weekStartMs: clock - 86_400_000,
    });
    expect(afterDel.totalCount).toBe(2);
    expect(
      afterDel.sessions.find((s) => s.id === ee1.id)?.actualFocusSec
    ).toBe(120);

    // Restoring archived reason succeeds after freeing slot
    await expect(
      bridge.setInterruptReasonArchived(r1.id, false)
    ).resolves.toMatchObject({ archivedAtMs: null });
  });

  it("mirrors Rust enhanced getStats: matter slicing, previous comparison, heatmap, weekdays, and all period", async () => {
    const now = new Date(2026, 11, 23, 18, 0, 0); // Wed 2026-12-23
    const bridge = createMockBridge({ richHistory: true, now: () => now.getTime() });
    const emptyTag = await bridge.createTag("未开始事项", "plum");

    const weekSpec = buildStatsPeriod("week", 0, now);
    const weekStats = await bridge.getStats(weekSpec.query);
    expect(weekStats.hasAnySessionsGlobal).toBe(true);
    expect(weekStats.hasAnySessions).toBe(true);
    expect(weekStats.longestSessionSec).toBeGreaterThanOrEqual(2280);
    expect(weekStats.totalPausedSec).toBeGreaterThanOrEqual(45);
    expect(weekStats.weekdayBuckets).toHaveLength(7);
    expect(weekStats.heatmapDays.length).toBeGreaterThanOrEqual(5);
    expect(weekStats.previousSummary).not.toBeNull();
    expect(weekStats.usedTagIds).toContain("tag-archive-demo");
    expect(
      weekStats.trendBuckets.some((b) => b.tagSegments.length > 0 && b.bucketEndMs > b.bucketStartMs)
    ).toBe(true);

    // Filtering by a zero-session matter keeps hasAnySessionsGlobal=true and hasAnySessions=false
    const emptyMatterSpec = buildStatsPeriod("week", 0, now, emptyTag.id);
    const emptyMatterStats = await bridge.getStats(emptyMatterSpec.query);
    expect(emptyMatterStats.hasAnySessionsGlobal).toBe(true);
    expect(emptyMatterStats.hasAnySessions).toBe(false);
    expect(emptyMatterStats.sessionCount).toBe(0);
    expect(emptyMatterStats.streak.currentStreakDays).toBe(0);

    // All-time period aggregates all 7 richHistory sessions
    const allSpec = buildStatsPeriod("all", 0, now);
    const allStats = await bridge.getStats(allSpec.query);
    expect(allStats.allBucketGranularity).toBe("month");
    expect(allStats.sessionCount).toBe(7);
    expect(allStats.previousSummary).toBeNull();
    expect(allStats.firstSessionMs).not.toBeNull();
  });
});
