import { Sparkles, X } from "lucide-react";
import { formatCompactDuration } from "../lib/format";
import type { HistorySummary } from "../types/focus";

interface SummaryCardProps {
  summary: HistorySummary;
  loading: boolean;
  filtered?: boolean;
  filteredCount?: number;
  filteredFocusSec?: number;
  filteredOvertimeSec?: number;
  onClearFilters?: () => void;
}

// Borderless editorial masthead sits directly on the graphite canvas without a raised card shell,
// switching cleanly between today/week totals and live filtered aggregates.
// See ADR 2026-12-21-history-daily-ledger-redesign and ADR 2026-12-19-bottom-tab-navigation-and-me-hub.
export function SummaryCard({
  summary,
  loading,
  filtered = false,
  filteredCount = 0,
  filteredFocusSec = 0,
  filteredOvertimeSec = 0,
  onClearFilters,
}: SummaryCardProps) {
  if (loading) {
    return (
      <div
        className="flex items-end justify-between gap-4 pt-1 pb-1"
        aria-busy="true"
        aria-label="加载专注统计"
      >
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline gap-2.5">
            <div className="h-8 w-24 animate-pulse rounded-md bg-accent-subtle" />
            <div className="h-3.5 w-12 animate-pulse rounded-md bg-accent-subtle" />
          </div>
          <div className="h-3.5 w-40 animate-pulse rounded-md bg-accent-subtle" />
        </div>
        <div className="h-4 w-16 animate-pulse rounded-md bg-accent-subtle" />
      </div>
    );
  }

  if (filtered) {
    return (
      <section
        aria-label="当前筛选结果汇总"
        className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 pt-1 pb-1"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="tabular-digits text-[28px] font-semibold leading-none tracking-tight text-text md:text-[32px]">
              {formatCompactDuration(filteredFocusSec)}
            </span>
            <span className="text-xs font-medium text-text-muted">
              当前筛选
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-text-muted">
            <span className="tabular-digits">共 {filteredCount} 条</span>
            {filteredOvertimeSec > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-digits inline-flex items-center gap-1 text-flow-fg">
                  <Sparkles
                    className="h-3 w-3 shrink-0"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span>含心流 +{formatCompactDuration(filteredOvertimeSec)}</span>
                </span>
              </>
            )}
          </div>
        </div>

        {onClearFilters && (
          <button
            type="button"
            onClick={onClearFilters}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text md:min-h-[30px] md:rounded-[6px]"
          >
            <X className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
            <span>重置筛选</span>
          </button>
        )}
      </section>
    );
  }

  const flowDisplaySec =
    summary.todayOvertimeSec > 0
      ? summary.todayOvertimeSec
      : summary.weekOvertimeSec;
  const flowDisplayLabel =
    summary.todayOvertimeSec > 0 ? "心流" : "本周心流";

  return (
    <section
      aria-label="今日与本周专注统计"
      className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 pt-1 pb-1"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <span className="tabular-digits text-[28px] font-semibold leading-none tracking-tight text-text md:text-[32px]">
            {formatCompactDuration(summary.todayFocusSec)}
          </span>
          <span className="text-xs font-medium text-text-muted">今日专注</span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-text-muted">
          <span className="tabular-digits">今日 {summary.todaySessions} 次</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-digits">
            本周累计 {formatCompactDuration(summary.weekFocusSec)}
            {summary.weekSessions > 0 ? `（${summary.weekSessions} 次）` : ""}
          </span>
        </div>
      </div>

      {flowDisplaySec > 0 && (
        <span className="tabular-digits inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-flow-fg">
          <Sparkles
            className="h-3.5 w-3.5 shrink-0"
            strokeWidth={2}
            aria-hidden="true"
          />
          <span>
            +{formatCompactDuration(flowDisplaySec)} {flowDisplayLabel}
          </span>
        </span>
      )}
    </section>
  );
}
