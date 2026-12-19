#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { isValidSemver } from "./version.mjs";

const SHA256_RE = /^[a-f0-9]{64}$/i;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function parseSha256Sums(content, expectedFileName) {
  const lines = String(content ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    const match = line.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (!match) continue;
    const [, hash, fileName] = match;
    if (!expectedFileName || fileName.trim() === expectedFileName) {
      return hash.toLowerCase();
    }
  }

  throw new Error(
    expectedFileName
      ? `Could not find SHA-256 entry for "${expectedFileName}" in SHA256SUMS.txt.`
      : "Could not find a valid SHA-256 entry in SHA256SUMS.txt.",
  );
}

export function buildReleaseManifest({
  version,
  repo,
  apkName,
  sha256,
  size,
  pubDate,
  notes = "",
}) {
  if (!isValidSemver(version)) {
    throw new Error(`Invalid version "${version}" (expected strict X.Y.Z).`);
  }
  if (!REPO_RE.test(repo)) {
    throw new Error(`Invalid GitHub repository "${repo}" (expected owner/name).`);
  }
  if (!apkName || typeof apkName !== "string") {
    throw new Error("apkName must be a non-empty string.");
  }
  if (!SHA256_RE.test(sha256)) {
    throw new Error(`Invalid SHA-256 digest "${sha256}".`);
  }
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error(`APK size must be a positive integer byte count (got ${size}).`);
  }

  const tag = `v${version}`;
  const isoDate = pubDate ?? new Date().toISOString();
  if (Number.isNaN(Date.parse(isoDate))) {
    throw new Error(`Invalid pubDate "${isoDate}".`);
  }

  return {
    version,
    pubDate: isoDate,
    notes: String(notes ?? "").trim(),
    apkUrl: `https://github.com/${repo}/releases/download/${tag}/${apkName}`,
    sha256: sha256.toLowerCase(),
    size,
    releasePageUrl: `https://github.com/${repo}/releases/tag/${tag}`,
  };
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) {
      throw new Error(`Unexpected positional argument "${token}".`);
    }
    const eqIdx = token.indexOf("=");
    if (eqIdx !== -1) {
      args[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      continue;
    }
    const key = token.slice(2);
    const val = argv[i + 1];
    if (val === undefined || val.startsWith("--")) {
      throw new Error(`Flag --${key} requires a value.`);
    }
    args[key] = val;
    i += 1;
  }
  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const version = args.version;
  const repo = args.repo;
  const apkPath = args.apk;
  const sumsPath = args.sums;
  const outPath = args.out;

  if (!version || !repo || !apkPath || !sumsPath || !outPath) {
    console.error(
      "Usage: node scripts/release-manifest.mjs --version X.Y.Z --repo owner/name --apk <path> --sums <SHA256SUMS.txt> --out <latest.json> [--notes-file <path>] [--pub-date <iso>]",
    );
    process.exit(1);
  }

  const stat = fs.statSync(apkPath);
  const apkName = args["apk-name"] ?? path.basename(apkPath);
  const sumsContent = fs.readFileSync(sumsPath, "utf8");
  const sha256 = parseSha256Sums(sumsContent, apkName);
  const notes = args["notes-file"]
    ? fs.readFileSync(args["notes-file"], "utf8")
    : "";

  const manifest = buildReleaseManifest({
    version,
    repo,
    apkName,
    sha256,
    size: stat.size,
    pubDate: args["pub-date"],
    notes,
  });

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(`[release-manifest] Wrote ${outPath} for v${version} (${stat.size} bytes).`);
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  try {
    main();
  } catch (error) {
    console.error(`[release-manifest] ERROR: ${error.message}`);
    process.exit(1);
  }
}
