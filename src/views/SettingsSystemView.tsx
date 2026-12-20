import { motion } from "motion/react";
import { Check, ChevronRight, ShieldCheck } from "lucide-react";
import { SettingsLoadingSkeleton } from "../components/SettingsControls";
import { useBackgroundReminderStatus } from "../hooks/useBackgroundReminderStatus";
import { hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import type { FocusBridge } from "../lib/tauriBridge";

interface SettingsSystemViewProps {
  bridge: FocusBridge;
}

export function SettingsSystemView({ bridge }: SettingsSystemViewProps) {
  const { status: reminderStatus, refresh: refreshReminderStatus } =
    useBackgroundReminderStatus(bridge);

  if (reminderStatus === null) {
    return <SettingsLoadingSkeleton label="加载后台与权限状态" cards={2} />;
  }

  if (!reminderStatus.supported) {
    return (
      <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-6 pt-4 pb-8">
        <div className="surface-card flex items-start gap-3 p-4">
          <span
            aria-hidden="true"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-text-secondary"
          >
            <ShieldCheck className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-medium text-text">
              当前设备无需额外配置 Android 后台权限
            </p>
            <p className="mt-1 text-xs leading-relaxed text-text-muted">
              电池优化白名单、系统通知与免打扰联动仅在 Android 设备上可用。
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-6 pt-4 pb-8">
      <section aria-label="熄屏与后台提醒保障">
        <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
          熄屏与后台提醒保障
        </h2>
        <div className="surface-card flex flex-col divide-y divide-border">
          <div className="flex items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-text">后台无限制运行</p>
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

          <div className="flex items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-text">系统通知权限</p>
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
                  ? "inline-flex min-h-[36px] shrink-0 items-center gap-0.5 rounded-full px-3 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-sunken hover:text-text"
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
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </>
              )}
            </motion.button>
          </div>
        </div>
      </section>

      <section aria-label="专注免打扰权限">
        <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
          专注免打扰权限
        </h2>
        <div className="surface-card flex items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="text-sm font-medium text-text">免打扰访问权限</p>
            <p className="mt-0.5 text-xs text-text-muted">
              {reminderStatus.dndGranted
                ? "已授权，可在「计时与心流」中开关联动免打扰"
                : "授予后专注模式可自动屏蔽外界通知横幅并保留闹钟与紧急来电"}
            </p>
          </div>
          {reminderStatus.dndGranted ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-text-secondary">
              <Check className="h-3.5 w-3.5 text-success-fg" strokeWidth={2} />
              已授权
            </span>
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
          )}
        </div>
      </section>
    </div>
  );
}
