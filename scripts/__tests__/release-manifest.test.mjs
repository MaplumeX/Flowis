// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildReleaseManifest,
  parseSha256Sums,
} from "../release-manifest.mjs";

const VALID_SHA = "a".repeat(64);

describe("scripts/release-manifest.mjs", () => {
  it("parses SHA256SUMS.txt for the target APK filename", () => {
    const content = [
      `${"b".repeat(64)}  other.apk`,
      `${VALID_SHA.toUpperCase()}  Flowis-v0.2.0-arm64-v8a.apk`,
    ].join("\n");
    expect(parseSha256Sums(content, "Flowis-v0.2.0-arm64-v8a.apk")).toBe(
      VALID_SHA,
    );
  });

  it("throws when the expected filename is missing from SHA256SUMS.txt", () => {
    const content = `${VALID_SHA}  other.apk\n`;
    expect(() =>
      parseSha256Sums(content, "Flowis-v0.2.0-arm64-v8a.apk"),
    ).toThrow(/Could not find SHA-256 entry/);
  });

  it("builds a validated manifest JSON payload", () => {
    const manifest = buildReleaseManifest({
      version: "0.2.0",
      repo: "MaplumeX/Flowis",
      apkName: "Flowis-v0.2.0-arm64-v8a.apk",
      sha256: VALID_SHA.toUpperCase(),
      size: 12_345_678,
      pubDate: "2026-12-19T03:00:00.000Z",
      notes: "  - 新增关于页\n- 支持应用内更新  ",
    });

    expect(manifest).toEqual({
      version: "0.2.0",
      pubDate: "2026-12-19T03:00:00.000Z",
      notes: "- 新增关于页\n- 支持应用内更新",
      apkUrl:
        "https://github.com/MaplumeX/Flowis/releases/download/v0.2.0/Flowis-v0.2.0-arm64-v8a.apk",
      sha256: VALID_SHA,
      size: 12_345_678,
      releasePageUrl: "https://github.com/MaplumeX/Flowis/releases/tag/v0.2.0",
    });
  });

  it("rejects invalid version, repo, digest, or size", () => {
    expect(() =>
      buildReleaseManifest({
        version: "0.2.0-rc.1",
        repo: "MaplumeX/Flowis",
        apkName: "Flowis.apk",
        sha256: VALID_SHA,
        size: 100,
      }),
    ).toThrow(/Invalid version/);

    expect(() =>
      buildReleaseManifest({
        version: "0.2.0",
        repo: "invalid-repo",
        apkName: "Flowis.apk",
        sha256: VALID_SHA,
        size: 100,
      }),
    ).toThrow(/Invalid GitHub repository/);

    expect(() =>
      buildReleaseManifest({
        version: "0.2.0",
        repo: "MaplumeX/Flowis",
        apkName: "Flowis.apk",
        sha256: "not-a-sha",
        size: 100,
      }),
    ).toThrow(/Invalid SHA-256/);

    expect(() =>
      buildReleaseManifest({
        version: "0.2.0",
        repo: "MaplumeX/Flowis",
        apkName: "Flowis.apk",
        sha256: VALID_SHA,
        size: 0,
      }),
    ).toThrow(/positive integer/);
  });
});
