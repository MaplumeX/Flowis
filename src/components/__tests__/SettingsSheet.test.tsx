import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import type { AppSettings } from "../../types/focus";
import { SettingsSheet } from "../SettingsSheet";

const DEFAULT_SETTINGS: AppSettings = {
  themeMode: "system",
  graceSec: 30,
  cueMode: "sound_vibrate",
  keepScreenOn: false,
  lastDurationMin: 25,
};

describe("SettingsSheet", () => {
  it("hides Android background reminder guidance when unsupported", async () => {
    const bridge = createMockBridge({
      backgroundReminderStatus: {
        supported: false,
        notificationGranted: true,
        batteryOptimizationIgnored: true,
      },
    });

    render(
      <SettingsSheet
        open
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        onSave={vi.fn()}
        onClose={vi.fn()}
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
      <SettingsSheet
        open
        bridge={bridge}
        settings={DEFAULT_SETTINGS}
        onSave={vi.fn()}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("熄屏与后台提醒保障")).toBeInTheDocument();
    });

    const buttons = screen.getAllByRole("button", { name: "去开启" });
    expect(buttons).toHaveLength(2);

    // Click battery optimization setup
    fireEvent.click(buttons[0]);
    await waitFor(() => {
      expect(screen.getByText("已允许")).toBeInTheDocument();
    });

    // Click notification setup
    fireEvent.click(screen.getByRole("button", { name: "去开启" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "管理" })).toBeInTheDocument();
    });
  });
});
