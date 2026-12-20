import { motion } from "motion/react";
import { ArrowLeft, Maximize2, Plus } from "lucide-react";
import { SNAPPY_TAP } from "../lib/motion";
import type { RootTab } from "./BottomNav";

export type { RootTab };

export type PushedRoute =
  | "matters"
  | "history"
  | "account"
  | "about"
  | "settings-focus"
  | "settings-interrupt-reasons"
  | "settings-display"
  | "settings-system";

export type AppRoute = RootTab | PushedRoute;

interface TopBarProps {
  view: AppRoute;
  variant?: "root" | "pushed";
  receded?: boolean;
  activeFocus?: boolean;
  onEnterImmersive?: () => void;
  onBack?: () => void;
  onBackfill?: () => void;
}

const PAGE_TITLES: Record<Exclude<AppRoute, "timer">, string> = {
  history: "专注记录",
  stats: "专注统计",
  me: "我的",
  matters: "事项管理",
  account: "账号与同步",
  about: "关于",
  "settings-focus": "计时与心流",
  "settings-interrupt-reasons": "提前结束原因",
  "settings-display": "外观与显示",
  "settings-system": "后台与权限",
};

function isPushedOnlyRoute(view: AppRoute): boolean {
  return (
    view === "matters" ||
    view === "account" ||
    view === "about" ||
    view === "settings-focus" ||
    view === "settings-interrupt-reasons" ||
    view === "settings-display" ||
    view === "settings-system"
  );
}

// Navigation destinations moved into BottomNav so root headers stay calm and aligned at 48px.
// Explicit root/pushed variants allow History to serve both as a root tab and a Stats drill-down.
// See ADR 2026-12-19-bottom-tab-navigation-and-me-hub.
export function TopBar({
  view,
  variant,
  receded = false,
  activeFocus = false,
  onEnterImmersive,
  onBack,
  onBackfill,
}: TopBarProps) {
  const resolvedVariant =
    variant ?? (isPushedOnlyRoute(view) ? "pushed" : "root");

  if (resolvedVariant === "root" && view === "timer") {
    return (
      <header className="relative z-20 flex h-12 shrink-0 items-center justify-between px-5">
        <div className="flex items-center gap-2">
          <span
            className="text-base font-semibold tracking-tight text-text transition-opacity duration-250"
            style={{ opacity: receded ? 0.45 : 1 }}
          >
            Flowis
          </span>
        </div>

        <div className="flex items-center">
          {activeFocus && onEnterImmersive ? (
            <motion.button
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={onEnterImmersive}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
              aria-label="进入专注模式全屏"
              title="进入专注模式全屏"
            >
              <Maximize2 className="h-[17px] w-[17px]" strokeWidth={1.75} />
            </motion.button>
          ) : (
            <div className="h-11 w-11" aria-hidden="true" />
          )}
        </div>
      </header>
    );
  }

  const pageTitle = view === "timer" ? "Flowis" : PAGE_TITLES[view];

  return (
    <header className="relative z-20 flex h-12 shrink-0 items-center justify-between bg-surface px-5">
      <div className="flex items-center gap-1">
        {resolvedVariant === "pushed" && (
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={onBack}
            className="-ml-2.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-text transition-colors duration-150 hover:bg-accent-subtle"
            aria-label="返回"
          >
            <ArrowLeft className="h-5 w-5" strokeWidth={1.9} />
          </motion.button>
        )}
        <h1 className="text-lg font-semibold tracking-tight text-text">
          {pageTitle}
        </h1>
      </div>

      {view === "history" && onBackfill ? (
        <motion.button
          type="button"
          whileTap={SNAPPY_TAP}
          onClick={onBackfill}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text transition-colors duration-150 hover:bg-accent-subtle"
          aria-label="补记专注记录"
          title="补记"
        >
          <Plus className="h-5 w-5" strokeWidth={1.9} />
        </motion.button>
      ) : (
        <div className="h-11 w-11" aria-hidden="true" />
      )}
    </header>
  );
}
