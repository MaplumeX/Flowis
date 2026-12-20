# ADR: Android release and CI testing pipeline

Status: implemented

## Problem

Flowis had local frontend unit tests (`vitest`), TypeScript checks (`tsc`), and Rust state-machine/SQLite unit tests (`cargo test`), but lacked automated quality gates, release signing, version synchronization, and a reproducible delivery pipeline:

1. No GitHub Actions workflows enforced formatting, linting, tests, or Android native compilation on pull requests or `main` pushes—regressions in the Kotlin foreground-service plugin (`tauri-plugin-focus-service`) or Gradle build could go undetected until a manual build.
2. `src-tauri/gen/android/app/build.gradle.kts` previously signed `release` APKs with the local `debug` keystore. Because Flowis stores all focus history locally in SQLite with no cloud sync, switching signing keys after shipping would force users to uninstall and lose their local database.
3. Version `0.1.0` was duplicated across `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json` with no automated sync or tag verification.
4. Release procedures and the per-release Android physical-device checks noted in [the core architecture and overtime engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md) had no documented checklist.

## Decision

Flowis uses an Android-first, GitHub Actions-driven testing and release pipeline targeting `arm64-v8a` APK distribution via GitHub Releases.

### 1. Distribution scope and automated release workflow
- Releases ship a single-ABI `arm64-v8a` APK (`Flowis-vX.Y.Z-arm64-v8a.apk`) alongside `SHA256SUMS.txt` on GitHub Releases.
- `.github/workflows/release.yml` triggers strictly on stable SemVer tags (`v[0-9]+.[0-9]+.[0-9]+`, no `-rc.N` pre-release channel) plus manual `workflow_dispatch` with `dry_run` (default `true`) for downloading a formally signed Actions artifact and running real-device checks before publishing a GitHub Release.
- Android `versionCode` relies on Tauri v2's monotonic derivation from `X.Y.Z` (e.g. `0.1.0` → `1000`) for in-place overwrite upgrades.
- Every release runs the full quality gate (`pnpm check`) and tag-to-version verification (`node scripts/version.mjs check --tag ...`), builds with `REQUIRE_RELEASE_SIGNING=true`, verifies the resulting APK via `apksigner verify --print-certs` (rejecting `CN=Android Debug`) and `aapt2 dump badging` (asserting `com.flowis.app` and `versionName`), cleans up the temporary keystore under `if: always()`, and publishes via `gh release create --generate-notes`.

### 2. Tiered CI testing gates
- `package.json` provides a single entry point `pnpm check` chaining `pnpm version:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`, and `pnpm check:rust` (`cargo fmt --check` for both `src-tauri/Cargo.toml` and `src-tauri/plugins/tauri-plugin-focus-service/Cargo.toml`, `cargo clippy --all-targets -- -D warnings`, and `cargo test`).
- `.github/workflows/ci.yml` runs on PRs to `main`, pushes to `main`, and `workflow_dispatch`:
  - `quality` (`ubuntu-latest`, Node 24, `pnpm` 12, Rust stable) runs `pnpm check` on every run.
  - `changes` + `android-build-check` runs conditionally when diffs touch `src-tauri/**`, `package.json`, `pnpm-lock.yaml`, or `.github/workflows/ci.yml` (or on `workflow_dispatch`), compiling an `aarch64` Android Debug APK with Temurin JDK 17, `platforms;android-37.0`, `build-tools;36.0.0`, and `ndk;27.3.13750724`.
- `docs/release.md` pairs automated checks with a concise Android real-device smoke checklist (overwrite upgrade preserving SQLite data, lock-screen foreground service, grace-to-overtime transition, pause-gated finish, Android back gesture, and force-close recovery) and one-time keystore/Secrets onboarding instructions.

### 3. Android release signing (strict CI mode + local fallback)
- `src-tauri/gen/android/app/build.gradle.kts` resolves release signing credentials through Gradle 9 configuration-cache-safe `providers.environmentVariable(...)` (`FLOWIS_KEYSTORE_PATH`, `FLOWIS_KEYSTORE_PASSWORD`, `FLOWIS_KEY_ALIAS`, `FLOWIS_KEY_PASSWORD`) first, falling back to gitignored `src-tauri/gen/android/keystore.properties` (documented via `keystore.properties.example`).
- When `REQUIRE_RELEASE_SIGNING=true` (env var or `-PrequireReleaseSigning=true`), incomplete credentials or a missing keystore file throws `GradleException` during configuration.
- When strict mode is not enabled locally and no release keystore is present, Gradle logs an explicit warning and falls back to the `debug` signing config so local release/R8 builds remain convenient.
- Root `.gitignore` ignores `*.jks` alongside `*.keystore`.

### 4. Zero-dependency version synchronization
- `scripts/version.mjs` (Node.js ESM, zero extra dependencies) exposes `pnpm version:check` and `pnpm version:bump <X.Y.Z|patch|minor|major>`, enforcing strict `^\d+\.\d+\.\d+$` across `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `src-tauri/Cargo.lock` (`flowis` package entry), with unit tests in `scripts/__tests__/version.test.mjs`.

## Alternatives considered

- **Bundle desktop installers (Windows/Linux) or Google Play `.aab` / multi-ABI APKs in the first release pipeline**: Rejected because current core functionality centers on Android foreground services and sideloading. Multi-OS runners, desktop `.ico` assets, `.aab` signing, and 32-bit `armv7` cross-compilation double CI complexity and runtime without an immediate need.
- **Local release script using `gh release create` instead of GitHub Actions**: Rejected because public GitHub repos get free Actions runners, and tag-driven cloud builds keep releases reproducible and independent of any single developer workstation.
- **Unconditional Android compilation on every PR, or no Android build check in PR CI**: Unconditional compilation slows pure UI/copy PRs by 5–10 minutes; skipping Android checks lets broken Kotlin/Gradle changes slip into `main` until release day. Path-filtered Debug APK compilation balances feedback speed and safety.
- **Playwright browser E2E smoke suite in the first pass**: Deferred because Vitest + Rust unit tests plus a real-device checklist deliver higher signal-to-maintenance ratio without heavy browser CI dependencies.
- **Continue using Android debug signing temporarily**: Rejected because debug keystore fingerprints differ across machines and CI runners; locking a formal release keystore from the first release protects local SQLite data across overwrite upgrades.
- **Always hard-fail local `release` builds without a keystore**: Rejected in favor of strict enforcement via `REQUIRE_RELEASE_SIGNING=true` in CI plus local debug fallback with a clear warning, keeping local release/R8 inspection accessible on machines without production credentials.
- **Support `vX.Y.Z-rc.N` GitHub Pre-releases**: Declined to keep the release channel simple; pre-release device testing uses `workflow_dispatch` (`dry_run: true`) Actions artifacts instead.

## Consequences

- **Verified local baseline**: `pnpm check` passes across 4 synchronized version files (`0.1.0`), `tsc --noEmit`, 9 Vitest test files (32 tests including 6 for `scripts/version.mjs`), Vite production build, Rust `fmt`/`clippy` (0 warnings across 2 manifests), and 11 Rust tests. All three Android signing modes (strict failure without keystore, PKCS12 formal signing verified by `apksigner` and `aapt2`, and local debug fallback warning) are verified under Gradle 9.9.2 with configuration cache enabled.
- **JDK 17 PKCS12 password constraint**: Verified during implementation that JDK 17 `keytool` defaults to PKCS12, which requires matching store and key passwords; `docs/release.md` documents `-storetype PKCS12` and matching `ANDROID_KEYSTORE_PASSWORD` / `ANDROID_KEY_PASSWORD` secrets accordingly.
- **First remote CI run watchpoint**: `compileSdk = 37` (`platforms;android-37.0`) and AGP `9.5.2` are recent; the first PR push to GitHub Actions on `ubuntu-latest` should be observed to confirm `sdkmanager` package availability and runner compatibility without silently downgrading `compileSdk`.
- **Keystore custody**: Losing the production `.keystore` permanently breaks overwrite upgrade continuity for existing `com.flowis.app` installations; offline backup before configuring GitHub Secrets is mandatory and documented in `docs/release.md`.
- **No existing ADRs superseded**: Inline supersession review found no overlapping `process` records; this ADR complements [the core architecture and overtime engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md) by operationalizing its per-release on-device verification requirement. *(Extended by [the Android in-app auto-updater and About view decision](../feature/2026-12-19-android-in-app-updater-and-about-view.md), which emits `latest.json` alongside the APK and checksums in `release.yml`, and by [the desktop client runtime and release pipeline decision](../architecture/2026-12-20-desktop-client-runtime-and-release-pipeline.md), which adds multi-OS desktop CI checks and atomic Windows/macOS/Linux release bundling alongside Android.)*
