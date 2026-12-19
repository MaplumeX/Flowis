export type HttpSecurityLevel = "https" | "lan_http" | "public_http";

export interface AccountState {
  loggedIn: boolean;
  serverUrl: string | null;
  httpSecurity: HttpSecurityLevel | null;
  allowInsecureHttp: boolean;
  userId: string | null;
  username: string | null;
  deviceId: string;
  pendingChanges: number;
  lastSyncedAtMs: number | null;
  lastSyncError: string | null;
  sessionExpired: boolean;
  lastOwnerUsername: string | null;
}

export interface ServerInfo {
  service: string;
  apiVersion: number;
  serverVersion: string;
  registrationAllowed: boolean;
  inviteCodeRequired: boolean;
  normalizedUrl: string;
  httpSecurity: HttpSecurityLevel;
}

export interface SyncResult {
  pushedCount: number;
  pulledCount: number;
  latestSeq: number;
  syncedAtMs: number;
  accountState: AccountState;
}

export interface AuthActionResult {
  status: "ok" | "requires_local_wipe_confirmation";
  previousUsername: string | null;
  targetUsername: string | null;
  accountState: AccountState | null;
  syncResult: SyncResult | null;
}

export interface AuthDeviceSession {
  id: string;
  deviceId: string;
  deviceName: string;
  createdAtMs: number;
  lastUsedAtMs: number;
  expiresAtMs: number;
  isCurrent: boolean;
}

export interface RegisterAccountInput {
  serverUrl: string;
  allowInsecureHttp: boolean;
  username: string;
  password: string;
  inviteCode?: string | null;
  deviceName?: string | null;
  confirmLocalWipe?: boolean;
}

export interface LoginAccountInput {
  serverUrl: string;
  allowInsecureHttp: boolean;
  username: string;
  password: string;
  deviceName?: string | null;
  confirmLocalWipe?: boolean;
}

export const DEFAULT_ACCOUNT_STATE: AccountState = {
  loggedIn: false,
  serverUrl: null,
  httpSecurity: null,
  allowInsecureHttp: false,
  userId: null,
  username: null,
  deviceId: "local-device",
  pendingChanges: 0,
  lastSyncedAtMs: null,
  lastSyncError: null,
  sessionExpired: false,
  lastOwnerUsername: null,
};
