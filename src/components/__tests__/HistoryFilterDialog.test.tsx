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
    fireEvent.change(screen.getByLabelText("选择月份"), {
      target: { value: "2026-11" },
    });
    fireEvent.click(screen.getByRole("button", { name: "含心流" }));
    fireEvent.change(screen.getByLabelText("备注关键词"), {
      target: { value: "  复盘  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "应用筛选" }));

    expect(onApply).toHaveBeenCalledWith({
      datePreset: "month",
      monthValue: "2026-11",
      statusFilter: "overtime",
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
          statusFilter: "early_ended",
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
      statusFilter: "all",
      search: "",
    });
  });
});
