import { Bookmark, Check, ChevronRight, User } from "lucide-react";
import {
  SettingsErrorBanner,
  SettingsLoadingSkeleton,
} from "../components/SettingsControls";
import { useBackgroundReminderStatus } from "../hooks/useBackgroundReminderStatus";
import { hapticTap } from "../lib/haptics";
import type { FocusBridge } from "../lib/tauriBridge";
import type { AccountState } from "../types/account";
import {
  normalizeQuickDurations,
  type AppSettings,
  type Tag,
  type ThemeMode,
} from "../types/focus";

interface MeViewProps {
  bridge: FocusBridge;
  settings: AppSettings;
  tags: Tag[];
  loading?: boolean;
  error?: string | null;
  appVersion?: string;
  hasUpdate?: boolean;
  isDesktop?: boolean;
  accountState?: AccountState;
  accountSyncing?: boolean;
  onReload?: () => Promise<void>;
  onOpenAccount: () => void;
  onOpenMatters: () => void;
  onOpenSettingsFocus: () => void;
  onOpenSettingsDisplay: () => void;
  onOpenSettingsSystem: () => void;
  onOpenAbout: () => void;
}

const THEME_LABELS: Record<ThemeMode, string> = {
  system: "跟随系统",
  light: "浅色",
  dark: "深色",
};

// Pure directory hub without inline forms so adding settings never bloats the root screen;
// each group pushes an opaque secondary page covering BottomNav.
// See ADR 2026-12-19-bottom-tab-navigation-and-me-hub.
export function MeView({
  bridge,
  settings,
  tags,
  loading = false,
  error = null,
  appVersion,
  hasUpdate = false,
  isDesktop = false,
  accountState,
  accountSyncing = false,
  onReload,
  onOpenAccount,
  onOpenMatters,
  onOpenSettingsFocus,
  onOpenSettingsDisplay,
  onOpenSettingsSystem,
  onOpenAbout,
}: MeViewProps) {
  const { status: reminderStatus } = useBackgroundReminderStatus(bridge);

  if (loading) {
    return <SettingsLoadingSkeleton label="加载个人中心" cards={4} />;
  }

  const activeMatterCount = tags.filter((tag) => tag.archivedAtMs === null).length;
  const quickDurations = normalizeQuickDurations(settings.quickDurationsMin);
  const focusSummary = `${settings.graceSec}s 缓冲 · ${quickDurations.length} 项快捷`;
  const displaySummary = `${THEME_LABELS[settings.themeMode]}${
    isDesktop
      ? settings.alwaysOnTop
        ? " · 置顶"
        : ""
      : settings.keepScreenOn
        ? " · 常亮"
        : ""
  }`;
  const missingPermissionCount = reminderStatus?.supported
    ? Number(!reminderStatus.batteryOptimizationIgnored) +
      Number(!reminderStatus.notificationGranted)
    : 0;

  const accountTitle = accountState?.loggedIn
    ? accountState.username || "已登录同步账号"
    : "未登录";

  const accountSubtitle = accountState?.loggedIn
    ? accountState.sessionExpired
      ? "登录已过期，点击重新登录"
      : accountSyncing
        ? "正在同步…"
        : accountState.lastSyncError
          ? "同步异常，点击查看与重试"
          : accountState.pendingChanges > 0
            ? `${accountState.pendingChanges} 条变更待同步`
            : "已连接自建同步服务"
    : "本地离线模式 · 可连接 Docker 自建服务";

  const hasAccountIssue = Boolean(
    accountState?.loggedIn &&
      (accountState.sessionExpired || accountState.lastSyncError)
  );
  const isAccountHealthy = Boolean(
    accountState?.loggedIn && !hasAccountIssue && !accountSyncing
  );

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-6 pt-3 pb-4">
      {error && <SettingsErrorBanner error={error} onReload={onReload} />}

      {/* Group 1: Account & Sync */}
      <section aria-label="账号与同步">
        <div className="surface-card overflow-hidden">
          <button
            type="button"
            onClick={() => {
              hapticTap(bridge);
              onOpenAccount();
            }}
            className="flex min-h-[72px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors duration-150 hover:bg-surface-sunken/60"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-text-secondary"
              >
                <User className="h-[18px] w-[18px]" strokeWidth={1.9} />
              </span>
              <div className="min-w-0">
                <p
                  className="truncate text-sm font-semibold text-text"
                  title={accountTitle}
                >
                  {accountTitle}
                </p>
                <p className="mt-0.5 truncate text-xs text-text-muted">
                  {accountSubtitle}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {hasAccountIssue && (
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-danger-cta"
                />
              )}
              {isAccountHealthy && (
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

      {/* Group 2: Matters */}
      <section aria-label="事项管理">
        <div className="surface-card overflow-hidden">
          <button
            type="button"
            onClick={() => {
              hapticTap(bridge);
              onOpenMatters();
            }}
            className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-surface-sunken/60"
          >
            <span className="flex min-w-0 items-center gap-3">
              <Bookmark
                className="h-[18px] w-[18px] shrink-0 text-text-secondary"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="text-sm font-medium text-text">事项管理</span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <span className="tabular-digits text-xs font-medium text-text-muted">
                {activeMatterCount > 0 ? `${activeMatterCount} 个` : "暂无"}
              </span>
              <ChevronRight
                className="h-4 w-4 text-text-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </span>
          </button>
        </div>
      </section>

      {/* Group 3: Preferences directory */}
      <section aria-label="偏好设置">
        <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
          偏好设置
        </h2>
        <div className="surface-card divide-y divide-border overflow-hidden">
          <button
            type="button"
            onClick={() => {
              hapticTap(bridge);
              onOpenSettingsFocus();
            }}
            className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-surface-sunken/60"
          >
            <span className="shrink-0 text-sm font-medium text-text">
              计时与心流
            </span>
            <span className="flex min-w-0 items-center gap-2">
              <span className="tabular-digits truncate text-xs font-medium text-text-muted">
                {focusSummary}
              </span>
              <ChevronRight
                className="h-4 w-4 shrink-0 text-text-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              hapticTap(bridge);
              onOpenSettingsDisplay();
            }}
            className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-surface-sunken/60"
          >
            <span className="shrink-0 text-sm font-medium text-text">
              外观与显示
            </span>
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-xs font-medium text-text-muted">
                {displaySummary}
              </span>
              <ChevronRight
                className="h-4 w-4 shrink-0 text-text-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </span>
          </button>

          {reminderStatus?.supported && (
            <button
              type="button"
              onClick={() => {
                hapticTap(bridge);
                onOpenSettingsSystem();
              }}
              className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-surface-sunken/60"
            >
              <span className="shrink-0 text-sm font-medium text-text">
                后台与权限
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {missingPermissionCount === 0 ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-text-secondary">
                    <Check
                      className="h-3.5 w-3.5 text-success-fg"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    已就绪
                  </span>
                ) : (
                  <span className="tabular-digits text-xs font-medium text-danger-fg">
                    {missingPermissionCount} 项待开启
                  </span>
                )}
                <ChevronRight
                  className="h-4 w-4 text-text-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </span>
            </button>
          )}
        </div>
      </section>

      {/* Group 4: About */}
      <section aria-label="关于">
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
    </div>
  );
}
