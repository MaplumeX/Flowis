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
};

describe("SettingsView", () => {
  it("hides Android background reminder guidance when unsupported", async () => {
    const bridge = createMockBridge({
      backgroundReminderStatus: {
        supported: false,
        notificationGranted: true,
        batteryOptimizationIgnored: true,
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
        keepScreenOn: true,
      });
    });
  });
});
