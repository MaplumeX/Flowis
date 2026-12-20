import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FinishConfirmSheet } from "../FinishConfirmSheet";
import type { InterruptReason } from "../../types/focus";

const REASONS: InterruptReason[] = [
  {
    id: "r1",
    name: "临时会议",
    createdAtMs: 1000,
    archivedAtMs: null,
    sortOrder: 0,
  },
  {
    id: "r-archived",
    name: "旧原因",
    createdAtMs: 900,
    archivedAtMs: 2000,
    sortOrder: 1,
  },
];

describe("FinishConfirmSheet", () => {
  it("hides reason chips and note input in <60s short discard state", () => {
    const onConfirm = vi.fn();
    render(
      <FinishConfirmSheet
        open
        elapsedFocusSec={40}
        busy={false}
        interruptReasons={REASONS}
        onCreateInterruptReason={vi.fn()}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByText("放弃本次专注？")).toBeInTheDocument();
    expect(screen.queryByText("提前结束原因（选填）")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("补充说明（选填）")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "放弃本次" }));
    expect(onConfirm).toHaveBeenCalledWith();
  });

  it("supports optional single-select toggle, non-autofocused note, and inline creation", async () => {
    const created: InterruptReason = {
      id: "r-new",
      name: "接快递",
      createdAtMs: 3000,
      archivedAtMs: null,
      sortOrder: 2,
    };
    const onCreate = vi.fn().mockResolvedValue(created);
    const onConfirm = vi.fn();

    render(
      <FinishConfirmSheet
        open
        elapsedFocusSec={300}
        busy={false}
        interruptReasons={REASONS}
        onCreateInterruptReason={onCreate}
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />
    );

    // Archived reason hidden; note input is NOT auto-focused
    expect(screen.queryByRole("button", { name: "旧原因" })).not.toBeInTheDocument();
    const noteInput = screen.getByLabelText("补充说明（选填）");
    expect(document.activeElement).not.toBe(noteInput);

    // Toggle existing chip on and off
    const meetingChip = screen.getByRole("button", { name: "临时会议" });
    fireEvent.click(meetingChip);
    expect(meetingChip).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(meetingChip);
    expect(meetingChip).toHaveAttribute("aria-pressed", "false");

    // Inline create adds and auto-selects the new reason
    fireEvent.click(screen.getByRole("button", { name: "新增原因" }));
    const addInput = screen.getByLabelText("新早退原因名称");
    fireEvent.change(addInput, { target: { value: "接快递" } });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));

    await waitFor(() => {
      expect(onCreate).toHaveBeenCalledWith("接快递");
    });

    fireEvent.change(noteInput, { target: { value: "  楼下取件  " } });
    fireEvent.click(screen.getByRole("button", { name: "结束并保存" }));
    expect(onConfirm).toHaveBeenCalledWith({
      interruptReasonId: "r-new",
      note: "楼下取件",
    });
  });

  it("hides inline create when 12 active reasons cap is reached", () => {
    const fullReasons: InterruptReason[] = Array.from({ length: 12 }, (_, i) => ({
      id: `r-${i}`,
      name: `原因${i + 1}`,
      createdAtMs: 1000 + i,
      archivedAtMs: null,
      sortOrder: i,
    }));

    render(
      <FinishConfirmSheet
        open
        elapsedFocusSec={300}
        busy={false}
        interruptReasons={fullReasons}
        onCreateInterruptReason={vi.fn()}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByText("已达 12 个上限")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "新增原因" })).not.toBeInTheDocument();
  });
});
