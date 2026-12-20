# ADR: Self-hosted Docker account system and offline-first sync

Status: implemented

## Problem

Flowis stores all focus sessions, matters (`tags`), and settings locally in an embedded SQLite database (`flowis.db`). Users who want multi-device sync between Android and desktop Tauri clients, or durable backups beyond one phone, previously had no account or sync mechanism.

At the same time, Flowis's baseline decisions explicitly preserve zero-friction offline startup, uninterrupted focus timing, and local-only data ownership — per [the Flowis core engine decision](2026-12-18-flowis-core-and-overtime-engine.md) and the read-only update-check exception in [the Android in-app auto-updater and About view decision](../feature/2026-12-19-android-in-app-updater-and-about-view.md). Any account system needed to extend that boundary without turning Flowis into a cloud-mandatory app, bloating Android builds with native TLS dependencies, or disrupting active focus sessions.

## Decision

Flowis provides an **optional, self-hosted Docker account and bidirectional incremental sync system** shared by Android and desktop Tauri clients while preserving offline-first local storage and uninterrupted focus sessions.

### 1. Standalone Docker Sync Server (`server/`)
- Lives in a standalone Rust crate (`server/`, separate from `src-tauri/Cargo.toml` so `scripts/version.mjs` and Android Gradle stay untouched) powered by **Axum 0.8 + embedded SQLite (`rusqlite` bundled, WAL, foreign keys ON)**.
- Provides `serve_on_listener` alongside `build_router` so client end-to-end integration tests can spin up the real server router on an ephemeral local port.
- Single container image (`server/Dockerfile`, `linux/amd64` + `linux/arm64` via `.github/workflows/release.yml`, non-root `flowis` user) mounts `/data` for `/data/flowis-server.db` and an auto-generated `0600` `/data/.jwt_secret` (overridable via `FLOWIS_JWT_SECRET`). `docker-compose.yml` provides zero-config startup and `docs/self-hosting.md` documents HTTPS reverse proxies, LAN/Tailscale setup, backups, and password resets.
- CLI modes: `serve` (default, graceful SIGINT/SIGTERM), `reset-password <username> [--password <pw>]` (updates Argon2id hash and revokes all device sessions), and `healthcheck` (probes `127.0.0.1:<port>/api/v1/health` with no `curl`/`wget` dependency).

### 2. Authentication, Session Isolation & Registration Controls
- Username + password (Argon2id hashing, no SMTP dependency), short-lived JWT Access Token (15 min) + rotating SHA-256-hashed Refresh Token (30 days) scoped per device (`auth_sessions`).
- Server env controls: `FLOWIS_ALLOW_REGISTRATION` (default `true`), optional `FLOWIS_INVITE_CODE` (constant-time comparison via `subtle`), `FLOWIS_BIND` (default `0.0.0.0:8080`), `FLOWIS_DATA_DIR` (default `/data`), and `FLOWIS_MAX_BODY_BYTES` (default `2097152`).
- Per-IP rate limiting on `/api/v1/auth/register` and `/api/v1/auth/login` (20 req / 15 min) mitigates brute-force attempts; `ConnectInfo<SocketAddr>` is extracted from `Extensions` alongside forwarded proxy headers.
- Client credentials live separately in `<app_data_dir>/auth_credentials.json` (`0600`, atomic temp-file write + rename) rather than inside `flowis.db`, keeping SQLite backups free of bearer tokens and avoiding headless Linux keyring failures.

### 3. Bidirectional Incremental Sync (`server_seq` + LWW + Tombstones)
- Scope: `tags` (matters), `focus_sessions`, and 5 portable settings (`grace_sec`, `quick_durations_min`, `last_duration_min`, `last_timer_mode`, `cue_mode`). `active_session` and device-specific settings (`theme_mode`, `keep_screen_on`, `focus_mode_enabled`, `focus_mode_dnd`, `auto_check_updates`) stay local; saving device-local settings on a fresh DB compares portable keys against `AppSettings::default()` so defaults are not spuriously marked dirty.
- Server assigns monotonic per-user `server_seq` values on every accepted write. `GET /api/v1/sync/changes?since=<seq>&limit=<n>` computes a unified page boundary across the union of `sync_tags`, `sync_sessions`, and `sync_settings` so pagination never skips rows in another table.
- Client SQLite (`src-tauri/src/db.rs`) rebuilds legacy `tags` tables inside a `PRAGMA foreign_keys = OFF` transaction followed by `PRAGMA foreign_key_check`, replacing table-level `UNIQUE(name)` with partial unique index `idx_tags_active_name` (`WHERE deleted_at_ms IS NULL`), and adds `updated_at_ms`, `deleted_at_ms`, and `sync_dirty` to both `tags` and `focus_sessions`, plus `sync_state` and `setting_sync_meta`.
- Conflicts resolve deterministically via **Last-Write-Wins (`updated_at_ms`)**; active duplicate tag names merge onto the row with the smallest `(created_at_ms, id)`, remapping linked sessions and soft-deleting losers.
- Remote sessions bypass local interval-overlap checks so parallel manual backfills across devices never stall sync.
- Push clean-ups only clear `sync_dirty = 0` when `updated_at_ms` still matches the pushed value, preventing loss of concurrent local edits.
- **Account lifecycle guards**: first login auto-merges guest local data (cloud wins initial portable settings); logout defaults to keeping local data with an optional wipe checkbox (blocked while `active_session` is running); logging in as a different account when another owner's local data exists returns `requires_local_wipe_confirmation` (revoking the unused new token) and requires explicit confirmation to wipe old local data first.

### 4. Client Rust Sync Engine & LAN HTTP Policy
- Sync runs inside Rust (`src-tauri/src/sync.rs` using `reqwest` 0.12 with `default-features = false, features = ["json", "rustls-tls-webpki-roots"]`) so Android and desktop share identical logic, bypass WebView CORS, and allow LAN/Tailscale HTTP self-hosted servers without enabling Android global `usesCleartextTraffic`.
- Maintains a dedicated direct `lan_client` built with `.no_proxy()` for `HttpSecurityLevel::LanHttp` URLs so desktop `HTTP_PROXY` configs with wildcard `NO_PROXY` entries (such as `127.*` or `192.168.*`) cannot hijack local Docker sync traffic.
- HTTP URLs are classified into `lan_http` (loopback, RFC1918, Tailscale/CGNAT `100.64/10`, IPv6 ULA/link-local, `localhost`, `*.local`, `*.lan`, `*.internal`, `*.ts.net`) vs `public_http`; any `http://` connection requires explicit user confirmation.
- Exposes 10 Tauri commands (`get_account_state`, `probe_sync_server`, `register_account`, `login_account`, `sync_now`, `logout_account`, `change_account_password`, `list_account_sessions`, `revoke_account_session`, `delete_account`) with deterministic mock parity in `src/lib/tauriBridge.ts`.
- `src/hooks/useAccountSync.ts` auto-syncs strictly when `phase === "idle"` (startup, throttled foreground return, and 2.5s debounced mutations deferred across active focus sessions); background pulls call `useFocusEngine`'s silent `refreshLocalData()` without flashing loading skeletons.

### 5. Settings Entry & `#account` Screen
- Home `TopBar` stays unchanged (4 uniform icons fitting `360px` viewports). `SettingsView` adds an「账号与同步」entry card at the top pushing a full-screen `#account` route (`AccountView`) plus focused dialogs/sheets (`AccountSwitchDialog`, `ChangePasswordDialog`, `AccountSessionsDialog`, `LogoutConfirmSheet`, `DeleteAccountDialog`), reusing existing Graphite & Electric-Lime tokens strictly (never `--flow-*` for HTTP warnings or sync errors).
- `AccountView` sets `layoutDependency={authMode}` on the `登录 / 注册` segmented thumb so vertical layout shifts from HTTP warnings do not project the thumb mid-flight, and hides the top-right `立即同步` button when `sync-error` shows its single inline `重试` CTA.

### 6. Explicit Exception to Prior Decisions
- Extends [the Flowis core engine decision](2026-12-18-flowis-core-and-overtime-engine.md) and [the Android in-app auto-updater and About view decision](../feature/2026-12-19-android-in-app-updater-and-about-view.md) with an **opt-in** self-hosted account/sync path and a Rust `reqwest` (`rustls-tls-webpki-roots`) dependency. Zero-account offline usage remains the default.

## Alternatives considered

- **Managed BaaS (Supabase Auth + Postgres + RLS)**: Fastest to stand up without maintaining server code, but introduces external hosting dependency, free-tier domain limits, and less predictable direct connectivity for self-hosters.
- **Node.js / TypeScript server (`Hono` / `Fastify`) + SQLite**: Faster initial iteration in JS, but larger container image and memory footprint and duplicates data models across Rust and TS.
- **Backend + external PostgreSQL via multi-container Compose**: Better suited for multi-node scale, but substantially increases backup and operational burden for personal/family self-hosting.
- **BYOS / WebDAV snapshot sync without user accounts**: Avoids server auth entirely, but requires manual WebDAV authorization codes and does not provide multi-user accounts or per-device session revocation.
- **Email + password with mandatory SMTP verification/recovery**: Closer to public SaaS flows, but forces every self-hoster to configure SMTP credentials before first sign-up.
- **Single shared API key instead of accounts**: Simpler server, but offers no multi-user isolation or per-device revocation.
- **Mandatory login wall on first launch**: Eliminates guest merge logic, but breaks Flowis's zero-friction offline-first promise.
- **Manual full-database cloud backup/restore snapshots**: Avoids tombstones and LWW merges, but last-backup-wins overwrites parallel multi-device changes.
- **Syncing active in-progress timer (`active_session`)**: Enables cross-device handoff, but introduces clock-skew handling, concurrent pause/finish conflicts, and Android foreground-service coupling out of scope for v1.
- **Frontend WebView `fetch` sync**: Avoids `reqwest`, but runs into CORS and Android release `usesCleartextTraffic=false` restrictions on LAN/NAS self-hosted servers and complicates atomic SQLite transactions.
- **Mandatory local data wipe on logout**: Keeps device ownership strict, but risks losing offline focus records if a user logs out while disconnected.
- **5th icon on the Home `TopBar`**: More visible entry, but overflows `360px` narrow Android viewports already filled by `事项` / `记录` / `统计` / `设置`.

## Consequences

- **Verified automated coverage**:
  - `pnpm check` passes end-to-end: `version:check` (`0.1.0` across 4 client files untouched by `server/`), `tsc --noEmit`, 23 Vitest files (121 tests including `useAccountSync.test.ts`, `bridge.test.ts`, `AccountView.test.tsx`, `SettingsView.test.tsx`, `TopBar.test.tsx`, zero React `act(...)` warnings), Vite production build, `cargo fmt` + `cargo clippy --all-targets -- -D warnings` (0 warnings across `src-tauri`, `tauri-plugin-focus-service`, and `server`), 32 `src-tauri` unit tests, 1 real two-client end-to-end sync test (`src-tauri/tests/sync_e2e.rs`), and 5 `flowis-server` integration tests (`server/tests/api_sync.rs`).
  - `pnpm android:build:debug` cross-compiles `app-universal-debug.apk` (`170M`, `arm64-v8a`) cleanly under NDK `27.3.13750724` with `reqwest` + `rustls-tls-webpki-roots` (zero Rust errors).
  - YAML validation passes for `.github/workflows/ci.yml`, `.github/workflows/release.yml`, and `docker-compose.yml`.
- **Visual & contrast verification**: All 16 light/dark account color pairs pass `check_contrast.py` (`4.79:1`–`16.48:1`). Twelve strict headless Chromium captures (`shoot.py --strict` across `logged-out`, `http-warning`, `synced`, `syncing`, `sync-error`, and `session-expired` at `1440px` and `400px`) pass with zero overflow, console errors, or broken images; visual review caught and fixed the `account-mode-thumb` layout shift (`layoutDependency={authMode}`) and duplicate CTA in `sync-error`.
- **Operational constraints & risks**:
  - Older client binaries lack `deleted_at_ms IS NULL` filters and would display soft-deleted rows if downgraded; back up `flowis.db` before downgrading.
  - Plaintext HTTP requires explicit per-server confirmation and is labeled visually; reverse-proxy HTTPS or private VPN (Tailscale) is documented in `docs/self-hosting.md`.
  - `docker` is not installed in the dev container, so image build (`server/Dockerfile`), `docker compose up -d`, and GHCR publishing (`release-server-docker` on `vX.Y.Z` tags) remain for Docker-host / CI verification.
- **Manual PR review checks remaining**: Run `docker compose up -d` on a Docker host (verify healthcheck, registration/invite controls, and `docker exec ... reset-password`), and verify physical Android + desktop sync over HTTPS and LAN HTTP (guest merge, bidirectional edits/deletes, offline recovery, zero interruption during active focus, logout keep/wipe, and account-switch guard).
- **Cross-linked active records**: Complements and explicitly extends [the Flowis core engine decision](2026-12-18-flowis-core-and-overtime-engine.md) and [the Android in-app auto-updater and About view decision](../feature/2026-12-19-android-in-app-updater-and-about-view.md); neither existing record is archived or deleted because both retain load-bearing core constraints. *(Home `TopBar` and `SettingsView` account-entry clauses are partially superseded by [the bottom tab navigation shell and Me hub decision](../design/2026-12-19-bottom-tab-navigation-and-me-hub.md), moving the entry card to `MeView` and the attention dot to `BottomNav`.)*

The sync protocol is extended with the 4th entity `sync_interrupt_reasons`, additive `sync_sessions.interrupt_reason_id`, 4-table unified pagination, and legacy-server `acceptedInterruptReasonIds` guarding in [the custom interruption reasons decision](../feature/2026-12-20-custom-interruption-reasons-and-review.md).
