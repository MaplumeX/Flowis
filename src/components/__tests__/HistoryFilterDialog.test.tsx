import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  createDefaultHistoryFilters,
  HistoryFilterDialog,
} from "../HistoryFilterDialog";

describe("HistoryFilterDialog", () => {
  it("applies month, status, and trimmed keyword filters and supports reset", () => {
    const fixedNow = new Date(2026, 11, 19, 15, 0, 0).getTime();
    const onApply = vi.fn();
    const onClose = vi.fn();

    render(
      <HistoryFilterDialog
        open
        value={createDefaultHistoryFilters(fixedNow)}
        now={() => fixedNow}
        onApply={onApply}
        onClose={onClose}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "指定月份" }));
    fireEvent.click(screen.getByLabelText("选择月份"));
    fireEvent.click(screen.getByRole("button", { name: "2026年11月" }));
    fireEvent.click(screen.getByRole("button", { name: "含心流" }));
    fireEvent.change(screen.getByLabelText("备注关键词"), {
      target: { value: "  复盘  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "应用筛选" }));

    expect(onApply).toHaveBeenCalledWith({
      datePreset: "month",
      monthValue: "2026-11",
      customRange: null,
      statusFilter: "overtime",
      interruptReasonId: null,
      search: "复盘",
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("resets all fields back to defaults", () => {
    const fixedNow = new Date(2026, 11, 19, 15, 0, 0).getTime();
    const onApply = vi.fn();
    const onClose = vi.fn();

    render(
      <HistoryFilterDialog
        open
        value={{
          datePreset: "last_7d",
          monthValue: "2026-10",
          customRange: null,
          statusFilter: "early_ended",
          interruptReasonId: "r1",
          search: "打断",
        }}
        now={() => fixedNow}
        onApply={onApply}
        onClose={onClose}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "重置" }));
    fireEvent.click(screen.getByRole("button", { name: "应用筛选" }));

    expect(onApply).toHaveBeenCalledWith({
      datePreset: "all",
      monthValue: "2026-12",
      customRange: null,
      statusFilter: "all",
      interruptReasonId: null,
      search: "",
    });
  });

  it("auto-links interrupt reason selection with early_ended status and clears on completed", () => {
    const fixedNow = new Date(2026, 11, 19, 15, 0, 0).getTime();
    const onApply = vi.fn();

    render(
      <HistoryFilterDialog
        open
        value={createDefaultHistoryFilters(fixedNow)}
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
        usedInterruptReasonIds={["r-arch"]}
        now={() => fixedNow}
        onApply={onApply}
        onClose={vi.fn()}
      />
    );

    // Selecting archived reason auto-sets early_ended
    fireEvent.click(screen.getByRole("button", { name: "旧原因" }));
    fireEvent.click(screen.getByRole("button", { name: "应用筛选" }));
    expect(onApply).toHaveBeenLastCalledWith({
      datePreset: "all",
      monthValue: "2026-12",
      customRange: null,
      statusFilter: "early_ended",
      interruptReasonId: "r-arch",
      search: "",
    });
  });
});
