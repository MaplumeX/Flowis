import { useCallback, useEffect, useRef, useState } from "react";
import {
  getPreviewStateOverride,
  isTauriRuntime,
  type FocusBridge,
} from "../lib/tauriBridge";
import {
  RELEASE_MANIFEST_URL,
  RELEASES_URL,
  getAppVersion,
  isNewerVersion,
  mapUpdateError,
  readDismissedVersion,
  readLastCheckAt,
  shouldAutoCheck,
  writeDismissedVersion,
  writeLastCheckAt,
  type AvailableUpdateInfo,
  type UpdateProgressPayload,
  type UpdaterStatus,
} from "../lib/updater";

interface UseAppUpdaterOptions {
  bridge: FocusBridge;
  autoCheckEnabled: boolean;
  settingsLoaded: boolean;
  isActiveFocus: boolean;
  isDesktop?: boolean;
}

export function useAppUpdater({
  bridge,
  autoCheckEnabled,
  settingsLoaded,
  isActiveFocus,
  isDesktop = false,
}: UseAppUpdaterOptions) {
  const [previewState, setPreviewState] = useState<string | null>(() =>
    getPreviewStateOverride(),
  );

  useEffect(() => {
    if (isTauriRuntime()) return;
    const onHashChange = () => setPreviewState(getPreviewStateOverride());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const [appVersion, setAppVersion] = useState<string>(() =>
    typeof __APP_VERSION__ === "string" && __APP_VERSION__
      ? __APP_VERSION__
      : "0.1.0",
  );
  const [status, setStatus] = useState<UpdaterStatus>("idle");
  const [supported, setSupported] = useState<boolean>(isTauriRuntime());
  const [availableUpdate, setAvailableUpdate] =
    useState<AvailableUpdateInfo | null>(null);
  const [progress, setProgress] = useState<UpdateProgressPayload | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(() =>
    readLastCheckAt(),
  );
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(() =>
    readDismissedVersion(),
  );

  const autoCheckTriggeredRef = useRef(false);
  const appVersionRef = useRef(appVersion);
  const statusRef = useRef(status);

  useEffect(() => {
    appVersionRef.current = appVersion;
  }, [appVersion]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  // Listen to native Kotlin or desktop Rust streaming download progress events.
  useEffect(() => {
    const applyProgress = (detail: UpdateProgressPayload | null | undefined) => {
      if (!detail) return;
      setProgress(detail);
      if (detail.phase === "downloading") {
        setStatus("downloading");
      } else if (detail.phase === "verifying") {
        setStatus("verifying");
      } else if (detail.phase === "ready") {
        setStatus("ready");
      }
    };
    const onProgress = (event: Event) => {
      applyProgress((event as CustomEvent<UpdateProgressPayload>).detail);
    };
    window.addEventListener("flowis:update-progress", onProgress);

    let active = true;
    let unlistenTauri: (() => void) | null = null;
    if (isTauriRuntime()) {
      void import("@tauri-apps/api/event")
        .then(async ({ listen }) => {
          const fn = await listen<UpdateProgressPayload>(
            "flowis:update-progress",
            (evt) => applyProgress(evt.payload),
          );
          if (!active) {
            fn();
          } else {
            unlistenTauri = fn;
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      window.removeEventListener("flowis:update-progress", onProgress);
      unlistenTauri?.();
    };
  }, []);

  // Re-check Android install permission when returning from Android Settings.
  useEffect(() => {
    if (isDesktop) return;
    const syncPermission = () => {
      if (statusRef.current !== "needs-permission") return;
      void bridge
        .canInstallPackages()
        .then((granted) => {
          if (granted && statusRef.current === "needs-permission") {
            setStatus("available");
            setErrorMessage(null);
          }
        })
        .catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") syncPermission();
    };
    window.addEventListener("focus", syncPermission);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", syncPermission);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [bridge, isDesktop]);

  const checkForUpdates = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (
        statusRef.current === "downloading" ||
        statusRef.current === "verifying"
      ) {
        return;
      }
      if (!silent) {
        setStatus("checking");
        setErrorMessage(null);
      }

      try {
        const res = await bridge.checkAppUpdate(RELEASE_MANIFEST_URL);
        if (!res.supported) {
          setSupported(false);
          if (!silent) {
            setStatus("unsupported");
          }
          return;
        }

        setSupported(true);
        const now = Date.now();
        setLastCheckedAt(now);
        writeLastCheckAt(now);

        const hasValidPayload = isDesktop
          ? Boolean(res.latestVersion)
          : Boolean(res.latestVersion && res.apkUrl && res.sha256);

        if (
          hasValidPayload &&
          res.latestVersion &&
          isNewerVersion(res.latestVersion, appVersionRef.current)
        ) {
          setAvailableUpdate({
            version: res.latestVersion,
            pubDate: res.pubDate,
            notes: res.notes ?? "",
            apkUrl: res.apkUrl ?? "",
            sha256: res.sha256 ?? "",
            size: res.size,
            releasePageUrl: res.releasePageUrl || RELEASES_URL,
          });
          setStatus("available");
          setErrorMessage(null);
        } else {
          setAvailableUpdate(null);
          if (!silent) {
            setStatus("up-to-date");
          }
        }
      } catch (err) {
        // Silent checks never interrupt focus or flash errors onto the home stage.
        // See ADR 2026-12-19-android-in-app-updater-and-about-view.
        if (!silent) {
          setErrorMessage(mapUpdateError(err));
          setStatus("error");
        }
      }
    },
    [bridge, isDesktop],
  );

  // Resolve installed version and kick off throttled silent check once settings load.
  useEffect(() => {
    if (!settingsLoaded) return;
    if (previewState === "update-available") {
      void (async () => {
        const res = await bridge.checkAppUpdate(RELEASE_MANIFEST_URL);
        const info = {
          version: res.latestVersion ?? "0.2.0",
          pubDate: res.pubDate ?? "2026-12-19T03:00:00.000Z",
          notes:
            res.notes ??
            "- 新增「关于 Flowis」页面，可查看版本号与发布说明\n- 支持应用内静默检查更新、SHA-256 校验与覆盖安装\n- 优化深色模式下设置卡片分隔线层次",
          apkUrl:
            res.apkUrl ?? `${RELEASES_URL}/download/v0.2.0/Flowis-v0.2.0-arm64-v8a.apk`,
          sha256: res.sha256 ?? "a".repeat(64),
          size: res.size ?? 14_680_064,
          releasePageUrl: res.releasePageUrl || `${RELEASES_URL}/tag/v0.2.0`,
        };
        setSupported(true);
        setAvailableUpdate(info);
        setProgress(null);
        setErrorMessage(null);
        setLastCheckedAt(Date.now());
        setStatus("available");
      })();
      return;
    }
    if (previewState === "update-checking") {
      setSupported(true);
      setAvailableUpdate(null);
      setProgress(null);
      setErrorMessage(null);
      setStatus("checking");
      return;
    }
    if (previewState === "update-downloading") {
      setSupported(true);
      setAvailableUpdate({
        version: "0.2.0",
        pubDate: "2026-12-19T03:00:00.000Z",
        notes: "- 新增「关于 Flowis」页面与自动更新",
        apkUrl: `${RELEASES_URL}/download/v0.2.0/Flowis-v0.2.0-arm64-v8a.apk`,
        sha256: "a".repeat(64),
        size: 14_680_064,
        releasePageUrl: `${RELEASES_URL}/tag/v0.2.0`,
      });
      setProgress({
        phase: "downloading",
        downloadedBytes: 6_291_456,
        totalBytes: 14_680_064,
      });
      setErrorMessage(null);
      setStatus("downloading");
      return;
    }
    if (previewState === "update-error") {
      setSupported(true);
      setAvailableUpdate(null);
      setProgress(null);
      setErrorMessage("连接更新服务器超时，请检查网络后重试。");
      setStatus("error");
      return;
    }

    if (autoCheckTriggeredRef.current) return;
    autoCheckTriggeredRef.current = true;

    void (async () => {
      const version = await getAppVersion(isTauriRuntime());
      setAppVersion(version);
      appVersionRef.current = version;

      if (!autoCheckEnabled) return;
      if (!shouldAutoCheck(Date.now(), readLastCheckAt())) return;
      await checkForUpdates({ silent: true });
    })();
  }, [settingsLoaded, autoCheckEnabled, previewState, bridge, checkForUpdates]);

  const startDownloadAndInstall = useCallback(async () => {
    if (!availableUpdate) return;
    setErrorMessage(null);
    setProgress({
      phase: "downloading",
      downloadedBytes: 0,
      totalBytes: availableUpdate.size ?? -1,
    });
    setStatus("downloading");

    try {
      const result = await bridge.downloadAndInstallUpdate(
        availableUpdate.apkUrl,
        availableUpdate.sha256,
        availableUpdate.size,
      );
      if (result.status === "unsupported") {
        setSupported(false);
        setStatus("unsupported");
      } else if (result.status === "needs_permission") {
        setStatus("needs-permission");
        setProgress(null);
      } else if (result.status === "cancelled") {
        setStatus("available");
        setProgress(null);
      } else if (result.status === "restart_required") {
        setStatus("ready");
      } else {
        setStatus("ready");
      }
    } catch (err) {
      setErrorMessage(mapUpdateError(err));
      setProgress(null);
      setStatus("error");
    }
  }, [availableUpdate, bridge]);

  const reopenInstaller = useCallback(async () => {
    try {
      const result = await bridge.reopenCachedInstaller();
      if (result.status === "needs_permission") {
        setStatus("needs-permission");
      } else if (result.status === "unsupported") {
        setStatus("unsupported");
      }
    } catch (err) {
      setErrorMessage(mapUpdateError(err));
      setStatus("error");
    }
  }, [bridge]);

  const cancelDownload = useCallback(async () => {
    try {
      await bridge.cancelUpdateDownload();
    } finally {
      setStatus(availableUpdate ? "available" : "idle");
      setProgress(null);
    }
  }, [availableUpdate, bridge]);

  const openPermissionSettings = useCallback(async () => {
    await bridge.openUnknownSourcesSettings();
  }, [bridge]);

  const openExternalUrl = useCallback(
    async (url: string) => {
      try {
        await bridge.openExternalUrl(url);
      } catch {
        if (typeof window !== "undefined") {
          window.open(url, "_blank", "noopener,noreferrer");
        }
      }
    },
    [bridge, isDesktop],
  );

  const dismissBanner = useCallback(() => {
    if (!availableUpdate) return;
    setDismissedVersion(availableUpdate.version);
    writeDismissedVersion(availableUpdate.version);
  }, [availableUpdate]);

  const hasUpdate = availableUpdate !== null;
  const showIdleBanner =
    hasUpdate &&
    !isActiveFocus &&
    availableUpdate.version !== dismissedVersion;

  return {
    appVersion,
    supported,
    status,
    availableUpdate,
    progress,
    errorMessage,
    lastCheckedAt,
    hasUpdate,
    showIdleBanner,
    checkForUpdates,
    startDownloadAndInstall,
    reopenInstaller,
    cancelDownload,
    openPermissionSettings,
    openExternalUrl,
    dismissBanner,
  };
}
