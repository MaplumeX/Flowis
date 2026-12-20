# ADR: Desktop client runtime and multi-platform release pipeline

Status: implemented

## Problem

Flowis runs on a Tauri v2 + React 19 + Rust SQLite/sync core shared between Android and desktop targets, but the desktop runtime was previously an unconfigured stub:

1. `src-tauri/tauri.conf.json` opened a `420×780` mobile-shaped window and lacked `.ico`/`.icns` desktop icons.
2. `src-tauri/plugins/tauri-plugin-focus-service/src/desktop.rs` implemented background timer, cueing, fullscreen, system theme sync, external link opening, and updater hooks as no-ops. Because `src/hooks/useFocusEngine.ts` skips frontend audio inside Tauri runtimes, desktop countdown completion was completely silent with no notification.
3. There was no single-instance guard, system tray with live countdown/`+MM:SS`, close-to-tray protection, window pinning, or desktop auto-updater / multi-platform CI and Release pipeline.

## Decision

Flowis ships a Windows (`x86_64` NSIS), macOS (`aarch64` + `x86_64` DMG and `.app.tar.gz`), and Linux (`x86_64` AppImage and `.deb`) desktop client built on the existing Tauri v2 + Rust SQLite/sync core without regressing Android builds or breaking the sync protocol.

### Desktop-only Rust dependencies and platform isolation
- `[dependencies]` in `src-tauri/Cargo.toml` stays free of desktop-only crates so Android Gradle builds stay lean.
- Desktop-only crates live under `[target.'cfg(not(any(target_os = "android", target_os = "ios")))'.dependencies]`: `tauri` (`tray-icon`, `image-png`), `tauri-plugin-single-instance`, `tauri-plugin-notification`, `tauri-plugin-opener`, `tauri-plugin-updater`, and `tauri-plugin-process`.
- `get_platform_info` returns `PlatformInfo` (`platform`, `isDesktop`, `supportsTray`, `supportsAlwaysOnTop`, `supportsNativeNotification`, `supportsAndroidPermissions`, `supportsUpdater`) so the frontend adapts platform-specific controls and copy cleanly.

### Native runtime, tray, active-session ticker, and window lifecycle
- `src-tauri/src/lib.rs` registers `tauri-plugin-single-instance` first on desktop so secondary launches wake and focus the existing `main` window instead of contending on `flowis.db`.
- `src-tauri/src/desktop_runtime.rs` builds a system tray (`TrayIconBuilder`) with left-click toggle-show/hide/focus and a dynamic menu (`显示 Flowis`, `开始专注` or `暂停专注`/`继续专注`, `结束专注`, `置顶窗口`, `退出 Flowis`). On macOS, the menu bar title displays live timer text.
- A lightweight 1s Rust background ticker (`#[cfg(desktop)]`) runs **only while an active session exists** (zero polling when idle). Each tick computes the authoritative snapshot, updates tray tooltip / macOS title / main window title, and triggers unified cue delivery when `cue_just_triggered` is true (guarded by `cue_fired` so audio/notifications never double-fire):
  - `cue_mode != silent`: sends native OS notification via `tauri-plugin-notification`.
  - `cue_mode == sound_vibrate`: emits `flowis:cue-triggered` to the main window to play the soft synthesized Web Audio bell (deduped in `useFocusEngine.ts`).
- `cue_mode` wire values (`sound_vibrate | vibrate | silent`) stay identical across Android, desktop, and `flowis-server`; desktop UI maps them to `声音 + 通知 / 仅通知 / 静音`.
- Ending from the tray preserves Flowis's safety guard: `grace_overtime`, `overtime`, and `count_up >= 60s` finish directly; early countdown or `< 60s` raises the window and emits `flowis:tray-request-finish` to open `FinishConfirmSheet`.
- Two device-local `AppSettings` keys persist in `app_settings` (excluded from `SYNCED_SETTING_KEYS` so they never sync to Android): `close_to_tray` (default `true`) and `always_on_top` (default `false`).
- `WindowEvent::CloseRequested` hides to the tray on macOS or when `close_to_tray` is `true` (`Cmd+Q` / tray `退出 Flowis` quits). On Windows/Linux when `close_to_tray` is `false`, closing exits directly when idle, or raises the window and emits `flowis:close-while-focusing` when a session is active so `CloseFocusConfirmDialog` offers `hide_to_tray` (primary), `exit_app` (secondary), or cancel.
- `desktop.rs` implements `set_immersive_mode` (`window.set_fullscreen`) and `set_system_bars_theme` (`window.set_theme`); `commands.rs` implements `hide_to_tray`, `set_always_on_top`, `exit_app`, and desktop `open_external_url` (`https://` / `http://` validated via `url::Url` and opened with `tauri-plugin-opener`). Default window is `960×680` centered (`minWidth: 380`, `minHeight: 620`) with native OS decorations.

### Signed desktop auto-updater (`desktop-latest.json`)
- Desktop updates use `tauri-plugin-updater` + `tauri-plugin-process` + free minisign signatures pointing to `https://github.com/MaplumeX/Flowis/releases/latest/download/desktop-latest.json`, leaving Android's `latest.json` schema and path untouched.
- `src-tauri/tauri.conf.json` keeps `bundle.createUpdaterArtifacts: false` with no hardcoded signing key so local builds succeed zero-config. `src-tauri/src/updater_desktop.rs` checks `app.config().plugins.0.get("updater")` for a non-empty `pubkey` (injected via CI `--config` overlay during formal releases) and registers `tauri-plugin-updater` only when present, managing `DesktopUpdaterState::new(false)` otherwise so unsigned local builds launch cleanly with `supported: false` (verified necessary because `tauri-plugin-updater` 2.14.1 deserializes `Config.pubkey` during plugin setup and keeps `UpdaterBuilder::new` crate-private).
- `download_and_install` splits `update.download(...)`, `update.verify(&bytes)`, and `update.install(&bytes)` to emit `flowis:update-progress` (`downloading | verifying | ready`), support cancellation, and trigger `app.restart()` via the `ready` state CTA (`reopen_cached_installer`).
- Zero-dependency `scripts/desktop-updater-manifest.mjs` (covered by Vitest) builds and validates `desktop-latest.json`.

### Multi-platform CI and atomic Release pipeline
- Multi-size `src-tauri/icons/icon.ico` (7 sizes) and `src-tauri/icons/icon.icns` are generated from `src-tauri/icons/icon.png` without overwriting Android mipmap icons.
- `package.json` adds `desktop:dev` and `desktop:build` without altering `scripts/version.mjs`'s 4-file version check.
- `.github/workflows/ci.yml` adds a path-filtered `desktop-build-check` matrix (`windows-latest`, `macos-latest`, `ubuntu-22.04`) running `pnpm build` and `cargo check --manifest-path src-tauri/Cargo.toml --all-targets`.
- `.github/workflows/release.yml` runs `verify` → parallel `build-android`, `build-desktop` (`windows-x86_64`, `darwin-aarch64`, `darwin-x86_64` cross-compiled on `macos-latest`, `linux-x86_64` on `ubuntu-22.04` for older glibc AppImage compatibility), and `release-server-docker` → single atomic `publish-release` job normalizing artifact filenames, generating `desktop-latest.json`, retaining Android `latest.json`, merging `SHA256SUMS.txt`, and creating one GitHub Release (with unsigned macOS Gatekeeper first-open guidance). Real release tags fail closed if signing secrets or any of the 4 desktop updater entries are missing; `dry_run=true` allows unsigned desktop builds when secrets are absent.

### Cross-references
- Extends [the Flowis core engine decision](2026-12-18-flowis-core-and-overtime-engine.md) and [the self-hosted account and sync decision](2026-12-19-self-hosted-account-and-sync.md) (preserving `cue_mode` compatibility and keeping new desktop flags local-only).
- Complements and partially extends [the Android in-app auto-updater and About view decision](../feature/2026-12-19-android-in-app-updater-and-about-view.md) (adding a separate desktop updater path while keeping Android `latest.json` and `FocusUpdater.kt` intact).
- Extends [the Android release and CI testing pipeline decision](../process/2026-12-18-android-release-and-ci-testing-pipeline.md) to orchestrate Android and desktop targets atomically in one release.
- Paired with [the responsive desktop shell and keyboard focus decision](../design/2026-12-20-responsive-desktop-shell-and-keyboard-focus.md).

## Alternatives considered

- **Windows + Linux only (skipping macOS initially)**: Avoids unsigned Gatekeeper notices and macOS runner time, but leaves macOS users without a native build when Tauri v2 already supports it.
- **Single desktop platform only**: Fastest MVP, but misses cross-platform parity requested for Windows, macOS, and Linux.
- **Compact fixed companion window (`~420×720`)**: Reuses mobile layout untouched, but wastes desktop horizontal space and cramps charts and timelines.
- **Main window plus independent always-on-top mini floating timer**: Adds a compact desk timer, but introduces multi-window state sync, position persistence, and cross-OS borderless pinning complexity deferred beyond v1.
- **Barebones desktop without tray, always-on-top, or shortcuts**: Fewer moving parts, but accidental window close kills active focus feedback and gives no background remaining-time indicator.
- **Autostart, global hotkeys, and OS wake lock in v1**: Broadens workflow coverage, but adds native plugin surface, permission prompts, and poor Wayland global-shortcut reliability.
- **Check-only updater opening the browser download page**: Avoids minisign key management, but sacrifices in-app download, signature verification, and restart-to-apply updates.
- **Local-only desktop build without CI/Release integration**: Defers workflow changes, but leaves releases manual and error-prone across three OSes.
- **Custom borderless titlebar (`decorations: false`)**: Sleeker top edge, but requires per-OS drag regions, snap handling, and macOS traffic-light offset maintenance.
- **Minimize to tray only while focusing (exit when idle)**: Removes one desktop toggle, but prevents quick reopening from the tray to start the next session.
- **macOS `aarch64` only (dropping `x86_64`)**: Cuts one CI job, but drops Intel Mac users unnecessarily.
- **Paid Apple Developer notarization and Windows Authenticode signing**: Eliminates OS warnings and guarantees smooth macOS auto-update prompts, but requires paid certificates not available for this release.
- **Native Rust audio crate (`rodio` / `cpal`)**: Plays chimes without a WebView, but adds ALSA/PulseAudio cross-compile complexity on Linux when Web Audio inside the live main WebView covers foreground and hidden-window playback.
- **Frontend-only 500ms polling for tray and notifications**: Reuses existing hook timer, but WebView throttling when hidden to the tray delays notifications and freezes tray countdowns.
- **Sharing Android `latest.json` for desktop updates**: Single manifest file, but conflicts with Tauri v2's `platforms` schema and risks breaking older Android clients.
- **Building Linux AppImage on `ubuntu-latest` (24.04)**: Matches existing CI jobs, but links against newer glibc and breaks older Linux distributions.

## Consequences

- **Verified automated coverage**:
  - `pnpm check` passes end-to-end: `version:check` (`0.1.1` across 4 files), `tsc --noEmit`, 29 Vitest files (148 tests including `desktop-updater-manifest.test.mjs`, `bridge.test.ts`, `updater.test.ts`, `useFocusEngine.test.ts`, and `useDesktopShortcuts.test.ts`), Vite production build (`dist/assets/index-*.js` `318.75 kB` gzip; existing Recharts chunk warning unchanged), `cargo fmt` / `cargo clippy --all-targets -- -D warnings` (0 warnings across `src-tauri`, `tauri-plugin-focus-service`, and `server`), 34 `src-tauri` unit tests (including `format_tray_status_covers_all_phases_and_hours`, `validate_external_url_allows_only_http_and_https`, and local-only settings assertions), 1 `sync_e2e` test, and 5 `flowis-server` integration tests.
  - `cargo build --manifest-path src-tauri/Cargo.toml` compiles the Linux desktop binary cleanly (`36.90s`).
  - `pnpm android:build:debug` cross-compiles `app-universal-debug.apk` (`arm64-v8a`) cleanly with zero Rust errors, confirming desktop-only crates stay isolated.
  - Both `.github/workflows/ci.yml` and `.github/workflows/release.yml` parse cleanly as valid YAML.
- **Implementation-time details recorded**:
  - `updater_desktop.rs` reads `pubkey` strictly from `app.config().plugins.0.get("updater")` (injected via CI `--config`) rather than compile-time env vars because `tauri-plugin-updater` 2.14.1 deserializes `Config.pubkey` on plugin setup and keeps `UpdaterBuilder::new` `pub(crate)`.
  - Added `hide_to_tray` Tauri command so `CloseFocusConfirmDialog` can minimize natively without granting extra frontend window ACL permissions.
  - Tauri CLI warns that `identifier: "com.flowis.app"` ends with `.app` (discouraged on macOS); left unchanged because `com.flowis.app` is locked to the existing Android release keystore and `aapt2` verification check.
- **Operational constraints & risks**:
  - Without paid Apple Developer signing/notarization, first launch on macOS requires Gatekeeper approval (`xattr -cr /Applications/Flowis.app` or right-click Open) and in-place updates may be blocked by Gatekeeper; documented in `release.yml` and `docs/release.md`.
  - Desktop WebView throttling may suspend Web Audio while hidden on some OSes; native OS notifications remain the primary reliable cue when `cue_mode != silent`.
  - Formal release tags require `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, and `TAURI_UPDATER_PUBKEY` GitHub Secrets.
- **Manual multi-OS PR review checks remaining**: Verify Windows/macOS/Linux runtime behavior (single-instance focus, tray live countdown/menu, close-to-tray, pin, native fullscreen, hidden notification + chime, external opener), run `release.yml` with `dry_run=true` to inspect all 4 desktop bundles + `latest.json` + `desktop-latest.json` signatures, and verify Android + desktop bidirectional sync against self-hosted `flowis-server`.
