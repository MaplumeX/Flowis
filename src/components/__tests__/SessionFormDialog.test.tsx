import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SessionFormDialog } from "../SessionFormDialog";
import type { FocusSession, Tag } from "../../types/focus";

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

    const noteInput = screen.getByLabelText("备注（可选）");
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
    fireEvent.change(screen.getByLabelText("备注（可选）"), {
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
});
