import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BackfillSessionDialog } from "../BackfillSessionDialog";
import type { Tag } from "../../types/focus";

const SAMPLE_TAGS: Tag[] = [
  {
    id: "t-active",
    name: "深度阅读",
    colorKey: "sage",
    createdAtMs: 1_000,
    archivedAtMs: null,
    sortOrder: 0,
  },
  {
    id: "t-archived",
    name: "已归档事项",
    colorKey: "stone",
    createdAtMs: 2_000,
    archivedAtMs: 3_000,
    sortOrder: 1,
  },
];

describe("BackfillSessionDialog", () => {
  it("rolls default start date across midnight, hides archived matters, and submits valid data", async () => {
    const afterMidnight = new Date(2026, 11, 19, 0, 10, 0).getTime();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <BackfillSessionDialog
        open
        tags={SAMPLE_TAGS}
        defaultDurationMin={25}
        quickDurationsMin={[15, 25, 45]}
        now={() => afterMidnight}
        onSubmit={onSubmit}
        onClose={onClose}
      />
    );

    expect(screen.getByLabelText("日期")).toHaveAttribute("data-value", "2026-12-18");
    expect(screen.getByLabelText("开始时间")).toHaveAttribute("data-value", "23:45");
    expect(screen.getByLabelText("专注时长（分钟）")).toHaveValue("25");
    expect(screen.getByText("将记录 23:45 – 次日 00:10（25 分钟）")).toBeInTheDocument();

    // Archived matter is excluded from selection chips
    expect(screen.getByRole("button", { name: "深度阅读" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "已归档事项" })).not.toBeInTheDocument();

    // Switch duration via quick chip and select matter
    fireEvent.click(screen.getByRole("button", { name: "15m" }));
    expect(screen.getByText("将记录 23:45 – 次日 00:00（15 分钟）")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "深度阅读" }));
    fireEvent.click(screen.getByRole("button", { name: "保存记录" }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        new Date(2026, 11, 18, 23, 45, 0).getTime(),
        15,
        "t-active",
        null
      );
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("validates duration bounds, future end time, and surfaces submit errors without closing", async () => {
    const fixedNow = new Date(2026, 11, 19, 14, 0, 0).getTime();
    const onSubmit = vi
      .fn()
      .mockRejectedValue(new Error("该时间段与已有专注记录重叠，请调整开始时间或时长"));
    const onClose = vi.fn();

    render(
      <BackfillSessionDialog
        open
        tags={SAMPLE_TAGS}
        defaultDurationMin={30}
        now={() => fixedNow}
        onSubmit={onSubmit}
        onClose={onClose}
      />
    );

    // Out-of-range duration
    fireEvent.change(screen.getByLabelText("专注时长（分钟）"), {
      target: { value: "121" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存记录" }));
    expect(screen.getByRole("alert")).toHaveTextContent("1–120");
    expect(onSubmit).not.toHaveBeenCalled();

    // Future end time
    fireEvent.change(screen.getByLabelText("专注时长（分钟）"), {
      target: { value: "30" },
    });
    fireEvent.click(screen.getByLabelText("开始时间"));
    fireEvent.click(screen.getByRole("button", { name: "13时" }));
    fireEvent.click(screen.getByRole("button", { name: "45分" }));
    fireEvent.click(screen.getByRole("button", { name: "确定" }));
    fireEvent.click(screen.getByRole("button", { name: "保存记录" }));
    expect(screen.getByRole("alert")).toHaveTextContent("不能晚于当前时间");
    expect(onSubmit).not.toHaveBeenCalled();

    // Valid locally, rejected by overlap check
    fireEvent.click(screen.getByLabelText("开始时间"));
    fireEvent.click(screen.getByRole("button", { name: "13时" }));
    fireEvent.click(screen.getByRole("button", { name: "00分" }));
    fireEvent.click(screen.getByRole("button", { name: "确定" }));
    fireEvent.click(screen.getByRole("button", { name: "保存记录" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("重叠");
    });
    expect(onClose).not.toHaveBeenCalled();
  });
});
