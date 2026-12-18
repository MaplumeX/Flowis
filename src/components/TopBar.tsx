import { ArrowLeft, History, Settings } from "lucide-react";

interface TopBarProps {
  view: "timer" | "history";
  receded?: boolean;
  onNavigateHistory: () => void;
  onNavigateTimer: () => void;
  onOpenSettings: () => void;
}

export function TopBar({
  view,
  receded = false,
  onNavigateHistory,
  onNavigateTimer,
  onOpenSettings,
}: TopBarProps) {
  if (view === "history") {
    return (
      <header className="flex h-12 items-center justify-between">
        <button
          type="button"
          onClick={onNavigateTimer}
          className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1.5 rounded-full px-3 -ml-3 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
          aria-label="返回专注"
        >
          <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.75} />
          <span>专注</span>
        </button>

        <h1 className="text-base font-semibold tracking-tight text-text">
          专注记录
        </h1>

        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
          aria-label="打开设置"
        >
          <Settings className="h-[19px] w-[19px]" strokeWidth={1.75} />
        </button>
      </header>
    );
  }

  return (
    <header className="flex h-12 items-center justify-between">
      <div className="flex items-center gap-2">
        <span
          className="text-base font-semibold tracking-tight text-text transition-opacity duration-250"
          style={{ opacity: receded ? 0.45 : 1 }}
        >
          Flowis
        </span>
      </div>

      <div
        className="flex items-center gap-2 transition-[opacity,transform] duration-250"
        style={{
          opacity: receded ? 0.35 : 1,
          transform: receded ? "translateY(-2px)" : "translateY(0)",
        }}
      >
        <button
          type="button"
          onClick={onNavigateHistory}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
          aria-label="查看专注记录"
        >
          <History className="h-[17px] w-[17px]" strokeWidth={1.75} />
          <span>记录</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
          aria-label="打开设置"
        >
          <Settings className="h-[19px] w-[19px]" strokeWidth={1.75} />
        </button>
      </div>
    </header>
  );
}
