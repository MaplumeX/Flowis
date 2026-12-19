import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import type { AppSettings } from "../../types/focus";
import { SettingsView } from "../SettingsView";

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
};

describe("SettingsView", () => {
  it("hides Android background reminder guidance when unsupported", async () => {
    const bridge = createMockBridge({
      backgroundReminderStatus: {
        supported: false,
        notificationGranted: true,
        batteryOptimizationIgnored: true,
        dndGranted: false,
      },
    });

    render(
      <SettingsView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        onSave={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("外观主题")).toBeInTheDocument();
    });
    expect(screen.queryByText("熄屏与后台提醒保障")).not.toBeInTheDocument();
  });

  it("shows Android background reminder guidance and triggers system setup actions", async () => {
    const bridge = createMockBridge({
      backgroundReminderStatus: {
        supported: true,
        notificationGranted: false,
        batteryOptimizationIgnored: false,
        dndGranted: false,
      },
    });

    render(
      <SettingsView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        onSave={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("熄屏与后台提醒保障")).toBeInTheDocument();
    });

    const buttons = screen.getAllByRole("button", { name: "去开启" });
    expect(buttons).toHaveLength(2);

    fireEvent.click(buttons[0]);
    await waitFor(() => {
      expect(screen.getByText("已允许")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "去开启" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "管理" })).toBeInTheDocument();
    });
  });

  it("updates settings when selecting segmented control or toggling switch", async () => {
    const bridge = createMockBridge();
    const onSave = vi.fn().mockResolvedValue(undefined);

    render(
      <SettingsView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        onSave={onSave}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "深色" }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        themeMode: "dark",
      });
    });

    fireEvent.click(
      screen.getByRole("switch", { name: "专注时保持屏幕常亮" })
    );
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        themeMode: "dark",
        keepScreenOn: true,
      });
    });
  });

  it("lets the user type a custom grace window in seconds with default 30s", async () => {
    const bridge = createMockBridge();
    const onSave = vi.fn().mockResolvedValue(undefined);

    render(
      <SettingsView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        onSave={onSave}
      />
    );

    // Preset segmented buttons should no longer exist
    expect(screen.queryByRole("button", { name: "15 秒" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "60 秒" })).not.toBeInTheDocument();

    const input = screen.getByLabelText("到点缓冲窗口（秒）") as HTMLInputElement;
    expect(input.value).toBe("30");

    // Non-digits are stripped and custom value saves on blur
    fireEvent.change(input, { target: { value: "45秒" } });
    expect(input.value).toBe("45");
    fireEvent.blur(input);

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        graceSec: 45,
      });
    });

    // Supports setting 0 seconds via Enter key
    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        graceSec: 0,
      });
    });

    // Empty input on blur restores current saved value without calling onSave again
    const callsBeforeEmpty = onSave.mock.calls.length;
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(input.value).toBe("0");
    expect(onSave).toHaveBeenCalledTimes(callsBeforeEmpty);

    // Values above max (3600s) show warning and clamp on blur
    fireEvent.change(input, { target: { value: "5000" } });
    expect(screen.getByRole("alert")).toHaveTextContent("3600");
    fireEvent.blur(input);

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        graceSec: 3600,
      });
    });
    expect(input.value).toBe("3600");
  });

  it("toggles focus mode and guides Android DND permission before exposing DND switch", async () => {
    const bridge = createMockBridge({
      backgroundReminderStatus: {
        supported: true,
        notificationGranted: true,
        batteryOptimizationIgnored: true,
        dndGranted: false,
      },
    });
    const onSave = vi.fn().mockResolvedValue(undefined);

    render(
      <SettingsView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        onSave={onSave}
      />
    );

    fireEvent.click(screen.getByRole("switch", { name: "专注模式" }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        focusModeEnabled: true,
      });
    });

    const authBtn = await screen.findByRole("button", { name: "去授权" });
    fireEvent.click(authBtn);

    const dndSwitch = await screen.findByRole("switch", {
      name: "联动系统免打扰",
    });
    fireEvent.click(dndSwitch);
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        focusModeEnabled: true,
        focusModeDnd: true,
      });
    });
  });

  it("shows desktop degradation notice for DND when Android background APIs are unsupported", async () => {
    const bridge = createMockBridge({
      backgroundReminderStatus: {
        supported: false,
        notificationGranted: true,
        batteryOptimizationIgnored: true,
        dndGranted: false,
      },
    });

    render(
      <SettingsView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        onSave={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("仅 Android")).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: "去授权" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: "联动系统免打扰" })
    ).not.toBeInTheDocument();
  });

  it("renders the About entry row with version and triggers navigation", async () => {
    const bridge = createMockBridge();
    const onOpenAbout = vi.fn();

    render(
      <SettingsView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        appVersion="0.1.0"
        hasUpdate
        onSave={vi.fn()}
        onOpenAbout={onOpenAbout}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("v0.1.0")).toBeInTheDocument();
    });
    expect(screen.getByText("发现新版本，点击查看与更新")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /关于 Flowis/ }));
    expect(onOpenAbout).toHaveBeenCalledTimes(1);
  });

  it("adds, validates, removes, and resets quick duration presets", async () => {
    const bridge = createMockBridge();
    const onSave = vi.fn().mockResolvedValue(undefined);

    const { rerender } = render(
      <SettingsView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        onSave={onSave}
      />
    );

    expect(screen.getByText("15m")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "恢复默认" })).not.toBeInTheDocument();

    const input = screen.getByLabelText("新增快捷时长（分钟）") as HTMLInputElement;
    const addButton = screen.getByRole("button", { name: "添加" });

    // Rejects duplicate duration
    fireEvent.change(input, { target: { value: "25" } });
    fireEvent.click(addButton);
    expect(screen.getByRole("alert")).toHaveTextContent("已存在 25 分钟");
    expect(onSave).not.toHaveBeenCalled();

    // Rejects out-of-range duration (0 or >120)
    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.click(addButton);
    expect(screen.getByRole("alert")).toHaveTextContent("1–120");
    fireEvent.change(input, { target: { value: "150" } });
    fireEvent.click(addButton);
    expect(screen.getByRole("alert")).toHaveTextContent("1–120");
    expect(onSave).not.toHaveBeenCalled();

    // Adds valid duration and auto-sorts ascending
    fireEvent.change(input, { target: { value: "10分" } });
    expect(input.value).toBe("10");
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        quickDurationsMin: [10, 15, 25, 45, 60],
      });
    });

    const withFive: AppSettings = {
      ...DEFAULT_SETTINGS,
      quickDurationsMin: [10, 15, 25, 45, 60],
    };
    rerender(
      <SettingsView bridge={bridge} settings={withFive} onSave={onSave} />
    );

    // Reset button appears once presets differ from default
    expect(screen.getByRole("button", { name: "恢复默认" })).toBeInTheDocument();

    // Adding a 6th item hits the max cap and disables input/add
    fireEvent.change(input, { target: { value: "90" } });
    fireEvent.click(addButton);
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        quickDurationsMin: [10, 15, 25, 45, 60, 90],
      });
    });

    const withSix: AppSettings = {
      ...DEFAULT_SETTINGS,
      quickDurationsMin: [10, 15, 25, 45, 60, 90],
    };
    rerender(
      <SettingsView bridge={bridge} settings={withSix} onSave={onSave} />
    );
    expect(screen.getByLabelText("新增快捷时长（分钟）")).toBeDisabled();
    expect(screen.getByRole("button", { name: "添加" })).toBeDisabled();
    expect(screen.getByText("已达上限（6 个）")).toBeInTheDocument();

    // Removing a preset persists the updated list
    fireEvent.click(screen.getByRole("button", { name: "移除 10 分钟" }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        quickDurationsMin: [15, 25, 45, 60, 90],
      });
    });

    // Reset restores defaults
    fireEvent.click(screen.getByRole("button", { name: "恢复默认" }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        quickDurationsMin: [15, 25, 45, 60],
      });
    });

    // Only one preset left disables removal
    rerender(
      <SettingsView
        bridge={bridge}
        settings={{ ...DEFAULT_SETTINGS, quickDurationsMin: [30] }}
        onSave={onSave}
      />
    );
    expect(
      screen.queryByRole("button", { name: "移除 30 分钟" })
    ).not.toBeInTheDocument();
    expect(screen.getByText("至少保留 1 个")).toBeInTheDocument();
  });

  it("renders account & sync entry row when onOpenAccount is provided", async () => {
    const bridge = createMockBridge();
    const onOpenAccount = vi.fn();

    render(
      <SettingsView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        accountState={{
          loggedIn: true,
          serverUrl: "https://flowis.example.com",
          httpSecurity: "https",
          allowInsecureHttp: false,
          userId: "u1",
          username: "maplume",
          deviceId: "d1",
          pendingChanges: 2,
          lastSyncedAtMs: null,
          lastSyncError: null,
          sessionExpired: false,
          lastOwnerUsername: "maplume",
        }}
        onSave={vi.fn()}
        onOpenAccount={onOpenAccount}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("外观主题")).toBeInTheDocument();
    });
    expect(screen.getByText("maplume")).toBeInTheDocument();
    expect(screen.getByText("2 条变更待同步")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /maplume/ }));
    expect(onOpenAccount).toHaveBeenCalledTimes(1);
  });
});
