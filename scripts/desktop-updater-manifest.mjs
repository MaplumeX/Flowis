#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { isValidSemver } from "./version.mjs";

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const PLATFORM_KEY_RE = /^[a-z0-9]+-[a-z0-9_]+$/;

export function buildDesktopUpdaterManifest({
  version,
  notes = "",
  pubDate,
  platforms,
}) {
  if (!isValidSemver(version)) {
    throw new Error(`Invalid version "${version}" (expected strict X.Y.Z).`);
  }

  const isoDate = pubDate ?? new Date().toISOString();
  if (Number.isNaN(Date.parse(isoDate))) {
    throw new Error(`Invalid pubDate "${isoDate}".`);
  }

  if (!platforms || typeof platforms !== "object" || Array.isArray(platforms)) {
    throw new Error("platforms must be a non-empty object.");
  }

  const keys = Object.keys(platforms);
  if (keys.length === 0) {
    throw new Error("At least one desktop platform entry is required.");
  }

  const normalizedPlatforms = {};
  for (const key of keys.sort()) {
    if (!PLATFORM_KEY_RE.test(key)) {
      throw new Error(`Invalid platform key "${key}".`);
    }
    const entry = platforms[key];
    const url = String(entry?.url ?? "").trim();
    const signature = String(entry?.signature ?? "").trim();
    if (!url.startsWith("https://")) {
      throw new Error(`Platform "${key}" url must use https:// (got "${url}").`);
    }
    if (!signature) {
      throw new Error(`Platform "${key}" signature must be non-empty.`);
    }
    normalizedPlatforms[key] = { signature, url };
  }

  return {
    version,
    notes: String(notes ?? "").trim(),
    pub_date: isoDate,
    platforms: normalizedPlatforms,
  };
}

export function buildPlatformReleaseUrl(repo, version, fileName) {
  if (!REPO_RE.test(repo)) {
    throw new Error(`Invalid GitHub repository "${repo}" (expected owner/name).`);
  }
  if (!isValidSemver(version)) {
    throw new Error(`Invalid version "${version}" (expected strict X.Y.Z).`);
  }
  const cleanName = String(fileName ?? "").trim();
  if (!cleanName || cleanName.includes("/") || cleanName.includes("\\")) {
    throw new Error(`Invalid artifact file name "${fileName}".`);
  }
  const tag = `v${version}`;
  return `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(cleanName)}`;
}

export function parseEntrySpec(spec) {
  const eqIdx = spec.indexOf("=");
  if (eqIdx <= 0) {
    throw new Error(`Invalid --entry "${spec}" (expected platform=fileName:sigPath).`);
  }
  const platform = spec.slice(0, eqIdx).trim();
  const rest = spec.slice(eqIdx + 1);
  const colonIdx = rest.indexOf(":");
  if (colonIdx <= 0 || colonIdx === rest.length - 1) {
    throw new Error(`Invalid --entry "${spec}" (expected platform=fileName:sigPath).`);
  }
  return {
    platform,
    fileName: rest.slice(0, colonIdx).trim(),
    sigPath: rest.slice(colonIdx + 1).trim(),
  };
}

function parseCliArgs(argv) {
  const args = { entries: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) {
      throw new Error(`Unexpected positional argument "${token}".`);
    }
    const eqIdx = token.indexOf("=");
    if (eqIdx !== -1) {
      const key = token.slice(2, eqIdx);
      const val = token.slice(eqIdx + 1);
      if (key === "entry") {
        args.entries.push(val);
      } else {
        args[key] = val;
      }
      continue;
    }
    const key = token.slice(2);
    const val = argv[i + 1];
    if (val === undefined || val.startsWith("--")) {
      throw new Error(`Flag --${key} requires a value.`);
    }
    if (key === "entry") {
      args.entries.push(val);
    } else {
      args[key] = val;
    }
    i += 1;
  }
  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const version = args.version;
  const repo = args.repo;
  const outPath = args.out;

  if (!version || !repo || !outPath || args.entries.length === 0) {
    console.error(
      "Usage: node scripts/desktop-updater-manifest.mjs --version X.Y.Z --repo owner/name --out <desktop-latest.json> --entry <platform=fileName:sigPath> [...] [--notes-file <path>] [--pub-date <iso>]",
    );
    process.exit(1);
  }

  const platforms = {};
  for (const spec of args.entries) {
    const { platform, fileName, sigPath } = parseEntrySpec(spec);
    if (platforms[platform]) {
      throw new Error(`Duplicate platform entry "${platform}".`);
    }
    const signature = fs.readFileSync(sigPath, "utf8").trim();
    const url = buildPlatformReleaseUrl(repo, version, fileName);
    platforms[platform] = { url, signature };
  }

  const notes = args["notes-file"]
    ? fs.readFileSync(args["notes-file"], "utf8")
    : "";

  const manifest = buildDesktopUpdaterManifest({
    version,
    notes,
    pubDate: args["pub-date"],
    platforms,
  });

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(
    `[desktop-updater-manifest] Wrote ${outPath} for v${version} (${Object.keys(manifest.platforms).length} platforms).`,
  );
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  try {
    main();
  } catch (error) {
    console.error(`[desktop-updater-manifest] ERROR: ${error.message}`);
    process.exit(1);
  }
}
