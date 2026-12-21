import { useEffect, useId, useMemo, useState } from "react";
import { LayoutGroup, motion } from "motion/react";
import {
  AlertCircle,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  KeyRound,
  Trash2,
} from "lucide-react";
import { AccountSessionsDialog } from "../components/AccountSessionsDialog";
import { AccountSwitchDialog } from "../components/AccountSwitchDialog";
import { ChangePasswordDialog } from "../components/ChangePasswordDialog";
import { Checkbox } from "../components/Checkbox";
import { DeleteAccountDialog } from "../components/DeleteAccountDialog";
import { LogoutConfirmSheet } from "../components/LogoutConfirmSheet";
import { hapticTap } from "../lib/haptics";
import { INDICATOR_SPRING, SNAPPY_TAP } from "../lib/motion";
import {
  classifyMockServerUrl,
  type FocusBridge,
} from "../lib/tauriBridge";
import type {
  AccountState,
  AuthActionResult,
  AuthDeviceSession,
  HttpSecurityLevel,
  LoginAccountInput,
  RegisterAccountInput,
  ServerInfo,
} from "../types/account";

interface AccountViewProps {
  bridge: FocusBridge;
  accountState: AccountState;
  syncing: boolean;
  syncError: string | null;
  previewState?: string | null;
  isActiveFocus: boolean;
  onProbeServer: (
    serverUrl: string,
    allowInsecureHttp: boolean
  ) => Promise<ServerInfo>;
  onRegister: (input: RegisterAccountInput) => Promise<AuthActionResult>;
  onLogin: (input: LoginAccountInput) => Promise<AuthActionResult>;
  onSyncNow: () => Promise<unknown>;
  onLogout: (clearLocalData: boolean) => Promise<unknown>;
  onChangePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<void>;
  onListSessions: () => Promise<AuthDeviceSession[]>;
  onRevokeSession: (sessionId: string) => Promise<void>;
  onDeleteAccount: (
    password: string,
    clearLocalData: boolean
  ) => Promise<unknown>;
}

function formatSyncTime(tsMs: number | null): string {
  if (!tsMs) return "尚未同步";
  const diffSec = Math.floor((Date.now() - tsMs) / 1000);
  if (diffSec < 60) return "刚刚";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const d = new Date(tsMs);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

function detectHttpSecurity(rawUrl: string): HttpSecurityLevel | null {
  if (!rawUrl.trim().toLowerCase().startsWith("http")) return null;
  try {
    return classifyMockServerUrl(rawUrl).httpSecurity;
  } catch {
    return null;
  }
}

export function AccountView({
  bridge,
  accountState,
  syncing,
  syncError,
  previewState = null,
  isActiveFocus,
  onProbeServer,
  onRegister,
  onLogin,
  onSyncNow,
  onLogout,
  onChangePassword,
  onListSessions,
  onRevokeSession,
  onDeleteAccount,
}: AccountViewProps) {
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [serverUrl, setServerUrl] = useState<string>(() =>
    previewState === "http-warning"
      ? "http://192.168.1.20:8080"
      : (accountState.serverUrl ?? "")
  );
  const [allowInsecureHttp, setAllowInsecureHttp] = useState<boolean>(
    accountState.allowInsecureHttp
  );
  const [username, setUsername] = useState<string>(
    accountState.sessionExpired ? (accountState.username ?? "") : ""
  );
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [showInviteInput, setShowInviteInput] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [probing, setProbing] = useState(false);
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [urlExpanded, setUrlExpanded] = useState(false);

  const [switchPending, setSwitchPending] = useState<{
    previousUsername: string | null;
    targetUsername: string | null;
    kind: "login" | "register";
  } | null>(null);
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [sessionsDialogOpen, setSessionsDialogOpen] = useState(false);
  const [logoutSheetOpen, setLogoutSheetOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const serverInputId = useId();
  const httpCheckId = useId();
  const userInputId = useId();
  const pwInputId = useId();
  const confirmPwId = useId();
  const inviteId = useId();
  const modeGroupId = useId();

  useEffect(() => {
    if (previewState === "http-warning") {
      setServerUrl("http://192.168.1.20:8080");
      setAllowInsecureHttp(false);
      setServerInfo(null);
      setProbeError(null);
    } else if (previewState === "logged-out") {
      setServerUrl("");
      setAllowInsecureHttp(false);
      setServerInfo(null);
      setProbeError(null);
    } else if (accountState.sessionExpired && accountState.serverUrl) {
      setServerUrl(accountState.serverUrl);
      setAllowInsecureHttp(accountState.allowInsecureHttp);
      if (accountState.username) setUsername(accountState.username);
    }
  }, [
    accountState.allowInsecureHttp,
    accountState.serverUrl,
    accountState.sessionExpired,
    accountState.username,
    previewState,
  ]);

  const liveHttpSecurity = useMemo(
    () => detectHttpSecurity(serverUrl),
    [serverUrl]
  );
  const isHttp =
    liveHttpSecurity === "lan_http" || liveHttpSecurity === "public_http";
  const registrationDisabled = serverInfo?.registrationAllowed === false;
  const effectiveInviteVisible =
    showInviteInput || Boolean(serverInfo?.inviteCodeRequired);

  const handleProbe = async () => {
    if (probing) return;
    hapticTap(bridge);
    setProbing(true);
    setProbeError(null);
    setServerInfo(null);
    try {
      const info = await onProbeServer(serverUrl, allowInsecureHttp);
      setServerInfo(info);
      setServerUrl(info.normalizedUrl);
      if (!info.registrationAllowed && authMode === "register") {
        setAuthMode("login");
      }
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : "检测服务器失败");
    } finally {
      setProbing(false);
    }
  };

  const submitAuth = async (
    kind: "login" | "register",
    confirmLocalWipe: boolean
  ) => {
    const common = {
      serverUrl: serverUrl.trim(),
      allowInsecureHttp,
      username: username.trim(),
      password,
      confirmLocalWipe,
    };
    const res =
      kind === "register"
        ? await onRegister({
            ...common,
            inviteCode: inviteCode.trim() || null,
          })
        : await onLogin(common);

    if (res.status === "requires_local_wipe_confirmation") {
      setSwitchPending({
        previousUsername: res.previousUsername,
        targetUsername: res.targetUsername,
        kind,
      });
      return;
    }

    setPassword("");
    setConfirmPassword("");
    setInviteCode("");
    setFormError(null);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    if (!serverUrl.trim()) {
      setFormError("请输入服务器地址");
      return;
    }
    if (isHttp && !allowInsecureHttp) {
      setFormError("请先勾选允许明文 HTTP 连接，或改用 HTTPS 地址");
      return;
    }
    if (!username.trim()) {
      setFormError("请输入用户名");
      return;
    }
    if (!password) {
      setFormError("请输入密码");
      return;
    }
    if (authMode === "register") {
      if (password.length < 8 || password.length > 128) {
        setFormError("密码长度需在 8–128 个字符之间");
        return;
      }
      if (password !== confirmPassword) {
        setFormError("两次输入的密码不一致");
        return;
      }
    }

    hapticTap(bridge);
    setSubmitting(true);
    try {
      await submitAuth(authMode, false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "操作失败，请重试");
    } finally {
      setSubmitting(false);
    }
  };

  const showLoggedInView =
    accountState.loggedIn && !accountState.sessionExpired;
  const activeSyncError = syncError || accountState.lastSyncError;

  if (showLoggedInView) {
    const initialChar = (accountState.username?.trim().charAt(0) || "F").toUpperCase();
    const syncHeadline = syncing
      ? "正在同步…"
      : activeSyncError
        ? "同步暂不可用"
        : accountState.pendingChanges > 0
          ? `有 ${accountState.pendingChanges} 条待同步`
          : "已同步";

    return (
      <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-6 pt-4 pb-8">
        {noticeMessage && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 rounded-md border border-success-border bg-success-subtle px-4 py-3 text-xs font-medium text-success-fg"
          >
            <div className="flex items-center gap-2">
              <Check className="h-4 w-4 shrink-0" strokeWidth={2.2} />
              <span>{noticeMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setNoticeMessage(null)}
              className="shrink-0 rounded-full px-2 py-0.5 text-xs hover:bg-surface-raised/60"
            >
              知道了
            </button>
          </div>
        )}

        {/* Account overview card */}
        <section aria-label="账号概览" className="surface-card p-4">
          <div className="flex items-center gap-3.5">
            <span
              aria-hidden="true"
              className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-lg font-semibold text-text"
            >
              {initialChar}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-base font-semibold text-text">
                  {accountState.username || "已登录用户"}
                </p>
                {accountState.httpSecurity &&
                  accountState.httpSecurity !== "https" && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border-strong bg-surface-sunken px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                      <ShieldAlert className="h-3 w-3" strokeWidth={2} />
                      未加密 HTTP
                    </span>
                  )}
              </div>
              {accountState.serverUrl && (
                <button
                  type="button"
                  title={accountState.serverUrl}
                  onClick={() => setUrlExpanded((v) => !v)}
                  className={`mt-0.5 max-w-full text-left text-xs text-text-muted transition-colors duration-150 hover:text-text-secondary ${
                    urlExpanded ? "break-all" : "block truncate"
                  }`}
                >
                  {accountState.serverUrl}
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Sync status card */}
        <section aria-label="云端同步">
          <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
            云端同步
          </h2>
          <div className="surface-card flex flex-col gap-4 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {syncing ? (
                    <Loader2
                      className="h-4 w-4 shrink-0 animate-spin text-text-secondary"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  ) : activeSyncError ? (
                    <AlertCircle
                      className="h-4 w-4 shrink-0 text-danger-fg"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  ) : (
                    <Check
                      className="h-4 w-4 shrink-0 text-success-fg"
                      strokeWidth={2.2}
                      aria-hidden="true"
                    />
                  )}
                  <p className="text-sm font-semibold text-text">
                    {syncHeadline}
                  </p>
                </div>
                <p className="tabular-digits mt-1 text-xs text-text-muted">
                  上次同步：{formatSyncTime(accountState.lastSyncedAtMs)}
                </p>
              </div>

              {!activeSyncError && (
                <motion.button
                  type="button"
                  disabled={syncing}
                  whileTap={SNAPPY_TAP}
                  onClick={() => {
                    hapticTap(bridge);
                    void onSyncNow();
                  }}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-accent-fg transition-opacity duration-150 hover:opacity-90 disabled:opacity-50 md:min-h-[34px] md:rounded-[8px] md:px-3.5"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
                    strokeWidth={2}
                  />
                  <span>{syncing ? "同步中" : "立即同步"}</span>
                </motion.button>
              )}
            </div>

            {activeSyncError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-3 rounded-md border border-danger-border bg-danger-subtle px-3.5 py-3 text-xs text-danger-fg"
              >
                <span className="min-w-0 leading-relaxed">{activeSyncError}</span>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => {
                    hapticTap(bridge);
                    void onSyncNow();
                  }}
                  className="shrink-0 rounded-full bg-surface-raised px-3.5 py-1.5 text-xs font-semibold text-danger-fg transition-opacity duration-150 hover:opacity-90 md:rounded-[8px]"
                >
                  重试
                </button>
              </div>
            )}

            <p className="text-xs leading-relaxed text-text-muted">
              专注进行中暂停自动同步，结束后自动上传，不打断心流。仅同步事项、专注记录与跨设备偏好，进行中计时与设备显示设置保持本地独立。
            </p>
          </div>
        </section>

        {/* Security & management card */}
        <section aria-label="安全与管理">
          <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
            安全与管理
          </h2>
          <div className="surface-card flex flex-col divide-y divide-border overflow-hidden">
            <button
              type="button"
              onClick={() => {
                hapticTap(bridge);
                setPasswordDialogOpen(true);
              }}
              className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-surface-sunken/60"
            >
              <div className="flex items-center gap-3">
                <KeyRound
                  className="h-4 w-4 text-text-secondary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-sm font-medium text-text">修改密码</span>
              </div>
              <ChevronRight
                className="h-4 w-4 text-text-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={() => {
                hapticTap(bridge);
                setSessionsDialogOpen(true);
              }}
              className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-surface-sunken/60"
            >
              <div className="flex items-center gap-3">
                <Smartphone
                  className="h-4 w-4 text-text-secondary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-sm font-medium text-text">已登录设备</span>
              </div>
              <ChevronRight
                className="h-4 w-4 text-text-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={() => {
                hapticTap(bridge);
                setLogoutSheetOpen(true);
              }}
              className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-surface-sunken/60"
            >
              <div className="flex items-center gap-3">
                <LogOut
                  className="h-4 w-4 text-text-secondary"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-sm font-medium text-text">退出登录</span>
              </div>
              <ChevronRight
                className="h-4 w-4 text-text-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={() => {
                hapticTap(bridge);
                setDeleteDialogOpen(true);
              }}
              className="flex min-h-[54px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-danger-subtle/50"
            >
              <div className="flex items-center gap-3">
                <Trash2
                  className="h-4 w-4 text-danger-fg"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-sm font-medium text-danger-fg">
                  注销账号
                </span>
              </div>
              <ChevronRight
                className="h-4 w-4 text-danger-fg/70"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          </div>
        </section>

        <ChangePasswordDialog
          open={passwordDialogOpen}
          bridge={bridge}
          onSubmit={onChangePassword}
          onSuccess={() => setNoticeMessage("密码已更新，其他设备需重新登录。")}
          onClose={() => setPasswordDialogOpen(false)}
        />
        <AccountSessionsDialog
          open={sessionsDialogOpen}
          bridge={bridge}
          onListSessions={onListSessions}
          onRevokeSession={onRevokeSession}
          onClose={() => setSessionsDialogOpen(false)}
        />
        <LogoutConfirmSheet
          open={logoutSheetOpen}
          bridge={bridge}
          username={accountState.username}
          isActiveFocus={isActiveFocus}
          onConfirm={async (clearLocal) => {
            await onLogout(clearLocal);
          }}
          onClose={() => setLogoutSheetOpen(false)}
        />
        <DeleteAccountDialog
          open={deleteDialogOpen}
          bridge={bridge}
          username={accountState.username}
          isActiveFocus={isActiveFocus}
          onConfirm={async (pw, clearLocal) => {
            await onDeleteAccount(pw, clearLocal);
          }}
          onClose={() => setDeleteDialogOpen(false)}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-6 pt-4 pb-8">
      {accountState.sessionExpired && (
        <div
          role="alert"
          className="flex flex-col gap-2.5 rounded-md border border-danger-border bg-danger-subtle px-4 py-3.5 text-xs text-danger-fg"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
            <div className="min-w-0">
              <p className="font-semibold">登录态已过期，请重新登录</p>
              <p className="mt-0.5 leading-relaxed">
                本机记录与事项完整保留。重新输入密码登录即可继续同步。
              </p>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                hapticTap(bridge);
                setLogoutSheetOpen(true);
              }}
              className="rounded-full bg-surface-raised px-3 py-1 text-xs font-medium text-danger-fg transition-opacity duration-150 hover:opacity-90"
            >
              退出此账号
            </button>
          </div>
        </div>
      )}

      {/* Server configuration card */}
      <section aria-label="自建服务器">
        <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
          自建服务器
        </h2>
        <div className="surface-card flex flex-col gap-3 p-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={serverInputId}
              className="text-sm font-medium text-text"
            >
              服务器地址
            </label>
            <div className="flex items-center gap-2">
              <input
                id={serverInputId}
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                placeholder="https://flowis.example.com"
                value={serverUrl}
                onChange={(e) => {
                  setServerUrl(e.target.value);
                  setServerInfo(null);
                  setProbeError(null);
                  setFormError(null);
                }}
                className="h-11 min-w-0 flex-1 rounded-md border border-border-strong bg-surface px-3 text-sm text-text placeholder:text-text-muted transition-colors duration-150 focus:border-text md:h-9 md:rounded-[8px]"
                style={{ boxShadow: "var(--shadow-inset)" }}
              />
              <motion.button
                type="button"
                disabled={probing || !serverUrl.trim()}
                whileTap={SNAPPY_TAP}
                onClick={() => void handleProbe()}
                className="inline-flex h-11 shrink-0 items-center justify-center rounded-full bg-surface-sunken px-4 text-xs font-semibold text-text transition-colors duration-150 hover:bg-border disabled:cursor-not-allowed disabled:opacity-50 md:h-9 md:rounded-[8px] md:px-3.5"
              >
                {probing ? "检测中…" : "检测"}
              </motion.button>
            </div>
          </div>

          {isHttp && (
            <div
              className={
                liveHttpSecurity === "public_http"
                  ? "flex flex-col gap-2.5 rounded-md border border-danger-border bg-danger-subtle px-3.5 py-3 text-xs text-danger-fg"
                  : "flex flex-col gap-2.5 rounded-md border border-border-strong bg-surface-sunken px-3.5 py-3 text-xs text-text-secondary"
              }
            >
              <div className="flex items-start gap-2">
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <p className="leading-relaxed">
                  {liveHttpSecurity === "public_http"
                    ? "当前为公网未加密 HTTP 地址，账号密码与记录将以明文传输。强烈建议配置反向代理 HTTPS。"
                    : "当前为局域网 / Tailscale 未加密 HTTP 地址，建议仅在可信私网内使用。"}
                </p>
              </div>
              <label
                htmlFor={httpCheckId}
                className="flex cursor-pointer items-center gap-2 font-medium"
              >
                <Checkbox
                  id={httpCheckId}
                  checked={allowInsecureHttp}
                  variant={liveHttpSecurity === "public_http" ? "danger" : "default"}
                  onChange={(checked) => setAllowInsecureHttp(checked)}
                />
                <span>允许明文 HTTP 连接</span>
              </label>
            </div>
          )}

          {serverInfo && (
            <div className="flex items-center gap-2 rounded-md border border-success-border bg-success-subtle px-3.5 py-2.5 text-xs font-medium text-success-fg">
              <Check className="h-4 w-4 shrink-0" strokeWidth={2.2} />
              <span>
                已连接 Flowis 同步服务 v{serverInfo.serverVersion}
                {serverInfo.registrationAllowed
                  ? serverInfo.inviteCodeRequired
                    ? "（需邀请码注册）"
                    : "（开放注册）"
                  : "（已关闭注册）"}
              </span>
            </div>
          )}

          {probeError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-subtle px-3.5 py-2.5 text-xs text-danger-fg"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
              <span className="leading-relaxed">{probeError}</span>
            </div>
          )}
        </div>
      </section>

      {/* Login / Register form card */}
      <section aria-label="登录或注册">
        <div className="surface-card p-4">
          <LayoutGroup id={`account-mode-${modeGroupId}`}>
            <div className="grid grid-cols-2 gap-1 rounded-md bg-surface-sunken p-1 md:rounded-[8px] md:p-0.5">
              {(
                [
                  { value: "login", label: "登录" },
                  { value: "register", label: "注册" },
                ] as const
              ).map((opt) => {
                const active = authMode === opt.value;
                const disabled =
                  opt.value === "register" && registrationDisabled;
                return (
                  <motion.button
                    key={opt.value}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      setAuthMode(opt.value);
                      setFormError(null);
                    }}
                    className={`relative min-h-[42px] rounded-md px-2 text-xs transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 md:min-h-[34px] md:rounded-[6px] ${
                      active
                        ? "font-semibold text-text"
                        : "font-medium text-text-secondary hover:text-text"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layout="position"
                        layoutId="account-mode-thumb"
                        layoutDependency={authMode}
                        transition={INDICATOR_SPRING}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-md bg-surface-raised md:rounded-[6px]"
                        style={{ boxShadow: "var(--shadow-sm)" }}
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </motion.button>
                );
              })}
            </div>
          </LayoutGroup>

          {registrationDisabled && (
            <p className="mt-2.5 text-xs text-text-muted">
              当前服务器已关闭新用户注册，请使用已有账号登录。
            </p>
          )}

          <form onSubmit={handleAuthSubmit} className="mt-4 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={userInputId}
                className="text-xs font-medium text-text-secondary"
              >
                用户名
              </label>
              <input
                id={userInputId}
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                placeholder="3–32 位字母、数字或 _ . - @"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-sm text-text placeholder:text-text-muted transition-colors duration-150 focus:border-text"
                style={{ boxShadow: "var(--shadow-inset)" }}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={pwInputId}
                className="text-xs font-medium text-text-secondary"
              >
                密码
              </label>
              <div className="relative">
                <input
                  id={pwInputId}
                  type={showPassword ? "text" : "password"}
                  autoComplete={
                    authMode === "register"
                      ? "new-password"
                      : "current-password"
                  }
                  placeholder={authMode === "register" ? "至少 8 个字符" : "输入密码"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-11 w-full rounded-md border border-border-strong bg-surface pr-11 pl-3 text-sm text-text placeholder:text-text-muted transition-colors duration-150 focus:border-text"
                  style={{ boxShadow: "var(--shadow-inset)" }}
                />
                <button
                  type="button"
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-0 top-0 inline-flex h-11 w-11 items-center justify-center rounded-md text-text-muted transition-colors duration-150 hover:text-text"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={1.75} />
                  )}
                </button>
              </div>
            </div>

            {authMode === "register" && (
              <>
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor={confirmPwId}
                    className="text-xs font-medium text-text-secondary"
                  >
                    确认密码
                  </label>
                  <input
                    id={confirmPwId}
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="再次输入密码"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-sm text-text placeholder:text-text-muted transition-colors duration-150 focus:border-text"
                    style={{ boxShadow: "var(--shadow-inset)" }}
                  />
                </div>

                {effectiveInviteVisible ? (
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor={inviteId}
                      className="text-xs font-medium text-text-secondary"
                    >
                      邀请码
                      {serverInfo?.inviteCodeRequired ? "（必填）" : "（可选）"}
                    </label>
                    <input
                      id={inviteId}
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      placeholder="输入管理员提供的邀请码"
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value)}
                      className="h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-sm text-text placeholder:text-text-muted transition-colors duration-150 focus:border-text"
                      style={{ boxShadow: "var(--shadow-inset)" }}
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowInviteInput(true)}
                    className="w-fit text-xs font-medium text-text-secondary underline-offset-4 hover:text-text hover:underline"
                  >
                    填写邀请码（如服务器已开启）
                  </button>
                )}
              </>
            )}

            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-subtle px-3.5 py-2.5 text-xs text-danger-fg"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={2}
                />
                <span className="leading-relaxed">{formError}</span>
              </div>
            )}

            <motion.button
              type="submit"
              disabled={submitting}
              whileTap={SNAPPY_TAP}
              className="mt-1 inline-flex min-h-[46px] w-full items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-opacity duration-150 hover:opacity-90 disabled:opacity-50 md:min-h-[38px] md:rounded-[8px]"
            >
              {submitting
                ? authMode === "register"
                  ? "正在注册…"
                  : "正在登录…"
                : authMode === "register"
                  ? "注册并同步"
                  : "登录并同步"}
            </motion.button>
          </form>
        </div>
      </section>

      <p className="px-2 text-xs leading-relaxed text-text-muted">
        不登录也可完整使用所有计时与统计功能。登录后本机事项与记录将自动与云端合并，并支持通过 Docker 在自有 NAS 或服务器上部署同步后端。
      </p>

      <AccountSwitchDialog
        open={Boolean(switchPending)}
        bridge={bridge}
        previousUsername={switchPending?.previousUsername ?? null}
        targetUsername={switchPending?.targetUsername ?? null}
        isActiveFocus={isActiveFocus}
        onConfirm={async () => {
          if (!switchPending) return;
          await submitAuth(switchPending.kind, true);
        }}
        onClose={() => setSwitchPending(null)}
      />

      <LogoutConfirmSheet
        open={logoutSheetOpen}
        bridge={bridge}
        username={accountState.username}
        isActiveFocus={isActiveFocus}
        onConfirm={async (clearLocal) => {
          await onLogout(clearLocal);
        }}
        onClose={() => setLogoutSheetOpen(false)}
      />
    </div>
  );
}
