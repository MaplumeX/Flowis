import { Sparkles } from "lucide-react";
import { formatCompactDuration } from "../lib/format";
import type { HistorySummary } from "../types/focus";

interface SummaryCardProps {
  summary: HistorySummary;
  loading: boolean;
}

// Duplicate "专注统计 >" footer removed once Stats became a sibling root tab in BottomNav.
// See ADR 2026-12-19-bottom-tab-navigation-and-me-hub.
export function SummaryCard({ summary, loading }: SummaryCardProps) {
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

  const hasAnyOvertime =
    summary.todayOvertimeSec > 0 || summary.weekOvertimeSec > 0;

  return (
    <section aria-label="今日与本周专注统计" className="surface-card overflow-hidden">
      <div className="grid grid-cols-2 divide-x divide-border p-5 md:px-5 md:py-3.5">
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
          {hasAnyOvertime && (
            <div className="mt-2 flex min-h-[20px] items-center">
              {summary.todayOvertimeSec > 0 && (
                <span className="tabular-digits inline-flex items-center gap-1 text-xs font-medium text-flow-fg">
                  <Sparkles className="h-3 w-3 shrink-0" strokeWidth={2} />
                  <span>含心流 +{formatCompactDuration(summary.todayOvertimeSec)}</span>
                </span>
              )}
            </div>
          )}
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
          {hasAnyOvertime && (
            <div className="mt-2 flex min-h-[20px] items-center">
              {summary.weekOvertimeSec > 0 && (
                <span className="tabular-digits inline-flex items-center gap-1 text-xs font-medium text-flow-fg">
                  <Sparkles className="h-3 w-3 shrink-0" strokeWidth={2} />
                  <span>含心流 +{formatCompactDuration(summary.weekOvertimeSec)}</span>
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
