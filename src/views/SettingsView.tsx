import { useCallback, useEffect, useId, useRef, useState } from "react";
import { LayoutGroup, motion } from "motion/react";
import { AlertCircle, Check, ChevronRight, Plus, X } from "lucide-react";
import { hapticTap } from "../lib/haptics";
import { CONTROL_SPRING, INDICATOR_SPRING, SNAPPY_TAP } from "../lib/motion";
import type { FocusBridge } from "../lib/tauriBridge";
import type { AccountState } from "../types/account";
import {
  DEFAULT_GRACE_SEC,
  DEFAULT_QUICK_DURATIONS_MIN,
  MAX_DURATION_MIN,
  MAX_GRACE_SEC,
  MAX_QUICK_DURATIONS,
  MIN_DURATION_MIN,
  isDefaultQuickDurations,
  normalizeQuickDurations,
  type AppSettings,
  type BackgroundReminderStatus,
  type CueMode,
  type ThemeMode,
} from "../types/focus";

interface SettingsViewProps {
  bridge: FocusBridge;
  settings: AppSettings;
  loading?: boolean;
  error?: string | null;
  appVersion?: string;
  hasUpdate?: boolean;
  accountState?: AccountState;
  accountSyncing?: boolean;
  onSave: (next: AppSettings) => Promise<void>;
  onReload?: () => Promise<void>;
  onOpenAbout?: () => void;
  onOpenAccount?: () => void;
}

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

const CUE_OPTIONS: { value: CueMode; label: string }[] = [
  { value: "sound_vibrate", label: "声音 + 震动" },
  { value: "vibrate", label: "仅震动" },
  { value: "silent", label: "静音" },
];

interface SegmentedControlProps<T extends string | number> {
  groupId: string;
  options: { value: T; label: string }[];
  value: T;
  disabled?: boolean;
  tabular?: boolean;
  columnsClass: string;
  onChange: (value: T) => void;
}

function SegmentedControl<T extends string | number>({
  groupId,
  options,
  value,
  disabled = false,
  tabular = false,
  columnsClass,
  onChange,
}: SegmentedControlProps<T>) {
  const scopeId = useId();
  return (
    <LayoutGroup id={`${groupId}-${scopeId}`}>
      <div
        className={`mt-3 grid ${columnsClass} gap-1 rounded-md bg-surface-sunken p-1`}
      >
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <motion.button
              key={String(opt.value)}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              whileTap={SNAPPY_TAP}
              onClick={() => onChange(opt.value)}
              className={`relative min-h-[42px] rounded-md px-2 text-xs transition-colors duration-150 ${
                tabular ? "tabular-digits" : ""
              } ${
                active
                  ? "font-semibold text-text"
                  : "font-medium text-text-secondary hover:text-text"
              }`}
            >
              {active && (
                <motion.span
                  layout="position"
                  layoutId="segment-active-thumb"
                  transition={INDICATOR_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-md bg-surface-raised"
                  style={{ boxShadow: "var(--shadow-sm)" }}
                />
              )}
              <span className="relative z-10">{opt.label}</span>
            </motion.button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}

export function SettingSwitch({
  checked,
  label,
  disabled = false,
  onToggle,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors duration-200 disabled:opacity-50 ${
        checked ? "bg-accent" : "bg-border-strong"
      }`}
    >
      <motion.span
        initial={false}
        animate={{ x: checked ? 24 : 0 }}
        transition={CONTROL_SPRING}
        className="h-6 w-6 rounded-full transition-colors duration-200"
        style={{
          backgroundColor: checked
            ? "var(--accent-fg)"
            : "var(--switch-thumb-off)",
          boxShadow: "var(--shadow-sm)",
        }}
      />
    </button>
  );
}

// Promoted from SettingsSheet to a full-screen Android secondary destination with grouped
// elevated cards and spring-animated controls.
// See ADR 2026-12-18-android-native-interaction-and-motion.
export function SettingsView({
  bridge,
  settings,
  loading = false,
  error = null,
  appVersion,
  hasUpdate = false,
  accountState,
  accountSyncing = false,
  onSave,
  onReload,
  onOpenAbout,
  onOpenAccount,
}: SettingsViewProps) {
  const [saving, setSaving] = useState(false);
  const [graceDraft, setGraceDraft] = useState(() => String(settings.graceSec));
  const [graceError, setGraceError] = useState<string | null>(null);
  const [quickDraft, setQuickDraft] = useState("");
  const [quickError, setQuickError] = useState<string | null>(null);
  const [reminderStatus, setReminderStatus] =
    useState<BackgroundReminderStatus | null>(null);

  const graceInputId = useId();
  const graceHintId = useId();
  const graceErrorId = useId();
  const quickInputId = useId();
  const quickHintId = useId();
  const quickErrorId = useId();

  const quickDurations = normalizeQuickDurations(settings.quickDurationsMin);
  const isQuickDefault = isDefaultQuickDurations(quickDurations);
  const isQuickFull = quickDurations.length >= MAX_QUICK_DURATIONS;
  const isQuickAtMin = quickDurations.length <= 1;

  const latestSettingsRef = useRef(settings);
  const graceDraftRef = useRef(graceDraft);
  const onSaveRef = useRef(onSave);

  useEffect(() => {
    latestSettingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    const synced = String(settings.graceSec);
    setGraceDraft(synced);
    graceDraftRef.current = synced;
    setGraceError(null);
  }, [settings.graceSec]);

  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  // Flush any pending valid numeric grace edit if the screen pops via Android Back before blur.
  useEffect(() => {
    return () => {
      const trimmed = graceDraftRef.current.trim();
      if (!trimmed) return;
      const parsed = Number.parseInt(trimmed, 10);
      if (Number.isNaN(parsed)) return;
      const clamped = Math.max(0, Math.min(MAX_GRACE_SEC, parsed));
      if (clamped !== latestSettingsRef.current.graceSec) {
        const next = { ...latestSettingsRef.current, graceSec: clamped };
        latestSettingsRef.current = next;
        void onSaveRef.current(next);
      }
    };
  }, []);

  const refreshReminderStatus = useCallback(async () => {
    try {
      const next = await bridge.getBackgroundReminderStatus();
      setReminderStatus(next);
    } catch {
      // Non-fatal on platforms without background status APIs.
    }
  }, [bridge]);

  useEffect(() => {
    void refreshReminderStatus();
    const onResume = () => {
      if (document.visibilityState === "visible") {
        void refreshReminderStatus();
      }
    };
    const onFocus = () => void refreshReminderStatus();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [refreshReminderStatus]);

  const updateField = async <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K]
  ) => {
    if (latestSettingsRef.current[key] === value) return;
    const next = { ...latestSettingsRef.current, [key]: value };
    latestSettingsRef.current = next;
    hapticTap(bridge);
    setSaving(true);
    try {
      await onSave(next);
    } finally {
      setSaving(false);
    }
  };

  const handleGraceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, "");
    setGraceDraft(digits);
    graceDraftRef.current = digits;
    if (digits !== "" && Number.parseInt(digits, 10) > MAX_GRACE_SEC) {
      setGraceError(`最多支持 ${MAX_GRACE_SEC} 秒，确认后将自动调整`);
    } else if (graceError) {
      setGraceError(null);
    }
  };

  const commitGrace = (raw?: string) => {
    const trimmed = (raw ?? graceDraftRef.current).trim();
    if (!trimmed) {
      const restored = String(latestSettingsRef.current.graceSec);
      setGraceDraft(restored);
      graceDraftRef.current = restored;
      setGraceError(null);
      return;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (Number.isNaN(parsed)) {
      const restored = String(latestSettingsRef.current.graceSec);
      setGraceDraft(restored);
      graceDraftRef.current = restored;
      setGraceError(null);
      return;
    }
    const clamped = Math.max(0, Math.min(MAX_GRACE_SEC, parsed));
    const normalizedText = String(clamped);
    setGraceDraft(normalizedText);
    graceDraftRef.current = normalizedText;
    setGraceError(null);
    void updateField("graceSec", clamped);
  };

  const handleQuickDraftChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/\D/g, "");
    setQuickDraft(digits);
    if (quickError) {
      setQuickError(null);
    }
  };

  const handleAddQuickDuration = () => {
    if (saving) return;
    if (isQuickFull) {
      setQuickError(`最多保留 ${MAX_QUICK_DURATIONS} 个快捷时长，请先移除一个`);
      return;
    }
    const trimmed = quickDraft.trim();
    if (!trimmed) return;
    const parsed = Number.parseInt(trimmed, 10);
    if (
      Number.isNaN(parsed) ||
      parsed < MIN_DURATION_MIN ||
      parsed > MAX_DURATION_MIN
    ) {
      setQuickError(`请输入 ${MIN_DURATION_MIN}–${MAX_DURATION_MIN} 之间的分钟数`);
      return;
    }
    const current = normalizeQuickDurations(
      latestSettingsRef.current.quickDurationsMin
    );
    if (current.includes(parsed)) {
      setQuickError(`已存在 ${parsed} 分钟`);
      return;
    }
    const next = normalizeQuickDurations([...current, parsed]);
    setQuickDraft("");
    setQuickError(null);
    void updateField("quickDurationsMin", next);
  };

  const handleRemoveQuickDuration = (targetMin: number) => {
    if (saving) return;
    const current = normalizeQuickDurations(
      latestSettingsRef.current.quickDurationsMin
    );
    if (current.length <= 1) return;
    const next = normalizeQuickDurations(
      current.filter((item) => item !== targetMin)
    );
    setQuickError(null);
    void updateField("quickDurationsMin", next);
  };

  const handleResetQuickDurations = () => {
    if (saving || isQuickDefault) return;
    setQuickDraft("");
    setQuickError(null);
    void updateField("quickDurationsMin", [...DEFAULT_QUICK_DURATIONS_MIN]);
  };

  if (loading) {
    return (
      <div
        className="flex flex-1 flex-col gap-5 pt-4 pb-8"
        aria-busy="true"
        aria-label="加载应用设置"
      >
        {[0, 1, 2].map((i) => (
          <div key={i} className="surface-card flex flex-col gap-3 p-4">
            <div className="h-4 w-24 animate-pulse rounded-md bg-surface-sunken" />
            <div className="h-11 w-full animate-pulse rounded-md bg-surface-sunken" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-6 pt-4 pb-8">
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-danger-border bg-danger-subtle px-4 py-3.5 text-sm text-danger-fg"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} />
            <span className="font-medium leading-snug">{error}</span>
          </div>
          {onReload && (
            <motion.button
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={() => void onReload()}
              className="inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 text-xs font-semibold text-danger-fg transition-colors duration-150 hover:bg-surface-raised/60"
            >
              重新加载
            </motion.button>
          )}
        </div>
      )}

      {/* Group 0: Account & Sync */}
      {onOpenAccount && (
        <section aria-label="账号与同步">
          <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
            账号与同步
          </h2>
          <div className="surface-card overflow-hidden">
            <button
              type="button"
              onClick={() => {
                hapticTap(bridge);
                onOpenAccount();
              }}
              className="flex min-h-[58px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-surface-sunken/60"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-text">
                  {accountState?.loggedIn
                    ? accountState.username || "已登录同步账号"
                    : "未登录"}
                </p>
                <p className="mt-0.5 truncate text-xs text-text-muted">
                  {accountState?.loggedIn
                    ? accountState.sessionExpired
                      ? "登录已过期，点击重新登录"
                      : accountSyncing
                        ? "正在同步…"
                        : accountState.lastSyncError
                          ? "同步异常，点击查看与重试"
                          : accountState.pendingChanges > 0
                            ? `${accountState.pendingChanges} 条变更待同步`
                            : "已连接自建同步服务"
                    : "本地离线模式 · 可连接 Docker 自建服务"}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {accountState?.loggedIn &&
                  (accountState.sessionExpired ||
                    Boolean(accountState.lastSyncError)) && (
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full bg-danger-cta"
                    />
                  )}
                {accountState?.loggedIn &&
                  !accountState.sessionExpired &&
                  !accountState.lastSyncError &&
                  !accountSyncing && (
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full bg-success-fg"
                    />
                  )}
                <ChevronRight
                  className="h-4 w-4 text-text-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </div>
            </button>
          </div>
        </section>
      )}

      {/* Group 1: Appearance */}
      <section aria-label="外观设置">
        <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
          外观
        </h2>
        <div className="surface-card p-4">
          <fieldset className="border-0 p-0">
            <legend className="text-sm font-medium text-text">外观主题</legend>
            <SegmentedControl
              groupId="theme"
              options={THEME_OPTIONS}
              value={settings.themeMode}
              disabled={saving}
              columnsClass="grid-cols-3"
              onChange={(val) => void updateField("themeMode", val)}
            />
          </fieldset>
        </div>
      </section>

      {/* Group 2: Focus & Overtime Flow */}
      <section aria-label="专注与心流设置">
        <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
          专注与心流
        </h2>
        <div className="surface-card flex flex-col divide-y divide-border">
          <div className="p-4">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <label
                  htmlFor={graceInputId}
                  className="block text-sm font-medium text-text"
                >
                  到点缓冲窗口
                </label>
                <p id={graceHintId} className="mt-1 text-xs text-text-muted">
                  归零后此窗口内结束记为按时完成，0 为直接进入心流
                </p>
              </div>
              <div
                className={`flex h-11 w-[104px] shrink-0 items-center rounded-md border bg-surface px-3 transition-colors duration-150 focus-within:border-text has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-text ${
                  graceError ? "border-danger-border" : "border-border-strong"
                }`}
                style={{ boxShadow: "var(--shadow-inset)" }}
              >
                <input
                  id={graceInputId}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  aria-label="到点缓冲窗口（秒）"
                  aria-describedby={
                    graceError ? `${graceHintId} ${graceErrorId}` : graceHintId
                  }
                  aria-invalid={graceError ? "true" : "false"}
                  value={graceDraft}
                  placeholder={String(DEFAULT_GRACE_SEC)}
                  maxLength={5}
                  onChange={handleGraceChange}
                  onBlur={() => commitGrace()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitGrace();
                      e.currentTarget.blur();
                    }
                  }}
                  className="tabular-digits w-full min-w-0 bg-transparent text-right text-sm font-semibold text-text focus-visible:outline-none placeholder:font-normal placeholder:text-text-muted"
                />
                <span
                  aria-hidden="true"
                  className="ml-1.5 shrink-0 select-none text-xs font-medium text-text-muted"
                >
                  秒
                </span>
              </div>
            </div>
            {graceError && (
              <p
                id={graceErrorId}
                role="alert"
                className="mt-2 text-xs font-medium text-danger-fg"
              >
                {graceError}
              </p>
            )}
          </div>

          <div className="p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <label
                  htmlFor={quickInputId}
                  className="block text-sm font-medium text-text"
                >
                  快捷时长
                </label>
                <p id={quickHintId} className="mt-1 text-xs text-text-muted">
                  1–{MAX_QUICK_DURATIONS} 个，{MIN_DURATION_MIN}–{MAX_DURATION_MIN} 分钟
                </p>
              </div>
              {!isQuickDefault && (
                <motion.button
                  type="button"
                  whileTap={SNAPPY_TAP}
                  disabled={saving}
                  onClick={handleResetQuickDurations}
                  className="inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-sunken hover:text-text disabled:opacity-50"
                >
                  恢复默认
                </motion.button>
              )}
            </div>

            <div
              className="mt-3 flex flex-wrap gap-2"
              role="list"
              aria-label="已配置的快捷时长"
            >
              {quickDurations.map((minutes) => (
                <span
                  key={minutes}
                  role="listitem"
                  className={`inline-flex min-h-[36px] items-center gap-1 rounded-full bg-surface-sunken pl-3.5 text-xs font-semibold text-text ${
                    isQuickAtMin ? "pr-3.5" : "pr-1"
                  }`}
                >
                  <span className="tabular-digits">{minutes}m</span>
                  {!isQuickAtMin && (
                    <button
                      type="button"
                      disabled={saving}
                      aria-label={`移除 ${minutes} 分钟`}
                      onClick={() => handleRemoveQuickDuration(minutes)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-border hover:text-text disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={2} />
                    </button>
                  )}
                </span>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div
                className={`flex h-11 w-[124px] shrink-0 items-center rounded-md border bg-surface px-3 transition-colors duration-150 focus-within:border-text has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-text ${
                  quickError ? "border-danger-border" : "border-border-strong"
                } ${isQuickFull ? "opacity-60" : ""}`}
                style={{ boxShadow: "var(--shadow-inset)" }}
              >
                <input
                  id={quickInputId}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  aria-label="新增快捷时长（分钟）"
                  aria-describedby={
                    quickError ? `${quickHintId} ${quickErrorId}` : quickHintId
                  }
                  aria-invalid={quickError ? "true" : "false"}
                  value={quickDraft}
                  placeholder="如 20"
                  maxLength={3}
                  disabled={saving || isQuickFull}
                  onChange={handleQuickDraftChange}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddQuickDuration();
                    }
                  }}
                  className="tabular-digits w-full min-w-0 bg-transparent text-right text-sm font-semibold text-text focus-visible:outline-none placeholder:font-normal placeholder:text-text-muted disabled:cursor-not-allowed"
                />
                <span
                  aria-hidden="true"
                  className="ml-1.5 shrink-0 select-none text-xs font-medium text-text-muted"
                >
                  分
                </span>
              </div>
              <motion.button
                type="button"
                whileTap={SNAPPY_TAP}
                disabled={saving || isQuickFull || !quickDraft.trim()}
                onClick={handleAddQuickDuration}
                className={
                  saving || isQuickFull || !quickDraft.trim()
                    ? "inline-flex h-11 shrink-0 cursor-not-allowed items-center gap-1 rounded-full bg-surface-sunken px-4 text-xs font-semibold text-text-muted"
                    : "inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-accent px-4 text-xs font-semibold text-accent-fg transition-opacity duration-150 hover:opacity-90"
                }
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                添加
              </motion.button>
              {isQuickFull && (
                <span className="text-xs text-text-muted">
                  已达上限（{MAX_QUICK_DURATIONS} 个）
                </span>
              )}
              {isQuickAtMin && (
                <span className="text-xs text-text-muted">至少保留 1 个</span>
              )}
            </div>

            {quickError && (
              <p
                id={quickErrorId}
                role="alert"
                className="mt-2 text-xs font-medium text-danger-fg"
              >
                {quickError}
              </p>
            )}
          </div>

          <div className="p-4">
            <fieldset className="border-0 p-0">
              <legend className="text-sm font-medium text-text">
                到点轻提醒方式
              </legend>
              <SegmentedControl
                groupId="cue"
                options={CUE_OPTIONS}
                value={settings.cueMode}
                disabled={saving}
                columnsClass="grid-cols-3"
                onChange={(val) => void updateField("cueMode", val)}
              />
            </fieldset>
          </div>

          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-text">专注模式</p>
              <p className="mt-0.5 text-xs text-text-muted">
                开始专注时自动进入沉浸全屏
              </p>
            </div>
            <SettingSwitch
              checked={settings.focusModeEnabled}
              label="专注模式"
              disabled={saving}
              onToggle={() =>
                void updateField("focusModeEnabled", !settings.focusModeEnabled)
              }
            />
          </div>

          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-text">联动系统免打扰</p>
              <p className="mt-0.5 text-xs text-text-muted">
                {reminderStatus?.supported
                  ? reminderStatus.dndGranted
                    ? settings.focusModeEnabled
                      ? "专注模式期间自动启用系统优先免打扰，结束后精准还原原状态。"
                      : "开启上方「专注模式」后生效，结束专注时自动还原原免打扰状态。"
                    : "授予免打扰访问权限后，专注模式可自动屏蔽外界通知横幅并保留闹钟与紧急来电。"
                  : "系统免打扰仅在 Android 端可用，当前设备将使用纯沉浸全屏。"}
              </p>
            </div>
            {reminderStatus?.supported ? (
              reminderStatus.dndGranted ? (
                <SettingSwitch
                  checked={settings.focusModeDnd}
                  label="联动系统免打扰"
                  disabled={saving}
                  onToggle={() =>
                    void updateField("focusModeDnd", !settings.focusModeDnd)
                  }
                />
              ) : (
                <motion.button
                  type="button"
                  whileTap={SNAPPY_TAP}
                  onClick={() => {
                    hapticTap(bridge);
                    void bridge
                      .openDndSettings()
                      .then(() => refreshReminderStatus());
                  }}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-0.5 rounded-full bg-accent px-3.5 text-xs font-medium text-accent-fg transition-opacity duration-150 hover:opacity-90"
                >
                  去授权
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </motion.button>
              )
            ) : (
              <span className="shrink-0 text-xs font-medium text-text-muted">
                仅 Android
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Group 3: Display & Android Background Reliability */}
      <section aria-label="显示与后台运行">
        <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
          显示与后台运行
        </h2>
        <div className="surface-card flex flex-col divide-y divide-border">
          {/* Keep screen on */}
          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-text">专注时保持屏幕常亮</p>
            </div>
            <SettingSwitch
              checked={settings.keepScreenOn}
              label="专注时保持屏幕常亮"
              disabled={saving}
              onToggle={() =>
                void updateField("keepScreenOn", !settings.keepScreenOn)
              }
            />
          </div>

          {/* Android background & notification reliability */}
          {reminderStatus?.supported && (
            <div className="p-4">
              <p className="text-sm font-medium text-text">熄屏与后台提醒保障</p>

              <div className="mt-3 divide-y divide-border rounded-md bg-surface-sunken">
                <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-text">
                      后台无限制运行
                    </p>
                    <p className="mt-0.5 text-xs text-text-muted">
                      {reminderStatus.batteryOptimizationIgnored
                        ? "已加入电池白名单，熄屏不易被冻结"
                        : "忽略电池优化以确保熄屏准时提醒"}
                    </p>
                  </div>
                  {reminderStatus.batteryOptimizationIgnored ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-text-secondary">
                      <Check
                        className="h-3.5 w-3.5 text-success-fg"
                        strokeWidth={2}
                      />
                      已允许
                    </span>
                  ) : (
                    <motion.button
                      type="button"
                      whileTap={SNAPPY_TAP}
                      onClick={() => {
                        hapticTap(bridge);
                        void bridge
                          .requestIgnoreBatteryOptimization()
                          .then(() => refreshReminderStatus());
                      }}
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-0.5 rounded-full bg-accent px-3.5 text-xs font-medium text-accent-fg transition-opacity duration-150 hover:opacity-90"
                    >
                      去开启
                      <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </motion.button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-text">系统通知权限</p>
                    <p className="mt-0.5 text-xs text-text-muted">
                      {reminderStatus.notificationGranted
                        ? "已开启，可在系统设置检查锁屏与横幅显示"
                        : "开启后才能显示计时状态栏与到点通知"}
                    </p>
                  </div>
                  <motion.button
                    type="button"
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap(bridge);
                      void bridge
                        .openNotificationSettings()
                        .then(() => refreshReminderStatus());
                    }}
                    className={
                      reminderStatus.notificationGranted
                        ? "inline-flex min-h-[36px] shrink-0 items-center gap-0.5 rounded-full px-3 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-raised hover:text-text"
                        : "inline-flex min-h-[36px] shrink-0 items-center gap-0.5 rounded-full bg-accent px-3.5 text-xs font-medium text-accent-fg transition-opacity duration-150 hover:opacity-90"
                    }
                  >
                    {reminderStatus.notificationGranted ? (
                      <>
                        <Check
                          className="h-3.5 w-3.5 text-success-fg"
                          strokeWidth={2}
                        />
                        管理
                      </>
                    ) : (
                      <>
                        去开启
                        <ChevronRight
                          className="h-3.5 w-3.5"
                          strokeWidth={1.75}
                        />
                      </>
                    )}
                  </motion.button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Group 4: About */}
      {onOpenAbout && (
        <section aria-label="关于">
          <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
            关于
          </h2>
          <div className="surface-card overflow-hidden">
            <button
              type="button"
              onClick={() => {
                hapticTap(bridge);
                onOpenAbout();
              }}
              className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-surface-sunken/60"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-text">关于 Flowis</p>
                {hasUpdate && (
                  <p className="mt-0.5 text-xs text-text-muted">
                    发现新版本，点击查看与更新
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {hasUpdate && (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: "var(--flow-digits)" }}
                  />
                )}
                {appVersion && (
                  <span className="tabular-digits text-xs font-medium text-text-muted">
                    v{appVersion}
                  </span>
                )}
                <ChevronRight
                  className="h-4 w-4 text-text-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </div>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
