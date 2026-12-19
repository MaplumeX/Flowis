import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TopBar } from "../TopBar";

describe("TopBar", () => {
  it("renders four uniform icon-only navigation buttons on the home screen", () => {
    const onNavigateMatters = vi.fn();
    const onNavigateHistory = vi.fn();
    const onNavigateStats = vi.fn();
    const onNavigateSettings = vi.fn();

    render(
      <TopBar
        view="timer"
        onNavigateMatters={onNavigateMatters}
        onNavigateHistory={onNavigateHistory}
        onNavigateStats={onNavigateStats}
        onNavigateSettings={onNavigateSettings}
      />
    );

    const matters = screen.getByRole("button", { name: "管理专注事项" });
    const history = screen.getByRole("button", { name: "查看专注记录" });
    const stats = screen.getByRole("button", { name: "查看专注统计" });
    const settings = screen.getByRole("button", { name: "打开设置" });

    for (const btn of [matters, history, stats, settings]) {
      expect(btn.className).toContain("h-11");
      expect(btn.className).toContain("w-11");
    }

    fireEvent.click(matters);
    fireEvent.click(history);
    fireEvent.click(stats);
    fireEvent.click(settings);

    expect(onNavigateMatters).toHaveBeenCalledTimes(1);
    expect(onNavigateHistory).toHaveBeenCalledTimes(1);
    expect(onNavigateStats).toHaveBeenCalledTimes(1);
    expect(onNavigateSettings).toHaveBeenCalledTimes(1);
  });

  it("renders pushed stats header with back action", () => {
    const onBack = vi.fn();
    render(<TopBar view="stats" onBack={onBack} />);

    expect(screen.getByRole("heading", { name: "专注统计" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "返回" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("renders backfill button on history header instead of settings", () => {
    const onBack = vi.fn();
    const onBackfill = vi.fn();
    render(
      <TopBar view="history" onBack={onBack} onBackfill={onBackfill} />
    );

    expect(screen.getByRole("heading", { name: "专注记录" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "打开设置" })).not.toBeInTheDocument();
    const backfillBtn = screen.getByRole("button", { name: "补记专注记录" });
    expect(backfillBtn.className).toContain("h-11");
    expect(backfillBtn.className).toContain("w-11");
    fireEvent.click(backfillBtn);
    expect(onBackfill).toHaveBeenCalledTimes(1);
  });

  it("marks Settings with update indicator only when not in active focus and renders About header", () => {
    const { rerender } = render(
      <TopBar view="timer" hasUpdate activeFocus={false} />
    );
    expect(
      screen.getByRole("button", { name: "打开设置（有新版本）" })
    ).toBeInTheDocument();

    rerender(<TopBar view="timer" hasUpdate activeFocus />);
    expect(
      screen.getByRole("button", { name: "打开设置" })
    ).toBeInTheDocument();

    rerender(<TopBar view="about" onBack={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "关于" })).toBeInTheDocument();

    rerender(<TopBar view="account" onBack={vi.fn()} />);
    expect(
      screen.getByRole("heading", { name: "账号与同步" })
    ).toBeInTheDocument();
  });
});
