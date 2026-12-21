import { motion } from "motion/react";
import { Archive, ChevronRight } from "lucide-react";
import { formatCompactDuration } from "../lib/format";
import { SNAPPY_TAP } from "../lib/motion";
import { formatPercent } from "../lib/stats";
import {
  UNSPECIFIED_INTERRUPT_REASON_ID,
  type InterruptReasonStatItem,
} from "../types/focus";

interface StatsInterruptBreakdownProps {
  items: InterruptReasonStatItem[];
  totalEarlyEndedCount: number;
  onSelectReason: (reasonId: string) => void;
}

export function StatsInterruptBreakdown({
  items,
  totalEarlyEndedCount,
  onSelectReason,
}: StatsInterruptBreakdownProps) {
  if (totalEarlyEndedCount <= 0 || items.length === 0) return null;

  return (
    <section aria-label="早退原因" className="surface-card p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-text">早退原因</h2>
        <span className="tabular-digits text-xs text-text-muted">
          共 {totalEarlyEndedCount} 次
        </span>
      </div>

      <div className="mt-3 flex flex-col gap-1">
        {items.map((item) => {
          const share =
            totalEarlyEndedCount > 0
              ? Math.max(
                  0,
                  Math.min(100, (item.sessionCount / totalEarlyEndedCount) * 100)
                )
              : 0;
          const pctLabel = formatPercent(
            item.sessionCount,
            totalEarlyEndedCount
          );
          const isUnspecified =
            item.reasonId === UNSPECIFIED_INTERRUPT_REASON_ID;

          return (
            <motion.button
              key={item.reasonId}
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={() => onSelectReason(item.reasonId)}
              aria-label={`查看「${item.name}」的早退记录`}
              className="group -mx-2 flex min-h-[52px] flex-col justify-center gap-2 rounded-md px-2 py-2.5 text-left transition-colors duration-150 hover:bg-surface-sunken/70"
            >
              <div className="flex w-full items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`truncate text-sm font-medium ${
                      isUnspecified ? "text-text-secondary" : "text-text"
                    }`}
                    title={item.name}
                  >
                    {item.name}
                  </span>
                  {item.archived && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] font-medium text-text-muted">
                      <Archive
                        className="h-2.5 w-2.5"
                        strokeWidth={2}
                        aria-hidden="true"
                      />
                      已归档
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="tabular-digits text-xs text-text-muted">
                    {formatCompactDuration(item.totalFocusSec)}
                  </span>
                  <span className="tabular-digits text-sm font-semibold text-text">
                    {item.sessionCount} 次
                  </span>
                  <span className="tabular-digits w-9 text-right text-xs font-medium text-text-muted">
                    {pctLabel}
                  </span>
                  <ChevronRight
                    className="h-4 w-4 text-text-muted transition-transform duration-150 group-hover:translate-x-0.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </div>
              </div>

              {/* Named reasons use warm amber --early-mark; unspecified stays muted graphite.
                  See ADR 2026-12-21-early-ended-visual-semantics. */}
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface-sunken">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${share}%`,
                    backgroundColor: isUnspecified
                      ? "var(--text-muted)"
                      : "var(--early-mark)",
                  }}
                />
              </div>
            </motion.button>
          );
        })}
      </div>
    </section>
  );
}
