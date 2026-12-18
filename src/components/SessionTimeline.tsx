import { motion } from "motion/react";
import { Sparkles, Trash2 } from "lucide-react";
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
  onRequestDelete: (session: FocusSession) => void;
}

export function SessionTimeline({
  sessions,
  loading,
  onRequestDelete,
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
            {group.sessions.map((session) => (
              <li
                key={session.id}
                className="surface-card flex items-center justify-between gap-3 px-4 py-3.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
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
                        无标签
                      </span>
                    )}

                    {session.overtimeSec > 0 && (
                      <span className="tabular-digits inline-flex shrink-0 items-center gap-1 rounded-full bg-flow-subtle px-2 py-0.5 text-xs font-medium text-flow-fg">
                        <Sparkles className="h-3 w-3" strokeWidth={2} />
                        <span>+{formatCompactDuration(session.overtimeSec)}</span>
                      </span>
                    )}

                    {session.status === "early_ended" && (
                      <span className="shrink-0 text-xs text-text-muted">
                        提前结束
                      </span>
                    )}
                  </div>

                  <p className="tabular-digits mt-1.5 text-xs text-text-muted">
                    {formatTimeRange(session.startedAtMs, session.endedAtMs)} · 目标{" "}
                    {Math.round(session.plannedSec / 60)}m
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="tabular-digits text-base font-semibold text-text">
                    {formatCompactDuration(session.actualFocusSec)}
                  </span>

                  <motion.button
                    type="button"
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap();
                      onRequestDelete(session);
                    }}
                    aria-label="删除这条专注记录"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-muted transition-colors duration-150 hover:bg-danger-subtle hover:text-danger-fg"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                  </motion.button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
