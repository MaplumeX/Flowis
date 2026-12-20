import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import { HistoryView } from "../HistoryView";

describe("HistoryView", () => {
  it("renders today/week summary, overtime badges, matter filtering, archived filter visibility, and edit->delete flow", async () => {
    const bridge = createMockBridge({ empty: false });
    await bridge.setTagArchived("tag-reading", true);
    await bridge.setTagArchived("tag-code", true);
    const tags = await bridge.listTags();
    const onOpenMatters = vi.fn();
    const onSessionDeleted = vi.fn();

    render(
      <HistoryView
        bridge={bridge}
        tags={tags}
        previewStateOverride={null}
        onSessionDeleted={onSessionDeleted}
        onOpenMatters={onOpenMatters}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("今日专注")).toBeInTheDocument();
      expect(screen.getByText("本周累计")).toBeInTheDocument();
    });

    // Shows seeded sessions, note preview & overtime badge (no permanent inline delete buttons)
    expect(screen.getByText("+13m")).toBeInTheDocument();
    expect(screen.getByText(/完成需求大纲/)).toBeInTheDocument();
    expect(screen.queryByLabelText("删除这条专注记录")).not.toBeInTheDocument();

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

    // Switch back to all, tap a session card to edit note, then delete via dialog -> confirm sheet
    fireEvent.click(screen.getByRole("tab", { name: "全部" }));
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(3);
    });

    fireEvent.click(screen.getAllByRole("button", { name: /^编辑专注记录/ })[0]);
    expect(screen.getByRole("heading", { name: "编辑专注记录" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("备注"), {
      target: { value: "已更新复盘备注" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
    await waitFor(() => {
      expect(screen.getByText("已更新复盘备注")).toBeInTheDocument();
    });

    // Reopen and delete
    fireEvent.click(screen.getAllByRole("button", { name: /^编辑专注记录/ })[0]);
    fireEvent.click(screen.getByRole("button", { name: "删除" }));
    expect(screen.getByText("删除这条专注记录？")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认删除" }));

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(2);
      expect(onSessionDeleted).toHaveBeenCalledTimes(1);
    });
  });

  it("supports multi-dimensional filter dialog, active summary strip, and one-tap clear", async () => {
    const bridge = createMockBridge({ richHistory: true });
    const tags = await bridge.listTags();

    render(
      <HistoryView
        bridge={bridge}
        tags={tags}
        previewStateOverride={null}
        onOpenMatters={vi.fn()}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(7);
    });

    fireEvent.click(screen.getByRole("button", { name: "筛选记录" }));
    fireEvent.click(screen.getByRole("button", { name: "含心流" }));
    fireEvent.change(screen.getByLabelText("备注关键词"), {
      target: { value: "需求大纲" },
    });
    fireEvent.click(screen.getByRole("button", { name: "应用筛选" }));

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(1);
      expect(screen.getByText("共 1 条")).toBeInTheDocument();
    });
    expect(screen.getByText("备注含“需求大纲”")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "清除" }));
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(7);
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

  it("supports initialFilter drill-down and omits duplicate stats shortcut inside SummaryCard", async () => {
    const bridge = createMockBridge({ richHistory: true });
    const tags = await bridge.listTags();

    render(
      <HistoryView
        bridge={bridge}
        tags={tags}
        initialFilter="tag-archive-demo"
        previewStateOverride={null}
        onOpenMatters={vi.fn()}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "年度复盘整理" })).toHaveAttribute(
        "aria-selected",
        "true"
      );
    });
    expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: /专注统计/ })
    ).not.toBeInTheDocument();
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
        expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(1);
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

  it("paginates beyond 50 sessions with cursor-based load more without duplicates", async () => {
    const base = new Date(2026, 11, 19, 0, 0, 0).getTime();
    const fixedNow = base + 80 * 3_600_000;
    const bridge = createMockBridge({ empty: true, now: () => fixedNow });
    for (let i = 0; i < 55; i += 1) {
      await bridge.createManualSession(base + i * 30 * 60_000, 20, null, `记录 ${i}`);
    }

    render(
      <HistoryView
        bridge={bridge}
        tags={[]}
        previewStateOverride={null}
        onOpenMatters={vi.fn()}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(50);
    });
    expect(screen.getByRole("button", { name: "加载更多" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "加载更多" }));
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(55);
      expect(screen.queryByRole("button", { name: "加载更多" })).not.toBeInTheDocument();
    });
  });

  it("renders 正计时 instead of 目标 0m for count-up sessions in the timeline", async () => {
    let clock = new Date(2026, 11, 19, 10, 0, 0).getTime();
    const bridge = createMockBridge({ empty: true, now: () => clock });
    await bridge.startCountUp(null);
    clock += 32 * 60_000;
    await bridge.finishFocus();

    render(
      <HistoryView
        bridge={bridge}
        tags={[]}
        previewStateOverride={null}
        onOpenMatters={vi.fn()}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("10:00 – 10:32 · 正计时")).toBeInTheDocument();
    });
    expect(screen.queryByText(/目标 0m/)).not.toBeInTheDocument();
  });

  it("displays interrupt reason on timeline and honors drill-down filter props", async () => {
    const bridge = createMockBridge({ richHistory: true });
    const tags = await bridge.listTags();
    const reasons = await bridge.listInterruptReasons();

    render(
      <HistoryView
        bridge={bridge}
        tags={tags}
        interruptReasons={reasons}
        initialStatusFilter="early_ended"
        initialInterruptReasonId="reason-meeting"
        previewStateOverride={null}
        onOpenMatters={vi.fn()}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("提前结束 · 临时会议")).toBeInTheDocument();
      expect(screen.getByText("早退原因：临时会议")).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(1);
    });
  });
});
