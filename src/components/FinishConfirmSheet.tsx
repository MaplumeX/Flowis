import { useEffect } from "react";
import { formatDurationZh } from "../lib/format";

interface FinishConfirmSheetProps {
  open: boolean;
  elapsedFocusSec: number;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function FinishConfirmSheet({
  open,
  elapsedFocusSec,
  busy,
  onConfirm,
  onCancel,
}: FinishConfirmSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  const isShortDiscard = elapsedFocusSec < 60;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="finish-confirm-title"
    >
      <div
        className="fixed inset-0"
        style={{ backgroundColor: "var(--surface-scrim)" }}
        onClick={onCancel}
        aria-hidden="true"
      />

      <div className="sheet-panel relative z-10 w-full max-w-[440px] rounded-b-none px-6 pt-6 pb-[max(24px,env(safe-area-inset-bottom))] sm:rounded-b-lg">
        <h2
          id="finish-confirm-title"
          className="text-lg font-semibold text-text"
        >
          {isShortDiscard ? "放弃本次专注？" : "提前结束本次专注？"}
        </h2>
        <p className="mt-2 text-sm text-text-secondary">
          {isShortDiscard
            ? `当前仅专注 ${Math.max(1, elapsedFocusSec)} 秒，不足 1 分钟将直接放弃，不会计入历史记录。`
            : `当前已专注 ${formatDurationZh(elapsedFocusSec)}，提前结束仍会为你保存这段记录。`}
        </p>

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-border-strong px-5 text-sm font-medium text-text-secondary transition-colors duration-150 hover:bg-accent-subtle hover:text-text"
          >
            继续专注
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex min-h-[44px] items-center justify-center rounded-full px-5 text-sm font-semibold transition-colors duration-150 disabled:opacity-50 ${
              isShortDiscard
                ? "bg-danger-cta text-danger-cta-fg"
                : "bg-accent text-accent-fg hover:bg-accent-hover"
            }`}
          >
            {isShortDiscard ? "放弃本次" : "结束并保存"}
          </button>
        </div>
      </div>
    </div>
  );
}
