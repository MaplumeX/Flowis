import { motion } from "motion/react";
import { ChevronRight, Sparkles } from "lucide-react";
import { formatCompactDuration } from "../lib/format";
import { SNAPPY_TAP } from "../lib/motion";
import type { HistorySummary } from "../types/focus";

interface SummaryCardProps {
  summary: HistorySummary;
  loading: boolean;
  onOpenStats?: () => void;
}

export function SummaryCard({
  summary,
  loading,
  onOpenStats,
}: SummaryCardProps) {
  if (loading) {
    return (
      <div
        className="surface-card grid grid-cols-2 divide-x divide-border p-5"
        aria-busy="true"
        aria-label="加载专注统计"
      >
        {[0, 1].map((col) => (
          <div key={col} className={col === 0 ? "pr-4" : "pl-4"}>
            <div className="h-3.5 w-12 animate-pulse rounded-md bg-surface-sunken" />
            <div className="mt-3 h-7 w-20 animate-pulse rounded-md bg-surface-sunken" />
            <div className="mt-2.5 h-3.5 w-24 animate-pulse rounded-md bg-surface-sunken" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <section aria-label="今日与本周专注统计" className="surface-card overflow-hidden">
      <div className="grid grid-cols-2 divide-x divide-border p-5">
        {/* Today */}
        <div className="pr-4">
          <p className="text-xs font-medium text-text-muted">今日专注</p>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="tabular-digits text-2xl font-semibold tracking-tight text-text">
              {formatCompactDuration(summary.todayFocusSec)}
            </span>
            <span className="tabular-digits text-xs font-medium text-text-muted">
              {summary.todaySessions} 次
            </span>
          </div>
          <div className="mt-2 flex min-h-[20px] items-center">
            {summary.todayOvertimeSec > 0 ? (
              <span className="tabular-digits inline-flex items-center gap-1 text-xs font-medium text-flow-fg">
                <Sparkles className="h-3 w-3 shrink-0" strokeWidth={2} />
                <span>含心流 +{formatCompactDuration(summary.todayOvertimeSec)}</span>
              </span>
            ) : (
              <span className="text-xs text-text-muted">尚无超时心流</span>
            )}
          </div>
        </div>

        {/* This week */}
        <div className="pl-4">
          <p className="text-xs font-medium text-text-muted">本周累计</p>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="tabular-digits text-2xl font-semibold tracking-tight text-text">
              {formatCompactDuration(summary.weekFocusSec)}
            </span>
            <span className="tabular-digits text-xs font-medium text-text-muted">
              {summary.weekSessions} 次
            </span>
          </div>
          <div className="mt-2 flex min-h-[20px] items-center">
            {summary.weekOvertimeSec > 0 ? (
              <span className="tabular-digits inline-flex items-center gap-1 text-xs font-medium text-flow-fg">
                <Sparkles className="h-3 w-3 shrink-0" strokeWidth={2} />
                <span>含心流 +{formatCompactDuration(summary.weekOvertimeSec)}</span>
              </span>
            ) : (
              <span className="text-xs text-text-muted">按计划完成为主</span>
            )}
          </div>
        </div>
      </div>

      {onOpenStats && (
        <motion.button
          type="button"
          whileTap={SNAPPY_TAP}
          onClick={onOpenStats}
          className="flex min-h-[44px] w-full items-center justify-between border-t border-border px-5 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-sunken/60 hover:text-text"
        >
          <span>查看趋势、事项分布与连胜</span>
          <span className="inline-flex items-center gap-0.5 font-semibold text-text">
            统计
            <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
          </span>
        </motion.button>
      )}
    </section>
  );
}
