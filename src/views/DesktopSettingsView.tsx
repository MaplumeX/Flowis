import { Cloud, Info, Palette, SlidersHorizontal, TimerOff } from "lucide-react";
import type { FocusBridge } from "../lib/tauriBridge";
import type {
  AccountState,
  AuthActionResult,
  AuthDeviceSession,
  LoginAccountInput,
  RegisterAccountInput,
  ServerInfo,
} from "../types/account";
import type { AppSettings, InterruptReason, PlatformInfo } from "../types/focus";
import type { AvailableUpdateInfo, UpdateProgressPayload, UpdaterStatus } from "../lib/updater";
import { AboutView } from "./AboutView";
import { AccountView } from "./AccountView";
import { InterruptReasonsView } from "./InterruptReasonsView";
import { SettingsDisplayView } from "./SettingsDisplayView";
import { SettingsFocusView } from "./SettingsFocusView";

export type DesktopSettingsSection =
  | "focus"
  | "interrupt-reasons"
  | "display"
  | "account"
  | "about";

interface DesktopSettingsViewProps {
  activeSection: DesktopSettingsSection;
  onSelectSection: (section: DesktopSettingsSection) => void;
  bridge: FocusBridge;
  settings: AppSettings;
  interruptReasons: InterruptReason[];
  platformInfo: PlatformInfo;
  loading: boolean;
  error: string | null;
  hasUpdate: boolean;
  hasAccountAttention: boolean;
  isActiveFocus: boolean;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onCreateInterruptReason: (name: string) => Promise<InterruptReason>;
  onUpdateInterruptReason: (id: string, name: string) => Promise<InterruptReason>;
  onArchiveInterruptReason: (
    id: string,
    archived: boolean
  ) => Promise<InterruptReason>;
  onReorderInterruptReasons: (ids: string[]) => Promise<InterruptReason[]>;
  onDeleteInterruptReason: (id: string) => Promise<void>;
  onReload: () => Promise<void>;
  updater: {
    appVersion: string;
    status: UpdaterStatus;
    availableUpdate: AvailableUpdateInfo | null;
    progress: UpdateProgressPayload | null;
    errorMessage: string | null;
    lastCheckedAt: number | null;
    checkForUpdates: (opts?: { silent?: boolean }) => Promise<void>;
    startDownloadAndInstall: () => Promise<void>;
    reopenInstaller: () => Promise<void>;
    cancelDownload: () => Promise<void>;
    openPermissionSettings: () => Promise<void>;
    openExternalUrl: (url: string) => Promise<void>;
  };
  account: {
    accountState: AccountState;
    syncing: boolean;
    syncError: string | null;
    previewState: string | null;
    probeServer: (
      serverUrl: string,
      allowInsecureHttp: boolean
    ) => Promise<ServerInfo>;
    register: (input: RegisterAccountInput) => Promise<AuthActionResult>;
    login: (input: LoginAccountInput) => Promise<AuthActionResult>;
    syncNow: () => Promise<unknown>;
    logout: (clearLocalData: boolean) => Promise<unknown>;
    changePassword: (
      currentPassword: string,
      newPassword: string
    ) => Promise<void>;
    listSessions: () => Promise<AuthDeviceSession[]>;
    revokeSession: (sessionId: string) => Promise<void>;
    deleteAccount: (
      password: string,
      clearLocalData: boolean
    ) => Promise<unknown>;
  };
}

const SECTIONS: ReadonlyArray<{
  id: DesktopSettingsSection;
  label: string;
  Icon: typeof SlidersHorizontal;
}> = [
  { id: "focus", label: "计时与心流", Icon: SlidersHorizontal },
  { id: "interrupt-reasons", label: "提前结束原因", Icon: TimerOff },
  { id: "display", label: "外观与窗口", Icon: Palette },
  { id: "account", label: "账号与同步", Icon: Cloud },
  { id: "about", label: "关于 Flowis", Icon: Info },
];

// Split-pane desktop settings replaces the mobile "我的" hub + pushed back-arrow stack.
// See ADR 2026-12-20-responsive-desktop-shell-and-keyboard-focus.
export function DesktopSettingsView({
  activeSection,
  onSelectSection,
  bridge,
  settings,
  interruptReasons,
  platformInfo,
  loading,
  error,
  hasUpdate,
  hasAccountAttention,
  isActiveFocus,
  onSaveSettings,
  onCreateInterruptReason,
  onUpdateInterruptReason,
  onArchiveInterruptReason,
  onReorderInterruptReasons,
  onDeleteInterruptReason,
  onReload,
  updater,
  account,
}: DesktopSettingsViewProps) {
  return (
    <div className="mx-auto flex w-full max-w-[920px] flex-1 gap-8 pt-6 pb-10">
      <div
        role="tablist"
        aria-orientation="vertical"
        aria-label="设置分类"
        className="flex w-[180px] shrink-0 flex-col gap-0.5"
      >
        {SECTIONS.map(({ id, label, Icon }) => {
          const active = activeSection === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectSection(id)}
              className={`flex h-9 w-full items-center justify-between gap-2 rounded-[8px] px-3 text-left text-[13px] transition-colors duration-150 ${
                active
                  ? "bg-accent-subtle font-semibold text-text"
                  : "font-medium text-text-secondary hover:bg-surface-sunken/70 hover:text-text"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Icon
                  className={`h-[15px] w-[15px] shrink-0 ${
                    active ? "text-text" : "text-text-muted"
                  }`}
                  strokeWidth={active ? 2 : 1.75}
                  aria-hidden="true"
                />
                <span className="truncate">{label}</span>
              </span>
              {id === "account" && hasAccountAttention && (
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full bg-danger-cta"
                />
              )}
              {id === "about" && hasUpdate && (
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: "var(--flow-digits)" }}
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="min-w-0 flex-1 max-w-[620px] [&>div]:pt-0">
        {activeSection === "focus" ? (
          <SettingsFocusView
            bridge={bridge}
            settings={settings}
            interruptReasons={interruptReasons}
            isDesktop={platformInfo.isDesktop}
            loading={loading}
            error={error}
            onSave={onSaveSettings}
            onOpenInterruptReasons={() => onSelectSection("interrupt-reasons")}
            onReload={onReload}
          />
        ) : activeSection === "interrupt-reasons" ? (
          <InterruptReasonsView
            bridge={bridge}
            reasons={interruptReasons}
            loading={loading}
            error={error}
            onCreateReason={onCreateInterruptReason}
            onUpdateReason={onUpdateInterruptReason}
            onArchiveReason={onArchiveInterruptReason}
            onReorderReasons={onReorderInterruptReasons}
            onDeleteReason={onDeleteInterruptReason}
            onReload={onReload}
          />
        ) : activeSection === "display" ? (
          <SettingsDisplayView
            bridge={bridge}
            settings={settings}
            platformInfo={platformInfo}
            loading={loading}
            error={error}
            onSave={onSaveSettings}
            onReload={onReload}
          />
        ) : activeSection === "account" ? (
          <AccountView
            bridge={bridge}
            accountState={account.accountState}
            syncing={account.syncing}
            syncError={account.syncError}
            previewState={account.previewState}
            isActiveFocus={isActiveFocus}
            onProbeServer={account.probeServer}
            onRegister={account.register}
            onLogin={account.login}
            onSyncNow={account.syncNow}
            onLogout={account.logout}
            onChangePassword={account.changePassword}
            onListSessions={account.listSessions}
            onRevokeSession={account.revokeSession}
            onDeleteAccount={account.deleteAccount}
          />
        ) : (
          <AboutView
            bridge={bridge}
            appVersion={updater.appVersion}
            autoCheckUpdates={settings.autoCheckUpdates}
            isDesktop={platformInfo.isDesktop}
            status={updater.status}
            availableUpdate={updater.availableUpdate}
            progress={updater.progress}
            errorMessage={updater.errorMessage}
            lastCheckedAt={updater.lastCheckedAt}
            onToggleAutoCheck={async (next) => {
              await onSaveSettings({
                ...settings,
                autoCheckUpdates: next,
              });
            }}
            onCheckUpdates={() => updater.checkForUpdates({ silent: false })}
            onDownloadAndInstall={updater.startDownloadAndInstall}
            onReopenInstaller={updater.reopenInstaller}
            onCancelDownload={updater.cancelDownload}
            onOpenPermissionSettings={updater.openPermissionSettings}
            onOpenExternalUrl={updater.openExternalUrl}
          />
        )}
      </div>
    </div>
  );
}
