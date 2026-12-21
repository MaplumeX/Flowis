import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import { StatsView } from "../StatsView";

describe("StatsView", () => {
  it("renders full insight cards, switches periods, and drills down on matter click", async () => {
    const bridge = createMockBridge({ richHistory: true });
    const onSelectMatterHistory = vi.fn();

    render(
      <StatsView
        bridge={bridge}
        previewStateOverride={null}
        onSelectMatterHistory={onSelectMatterHistory}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("周期专注")).toBeInTheDocument();
      expect(screen.getByText("专注趋势")).toBeInTheDocument();
      expect(screen.getByText("事项分布")).toBeInTheDocument();
      expect(screen.getByText("专注时段分布")).toBeInTheDocument();
      expect(screen.getByText("会话状态")).toBeInTheDocument();
    });

    // Next-period arrow is disabled on current period
    expect(screen.getByRole("button", { name: "下一期" })).toBeDisabled();

    // Switch to month & year tabs
    fireEvent.click(screen.getByRole("tab", { name: "月" }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "月" })).toHaveAttribute(
        "aria-selected",
        "true"
      );
    });

    // Clicking previous enables next
    fireEvent.click(screen.getByRole("button", { name: "上一期" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "下一期" })).not.toBeDisabled();
    });

    // Return to current week and click an untagged row to drill down
    fireEvent.click(screen.getByRole("tab", { name: "周" }));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "查看「无事项」的专注记录" })
      ).toBeInTheDocument();
    });
    fireEvent.click(
      screen.getByRole("button", { name: "查看「无事项」的专注记录" })
    );
    expect(onSelectMatterHistory).toHaveBeenCalledWith("__untagged__");
  });

  it("renders conditional 早退原因 breakdown card when early-ended sessions exist and drills down", async () => {
    const bridge = createMockBridge({ richHistory: true });
    const onSelectInterruptReasonHistory = vi.fn();

    render(
      <StatsView
        bridge={bridge}
        previewStateOverride={null}
        onSelectMatterHistory={vi.fn()}
        onSelectInterruptReasonHistory={onSelectInterruptReasonHistory}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "月" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("tab", { name: "月" }));
    await waitFor(() => {
      expect(screen.getByText("早退原因")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "查看「临时会议」的早退记录" })
      ).toBeInTheDocument();
    });

    // Early-ended status legend and named interruption bar both bind warm-amber --early-mark
    const earlyStatusDot = screen
      .getByText("提前结束")
      .parentElement?.querySelector("span[aria-hidden='true']") as HTMLElement | null;
    expect(earlyStatusDot?.style.backgroundColor).toBe("var(--early-mark)");

    const meetingBtn = screen.getByRole("button", {
      name: "查看「临时会议」的早退记录",
    });
    const meetingBar = meetingBtn.querySelector("div[style*='var(--early-mark)']");
    expect(meetingBar).not.toBeNull();

    fireEvent.click(meetingBtn);
    expect(onSelectInterruptReasonHistory).toHaveBeenCalledWith(
      "reason-meeting"
    );
  });

  it("hides 早退原因 card when selected period has zero early-ended sessions", async () => {
    const bridge = createMockBridge({ empty: false });
    render(
      <StatsView
        bridge={bridge}
        previewStateOverride={null}
        onSelectMatterHistory={vi.fn()}
        onSelectInterruptReasonHistory={vi.fn()}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "月" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("tab", { name: "月" }));
    await waitFor(() => {
      expect(screen.getByText("会话状态")).toBeInTheDocument();
    });
    expect(screen.queryByText("早退原因")).not.toBeInTheDocument();
  });

  it("renders global empty state and hides period controls when no sessions exist", async () => {
    const bridge = createMockBridge({ empty: true });
    const onGoToTimer = vi.fn();

    render(
      <StatsView
        bridge={bridge}
        previewStateOverride={null}
        onSelectMatterHistory={vi.fn()}
        onGoToTimer={onGoToTimer}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("还没有专注记录")).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("tablist", { name: "选择统计周期" })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "去专注" }));
    expect(onGoToTimer).toHaveBeenCalledTimes(1);
  });

  it("renders period-empty card when browsing a past period with no sessions", async () => {
    const bridge = createMockBridge({ empty: false });
    render(
      <StatsView
        bridge={bridge}
        previewStateOverride={null}
        onSelectMatterHistory={vi.fn()}
        onGoToTimer={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("周期专注")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("tab", { name: "年" }));
    fireEvent.click(screen.getByRole("button", { name: "上一期" }));

    await waitFor(() => {
      expect(screen.getByText("该周期暂无专注记录")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "回到当前周期" }));
    await waitFor(() => {
      expect(screen.getByText("专注趋势")).toBeInTheDocument();
    });
  });

  it("renders error state with reload action", () => {
    const bridge = createMockBridge({ empty: false });
    render(
      <StatsView
        bridge={bridge}
        previewStateOverride="error"
        onSelectMatterHistory={vi.fn()}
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

  it("disables Recharts keyboard focus stops inside rendered charts", async () => {
    vi.stubGlobal("ResizeObserver", undefined);
    try {
      const bridge = createMockBridge({ richHistory: true });
      const { container } = render(
        <StatsView
          bridge={bridge}
          previewStateOverride={null}
          onSelectMatterHistory={vi.fn()}
          onGoToTimer={vi.fn()}
        />
      );

      await waitFor(() => {
        expect(screen.getByText("专注趋势")).toBeInTheDocument();
        expect(screen.getByText("专注时段分布")).toBeInTheDocument();
        expect(
          container.querySelectorAll(".recharts-wrapper").length
        ).toBeGreaterThanOrEqual(2);
      });

      const wrappers = container.querySelectorAll(".recharts-wrapper");
      for (const wrapper of wrappers) {
        expect(wrapper).not.toHaveAttribute("tabindex");
        expect(wrapper).not.toHaveAttribute("role", "application");
        const surface = wrapper.querySelector(".recharts-surface");
        expect(surface).not.toBeNull();
        expect(surface).not.toHaveAttribute("tabindex");
        expect(
          wrapper.querySelectorAll('[tabindex]:not([tabindex="-1"])')
        ).toHaveLength(0);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
