import { invoke } from "@tauri-apps/api/core";
import {
  DEFAULT_GRACE_SEC,
  DEFAULT_QUICK_DURATIONS_MIN,
  HISTORY_PAGE_SIZE,
  MAX_DURATION_MIN,
  MAX_GRACE_SEC,
  MAX_NOTE_LENGTH,
  MIN_DURATION_MIN,
  normalizeQuickDurations,
  type AppSettings,
  type BackgroundReminderStatus,
  type FinishResult,
  type FocusSession,
  type HapticKind,
  type HistoryPayload,
  type HistoryQuery,
  type HourlyBucket,
  type PlatformInfo,
  type SessionStatus,
  type StatsPayload,
  type StatsQuery,
  type Tag,
  type TagColorKey,
  type TagStatItem,
  type TimerPhase,
  type TimerSnapshot,
  type TrendBucket,
  type UpdateSessionInput,
} from "../types/focus";
import type {
  AccountState,
  AuthActionResult,
  AuthDeviceSession,
  HttpSecurityLevel,
  LoginAccountInput,
  RegisterAccountInput,
  ServerInfo,
  SyncResult,
} from "../types/account";
import type { InstallLaunchResult, UpdateCheckResult } from "./updater";

export interface FocusBridge {
  getTimerSnapshot(): Promise<TimerSnapshot>;
  startFocus(plannedMin: number, tagId: string | null): Promise<TimerSnapshot>;
  startCountUp(tagId: string | null): Promise<TimerSnapshot>;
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
  getHistory(query: HistoryQuery): Promise<HistoryPayload>;
  getStats(query: StatsQuery): Promise<StatsPayload>;
  createManualSession(
    startedAtMs: number,
    durationMin: number,
    tagId: string | null,
    note?: string | null
  ): Promise<FocusSession>;
  updateSession(input: UpdateSessionInput): Promise<FocusSession>;
  restoreSession(session: FocusSession): Promise<FocusSession>;
  deleteSession(sessionId: string): Promise<void>;
  getSettings(): Promise<AppSettings>;
  updateSettings(settings: AppSettings): Promise<AppSettings>;
  getPlatformInfo(): Promise<PlatformInfo>;
  setAlwaysOnTop(enabled: boolean): Promise<void>;
  hideToTray(): Promise<void>;
  exitApp(): Promise<void>;
  getBackgroundReminderStatus(): Promise<BackgroundReminderStatus>;
  requestIgnoreBatteryOptimization(): Promise<void>;
  openNotificationSettings(): Promise<void>;
  performHaptic(kind: HapticKind): Promise<void>;
  setSystemBarsTheme(isDark: boolean): Promise<void>;
  setBackIntercept(enabled: boolean): Promise<void>;
  setImmersiveMode(enabled: boolean): Promise<void>;
  openDndSettings(): Promise<void>;
  checkAppUpdate(manifestUrl: string): Promise<UpdateCheckResult>;
  canInstallPackages(): Promise<boolean>;
  downloadAndInstallUpdate(
    apkUrl: string,
    sha256: string,
    size: number | null,
  ): Promise<InstallLaunchResult>;
  reopenCachedInstaller(): Promise<InstallLaunchResult>;
  cancelUpdateDownload(): Promise<void>;
  openUnknownSourcesSettings(): Promise<void>;
  openExternalUrl(url: string): Promise<void>;
  getAccountState(): Promise<AccountState>;
  probeSyncServer(
    serverUrl: string,
    allowInsecureHttp: boolean
  ): Promise<ServerInfo>;
  registerAccount(input: RegisterAccountInput): Promise<AuthActionResult>;
  loginAccount(input: LoginAccountInput): Promise<AuthActionResult>;
  syncNow(): Promise<SyncResult>;
  logoutAccount(clearLocalData: boolean): Promise<AccountState>;
  changeAccountPassword(
    currentPassword: string,
    newPassword: string
  ): Promise<void>;
  listAccountSessions(): Promise<AuthDeviceSession[]>;
  revokeAccountSession(sessionId: string): Promise<void>;
  deleteAccount(
    password: string,
    clearLocalData: boolean
  ): Promise<AccountState>;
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
    startCountUp: (tagId) => invoke("start_count_up", { tagId }),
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
    getHistory: (query) => invoke("get_history", { query }),
    getStats: (query) => invoke("get_stats", { query }),
    createManualSession: (startedAtMs, durationMin, tagId, note = null) =>
      invoke("create_manual_session", {
        startedAtMs,
        durationMin,
        tagId,
        note,
      }),
    updateSession: (input) => invoke("update_session", { input }),
    restoreSession: (session) => invoke("restore_session", { session }),
    deleteSession: (sessionId) => invoke("delete_session", { sessionId }),
    getSettings: () => invoke("get_settings"),
    updateSettings: (settings) => invoke("update_settings", { settings }),
    getPlatformInfo: () => invoke("get_platform_info"),
    setAlwaysOnTop: (enabled) => invoke("set_always_on_top", { enabled }),
    hideToTray: () => invoke("hide_to_tray"),
    exitApp: () => invoke("exit_app"),
    getBackgroundReminderStatus: () => invoke("get_background_reminder_status"),
    requestIgnoreBatteryOptimization: () =>
      invoke("request_ignore_battery_optimization"),
    openNotificationSettings: () => invoke("open_notification_settings"),
    performHaptic: (kind) => invoke("perform_haptic", { kind }),
    setSystemBarsTheme: (isDark) => invoke("set_system_bars_theme", { isDark }),
    setBackIntercept: (enabled) => invoke("set_back_intercept", { enabled }),
    setImmersiveMode: (enabled) => invoke("set_immersive_mode", { enabled }),
    openDndSettings: () => invoke("open_dnd_settings"),
    checkAppUpdate: (manifestUrl) =>
      invoke("check_app_update", { manifestUrl }),
    canInstallPackages: () => invoke("can_install_packages"),
    downloadAndInstallUpdate: (apkUrl, sha256, size) =>
      invoke("download_and_install_update", { apkUrl, sha256, size }),
    reopenCachedInstaller: () => invoke("reopen_cached_installer"),
    cancelUpdateDownload: () => invoke("cancel_update_download"),
    openUnknownSourcesSettings: () => invoke("open_unknown_sources_settings"),
    openExternalUrl: (url) => invoke("open_external_url", { url }),
    getAccountState: () => invoke("get_account_state"),
    probeSyncServer: (serverUrl, allowInsecureHttp) =>
      invoke("probe_sync_server", { serverUrl, allowInsecureHttp }),
    registerAccount: (input) => invoke("register_account", { input }),
    loginAccount: (input) => invoke("login_account", { input }),
    syncNow: () => invoke("sync_now"),
    logoutAccount: (clearLocalData) =>
      invoke("logout_account", { clearLocalData }),
    changeAccountPassword: (currentPassword, newPassword) =>
      invoke("change_account_password", { currentPassword, newPassword }),
    listAccountSessions: () => invoke("list_account_sessions"),
    revokeAccountSession: (sessionId) =>
      invoke("revoke_account_session", { sessionId }),
    deleteAccount: (password, clearLocalData) =>
      invoke("delete_account", { password, clearLocalData }),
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
export function classifyMockServerUrl(raw: string): {
  normalizedUrl: string;
  httpSecurity: HttpSecurityLevel;
} {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("请输入服务器地址");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("服务器地址格式无效，请输入完整 URL（如 https://flowis.example.com）");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("仅支持 https:// 或 http:// 服务器地址");
  }
  if (parsed.username || parsed.password) {
    throw new Error("服务器地址不能包含内嵌用户名或密码");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("服务器地址不能包含查询参数或锚点");
  }
  const host = parsed.hostname.toLowerCase();
  const isLan =
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".lan") ||
    host.endsWith(".ts.net") ||
    host === "::1" ||
    host === "[::1]" ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host);
  const httpSecurity: HttpSecurityLevel =
    parsed.protocol === "https:" ? "https" : isLan ? "lan_http" : "public_http";
  const normalizedUrl = parsed.toString().replace(/\/+$/, "");
  return { normalizedUrl, httpSecurity };
}

export function createMockBridge(options?: {
  empty?: boolean;
  immersive?: boolean;
  richHistory?: boolean;
  now?: () => number;
  platformInfo?: PlatformInfo;
  backgroundReminderStatus?: BackgroundReminderStatus;
  updateCheckResult?: UpdateCheckResult;
  installPermissionGranted?: boolean;
  initialAccountState?: Partial<AccountState>;
}): FocusBridge {
  const nowFn = options?.now ?? (() => Date.now());
  const baseNow = nowFn();
  const mockPlatformInfo: PlatformInfo = options?.platformInfo ?? {
    platform: "web",
    isDesktop: false,
    supportsTray: false,
    supportsAlwaysOnTop: false,
    supportsNativeNotification: false,
    supportsAndroidPermissions: false,
    supportsUpdater: false,
  };
  const reminderStatus: BackgroundReminderStatus =
    options?.backgroundReminderStatus ?? {
      supported: false,
      notificationGranted: true,
      batteryOptimizationIgnored: true,
      dndGranted: false,
    };
  let installPermissionGranted = options?.installPermissionGranted ?? true;
  const mockUpdateResult: UpdateCheckResult = options?.updateCheckResult ?? {
    supported: false,
    latestVersion: null,
    pubDate: null,
    notes: null,
    apkUrl: null,
    sha256: null,
    size: null,
    releasePageUrl: null,
  };

  let accountState: AccountState = {
    loggedIn: false,
    serverUrl: null,
    httpSecurity: null,
    allowInsecureHttp: false,
    userId: null,
    username: null,
    deviceId: "mock-device-01",
    pendingChanges: 0,
    lastSyncedAtMs: null,
    lastSyncError: null,
    sessionExpired: false,
    lastOwnerUsername: null,
    ...options?.initialAccountState,
  };
  let mockOwnerKey: string | null = accountState.loggedIn
    ? `${accountState.serverUrl}|${accountState.userId}`
    : null;
  let mockSeq = 1;
  let mockPassword = "password-123";
  let mockDevices: AuthDeviceSession[] = [
    {
      id: "sess-current",
      deviceId: "mock-device-01",
      deviceName: "Linux 桌面端",
      createdAtMs: baseNow - 7 * 86_400_000,
      lastUsedAtMs: baseNow - 5 * 60_000,
      expiresAtMs: baseNow + 23 * 86_400_000,
      isCurrent: true,
    },
    {
      id: "sess-phone",
      deviceId: "mock-phone-02",
      deviceName: "Android 客户端",
      createdAtMs: baseNow - 3 * 86_400_000,
      lastUsedAtMs: baseNow - 2 * 3_600_000,
      expiresAtMs: baseNow + 27 * 86_400_000,
      isCurrent: false,
    },
  ];

  let settings: AppSettings = {
    themeMode: "system",
    graceSec: DEFAULT_GRACE_SEC,
    cueMode: "sound_vibrate",
    keepScreenOn: false,
    lastDurationMin: 25,
    lastTimerMode: "countdown",
    quickDurationsMin: [...DEFAULT_QUICK_DURATIONS_MIN],
    focusModeEnabled: Boolean(options?.immersive),
    focusModeDnd: false,
    autoCheckUpdates: true,
    closeToTray: true,
    alwaysOnTop: false,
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
        ...(options?.richHistory
          ? [
              {
                id: "tag-archive-demo",
                name: "年度复盘整理",
                colorKey: "plum" as TagColorKey,
                createdAtMs: baseNow - 86_400_000 * 20,
                archivedAtMs: baseNow - 86_400_000 * 3,
                sortOrder: 3,
              },
            ]
          : []),
      ];

  const todayMidnightMs = new Date(
    new Date(baseNow).getFullYear(),
    new Date(baseNow).getMonth(),
    new Date(baseNow).getDate()
  ).getTime();

  let sessions: FocusSession[] = options?.empty
    ? []
    : options?.richHistory
      ? [
          {
            id: "sess-1",
            tagId: "tag-writing",
            tagName: "产品写作",
            tagColorKey: "amber",
            startedAtMs: todayMidnightMs + 9 * 3_600_000,
            endedAtMs: todayMidnightMs + 9 * 3_600_000 + 2_280_000,
            plannedSec: 1500,
            actualFocusSec: 2280,
            overtimeSec: 780,
            pausedSec: 0,
            status: "overtime",
            note: "完成需求大纲与核心用户路径梳理，顺手进入心流收尾。",
          },
          {
            id: "sess-2",
            tagId: null,
            tagName: null,
            tagColorKey: null,
            startedAtMs: todayMidnightMs + 14 * 3_600_000,
            endedAtMs: todayMidnightMs + 14 * 3_600_000 + 1_500_000,
            plannedSec: 1500,
            actualFocusSec: 1500,
            overtimeSec: 0,
            pausedSec: 45,
            status: "completed",
            note: null,
          },
          {
            id: "sess-3",
            tagId: "tag-reading",
            tagName: "深度阅读",
            tagColorKey: "sage",
            startedAtMs: todayMidnightMs - 86_400_000 + 20 * 3_600_000,
            endedAtMs: todayMidnightMs - 86_400_000 + 20 * 3_600_000 + 3_120_000,
            plannedSec: 2700,
            actualFocusSec: 3120,
            overtimeSec: 420,
            pausedSec: 0,
            status: "overtime",
            note: "读完第三章并整理摘录卡片",
          },
          {
            id: "sess-4",
            tagId: "tag-code",
            tagName: "代码架构",
            tagColorKey: "slate",
            startedAtMs: todayMidnightMs - 2 * 86_400_000 + 10 * 3_600_000,
            endedAtMs:
              todayMidnightMs - 2 * 86_400_000 + 10 * 3_600_000 + 2_700_000,
            plannedSec: 2700,
            actualFocusSec: 2700,
            overtimeSec: 0,
            pausedSec: 0,
            status: "completed",
            note: "重构本地存储接口边界",
          },
          {
            id: "sess-5",
            tagId: "tag-writing",
            tagName: "产品写作",
            tagColorKey: "amber",
            startedAtMs: todayMidnightMs - 3 * 86_400_000 + 16 * 3_600_000,
            endedAtMs:
              todayMidnightMs - 3 * 86_400_000 + 16 * 3_600_000 + 1_140_000,
            plannedSec: 1500,
            actualFocusSec: 1140,
            overtimeSec: 0,
            pausedSec: 120,
            status: "early_ended",
            note: "临时被打断，明日续写第二段",
          },
          {
            id: "sess-6",
            tagId: "tag-archive-demo",
            tagName: "年度复盘整理",
            tagColorKey: "plum",
            startedAtMs: todayMidnightMs - 4 * 86_400_000 + 11 * 3_600_000,
            endedAtMs:
              todayMidnightMs - 4 * 86_400_000 + 11 * 3_600_000 + 2_100_000,
            plannedSec: 1800,
            actualFocusSec: 2100,
            overtimeSec: 300,
            pausedSec: 0,
            status: "overtime",
            note: null,
          },
          {
            id: "sess-7",
            tagId: "tag-reading",
            tagName: "深度阅读",
            tagColorKey: "sage",
            startedAtMs: todayMidnightMs - 8 * 86_400_000 + 21 * 3_600_000,
            endedAtMs:
              todayMidnightMs - 8 * 86_400_000 + 21 * 3_600_000 + 1_800_000,
            plannedSec: 1800,
            actualFocusSec: 1800,
            overtimeSec: 0,
            pausedSec: 0,
            status: "completed",
            note: null,
          },
        ]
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
          note: "完成需求大纲与核心用户路径梳理，顺手进入心流收尾。",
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
          note: null,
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
          note: "整理第三章阅读摘录",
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
        timerMode: settings.lastTimerMode,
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

    const isCountUp = active.plannedSec === 0;
    const now = nowFn();
    const refMs = active.pausedAtMs ?? now;
    const rawSpan = Math.max(0, refMs - active.startedAtMs);
    const effectiveMs = Math.max(0, rawSpan - active.pausedTotalMs);
    const elapsedSec = Math.floor(effectiveMs / 1000);
    const curPause = active.pausedAtMs ? Math.max(0, now - active.pausedAtMs) : 0;
    const pausedSec = Math.floor((active.pausedTotalMs + curPause) / 1000);

    let basePhase: TimerPhase;
    if (isCountUp || elapsedSec < active.plannedSec) {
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
    if (
      !isCountUp &&
      active.pausedAtMs === null &&
      elapsedSec >= active.plannedSec &&
      !active.cueFired
    ) {
      active.cueFired = true;
      cueJustTriggered = true;
    }

    const phase: TimerPhase = active.pausedAtMs !== null ? "paused" : basePhase;

    return {
      phase,
      timerMode: isCountUp ? "count_up" : "countdown",
      sessionId: active.sessionId,
      tagId: active.tagId,
      startedAtMs: active.startedAtMs,
      plannedSec: active.plannedSec,
      graceSec: active.graceSec,
      elapsedFocusSec: elapsedSec,
      remainingSec: isCountUp ? 0 : Math.max(0, active.plannedSec - elapsedSec),
      overtimeSec: isCountUp ? 0 : Math.max(0, elapsedSec - active.plannedSec),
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
      settings = {
        ...settings,
        lastDurationMin: clamped,
        lastTimerMode: "countdown",
      };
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
    async startCountUp(tagId) {
      settings = { ...settings, lastTimerMode: "count_up" };
      active = {
        sessionId: `mock-sess-${++seq}`,
        tagId,
        startedAtMs: nowFn(),
        plannedSec: 0,
        graceSec: 0,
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

      const isCountUp = rec.plannedSec === 0;
      let actualFocusSec = snap.elapsedFocusSec;
      let overtimeSec = 0;
      let status: SessionStatus = isCountUp ? "completed" : "early_ended";
      if (!isCountUp) {
        if (basePhase === "grace_overtime") {
          actualFocusSec = rec.plannedSec;
          overtimeSec = 0;
          status = "completed";
        } else if (basePhase === "overtime") {
          overtimeSec = Math.max(0, snap.elapsedFocusSec - rec.plannedSec);
          status = overtimeSec > 0 ? "overtime" : "completed";
        }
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
        note: null,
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
    async getHistory(query) {
      const hydrated = sessions
        .map(hydrateSession)
        .sort((a, b) => b.startedAtMs - a.startedAtMs || (b.id < a.id ? -1 : b.id > a.id ? 1 : 0));
      const todayRows = hydrated.filter((s) => s.startedAtMs >= query.todayStartMs);
      const weekRows = hydrated.filter((s) => s.startedAtMs >= query.weekStartMs);

      const searchNeedle = query.search?.trim().toLowerCase() ?? "";
      const filtered = hydrated.filter((s) => {
        if (query.tagId === "__untagged__" && s.tagId !== null) return false;
        if (
          query.tagId !== null &&
          query.tagId !== "__untagged__" &&
          s.tagId !== query.tagId
        ) {
          return false;
        }
        if (
          query.statusFilter &&
          query.statusFilter !== "all" &&
          s.status !== query.statusFilter
        ) {
          return false;
        }
        if (
          query.rangeStartMs !== undefined &&
          query.rangeStartMs !== null &&
          s.startedAtMs < query.rangeStartMs
        ) {
          return false;
        }
        if (
          query.rangeEndMs !== undefined &&
          query.rangeEndMs !== null &&
          s.startedAtMs >= query.rangeEndMs
        ) {
          return false;
        }
        if (searchNeedle && !(s.note ?? "").toLowerCase().includes(searchNeedle)) {
          return false;
        }
        return true;
      });

      const totalCount = filtered.length;
      const afterCursor =
        query.cursorStartedAtMs !== undefined &&
        query.cursorStartedAtMs !== null &&
        query.cursorId
          ? filtered.filter(
              (s) =>
                s.startedAtMs < query.cursorStartedAtMs! ||
                (s.startedAtMs === query.cursorStartedAtMs! && s.id < query.cursorId!)
            )
          : filtered;

      const limit = Math.max(1, Math.min(200, query.limit ?? HISTORY_PAGE_SIZE));
      const pageSessions = afterCursor.slice(0, limit);
      const hasMore = afterCursor.length > limit;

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
        sessions: pageSessions,
        usedTagIds,
        hasMore,
        totalCount,
      };
    },
    async getStats(query) {
      const DAY_MS = 86_400_000;
      const HOUR_MS = 3_600_000;
      const hydrated = sessions.map(hydrateSession);

      const activeDaySet = new Set<number>();
      for (const s of hydrated) {
        activeDaySet.add(Math.floor((s.startedAtMs - query.todayStartMs) / DAY_MS));
      }
      const sortedDays = Array.from(activeDaySet).sort((a, b) => a - b);
      let longestStreakDays = 0;
      let run = 0;
      let prev: number | null = null;
      for (const d of sortedDays) {
        run = prev !== null && d === prev + 1 ? run + 1 : 1;
        if (run > longestStreakDays) longestStreakDays = run;
        prev = d;
      }
      const activeToday = activeDaySet.has(0);
      let currentStreakDays = 0;
      let cursor = activeToday ? 0 : activeDaySet.has(-1) ? -1 : null;
      while (cursor !== null && activeDaySet.has(cursor)) {
        currentStreakDays += 1;
        cursor -= 1;
      }

      const trendBuckets: TrendBucket[] = query.bucketStartsMs.map((start) => ({
        bucketStartMs: start,
        plannedFocusSec: 0,
        overtimeSec: 0,
        sessionCount: 0,
      }));
      const hourlyBuckets: HourlyBucket[] = Array.from(
        { length: 24 },
        (_, hour) => ({ hour, focusSec: 0, sessionCount: 0 })
      );
      const statusBreakdown = {
        completedCount: 0,
        completedFocusSec: 0,
        overtimeCount: 0,
        overtimeFocusSec: 0,
        earlyEndedCount: 0,
        earlyEndedFocusSec: 0,
      };
      const tagMap = new Map<string, TagStatItem>();
      const rangeDays = new Set<number>();
      const tzOffsetMs = query.tzOffsetMin * 60_000;
      let totalFocusSec = 0;
      let totalOvertimeSec = 0;
      let sessionCount = 0;

      for (const s of hydrated) {
        if (s.startedAtMs < query.rangeStartMs || s.startedAtMs >= query.rangeEndMs) {
          continue;
        }
        totalFocusSec += s.actualFocusSec;
        totalOvertimeSec += s.overtimeSec;
        sessionCount += 1;
        rangeDays.add(Math.floor((s.startedAtMs - query.todayStartMs) / DAY_MS));

        let bucketIdx = -1;
        for (let i = 0; i < query.bucketStartsMs.length; i += 1) {
          if (query.bucketStartsMs[i] <= s.startedAtMs) bucketIdx = i;
          else break;
        }
        if (bucketIdx >= 0) {
          trendBuckets[bucketIdx].plannedFocusSec += Math.max(
            0,
            s.actualFocusSec - s.overtimeSec
          );
          trendBuckets[bucketIdx].overtimeSec += s.overtimeSec;
          trendBuckets[bucketIdx].sessionCount += 1;
        }

        const localMs = s.startedAtMs + tzOffsetMs;
        const hourIdx = ((Math.floor(localMs / HOUR_MS) % 24) + 24) % 24;
        hourlyBuckets[hourIdx].focusSec += s.actualFocusSec;
        hourlyBuckets[hourIdx].sessionCount += 1;

        if (s.status === "completed") {
          statusBreakdown.completedCount += 1;
          statusBreakdown.completedFocusSec += s.actualFocusSec;
        } else if (s.status === "overtime") {
          statusBreakdown.overtimeCount += 1;
          statusBreakdown.overtimeFocusSec += s.actualFocusSec;
        } else {
          statusBreakdown.earlyEndedCount += 1;
          statusBreakdown.earlyEndedFocusSec += s.actualFocusSec;
        }

        const key = s.tagId ?? "__untagged__";
        let item = tagMap.get(key);
        if (!item) {
          const matchedTag = s.tagId ? tags.find((t) => t.id === s.tagId) : null;
          item = {
            tagId: key,
            name: key === "__untagged__" ? "无事项" : s.tagName ?? "无事项",
            colorKey: key === "__untagged__" ? "stone" : s.tagColorKey ?? "stone",
            archived: Boolean(matchedTag?.archivedAtMs),
            totalFocusSec: 0,
            overtimeSec: 0,
            sessionCount: 0,
          };
          tagMap.set(key, item);
        }
        item.totalFocusSec += s.actualFocusSec;
        item.overtimeSec += s.overtimeSec;
        item.sessionCount += 1;
      }

      const tagStats = Array.from(tagMap.values()).sort(
        (a, b) =>
          b.totalFocusSec - a.totalFocusSec ||
          b.sessionCount - a.sessionCount ||
          a.name.localeCompare(b.name)
      );

      return {
        hasAnySessions: hydrated.length > 0,
        totalFocusSec,
        totalOvertimeSec,
        sessionCount,
        activeDaysInRange: rangeDays.size,
        trendBuckets,
        tagStats,
        hourlyBuckets,
        statusBreakdown,
        streak: {
          currentStreakDays,
          longestStreakDays,
          totalActiveDays: activeDaySet.size,
          activeToday,
        },
      };
    },
    async createManualSession(startedAtMs, durationMin, tagId, note = null) {
      if (
        !Number.isInteger(durationMin) ||
        durationMin < MIN_DURATION_MIN ||
        durationMin > MAX_DURATION_MIN
      ) {
        throw new Error(
          `时长需在 ${MIN_DURATION_MIN}–${MAX_DURATION_MIN} 分钟之间`
        );
      }
      if (!Number.isFinite(startedAtMs) || startedAtMs <= 0) {
        throw new Error("开始时间无效");
      }
      const trimmedNote = note?.trim() ?? "";
      if (trimmedNote.length > MAX_NOTE_LENGTH) {
        throw new Error(`备注不能超过 ${MAX_NOTE_LENGTH} 个字符`);
      }
      const endedAtMs = startedAtMs + durationMin * 60_000;
      if (endedAtMs > nowFn()) {
        throw new Error("补记结束时间不能晚于当前时间");
      }
      if (tagId !== null && !tags.some((t) => t.id === tagId)) {
        throw new Error("事项不存在");
      }
      // Mirror Rust strict open-interval overlap rejection.
      // See ADR 2026-12-19-manual-session-backfill.
      if (
        sessions.some(
          (s) => s.startedAtMs < endedAtMs && s.endedAtMs > startedAtMs
        )
      ) {
        throw new Error("该时间段与已有专注记录重叠，请调整开始时间或时长");
      }
      if (active && active.startedAtMs < endedAtMs) {
        throw new Error("该时间段与当前进行中的专注重叠，请调整开始时间或时长");
      }
      const plannedSec = durationMin * 60;
      const created = hydrateSession({
        id: `manual-${++seq}`,
        tagId,
        tagName: null,
        tagColorKey: null,
        startedAtMs,
        endedAtMs,
        plannedSec,
        actualFocusSec: plannedSec,
        overtimeSec: 0,
        pausedSec: 0,
        status: "completed",
        note: trimmedNote || null,
      });
      sessions = [created, ...sessions].sort(
        (a, b) => b.startedAtMs - a.startedAtMs || (b.id < a.id ? -1 : b.id > a.id ? 1 : 0)
      );
      return created;
    },
    async updateSession(input) {
      const idx = sessions.findIndex((s) => s.id === input.sessionId);
      if (idx === -1) throw new Error("专注记录不存在");
      const trimmedNote = input.note?.trim() ?? "";
      if (trimmedNote.length > MAX_NOTE_LENGTH) {
        throw new Error(`备注不能超过 ${MAX_NOTE_LENGTH} 个字符`);
      }
      if (input.tagId !== null && !tags.some((t) => t.id === input.tagId)) {
        throw new Error("事项不存在");
      }
      const prev = sessions[idx];
      let finalStart = prev.startedAtMs;
      let finalEnd = prev.endedAtMs;
      let finalPlanned = prev.plannedSec;
      let finalActual = prev.actualFocusSec;
      let finalOvertime = prev.overtimeSec;
      let finalPaused = prev.pausedSec;
      let finalStatus: SessionStatus = prev.status;
      let checkOverlap = false;

      if (input.newDurationMin !== undefined && input.newDurationMin !== null) {
        if (
          !Number.isInteger(input.newDurationMin) ||
          input.newDurationMin < MIN_DURATION_MIN ||
          input.newDurationMin > MAX_DURATION_MIN
        ) {
          throw new Error(
            `时长需在 ${MIN_DURATION_MIN}–${MAX_DURATION_MIN} 分钟之间`
          );
        }
        finalStart = input.newStartedAtMs ?? prev.startedAtMs;
        if (!Number.isFinite(finalStart) || finalStart <= 0) {
          throw new Error("开始时间无效");
        }
        finalEnd = finalStart + input.newDurationMin * 60_000;
        if (finalEnd > nowFn()) {
          throw new Error("结束时间不能晚于当前时间");
        }
        const sec = input.newDurationMin * 60;
        finalPlanned = sec;
        finalActual = sec;
        finalOvertime = 0;
        finalPaused = 0;
        finalStatus = "completed";
        checkOverlap = true;
      } else if (
        input.newStartedAtMs !== undefined &&
        input.newStartedAtMs !== null
      ) {
        if (!Number.isFinite(input.newStartedAtMs) || input.newStartedAtMs <= 0) {
          throw new Error("开始时间无效");
        }
        const delta = input.newStartedAtMs - prev.startedAtMs;
        finalStart = input.newStartedAtMs;
        finalEnd = prev.endedAtMs + delta;
        if (finalEnd > nowFn()) {
          throw new Error("结束时间不能晚于当前时间");
        }
        checkOverlap = input.newStartedAtMs !== prev.startedAtMs;
      }

      if (checkOverlap) {
        if (
          sessions.some(
            (s) =>
              s.id !== input.sessionId &&
              s.startedAtMs < finalEnd &&
              s.endedAtMs > finalStart
          )
        ) {
          throw new Error("该时间段与已有专注记录重叠，请调整开始时间或时长");
        }
        if (active && active.startedAtMs < finalEnd) {
          throw new Error("该时间段与当前进行中的专注重叠，请调整开始时间或时长");
        }
      }

      const updated = hydrateSession({
        ...prev,
        tagId: input.tagId,
        startedAtMs: finalStart,
        endedAtMs: finalEnd,
        plannedSec: finalPlanned,
        actualFocusSec: finalActual,
        overtimeSec: finalOvertime,
        pausedSec: finalPaused,
        status: finalStatus,
        note: trimmedNote || null,
      });
      sessions = [
        ...sessions.slice(0, idx),
        updated,
        ...sessions.slice(idx + 1),
      ].sort(
        (a, b) => b.startedAtMs - a.startedAtMs || (b.id < a.id ? -1 : b.id > a.id ? 1 : 0)
      );
      return updated;
    },
    async restoreSession(session) {
      if (!session.id.trim()) throw new Error("专注记录 ID 无效");
      if (
        !Number.isFinite(session.startedAtMs) ||
        session.startedAtMs <= 0 ||
        session.endedAtMs <= session.startedAtMs
      ) {
        throw new Error("时间范围无效");
      }
      if (session.endedAtMs > nowFn()) {
        throw new Error("结束时间不能晚于当前时间");
      }
      if (sessions.some((s) => s.id === session.id)) {
        throw new Error("该专注记录已存在");
      }
      const trimmedNote = session.note?.trim() ?? "";
      if (trimmedNote.length > MAX_NOTE_LENGTH) {
        throw new Error(`备注不能超过 ${MAX_NOTE_LENGTH} 个字符`);
      }
      if (
        sessions.some(
          (s) => s.startedAtMs < session.endedAtMs && s.endedAtMs > session.startedAtMs
        )
      ) {
        throw new Error("该时间段与已有专注记录重叠，请调整开始时间或时长");
      }
      if (active && active.startedAtMs < session.endedAtMs) {
        throw new Error("该时间段与当前进行中的专注重叠，请调整开始时间或时长");
      }
      const safeTagId =
        session.tagId !== null && tags.some((t) => t.id === session.tagId)
          ? session.tagId
          : null;
      const restored = hydrateSession({
        ...session,
        tagId: safeTagId,
        note: trimmedNote || null,
      });
      sessions = [restored, ...sessions].sort(
        (a, b) => b.startedAtMs - a.startedAtMs || (b.id < a.id ? -1 : b.id > a.id ? 1 : 0)
      );
      return restored;
    },
    async deleteSession(sessionId) {
      sessions = sessions.filter((s) => s.id !== sessionId);
    },
    async getSettings() {
      return {
        ...settings,
        quickDurationsMin: [...settings.quickDurationsMin],
      };
    },
    async updateSettings(next) {
      const normalizedGrace = Number.isFinite(next.graceSec)
        ? Math.max(0, Math.min(MAX_GRACE_SEC, Math.round(next.graceSec)))
        : DEFAULT_GRACE_SEC;
      const normalizedQuickDurations = Array.isArray(next.quickDurationsMin)
        ? normalizeQuickDurations(next.quickDurationsMin)
        : [...DEFAULT_QUICK_DURATIONS_MIN];
      settings = {
        ...next,
        lastTimerMode: next.lastTimerMode === "count_up" ? "count_up" : "countdown",
        graceSec: normalizedGrace,
        quickDurationsMin: normalizedQuickDurations,
        closeToTray: next.closeToTray !== false,
        alwaysOnTop: Boolean(next.alwaysOnTop),
      };
      return {
        ...settings,
        quickDurationsMin: [...settings.quickDurationsMin],
      };
    },
    async getPlatformInfo() {
      return { ...mockPlatformInfo };
    },
    async setAlwaysOnTop(enabled) {
      settings = { ...settings, alwaysOnTop: Boolean(enabled) };
    },
    async hideToTray() {},
    async exitApp() {},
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
    async checkAppUpdate() {
      return { ...mockUpdateResult };
    },
    async canInstallPackages() {
      return installPermissionGranted;
    },
    async downloadAndInstallUpdate() {
      if (!mockUpdateResult.supported) {
        return { status: "unsupported" };
      }
      if (!installPermissionGranted) {
        return { status: "needs_permission" };
      }
      return { status: "installer_launched" };
    },
    async reopenCachedInstaller() {
      if (!mockUpdateResult.supported) {
        return { status: "unsupported" };
      }
      return installPermissionGranted
        ? { status: "installer_launched" }
        : { status: "needs_permission" };
    },
    async cancelUpdateDownload() {},
    async openUnknownSourcesSettings() {
      installPermissionGranted = true;
    },
    async openExternalUrl(url) {
      if (typeof window !== "undefined") {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    },
    async getAccountState() {
      return { ...accountState };
    },
    async probeSyncServer(serverUrl, allowInsecureHttp) {
      const { normalizedUrl, httpSecurity } = classifyMockServerUrl(serverUrl);
      if (httpSecurity !== "https" && !allowInsecureHttp) {
        throw new Error(
          httpSecurity === "lan_http"
            ? "当前为局域网未加密 HTTP 地址，请先勾选确认允许明文 HTTP 连接"
            : "当前为公网未加密 HTTP 地址，存在明文传输风险；请改用 HTTPS 或显式确认允许"
        );
      }
      return {
        service: "flowis-sync",
        apiVersion: 1,
        serverVersion: "0.1.0",
        registrationAllowed: true,
        inviteCodeRequired: false,
        normalizedUrl,
        httpSecurity,
      };
    },
    async registerAccount(input) {
      const { normalizedUrl, httpSecurity } = classifyMockServerUrl(
        input.serverUrl
      );
      if (httpSecurity !== "https" && !input.allowInsecureHttp) {
        throw new Error("请先勾选确认允许明文 HTTP 连接");
      }
      const trimmedUser = input.username.trim();
      if (trimmedUser.length < 3) throw new Error("用户名长度需在 3–32 个字符之间");
      if (input.password.length < 8) throw new Error("密码长度需在 8–128 个字符之间");
      const targetUserId = `mock-${trimmedUser.toLowerCase()}`;
      const targetOwnerKey = `${normalizedUrl}|${targetUserId}`;
      const hasLocal = tags.length > 0 || sessions.length > 0;
      if (
        mockOwnerKey &&
        mockOwnerKey !== targetOwnerKey &&
        hasLocal &&
        !input.confirmLocalWipe
      ) {
        return {
          status: "requires_local_wipe_confirmation",
          previousUsername: accountState.lastOwnerUsername,
          targetUsername: trimmedUser,
          accountState: null,
          syncResult: null,
        };
      }
      if (mockOwnerKey && mockOwnerKey !== targetOwnerKey && input.confirmLocalWipe) {
        if (active) throw new Error("当前有进行中的专注，请先结束专注后再清除本机数据");
        tags = [];
        sessions = [];
      }
      mockPassword = input.password;
      mockOwnerKey = targetOwnerKey;
      const syncedAt = nowFn();
      accountState = {
        ...accountState,
        loggedIn: true,
        serverUrl: normalizedUrl,
        httpSecurity,
        allowInsecureHttp: input.allowInsecureHttp,
        userId: targetUserId,
        username: trimmedUser,
        pendingChanges: 0,
        lastSyncedAtMs: syncedAt,
        lastSyncError: null,
        sessionExpired: false,
        lastOwnerUsername: trimmedUser,
      };
      return {
        status: "ok",
        previousUsername: null,
        targetUsername: null,
        accountState: { ...accountState },
        syncResult: {
          pushedCount: 0,
          pulledCount: 0,
          latestSeq: ++mockSeq,
          syncedAtMs: syncedAt,
          accountState: { ...accountState },
        },
      };
    },
    async loginAccount(input) {
      const { normalizedUrl, httpSecurity } = classifyMockServerUrl(
        input.serverUrl
      );
      if (httpSecurity !== "https" && !input.allowInsecureHttp) {
        throw new Error("请先勾选确认允许明文 HTTP 连接");
      }
      const trimmedUser = input.username.trim();
      if (!trimmedUser || !input.password) throw new Error("请输入用户名和密码");
      const targetUserId = `mock-${trimmedUser.toLowerCase()}`;
      const targetOwnerKey = `${normalizedUrl}|${targetUserId}`;
      const hasLocal = tags.length > 0 || sessions.length > 0;
      if (
        mockOwnerKey &&
        mockOwnerKey !== targetOwnerKey &&
        hasLocal &&
        !input.confirmLocalWipe
      ) {
        return {
          status: "requires_local_wipe_confirmation",
          previousUsername: accountState.lastOwnerUsername,
          targetUsername: trimmedUser,
          accountState: null,
          syncResult: null,
        };
      }
      if (mockOwnerKey && mockOwnerKey !== targetOwnerKey && input.confirmLocalWipe) {
        if (active) throw new Error("当前有进行中的专注，请先结束专注后再清除本机数据");
        tags = [];
        sessions = [];
      }
      mockOwnerKey = targetOwnerKey;
      const syncedAt = nowFn();
      accountState = {
        ...accountState,
        loggedIn: true,
        serverUrl: normalizedUrl,
        httpSecurity,
        allowInsecureHttp: input.allowInsecureHttp,
        userId: targetUserId,
        username: trimmedUser,
        pendingChanges: 0,
        lastSyncedAtMs: syncedAt,
        lastSyncError: null,
        sessionExpired: false,
        lastOwnerUsername: trimmedUser,
      };
      return {
        status: "ok",
        previousUsername: null,
        targetUsername: null,
        accountState: { ...accountState },
        syncResult: {
          pushedCount: 0,
          pulledCount: 0,
          latestSeq: ++mockSeq,
          syncedAtMs: syncedAt,
          accountState: { ...accountState },
        },
      };
    },
    async syncNow() {
      if (!accountState.loggedIn) throw new Error("尚未登录同步账号");
      if (accountState.sessionExpired) throw new Error("登录态已过期，请重新登录");
      const syncedAt = nowFn();
      accountState = {
        ...accountState,
        pendingChanges: 0,
        lastSyncedAtMs: syncedAt,
        lastSyncError: null,
      };
      return {
        pushedCount: 0,
        pulledCount: 0,
        latestSeq: ++mockSeq,
        syncedAtMs: syncedAt,
        accountState: { ...accountState },
      };
    },
    async logoutAccount(clearLocalData) {
      if (clearLocalData && active) {
        throw new Error("当前有进行中的专注，请先结束专注后再清除本机数据");
      }
      accountState = {
        ...accountState,
        loggedIn: false,
        sessionExpired: false,
        userId: null,
        username: null,
        lastSyncError: null,
      };
      if (clearLocalData) {
        tags = [];
        sessions = [];
        mockOwnerKey = null;
        accountState.lastOwnerUsername = null;
        accountState.pendingChanges = 0;
        accountState.lastSyncedAtMs = null;
      }
      return { ...accountState };
    },
    async changeAccountPassword(currentPassword, newPassword) {
      if (currentPassword !== mockPassword) {
        throw new Error("当前密码不正确");
      }
      if (newPassword.length < 8) {
        throw new Error("密码长度需在 8–128 个字符之间");
      }
      mockPassword = newPassword;
      mockDevices = mockDevices.filter((d) => d.isCurrent);
    },
    async listAccountSessions() {
      return mockDevices.map((d) => ({ ...d }));
    },
    async revokeAccountSession(sessionId) {
      mockDevices = mockDevices.filter((d) => d.id !== sessionId);
    },
    async deleteAccount(password, clearLocalData) {
      if (clearLocalData && active) {
        throw new Error("当前有进行中的专注，请先结束专注后再清除本机数据");
      }
      if (password !== mockPassword) {
        throw new Error("密码不正确，无法注销账号");
      }
      accountState = {
        ...accountState,
        loggedIn: false,
        sessionExpired: false,
        userId: null,
        username: null,
        lastSyncError: null,
        lastSyncedAtMs: null,
        pendingChanges: 0,
        lastOwnerUsername: null,
      };
      mockOwnerKey = null;
      if (clearLocalData) {
        tags = [];
        sessions = [];
      }
      return { ...accountState };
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
      const mockUpdateAvailable: UpdateCheckResult = {
        supported: true,
        latestVersion: "0.2.0",
        pubDate: "2026-12-19T03:00:00.000Z",
        notes:
          "- 新增「关于 Flowis」页面，可查看版本号与发布说明\n- 支持应用内静默检查更新、SHA-256 校验与覆盖安装\n- 优化深色模式下设置卡片分隔线层次",
        apkUrl:
          "https://github.com/MaplumeX/Flowis/releases/download/v0.2.0/Flowis-v0.2.0-arm64-v8a.apk",
        sha256: "a".repeat(64),
        size: 14_680_064,
        releasePageUrl: "https://github.com/MaplumeX/Flowis/releases/tag/v0.2.0",
      };
      cachedBridge = createMockBridge({
        empty: override === "empty",
        immersive: override === "immersive",
        richHistory: override !== "empty",
        platformInfo:
          override === "desktop" || override === "desktop-macos"
            ? {
                platform: override === "desktop-macos" ? "macos" : "linux",
                isDesktop: true,
                supportsTray: true,
                supportsAlwaysOnTop: true,
                supportsNativeNotification: true,
                supportsAndroidPermissions: false,
                supportsUpdater: false,
              }
            : undefined,
        backgroundReminderStatus:
          override === "android"
            ? {
                supported: true,
                notificationGranted: false,
                batteryOptimizationIgnored: true,
                dndGranted: false,
              }
            : undefined,
        updateCheckResult:
          override === "update-available" ||
          override === "update-checking" ||
          override === "update-downloading" ||
          override === "update-error"
            ? mockUpdateAvailable
            : undefined,
      });
    }
  }
  return cachedBridge;
}
