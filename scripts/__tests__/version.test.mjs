// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  bumpVersions,
  checkVersions,
  computeNextVersion,
  isValidSemver,
  readVersions,
} from "../version.mjs";

const tempDirs = [];

function createFixture({
  packageVersion = "0.1.0",
  tauriVersion = "0.1.0",
  cargoVersion = "0.1.0",
  lockVersion = "0.1.0",
} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "flowis-version-test-"));
  tempDirs.push(dir);
  fs.mkdirSync(path.join(dir, "src-tauri"), { recursive: true });

  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify(
      {
        name: "flowis",
        private: true,
        version: packageVersion,
        dependencies: {
          react: "^19.1.0",
        },
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  fs.writeFileSync(
    path.join(dir, "src-tauri/tauri.conf.json"),
    JSON.stringify(
      {
        productName: "Flowis",
        version: tauriVersion,
        identifier: "com.flowis.app",
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  fs.writeFileSync(
    path.join(dir, "src-tauri/Cargo.toml"),
    [
      "[package]",
      'name = "flowis"',
      `version = "${cargoVersion}"`,
      'edition = "2021"',
      "",
      "[dependencies]",
      'serde = { version = "1", features = ["derive"] }',
      'tauri-plugin-focus-service = { path = "plugins/tauri-plugin-focus-service" }',
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(dir, "src-tauri/Cargo.lock"),
    [
      "# Auto-generated",
      "version = 4",
      "",
      "[[package]]",
      'name = "other-crate"',
      'version = "0.1.0"',
      "",
      "[[package]]",
      'name = "flowis"',
      `version = "${lockVersion}"`,
      "dependencies = [",
      ' "serde",',
      "]",
      "",
      "[[package]]",
      'name = "tauri-plugin-focus-service"',
      'version = "0.1.0"',
      "",
    ].join("\n"),
    "utf8",
  );

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("scripts/version.mjs", () => {
  it("validates strict X.Y.Z SemVer and rejects pre-release suffixes", () => {
    expect(isValidSemver("0.1.0")).toBe(true);
    expect(isValidSemver("1.12.34")).toBe(true);
    expect(isValidSemver("0.1.0-rc.1")).toBe(false);
    expect(isValidSemver("v0.1.0")).toBe(false);
    expect(isValidSemver("01.0.0")).toBe(false);
    expect(isValidSemver("1.0")).toBe(false);
  });

  it("passes checkVersions when all four files match", () => {
    const dir = createFixture();
    const res = checkVersions(dir, { tag: "v0.1.0" });
    expect(res.ok).toBe(true);
    expect(res.version).toBe("0.1.0");
    expect(res.errors).toEqual([]);
  });

  it("detects drift in Cargo.lock or any manifest file", () => {
    const dir = createFixture({ lockVersion: "0.0.9" });
    const res = checkVersions(dir);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes("Version mismatch"))).toBe(true);
  });

  it("rejects mismatched or pre-release tags", () => {
    const dir = createFixture();
    const mismatch = checkVersions(dir, { tag: "v0.2.0" });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.errors[0]).toContain("does not match");

    const preRelease = checkVersions(dir, { tag: "v0.1.0-rc.1" });
    expect(preRelease.ok).toBe(false);
    expect(preRelease.errors[0]).toContain("not a valid stable release tag");
  });

  it("computes patch, minor, major, and explicit versions", () => {
    expect(computeNextVersion("0.1.0", "patch")).toBe("0.1.1");
    expect(computeNextVersion("0.1.9", "minor")).toBe("0.2.0");
    expect(computeNextVersion("0.2.5", "major")).toBe("1.0.0");
    expect(computeNextVersion("0.1.0", "1.2.3")).toBe("1.2.3");
    expect(computeNextVersion("0.1.0", "v1.2.3")).toBe("1.2.3");
    expect(() => computeNextVersion("0.1.0", "1.2.3-rc.1")).toThrow(
      /Only stable X\.Y\.Z/,
    );
  });

  it("atomically bumps all four files without touching unrelated crate versions", () => {
    const dir = createFixture();
    const res = bumpVersions(dir, "minor");
    expect(res.previousVersion).toBe("0.1.0");
    expect(res.nextVersion).toBe("0.2.0");
    expect(readVersions(dir)).toEqual({
      "package.json": "0.2.0",
      "src-tauri/tauri.conf.json": "0.2.0",
      "src-tauri/Cargo.toml": "0.2.0",
      "src-tauri/Cargo.lock": "0.2.0",
    });

    const lockContent = fs.readFileSync(
      path.join(dir, "src-tauri/Cargo.lock"),
      "utf8",
    );
    expect(lockContent).toContain('name = "other-crate"\nversion = "0.1.0"');
    expect(lockContent).toContain('name = "flowis"\nversion = "0.2.0"');
    expect(lockContent).toContain(
      'name = "tauri-plugin-focus-service"\nversion = "0.1.0"',
    );

    const cargoToml = fs.readFileSync(
      path.join(dir, "src-tauri/Cargo.toml"),
      "utf8",
    );
    expect(cargoToml).toContain('serde = { version = "1"');
    expect(checkVersions(dir, { tag: "v0.2.0" }).ok).toBe(true);
  });
});
