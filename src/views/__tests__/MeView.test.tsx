import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import type { AppSettings, Tag } from "../../types/focus";
import { MeView } from "../MeView";

const DEFAULT_SETTINGS: AppSettings = {
  themeMode: "system",
  graceSec: 30,
  cueMode: "sound_vibrate",
  keepScreenOn: false,
  lastDurationMin: 25,
  lastTimerMode: "countdown",
  quickDurationsMin: [15, 25, 45, 60],
  focusModeEnabled: false,
  focusModeDnd: false,
  autoCheckUpdates: true,
  closeToTray: true,
  alwaysOnTop: false,
};

const SAMPLE_TAGS: Tag[] = [
  {
    id: "t1",
    name: "阅读",
    colorKey: "sage",
    createdAtMs: 1,
    sortOrder: 0,
    archivedAtMs: null,
  },
  {
    id: "t2",
    name: "写作",
    colorKey: "amber",
    createdAtMs: 2,
    sortOrder: 1,
    archivedAtMs: null,
  },
  {
    id: "t3",
    name: "已归档事项",
    colorKey: "stone",
    createdAtMs: 3,
    sortOrder: 2,
    archivedAtMs: 100,
  },
];

describe("MeView", () => {
  it("renders a pure directory hub with zero inline form controls and hides Android row when unsupported", async () => {
    const bridge = createMockBridge({
      backgroundReminderStatus: {
        supported: false,
        notificationGranted: true,
        batteryOptimizationIgnored: true,
        dndGranted: false,
      },
    });
    const onOpenAccount = vi.fn();
    const onOpenMatters = vi.fn();
    const onOpenSettingsFocus = vi.fn();
    const onOpenSettingsDisplay = vi.fn();
    const onOpenSettingsSystem = vi.fn();
    const onOpenAbout = vi.fn();

    render(
      <MeView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        tags={SAMPLE_TAGS}
        appVersion="0.1.0"
        hasUpdate
        onOpenAccount={onOpenAccount}
        onOpenMatters={onOpenMatters}
        onOpenSettingsFocus={onOpenSettingsFocus}
        onOpenSettingsDisplay={onOpenSettingsDisplay}
        onOpenSettingsSystem={onOpenSettingsSystem}
        onOpenAbout={onOpenAbout}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("计时与心流")).toBeInTheDocument();
    });

    // No inline switches or inputs in the hub
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);

    // Live summaries match state
    expect(screen.getByText("未登录")).toBeInTheDocument();
    expect(screen.getByText("2 个")).toBeInTheDocument();
    expect(screen.getByText("30s 缓冲 · 4 项快捷")).toBeInTheDocument();
    expect(screen.getByText("跟随系统")).toBeInTheDocument();
    expect(screen.queryByText("后台与权限")).not.toBeInTheDocument();
    expect(screen.getByText("v0.1.0")).toBeInTheDocument();
    expect(screen.getByText("发现新版本，点击查看与更新")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /未登录/ }));
    fireEvent.click(screen.getByRole("button", { name: /事项管理/ }));
    fireEvent.click(screen.getByRole("button", { name: /计时与心流/ }));
    fireEvent.click(screen.getByRole("button", { name: /外观与显示/ }));
    fireEvent.click(screen.getByRole("button", { name: /关于 Flowis/ }));

    expect(onOpenAccount).toHaveBeenCalledTimes(1);
    expect(onOpenMatters).toHaveBeenCalledTimes(1);
    expect(onOpenSettingsFocus).toHaveBeenCalledTimes(1);
    expect(onOpenSettingsDisplay).toHaveBeenCalledTimes(1);
    expect(onOpenAbout).toHaveBeenCalledTimes(1);
  });

  it("shows Android permission readiness summary and logged-in account state", async () => {
    const bridge = createMockBridge({
      backgroundReminderStatus: {
        supported: true,
        notificationGranted: false,
        batteryOptimizationIgnored: true,
        dndGranted: false,
      },
    });
    const onOpenSettingsSystem = vi.fn();

    render(
      <MeView
        bridge={bridge}
        settings={{ ...DEFAULT_SETTINGS, themeMode: "dark", keepScreenOn: true }}
        tags={[]}
        accountState={{
          loggedIn: true,
          serverUrl: "https://flowis.example.com",
          httpSecurity: "https",
          allowInsecureHttp: false,
          userId: "u1",
          username: "maplume-very-long-account-name-for-edge-truncation",
          deviceId: "d1",
          pendingChanges: 2,
          lastSyncedAtMs: null,
          lastSyncError: null,
          sessionExpired: false,
          lastOwnerUsername: "maplume-very-long-account-name-for-edge-truncation",
        }}
        onOpenAccount={vi.fn()}
        onOpenMatters={vi.fn()}
        onOpenSettingsFocus={vi.fn()}
        onOpenSettingsDisplay={vi.fn()}
        onOpenSettingsSystem={onOpenSettingsSystem}
        onOpenAbout={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("后台与权限")).toBeInTheDocument();
    });

    const usernameEl = screen.getByText(
      "maplume-very-long-account-name-for-edge-truncation"
    );
    expect(usernameEl).toHaveAttribute(
      "title",
      "maplume-very-long-account-name-for-edge-truncation"
    );
    expect(screen.getByText("2 条变更待同步")).toBeInTheDocument();
    expect(screen.getByText("暂无")).toBeInTheDocument();
    expect(screen.getByText("深色 · 常亮")).toBeInTheDocument();
    expect(screen.getByText("1 项待开启")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /后台与权限/ }));
    expect(onOpenSettingsSystem).toHaveBeenCalledTimes(1);
  });

  it("shows ready badge when all Android background permissions are enabled", async () => {
    const bridge = createMockBridge({
      backgroundReminderStatus: {
        supported: true,
        notificationGranted: true,
        batteryOptimizationIgnored: true,
        dndGranted: true,
      },
    });

    render(
      <MeView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        tags={[]}
        onOpenAccount={vi.fn()}
        onOpenMatters={vi.fn()}
        onOpenSettingsFocus={vi.fn()}
        onOpenSettingsDisplay={vi.fn()}
        onOpenSettingsSystem={vi.fn()}
        onOpenAbout={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("已就绪")).toBeInTheDocument();
    });
  });

  it("renders loading skeleton and recoverable error banner", async () => {
    const bridge = createMockBridge();
    const onReload = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <MeView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        tags={[]}
        loading
        onOpenAccount={vi.fn()}
        onOpenMatters={vi.fn()}
        onOpenSettingsFocus={vi.fn()}
        onOpenSettingsDisplay={vi.fn()}
        onOpenSettingsSystem={vi.fn()}
        onOpenAbout={vi.fn()}
      />
    );

    expect(screen.getByLabelText("加载个人中心")).toBeInTheDocument();

    rerender(
      <MeView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        tags={[]}
        error="暂时无法读取本地数据"
        onReload={onReload}
        onOpenAccount={vi.fn()}
        onOpenMatters={vi.fn()}
        onOpenSettingsFocus={vi.fn()}
        onOpenSettingsDisplay={vi.fn()}
        onOpenSettingsSystem={vi.fn()}
        onOpenAbout={vi.fn()}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "暂时无法读取本地数据"
    );
    fireEvent.click(screen.getByRole("button", { name: "重新加载" }));
    await waitFor(() => {
      expect(onReload).toHaveBeenCalledTimes(1);
    });
  });
});
