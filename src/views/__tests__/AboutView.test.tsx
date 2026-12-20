import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMockBridge } from "../../lib/tauriBridge";
import { RELEASES_URL, REPO_URL } from "../../lib/updater";
import { AboutView } from "../AboutView";

const SAMPLE_UPDATE = {
  version: "0.2.0",
  pubDate: "2026-12-19T03:00:00.000Z",
  notes: "- 新增关于页\n- 支持应用内下载与 SHA-256 校验",
  apkUrl: `${RELEASES_URL}/download/v0.2.0/Flowis-v0.2.0-arm64-v8a.apk`,
  sha256: "a".repeat(64),
  size: 14_680_064,
  releasePageUrl: `${RELEASES_URL}/tag/v0.2.0`,
};

function renderAbout(overrides: Partial<React.ComponentProps<typeof AboutView>> = {}) {
  const props: React.ComponentProps<typeof AboutView> = {
    bridge: createMockBridge(),
    appVersion: "0.1.0",
    autoCheckUpdates: true,
    status: "idle",
    availableUpdate: null,
    progress: null,
    errorMessage: null,
    lastCheckedAt: null,
    onToggleAutoCheck: vi.fn().mockResolvedValue(undefined),
    onCheckUpdates: vi.fn().mockResolvedValue(undefined),
    onDownloadAndInstall: vi.fn().mockResolvedValue(undefined),
    onReopenInstaller: vi.fn().mockResolvedValue(undefined),
    onCancelDownload: vi.fn().mockResolvedValue(undefined),
    onOpenPermissionSettings: vi.fn().mockResolvedValue(undefined),
    onOpenExternalUrl: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  render(<AboutView {...props} />);
  return props;
}

describe("AboutView", () => {
  it("renders brand identity, version, auto-check switch, and external links", () => {
    const props = renderAbout();

    expect(screen.getByText("Flowis")).toBeInTheDocument();
    expect(screen.getByText("版本 v0.1.0")).toBeInTheDocument();
    expect(screen.getByText("上次检查：尚未检查")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "检查更新" }));
    expect(props.onCheckUpdates).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("switch", { name: "启动时自动检查更新" }));
    expect(props.onToggleAutoCheck).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByText("GitHub 仓库"));
    expect(props.onOpenExternalUrl).toHaveBeenCalledWith(REPO_URL);
  });

  it("shows release notes, download CTA, and browser fallback when an update is available", () => {
    const props = renderAbout({
      status: "available",
      availableUpdate: SAMPLE_UPDATE,
    });

    expect(screen.getByText("发现新版本 v0.2.0")).toBeInTheDocument();
    expect(screen.getByText(/新增关于页/)).toBeInTheDocument();
    expect(screen.getByText(/14\.0 MB/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "下载并安装" }));
    expect(props.onDownloadAndInstall).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "在浏览器打开下载页" }));
    expect(props.onOpenExternalUrl).toHaveBeenCalledWith(SAMPLE_UPDATE.releasePageUrl);
  });

  it("guides unknown-sources permission before downloading", () => {
    const props = renderAbout({
      status: "needs-permission",
      availableUpdate: SAMPLE_UPDATE,
    });

    expect(screen.getByText("需要授权安装未知应用")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "去授权安装权限" }));
    expect(props.onOpenPermissionSettings).toHaveBeenCalledTimes(1);
  });

  it("shows download progress with cancel action and error retry recovery", () => {
    const downloadProps = renderAbout({
      status: "downloading",
      availableUpdate: SAMPLE_UPDATE,
      progress: {
        phase: "downloading",
        downloadedBytes: 7_340_032,
        totalBytes: 14_680_064,
      },
    });

    expect(screen.getByRole("progressbar", { name: "更新下载进度" })).toHaveAttribute(
      "aria-valuenow",
      "50",
    );
    fireEvent.click(screen.getByRole("button", { name: "取消下载" }));
    expect(downloadProps.onCancelDownload).toHaveBeenCalledTimes(1);

    const errorProps = renderAbout({
      status: "error",
      errorMessage: "连接更新服务器超时，请检查网络后重试。",
    });
    expect(screen.getByRole("alert")).toHaveTextContent("超时");
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(errorProps.onCheckUpdates).toHaveBeenCalledTimes(1);
  });

  it("shows unsupported platform degradation copy cleanly", () => {
    const props = renderAbout({ status: "unsupported" });
    expect(screen.getByText("当前平台暂不支持应用内更新")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "前往 GitHub Releases" }));
    expect(props.onOpenExternalUrl).toHaveBeenCalledWith(RELEASES_URL);
  });

  it("adapts ready restart CTA and unsigned dev unsupported copy on desktop", () => {
    const readyProps = renderAbout({
      isDesktop: true,
      status: "ready",
      availableUpdate: SAMPLE_UPDATE,
    });
    expect(screen.getByText("更新已安装，重启后生效")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重启并完成更新" }));
    expect(readyProps.onReopenInstaller).toHaveBeenCalledTimes(1);

    renderAbout({
      isDesktop: true,
      status: "unsupported",
    });
    expect(screen.getByText(/本地未签名开发构建/)).toBeInTheDocument();
  });
});
