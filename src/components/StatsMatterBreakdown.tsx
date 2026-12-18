import { motion } from "motion/react";
import { Archive, ChevronRight } from "lucide-react";
import { formatCompactDuration } from "../lib/format";
import { SNAPPY_TAP } from "../lib/motion";
import { formatPercent } from "../lib/stats";
import { TAG_COLOR_VAR, type TagStatItem } from "../types/focus";

interface StatsMatterBreakdownProps {
  items: TagStatItem[];
  totalFocusSec: number;
  loading: boolean;
  onSelectTag: (tagId: string) => void;
}

export function StatsMatterBreakdown({
  items,
  totalFocusSec,
  loading,
  onSelectTag,
}: StatsMatterBreakdownProps) {
  if (loading) {
    return (
      <section className="surface-card p-5" aria-busy="true" aria-label="加载事项分布">
        <div className="h-4 w-24 animate-pulse rounded-md bg-surface-sunken" />
        <div className="mt-4 flex flex-col gap-4">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="flex flex-col gap-2">
              <div className="h-4 w-full animate-pulse rounded-md bg-surface-sunken" />
              <div className="h-2 w-full animate-pulse rounded-full bg-surface-sunken" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section aria-label="事项分布" className="surface-card p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-text">事项分布</h2>
        <span className="text-xs text-text-muted">点击查看记录</span>
      </div>

      <div className="mt-3 flex flex-col gap-1">
        {items.map((item) => {
          const share =
            totalFocusSec > 0
              ? Math.max(0, Math.min(100, (item.totalFocusSec / totalFocusSec) * 100))
              : 0;
          const pctLabel = formatPercent(item.totalFocusSec, totalFocusSec);
          const colorVar = TAG_COLOR_VAR[item.colorKey] ?? TAG_COLOR_VAR.stone;

          return (
            <motion.button
              key={item.tagId}
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={() => onSelectTag(item.tagId)}
              aria-label={`查看「${item.name}」的专注记录`}
              className="group -mx-2 flex min-h-[52px] flex-col justify-center gap-2 rounded-md px-2 py-2.5 text-left transition-colors duration-150 hover:bg-surface-sunken/70"
            >
              <div className="flex w-full items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: colorVar }}
                    aria-hidden="true"
                  />
                  <span
                    className="truncate text-sm font-medium text-text"
                    title={item.name}
                  >
                    {item.name}
                  </span>
                  {item.archived && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] font-medium text-text-muted">
                      <Archive className="h-2.5 w-2.5" strokeWidth={2} aria-hidden="true" />
                      已归档
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="tabular-digits text-sm font-semibold text-text">
                    {formatCompactDuration(item.totalFocusSec)}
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

              {/* Thin decorative bar only; text stays on high-contrast card surface */}
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface-sunken">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${share}%`,
                    backgroundColor: colorVar,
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
