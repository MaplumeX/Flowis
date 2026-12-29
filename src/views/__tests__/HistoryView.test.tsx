import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionTimeline } from "../../components/SessionTimeline";
import { createMockBridge } from "../../lib/tauriBridge";
import { HistoryView } from "../HistoryView";

function mockViewportWidth(isWide: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("768px") ? isWide : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

afterEach(() => {
  mockViewportWidth(false);
});

describe("HistoryView", () => {
  it("renders borderless masthead, vertical timeline, matter dropdown filtering, dynamic filtered summary, and edit->delete flow", async () => {
    const bridge = createMockBridge({ empty: false });
    await bridge.setTagArchived("tag-reading", true);
    await bridge.setTagArchived("tag-code", true);
    const tags = await bridge.listTags();
    const onSessionDeleted = vi.fn();

    render(
      <HistoryView
        bridge={bridge}
        tags={tags}
        previewStateOverride={null}
        onSessionDeleted={onSessionDeleted}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("今日专注")).toBeInTheDocument();
      expect(screen.getByText(/本周累计/)).toBeInTheDocument();
    });

    // Shows seeded sessions, note preview & overtime flow without redundant 目标 Xm or pill carousel
    expect(screen.getAllByText(/\+13m/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/完成需求大纲/)).toBeInTheDocument();
    expect(screen.queryByText(/目标 \d+m/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("删除这条专注记录")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "管理事项" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();

    // Matter custom dropdown keeps archived matters with historical sessions and hides unused archived matters
    const matterTrigger = screen.getByRole("combobox", {
      name: "按事项筛选专注记录",
    });
    fireEvent.click(matterTrigger);
    expect(
      screen.getByRole("option", { name: "深度阅读（已归档）" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: "代码架构（已归档）" })
    ).not.toBeInTheDocument();

    // Filter to matterless sessions -> switches masthead to dynamic filtered totals
    fireEvent.click(screen.getByRole("option", { name: "无事项" }));
    await waitFor(() => {
      expect(screen.getByText("当前筛选")).toBeInTheDocument();
      expect(screen.getByText("共 1 条")).toBeInTheDocument();
    });
    expect(screen.queryByText("今日专注")).not.toBeInTheDocument();

    // Reset filter from masthead restores today/week summary
    fireEvent.click(screen.getByRole("button", { name: "重置筛选" }));
    await waitFor(() => {
      expect(screen.getByText("今日专注")).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(3);
    });

    // Tap a session row to edit note, then delete via dialog -> confirm sheet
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

  it("supports mobile inline search, filter dialog with counted trigger, active summary line, and one-tap clear", async () => {
    const bridge = createMockBridge({ richHistory: true });
    const tags = await bridge.listTags();

    render(
      <HistoryView
        bridge={bridge}
        tags={tags}
        previewStateOverride={null}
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
    expect(
      screen.getByRole("button", { name: "筛选记录（已启用 2 项筛选）" })
    ).toBeInTheDocument();
    expect(screen.getByLabelText("搜索专注备注")).toHaveValue("需求大纲");
    expect(screen.getByLabelText("当前已启用的筛选条件")).toHaveTextContent(
      "含心流"
    );

    fireEvent.click(screen.getByRole("button", { name: "清除" }));
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(7);
    });
  });

  it("provides full inline borderless filtering on wide desktop viewports without duplicating HistoryFilterDialog", async () => {
    mockViewportWidth(true);
    const bridge = createMockBridge({ richHistory: true });
    const tags = await bridge.listTags();
    const reasons = await bridge.listInterruptReasons();

    render(
      <HistoryView
        bridge={bridge}
        tags={tags}
        interruptReasons={reasons}
        previewStateOverride={null}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(7);
    });

    // No modal filter trigger, pill carousel, or redundant active-chip strip on desktop
    expect(screen.queryByRole("button", { name: /^筛选记录/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /更多筛选/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();

    // Inline date preset selector reveals inline custom month picker when month is selected
    const dateSelect = screen.getByRole("combobox", { name: "按时间范围筛选" });
    fireEvent.click(dateSelect);
    fireEvent.click(screen.getByRole("option", { name: "指定月份" }));
    expect(await screen.findByLabelText("选择筛选月份")).toBeInTheDocument();
    fireEvent.click(dateSelect);
    fireEvent.click(screen.getByRole("option", { name: "全部时间" }));
    await waitFor(() => {
      expect(screen.queryByLabelText("选择筛选月份")).not.toBeInTheDocument();
    });

    // Inline status selector works cleanly
    const statusSelect = screen.getByRole("combobox", { name: "按状态筛选" });
    fireEvent.click(statusSelect);
    fireEvent.click(screen.getByRole("option", { name: "含心流" }));
    await waitFor(() => {
      expect(screen.getByText("当前筛选")).toBeInTheDocument();
    });
    fireEvent.click(statusSelect);
    fireEvent.click(screen.getByRole("option", { name: "全部状态" }));

    // Inline interrupt reason selector filters early-ended sessions directly and updates dynamic summary
    const reasonSelect = screen.getByRole("combobox", { name: "按早退原因筛选" });
    fireEvent.click(reasonSelect);
    fireEvent.click(screen.getByRole("option", { name: "临时会议" }));

    await waitFor(() => {
      const rows = screen.getAllByRole("button", { name: /^编辑专注记录/ });
      expect(rows).toHaveLength(1);
      expect(screen.getByText("当前筛选")).toBeInTheDocument();
      expect(screen.getByText("共 1 条")).toBeInTheDocument();
      expect(rows[0]).toHaveAccessibleName(/19m \/ 25m.*提前结束 · 临时会议/);
      const badge = within(rows[0]).getByTitle("提前结束 · 临时会议");
      expect(badge).toHaveTextContent("临时会议");
      expect(within(rows[0]).getByText("/ 25m")).toBeInTheDocument();
    });
    expect(
      screen.queryByLabelText("当前已启用的筛选条件")
    ).not.toBeInTheDocument();

    // Resetting clears all filters cleanly
    fireEvent.click(screen.getByRole("button", { name: "重置筛选" }));
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(7);
      expect(screen.getByText("今日专注")).toBeInTheDocument();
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
        onGoToTimer={onGoToTimer}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("还没有专注记录")).toBeInTheDocument();
    });

    expect(
      screen.queryByLabelText("按事项筛选专注记录")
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
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByRole("combobox", { name: "按事项筛选专注记录" })
      ).toHaveTextContent("年度复盘整理");
    });
    expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(1);
    expect(screen.getByText("当前筛选")).toBeInTheDocument();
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
          onGoToTimer={vi.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText("还没有专注记录")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: "补记一条" }));
      expect(screen.getByRole("heading", { name: "补记专注" })).toBeInTheDocument();

      fireEvent.click(screen.getByLabelText("日期"));
      fireEvent.click(screen.getByRole("button", { name: "2026-12-19" }));
      fireEvent.click(screen.getByLabelText("开始时间"));
      fireEvent.click(screen.getByRole("button", { name: "10时" }));
      fireEvent.click(screen.getByRole("button", { name: "00分" }));
      fireEvent.click(screen.getByRole("button", { name: "确定" }));
      fireEvent.change(screen.getByLabelText("专注时长（分钟）"), {
        target: { value: "30" },
      });
      fireEvent.click(screen.getByRole("button", { name: "阅读" }));
      fireEvent.click(screen.getByRole("button", { name: "保存记录" }));

      await waitFor(() => {
        expect(screen.getByText("今日专注")).toBeInTheDocument();
        expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(1);
      });
      expect(screen.getAllByText("10:00 – 10:30").length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByText(/目标 30m/)).not.toBeInTheDocument();

      // Filter by tagB (empty), open dialog via controlled prop, backfill under tagA -> resets to 全部事项
      fireEvent.click(screen.getByRole("combobox", { name: "按事项筛选专注记录" }));
      fireEvent.click(screen.getByRole("option", { name: "写作" }));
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
          onGoToTimer={vi.fn()}
        />
      );

      fireEvent.click(screen.getByLabelText("日期"));
      fireEvent.click(screen.getByRole("button", { name: "2026-12-19" }));
      fireEvent.click(screen.getByLabelText("开始时间"));
      fireEvent.click(screen.getByRole("button", { name: "11时" }));
      fireEvent.click(screen.getByRole("button", { name: "00分" }));
      fireEvent.click(screen.getByRole("button", { name: "确定" }));
      fireEvent.change(screen.getByLabelText("专注时长（分钟）"), {
        target: { value: "25" },
      });
      fireEvent.click(screen.getByRole("button", { name: "阅读" }));
      fireEvent.click(screen.getByRole("button", { name: "保存记录" }));

      await waitFor(() => {
        expect(
          screen.getByRole("combobox", { name: "按事项筛选专注记录" })
        ).toHaveTextContent("全部事项");
        expect(screen.getAllByText("11:00 – 11:25").length).toBeGreaterThanOrEqual(1);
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
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getAllByText("10:00 – 10:32").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("正计时")).toBeInTheDocument();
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
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      const rows = screen.getAllByRole("button", { name: /^编辑专注记录/ });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toHaveAccessibleName(/19m \/ 25m.*提前结束 · 临时会议/);
      const badge = within(rows[0]).getByTitle("提前结束 · 临时会议");
      expect(badge).toHaveTextContent("临时会议");
      expect(within(rows[0]).getByText("/ 25m")).toBeInTheDocument();
      expect(screen.getByText("早退原因：临时会议")).toBeInTheDocument();
    });
  });

  it("renders fallback 提前结束 badge and planned duration ratio when an early-ended session has no reason", () => {
    const startMs = new Date(2026, 11, 21, 14, 0, 0).getTime();
    render(
      <SessionTimeline
        loading={false}
        onSelectSession={vi.fn()}
        sessions={[
          {
            id: "sess-early-no-reason",
            tagId: "t1",
            tagName: "深度写作",
            tagColorKey: "amber",
            startedAtMs: startMs,
            endedAtMs: startMs + 12 * 60_000,
            plannedSec: 25 * 60,
            actualFocusSec: 12 * 60,
            overtimeSec: 0,
            pausedSec: 0,
            status: "early_ended",
            note: "刚写到一半需要处理急事",
            interruptReasonId: null,
            interruptReasonName: null,
          },
        ]}
      />
    );

    const row = screen.getByRole("button", { name: /^编辑专注记录/ });
    expect(row).toHaveAccessibleName(/12m \/ 25m.*提前结束/);
    const badge = within(row).getByTitle("提前结束");
    expect(badge).toHaveTextContent("提前结束");
    expect(badge.className).toContain("bg-early-subtle");
    expect(badge.className).toContain("text-early-fg");
    expect(within(row).getByText("/ 25m")).toBeInTheDocument();
  });

  it("applies and clears injected custom drill-down date ranges from StatsView", async () => {
    const bridge = createMockBridge({ richHistory: true });
    const tags = await bridge.listTags();
    const now = new Date();
    const todayStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    ).getTime();

    render(
      <HistoryView
        bridge={bridge}
        tags={tags}
        previewStateOverride={null}
        initialCustomRange={{
          startMs: todayStart,
          endMs: todayStart + 86_400_000,
          label: "自定义今日",
        }}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("当前筛选")).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(2);
    });
    expect(
      screen.getByRole("combobox", { name: "按时间范围筛选" })
    ).toHaveTextContent("自定义今日");

    // Switching back to 全部时间 clears the custom drill-down range
    fireEvent.click(screen.getByRole("combobox", { name: "按时间范围筛选" }));
    fireEvent.click(screen.getByRole("option", { name: "全部时间" }));
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(7);
    });
  });

  it("allows creating and assigning a new interrupt reason while editing an early-ended session with 0 existing reasons", async () => {
    let clock = new Date(2026, 11, 21, 10, 0, 0).getTime();
    const bridge = createMockBridge({ empty: true, now: () => clock });
    await bridge.startFocus(25, null);
    clock += 10 * 60_000;
    await bridge.finishFocus(null, null);

    render(
      <HistoryView
        bridge={bridge}
        tags={[]}
        interruptReasons={[]}
        previewStateOverride={null}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /^编辑专注记录/ })).toHaveLength(1);
    });

    fireEvent.click(screen.getAllByRole("button", { name: /^编辑专注记录/ })[0]);
    expect(screen.getByRole("heading", { name: "编辑专注记录" })).toBeInTheDocument();
    expect(screen.getByText("提前结束原因")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "新增原因" }));
    fireEvent.change(screen.getByLabelText("新早退原因名称"), {
      target: { value: "突发沟通" },
    });
    fireEvent.click(screen.getByRole("button", { name: "添加" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "突发沟通" })).toHaveAttribute(
        "aria-pressed",
        "true"
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "保存修改" }));

    await waitFor(() => {
      const row = screen.getByRole("button", { name: /^编辑专注记录/ });
      expect(row).toHaveAccessibleName(/提前结束 · 突发沟通/);
      expect(within(row).getByTitle("提前结束 · 突发沟通")).toHaveTextContent(
        "突发沟通"
      );
    });
  });
});
