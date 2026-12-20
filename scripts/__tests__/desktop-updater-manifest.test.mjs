import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildDesktopUpdaterManifest,
  buildPlatformReleaseUrl,
  parseEntrySpec,
} from "../desktop-updater-manifest.mjs";

const SCRIPT_PATH = path.resolve(
  import.meta.dirname,
  "../desktop-updater-manifest.mjs",
);

describe("desktop-updater-manifest", () => {
  it("builds a sorted Tauri v2 desktop-latest.json manifest", () => {
    const manifest = buildDesktopUpdaterManifest({
      version: "0.2.0",
      notes: "  - Desktop release\n",
      pubDate: "2026-12-20T12:00:00.000Z",
      platforms: {
        "windows-x86_64": {
          url: "https://github.com/MaplumeX/Flowis/releases/download/v0.2.0/Flowis_0.2.0_x64-setup.exe",
          signature: "dW50cnVzdGVkIGNvbW1lbnQ=",
        },
        "darwin-aarch64": {
          url: "https://github.com/MaplumeX/Flowis/releases/download/v0.2.0/Flowis_aarch64.app.tar.gz",
          signature: "YWJjZGVm",
        },
      },
    });

    expect(manifest.version).toBe("0.2.0");
    expect(manifest.notes).toBe("- Desktop release");
    expect(manifest.pub_date).toBe("2026-12-20T12:00:00.000Z");
    expect(Object.keys(manifest.platforms)).toEqual([
      "darwin-aarch64",
      "windows-x86_64",
    ]);
  });

  it("encodes spaces and special characters in release asset URLs", () => {
    expect(
      buildPlatformReleaseUrl(
        "MaplumeX/Flowis",
        "0.2.0",
        "Flowis 0.2.0_x64.AppImage",
      ),
    ).toBe(
      "https://github.com/MaplumeX/Flowis/releases/download/v0.2.0/Flowis%200.2.0_x64.AppImage",
    );
  });

  it("rejects invalid versions, empty signatures, and non-https URLs", () => {
    expect(() =>
      buildDesktopUpdaterManifest({
        version: "0.2.0-beta.1",
        platforms: {
          "linux-x86_64": {
            url: "https://example.com/a.AppImage",
            signature: "sig",
          },
        },
      }),
    ).toThrow(/Invalid version/);

    expect(() =>
      buildDesktopUpdaterManifest({
        version: "0.2.0",
        platforms: {
          "linux-x86_64": {
            url: "https://example.com/a.AppImage",
            signature: "   ",
          },
        },
      }),
    ).toThrow(/signature must be non-empty/);

    expect(() =>
      buildDesktopUpdaterManifest({
        version: "0.2.0",
        platforms: {
          "linux-x86_64": {
            url: "http://example.com/a.AppImage",
            signature: "sig",
          },
        },
      }),
    ).toThrow(/https:\/\//);

    expect(() =>
      buildDesktopUpdaterManifest({
        version: "0.2.0",
        platforms: {},
      }),
    ).toThrow(/At least one/);
  });

  it("parses --entry specs and runs CLI end-to-end", () => {
    expect(parseEntrySpec("linux-x86_64=Flowis.AppImage:/tmp/a.sig")).toEqual({
      platform: "linux-x86_64",
      fileName: "Flowis.AppImage",
      sigPath: "/tmp/a.sig",
    });

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "flowis-upd-"));
    try {
      const winSig = path.join(tmpDir, "win.sig");
      const linSig = path.join(tmpDir, "linux.sig");
      const notesFile = path.join(tmpDir, "notes.txt");
      const outFile = path.join(tmpDir, "desktop-latest.json");
      fs.writeFileSync(winSig, "WIN_SIG_DATA\n", "utf8");
      fs.writeFileSync(linSig, "LINUX_SIG_DATA\n", "utf8");
      fs.writeFileSync(notesFile, "- Initial desktop release\n", "utf8");

      execFileSync("node", [
        SCRIPT_PATH,
        "--version",
        "0.2.0",
        "--repo",
        "MaplumeX/Flowis",
        "--notes-file",
        notesFile,
        "--pub-date",
        "2026-12-20T00:00:00.000Z",
        "--entry",
        `windows-x86_64=Flowis_0.2.0_x64-setup.exe:${winSig}`,
        "--entry",
        `linux-x86_64=Flowis_0.2.0_amd64.AppImage:${linSig}`,
        "--out",
        outFile,
      ]);

      const parsed = JSON.parse(fs.readFileSync(outFile, "utf8"));
      expect(parsed).toEqual({
        version: "0.2.0",
        notes: "- Initial desktop release",
        pub_date: "2026-12-20T00:00:00.000Z",
        platforms: {
          "linux-x86_64": {
            signature: "LINUX_SIG_DATA",
            url: "https://github.com/MaplumeX/Flowis/releases/download/v0.2.0/Flowis_0.2.0_amd64.AppImage",
          },
          "windows-x86_64": {
            signature: "WIN_SIG_DATA",
            url: "https://github.com/MaplumeX/Flowis/releases/download/v0.2.0/Flowis_0.2.0_x64-setup.exe",
          },
        },
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
