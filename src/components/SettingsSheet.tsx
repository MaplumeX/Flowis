import { useCallback, useEffect, useState } from "react";
import { Check, ChevronRight, X } from "lucide-react";
import type { FocusBridge } from "../lib/tauriBridge";
import type {
  AppSettings,
  BackgroundReminderStatus,
  CueMode,
  ThemeMode,
} from "../types/focus";

interface SettingsSheetProps {
  open: boolean;
  bridge: FocusBridge;
  settings: AppSettings;
  onSave: (next: AppSettings) => Promise<void>;
  onClose: () => void;
}

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

const GRACE_OPTIONS: { value: AppSettings["graceSec"]; label: string }[] = [
  { value: 0, label: "0 秒" },
  { value: 15, label: "15 秒" },
  { value: 30, label: "30 秒" },
  { value: 60, label: "60 秒" },
];

const CUE_OPTIONS: { value: CueMode; label: string }[] = [
  { value: "sound_vibrate", label: "声音 + 震动" },
  { value: "vibrate", label: "仅震动" },
  { value: "silent", label: "静音" },
];

export function SettingsSheet({
  open,
  bridge,
  settings,
  onSave,
  onClose,
}: SettingsSheetProps) {
  const [saving, setSaving] = useState(false);
  const [reminderStatus, setReminderStatus] =
    useState<BackgroundReminderStatus | null>(null);

  const refreshReminderStatus = useCallback(async () => {
    try {
      const next = await bridge.getBackgroundReminderStatus();
      setReminderStatus(next);
    } catch {
      // Non-fatal on platforms without background status APIs.
    }
  }, [bridge]);

  useEffect(() => {
    if (!open) return;
    void refreshReminderStatus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onResume = () => {
      if (document.visibilityState === "visible") {
        void refreshReminderStatus();
      }
    };
    const onFocus = () => void refreshReminderStatus();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [open, onClose, refreshReminderStatus]);

  if (!open) return null;

  const updateField = async <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K]
  ) => {
    if (settings[key] === value) return;
    setSaving(true);
    try {
      await onSave({ ...settings, [key]: value });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="应用设置"
    >
      <div
        className="fixed inset-0"
        style={{ backgroundColor: "var(--surface-scrim)" }}
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="sheet-panel relative z-10 flex max-h-[86dvh] w-full max-w-[480px] flex-col rounded-b-none sm:rounded-b-lg">
        {/* Header */}
        <div className="flex flex-col items-center px-5 pt-3 pb-2">
          <div
            className="mb-3 h-1 w-9 rounded-full bg-border-strong sm:hidden"
            aria-hidden="true"
          />
          <div className="flex w-full items-center justify-between">
            <h2 className="text-base font-semibold text-text">设置</h2>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
              aria-label="关闭设置"
            >
              <X className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Settings body */}
        <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-5 pt-2 pb-[max(24px,env(safe-area-inset-bottom))]">
          {/* Theme mode */}
          <fieldset className="border-0 p-0">
            <legend className="text-sm font-medium text-text">外观主题</legend>
            <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-md bg-surface-sunken p-1">
              {THEME_OPTIONS.map((opt) => {
                const active = settings.themeMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={saving}
                    aria-pressed={active}
                    onClick={() => void updateField("themeMode", opt.value)}
                    className={`min-h-[40px] rounded-md px-2 text-xs transition-colors duration-150 ${
                      active
                        ? "bg-surface-raised font-semibold text-text"
                        : "font-medium text-text-secondary hover:text-text"
                    }`}
                    style={active ? { boxShadow: "var(--shadow-sm)" } : undefined}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Grace window */}
          <fieldset className="border-0 p-0">
            <legend className="text-sm font-medium text-text">
              到点缓冲窗口
            </legend>
            <p className="mt-1 text-xs text-text-muted">
              倒计时归零后，此窗口内点结束记为按时完成；未操作则自动进入心流正向计时。
            </p>
            <div className="mt-2.5 grid grid-cols-4 gap-1.5 rounded-md bg-surface-sunken p-1">
              {GRACE_OPTIONS.map((opt) => {
                const active = settings.graceSec === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={saving}
                    aria-pressed={active}
                    onClick={() => void updateField("graceSec", opt.value)}
                    className={`tabular-digits min-h-[40px] rounded-md px-2 text-xs transition-colors duration-150 ${
                      active
                        ? "bg-surface-raised font-semibold text-text"
                        : "font-medium text-text-secondary hover:text-text"
                    }`}
                    style={active ? { boxShadow: "var(--shadow-sm)" } : undefined}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Cue mode */}
          <fieldset className="border-0 p-0">
            <legend className="text-sm font-medium text-text">
              到点轻提醒方式
            </legend>
            <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-md bg-surface-sunken p-1">
              {CUE_OPTIONS.map((opt) => {
                const active = settings.cueMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={saving}
                    aria-pressed={active}
                    onClick={() => void updateField("cueMode", opt.value)}
                    className={`min-h-[40px] rounded-md px-2 text-xs transition-colors duration-150 ${
                      active
                        ? "bg-surface-raised font-semibold text-text"
                        : "font-medium text-text-secondary hover:text-text"
                    }`}
                    style={active ? { boxShadow: "var(--shadow-sm)" } : undefined}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Keep screen on */}
          <div className="flex items-center justify-between gap-4 border-t border-border pt-5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-text">专注时保持屏幕常亮</p>
              <p className="mt-0.5 text-xs text-text-muted">
                默认允许熄屏省电并由后台服务保活，开启后适合立在桌边查看时间。
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.keepScreenOn}
              aria-label="专注时保持屏幕常亮"
              disabled={saving}
              onClick={() =>
                void updateField("keepScreenOn", !settings.keepScreenOn)
              }
              className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors duration-200 ${
                settings.keepScreenOn ? "bg-accent" : "bg-border-strong"
              }`}
            >
              <span
                className="h-6 w-6 rounded-full bg-surface-raised transition-transform duration-200"
                style={{
                  transform: settings.keepScreenOn
                    ? "translateX(24px)"
                    : "translateX(0)",
                  boxShadow: "var(--shadow-sm)",
                }}
              />
            </button>
          </div>

          {/* Android background & notification reliability */}
          {reminderStatus?.supported && (
            <div className="border-t border-border pt-5">
              <p className="text-sm font-medium text-text">熄屏与后台提醒保障</p>
              <p className="mt-1 text-xs text-text-muted">
                允许后台无限制运行与系统通知，避免锁屏后系统冻结计时或拦截到点提醒。
              </p>

              <div className="mt-3 divide-y divide-border rounded-md bg-surface-sunken">
                <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-text">
                      后台无限制运行
                    </p>
                    <p className="mt-0.5 text-[11px] text-text-muted">
                      {reminderStatus.batteryOptimizationIgnored
                        ? "已加入电池白名单，熄屏不易被冻结"
                        : "忽略电池优化以确保熄屏准时提醒"}
                    </p>
                  </div>
                  {reminderStatus.batteryOptimizationIgnored ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-text-secondary">
                      <Check className="h-3.5 w-3.5 text-overtime" strokeWidth={2} />
                      已允许
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        void bridge
                          .requestIgnoreBatteryOptimization()
                          .then(() => refreshReminderStatus())
                      }
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-0.5 rounded-full bg-accent px-3 text-xs font-medium text-accent-fg transition-opacity duration-150 hover:opacity-90"
                    >
                      去开启
                      <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-text">系统通知权限</p>
                    <p className="mt-0.5 text-[11px] text-text-muted">
                      {reminderStatus.notificationGranted
                        ? "已开启，可在系统设置检查锁屏与横幅显示"
                        : "开启后才能显示计时状态栏与到点通知"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void bridge
                        .openNotificationSettings()
                        .then(() => refreshReminderStatus())
                    }
                    className={
                      reminderStatus.notificationGranted
                        ? "inline-flex min-h-[34px] shrink-0 items-center gap-0.5 rounded-full px-2.5 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-raised hover:text-text"
                        : "inline-flex min-h-[34px] shrink-0 items-center gap-0.5 rounded-full bg-accent px-3 text-xs font-medium text-accent-fg transition-opacity duration-150 hover:opacity-90"
                    }
                  >
                    {reminderStatus.notificationGranted ? (
                      <>
                        <Check
                          className="h-3.5 w-3.5 text-overtime"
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
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
