import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TopBar } from "../TopBar";

describe("TopBar", () => {
  it("renders a minimal root timer header with empty right slot when idle", () => {
    render(<TopBar view="timer" variant="root" activeFocus={false} />);

    expect(screen.getByText("Flowis")).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("shows only fullscreen re-entry button on timer header during active non-immersive focus", () => {
    const onEnterImmersive = vi.fn();
    render(
      <TopBar
        view="timer"
        variant="root"
        receded
        activeFocus
        onEnterImmersive={onEnterImmersive}
      />
    );

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    const fullscreenBtn = screen.getByRole("button", {
      name: "进入专注模式全屏",
    });
    expect(fullscreenBtn.className).toContain("h-11");
    expect(fullscreenBtn.className).toContain("w-11");
    fireEvent.click(fullscreenBtn);
    expect(onEnterImmersive).toHaveBeenCalledTimes(1);
  });

  it("renders root history, stats, and me headers without back arrows", () => {
    const onBackfill = vi.fn();
    const { rerender } = render(
      <TopBar view="history" variant="root" onBackfill={onBackfill} />
    );

    expect(
      screen.getByRole("heading", { name: "专注记录" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "返回" })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "补记专注记录" }));
    expect(onBackfill).toHaveBeenCalledTimes(1);

    rerender(<TopBar view="stats" variant="root" />);
    expect(
      screen.getByRole("heading", { name: "专注统计" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "返回" })
    ).not.toBeInTheDocument();

    rerender(<TopBar view="me" variant="root" />);
    expect(screen.getByRole("heading", { name: "我的" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "返回" })
    ).not.toBeInTheDocument();
  });

  it("renders pushed route headers with back button and backfill action for drill-down history", () => {
    const onBack = vi.fn();
    const onBackfill = vi.fn();
    const { rerender } = render(
      <TopBar
        view="history"
        variant="pushed"
        onBack={onBack}
        onBackfill={onBackfill}
      />
    );

    expect(
      screen.getByRole("heading", { name: "专注记录" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "返回" }));
    expect(onBack).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "补记专注记录" }));
    expect(onBackfill).toHaveBeenCalledTimes(1);

    rerender(<TopBar view="settings-focus" onBack={onBack} />);
    expect(
      screen.getByRole("heading", { name: "计时与心流" })
    ).toBeInTheDocument();

    rerender(<TopBar view="settings-display" onBack={onBack} />);
    expect(
      screen.getByRole("heading", { name: "外观与显示" })
    ).toBeInTheDocument();

    rerender(<TopBar view="settings-system" onBack={onBack} />);
    expect(
      screen.getByRole("heading", { name: "后台与权限" })
    ).toBeInTheDocument();

    rerender(<TopBar view="about" onBack={onBack} />);
    expect(screen.getByRole("heading", { name: "关于" })).toBeInTheDocument();

    rerender(<TopBar view="account" onBack={onBack} />);
    expect(
      screen.getByRole("heading", { name: "账号与同步" })
    ).toBeInTheDocument();

    rerender(<TopBar view="matters" onBack={onBack} />);
    expect(
      screen.getByRole("heading", { name: "事项管理" })
    ).toBeInTheDocument();
  });
});
