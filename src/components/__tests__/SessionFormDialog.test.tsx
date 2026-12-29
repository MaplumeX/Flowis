import { useLayoutEffect } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  SessionFormDialog,
  type SessionFormDialogProps,
} from "../SessionFormDialog";
import type { FocusSession, InterruptReason, Tag } from "../../types/focus";

const TAGS: Tag[] = [
  {
    id: "t-active",
    name: "代码架构",
    colorKey: "slate",
    createdAtMs: 1_000,
    archivedAtMs: null,
    sortOrder: 0,
  },
  {
    id: "t-archived",
    name: "旧专项",
    colorKey: "plum",
    createdAtMs: 2_000,
    archivedAtMs: 3_000,
    sortOrder: 1,
  },
];

describe("SessionFormDialog", () => {
  it("supports creating manual sessions with trimmed notes and enforcing 200-char limit", async () => {
    const fixedNow = new Date(2026, 11, 19, 14, 0, 0).getTime();
    const onCreate = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <SessionFormDialog
        mode="create"
        open
        tags={TAGS}
        defaultDurationMin={25}
        now={() => fixedNow}
        onCreate={onCreate}
        onClose={onClose}
      />
    );

    const noteInput = screen.getByLabelText("备注");
    fireEvent.change(noteInput, { target: { value: "a".repeat(201) } });
    fireEvent.click(screen.getByRole("button", { name: "保存记录" }));
    expect(screen.getByRole("alert")).toHaveTextContent("200");
    expect(onCreate).not.toHaveBeenCalled();

    fireEvent.change(noteInput, { target: { value: "  完成模块拆分  " } });
    fireEvent.click(screen.getByRole("button", { name: "保存记录" }));
    await waitFor(() => {
      expect(onCreate).toHaveBeenCalledWith(
        fixedNow - 25 * 60_000,
        25,
        null,
        "完成模块拆分"
      );
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("preserves archived matter and >120m overtime when editing only note, and warns when duration changes", async () => {
    const startMs = new Date(2026, 11, 19, 9, 0, 0).getTime();
    const fixedNow = startMs + 300 * 60_000;
    const overtimeSession: FocusSession = {
      id: "sess-ot",
      tagId: "t-archived",
      tagName: "旧专项",
      tagColorKey: "plum",
      startedAtMs: startMs,
      endedAtMs: startMs + 135 * 60_000,
      plannedSec: 120 * 60,
      actualFocusSec: 135 * 60,
      overtimeSec: 15 * 60,
      pausedSec: 120,
      status: "overtime",
      note: "初稿",
      interruptReasonId: null,
      interruptReasonName: null,
    };

    const onUpdate = vi.fn().mockResolvedValue(undefined);
    const onRequestDelete = vi.fn();
    const onClose = vi.fn();

    const { rerender } = render(
      <SessionFormDialog
        mode="edit"
        open
        session={overtimeSession}
        tags={TAGS}
        now={() => fixedNow}
        onUpdate={onUpdate}
        onRequestDelete={onRequestDelete}
        onClose={onClose}
      />
    );

    // Archived matter chip preserved and read-only overtime/pause badges shown
    expect(screen.getByRole("button", { name: "旧专项" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByText("心流 +15m")).toBeInTheDocument();
    expect(screen.getByText("暂停 2m")).toBeInTheDocument();

    // Edit note only -> neither newStartedAtMs nor newDurationMin sent
    fireEvent.change(screen.getByLabelText("备注"), {
      target: { value: "定稿并提交评审" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledWith({
        sessionId: "sess-ot",
        tagId: "t-archived",
        note: "定稿并提交评审",
        newStartedAtMs: null,
        newDurationMin: null,
        interruptReasonId: null,
      });
    });

    // Reopen and explicitly edit duration -> warning shown and newDurationMin sent
    onUpdate.mockClear();
    rerender(
      <SessionFormDialog
        mode="edit"
        open={false}
        session={overtimeSession}
        tags={TAGS}
        now={() => fixedNow}
        onUpdate={onUpdate}
        onRequestDelete={onRequestDelete}
        onClose={onClose}
      />
    );
    rerender(
      <SessionFormDialog
        mode="edit"
        open
        session={overtimeSession}
        tags={TAGS}
        now={() => fixedNow}
        onUpdate={onUpdate}
        onRequestDelete={onRequestDelete}
        onClose={onClose}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "45m" }));
    expect(
      screen.getByText("修改时长后将按新时长重新记录，原有心流与暂停数据会被清除。")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledWith({
        sessionId: "sess-ot",
        tagId: "t-archived",
        note: "初稿",
        newStartedAtMs: null,
        newDurationMin: 45,
        interruptReasonId: null,
      });
    });

    // Demoted delete button delegates cleanly
    fireEvent.click(screen.getByRole("button", { name: "删除" }));
    expect(onRequestDelete).toHaveBeenCalledWith(overtimeSession);
  });

  it("shows read-only 正计时 badge and tailored warning when editing duration on a count-up session", async () => {
    const startMs = new Date(2026, 11, 19, 9, 0, 0).getTime();
    const fixedNow = startMs + 120 * 60_000;
    const countUpSession: FocusSession = {
      id: "sess-cu",
      tagId: null,
      tagName: null,
      tagColorKey: null,
      startedAtMs: startMs,
      endedAtMs: startMs + 37 * 60_000,
      plannedSec: 0,
      actualFocusSec: 37 * 60,
      overtimeSec: 0,
      pausedSec: 0,
      status: "completed",
      note: "自由探索",
      interruptReasonId: null,
      interruptReasonName: null,
    };

    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(
      <SessionFormDialog
        mode="edit"
        open
        session={countUpSession}
        tags={TAGS}
        now={() => fixedNow}
        onUpdate={onUpdate}
        onRequestDelete={vi.fn()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText("正计时")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "45m" }));
    expect(screen.getByText("修改时长后将转为固定时长记录。")).toBeInTheDocument();
  });

  it("edits interrupt reason on early_ended sessions and clears with warning on duration change", async () => {
    const startMs = new Date(2026, 11, 19, 9, 0, 0).getTime();
    const fixedNow = startMs + 120 * 60_000;
    const earlySession: FocusSession = {
      id: "sess-ee",
      tagId: null,
      tagName: null,
      tagColorKey: null,
      startedAtMs: startMs,
      endedAtMs: startMs + 10 * 60_000,
      plannedSec: 25 * 60,
      actualFocusSec: 10 * 60,
      overtimeSec: 0,
      pausedSec: 0,
      status: "early_ended",
      note: null,
      interruptReasonId: "r-arch",
      interruptReasonName: "旧原因",
    };

    const onUpdate = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <SessionFormDialog
        mode="edit"
        open
        session={earlySession}
        tags={TAGS}
        interruptReasons={[
          {
            id: "r1",
            name: "临时会议",
            createdAtMs: 1000,
            archivedAtMs: null,
            sortOrder: 0,
          },
          {
            id: "r-arch",
            name: "旧原因",
            createdAtMs: 900,
            archivedAtMs: 2000,
            sortOrder: 1,
          },
        ]}
        now={() => fixedNow}
        onUpdate={onUpdate}
        onRequestDelete={vi.fn()}
        onClose={vi.fn()}
      />
    );

    // Read-only status bar renders warm-amber early-ended badge with actual/planned ratio
    const earlyStatusBadge = screen.getByText("提前结束 · 10m / 25m").closest("span[class*='bg-early-subtle']");
    expect(earlyStatusBadge).not.toBeNull();
    expect(earlyStatusBadge?.className).toContain("text-early-fg");

    // Archived current reason stays visible & selected
    expect(screen.getByRole("button", { name: "旧原因" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    fireEvent.click(screen.getByRole("button", { name: "临时会议" }));
    fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: "sess-ee",
          interruptReasonId: "r1",
        })
      );
    });

    // Re-open and change duration -> clears reason with warning
    rerender(
      <SessionFormDialog
        mode="edit"
        open
        session={earlySession}
        tags={TAGS}
        interruptReasons={[
          {
            id: "r-arch",
            name: "旧原因",
            createdAtMs: 900,
            archivedAtMs: 2000,
            sortOrder: 1,
          },
        ]}
        now={() => fixedNow}
        onUpdate={onUpdate}
        onRequestDelete={vi.fn()}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "25m" }));
    expect(
      screen.getByText("修改时长后将按新时长重新记录，原有早退原因会被清除。")
    ).toBeInTheDocument();
  });

  it("synchronizes form fields before paint when opening a different session so previous record data never flashes", () => {
    const startA = new Date(2026, 11, 19, 9, 0, 0).getTime();
    const startB = new Date(2026, 11, 19, 14, 30, 0).getTime();
    const fixedNow = new Date(2026, 11, 19, 18, 0, 0).getTime();

    const sessionA: FocusSession = {
      id: "sess-a",
      tagId: "t-active",
      tagName: "代码架构",
      tagColorKey: "slate",
      startedAtMs: startA,
      endedAtMs: startA + 25 * 60_000,
      plannedSec: 25 * 60,
      actualFocusSec: 25 * 60,
      overtimeSec: 0,
      pausedSec: 0,
      status: "completed",
      note: "第一条记录备注",
      interruptReasonId: null,
      interruptReasonName: null,
    };

    const sessionB: FocusSession = {
      id: "sess-b",
      tagId: null,
      tagName: null,
      tagColorKey: null,
      startedAtMs: startB,
      endedAtMs: startB + 45 * 60_000,
      plannedSec: 45 * 60,
      actualFocusSec: 45 * 60,
      overtimeSec: 0,
      pausedSec: 0,
      status: "completed",
      note: "第二条记录备注",
      interruptReasonId: null,
      interruptReasonName: null,
    };

    const committedSnapshots: Array<{
      duration: string;
      time: string;
      note: string;
    }> = [];

    function ObservedDialog(
      props: SessionFormDialogProps & { recordSnapshots: boolean }
    ) {
      const { recordSnapshots, ...dialogProps } = props;
      useLayoutEffect(() => {
        if (!recordSnapshots) return;
        const durationEl = screen.queryByLabelText(
          "专注时长（分钟）"
        ) as HTMLInputElement | null;
        const timeEl = screen.queryByLabelText(
          "开始时间"
        ) as HTMLButtonElement | null;
        const noteEl = screen.queryByLabelText(
          "备注"
        ) as HTMLTextAreaElement | null;
        if (durationEl && timeEl && noteEl) {
          committedSnapshots.push({
            duration: durationEl.value,
            time: timeEl.getAttribute("data-value") ?? "",
            note: noteEl.value,
          });
        }
      });
      return <SessionFormDialog {...dialogProps} />;
    }

    const baseProps = {
      mode: "edit" as const,
      tags: TAGS,
      now: () => fixedNow,
      onUpdate: vi.fn().mockResolvedValue(undefined),
      onRequestDelete: vi.fn(),
      onClose: vi.fn(),
    };

    const { rerender } = render(
      <ObservedDialog
        {...baseProps}
        open
        session={sessionA}
        recordSnapshots={false}
      />
    );

    expect(screen.getByLabelText("备注")).toHaveValue("第一条记录备注");
    expect(screen.getByLabelText("专注时长（分钟）")).toHaveValue("25");

    // Close dialog (keeps SessionFormDialog mounted just like HistoryView)
    rerender(
      <ObservedDialog
        {...baseProps}
        open={false}
        session={null}
        recordSnapshots={false}
      />
    );

    // Open session B and assert the very first committed DOM frame already shows B, never A
    rerender(
      <ObservedDialog
        {...baseProps}
        open
        session={sessionB}
        recordSnapshots
      />
    );

    expect(committedSnapshots.length).toBeGreaterThan(0);
    for (const snap of committedSnapshots) {
      expect(snap).toEqual({
        duration: "45",
        time: "14:30",
        note: "第二条记录备注",
      });
    }
  });

  it("shows interrupt reason section and inline creation when editing an early_ended session with 0 reasons", async () => {
    const startMs = new Date(2026, 11, 19, 9, 0, 0).getTime();
    const fixedNow = startMs + 120 * 60_000;
    const earlySession: FocusSession = {
      id: "sess-ee-empty",
      tagId: null,
      tagName: null,
      tagColorKey: null,
      startedAtMs: startMs,
      endedAtMs: startMs + 10 * 60_000,
      plannedSec: 25 * 60,
      actualFocusSec: 10 * 60,
      overtimeSec: 0,
      pausedSec: 0,
      status: "early_ended",
      note: null,
      interruptReasonId: null,
      interruptReasonName: null,
    };

    const created: InterruptReason = {
      id: "r-new",
      name: "临时电话",
      createdAtMs: 5000,
      archivedAtMs: null,
      sortOrder: 0,
    };
    const onCreateInterruptReason = vi
      .fn()
      .mockRejectedValueOnce(new Error("该早退原因已存在"))
      .mockResolvedValueOnce(created);
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <SessionFormDialog
        mode="edit"
        open
        session={earlySession}
        tags={TAGS}
        interruptReasons={[]}
        onCreateInterruptReason={onCreateInterruptReason}
        now={() => fixedNow}
        onUpdate={onUpdate}
        onRequestDelete={vi.fn()}
        onClose={onClose}
      />
    );

    // Section is visible even with 0 existing reasons
    expect(screen.getByText("提前结束原因")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "未选择" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    // Open inline creator and press Escape -> closes only inline box, not dialog
    fireEvent.click(screen.getByRole("button", { name: "新增原因" }));
    const addInput = screen.getByLabelText("新早退原因名称");
    fireEvent.keyDown(addInput, { key: "Escape" });
    expect(screen.queryByLabelText("新早退原因名称")).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    // Reopen, test error display, then succeed via Enter without submitting parent form
    fireEvent.click(screen.getByRole("button", { name: "新增原因" }));
    const retryInput = screen.getByLabelText("新早退原因名称");
    fireEvent.change(retryInput, { target: { value: "临时电话" } });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "该早退原因已存在"
    );
    expect(onUpdate).not.toHaveBeenCalled();

    fireEvent.keyDown(retryInput, { key: "Enter" });
    await waitFor(() => {
      expect(onCreateInterruptReason).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("button", { name: "临时电话" })).toHaveAttribute(
        "aria-pressed",
        "true"
      );
    });
    expect(onUpdate).not.toHaveBeenCalled();

    // Save session with the newly created and auto-selected reason
    fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: "sess-ee-empty",
          interruptReasonId: "r-new",
        })
      );
    });
  });

  it("hides inline reason creation when 12 active reasons cap is reached in edit mode", () => {
    const startMs = new Date(2026, 11, 19, 9, 0, 0).getTime();
    const fixedNow = startMs + 120 * 60_000;
    const earlySession: FocusSession = {
      id: "sess-ee-cap",
      tagId: null,
      tagName: null,
      tagColorKey: null,
      startedAtMs: startMs,
      endedAtMs: startMs + 10 * 60_000,
      plannedSec: 25 * 60,
      actualFocusSec: 10 * 60,
      overtimeSec: 0,
      pausedSec: 0,
      status: "early_ended",
      note: null,
      interruptReasonId: null,
      interruptReasonName: null,
    };
    const fullReasons: InterruptReason[] = Array.from({ length: 12 }, (_, i) => ({
      id: `r-${i}`,
      name: `原因${i + 1}`,
      createdAtMs: 1000 + i,
      archivedAtMs: null,
      sortOrder: i,
    }));

    render(
      <SessionFormDialog
        mode="edit"
        open
        session={earlySession}
        tags={TAGS}
        interruptReasons={fullReasons}
        onCreateInterruptReason={vi.fn()}
        now={() => fixedNow}
        onUpdate={vi.fn()}
        onRequestDelete={vi.fn()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText("已达 12 个上限")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "新增原因" })
    ).not.toBeInTheDocument();
  });
});
