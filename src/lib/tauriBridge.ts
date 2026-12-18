import { invoke } from "@tauri-apps/api/core";
import {
  DEFAULT_GRACE_SEC,
  MAX_GRACE_SEC,
  type AppSettings,
  type BackgroundReminderStatus,
  type FinishResult,
  type FocusSession,
  type HapticKind,
  type HistoryPayload,
  type SessionStatus,
  type Tag,
  type TagColorKey,
  type TimerPhase,
  type TimerSnapshot,
} from "../types/focus";

export interface FocusBridge {
  getTimerSnapshot(): Promise<TimerSnapshot>;
  startFocus(plannedMin: number, tagId: string | null): Promise<TimerSnapshot>;
  pauseFocus(): Promise<TimerSnapshot>;
  resumeFocus(): Promise<TimerSnapshot>;
  finishFocus(): Promise<FinishResult>;
  updateActiveTag(tagId: string | null): Promise<TimerSnapshot>;
  updateSessionTag(sessionId: string, tagId: string | null): Promise<FocusSession>;
  listTags(): Promise<Tag[]>;
  createTag(name: string, colorKey?: TagColorKey): Promise<Tag>;
  updateTag(id: string, name: string, colorKey: TagColorKey): Promise<Tag>;
  setTagArchived(id: string, archived: boolean): Promise<Tag>;
  reorderTags(ids: string[]): Promise<Tag[]>;
  deleteTag(id: string): Promise<void>;
  getHistory(
    tagId: string | null,
    todayStartMs: number,
    weekStartMs: number
  ): Promise<HistoryPayload>;
  deleteSession(sessionId: string): Promise<void>;
  getSettings(): Promise<AppSettings>;
  updateSettings(settings: AppSettings): Promise<AppSettings>;
  getBackgroundReminderStatus(): Promise<BackgroundReminderStatus>;
  requestIgnoreBatteryOptimization(): Promise<void>;
  openNotificationSettings(): Promise<void>;
  performHaptic(kind: HapticKind): Promise<void>;
  setSystemBarsTheme(isDark: boolean): Promise<void>;
  setBackIntercept(enabled: boolean): Promise<void>;
  setImmersiveMode(enabled: boolean): Promise<void>;
  openDndSettings(): Promise<void>;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function getPreviewStateOverride(): string | null {
  if (typeof window === "undefined") return null;
  const searchState = new URLSearchParams(window.location.search).get("state");
  if (searchState) return searchState;
  const hash = window.location.hash;
  const qIdx = hash.indexOf("?");
  if (qIdx !== -1) {
    return new URLSearchParams(hash.slice(qIdx + 1)).get("state");
  }
  return null;
}

function createTauriBridge(): FocusBridge {
  return {
    getTimerSnapshot: () => invoke("get_timer_snapshot"),
    startFocus: (plannedMin, tagId) =>
      invoke("start_focus", { plannedMin, tagId }),
    pauseFocus: () => invoke("pause_focus"),
    resumeFocus: () => invoke("resume_focus"),
    finishFocus: () => invoke("finish_focus"),
    updateActiveTag: (tagId) => invoke("update_active_tag", { tagId }),
    updateSessionTag: (sessionId, tagId) =>
      invoke("update_session_tag", { sessionId, tagId }),
    listTags: () => invoke("list_tags"),
    createTag: (name, colorKey) => invoke("create_tag", { name, colorKey }),
    updateTag: (id, name, colorKey) =>
      invoke("update_tag", { id, name, colorKey }),
    setTagArchived: (id, archived) =>
      invoke("set_tag_archived", { id, archived }),
    reorderTags: (ids) => invoke("reorder_tags", { ids }),
    deleteTag: (id) => invoke("delete_tag", { id }),
    getHistory: (tagId, todayStartMs, weekStartMs) =>
      invoke("get_history", { tagId, todayStartMs, weekStartMs }),
    deleteSession: (sessionId) => invoke("delete_session", { sessionId }),
    getSettings: () => invoke("get_settings"),
    updateSettings: (settings) => invoke("update_settings", { settings }),
    getBackgroundReminderStatus: () => invoke("get_background_reminder_status"),
    requestIgnoreBatteryOptimization: () =>
      invoke("request_ignore_battery_optimization"),
    openNotificationSettings: () => invoke("open_notification_settings"),
    performHaptic: (kind) => invoke("perform_haptic", { kind }),
    setSystemBarsTheme: (isDark) => invoke("set_system_bars_theme", { isDark }),
    setBackIntercept: (enabled) => invoke("set_back_intercept", { enabled }),
    setImmersiveMode: (enabled) => invoke("set_immersive_mode", { enabled }),
    openDndSettings: () => invoke("open_dnd_settings"),
  };
}

interface MockActive {
  sessionId: string;
  tagId: string | null;
  startedAtMs: number;
  plannedSec: number;
  graceSec: number;
  pausedTotalMs: number;
  pausedAtMs: number | null;
  cueFired: boolean;
}

/**
 * In-memory mirror of the Rust state machine for browser preview and tests.
 * Keeps `vite preview` and automated visual audits deterministic outside Tauri.
 */
export function createMockBridge(options?: {
  empty?: boolean;
  immersive?: boolean;
  now?: () => number;
  backgroundReminderStatus?: BackgroundReminderStatus;
}): FocusBridge {
  const nowFn = options?.now ?? (() => Date.now());
  const baseNow = nowFn();
  const reminderStatus: BackgroundReminderStatus =
    options?.backgroundReminderStatus ?? {
      supported: false,
      notificationGranted: true,
      batteryOptimizationIgnored: true,
      dndGranted: false,
    };

  let settings: AppSettings = {
    themeMode: "system",
    graceSec: DEFAULT_GRACE_SEC,
    cueMode: "sound_vibrate",
    keepScreenOn: false,
    lastDurationMin: 25,
    focusModeEnabled: Boolean(options?.immersive),
    focusModeDnd: false,
  };

  let tags: Tag[] = options?.empty
    ? []
    : [
        {
          id: "tag-reading",
          name: "深度阅读",
          colorKey: "sage",
          createdAtMs: baseNow - 86_400_000 * 5,
          archivedAtMs: null,
          sortOrder: 0,
        },
        {
          id: "tag-writing",
          name: "产品写作",
          colorKey: "amber",
          createdAtMs: baseNow - 86_400_000 * 4,
          archivedAtMs: null,
          sortOrder: 1,
        },
        {
          id: "tag-code",
          name: "代码架构",
          colorKey: "slate",
          createdAtMs: baseNow - 86_400_000 * 2,
          archivedAtMs: null,
          sortOrder: 2,
        },
      ];

  let sessions: FocusSession[] = options?.empty
    ? []
    : [
        {
          id: "sess-1",
          tagId: "tag-writing",
          tagName: "产品写作",
          tagColorKey: "amber",
          startedAtMs: baseNow - 3_600_000 * 2,
          endedAtMs: baseNow - 3_600_000 * 2 + 2_280_000,
          plannedSec: 1500,
          actualFocusSec: 2280,
          overtimeSec: 780,
          pausedSec: 0,
          status: "overtime",
        },
        {
          id: "sess-2",
          tagId: null,
          tagName: null,
          tagColorKey: null,
          startedAtMs: baseNow - 3_600_000 * 4,
          endedAtMs: baseNow - 3_600_000 * 4 + 1_500_000,
          plannedSec: 1500,
          actualFocusSec: 1500,
          overtimeSec: 0,
          pausedSec: 45,
          status: "completed",
        },
        {
          id: "sess-3",
          tagId: "tag-reading",
          tagName: "深度阅读",
          tagColorKey: "sage",
          startedAtMs: baseNow - 86_400_000 - 3_600_000,
          endedAtMs: baseNow - 86_400_000 - 3_600_000 + 3_120_000,
          plannedSec: 2700,
          actualFocusSec: 3120,
          overtimeSec: 420,
          pausedSec: 0,
          status: "overtime",
        },
      ];

  let active: MockActive | null = options?.immersive
    ? {
        sessionId: "mock-sess-immersive",
        tagId: "tag-writing",
        startedAtMs: baseNow - 342_000,
        plannedSec: 1500,
        graceSec: DEFAULT_GRACE_SEC,
        pausedTotalMs: 0,
        pausedAtMs: null,
        cueFired: false,
      }
    : null;
  let seq = 100;

  function computeSnapshot(): TimerSnapshot {
    if (!active) {
      const plannedSec = settings.lastDurationMin * 60;
      return {
        phase: "idle",
        sessionId: null,
        tagId: null,
        startedAtMs: null,
        plannedSec,
        graceSec: settings.graceSec,
        elapsedFocusSec: 0,
        remainingSec: plannedSec,
        overtimeSec: 0,
        pausedSec: 0,
        pausedFromPhase: null,
        cueJustTriggered: false,
      };
    }

    const now = nowFn();
    const refMs = active.pausedAtMs ?? now;
    const rawSpan = Math.max(0, refMs - active.startedAtMs);
    const effectiveMs = Math.max(0, rawSpan - active.pausedTotalMs);
    const elapsedSec = Math.floor(effectiveMs / 1000);
    const curPause = active.pausedAtMs ? Math.max(0, now - active.pausedAtMs) : 0;
    const pausedSec = Math.floor((active.pausedTotalMs + curPause) / 1000);

    let basePhase: TimerPhase;
    if (elapsedSec < active.plannedSec) {
      basePhase = "focusing";
    } else if (
      active.graceSec > 0 &&
      elapsedSec < active.plannedSec + active.graceSec
    ) {
      basePhase = "grace_overtime";
    } else {
      basePhase = "overtime";
    }

    let cueJustTriggered = false;
    if (active.pausedAtMs === null && elapsedSec >= active.plannedSec && !active.cueFired) {
      active.cueFired = true;
      cueJustTriggered = true;
    }

    const phase: TimerPhase = active.pausedAtMs !== null ? "paused" : basePhase;

    return {
      phase,
      sessionId: active.sessionId,
      tagId: active.tagId,
      startedAtMs: active.startedAtMs,
      plannedSec: active.plannedSec,
      graceSec: active.graceSec,
      elapsedFocusSec: elapsedSec,
      remainingSec: Math.max(0, active.plannedSec - elapsedSec),
      overtimeSec: Math.max(0, elapsedSec - active.plannedSec),
      pausedSec,
      pausedFromPhase: phase === "paused" ? basePhase : null,
      cueJustTriggered,
    };
  }

  function hydrateSession(s: FocusSession): FocusSession {
    const tag = s.tagId ? tags.find((t) => t.id === s.tagId) ?? null : null;
    return {
      ...s,
      tagName: tag ? tag.name : null,
      tagColorKey: tag ? tag.colorKey : null,
    };
  }

  return {
    async getTimerSnapshot() {
      return computeSnapshot();
    },
    async startFocus(plannedMin, tagId) {
      const clamped = Math.max(1, Math.min(120, Math.round(plannedMin)));
      settings = { ...settings, lastDurationMin: clamped };
      active = {
        sessionId: `mock-sess-${++seq}`,
        tagId,
        startedAtMs: nowFn(),
        plannedSec: clamped * 60,
        graceSec: settings.graceSec,
        pausedTotalMs: 0,
        pausedAtMs: null,
        cueFired: false,
      };
      return computeSnapshot();
    },
    async pauseFocus() {
      if (active && active.pausedAtMs === null) {
        active.pausedAtMs = nowFn();
      }
      return computeSnapshot();
    },
    async resumeFocus() {
      if (active && active.pausedAtMs !== null) {
        active.pausedTotalMs += Math.max(0, nowFn() - active.pausedAtMs);
        active.pausedAtMs = null;
      }
      return computeSnapshot();
    },
    async finishFocus() {
      if (!active) {
        return { saved: false, discardedShort: false, session: null };
      }
      const snap = computeSnapshot();
      const basePhase = snap.pausedFromPhase ?? snap.phase;
      const rec = active;
      active = null;

      if (basePhase === "focusing" && snap.elapsedFocusSec < 60) {
        return { saved: false, discardedShort: true, session: null };
      }

      let actualFocusSec = snap.elapsedFocusSec;
      let overtimeSec = 0;
      let status: SessionStatus = "early_ended";
      if (basePhase === "grace_overtime") {
        actualFocusSec = rec.plannedSec;
        overtimeSec = 0;
        status = "completed";
      } else if (basePhase === "overtime") {
        overtimeSec = Math.max(0, snap.elapsedFocusSec - rec.plannedSec);
        status = overtimeSec > 0 ? "overtime" : "completed";
      }

      const created = hydrateSession({
        id: rec.sessionId,
        tagId: rec.tagId,
        tagName: null,
        tagColorKey: null,
        startedAtMs: rec.startedAtMs,
        endedAtMs: Math.max(rec.startedAtMs, nowFn()),
        plannedSec: rec.plannedSec,
        actualFocusSec,
        overtimeSec,
        pausedSec: snap.pausedSec,
        status,
      });
      sessions = [created, ...sessions];
      return { saved: true, discardedShort: false, session: created };
    },
    async updateActiveTag(tagId) {
      if (active) {
        active.tagId = tagId;
      }
      return computeSnapshot();
    },
    async updateSessionTag(sessionId, tagId) {
      const idx = sessions.findIndex((s) => s.id === sessionId);
      if (idx === -1) throw new Error("专注记录不存在");
      const updated = hydrateSession({ ...sessions[idx], tagId });
      sessions = [
        ...sessions.slice(0, idx),
        updated,
        ...sessions.slice(idx + 1),
      ];
      return updated;
    },
    async listTags() {
      return [...tags].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.createdAtMs - b.createdAtMs
      );
    },
    async createTag(name, colorKey = "stone") {
      const trimmed = name.trim();
      if (!trimmed) throw new Error("事项名称不能为空");
      if (trimmed.length > 24) throw new Error("事项名称不能超过 24 个字符");
      if (tags.some((t) => t.name.toLowerCase() === trimmed.toLowerCase())) {
        throw new Error("已存在同名事项");
      }
      const nextSort =
        tags.reduce((max, t) => Math.max(max, t.sortOrder), -1) + 1;
      const tag: Tag = {
        id: `tag-${++seq}`,
        name: trimmed,
        colorKey,
        createdAtMs: nowFn(),
        archivedAtMs: null,
        sortOrder: nextSort,
      };
      tags = [...tags, tag];
      return tag;
    },
    async updateTag(id, name, colorKey) {
      const trimmed = name.trim();
      if (!trimmed) throw new Error("事项名称不能为空");
      if (trimmed.length > 24) throw new Error("事项名称不能超过 24 个字符");
      if (
        tags.some(
          (t) => t.id !== id && t.name.toLowerCase() === trimmed.toLowerCase()
        )
      ) {
        throw new Error("已存在同名事项");
      }
      const idx = tags.findIndex((t) => t.id === id);
      if (idx === -1) throw new Error("事项不存在");
      const updated: Tag = { ...tags[idx], name: trimmed, colorKey };
      tags = [...tags.slice(0, idx), updated, ...tags.slice(idx + 1)];
      sessions = sessions.map((s) => (s.tagId === id ? hydrateSession(s) : s));
      return updated;
    },
    async setTagArchived(id, archived) {
      const idx = tags.findIndex((t) => t.id === id);
      if (idx === -1) throw new Error("事项不存在");
      const updated: Tag = {
        ...tags[idx],
        archivedAtMs: archived ? nowFn() : null,
      };
      tags = [...tags.slice(0, idx), updated, ...tags.slice(idx + 1)];
      return updated;
    },
    async reorderTags(ids) {
      const orderMap = new Map(ids.map((id, i) => [id, i]));
      tags = tags
        .map((t) =>
          orderMap.has(t.id) ? { ...t, sortOrder: orderMap.get(t.id)! } : t
        )
        .sort(
          (a, b) => a.sortOrder - b.sortOrder || a.createdAtMs - b.createdAtMs
        );
      return [...tags];
    },
    async deleteTag(id) {
      tags = tags.filter((t) => t.id !== id);
      if (active && active.tagId === id) {
        active.tagId = null;
      }
      sessions = sessions.map((s) =>
        s.tagId === id
          ? { ...s, tagId: null, tagName: null, tagColorKey: null }
          : s
      );
    },
    async getHistory(tagId, todayStartMs, weekStartMs) {
      const hydrated = sessions.map(hydrateSession);
      const todayRows = hydrated.filter((s) => s.startedAtMs >= todayStartMs);
      const weekRows = hydrated.filter((s) => s.startedAtMs >= weekStartMs);
      const filtered =
        tagId === null
          ? hydrated
          : tagId === "__untagged__"
            ? hydrated.filter((s) => s.tagId === null)
            : hydrated.filter((s) => s.tagId === tagId);
      const usedTagIds = Array.from(
        new Set(
          hydrated
            .map((s) => s.tagId)
            .filter((id): id is string => id !== null)
        )
      );
      return {
        summary: {
          todayFocusSec: todayRows.reduce((a, b) => a + b.actualFocusSec, 0),
          todayOvertimeSec: todayRows.reduce((a, b) => a + b.overtimeSec, 0),
          todaySessions: todayRows.length,
          weekFocusSec: weekRows.reduce((a, b) => a + b.actualFocusSec, 0),
          weekOvertimeSec: weekRows.reduce((a, b) => a + b.overtimeSec, 0),
          weekSessions: weekRows.length,
        },
        sessions: filtered,
        usedTagIds,
      };
    },
    async deleteSession(sessionId) {
      sessions = sessions.filter((s) => s.id !== sessionId);
    },
    async getSettings() {
      return { ...settings };
    },
    async updateSettings(next) {
      const normalizedGrace = Number.isFinite(next.graceSec)
        ? Math.max(0, Math.min(MAX_GRACE_SEC, Math.round(next.graceSec)))
        : DEFAULT_GRACE_SEC;
      settings = { ...next, graceSec: normalizedGrace };
      return { ...settings };
    },
    async getBackgroundReminderStatus() {
      return { ...reminderStatus };
    },
    async requestIgnoreBatteryOptimization() {
      reminderStatus.batteryOptimizationIgnored = true;
    },
    async openNotificationSettings() {
      reminderStatus.notificationGranted = true;
    },
    async performHaptic() {},
    async setSystemBarsTheme() {},
    async setBackIntercept() {},
    async setImmersiveMode() {},
    async openDndSettings() {
      reminderStatus.dndGranted = true;
    },
  };
}

let cachedBridge: FocusBridge | null = null;

export function getFocusBridge(): FocusBridge {
  if (!cachedBridge) {
    if (isTauriRuntime()) {
      cachedBridge = createTauriBridge();
    } else {
      const override = getPreviewStateOverride();
      cachedBridge = createMockBridge({
        empty: override === "empty",
        immersive: override === "immersive",
      });
    }
  }
  return cachedBridge;
}
