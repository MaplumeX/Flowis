import { motion } from "motion/react";
import {
  ArrowLeft,
  BarChart3,
  Bookmark,
  History,
  Maximize2,
  Settings,
} from "lucide-react";
import { SNAPPY_TAP } from "../lib/motion";

export type AppRoute = "timer" | "matters" | "history" | "stats" | "settings";

interface TopBarProps {
  view: AppRoute;
  receded?: boolean;
  activeFocus?: boolean;
  onEnterImmersive?: () => void;
  onBack?: () => void;
  onNavigateMatters?: () => void;
  onNavigateHistory?: () => void;
  onNavigateStats?: () => void;
  onNavigateSettings?: () => void;
}

export function TopBar({
  view,
  receded = false,
  activeFocus = false,
  onEnterImmersive,
  onBack,
  onNavigateMatters,
  onNavigateHistory,
  onNavigateStats,
  onNavigateSettings,
}: TopBarProps) {
  if (view !== "timer") {
    const pageTitle =
      view === "history"
        ? "专注记录"
        : view === "stats"
          ? "专注统计"
          : view === "matters"
            ? "事项管理"
            : "设置";
    return (
      <header className="relative z-20 flex h-12 shrink-0 items-center justify-between bg-surface px-5">
        <div className="flex items-center gap-1">
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={onBack}
            className="-ml-2.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-text transition-colors duration-150 hover:bg-accent-subtle"
            aria-label="返回"
          >
            <ArrowLeft className="h-5 w-5" strokeWidth={1.9} />
          </motion.button>
          <h1 className="text-lg font-semibold tracking-tight text-text">
            {pageTitle}
          </h1>
        </div>

        {view === "history" && onNavigateSettings ? (
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={onNavigateSettings}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
            aria-label="打开设置"
          >
            <Settings className="h-[19px] w-[19px]" strokeWidth={1.75} />
          </motion.button>
        ) : (
          <div className="h-11 w-11" aria-hidden="true" />
        )}
      </header>
    );
  }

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

      <div className="flex items-center gap-1">
        {activeFocus && onEnterImmersive && (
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
        )}

        <div
          className="flex items-center gap-0.5 transition-[opacity,transform] duration-250"
          style={{
            opacity: receded ? 0.35 : 1,
            transform: receded ? "translateY(-2px)" : "translateY(0)",
          }}
        >
          {/*
           * Four right-side destinations stay uniform 44x44 icon buttons because labeled pills
           * crowd or overflow 360px narrow Android viewports. See ADR 2026-12-19-focus-statistics-view.
           */}
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={onNavigateMatters}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
            aria-label="管理专注事项"
            title="事项"
          >
            <Bookmark className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </motion.button>

          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={onNavigateHistory}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
            aria-label="查看专注记录"
            title="记录"
          >
            <History className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </motion.button>

          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={onNavigateStats}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
            aria-label="查看专注统计"
            title="统计"
          >
            <BarChart3 className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </motion.button>

          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={onNavigateSettings}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
            aria-label="打开设置"
            title="设置"
          >
            <Settings className="h-[19px] w-[19px]" strokeWidth={1.75} />
          </motion.button>
        </div>
      </div>
    </header>
  );
}
