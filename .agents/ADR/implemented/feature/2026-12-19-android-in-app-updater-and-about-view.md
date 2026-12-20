# ADR: Android in-app auto-updater and About view

Status: implemented

## Problem

Flowis ships formally signed single-ABI `arm64-v8a` APKs (`Flowis-vX.Y.Z-arm64-v8a.apk`) alongside `SHA256SUMS.txt` on GitHub Releases (`MaplumeX/Flowis`), per [the Android release and CI testing pipeline decision](../process/2026-12-18-android-release-and-ci-testing-pipeline.md). However, users previously had no way inside the app to:

1. View the installed version, app description, or links to the repository, issue tracker, and releases.
2. Discover new releases automatically without interrupting active focus sessions.
3. Download, integrity-check, and launch in-place overwrite installation for an updated APK.

Official `tauri-plugin-updater` does not support Android (`Error::UnsupportedOs` on mobile), and the Flowis Rust crate intentionally carries no HTTP/TLS client dependencies. Meanwhile, the Home `TopBar` already fills a `360px` narrow Android viewport with four icon buttons (`事项` / `记录` / `统计` / `设置`), per [the focus statistics view decision](2026-12-19-focus-statistics-view.md).

## Decision

Flowis provides a zero-new-dependency Android in-app updater and a dedicated `#about` screen that preserves its distraction-free focus stage, local-first storage, and Graphite & Electric-Lime design system:

### 1. Explicit network exception & release manifest (`latest.json`)
- Introduces a narrow, read-only exception to the zero-external-services baseline in [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md): Flowis only fetches public GitHub Releases metadata (`latest.json`) and signed APK assets from `MaplumeX/Flowis`, with zero accounts, telemetry, or cloud sync.
- `scripts/release-manifest.mjs` (zero-dependency Node ESM, covered by `scripts/__tests__/release-manifest.test.mjs`) runs inside `.github/workflows/release.yml` to generate and upload `latest.json` (`version`, `pubDate`, `notes`, `apkUrl`, `sha256`, `size`, `releasePageUrl`) alongside `Flowis-vX.Y.Z-arm64-v8a.apk` and `SHA256SUMS.txt` for both `dry_run` artifacts and published GitHub Releases.

### 2. Native Android updater & external URL opener (`tauri-plugin-focus-service`)
- `src-tauri/plugins/tauri-plugin-focus-service/android/src/main/AndroidManifest.xml` declares `android.permission.REQUEST_INSTALL_PACKAGES`.
- `FocusUpdater.kt` handles all update network I/O and installation using Android built-in `HttpURLConnection`, `MessageDigest` (`SHA-256`), `cacheDir/updates/flowis-update.apk`, and the existing `${applicationId}.fileprovider` (`<cache-path>` already configured in `file_paths.xml`):
  - **Strict HTTPS & host allowlist**: `checkUpdate` and `downloadAndInstall` enforce `https://`, follow redirects manually only within HTTPS, and restrict hosts to `github.com`, `objects.githubusercontent.com`, and `release-assets.githubusercontent.com`.
  - **Permission-first flow**: Checks `packageManager.canRequestPackageInstalls()` before downloading; when denied, returns `needs_permission` and exposes `openUnknownSourcesSettings` (`Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES`, falling back to app details).
  - **Streaming verification & cleanup**: Streams downloads on background threads (`Executors.newCachedThreadPool()`), computes SHA-256 inline, emits throttled `flowis:update-progress` custom events (`downloading | verifying | ready`), supports cancellation, deletes partial/mismatched APKs immediately, and cleans stale files in `cacheDir/updates/` on plugin `load`.
  - **External URL launcher**: Exposes `openExternalUrl` (HTTPS-only `Intent.ACTION_VIEW`) for GitHub repo, Issues, Releases, and browser download fallback without adding `tauri-plugin-opener`.
- `src-tauri/src/commands.rs` and `src-tauri/src/lib.rs` expose 7 commands: `check_app_update`, `can_install_packages`, `download_and_install_update`, `reopen_cached_installer`, `cancel_update_download`, `open_unknown_sources_settings`, and `open_external_url`. `desktop.rs` returns `supported: false` / safe no-ops so desktop builds remain clean.

### 3. Distraction-free auto-check & settings persistence
- `AppSettings` adds `auto_check_updates` (default `true`, `#[serde(default = "default_true")]`) persisted in the existing SQLite `app_settings` KV table with zero schema migration. Ephemeral `lastUpdateCheckAtMs` (24-hour throttle) and `dismissedUpdateVersion` live in `localStorage`.
- `src/hooks/useAppUpdater.ts` runs a silent startup check once settings load when `autoCheckUpdates` is enabled and throttle has elapsed. Silent failures stay in `idle`; modals, errors, or automatic downloads never appear during active focus phases (`focusing`, `grace_overtime`, `overtime`, `paused`).
- Update indicators use `var(--flow-digits)` (`4.64:1` / `5.07:1` light contrast, `13.88:1` / `12.02:1` dark contrast, per [the graphite-lime color system](../design/2026-12-19-graphite-lime-color-system.md)) on the Home `TopBar` Settings button only when `hasUpdate && !activeFocus`, on the `SettingsView` 「关于 Flowis」 row, and as a calm dismissible one-line pill on `TimerView` strictly during `phase === "idle"`.

### 4. Dedicated `#about` route (`AboutView`)
- `SettingsView` appends a 「关于 Flowis」 entry row showing the current version (`vX.Y.Z`) and optional dot, pushing the full-screen `#about` deck route (`src/views/AboutView.tsx`) through existing `App.tsx` navigation and Android LIFO back handling.
- `getAppVersion()` in `src/lib/updater.ts` reads `@tauri-apps/api/app` `getVersion()` inside Tauri (`core:app:default` already permitted), falling back to Vite-injected `__APP_VERSION__` (declared in `src/vite-env.d.ts` and defined in `vite.config.ts` from `package.json`).
- `AboutView` organizes content into three cards: brand header (`/favicon.svg`, `Flowis`, tagline, `vX.Y.Z`), update card (full state matrix `idle | checking | up-to-date | available | needs-permission | downloading | verifying | ready | error | unsupported`, release notes, `scaleX` progress bar, single primary CTA per state, browser fallback, auto-check switch, last-checked time), and project links card (GitHub repo, Issues, Releases). Non-Tauri `useAppUpdater` listens to `hashchange` so `#about?state=...` preview switching works seamlessly during visual audits.

## Alternatives considered

- **Official `tauri-plugin-updater`**: Rejected because it does not support Android (`Error::UnsupportedOs` on mobile) and Flowis currently ships Android APKs only.
- **Query GitHub Releases Latest REST API directly from the app**: Avoids modifying `release.yml`, but hits unauthenticated 60 req/hr/IP rate limits on shared mobile networks; generating `latest.json` at release time is cheaper and carries `sha256` and `size` cleanly.
- **In-app check + open browser download only**: Avoids `REQUEST_INSTALL_PACKAGES` and Kotlin streaming code, but breaks the in-app auto-update experience requested by the user.
- **HTTP client in Rust (`reqwest` + `rustls`) and/or `tauri-plugin-opener`**: Increases cross-compile time, Cargo dependency footprint, and APK size when Android's built-in `HttpURLConnection`, `MessageDigest`, and `Intent.ACTION_VIEW` cover every requirement inside the existing plugin.
- **Silent Wi-Fi pre-download of APKs**: Saves a tap at install time, but requires `ConnectivityManager` handling and unconsented cache/bandwidth usage.
- **Simultaneous desktop updater setup**: Deferred because Flowis has no desktop distribution pipeline, installers, or minisign secrets yet.
- **Inline About card inside `SettingsView` or a 5th Home `TopBar` icon**: Home `TopBar` already fills `360px` viewports, and stacking release notes, progress, and links into `SettingsView` makes settings overly dense.

## Consequences

- **Verified automated coverage**: `pnpm check` passes end-to-end — `version:check` (`0.1.0` across 4 files), `tsc --noEmit`, 15 Vitest files (65 tests including `release-manifest.test.mjs`, `updater.test.ts`, `bridge.test.ts`, `AboutView.test.tsx`, `SettingsView.test.tsx`, and `TopBar.test.tsx` with zero warnings), Vite production build, `cargo fmt` / `cargo clippy --all-targets -- -D warnings` (0 warnings), and 17 Rust unit tests (including `auto_check_updates_defaults_true_and_round_trips`). `pnpm android:build:debug` compiles `app-universal-debug.apk` cleanly with `FocusUpdater.kt` (zero warnings in new Kotlin code) and `REQUEST_INSTALL_PACKAGES` under Gradle 9.9.2 with configuration cache enabled. `.github/workflows/release.yml` parses cleanly as valid YAML.
- **Visual & contrast verification**: All 8 update indicator/text color pairs pass `check_contrast.py` (`4.64:1`–`13.88:1`). Ten strict headless Chromium captures (`shoot.py --strict` across `/#about` `default`, `update-available`, `update-error`, `update-checking`, `update-downloading` at `1440px` and `400px`) pass with zero overflow, console errors, or broken images; duplicate top-right `检查更新` CTA was removed in `error` state so each card keeps a single primary action (`重试`).
- **Operational constraints & risks**:
  - Historical releases published before `latest.json` existed return `404`; mapped to an actionable message with a GitHub Releases browser link.
  - Some Android OEM ROMs customize unknown-sources permission pages or restrict `FileProvider` install intents; mitigated with `ACTION_APPLICATION_DETAILS_SETTINGS` fallback and explicit browser download links.
  - GitHub reachability timeouts (10s connect / 15s read), cancel support, and immediate deletion of corrupt/mismatched APKs prevent stuck states.
  - Overwrite upgrades depend on keeping the production keystore locked in [the Android release and CI testing pipeline decision](../process/2026-12-18-android-release-and-ci-testing-pipeline.md).
- **Manual on-device checks required**: Physical Android verification of silent idle-only auto-check, `#about` navigation and back unwinding, unknown-sources permission flow, live download progress/cancellation, SHA-256 mismatch cleanup, external link opening, and in-place overwrite upgrade preserving SQLite data remains for release testing (`docs/release.md`).
- **Cross-linked active records**: Complements [the Android release and CI testing pipeline decision](../process/2026-12-18-android-release-and-ci-testing-pipeline.md), documents a narrow read-only update-check exception to [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md), and is later extended with an opt-in self-hosted account/sync client in [the self-hosted account and sync decision](../architecture/2026-12-19-self-hosted-account-and-sync.md); no existing records are archived or deleted. *(Home `TopBar` update dot and `SettingsView` About-entry clauses are partially superseded by [the bottom tab navigation shell and Me hub decision](../design/2026-12-19-bottom-tab-navigation-and-me-hub.md), moving both to the `我的` tab and `MeView`. Desktop signed auto-updates via `tauri-plugin-updater` and `desktop-latest.json` extend this decision in [the desktop client runtime and release pipeline decision](../architecture/2026-12-20-desktop-client-runtime-and-release-pipeline.md), keeping Android `latest.json` and `FocusUpdater.kt` untouched.)*
