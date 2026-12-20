import { describe, expect, it } from "vitest";
import {
  AUTO_CHECK_INTERVAL_MS,
  compareSemver,
  formatByteSize,
  formatCheckTime,
  formatReleaseDate,
  isNewerVersion,
  mapUpdateError,
  parseSemver,
  shouldAutoCheck,
} from "../updater";

describe("src/lib/updater.ts", () => {
  it("parses and compares strict X.Y.Z SemVer values", () => {
    expect(parseSemver("0.1.0")).toEqual([0, 1, 0]);
    expect(parseSemver("v1.2.10")).toEqual([1, 2, 10]);
    expect(parseSemver("0.1.0-rc.1")).toBeNull();
    expect(parseSemver("01.2.3")).toBeNull();

    expect(compareSemver("0.2.0", "0.1.9")).toBe(1);
    expect(compareSemver("0.1.0", "0.1.0")).toBe(0);
    expect(compareSemver("0.1.0", "1.0.0")).toBe(-1);

    expect(isNewerVersion("0.2.0", "0.1.0")).toBe(true);
    expect(isNewerVersion("0.1.0", "0.1.0")).toBe(false);
    expect(isNewerVersion("0.1.0-beta.1", "0.1.0")).toBe(false);
  });

  it("throttles automatic checks to once every 24 hours", () => {
    const t0 = 1_700_000_000_000;
    expect(shouldAutoCheck(t0, null)).toBe(true);
    expect(shouldAutoCheck(t0 + AUTO_CHECK_INTERVAL_MS - 1, t0)).toBe(false);
    expect(shouldAutoCheck(t0 + AUTO_CHECK_INTERVAL_MS, t0)).toBe(true);
    // Clock moved backwards should allow re-check rather than getting stuck.
    expect(shouldAutoCheck(t0 - 1000, t0)).toBe(true);
  });

  it("formats byte sizes, release dates, and last-checked times", () => {
    expect(formatByteSize(0)).toBe("0 B");
    expect(formatByteSize(512)).toBe("512 B");
    expect(formatByteSize(1536)).toBe("1.5 KB");
    expect(formatByteSize(12.3 * 1024 * 1024)).toBe("12.3 MB");

    expect(formatReleaseDate("2026-12-19T03:00:00.000Z")).toBe("2026-12-19");
    expect(formatReleaseDate("invalid")).toBeNull();

    const now = new Date(2026, 11, 19, 11, 30).getTime();
    const earlierToday = new Date(2026, 11, 19, 9, 5).getTime();
    const yesterday = new Date(2026, 11, 18, 22, 15).getTime();
    expect(formatCheckTime(null, now)).toBe("尚未检查");
    expect(formatCheckTime(earlierToday, now)).toBe("今天 09:05");
    expect(formatCheckTime(yesterday, now)).toBe("12月18日 22:15");
  });

  it("maps native updater error codes to actionable Chinese copy", () => {
    expect(mapUpdateError(new Error("MANIFEST_NOT_FOUND"))).toContain(
      "GitHub Releases",
    );
    expect(mapUpdateError(new Error("SHA256_MISMATCH"))).toContain("已自动删除");
    expect(mapUpdateError(new Error("connect timed out"))).toContain("超时");
    expect(mapUpdateError(new Error("Unable to resolve host"))).toContain(
      "浏览器下载",
    );
    expect(mapUpdateError(new Error("更新包签名校验失败"))).toContain(
      "签名校验未通过",
    );
    expect(mapUpdateError(new Error("HTTP 404 Not Found"))).toContain(
      "桌面发布清单",
    );
  });
});
