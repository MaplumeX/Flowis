import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import { DEFAULT_ACCOUNT_STATE, type AccountState } from "../../types/account";
import { AccountView } from "../AccountView";

const LOGGED_IN_STATE: AccountState = {
  ...DEFAULT_ACCOUNT_STATE,
  loggedIn: true,
  serverUrl: "https://flowis.example.com",
  httpSecurity: "https",
  userId: "u1",
  username: "maplume",
  pendingChanges: 0,
  lastSyncedAtMs: Date.now() - 120_000,
  lastOwnerUsername: "maplume",
};

describe("AccountView", () => {
  it("shows LAN HTTP warning and requires explicit checkbox before probing or submitting", async () => {
    const bridge = createMockBridge();
    const onProbeServer = vi.fn().mockResolvedValue({
      service: "flowis-sync",
      apiVersion: 1,
      serverVersion: "0.1.0",
      registrationAllowed: true,
      inviteCodeRequired: false,
      normalizedUrl: "http://192.168.1.20:8080",
      httpSecurity: "lan_http",
    });

    render(
      <AccountView
        bridge={bridge}
        accountState={DEFAULT_ACCOUNT_STATE}
        syncing={false}
        syncError={null}
        previewState="http-warning"
        isActiveFocus={false}
        onProbeServer={onProbeServer}
        onRegister={vi.fn()}
        onLogin={vi.fn()}
        onSyncNow={vi.fn()}
        onLogout={vi.fn()}
        onChangePassword={vi.fn()}
        onListSessions={vi.fn().mockResolvedValue([])}
        onRevokeSession={vi.fn()}
        onDeleteAccount={vi.fn()}
      />
    );

    expect(
      screen.getByText(/局域网 \/ Tailscale 未加密 HTTP 地址/)
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("用户名"), {
      target: { value: "alice" },
    });
    fireEvent.change(screen.getByLabelText("密码"), {
      target: { value: "password-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登录并同步" }));
    expect(
      await screen.findByText(/请先勾选允许明文 HTTP 连接/)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("允许明文 HTTP 连接"));
    fireEvent.click(screen.getByRole("button", { name: "检测" }));
    await waitFor(() => {
      expect(onProbeServer).toHaveBeenCalledWith(
        "http://192.168.1.20:8080",
        true
      );
      expect(
        screen.getByText(/已连接 Flowis 同步服务 v0\.1\.0/)
      ).toBeInTheDocument();
    });
  });

  it("opens AccountSwitchDialog when login returns requires_local_wipe_confirmation", async () => {
    const bridge = createMockBridge();
    const onLogin = vi
      .fn()
      .mockResolvedValueOnce({
        status: "requires_local_wipe_confirmation",
        previousUsername: "alice",
        targetUsername: "bob",
        accountState: null,
        syncResult: null,
      })
      .mockResolvedValueOnce({
        status: "ok",
        previousUsername: null,
        targetUsername: null,
        accountState: { ...LOGGED_IN_STATE, username: "bob" },
        syncResult: null,
      });

    render(
      <AccountView
        bridge={bridge}
        accountState={DEFAULT_ACCOUNT_STATE}
        syncing={false}
        syncError={null}
        isActiveFocus={false}
        onProbeServer={vi.fn()}
        onRegister={vi.fn()}
        onLogin={onLogin}
        onSyncNow={vi.fn()}
        onLogout={vi.fn()}
        onChangePassword={vi.fn()}
        onListSessions={vi.fn().mockResolvedValue([])}
        onRevokeSession={vi.fn()}
        onDeleteAccount={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText("服务器地址"), {
      target: { value: "https://flowis.example.com" },
    });
    fireEvent.change(screen.getByLabelText("用户名"), {
      target: { value: "bob" },
    });
    fireEvent.change(screen.getByLabelText("密码"), {
      target: { value: "password-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "登录并同步" }));

    expect(
      await screen.findByRole("heading", { name: "切换账号需清空本机数据" })
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "清空本机数据并登录" })
    );

    await waitFor(() => {
      expect(onLogin).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          username: "bob",
          confirmLocalWipe: true,
        })
      );
    });
  });

  it("renders logged-in status, triggers sync, opens sessions dialog, and disables local wipe during active focus", async () => {
    const bridge = createMockBridge();
    const onSyncNow = vi.fn().mockResolvedValue(null);
    const onListSessions = vi.fn().mockResolvedValue([
      {
        id: "s1",
        deviceId: "d1",
        deviceName: "Linux 桌面端",
        createdAtMs: Date.now() - 86_400_000,
        lastUsedAtMs: Date.now() - 60_000,
        expiresAtMs: Date.now() + 86_400_000,
        isCurrent: true,
      },
      {
        id: "s2",
        deviceId: "d2",
        deviceName: "Android 客户端",
        createdAtMs: Date.now() - 86_400_000,
        lastUsedAtMs: Date.now() - 3_600_000,
        expiresAtMs: Date.now() + 86_400_000,
        isCurrent: false,
      },
    ]);
    const onRevokeSession = vi.fn().mockResolvedValue(undefined);

    render(
      <AccountView
        bridge={bridge}
        accountState={LOGGED_IN_STATE}
        syncing={false}
        syncError={null}
        isActiveFocus
        onProbeServer={vi.fn()}
        onRegister={vi.fn()}
        onLogin={vi.fn()}
        onSyncNow={onSyncNow}
        onLogout={vi.fn().mockResolvedValue(DEFAULT_ACCOUNT_STATE)}
        onChangePassword={vi.fn()}
        onListSessions={onListSessions}
        onRevokeSession={onRevokeSession}
        onDeleteAccount={vi.fn()}
      />
    );

    expect(screen.getByText("maplume")).toBeInTheDocument();
    expect(screen.getByText("已同步")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "立即同步" }));
    expect(onSyncNow).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "已登录设备" }));
    expect(await screen.findByText("Android 客户端")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "下线" }));
    await waitFor(() => {
      expect(onRevokeSession).toHaveBeenCalledWith("s2");
    });
    fireEvent.click(screen.getByRole("button", { name: "完成" }));

    fireEvent.click(screen.getByRole("button", { name: "退出登录" }));
    const wipeCheckbox = await screen.findByLabelText(/同时清除本机数据/);
    expect(wipeCheckbox).toBeDisabled();
  });

  it("renders session expired banner with re-login form and logout button", () => {
    const bridge = createMockBridge();
    render(
      <AccountView
        bridge={bridge}
        accountState={{
          ...LOGGED_IN_STATE,
          sessionExpired: true,
          lastSyncError: "登录态已过期，请重新登录",
        }}
        syncing={false}
        syncError="登录态已过期，请重新登录"
        isActiveFocus={false}
        onProbeServer={vi.fn()}
        onRegister={vi.fn()}
        onLogin={vi.fn()}
        onSyncNow={vi.fn()}
        onLogout={vi.fn()}
        onChangePassword={vi.fn()}
        onListSessions={vi.fn().mockResolvedValue([])}
        onRevokeSession={vi.fn()}
        onDeleteAccount={vi.fn()}
      />
    );

    expect(
      screen.getByText("登录态已过期，请重新登录")
    ).toBeInTheDocument();
    expect(screen.getByLabelText("用户名")).toHaveValue("maplume");
    expect(
      screen.getByRole("button", { name: "退出此账号" })
    ).toBeInTheDocument();
  });
});
