import { useCallback, useEffect, useRef, useState } from "react";
import {
  getPreviewStateOverride,
  isTauriRuntime,
  type FocusBridge,
} from "../lib/tauriBridge";
import {
  DEFAULT_ACCOUNT_STATE,
  type AccountState,
  type AuthActionResult,
  type AuthDeviceSession,
  type LoginAccountInput,
  type RegisterAccountInput,
  type ServerInfo,
  type SyncResult,
} from "../types/account";

const MUTATION_DEBOUNCE_MS = 2500;
const FOREGROUND_THROTTLE_MS = 15_000;

function buildPreviewAccountState(state: string | null): AccountState | null {
  const now = Date.now();
  switch (state) {
    case "logged-out":
    case "http-warning":
      return {
        ...DEFAULT_ACCOUNT_STATE,
        deviceId: "preview-device",
      };
    case "synced":
      return {
        loggedIn: true,
        serverUrl: "https://flowis.example.com",
        httpSecurity: "https",
        allowInsecureHttp: false,
        userId: "preview-user",
        username: "maplume",
        deviceId: "preview-device",
        pendingChanges: 0,
        lastSyncedAtMs: now - 2 * 60_000,
        lastSyncError: null,
        sessionExpired: false,
        lastOwnerUsername: "maplume",
      };
    case "syncing":
      return {
        loggedIn: true,
        serverUrl: "http://192.168.1.20:8080",
        httpSecurity: "lan_http",
        allowInsecureHttp: true,
        userId: "preview-user",
        username: "maplume",
        deviceId: "preview-device",
        pendingChanges: 3,
        lastSyncedAtMs: now - 20 * 60_000,
        lastSyncError: null,
        sessionExpired: false,
        lastOwnerUsername: "maplume",
      };
    case "sync-error":
      return {
        loggedIn: true,
        serverUrl: "https://flowis.example.com",
        httpSecurity: "https",
        allowInsecureHttp: false,
        userId: "preview-user",
        username: "maplume",
        deviceId: "preview-device",
        pendingChanges: 2,
        lastSyncedAtMs: now - 2 * 3_600_000,
        lastSyncError: "无法连接到服务器，请确认地址与端口可访问",
        sessionExpired: false,
        lastOwnerUsername: "maplume",
      };
    case "session-expired":
      return {
        loggedIn: true,
        serverUrl: "https://flowis.example.com",
        httpSecurity: "https",
        allowInsecureHttp: false,
        userId: "preview-user",
        username: "maplume",
        deviceId: "preview-device",
        pendingChanges: 1,
        lastSyncedAtMs: now - 86_400_000,
        lastSyncError: "登录态已过期，请重新登录",
        sessionExpired: true,
        lastOwnerUsername: "maplume",
      };
    default:
      return null;
  }
}

interface UseAccountSyncOptions {
  bridge: FocusBridge;
  settingsLoaded: boolean;
  isActiveFocus: boolean;
  onRemoteDataApplied: () => void;
}

export function useAccountSync({
  bridge,
  settingsLoaded,
  isActiveFocus,
  onRemoteDataApplied,
}: UseAccountSyncOptions) {
  const [previewState, setPreviewState] = useState<string | null>(() =>
    isTauriRuntime() ? null : getPreviewStateOverride()
  );
  const [accountState, setAccountState] = useState<AccountState>(
    DEFAULT_ACCOUNT_STATE
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncPulledCount, setLastSyncPulledCount] = useState<number>(0);

  const accountRef = useRef<AccountState>(accountState);
  const isActiveFocusRef = useRef<boolean>(isActiveFocus);
  const syncingRef = useRef<boolean>(false);
  const initialSyncDoneRef = useRef<boolean>(false);
  const deferredMutationRef = useRef<boolean>(false);
  const debounceTimerRef = useRef<number | null>(null);
  const lastAutoSyncAtRef = useRef<number>(0);
  const onRemoteRef = useRef(onRemoteDataApplied);

  useEffect(() => {
    accountRef.current = accountState;
  }, [accountState]);

  useEffect(() => {
    isActiveFocusRef.current = isActiveFocus;
  }, [isActiveFocus]);

  useEffect(() => {
    onRemoteRef.current = onRemoteDataApplied;
  }, [onRemoteDataApplied]);

  useEffect(() => {
    if (isTauriRuntime()) return;
    const onHashChange = () => setPreviewState(getPreviewStateOverride());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const refreshAccountState = useCallback(async () => {
    const preview = buildPreviewAccountState(previewState);
    if (preview) {
      setAccountState(preview);
      accountRef.current = preview;
      setSyncing(previewState === "syncing");
      syncingRef.current = previewState === "syncing";
      setSyncError(preview.lastSyncError);
      setLoading(false);
      return preview;
    }
    try {
      const next = await bridge.getAccountState();
      setAccountState(next);
      accountRef.current = next;
      setSyncError(next.lastSyncError);
      return next;
    } catch {
      return accountRef.current;
    } finally {
      setLoading(false);
    }
  }, [bridge, previewState]);

  useEffect(() => {
    void refreshAccountState();
  }, [refreshAccountState]);

  const runSync = useCallback(
    async ({ silent }: { silent: boolean }): Promise<SyncResult | null> => {
      if (buildPreviewAccountState(previewState)) return null;
      const cur = accountRef.current;
      if (!cur.loggedIn || cur.sessionExpired) return null;
      if (silent && isActiveFocusRef.current) {
        deferredMutationRef.current = true;
        return null;
      }
      if (syncingRef.current) return null;

      syncingRef.current = true;
      setSyncing(true);
      if (!silent) setSyncError(null);
      try {
        const result = await bridge.syncNow();
        setAccountState(result.accountState);
        accountRef.current = result.accountState;
        setSyncError(null);
        setLastSyncPulledCount(result.pulledCount);
        lastAutoSyncAtRef.current = Date.now();
        if (result.pulledCount > 0) {
          onRemoteRef.current();
        }
        return result;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "同步失败，请稍后重试";
        if (!silent) {
          setSyncError(msg);
        }
        try {
          const latest = await bridge.getAccountState();
          setAccountState(latest);
          accountRef.current = latest;
          if (!silent || latest.sessionExpired) {
            setSyncError(latest.lastSyncError ?? msg);
          }
        } catch {
          if (!silent) setSyncError(msg);
        }
        return null;
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    },
    [bridge, previewState]
  );

  // Trigger a single idle startup sync once settings and account state are ready.
  useEffect(() => {
    if (
      buildPreviewAccountState(previewState) ||
      loading ||
      !settingsLoaded ||
      isActiveFocus ||
      initialSyncDoneRef.current
    ) {
      return;
    }
    if (accountState.loggedIn && !accountState.sessionExpired) {
      initialSyncDoneRef.current = true;
      void runSync({ silent: true });
    }
  }, [
    accountState.loggedIn,
    accountState.sessionExpired,
    isActiveFocus,
    loading,
    previewState,
    runSync,
    settingsLoaded,
  ]);

  // Flush any mutation or foreground sync deferred while a focus session was running.
  useEffect(() => {
    if (buildPreviewAccountState(previewState)) return;
    if (isActiveFocus) {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
        deferredMutationRef.current = true;
      }
      return;
    }
    if (
      deferredMutationRef.current &&
      accountRef.current.loggedIn &&
      !accountRef.current.sessionExpired
    ) {
      deferredMutationRef.current = false;
      void runSync({ silent: true });
    }
  }, [isActiveFocus, previewState, runSync]);

  // Sync when returning to foreground while idle (throttled to avoid request spam).
  useEffect(() => {
    if (buildPreviewAccountState(previewState)) return;
    const maybeSyncForeground = () => {
      if (isActiveFocusRef.current) return;
      if (!accountRef.current.loggedIn || accountRef.current.sessionExpired) {
        return;
      }
      if (Date.now() - lastAutoSyncAtRef.current < FOREGROUND_THROTTLE_MS) {
        return;
      }
      void runSync({ silent: true });
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") maybeSyncForeground();
    };
    window.addEventListener("focus", maybeSyncForeground);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", maybeSyncForeground);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [previewState, runSync]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // Auto-sync mutations strictly during idle phase with 2.5s debounce coalescing.
  // See ADR 2026-12-19-self-hosted-account-and-sync.
  const scheduleMutationSync = useCallback(() => {
    if (buildPreviewAccountState(previewState)) return;
    if (!accountRef.current.loggedIn || accountRef.current.sessionExpired) {
      return;
    }
    if (isActiveFocusRef.current) {
      deferredMutationRef.current = true;
      return;
    }
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      if (isActiveFocusRef.current) {
        deferredMutationRef.current = true;
        return;
      }
      void runSync({ silent: true });
    }, MUTATION_DEBOUNCE_MS);
  }, [previewState, runSync]);

  const probeServer = useCallback(
    async (serverUrl: string, allowInsecureHttp: boolean): Promise<ServerInfo> => {
      return bridge.probeSyncServer(serverUrl, allowInsecureHttp);
    },
    [bridge]
  );

  const register = useCallback(
    async (input: RegisterAccountInput): Promise<AuthActionResult> => {
      const res = await bridge.registerAccount(input);
      if (res.status === "ok" && res.accountState) {
        setAccountState(res.accountState);
        accountRef.current = res.accountState;
        setSyncError(res.accountState.lastSyncError);
        initialSyncDoneRef.current = true;
        if ((res.syncResult?.pulledCount ?? 0) > 0 || input.confirmLocalWipe) {
          onRemoteRef.current();
        }
      }
      return res;
    },
    [bridge]
  );

  const login = useCallback(
    async (input: LoginAccountInput): Promise<AuthActionResult> => {
      const res = await bridge.loginAccount(input);
      if (res.status === "ok" && res.accountState) {
        setAccountState(res.accountState);
        accountRef.current = res.accountState;
        setSyncError(res.accountState.lastSyncError);
        initialSyncDoneRef.current = true;
        if ((res.syncResult?.pulledCount ?? 0) > 0 || input.confirmLocalWipe) {
          onRemoteRef.current();
        }
      }
      return res;
    },
    [bridge]
  );

  const logout = useCallback(
    async (clearLocalData: boolean): Promise<AccountState> => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      deferredMutationRef.current = false;
      const next = await bridge.logoutAccount(clearLocalData);
      setAccountState(next);
      accountRef.current = next;
      setSyncError(null);
      if (clearLocalData) {
        onRemoteRef.current();
      }
      return next;
    },
    [bridge]
  );

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      await bridge.changeAccountPassword(currentPassword, newPassword);
    },
    [bridge]
  );

  const listSessions = useCallback(async (): Promise<AuthDeviceSession[]> => {
    return bridge.listAccountSessions();
  }, [bridge]);

  const revokeSession = useCallback(
    async (sessionId: string) => {
      await bridge.revokeAccountSession(sessionId);
    },
    [bridge]
  );

  const deleteAccount = useCallback(
    async (password: string, clearLocalData: boolean): Promise<AccountState> => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      deferredMutationRef.current = false;
      const next = await bridge.deleteAccount(password, clearLocalData);
      setAccountState(next);
      accountRef.current = next;
      setSyncError(null);
      if (clearLocalData) {
        onRemoteRef.current();
      }
      return next;
    },
    [bridge]
  );

  return {
    accountState,
    loading,
    syncing,
    syncError,
    lastSyncPulledCount,
    previewState,
    refreshAccountState,
    syncNow: () => runSync({ silent: false }),
    scheduleMutationSync,
    probeServer,
    register,
    login,
    logout,
    changePassword,
    listSessions,
    revokeSession,
    deleteAccount,
  };
}
