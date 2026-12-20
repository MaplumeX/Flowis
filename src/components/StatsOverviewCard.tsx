import { Flame, Sparkles } from "lucide-react";
import { formatCompactDuration } from "../lib/format";
import { computeDailyAverageSec, formatPercent } from "../lib/stats";
import type { StatsPayload } from "../types/focus";

interface StatsOverviewCardProps {
  stats: StatsPayload;
  elapsedDays: number;
  loading: boolean;
}

export function StatsOverviewCard({
  stats,
  elapsedDays,
  loading,
}: StatsOverviewCardProps) {
  if (loading) {
    return (
      <div
        className="grid grid-cols-1 gap-3 md:grid-cols-[1.6fr_1fr]"
        aria-busy="true"
        aria-label="加载统计概览"
      >
        <div className="surface-card p-5 md:order-2 md:flex md:flex-col md:justify-center">
          <div className="h-4 w-36 animate-pulse rounded-md bg-surface-sunken" />
          <div className="mt-2 h-4 w-24 animate-pulse rounded-md bg-surface-sunken" />
        </div>
        <div className="surface-card p-5 md:order-1">
          <div className="h-3.5 w-16 animate-pulse rounded-md bg-surface-sunken" />
          <div className="mt-2.5 h-8 w-32 animate-pulse rounded-md bg-surface-sunken" />
          <div className="mt-4 h-px bg-border" />
          <div className="mt-3.5 flex gap-6">
            <div className="h-4 w-20 animate-pulse rounded-md bg-surface-sunken" />
            <div className="h-4 w-20 animate-pulse rounded-md bg-surface-sunken" />
            <div className="h-4 w-20 animate-pulse rounded-md bg-surface-sunken" />
          </div>
        </div>
      </div>
    );
  }

  const dailyAvgSec = computeDailyAverageSec(stats.totalFocusSec, elapsedDays);
  const overtimeShare = formatPercent(
    stats.totalOvertimeSec,
    stats.totalFocusSec
  );
  const { streak } = stats;

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-[1.6fr_1fr]">
      {/* Global lenient streak card (stacks above on mobile, sits beside overview on desktop) */}
      <section
        aria-label="连续专注统计"
        className="surface-card flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-3.5 md:order-2 md:flex-col md:items-start md:justify-between md:p-5"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full md:rounded-[8px] ${
              streak.currentStreakDays > 0
                ? "bg-success-subtle text-success-fg"
                : "bg-surface-sunken text-text-muted"
            }`}
            aria-hidden="true"
          >
            <Flame className="h-4 w-4" strokeWidth={1.9} />
          </span>
          <div className="min-w-0">
            <p className="tabular-digits text-sm font-semibold leading-snug text-text md:text-base">
              当前连续 {streak.currentStreakDays} 天
            </p>
            {!streak.activeToday && streak.currentStreakDays > 0 && (
              <p className="text-xs leading-snug text-text-muted">
                今日再专注一次即可延续
              </p>
            )}
          </div>
        </div>

        <p className="tabular-digits text-xs font-medium text-text-muted">
          最长 {streak.longestStreakDays} 天 · 累计 {streak.totalActiveDays} 天
        </p>
      </section>

      {/* Unified period overview card (avoids 3 identical stat cards in a row) */}
      <section
        aria-label="周期专注概览"
        className="surface-card p-5 md:order-1"
      >
        <p className="text-xs font-medium text-text-muted">周期专注</p>
        <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
          <div className="flex items-baseline gap-2.5">
            <span className="tabular-digits text-3xl font-semibold leading-none tracking-tight text-text">
              {formatCompactDuration(stats.totalFocusSec)}
            </span>
            <span className="tabular-digits text-xs font-medium text-text-muted">
              {stats.sessionCount} 次专注
            </span>
          </div>

          {stats.totalOvertimeSec > 0 && (
            <span className="tabular-digits inline-flex items-center gap-1 rounded-full bg-flow-subtle px-2.5 py-1 text-xs font-medium text-flow-fg md:rounded-[6px]">
              <Sparkles className="h-3 w-3 shrink-0" strokeWidth={2} />
              <span>含心流 +{formatCompactDuration(stats.totalOvertimeSec)}</span>
            </span>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border pt-3.5 text-xs">
          <div className="flex items-baseline gap-1.5">
            <span className="text-text-muted">日均</span>
            <span className="tabular-digits font-semibold text-text-secondary">
              {formatCompactDuration(dailyAvgSec)}
            </span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-text-muted">活跃天数</span>
            <span className="tabular-digits font-semibold text-text-secondary">
              {stats.activeDaysInRange} 天
            </span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-text-muted">心流占比</span>
            <span
              className={`tabular-digits font-semibold ${
                stats.totalOvertimeSec > 0
                  ? "text-flow-fg"
                  : "text-text-secondary"
              }`}
            >
              {overtimeShare}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
