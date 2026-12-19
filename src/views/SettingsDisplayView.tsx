import { useEffect, useRef, useState } from "react";
import {
  SegmentedControl,
  SettingSwitch,
  SettingsErrorBanner,
  SettingsLoadingSkeleton,
} from "../components/SettingsControls";
import { hapticTap } from "../lib/haptics";
import type { FocusBridge } from "../lib/tauriBridge";
import type { AppSettings, ThemeMode } from "../types/focus";

interface SettingsDisplayViewProps {
  bridge: FocusBridge;
  settings: AppSettings;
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
  loading = false,
  error = null,
  onSave,
  onReload,
}: SettingsDisplayViewProps) {
  const [saving, setSaving] = useState(false);
  const latestSettingsRef = useRef(settings);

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
    <div className="flex flex-1 flex-col gap-6 pt-4 pb-8">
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
    </div>
  );
}
