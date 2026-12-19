import { useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import { AlertCircle, Laptop, Smartphone } from "lucide-react";
import { hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import type { FocusBridge } from "../lib/tauriBridge";
import type { AuthDeviceSession } from "../types/account";
import { CenterDialog } from "./CenterDialog";

interface AccountSessionsDialogProps {
  open: boolean;
  bridge: FocusBridge;
  onListSessions: () => Promise<AuthDeviceSession[]>;
  onRevokeSession: (sessionId: string) => Promise<void>;
  onClose: () => void;
}

function formatLastUsed(tsMs: number): string {
  const diffMin = Math.floor((Date.now() - tsMs) / 60_000);
  if (diffMin < 1) return "刚刚活跃";
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay} 天前`;
  const d = new Date(tsMs);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function AccountSessionsDialog({
  open,
  bridge,
  onListSessions,
  onRevokeSession,
  onClose,
}: AccountSessionsDialogProps) {
  const [sessions, setSessions] = useState<AuthDeviceSession[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await onListSessions();
      setSessions(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取已登录设备失败");
    } finally {
      setLoading(false);
    }
  }, [onListSessions]);

  useEffect(() => {
    if (open) {
      void loadSessions();
    }
  }, [open, loadSessions]);

  const handleRevoke = async (id: string) => {
    if (revokingId) return;
    hapticTap(bridge);
    setRevokingId(id);
    setError(null);
    try {
      await onRevokeSession(id);
      setSessions((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "下线设备失败，请重试");
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <CenterDialog
      open={open}
      onClose={onClose}
      title="已登录设备"
      subtitle="下线后该设备需要重新登录才能继续同步"
      footer={
        <div className="flex justify-end">
          <motion.button
            type="button"
            whileTap={SNAPPY_TAP}
            onClick={() => {
              hapticTap(bridge);
              onClose();
            }}
            className="inline-flex min-h-[42px] items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-opacity duration-150 hover:opacity-90"
          >
            完成
          </motion.button>
        </div>
      }
    >
      <div className="flex flex-col gap-2.5 py-1">
        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-md border border-danger-border bg-danger-subtle px-3 py-2.5 text-xs text-danger-fg"
          >
            <div className="flex min-w-0 items-center gap-2">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadSessions()}
              className="shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold hover:bg-surface-raised/60"
            >
              重试
            </button>
          </div>
        )}

        {loading ? (
          <div className="flex flex-col gap-2" aria-busy="true" aria-label="加载设备列表">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="h-16 w-full animate-pulse rounded-md bg-surface-sunken"
              />
            ))}
          </div>
        ) : sessions.length === 0 && !error ? (
          <p className="py-6 text-center text-xs text-text-muted">暂无活跃登录设备</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border rounded-md bg-surface-sunken px-3">
            {sessions.map((item) => {
              const isMobile = /android|phone|ios/i.test(item.deviceName);
              const Icon = isMobile ? Smartphone : Laptop;
              return (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-raised text-text-secondary">
                      <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-sm font-medium text-text">
                          {item.deviceName}
                        </p>
                        {item.isCurrent && (
                          <span className="shrink-0 rounded-full bg-surface-raised px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                            当前设备
                          </span>
                        )}
                      </div>
                      <p className="tabular-digits mt-0.5 text-xs text-text-muted">
                        {formatLastUsed(item.lastUsedAtMs)}
                      </p>
                    </div>
                  </div>
                  {!item.isCurrent && (
                    <motion.button
                      type="button"
                      whileTap={SNAPPY_TAP}
                      disabled={revokingId === item.id}
                      onClick={() => void handleRevoke(item.id)}
                      className="inline-flex min-h-[34px] shrink-0 items-center rounded-full px-3 text-xs font-medium text-danger-fg transition-colors duration-150 hover:bg-danger-subtle disabled:opacity-50"
                    >
                      {revokingId === item.id ? "处理中…" : "下线"}
                    </motion.button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </CenterDialog>
  );
}
