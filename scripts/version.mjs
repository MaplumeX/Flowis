#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

// Rejects pre-release/build suffixes so Tauri's monotonic Android versionCode derivation stays unambiguous.
// See ADR 2026-12-18-android-release-and-ci-testing-pipeline.
export const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

const FILES = {
  packageJson: "package.json",
  tauriConf: "src-tauri/tauri.conf.json",
  cargoToml: "src-tauri/Cargo.toml",
  cargoLock: "src-tauri/Cargo.lock",
};

export function isValidSemver(value) {
  return typeof value === "string" && SEMVER_RE.test(value);
}

export function computeNextVersion(current, spec) {
  if (!isValidSemver(current)) {
    throw new Error(`Current version "${current}" is not a valid X.Y.Z SemVer.`);
  }
  if (!spec || typeof spec !== "string") {
    throw new Error("Missing target version. Use <X.Y.Z|patch|minor|major>.");
  }

  const [major, minor, patch] = current.split(".").map(Number);
  if (spec === "patch") return `${major}.${minor}.${patch + 1}`;
  if (spec === "minor") return `${major}.${minor + 1}.0`;
  if (spec === "major") return `${major + 1}.0.0`;

  const normalized = spec.startsWith("v") ? spec.slice(1) : spec;
  if (!isValidSemver(normalized)) {
    throw new Error(
      `Invalid version "${spec}". Only stable X.Y.Z versions (or patch/minor/major) are supported.`,
    );
  }
  return normalized;
}

function readJsonVersion(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const parsed = JSON.parse(raw);
  return { raw, version: parsed.version };
}

function replaceJsonVersion(raw, nextVersion) {
  const updated = raw.replace(
    /("version"\s*:\s*)"[^"]*"/,
    `$1"${nextVersion}"`,
  );
  if (updated === raw && JSON.parse(raw).version !== nextVersion) {
    throw new Error("Failed to locate JSON version field.");
  }
  return updated;
}

const CARGO_TOML_PACKAGE_VERSION_RE =
  /(\[package\][\s\S]*?\r?\nversion\s*=\s*")([^"]*)(")/;

function readCargoTomlVersion(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const match = raw.match(CARGO_TOML_PACKAGE_VERSION_RE);
  if (!match) {
    throw new Error(`Could not find [package] version in ${filePath}`);
  }
  return { raw, version: match[2] };
}

function replaceCargoTomlVersion(raw, nextVersion) {
  if (!CARGO_TOML_PACKAGE_VERSION_RE.test(raw)) {
    throw new Error("Could not find [package] version in Cargo.toml");
  }
  return raw.replace(CARGO_TOML_PACKAGE_VERSION_RE, `$1${nextVersion}$3`);
}

const CARGO_LOCK_FLOWIS_VERSION_RE =
  /(\[\[package\]\]\r?\nname\s*=\s*"flowis"\r?\nversion\s*=\s*")([^"]*)(")/;

function readCargoLockVersion(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const match = raw.match(CARGO_LOCK_FLOWIS_VERSION_RE);
  if (!match) {
    throw new Error(`Could not find flowis package version in ${filePath}`);
  }
  return { raw, version: match[2] };
}

function replaceCargoLockVersion(raw, nextVersion) {
  if (!CARGO_LOCK_FLOWIS_VERSION_RE.test(raw)) {
    throw new Error("Could not find flowis package version in Cargo.lock");
  }
  return raw.replace(CARGO_LOCK_FLOWIS_VERSION_RE, `$1${nextVersion}$3`);
}

export function readVersions(rootDir) {
  const pkg = readJsonVersion(path.join(rootDir, FILES.packageJson));
  const tauri = readJsonVersion(path.join(rootDir, FILES.tauriConf));
  const cargoToml = readCargoTomlVersion(path.join(rootDir, FILES.cargoToml));
  const cargoLock = readCargoLockVersion(path.join(rootDir, FILES.cargoLock));

  return {
    [FILES.packageJson]: pkg.version,
    [FILES.tauriConf]: tauri.version,
    [FILES.cargoToml]: cargoToml.version,
    [FILES.cargoLock]: cargoLock.version,
  };
}

export function checkVersions(rootDir, { tag } = {}) {
  const versions = readVersions(rootDir);
  const errors = [];

  for (const [relPath, ver] of Object.entries(versions)) {
    if (!isValidSemver(ver)) {
      errors.push(`${relPath} has invalid version "${ver}" (expected X.Y.Z).`);
    }
  }

  const unique = new Set(Object.values(versions));
  if (unique.size > 1) {
    const details = Object.entries(versions)
      .map(([relPath, ver]) => `${relPath}=${ver}`)
      .join(", ");
    errors.push(`Version mismatch across files: ${details}`);
  }

  const version = versions[FILES.packageJson];

  if (tag !== undefined) {
    if (!tag.startsWith("v") || !isValidSemver(tag.slice(1))) {
      errors.push(
        `Tag "${tag}" is not a valid stable release tag (expected vX.Y.Z).`,
      );
    } else if (tag !== `v${version}`) {
      errors.push(
        `Tag "${tag}" does not match repository version "v${version}".`,
      );
    }
  }

  return {
    ok: errors.length === 0,
    version,
    versions,
    errors,
  };
}

export function bumpVersions(rootDir, spec) {
  const current = checkVersions(rootDir);
  if (!current.ok) {
    throw new Error(
      `Cannot bump while versions are inconsistent:\n- ${current.errors.join("\n- ")}`,
    );
  }

  const nextVersion = computeNextVersion(current.version, spec);
  if (nextVersion === current.version) {
    throw new Error(`Repository is already at version ${nextVersion}.`);
  }

  const pkgPath = path.join(rootDir, FILES.packageJson);
  const tauriPath = path.join(rootDir, FILES.tauriConf);
  const cargoTomlPath = path.join(rootDir, FILES.cargoToml);
  const cargoLockPath = path.join(rootDir, FILES.cargoLock);

  const updates = [
    [pkgPath, replaceJsonVersion(fs.readFileSync(pkgPath, "utf8"), nextVersion)],
    [
      tauriPath,
      replaceJsonVersion(fs.readFileSync(tauriPath, "utf8"), nextVersion),
    ],
    [
      cargoTomlPath,
      replaceCargoTomlVersion(
        fs.readFileSync(cargoTomlPath, "utf8"),
        nextVersion,
      ),
    ],
    [
      cargoLockPath,
      replaceCargoLockVersion(
        fs.readFileSync(cargoLockPath, "utf8"),
        nextVersion,
      ),
    ],
  ];

  for (const [filePath, content] of updates) {
    fs.writeFileSync(filePath, content, "utf8");
  }

  return {
    previousVersion: current.version,
    nextVersion,
    updatedFiles: Object.values(FILES),
  };
}

function parseCliArgs(argv) {
  const [command, ...rest] = argv;
  let tag;
  const positional = [];

  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === "--tag") {
      tag = rest[i + 1];
      if (!tag) {
        throw new Error("--tag requires a value (e.g. --tag v0.1.0).");
      }
      i += 1;
    } else if (arg.startsWith("--tag=")) {
      tag = arg.slice("--tag=".length);
    } else {
      positional.push(arg);
    }
  }

  return { command, tag, positional };
}

function main() {
  const rootDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
  );
  const { command, tag, positional } = parseCliArgs(process.argv.slice(2));

  if (command === "check") {
    const result = checkVersions(rootDir, { tag });
    if (!result.ok) {
      for (const err of result.errors) {
        console.error(`[version:check] ERROR: ${err}`);
      }
      process.exit(1);
    }
    const suffix = tag ? ` (matches tag ${tag})` : "";
    console.log(
      `[version:check] OK: ${result.version}${suffix} across ${Object.keys(result.versions).length} files.`,
    );
    return;
  }

  if (command === "bump") {
    const [spec] = positional;
    const result = bumpVersions(rootDir, spec);
    console.log(
      `[version:bump] Updated ${result.previousVersion} -> ${result.nextVersion}:`,
    );
    for (const file of result.updatedFiles) {
      console.log(`  - ${file}`);
    }
    console.log("");
    console.log("Next steps:");
    console.log("  1. pnpm check");
    console.log(
      `  2. git add ${result.updatedFiles.join(" ")} && git commit -m "chore(release): v${result.nextVersion}"`,
    );
    console.log(
      `  3. git tag -a v${result.nextVersion} -m "v${result.nextVersion}" && git push origin main --follow-tags`,
    );
    return;
  }

  console.error(
    "Usage:\n  node scripts/version.mjs check [--tag vX.Y.Z]\n  node scripts/version.mjs bump <X.Y.Z|patch|minor|major>",
  );
  process.exit(1);
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  try {
    main();
  } catch (error) {
    console.error(`[version] ERROR: ${error.message}`);
    process.exit(1);
  }
}
