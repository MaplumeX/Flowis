import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import { HistoryView } from "../HistoryView";

describe("HistoryView", () => {
  it("renders today/week summary, overtime badges, matter filtering, archived filter visibility, and delete confirmation", async () => {
    const bridge = createMockBridge({ empty: false });
    // Archive one matter WITH sessions (tag-reading) and one WITHOUT sessions (tag-code)
    await bridge.setTagArchived("tag-reading", true);
    await bridge.setTagArchived("tag-code", true);
    const tags = await bridge.listTags();
    const onOpenMatters = vi.fn();

    render(
      <HistoryView
        bridge={bridge}
        tags={tags}
        previewStateOverride={null}
        onOpenMatters={onOpenMatters}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("今日专注")).toBeInTheDocument();
      expect(screen.getByText("本周累计")).toBeInTheDocument();
    });

    // Shows seeded sessions & overtime badge
    expect(screen.getByText("+13m")).toBeInTheDocument();

    // Archived matter with sessions stays filterable; archived matter without sessions is hidden
    expect(screen.getByRole("tab", { name: "深度阅读" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "代码架构" })).not.toBeInTheDocument();

    // Filter to matterless sessions
    fireEvent.click(screen.getByRole("tab", { name: "无事项" }));
    await waitFor(() => {
      expect(screen.queryByText("+13m")).not.toBeInTheDocument();
    });

    // Clicking manage button navigates to MattersView
    fireEvent.click(screen.getByRole("button", { name: "管理事项" }));
    expect(onOpenMatters).toHaveBeenCalledTimes(1);

    // Switch back to all and delete a session through confirmation dialog
    fireEvent.click(screen.getByRole("tab", { name: "全部" }));
    await waitFor(() => {
      expect(screen.getAllByLabelText("删除这条专注记录")).toHaveLength(3);
    });

    fireEvent.click(screen.getAllByLabelText("删除这条专注记录")[0]);
    expect(screen.getByText("删除这条专注记录？")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认删除" }));

    await waitFor(() => {
      expect(screen.getAllByLabelText("删除这条专注记录")).toHaveLength(2);
    });
  });

  it("renders empty state with CTA and hides filter bar when no sessions exist", async () => {
    const onGoToTimer = vi.fn();
    const bridge = createMockBridge({ empty: true });

    render(
      <HistoryView
        bridge={bridge}
        tags={[]}
        previewStateOverride={null}
        onOpenMatters={vi.fn()}
        onGoToTimer={onGoToTimer}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("还没有专注记录")).toBeInTheDocument();
    });

    expect(
      screen.queryByRole("tablist", { name: "按事项筛选专注记录" })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "去专注" }));
    expect(onGoToTimer).toHaveBeenCalledTimes(1);
  });

  it("renders error state with reload action", () => {
    const bridge = createMockBridge({ empty: false });
    render(
      <HistoryView
        bridge={bridge}
        tags={[]}
        previewStateOverride="error"
        onOpenMatters={vi.fn()}
        onGoToTimer={vi.fn()}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "暂时无法读取本地数据"
    );
    expect(
      screen.getByRole("button", { name: "重新加载" })
    ).toBeInTheDocument();
  });

  it("supports initialFilter drill-down and opens stats via SummaryCard shortcut", async () => {
    const bridge = createMockBridge({ richHistory: true });
    const tags = await bridge.listTags();
    const onOpenStats = vi.fn();

    render(
      <HistoryView
        bridge={bridge}
        tags={tags}
        initialFilter="tag-archive-demo"
        previewStateOverride={null}
        onOpenMatters={vi.fn()}
        onOpenStats={onOpenStats}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "年度复盘整理" })).toHaveAttribute(
        "aria-selected",
        "true"
      );
    });
    expect(screen.getAllByLabelText("删除这条专注记录")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: /统计/ }));
    expect(onOpenStats).toHaveBeenCalledTimes(1);
  });

  it("opens backfill dialog from empty state and resets incompatible filter after saving", async () => {
    const fixedDate = new Date(2026, 11, 19, 15, 0, 0);
    const fixedNow = fixedDate.getTime();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixedDate);
    try {
      const bridge = createMockBridge({ empty: true, now: () => fixedNow });
      const tagA = await bridge.createTag("阅读", "sage");
      const tagB = await bridge.createTag("写作", "amber");

      const { rerender } = render(
        <HistoryView
          bridge={bridge}
          tags={[tagA, tagB]}
          previewStateOverride={null}
          onOpenMatters={vi.fn()}
          onGoToTimer={vi.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText("还没有专注记录")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: "补记一条" }));
      expect(screen.getByRole("heading", { name: "补记专注" })).toBeInTheDocument();

      fireEvent.change(screen.getByLabelText("日期"), {
        target: { value: "2026-12-19" },
      });
      fireEvent.change(screen.getByLabelText("开始时间"), {
        target: { value: "10:00" },
      });
      fireEvent.change(screen.getByLabelText("专注时长（分钟）"), {
        target: { value: "30" },
      });
      fireEvent.click(screen.getByRole("button", { name: "阅读" }));
      fireEvent.click(screen.getByRole("button", { name: "保存记录" }));

      await waitFor(() => {
        expect(screen.getByText("今日专注")).toBeInTheDocument();
        expect(screen.getAllByLabelText("删除这条专注记录")).toHaveLength(1);
      });
      expect(screen.getByText("10:00 – 10:30 · 目标 30m")).toBeInTheDocument();

      // Filter by tagB (empty), open dialog via controlled prop, backfill under tagA -> resets to 全部
      fireEvent.click(screen.getByRole("tab", { name: "写作" }));
      await waitFor(() => {
        expect(screen.getByText("该筛选条件下暂无专注记录")).toBeInTheDocument();
      });

      rerender(
        <HistoryView
          bridge={bridge}
          tags={[tagA, tagB]}
          previewStateOverride={null}
          backfillOpen
          onCloseBackfill={vi.fn()}
          onOpenMatters={vi.fn()}
          onGoToTimer={vi.fn()}
        />
      );

      fireEvent.change(screen.getByLabelText("日期"), {
        target: { value: "2026-12-19" },
      });
      fireEvent.change(screen.getByLabelText("开始时间"), {
        target: { value: "11:00" },
      });
      fireEvent.change(screen.getByLabelText("专注时长（分钟）"), {
        target: { value: "25" },
      });
      fireEvent.click(screen.getByRole("button", { name: "阅读" }));
      fireEvent.click(screen.getByRole("button", { name: "保存记录" }));

      await waitFor(() => {
        expect(screen.getByRole("tab", { name: "全部" })).toHaveAttribute(
          "aria-selected",
          "true"
        );
        expect(screen.getByText("11:00 – 11:25 · 目标 25m")).toBeInTheDocument();
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
