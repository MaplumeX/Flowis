import { motion } from "motion/react";
import {
  AlertCircle,
  Check,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { hapticTap } from "../lib/haptics";
import { SNAPPY_TAP } from "../lib/motion";
import type { FocusBridge } from "../lib/tauriBridge";
import {
  ISSUES_URL,
  RELEASES_URL,
  REPO_URL,
  formatByteSize,
  formatCheckTime,
  formatReleaseDate,
  type AvailableUpdateInfo,
  type UpdateProgressPayload,
  type UpdaterStatus,
} from "../lib/updater";
import { SettingSwitch } from "../components/SettingsControls";

interface AboutViewProps {
  bridge: FocusBridge;
  appVersion: string;
  autoCheckUpdates: boolean;
  isDesktop?: boolean;
  status: UpdaterStatus;
  availableUpdate: AvailableUpdateInfo | null;
  progress: UpdateProgressPayload | null;
  errorMessage: string | null;
  lastCheckedAt: number | null;
  onToggleAutoCheck: (next: boolean) => Promise<void>;
  onCheckUpdates: () => Promise<void>;
  onDownloadAndInstall: () => Promise<void>;
  onReopenInstaller: () => Promise<void>;
  onCancelDownload: () => Promise<void>;
  onOpenPermissionSettings: () => Promise<void>;
  onOpenExternalUrl: (url: string) => Promise<void>;
}

function getProgressRatio(progress: UpdateProgressPayload | null): number {
  if (!progress || progress.totalBytes <= 0) return 0;
  return Math.max(0, Math.min(1, progress.downloadedBytes / progress.totalBytes));
}

export function AboutView({
  bridge,
  appVersion,
  autoCheckUpdates,
  isDesktop = false,
  status,
  availableUpdate,
  progress,
  errorMessage,
  lastCheckedAt,
  onToggleAutoCheck,
  onCheckUpdates,
  onReopenInstaller,
  onDownloadAndInstall,
  onCancelDownload,
  onOpenPermissionSettings,
  onOpenExternalUrl,
}: AboutViewProps) {
  const isBusy =
    status === "checking" ||
    status === "downloading" ||
    status === "verifying";
  const progressRatio = getProgressRatio(progress);
  const progressPercent = Math.round(progressRatio * 100);
  const releaseUrl = availableUpdate?.releasePageUrl || RELEASES_URL;

  const statusHeadline = (() => {
    switch (status) {
      case "checking":
        return "正在检查新版本…";
      case "up-to-date":
        return "已是最新版本";
      case "available":
        return availableUpdate
          ? `发现新版本 v${availableUpdate.version}`
          : "发现新版本";
      case "needs-permission":
        return "需要授权安装未知应用";
      case "downloading":
        return availableUpdate
          ? `正在下载 v${availableUpdate.version}`
          : "正在下载更新…";
      case "verifying":
        return "正在校验安装包完整性…";
      case "ready":
        return isDesktop ? "更新已安装，重启后生效" : "安装包已就绪";
      case "error":
        return "更新暂不可用";
      case "unsupported":
        return "当前平台暂不支持应用内更新";
      default:
        return "软件更新";
    }
  })();

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-6 pt-4 pb-8">
      {/* Brand summary card (compact horizontal header on desktop) */}
      <section
        aria-label="应用信息"
        className="surface-card flex flex-col items-center px-5 py-7 text-center md:flex-row md:justify-between md:py-4 md:text-left"
      >
        <div className="flex flex-col items-center md:flex-row md:gap-3.5">
          <img
            src="/favicon.svg"
            alt="Flowis 图标"
            className="h-16 w-16 rounded-2xl border border-border md:h-11 md:w-11 md:rounded-[8px]"
            style={{ boxShadow: "var(--shadow-sm)" }}
          />
          <div>
            <h2 className="mt-4 text-xl font-semibold tracking-tight text-text md:mt-0 md:text-base">
              Flowis
            </h2>
            <p className="mt-1 text-sm text-text-secondary md:mt-0.5 md:text-xs">
              极简专注计时与心流延续工具
            </p>
          </div>
        </div>
        <span className="tabular-digits mt-3 inline-flex items-center rounded-full bg-surface-sunken px-3 py-1 text-xs font-medium text-text-secondary md:mt-0 md:rounded-[6px] md:px-2.5">
          版本 v{appVersion}
        </span>
      </section>

      {/* Update status & controls */}
      <section aria-label="版本更新">
        <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
          版本更新
        </h2>
        <div className="surface-card flex flex-col divide-y divide-border">
          <div className="p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {status === "checking" || status === "verifying" ? (
                    <Loader2
                      className="h-4 w-4 shrink-0 animate-spin text-text-secondary"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  ) : status === "up-to-date" || status === "ready" ? (
                    <Check
                      className="h-4 w-4 shrink-0 text-success-fg"
                      strokeWidth={2.2}
                      aria-hidden="true"
                    />
                  ) : status === "available" ? (
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: "var(--flow-digits)" }}
                    />
                  ) : status === "needs-permission" ? (
                    <ShieldAlert
                      className="h-4 w-4 shrink-0 text-text-secondary"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  ) : status === "error" ? (
                    <AlertCircle
                      className="h-4 w-4 shrink-0 text-danger-fg"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  ) : null}
                  <p className="text-sm font-semibold text-text">
                    {statusHeadline}
                  </p>
                </div>
                <p className="mt-1 text-xs text-text-muted">
                  上次检查：{formatCheckTime(lastCheckedAt)}
                </p>
              </div>

              {status !== "downloading" &&
                status !== "verifying" &&
                status !== "available" &&
                status !== "needs-permission" &&
                status !== "ready" &&
                status !== "error" && (
                  <motion.button
                    type="button"
                    disabled={status === "checking"}
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap(bridge);
                      void onCheckUpdates();
                    }}
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-semibold text-accent-fg transition-opacity duration-150 hover:opacity-90 disabled:opacity-50 md:min-h-[34px] md:rounded-[8px] md:px-3.5"
                  >
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>{status === "checking" ? "检查中" : "检查更新"}</span>
                  </motion.button>
                )}
            </div>

            {/* Available update details */}
            {status === "available" && availableUpdate && (
              <div className="mt-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
                  {formatReleaseDate(availableUpdate.pubDate) && (
                    <span className="tabular-digits">
                      发布于 {formatReleaseDate(availableUpdate.pubDate)}
                    </span>
                  )}
                  {availableUpdate.size && availableUpdate.size > 0 && (
                    <span className="tabular-digits">
                      安装包 {formatByteSize(availableUpdate.size)}
                    </span>
                  )}
                </div>

                {availableUpdate.notes && (
                  <div className="max-h-40 overflow-y-auto rounded-md bg-surface-sunken px-3.5 py-3 text-xs leading-relaxed text-text-secondary whitespace-pre-wrap">
                    {availableUpdate.notes}
                  </div>
                )}

                <div className="flex flex-col gap-2 pt-1">
                  <motion.button
                    type="button"
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap(bridge);
                      void onDownloadAndInstall();
                    }}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-opacity duration-150 hover:opacity-90 md:min-h-[38px] md:rounded-[8px]"
                  >
                    <Download className="h-4 w-4" strokeWidth={2} />
                    <span>下载并安装</span>
                  </motion.button>
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap(bridge);
                      void onOpenExternalUrl(releaseUrl);
                    }}
                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-1 rounded-full text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-sunken hover:text-text md:min-h-[32px] md:rounded-[8px]"
                  >
                    <span>在浏览器打开下载页</span>
                    <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            )}

            {/* Install permission guidance */}
            {status === "needs-permission" && (
              <div className="mt-4 flex flex-col gap-3">
                <div className="rounded-md bg-surface-sunken px-3.5 py-3 text-xs leading-relaxed text-text-secondary">
                  Android 系统要求首次应用内更新时开启「允许安装未知应用」。授权后返回 Flowis 即可继续下载并覆盖安装，本地专注记录会完整保留。
                </div>
                <div className="flex flex-col gap-2">
                  <motion.button
                    type="button"
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap(bridge);
                      void onOpenPermissionSettings();
                    }}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-opacity duration-150 hover:opacity-90 md:min-h-[38px] md:rounded-[8px]"
                  >
                    <span>去授权安装权限</span>
                    <ChevronRight className="h-4 w-4" strokeWidth={2} />
                  </motion.button>
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap(bridge);
                      void onOpenExternalUrl(releaseUrl);
                    }}
                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-1 rounded-full text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-sunken hover:text-text md:min-h-[32px] md:rounded-[8px]"
                  >
                    <span>在浏览器打开下载页</span>
                    <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            )}

            {/* Downloading / verifying progress */}
            {(status === "downloading" || status === "verifying") && (
              <div className="mt-4 flex flex-col gap-3">
                <div
                  role="progressbar"
                  aria-label="更新下载进度"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={
                    progress && progress.totalBytes > 0 ? progressPercent : undefined
                  }
                  className="h-2 w-full overflow-hidden rounded-full bg-surface-sunken"
                >
                  <div
                    className="h-full w-full origin-left rounded-full transition-transform duration-150"
                    style={{
                      backgroundColor: "var(--flow-digits)",
                      transform:
                        status === "verifying"
                          ? "scaleX(1)"
                          : `scaleX(${progress && progress.totalBytes > 0 ? progressRatio : 0.3})`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-text-secondary">
                  <span className="tabular-digits">
                    {status === "verifying"
                      ? isDesktop
                        ? "更新包签名校验中…"
                        : "SHA-256 校验中…"
                      : progress && progress.totalBytes > 0
                        ? `${formatByteSize(progress.downloadedBytes)} / ${formatByteSize(progress.totalBytes)} · ${progressPercent}%`
                        : `${formatByteSize(progress?.downloadedBytes ?? 0)}`}
                  </span>
                  {status === "downloading" && (
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap(bridge);
                        void onCancelDownload();
                      }}
                      className="rounded-full px-2.5 py-1 text-xs font-medium text-text-secondary transition-colors duration-150 hover:bg-surface-sunken hover:text-text md:rounded-[6px]"
                    >
                      取消下载
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Ready to install / reopen installer or restart */}
            {status === "ready" && (
              <div className="mt-4 flex flex-col gap-2">
                <motion.button
                  type="button"
                  whileTap={SNAPPY_TAP}
                  onClick={() => {
                    hapticTap(bridge);
                    void onReopenInstaller();
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-opacity duration-150 hover:opacity-90"
                >
                  {isDesktop ? (
                    <RefreshCw className="h-4 w-4" strokeWidth={2} />
                  ) : (
                    <Download className="h-4 w-4" strokeWidth={2} />
                  )}
                  <span>{isDesktop ? "重启并完成更新" : "重新打开安装器"}</span>
                </motion.button>
              </div>
            )}

            {/* Error state with recovery actions */}
            {status === "error" && (
              <div
                role="alert"
                className="mt-4 flex flex-col gap-3 rounded-md border border-danger-border bg-danger-subtle px-3.5 py-3 text-xs text-danger-fg"
              >
                <p className="leading-relaxed">
                  {errorMessage || "检查或下载更新失败，请稍后重试。"}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <motion.button
                    type="button"
                    whileTap={SNAPPY_TAP}
                    onClick={() => {
                      hapticTap(bridge);
                      if (availableUpdate) {
                        void onDownloadAndInstall();
                      } else {
                        void onCheckUpdates();
                      }
                    }}
                    className="inline-flex min-h-[34px] items-center rounded-full bg-surface-raised px-3.5 text-xs font-semibold text-danger-fg transition-opacity duration-150 hover:opacity-90 md:min-h-[32px] md:rounded-[8px]"
                  >
                    重试
                  </motion.button>
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap(bridge);
                      void onOpenExternalUrl(releaseUrl);
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-full px-3 text-xs font-medium text-danger-fg transition-colors duration-150 hover:bg-surface-raised/60 md:min-h-[32px] md:rounded-[8px]"
                  >
                    <span>浏览器打开 Releases</span>
                    <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            )}

            {/* Unsupported platform degradation */}
            {status === "unsupported" && (
              <div className="mt-3 flex flex-col gap-2">
                <p className="text-xs leading-relaxed text-text-muted">
                  {isDesktop
                    ? "当前为本地未签名开发构建，暂不支持应用内热更新；正式发布版本支持签名自动更新，或可前往 GitHub Releases 手动下载。"
                    : "应用内下载覆盖安装目前仅支持 Android 客户端，当前环境可前往 GitHub Releases 查看最新发布。"}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    hapticTap(bridge);
                    void onOpenExternalUrl(RELEASES_URL);
                  }}
                  className="inline-flex min-h-[36px] w-fit items-center gap-1 rounded-full bg-surface-sunken px-3.5 text-xs font-medium text-text-secondary transition-colors duration-150 hover:text-text md:min-h-[32px] md:rounded-[8px]"
                >
                  <span>前往 GitHub Releases</span>
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-text">启动时自动检查更新</p>
              <p className="mt-0.5 text-xs text-text-muted">
                每天最多静默检查一次，仅在空闲态提示，绝不打断专注。
              </p>
            </div>
            <SettingSwitch
              checked={autoCheckUpdates}
              label="启动时自动检查更新"
              disabled={isBusy}
              onToggle={() => {
                hapticTap(bridge);
                void onToggleAutoCheck(!autoCheckUpdates);
              }}
            />
          </div>
        </div>
      </section>

      {/* External links */}
      <section aria-label="项目与反馈">
        <h2 className="mb-2 px-1 text-xs font-semibold tracking-wide text-text-muted">
          项目与反馈
        </h2>
        <div className="surface-card flex flex-col divide-y divide-border">
          {([
            { label: "GitHub 仓库", sub: "MaplumeX/Flowis", url: REPO_URL },
            { label: "问题反馈", url: ISSUES_URL },
            { label: "历史版本", url: RELEASES_URL },
          ] as Array<{ label: string; sub?: string; url: string }>).map((item) => (
            <button
              key={item.url}
              type="button"
              onClick={() => {
                hapticTap(bridge);
                void onOpenExternalUrl(item.url);
              }}
              className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-surface-sunken/60"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-text">{item.label}</p>
                {item.sub && (
                  <p className="mt-0.5 truncate text-xs text-text-muted">
                    {item.sub}
                  </p>
                )}
              </div>
              <ExternalLink
                className="h-4 w-4 shrink-0 text-text-muted"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
