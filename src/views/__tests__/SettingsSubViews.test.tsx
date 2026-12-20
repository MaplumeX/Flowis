import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import type { AppSettings } from "../../types/focus";
import { SettingsDisplayView } from "../SettingsDisplayView";
import { SettingsFocusView } from "../SettingsFocusView";
import { SettingsSystemView } from "../SettingsSystemView";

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

describe("SettingsDisplayView", () => {
  it("updates theme mode and keep screen on setting", async () => {
    const bridge = createMockBridge();
    const onSave = vi.fn().mockResolvedValue(undefined);

    render(
      <SettingsDisplayView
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
});

describe("SettingsFocusView", () => {
  it("lets the user type a custom grace window in seconds with default 30s and flushes on unmount", async () => {
    const bridge = createMockBridge();
    const onSave = vi.fn().mockResolvedValue(undefined);

    const { unmount } = render(
      <SettingsFocusView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        onSave={onSave}
      />
    );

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

    // Unmount flushes pending valid numeric edit
    fireEvent.change(input, { target: { value: "90" } });
    unmount();
    expect(onSave).toHaveBeenLastCalledWith({
      ...DEFAULT_SETTINGS,
      graceSec: 90,
    });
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
      <SettingsFocusView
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

  it("renders interruption reasons entry with active count and opens manager route", async () => {
    const bridge = createMockBridge();
    const onOpenInterruptReasons = vi.fn();

    render(
      <SettingsFocusView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        interruptReasons={[
          {
            id: "r1",
            name: "临时会议",
            createdAtMs: 1000,
            archivedAtMs: null,
            sortOrder: 0,
          },
          {
            id: "r2",
            name: "旧原因",
            createdAtMs: 900,
            archivedAtMs: 2000,
            sortOrder: 1,
          },
        ]}
        onSave={vi.fn().mockResolvedValue(undefined)}
        onOpenInterruptReasons={onOpenInterruptReasons}
      />
    );

    const entry = await screen.findByRole("button", { name: /提前结束原因/ });
    expect(entry).toHaveTextContent("1 个");
    fireEvent.click(entry);
    expect(onOpenInterruptReasons).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.getByText("仅 Android")).toBeInTheDocument();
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
      <SettingsFocusView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        onSave={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("仅 Android")).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: "去授权" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: "联动系统免打扰" })
    ).not.toBeInTheDocument();
  });

  it("adds, validates, removes, and resets quick duration presets", async () => {
    const bridge = createMockBridge();
    const onSave = vi.fn().mockResolvedValue(undefined);

    const { rerender } = render(
      <SettingsFocusView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        onSave={onSave}
      />
    );

    expect(screen.getByText("15m")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "恢复默认" })
    ).not.toBeInTheDocument();

    const input = screen.getByLabelText("新增快捷时长（分钟）") as HTMLInputElement;
    const addButton = screen.getByRole("button", { name: "添加" });

    fireEvent.change(input, { target: { value: "25" } });
    fireEvent.click(addButton);
    expect(screen.getByRole("alert")).toHaveTextContent("已存在 25 分钟");
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.click(addButton);
    expect(screen.getByRole("alert")).toHaveTextContent("1–120");
    fireEvent.change(input, { target: { value: "150" } });
    fireEvent.click(addButton);
    expect(screen.getByRole("alert")).toHaveTextContent("1–120");
    expect(onSave).not.toHaveBeenCalled();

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
      <SettingsFocusView bridge={bridge} settings={withFive} onSave={onSave} />
    );
    expect(screen.getByRole("button", { name: "恢复默认" })).toBeInTheDocument();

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
      <SettingsFocusView bridge={bridge} settings={withSix} onSave={onSave} />
    );
    expect(screen.getByLabelText("新增快捷时长（分钟）")).toBeDisabled();
    expect(screen.getByRole("button", { name: "添加" })).toBeDisabled();
    expect(screen.getByText("已达上限（6 个）")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "移除 10 分钟" }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        quickDurationsMin: [15, 25, 45, 60, 90],
      });
    });

    fireEvent.click(screen.getByRole("button", { name: "恢复默认" }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith({
        ...DEFAULT_SETTINGS,
        quickDurationsMin: [15, 25, 45, 60],
      });
    });

    rerender(
      <SettingsFocusView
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
});

describe("SettingsSystemView", () => {
  it("shows Android background reminder guidance and DND actions", async () => {
    const bridge = createMockBridge({
      backgroundReminderStatus: {
        supported: true,
        notificationGranted: false,
        batteryOptimizationIgnored: false,
        dndGranted: false,
      },
    });

    render(<SettingsSystemView bridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByText("熄屏与后台提醒保障")).toBeInTheDocument();
    });

    const enableButtons = screen.getAllByRole("button", { name: "去开启" });
    expect(enableButtons).toHaveLength(2);

    fireEvent.click(enableButtons[0]);
    await waitFor(() => {
      expect(screen.getByText("已允许")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "去开启" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "管理" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "去授权" }));
    await waitFor(() => {
      expect(screen.getByText("已授权")).toBeInTheDocument();
    });
  });

  it("shows calm info notice when Android background APIs are unsupported", async () => {
    const bridge = createMockBridge({
      backgroundReminderStatus: {
        supported: false,
        notificationGranted: true,
        batteryOptimizationIgnored: true,
        dndGranted: false,
      },
    });

    render(<SettingsSystemView bridge={bridge} />);

    await waitFor(() => {
      expect(
        screen.getByText("当前设备无需额外配置 Android 后台权限")
      ).toBeInTheDocument();
    });
  });
});

describe("Desktop platform adaptations", () => {
  it("maps cue labels to notification copy and hides Android DND on desktop", async () => {
    const bridge = createMockBridge();
    const onSave = vi.fn().mockResolvedValue(undefined);

    render(
      <SettingsFocusView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        isDesktop
        onSave={onSave}
      />
    );

    expect(screen.getByRole("button", { name: "声音 + 通知" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "仅通知" })).toBeInTheDocument();
    expect(screen.queryByText("联动系统免打扰")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "仅通知" }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ cueMode: "vibrate" })
      );
    });
  });

  it("replaces keepScreenOn with alwaysOnTop and closeToTray toggles on Windows/Linux and shows macOS note", async () => {
    const bridge = createMockBridge();
    const onSave = vi.fn().mockResolvedValue(undefined);

    const { rerender } = render(
      <SettingsDisplayView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        platformInfo={{
          platform: "linux",
          isDesktop: true,
          supportsTray: true,
          supportsAlwaysOnTop: true,
          supportsNativeNotification: true,
          supportsAndroidPermissions: false,
          supportsUpdater: false,
        }}
        onSave={onSave}
      />
    );

    expect(screen.queryByText("专注时保持屏幕常亮")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "窗口置顶" }));
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ alwaysOnTop: true })
      );
    });
    const traySwitch = screen.getByRole("switch", { name: "关闭窗口时最小化到托盘" });
    await waitFor(() => {
      expect(traySwitch).not.toBeDisabled();
    });
    fireEvent.click(traySwitch);
    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ closeToTray: false })
      );
    });

    rerender(
      <SettingsDisplayView
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        platformInfo={{
          platform: "macos",
          isDesktop: true,
          supportsTray: true,
          supportsAlwaysOnTop: true,
          supportsNativeNotification: true,
          supportsAndroidPermissions: false,
          supportsUpdater: false,
        }}
        onSave={onSave}
      />
    );
    expect(
      screen.queryByRole("switch", { name: "关闭窗口时最小化到托盘" })
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Cmd\+Q/)).toBeInTheDocument();
  });
});
