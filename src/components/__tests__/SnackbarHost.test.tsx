import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FocusSession } from "../../types/focus";
import {
  SNACKBAR_ACTION_DURATION_MS,
  SNACKBAR_SHORT_DURATION_MS,
  SnackbarHost,
  resolveActiveSnackbar,
  type SnackbarCandidates,
} from "../SnackbarHost";

function makeSession(overrides: Partial<FocusSession> = {}): FocusSession {
  return {
    id: "sess-1",
    tagId: null,
    tagName: null,
    tagColorKey: null,
    startedAtMs: 1_000,
    endedAtMs: 1_501_000,
    plannedSec: 1500,
    actualFocusSec: 1500,
    overtimeSec: 0,
    pausedSec: 0,
    status: "completed",
    note: null,
    interruptReasonId: null,
    interruptReasonName: null,
    ...overrides,
  };
}

function makeCandidates(
  overrides: Partial<SnackbarCandidates> = {}
): SnackbarCandidates {
  return {
    error: null,
    onReloadError: vi.fn(),
    postFinish: null,
    onAssignPostFinishTag: vi.fn(),
    onDismissPostFinish: vi.fn(),
    updateVersion: null,
    suppressUpdate: false,
    onOpenUpdate: vi.fn(),
    onAutoHideUpdate: vi.fn(),
    onDismissUpdate: vi.fn(),
    ...overrides,
  };
}

describe("SnackbarHost", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("prioritizes error > session_deleted > postFinish > update and suppresses update on about route", () => {
    const all = makeCandidates({
      error: "暂时无法读取本地数据",
      deletedSession: makeSession({ id: "del-1" }),
      onUndoDeleteSession: vi.fn(),
      onDismissDeleteUndo: vi.fn(),
      postFinish: { session: makeSession(), discardedShort: false },
      updateVersion: "0.2.0",
    });
    expect(resolveActiveSnackbar(all)?.kind).toBe("error");

    expect(resolveActiveSnackbar({ ...all, error: null })?.kind).toBe(
      "session_deleted"
    );

    expect(
      resolveActiveSnackbar({ ...all, error: null, deletedSession: null })?.kind
    ).toBe("post_finish");

    expect(
      resolveActiveSnackbar({
        ...all,
        error: null,
        deletedSession: null,
        postFinish: null,
      })?.kind
    ).toBe("update");

    expect(
      resolveActiveSnackbar({
        ...all,
        error: null,
        deletedSession: null,
        postFinish: null,
        suppressUpdate: true,
      })
    ).toBeNull();
  });

  it("auto-dismisses session_deleted after 6s and triggers undo action", () => {
    vi.useFakeTimers();
    const onUndo = vi.fn();
    const onDismiss = vi.fn();

    render(
      <SnackbarHost
        bottomOffset="16px"
        item={{
          kind: "session_deleted",
          id: "session-deleted-1",
          session: makeSession({ actualFocusSec: 1500 }),
          onUndo,
          onDismiss,
        }}
      />
    );

    expect(screen.getByText(/已删除 25m 专注记录/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "撤销" }));
    expect(onUndo).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(SNACKBAR_ACTION_DURATION_MS - 100);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("auto-dismisses discarded_short after 3.5s without close button", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();

    render(
      <SnackbarHost
        bottomOffset="16px"
        item={{
          kind: "discarded_short",
          id: "post-finish-short",
          onDismiss,
        }}
      />
    );

    expect(
      screen.getByText("不足 1 分钟，已直接放弃未记入记录")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(SNACKBAR_SHORT_DURATION_MS - 100);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("auto-dismisses post_finish after 6s, pauses while modal is open, and resumes cleanly", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const onAssignTag = vi.fn();
    const item = {
      kind: "post_finish" as const,
      id: "post-finish-sess-1",
      session: makeSession({ actualFocusSec: 1500, overtimeSec: 120 }),
      onAssignTag,
      onDismiss,
    };

    const { rerender } = render(
      <SnackbarHost bottomOffset="140px" item={item} timerPaused={false} />
    );

    expect(screen.getByText(/已专注 25m/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /关闭|收起/ })).not.toBeInTheDocument();

    const assignBtn = screen.getByRole("button", { name: "补选事项" });
    fireEvent.click(assignBtn);
    expect(onAssignTag).toHaveBeenCalledTimes(1);

    // Advance 4s, then pause while MatterPickerDialog is open
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    rerender(
      <SnackbarHost bottomOffset="140px" item={item} timerPaused={true} />
    );

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    // Resume after closing dialog: gets at least 2.5s before dismissing
    rerender(
      <SnackbarHost bottomOffset="140px" item={item} timerPaused={false} />
    );
    act(() => {
      vi.advanceTimersByTime(2400);
    });
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("keeps error snackbar persistent and exposes reload action", () => {
    vi.useFakeTimers();
    const onAction = vi.fn();

    render(
      <SnackbarHost
        bottomOffset="86px"
        item={{
          kind: "error",
          id: "err-1",
          message: "保存专注记录失败，请重试",
          actionLabel: "重新加载",
          onAction,
        }}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "保存专注记录失败，请重试"
    );

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "重新加载" }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("separates update auto-hide (in-memory) from explicit dismiss (persistent)", () => {
    vi.useFakeTimers();
    const onAutoHide = vi.fn();
    const onDismiss = vi.fn();
    const onOpen = vi.fn();

    const { rerender } = render(
      <SnackbarHost
        bottomOffset="140px"
        item={{
          kind: "update",
          id: "update-0.2.0",
          version: "0.2.0",
          onOpen,
          onAutoHide,
          onDismiss,
        }}
      />
    );

    act(() => {
      vi.advanceTimersByTime(SNACKBAR_ACTION_DURATION_MS);
    });
    expect(onAutoHide).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();

    rerender(
      <SnackbarHost
        bottomOffset="140px"
        item={{
          kind: "update",
          id: "update-0.2.1",
          version: "0.2.1",
          onOpen,
          onAutoHide,
          onDismiss,
        }}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "查看" }));
    expect(onOpen).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "忽略更新提示" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("renders long CJK matter names safely with truncation and full title", () => {
    const longTag = "这是一个非常非常长用于检验截断边界的中文专注事项名称";
    render(
      <SnackbarHost
        bottomOffset="140px"
        item={{
          kind: "post_finish",
          id: "post-finish-long",
          session: makeSession({ tagId: "t1", tagName: longTag }),
          onAssignTag: vi.fn(),
          onDismiss: vi.fn(),
        }}
      />
    );

    const summaryEl = screen.getByText(new RegExp(longTag));
    expect(summaryEl).toHaveClass("truncate");
    expect(summaryEl).toHaveAttribute("title", expect.stringContaining(longTag));
    expect(screen.getByRole("button", { name: "换事项" })).toBeInTheDocument();
  });
});
