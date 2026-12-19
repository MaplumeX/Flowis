import { LayoutGroup, motion } from "motion/react";
import { BarChart3, History, Timer, User } from "lucide-react";
import { INDICATOR_SPRING, SNAPPY_TAP } from "../lib/motion";

export type RootTab = "timer" | "history" | "stats" | "me";

interface BottomNavProps {
  activeTab: RootTab;
  receded?: boolean;
  hasUpdate?: boolean;
  hasAccountAttention?: boolean;
  onSelectTab: (tab: RootTab) => void;
}

const NAV_ITEMS: ReadonlyArray<{
  id: RootTab;
  label: string;
  Icon: typeof Timer;
}> = [
  { id: "timer", label: "专注", Icon: Timer },
  { id: "history", label: "记录", Icon: History },
  { id: "stats", label: "统计", Icon: BarChart3 },
  { id: "me", label: "我的", Icon: User },
];

// Flush Material 3 4-tab bar keeps thumb-zone navigation consistent without jumping height
// on focus start/pause; non-immersive active timing only recedes opacity.
// See ADR 2026-12-19-bottom-tab-navigation-and-me-hub.
export function BottomNav({
  activeTab,
  receded = false,
  hasUpdate = false,
  hasAccountAttention = false,
  onSelectTab,
}: BottomNavProps) {
  const showAccountDot = !receded && hasAccountAttention;
  const showUpdateDot = !receded && !hasAccountAttention && hasUpdate;

  return (
    <LayoutGroup id="bottom-nav">
      <nav
        aria-label="主导航"
        data-receded={receded ? "true" : undefined}
        className="bottom-nav relative z-20 shrink-0 border-t border-border bg-surface-raised"
      >
        <div
          className="grid h-16 grid-cols-4 px-2 transition-opacity duration-250"
          style={{ opacity: receded ? 0.45 : 1 }}
        >
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            const ariaLabel =
              id === "me" && showAccountDot
                ? "我的（账号或同步异常）"
                : id === "me" && showUpdateDot
                  ? "我的（有新版本）"
                  : label;

            return (
              <motion.button
                key={id}
                type="button"
                whileTap={SNAPPY_TAP}
                aria-current={active ? "page" : undefined}
                aria-label={ariaLabel}
                onClick={() => onSelectTab(id)}
                className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-md py-1"
              >
                <span className="relative flex h-8 w-14 items-center justify-center rounded-full">
                  {active && (
                    <motion.span
                      layout="position"
                      layoutId="bottom-nav-indicator"
                      transition={INDICATOR_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full bg-accent-subtle"
                    />
                  )}
                  <Icon
                    className={`relative z-10 h-[20px] w-[20px] transition-colors duration-150 ${
                      active ? "text-text" : "text-text-muted"
                    }`}
                    strokeWidth={active ? 2.1 : 1.75}
                    aria-hidden="true"
                  />
                  {id === "me" && showAccountDot && (
                    <span
                      aria-hidden="true"
                      data-testid="bottom-nav-account-dot"
                      className="absolute right-2.5 top-1 z-20 h-2 w-2 rounded-full bg-danger-cta"
                    />
                  )}
                  {id === "me" && showUpdateDot && (
                    <span
                      aria-hidden="true"
                      data-testid="bottom-nav-update-dot"
                      className="absolute right-2.5 top-1 z-20 h-2 w-2 rounded-full"
                      style={{ backgroundColor: "var(--flow-digits)" }}
                    />
                  )}
                </span>
                <span
                  className={`text-[11px] leading-none transition-colors duration-150 ${
                    active
                      ? "font-semibold text-text"
                      : "font-medium text-text-muted"
                  }`}
                >
                  {label}
                </span>
              </motion.button>
            );
          })}
        </div>
      </nav>
    </LayoutGroup>
  );
}
