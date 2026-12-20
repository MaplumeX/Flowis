import { motion } from "motion/react";
import { AlertCircle, ChevronRight, Sparkles } from "lucide-react";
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
      <div className="flex flex-col gap-5" aria-busy="true" aria-label="加载专注流水">
        <div className="h-4 w-24 animate-pulse rounded-md bg-surface-sunken" />
        <div className="flex flex-col gap-2.5">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="surface-card flex items-center justify-between px-4 py-3.5"
            >
              <div className="flex flex-col gap-2">
                <div className="h-4 w-28 animate-pulse rounded-md bg-surface-sunken" />
                <div className="h-3.5 w-20 animate-pulse rounded-md bg-surface-sunken" />
              </div>
              <div className="h-5 w-14 animate-pulse rounded-md bg-surface-sunken" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const groups = groupSessionsByDate(sessions);

  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <section key={group.dateKey} aria-label={`${group.label}的专注记录`}>
          <div className="mb-2.5 flex items-baseline justify-between px-1">
            <h2 className="text-xs font-semibold tracking-wide text-text-muted">
              {group.label}
            </h2>
            <span className="tabular-digits text-xs font-medium text-text-muted">
              共 {formatCompactDuration(group.totalSec)}
            </span>
          </div>

          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {group.sessions.map((session) => {
              const labelParts = [
                session.tagName ?? "无事项",
                formatTimeRange(session.startedAtMs, session.endedAtMs),
                formatCompactDuration(session.actualFocusSec),
                session.status === "early_ended" && session.interruptReasonName
                  ? `提前结束：${session.interruptReasonName}`
                  : session.status === "early_ended"
                    ? "提前结束"
                    : null,
                session.note ? `备注：${session.note}` : null,
              ].filter(Boolean);
              return (
                <li key={session.id}>
                  {/* Full-card tap replaces the inline trash icon to prevent accidental deletes
                   * and unlock in-place editing. See ADR 2026-12-19-focus-record-management. */}
                  <motion.button
                    type="button"
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap();
                      onSelectSession(session);
                    }}
                    aria-label={`编辑专注记录：${labelParts.join("，")}`}
                    className="surface-card flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors duration-150 hover:bg-accent-subtle/50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {session.tagName && session.tagColorKey ? (
                          <span
                            title={session.tagName}
                            className="inline-flex max-w-[160px] items-center gap-1.5 rounded-full bg-accent-subtle px-2.5 py-0.5 text-xs font-medium text-text-secondary"
                          >
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: TAG_COLOR_VAR[session.tagColorKey],
                              }}
                              aria-hidden="true"
                            />
                            <span className="truncate">{session.tagName}</span>
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-text-muted">
                            无事项
                          </span>
                        )}

                        {session.overtimeSec > 0 && (
                          <span className="tabular-digits inline-flex shrink-0 items-center gap-1 rounded-full bg-flow-subtle px-2 py-0.5 text-xs font-medium text-flow-fg">
                            <Sparkles className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                            <span>+{formatCompactDuration(session.overtimeSec)}</span>
                          </span>
                        )}

                        {session.status === "early_ended" && (
                          <span
                            title={
                              session.interruptReasonName
                                ? `提前结束 · ${session.interruptReasonName}`
                                : "提前结束"
                            }
                            className="max-w-[180px] shrink-0 truncate text-xs text-text-muted"
                          >
                            {session.interruptReasonName
                              ? `提前结束 · ${session.interruptReasonName}`
                              : "提前结束"}
                          </span>
                        )}
                      </div>

                      <p className="tabular-digits mt-1.5 text-xs text-text-muted">
                        {formatTimeRange(session.startedAtMs, session.endedAtMs)} ·{" "}
                        {session.plannedSec === 0
                          ? "正计时"
                          : `目标 ${Math.round(session.plannedSec / 60)}m`}
                      </p>

                      {session.note && (
                        <p
                          title={session.note}
                          className="mt-1 truncate text-xs leading-relaxed text-text-secondary"
                        >
                          {session.note}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="tabular-digits text-base font-semibold text-text">
                        {formatCompactDuration(session.actualFocusSec)}
                      </span>
                      <ChevronRight
                        className="h-4 w-4 text-text-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </div>
                  </motion.button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {/* Pagination Footer */}
      {loadMoreError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-danger-border bg-danger-subtle px-4 py-3 text-xs text-danger-fg"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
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
              className="inline-flex min-h-[36px] shrink-0 items-center rounded-full px-3 font-semibold text-danger-fg hover:bg-surface-raised/60"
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
            className="inline-flex h-11 items-center justify-center rounded-full border border-border bg-surface-raised px-6 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text disabled:opacity-60"
          >
            {loadingMore ? "加载中…" : "加载更多"}
          </motion.button>
        </div>
      ) : null}
    </div>
  );
}
