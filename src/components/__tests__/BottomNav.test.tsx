import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BottomNav } from "../BottomNav";

describe("BottomNav", () => {
  it("renders four root tabs with active indicator semantics and triggers tab selection", () => {
    const onSelectTab = vi.fn();

    render(<BottomNav activeTab="history" onSelectTab={onSelectTab} />);

    const nav = screen.getByRole("navigation", { name: "主导航" });
    expect(nav).toBeInTheDocument();

    const timerBtn = screen.getByRole("button", { name: "专注" });
    const historyBtn = screen.getByRole("button", { name: "记录" });
    const statsBtn = screen.getByRole("button", { name: "统计" });
    const meBtn = screen.getByRole("button", { name: "我的" });

    expect(historyBtn).toHaveAttribute("aria-current", "page");
    expect(timerBtn).not.toHaveAttribute("aria-current");
    expect(statsBtn).not.toHaveAttribute("aria-current");
    expect(meBtn).not.toHaveAttribute("aria-current");

    fireEvent.click(timerBtn);
    fireEvent.click(statsBtn);
    fireEvent.click(meBtn);

    expect(onSelectTab).toHaveBeenNthCalledWith(1, "timer");
    expect(onSelectTab).toHaveBeenNthCalledWith(2, "stats");
    expect(onSelectTab).toHaveBeenNthCalledWith(3, "me");
  });

  it("prioritizes account attention over update dot on Me tab and hides dots when receded", () => {
    const { rerender } = render(
      <BottomNav
        activeTab="timer"
        hasUpdate
        hasAccountAttention={false}
        onSelectTab={vi.fn()}
      />
    );

    expect(
      screen.getByRole("button", { name: "我的（有新版本）" })
    ).toBeInTheDocument();
    expect(screen.getByTestId("bottom-nav-update-dot")).toBeInTheDocument();
    expect(
      screen.queryByTestId("bottom-nav-account-dot")
    ).not.toBeInTheDocument();

    rerender(
      <BottomNav
        activeTab="timer"
        hasUpdate
        hasAccountAttention
        onSelectTab={vi.fn()}
      />
    );

    expect(
      screen.getByRole("button", { name: "我的（账号或同步异常）" })
    ).toBeInTheDocument();
    expect(screen.getByTestId("bottom-nav-account-dot")).toBeInTheDocument();
    expect(
      screen.queryByTestId("bottom-nav-update-dot")
    ).not.toBeInTheDocument();

    rerender(
      <BottomNav
        activeTab="timer"
        receded
        hasUpdate
        hasAccountAttention
        onSelectTab={vi.fn()}
      />
    );

    expect(screen.getByRole("navigation", { name: "主导航" })).toHaveAttribute(
      "data-receded",
      "true"
    );
    expect(screen.getByRole("button", { name: "我的" })).toBeInTheDocument();
    expect(
      screen.queryByTestId("bottom-nav-account-dot")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("bottom-nav-update-dot")
    ).not.toBeInTheDocument();
  });
});
