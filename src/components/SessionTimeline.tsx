import { motion } from "motion/react";
import { AlertCircle, Sparkles, TimerOff } from "lucide-react";
import {
  formatCompactDuration,
  formatTimeRange,
  groupSessionsByDate,
} from "../lib/format";
import { hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import { TAG_COLOR_VAR, type FocusSession } from "../types/focus";

interface SessionTimelineProps {
  sessions: FocusSession[];
  loading: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  loadMoreError?: string | null;
  onSelectSession: (session: FocusSession) => void;
  onLoadMore?: () => void;
}

// Borderless vertical editorial timeline: removes per-day and per-session card shells in favor
// of a continuous 1px graphite spine, matter-encoded nodes, and structured early-ended warm-amber badges.
// See ADR 2026-12-21-history-daily-ledger-redesign, ADR 2026-12-21-early-ended-visual-semantics,
// and ADR 2026-12-19-focus-record-management.
export function SessionTimeline({
  sessions,
  loading,
  hasMore = false,
  loadingMore = false,
  loadMoreError = null,
  onSelectSession,
  onLoadMore,
}: SessionTimelineProps) {
  if (loading) {
    return (
      <div
        className="flex flex-col gap-7 pt-1"
        aria-busy="true"
        aria-label="加载专注流水"
      >
        {[0, 1].map((groupIdx) => (
          <div key={groupIdx}>
            <div className="mb-3 flex items-baseline justify-between">
              <div className="h-3.5 w-24 animate-pulse rounded-md bg-accent-subtle" />
              <div className="h-3.5 w-14 animate-pulse rounded-md bg-accent-subtle" />
            </div>
            <div className="flex flex-col gap-4 pl-6 md:pl-[124px]">
              {[0, 1].map((rowIdx) => (
                <div
                  key={rowIdx}
                  className="flex items-start justify-between gap-4 py-1"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="h-4 w-28 animate-pulse rounded-md bg-accent-subtle" />
                    <div className="h-3 w-44 animate-pulse rounded-md bg-accent-subtle" />
                  </div>
                  <div className="h-4 w-10 shrink-0 animate-pulse rounded-md bg-accent-subtle" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  const groups = groupSessionsByDate(sessions);

  return (
    <div className="flex flex-col gap-7 pt-1">
      {groups.map((group) => (
        <section key={group.dateKey} aria-label={`${group.label}的专注记录`}>
          <div className="mb-2.5 flex items-baseline justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <h2 className="text-[13px] font-semibold tracking-tight text-text">
                {group.label}
              </h2>
              <span className="tabular-digits text-xs font-medium text-text-muted">
                {group.sessions.length} 次
              </span>
            </div>
            <div className="tabular-digits flex items-baseline gap-2.5 text-xs font-medium text-text-muted">
              {group.totalOvertimeSec > 0 && (
                <span className="inline-flex items-center gap-0.5 text-flow-fg">
                  <Sparkles
                    className="h-3 w-3 shrink-0"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <span>+{formatCompactDuration(group.totalOvertimeSec)}</span>
                </span>
              )}
              <span>共 {formatCompactDuration(group.totalSec)}</span>
            </div>
          </div>

          <ol className="m-0 list-none p-0">
            {group.sessions.map((session, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === group.sessions.length - 1;
              const hasMultiple = group.sessions.length > 1;
              const hasNote = Boolean(session.note);

              const isEarlyEnded = session.status === "early_ended";
              const isCountUp = !isEarlyEnded && session.plannedSec === 0;
              const earlyFullLabel = session.interruptReasonName
                ? `提前结束 · ${session.interruptReasonName}`
                : "提前结束";
              const earlyBadgeLabel = session.interruptReasonName ?? "提前结束";
              const showPlannedRatio = isEarlyEnded && session.plannedSec > 0;

              const timeRangeText = formatTimeRange(
                session.startedAtMs,
                session.endedAtMs
              );

              const labelParts = [
                session.tagName ?? "无事项",
                timeRangeText,
                showPlannedRatio
                  ? `${formatCompactDuration(session.actualFocusSec)} / ${formatCompactDuration(session.plannedSec)}`
                  : formatCompactDuration(session.actualFocusSec),
                isEarlyEnded ? earlyFullLabel : isCountUp ? "正计时" : null,
                session.note ? `备注：${session.note}` : null,
              ].filter(Boolean);

              return (
                <li key={session.id} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap();
                      onSelectSession(session);
                    }}
                    aria-label={`编辑专注记录：${labelParts.join("，")}`}
                    className="group relative -mx-2 grid w-[calc(100%+16px)] grid-cols-[16px_minmax(0,1fr)_auto] items-start gap-x-3 rounded-[8px] px-2 py-2.5 text-left transition-colors duration-150 hover:bg-accent-subtle/60 active:bg-accent-subtle md:-mx-3 md:w-[calc(100%+24px)] md:grid-cols-[100px_18px_minmax(0,1fr)_auto] md:gap-x-3.5 md:px-3"
                  >
                    {/* Desktop left time column */}
                    <span className="tabular-digits hidden pt-[2px] whitespace-nowrap text-xs font-medium text-text-muted md:col-start-1 md:row-start-1 md:block">
                      {timeRangeText}
                    </span>

                    {/* Vertical timeline spine & matter node (spans note row cleanly) */}
                    <span
                      aria-hidden="true"
                      className={`relative col-start-1 row-start-1 flex h-full justify-center self-stretch md:col-start-2 ${
                        hasNote ? "row-span-2" : ""
                      }`}
                    >
                      {hasMultiple && !isFirst && (
                        <span className="absolute -top-2.5 bottom-[calc(100%-10px)] left-1/2 w-px -translate-x-1/2 bg-border-strong/75" />
                      )}
                      {hasMultiple && !isLast && (
                        <span className="absolute top-[10px] -bottom-2.5 left-1/2 w-px -translate-x-1/2 bg-border-strong/75" />
                      )}
                      {isLast && hasNote && (
                        <span className="absolute top-[12px] bottom-1 left-1/2 w-px -translate-x-1/2 bg-border-strong/55" />
                      )}
                      {session.tagName && session.tagColorKey ? (
                        <span
                          className="relative z-10 mt-[6px] h-[8px] w-[8px] shrink-0 rounded-full ring-[3px] ring-surface transition-colors duration-150 group-hover:ring-accent-subtle"
                          style={{
                            backgroundColor:
                              TAG_COLOR_VAR[session.tagColorKey],
                          }}
                        />
                      ) : (
                        <span className="relative z-10 mt-[6px] h-[8px] w-[8px] shrink-0 rounded-full border-[1.5px] border-text-muted bg-surface ring-[3px] ring-surface transition-colors duration-150 group-hover:ring-accent-subtle" />
                      )}
                    </span>

                    {/* Row 1 content: matter, structured early-ended badge, and mobile time range */}
                    <div className="col-start-2 row-start-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 md:col-start-3">
                      {session.tagName && session.tagColorKey ? (
                        <span
                          title={session.tagName}
                          className="basis-full truncate text-sm font-semibold text-text md:max-w-full md:basis-auto"
                        >
                          {session.tagName}
                        </span>
                      ) : (
                        <span className="basis-full text-sm font-medium text-text-muted md:basis-auto">
                          无事项
                        </span>
                      )}

                      {/* Mobile time range sits cleanly under the matter title alongside any status cue */}
                      <span className="tabular-digits text-xs font-medium text-text-muted md:hidden">
                        {timeRangeText}
                      </span>

                      {isEarlyEnded && (
                        <span
                          title={earlyFullLabel}
                          className="inline-flex max-w-[180px] items-center gap-1 rounded-full border border-early-border bg-early-subtle px-2 py-0.5 text-xs font-medium leading-[1.35] text-early-fg md:max-w-[210px] md:rounded-[6px]"
                        >
                          <TimerOff
                            className="h-3 w-3 shrink-0"
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                          <span className="truncate">{earlyBadgeLabel}</span>
                        </span>
                      )}

                      {isCountUp && (
                        <span className="text-xs font-medium text-text-muted">
                          正计时
                        </span>
                      )}
                    </div>

                    {/* Row 1 right column: compact lime flow + tabular duration (with planned denominator for early exit) */}
                    <div className="tabular-digits col-start-3 row-start-1 flex shrink-0 items-baseline justify-end gap-2 md:col-start-4">
                      {session.overtimeSec > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-xs font-medium text-flow-fg">
                          <Sparkles
                            className="h-3 w-3 shrink-0"
                            strokeWidth={2}
                            aria-hidden="true"
                          />
                          <span>
                            +{formatCompactDuration(session.overtimeSec)}
                          </span>
                        </span>
                      )}
                      {showPlannedRatio ? (
                        <span className="text-right text-sm font-semibold text-text">
                          {formatCompactDuration(session.actualFocusSec)}
                          <span className="ml-1 text-xs font-medium text-text-muted">
                            / {formatCompactDuration(session.plannedSec)}
                          </span>
                        </span>
                      ) : (
                        <span className="min-w-[42px] text-right text-sm font-semibold text-text">
                          {formatCompactDuration(session.actualFocusSec)}
                        </span>
                      )}
                    </div>

                    {/* Row 2 optional note: spans full width right of spine for comfortable CJK measure */}
                    {session.note && (
                      <p
                        title={session.note}
                        className="col-start-2 col-span-2 row-start-2 mt-1 line-clamp-2 text-[13px] leading-[1.6] text-text-secondary md:col-start-3 md:col-span-2"
                      >
                        {session.note}
                      </p>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      ))}

      {/* Pagination Footer */}
      {loadMoreError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-danger-border bg-danger-subtle px-4 py-3 text-xs text-danger-fg md:rounded-[8px]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertCircle
              className="h-4 w-4 shrink-0"
              strokeWidth={2}
              aria-hidden="true"
            />
            <span className="truncate font-medium">{loadMoreError}</span>
          </div>
          {onLoadMore && (
            <motion.button
              type="button"
              whileTap={SNAPPY_TAP}
              onClick={() => {
                hapticTap();
                onLoadMore();
              }}
              className="inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 font-semibold text-danger-fg hover:bg-surface-raised/60 md:min-h-[32px] md:rounded-[6px]"
            >
              重试
            </motion.button>
          )}
        </div>
      ) : hasMore && onLoadMore ? (
        <div className="flex justify-center pt-1">
          <motion.button
            type="button"
            disabled={loadingMore}
            whileTap={SNAPPY_TAP}
            onClick={() => {
              hapticTap();
              onLoadMore();
            }}
            className="inline-flex h-10 items-center justify-center rounded-full border border-border px-5 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-60 md:h-8 md:rounded-[8px] md:px-4"
          >
            {loadingMore ? "加载中…" : "加载更多"}
          </motion.button>
        </div>
      ) : null}
    </div>
  );
}
