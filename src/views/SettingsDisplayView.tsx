import { useEffect, useRef, useState } from "react";
import {
  SegmentedControl,
  SettingSwitch,
  SettingsErrorBanner,
  SettingsLoadingSkeleton,
} from "../components/SettingsControls";
import { hapticTap } from "../lib/haptics";
import type { FocusBridge } from "../lib/tauriBridge";
import type { AppSettings, PlatformInfo, ThemeMode } from "../types/focus";

interface SettingsDisplayViewProps {
  bridge: FocusBridge;
  settings: AppSettings;
  platformInfo?: PlatformInfo;
  loading?: boolean;
  error?: string | null;
  onSave: (next: AppSettings) => Promise<void>;
  onReload?: () => Promise<void>;
}

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

export function SettingsDisplayView({
  bridge,
  settings,
  platformInfo,
  loading = false,
  error = null,
  onSave,
  onReload,
}: SettingsDisplayViewProps) {
  const [saving, setSaving] = useState(false);
  const latestSettingsRef = useRef(settings);
  const isDesktop = Boolean(platformInfo?.isDesktop);
  const isMacOS = platformInfo?.platform === "macos";

  useEffect(() => {
    latestSettingsRef.current = settings;
  }, [settings]);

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

  if (loading) {
    return <SettingsLoadingSkeleton label="加载外观与显示设置" cards={2} />;
  }

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-6 pt-4 pb-8">
      {error && <SettingsErrorBanner error={error} onReload={onReload} />}

      <section aria-label="外观主题">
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

      {isDesktop ? (
        <section aria-label="桌面窗口行为">
          <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
            窗口与托盘
          </h2>
          <div className="surface-card flex flex-col divide-y divide-border">
            <div className="flex items-center justify-between gap-4 p-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-text">窗口置顶</p>
                <p className="mt-0.5 text-xs text-text-muted">
                  让 Flowis 始终显示在其他窗口上方（仅本机生效）
                </p>
              </div>
              <SettingSwitch
                checked={settings.alwaysOnTop}
                label="窗口置顶"
                disabled={saving}
                onToggle={() =>
                  void updateField("alwaysOnTop", !settings.alwaysOnTop)
                }
              />
            </div>

            <div className="flex items-center justify-between gap-4 p-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-text">
                  关闭窗口时最小化到托盘
                </p>
                <p className="mt-0.5 text-xs text-text-muted">
                  {isMacOS
                    ? "macOS 点关闭默认隐藏窗口，使用 Cmd+Q 退出应用"
                    : "关闭窗口后继续在系统托盘运行计时与提醒（仅本机生效）"}
                </p>
              </div>
              {isMacOS ? (
                <span className="shrink-0 text-xs font-medium text-text-muted">
                  系统默认
                </span>
              ) : (
                <SettingSwitch
                  checked={settings.closeToTray}
                  label="关闭窗口时最小化到托盘"
                  disabled={saving}
                  onToggle={() =>
                    void updateField("closeToTray", !settings.closeToTray)
                  }
                />
              )}
            </div>
          </div>
        </section>
      ) : (
        <section aria-label="屏幕显示">
          <div className="surface-card flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-text">专注时保持屏幕常亮</p>
              <p className="mt-0.5 text-xs text-text-muted">
                开启后专注期间不自动息屏
              </p>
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
        </section>
      )}
    </div>
  );
}
