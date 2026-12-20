import { getVersion } from "@tauri-apps/api/app";

export const REPO_URL = "https://github.com/MaplumeX/Flowis";
export const ISSUES_URL = `${REPO_URL}/issues`;
export const RELEASES_URL = `${REPO_URL}/releases`;
export const RELEASE_MANIFEST_URL = `${RELEASES_URL}/latest/download/latest.json`;

export const AUTO_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const LAST_UPDATE_CHECK_KEY = "flowis:last-update-check-ms";
export const DISMISSED_UPDATE_VERSION_KEY = "flowis:dismissed-update-version";

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export interface UpdateCheckResult {
  supported: boolean;
  latestVersion: string | null;
  pubDate: string | null;
  notes: string | null;
  apkUrl: string | null;
  sha256: string | null;
  size: number | null;
  releasePageUrl: string | null;
}

export interface AvailableUpdateInfo {
  version: string;
  pubDate: string | null;
  notes: string;
  apkUrl: string;
  sha256: string;
  size: number | null;
  releasePageUrl: string;
}

export interface UpdateProgressPayload {
  phase: "downloading" | "verifying" | "ready";
  downloadedBytes: number;
  totalBytes: number;
}

export interface InstallLaunchResult {
  status:
    | "installer_launched"
    | "restart_required"
    | "needs_permission"
    | "cancelled"
    | "unsupported";
}

export type UpdaterStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "needs-permission"
  | "downloading"
  | "verifying"
  | "ready"
  | "error"
  | "unsupported";

export function parseSemver(value: string): [number, number, number] | null {
  const normalized = value.trim().replace(/^v/, "");
  const match = normalized.match(SEMVER_RE);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  if (!parseSemver(candidate) || !parseSemver(current)) return false;
  return compareSemver(candidate, current) > 0;
}

export function readLastCheckAt(storage: Storage | null = safeLocalStorage()): number | null {
  if (!storage) return null;
  const raw = storage.getItem(LAST_UPDATE_CHECK_KEY);
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function writeLastCheckAt(
  timestampMs: number,
  storage: Storage | null = safeLocalStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(LAST_UPDATE_CHECK_KEY, String(Math.round(timestampMs)));
  } catch {
    // Ignore quota/storage errors in restricted WebViews.
  }
}

export function shouldAutoCheck(
  nowMs: number,
  lastCheckMs: number | null,
  intervalMs: number = AUTO_CHECK_INTERVAL_MS,
): boolean {
  if (lastCheckMs === null || lastCheckMs <= 0) return true;
  if (nowMs < lastCheckMs) return true;
  return nowMs - lastCheckMs >= intervalMs;
}

export function readDismissedVersion(
  storage: Storage | null = safeLocalStorage(),
): string | null {
  if (!storage) return null;
  return storage.getItem(DISMISSED_UPDATE_VERSION_KEY);
}

export function writeDismissedVersion(
  version: string,
  storage: Storage | null = safeLocalStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(DISMISSED_UPDATE_VERSION_KEY, version);
  } catch {
    // Ignore storage errors.
  }
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}

export function formatReleaseDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatCheckTime(timestampMs: number | null, nowMs: number = Date.now()): string {
  if (!timestampMs) return "尚未检查";
  const target = new Date(timestampMs);
  const now = new Date(nowMs);
  const hh = String(target.getHours()).padStart(2, "0");
  const mm = String(target.getMinutes()).padStart(2, "0");
  const sameDay =
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate();
  if (sameDay) return `今天 ${hh}:${mm}`;
  const m = target.getMonth() + 1;
  const d = target.getDate();
  return `${m}月${d}日 ${hh}:${mm}`;
}

export function mapUpdateError(raw: unknown): string {
  const message = raw instanceof Error ? raw.message : String(raw ?? "");
  if (message.includes("MANIFEST_NOT_FOUND")) {
    return "暂未找到可自动更新的发布清单，可前往 GitHub Releases 查看版本。";
  }
  if (message.includes("SHA256_MISMATCH")) {
    return "安装包校验未通过，已自动删除损坏文件，请重试或前往浏览器下载。";
  }
  if (/signature|minisign|校验失败/i.test(message)) {
    return "更新包签名校验未通过，已中止安装，请重试或前往 GitHub Releases 手动下载。";
  }
  if (/404|not found/i.test(message)) {
    return "暂未找到可自动更新的桌面发布清单，可前往 GitHub Releases 查看版本。";
  }
  if (/timeout|timed out/i.test(message)) {
    return "连接更新服务器超时，请检查网络后重试。";
  }
  if (/unable to resolve host|failed to connect|network/i.test(message)) {
    return "当前网络无法连接到 GitHub，请稍后重试或使用浏览器下载。";
  }
  return message.trim() || "检查或下载更新失败，请稍后重试。";
}

export async function getAppVersion(isTauri: boolean): Promise<string> {
  if (isTauri) {
    try {
      const version = await getVersion();
      if (parseSemver(version)) return version;
    } catch {
      // Fall through to build-time injected version.
    }
  }
  return typeof __APP_VERSION__ === "string" && __APP_VERSION__
    ? __APP_VERSION__
    : "0.1.0";
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}
