import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { ANDROID_BACK_EVENT } from "./hooks/useAndroidBack";
import { createMockBridge } from "./lib/tauriBridge";

let mockBridge = createMockBridge({ richHistory: true });

vi.mock("./lib/tauriBridge", async () => {
  const actual = await vi.importActual<typeof import("./lib/tauriBridge")>(
    "./lib/tauriBridge"
  );
  return {
    ...actual,
    getFocusBridge: () => mockBridge,
  };
});

describe("App navigation shell", () => {
  beforeEach(() => {
    window.location.hash = "";
    mockBridge = createMockBridge({ richHistory: true });
  });

  it("switches across all four root tabs in BottomNav and hides back arrows on root headers", async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "开始专注" })).toBeInTheDocument();
    });

    const nav = screen.getByRole("navigation", { name: "主导航" });
    expect(within(nav).getByRole("button", { name: "专注" })).toHaveAttribute(
      "aria-current",
      "page"
    );

    fireEvent.click(within(nav).getByRole("button", { name: "记录" }));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "专注记录" })
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: "返回" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /专注统计/ })
    ).not.toBeInTheDocument();

    fireEvent.click(within(nav).getByRole("button", { name: "统计" }));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "专注统计" })
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: "返回" })
    ).not.toBeInTheDocument();

    fireEvent.click(within(nav).getByRole("button", { name: "我的" }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "我的" })).toBeInTheDocument();
    });
    expect(await screen.findByText("计时与心流")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "返回" })
    ).not.toBeInTheDocument();
  });

  it("maps #settings hash to MeView and pushes settings sub-pages over BottomNav with LIFO Android back unwinding", async () => {
    window.location.hash = "#settings";
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "我的" })).toBeInTheDocument();
    });

    // Open pushed SettingsFocusView from MeView
    fireEvent.click(screen.getByRole("button", { name: /计时与心流/ }));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "计时与心流" })
      ).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "返回" })).toBeInTheDocument();
    expect(window.location.hash).toBe("#settings/focus");

    // Root shell is aria-hidden while covered by pushed route
    expect(
      screen.queryByRole("navigation", { name: "主导航" })
    ).not.toBeInTheDocument();

    // First Android back pops pushed sub-page back to Me tab
    act(() => {
      window.dispatchEvent(new Event(ANDROID_BACK_EVENT));
    });
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "我的" })).toBeInTheDocument();
    });
    expect(window.location.hash).toBe("#me");

    // Second Android back returns from non-timer tab to Timer tab
    act(() => {
      window.dispatchEvent(new Event(ANDROID_BACK_EVENT));
    });
    expect(
      await screen.findByRole("button", { name: "开始专注" })
    ).toBeInTheDocument();
    expect(window.location.hash).toBe("");
  });

  it("pushes a temporary filtered history screen on Stats matter drill-down without mutating the root History tab", async () => {
    render(<App />);

    const nav = await screen.findByRole("navigation", { name: "主导航" });
    fireEvent.click(within(nav).getByRole("button", { name: "统计" }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "专注统计" })
      ).toBeInTheDocument();
    });

    // Click a matter breakdown row if rendered
    const matterButtons = await screen.findAllByRole("button", {
      name: /查看.+记录/,
    });
    fireEvent.click(matterButtons[0]);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "返回" })).toBeInTheDocument();
    });
    expect(
      screen.getByRole("heading", { name: "专注记录" })
    ).toBeInTheDocument();
    // Period-scoped drill-down carries the active week range label into HistoryView
    expect(
      screen.getByRole("combobox", { name: "按时间范围筛选" })
    ).toHaveTextContent(/本周/);

    // Popping returns cleanly to Stats
    fireEvent.click(screen.getByRole("button", { name: "返回" }));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "专注统计" })
      ).toBeInTheDocument();
    });
  });

  it("recedes BottomNav during normal active focus and hides it in immersive fullscreen", async () => {
    render(<App />);

    const startBtn = await screen.findByRole("button", { name: "开始专注" });
    const nav = screen.getByRole("navigation", { name: "主导航" });
    expect(nav).not.toHaveAttribute("data-receded");

    // Start normal (non-immersive) focus
    fireEvent.click(startBtn);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "暂停" })).toBeInTheDocument();
    });
    expect(screen.getByRole("navigation", { name: "主导航" })).toHaveAttribute(
      "data-receded",
      "true"
    );

    // Enter immersive fullscreen from TopBar
    fireEvent.click(screen.getByRole("button", { name: "进入专注模式全屏" }));
    await waitFor(() => {
      expect(
        screen.queryByRole("navigation", { name: "主导航" })
      ).not.toBeInTheDocument();
    });
    expect(
      screen.getByTestId("immersive-top-overlay")
    ).toBeInTheDocument();

    // Exit immersive fullscreen brings back receded BottomNav
    fireEvent.click(screen.getByRole("button", { name: "退出全屏" }));
    await waitFor(() => {
      expect(screen.getByRole("navigation", { name: "主导航" })).toHaveAttribute(
        "data-receded",
        "true"
      );
    });
  });

  it("mounts DesktopSidebar with direct workspaces and split DesktopSettingsView on wide viewports", async () => {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = (query: string) =>
      ({
        matches: query.includes("min-width: 768px"),
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;

    try {
      window.location.hash = "#settings/display";
      render(<App />);

      await waitFor(() => {
        expect(screen.getByTestId("desktop-sidebar")).toBeInTheDocument();
      });

      expect(screen.getAllByRole("navigation", { name: "主导航" })).toHaveLength(1);
      expect(screen.queryByRole("button", { name: "我的" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "返回" })).not.toBeInTheDocument();
      expect(
        screen.getByRole("tablist", { name: "设置分类" })
      ).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: "外观与窗口" })).toHaveAttribute(
        "aria-selected",
        "true"
      );

      // Direct Matters workspace without pushed back arrow
      fireEvent.click(screen.getByRole("button", { name: /事项/ }));
      await waitFor(() => {
        expect(
          screen.getByRole("heading", { name: "事项管理" })
        ).toBeInTheDocument();
      });
      expect(screen.queryByRole("button", { name: "返回" })).not.toBeInTheDocument();
      expect(window.location.hash).toBe("#matters");

      // Ctrl+, opens split settings directly
      fireEvent.keyDown(window, { key: ",", ctrlKey: true });
      await waitFor(() => {
        expect(
          screen.getByRole("tablist", { name: "设置分类" })
        ).toBeInTheDocument();
      });
      expect(window.location.hash).toBe("#settings/focus");
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });
});
