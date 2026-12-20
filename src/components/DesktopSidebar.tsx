import {
  BarChart3,
  Bookmark,
  History,
  Pin,
  PinOff,
  Settings,
  Timer,
} from "lucide-react";
import { formatTimerDigits } from "../lib/format";
import type { AccountState } from "../types/account";
import type { TimerSnapshot } from "../types/focus";

export type DesktopDestination =
  | "timer"
  | "history"
  | "stats"
  | "matters"
  | "settings";

interface DesktopSidebarProps {
  activeDestination: DesktopDestination;
  activeMatterCount: number;
  snapshot: TimerSnapshot;
  receded?: boolean;
  hasUpdate?: boolean;
  accountState?: AccountState;
  accountSyncing?: boolean;
  supportsAlwaysOnTop?: boolean;
  alwaysOnTop?: boolean;
  onSelectDestination: (dest: DesktopDestination) => void;
  onOpenAccountSettings: () => void;
  onToggleAlwaysOnTop?: () => void;
}

function formatSidebarTimerBadge(snap: TimerSnapshot): {
  label: string;
  isFlow: boolean;
} | null {
  if (snap.phase === "idle") return null;
  if (snap.phase === "paused") {
    return { label: "已暂停", isFlow: snap.pausedFromPhase === "overtime" };
  }
  if (snap.timerMode === "count_up") {
    return { label: formatTimerDigits(snap.elapsedFocusSec), isFlow: false };
  }
  if (snap.phase === "overtime") {
    return { label: `+${formatTimerDigits(snap.overtimeSec)}`, isFlow: true };
  }
  if (snap.phase === "grace_overtime") {
    return { label: "00:00", isFlow: true };
  }
  return { label: formatTimerDigits(snap.remainingSec), isFlow: false };
}

// Recessed 212px desktop sidebar (Linear / Things 3 grammar) replaces the mobile-flavored
// Material 3 icon rail on >= 768px windows, promoting Matters to a direct workspace and
// routing Account / Settings / About into a split settings view without "我的".
// See ADR 2026-12-20-responsive-desktop-shell-and-keyboard-focus.
export function DesktopSidebar({
  activeDestination,
  activeMatterCount,
  snapshot,
  receded = false,
  hasUpdate = false,
  accountState,
  accountSyncing = false,
  supportsAlwaysOnTop = false,
  alwaysOnTop = false,
  onSelectDestination,
  onOpenAccountSettings,
  onToggleAlwaysOnTop,
}: DesktopSidebarProps) {
  const hasAccountIssue = Boolean(
    accountState?.loggedIn &&
      (accountState.sessionExpired || accountState.lastSyncError)
  );
  const isAccountHealthy = Boolean(
    accountState?.loggedIn && !hasAccountIssue && !accountSyncing
  );
  const accountLabel = accountState?.loggedIn
    ? accountState.sessionExpired
      ? "登录已过期"
      : accountSyncing
        ? "正在同步…"
        : accountState.lastSyncError
          ? "同步异常"
          : accountState.username || "已同步"
    : "本地离线模式";

  const showLiveBadge = activeDestination !== "timer";
  const timerBadge = showLiveBadge ? formatSidebarTimerBadge(snapshot) : null;

  const navItems: ReadonlyArray<{
    id: Exclude<DesktopDestination, "settings">;
    label: string;
    Icon: typeof Timer;
  }> = [
    { id: "timer", label: "专注", Icon: Timer },
    { id: "history", label: "记录", Icon: History },
    { id: "stats", label: "统计", Icon: BarChart3 },
    { id: "matters", label: "事项", Icon: Bookmark },
  ];

  return (
    <aside
      data-testid="desktop-sidebar"
      data-receded={receded ? "true" : undefined}
      className="relative z-20 flex h-[100dvh] w-[212px] shrink-0 select-none flex-col justify-between border-r border-border bg-surface-sunken"
    >
      <div
        className={`flex min-h-0 flex-1 flex-col transition-opacity duration-200 ${
          receded ? "opacity-65 hover:opacity-100" : "opacity-100"
        }`}
      >
        {/* Top Brand + Window Pin */}
        <div className="flex h-12 shrink-0 items-center justify-between px-3.5">
          <button
            type="button"
            onClick={() => onSelectDestination("timer")}
            className="flex items-center gap-2 rounded-[6px] py-1 pr-2 text-left transition-colors duration-150 hover:text-text"
          >
            <img
              src="/favicon.svg"
              alt=""
              className="h-[22px] w-[22px] rounded-[6px] border border-border"
            />
            <span className="text-sm font-semibold tracking-tight text-text">
              Flowis
            </span>
          </button>

          {supportsAlwaysOnTop && onToggleAlwaysOnTop && (
            <button
              type="button"
              aria-pressed={alwaysOnTop}
              aria-label={alwaysOnTop ? "取消窗口置顶" : "窗口置顶"}
              title={alwaysOnTop ? "取消窗口置顶" : "窗口置顶"}
              onClick={onToggleAlwaysOnTop}
              className={`inline-flex h-7 w-7 items-center justify-center rounded-[6px] border transition-colors duration-150 ${
                alwaysOnTop
                  ? "border-border bg-surface-raised text-text"
                  : "border-transparent text-text-muted hover:bg-surface-raised/60 hover:text-text"
              }`}
              style={alwaysOnTop ? { boxShadow: "var(--shadow-sm)" } : undefined}
            >
              {alwaysOnTop ? (
                <PinOff className="h-3.5 w-3.5" strokeWidth={1.9} />
              ) : (
                <Pin className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </button>
          )}
        </div>

        {/* Primary Workspace Navigation */}
        <nav
          aria-label="主导航"
          className="flex flex-1 flex-col gap-0.5 px-2.5 pt-2"
        >
          {navItems.map(({ id, label, Icon }) => {
            const active = activeDestination === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => onSelectDestination(id)}
                className={`flex h-9 w-full items-center justify-between gap-2 rounded-[8px] border px-2.5 text-[13px] transition-colors duration-150 ${
                  active
                    ? "border-border bg-surface-raised font-semibold text-text"
                    : "border-transparent font-medium text-text-secondary hover:bg-surface-raised/60 hover:text-text"
                }`}
                style={active ? { boxShadow: "var(--shadow-sm)" } : undefined}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? "text-text" : "text-text-muted"
                    }`}
                    strokeWidth={active ? 2 : 1.75}
                    aria-hidden="true"
                  />
                  <span className="truncate">{label}</span>
                </span>

                {id === "timer" && timerBadge && (
                  <span
                    data-testid="sidebar-timer-badge"
                    className={`tabular-digits inline-flex h-5 shrink-0 items-center rounded-[6px] border px-1.5 text-[11px] font-semibold leading-none ${
                      timerBadge.isFlow
                        ? "border-flow-border bg-flow-subtle text-flow-fg"
                        : "border-border bg-surface-raised text-text-secondary"
                    }`}
                  >
                    {timerBadge.label}
                  </span>
                )}

                {id === "matters" && activeMatterCount > 0 && (
                  <span className="tabular-digits shrink-0 text-[11px] font-medium text-text-muted">
                    {activeMatterCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer: Compact Account Status & Split Settings */}
      <div
        className={`flex shrink-0 flex-col gap-0.5 border-t border-border px-2.5 pt-2.5 pb-3 transition-opacity duration-200 ${
          receded ? "opacity-65 hover:opacity-100" : "opacity-100"
        }`}
      >
        <button
          type="button"
          onClick={onOpenAccountSettings}
          title={accountLabel}
          className="flex h-8 w-full items-center justify-between gap-2 rounded-[8px] px-2.5 text-xs transition-colors duration-150 hover:bg-surface-raised/60"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              data-testid="sidebar-account-dot"
              className={`h-2 w-2 shrink-0 rounded-full ${
                hasAccountIssue
                  ? "bg-danger-cta"
                  : isAccountHealthy
                    ? "bg-success-fg"
                    : "bg-text-muted/60"
              }`}
            />
            <span className="truncate font-medium text-text-secondary">
              {accountLabel}
            </span>
          </span>
        </button>

        <button
          type="button"
          aria-current={activeDestination === "settings" ? "page" : undefined}
          aria-label={hasUpdate ? "设置（有新版本）" : "设置"}
          onClick={() => onSelectDestination("settings")}
          className={`flex h-8 w-full items-center justify-between gap-2 rounded-[8px] border px-2.5 text-[13px] transition-colors duration-150 ${
            activeDestination === "settings"
              ? "border-border bg-surface-raised font-semibold text-text"
              : "border-transparent font-medium text-text-secondary hover:bg-surface-raised/60 hover:text-text"
          }`}
          style={
            activeDestination === "settings"
              ? { boxShadow: "var(--shadow-sm)" }
              : undefined
          }
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <Settings
              className={`h-[15px] w-[15px] shrink-0 ${
                activeDestination === "settings" ? "text-text" : "text-text-muted"
              }`}
              strokeWidth={activeDestination === "settings" ? 2 : 1.75}
              aria-hidden="true"
            />
            <span className="truncate">设置</span>
          </span>
          {hasUpdate && (
            <span
              aria-hidden="true"
              data-testid="sidebar-update-dot"
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: "var(--flow-digits)" }}
            />
          )}
        </button>
      </div>
    </aside>
  );
}
