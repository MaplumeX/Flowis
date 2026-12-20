# ADR: Flowis core architecture and overtime focus engine

Status: implemented

## Problem

Traditional Pomodoro apps enforce a hard stop when a countdown reaches zero, which interrupts users who have entered deep flow. Conversely, pure stopwatches lack an initial time commitment that helps users start. Building a mobile-first focus app with Tauri v2 on Android also introduces a platform reliability gap: when the app goes to background or the screen locks, the Android WebView throttles or suspends JavaScript timers, causing missed completion cues and drifted elapsed time.

Flowis needs an architecture that:
1. Unifies manual countdown selection, optional non-binding tags, and seamless overtime flow continuation without blocking modals.
2. Keeps timing accurate across screen lock, backgrounding, and process termination on Android while staying portable to future desktop targets such as Windows.
3. Stores focus sessions, tags, and settings locally with zero external services or accounts.

## Decision

Flowis uses **Tauri v2 + React 19 + TypeScript + Vite + Tailwind CSS v4** with a Rust-owned timing and persistence core and a thin Android native foreground-service plugin (`minSdk = 26`, `compileSdk = 37`).

### Timing state machine (Rust)
- Core state lives in Rust (`src-tauri/src/timer.rs`) and computes elapsed time purely from persisted epoch timestamps (`started_at_ms`, `paused_total_ms`, `paused_at_ms`, `planned_sec`, `grace_sec`) plus backward clock-jump clamping (`max(0)`).
- Lifecycle states:
  - `Idle` — user selects duration (`1–120m`, `1m` step, quick anchors default to `15 / 25 / 45 / 60` and are user-configurable `1–6` unique ascending values in [the configurable quick durations decision](../feature/2026-12-19-configurable-quick-durations.md), remembers last-used duration) and optionally picks a tag.
  - `Focusing` — counts down toward `planned_sec`. Pause/resume is supported; paused intervals are excluded from effective focus duration.
  - `GraceOvertime` — triggers seamlessly at `00:00` with a single gentle cue (`sound_vibrate | vibrate | silent`, no blocking dialog). During the configurable grace window (`0–3600s`, default `30s`, clamped to `MAX_GRACE_SEC = 3600`; widened from the original `0 / 15 / 30 / 60s` presets in [the custom grace window and pause-gated finish decision](../feature/2026-12-18-custom-grace-window-and-pause-gated-finish.md)), the clock continues counting continuously; finishing inside the grace window records a standard `completed` session with `overtime_sec = 0` and `actual_focus_sec = planned_sec`.
  - `Overtime` — once elapsed time passes `planned_sec + grace_sec` without confirmation, the UI explicitly displays `+MM:SS` flow overtime (including the continuous grace seconds so no focus time is lost) until the user manually ends the session.
  - `Paused` — freezes elapsed accumulation from `Focusing`, `GraceOvertime`, or `Overtime` until resumed.
- Early termination & tag binding:
  - Finishing before `planned_sec` triggers a lightweight confirmation; sessions with `< 60s` effective focus are discarded without polluting history.
  - Tags are optional and can be attached, changed, or cleared before start, during focus, or via an inline post-finish bar immediately after ending.

### Local persistence (SQLite)
- SQLite is embedded in Rust via `rusqlite` (`bundled`, WAL mode, foreign keys enabled) in `src-tauri/src/db.rs`.
- Tables:
  - `tags (id, name, color_key, created_at_ms, archived_at_ms)`
  - `focus_sessions (id, tag_id REFERENCES tags(id) ON DELETE SET NULL, started_at_ms, ended_at_ms, planned_sec, actual_focus_sec, overtime_sec, paused_sec, status)`
  - `active_session (singleton row)` — persisted on every state transition so process termination / cold relaunch reconstructs the exact countdown or `+MM:SS` overtime state immediately.
  - `app_settings (key, value)` — stores `theme_mode` (`system | light | dark`), `grace_sec` (`0–3600`, default `30`), `cue_mode` (`sound_vibrate | vibrate | silent`), `keep_screen_on` (default `false`), `last_duration_min` (default `25`), `quick_durations_min` (JSON array, `1–6` values in `1–120`, default `[15,25,45,60]`), `focus_mode_enabled` (default `false`), `focus_mode_dnd` (default `false`), and `auto_check_updates` (default `true`, added in [the Android in-app auto-updater and About view decision](../feature/2026-12-19-android-in-app-updater-and-about-view.md), which also introduces a read-only exception strictly for public GitHub Releases checks and APK downloads).
- Deleting a tag sets `tag_id = NULL` on linked sessions rather than deleting historical focus time.

### Android background reliability & cross-platform boundary
- Platform background services are encapsulated in local Tauri v2 plugin `src-tauri/plugins/tauri-plugin-focus-service`, exposing `start_foreground_timer`, `update_foreground_timer`, `stop_foreground_timer`, `set_keep_screen_on`, `trigger_cue`, and `ensure_notification_permission`.
- On Android, Kotlin `FocusForegroundService` (`FOREGROUND_SERVICE_SPECIAL_USE`, `POST_NOTIFICATIONS`, `VIBRATE`) displays a minimal persistent notification showing remaining countdown or `心流 +MM:SS` and fires the single gentle cue reliably under Doze / OEM background restrictions.
- On desktop targets (Linux/Windows), the plugin compiles cleanly with a lightweight no-op adapter (`src/desktop.rs`) so core Rust and frontend code stay cross-platform without conditional clutter.

### Companion design records
Visual tokens, corner radii, contrast ratios, and component contracts are governed by [the Flowis design system](../design/2026-12-18-flowis-design-system.md). Android-native UI shell commands added to `tauri-plugin-focus-service` (`perform_haptic`, `set_system_bars_theme`, `set_back_intercept`), navigation stack transitions, and draggable sheet interactions are governed by [the Android-native interaction and motion decision](../design/2026-12-18-android-native-interaction-and-motion.md). Custom grace-window numeric input (`0–3600s`) and pause-gated timer finishing are governed by [the custom grace window and pause-gated finish decision](../feature/2026-12-18-custom-grace-window-and-pause-gated-finish.md). User-configurable quick duration presets (`1–6` ascending values in `1–120m`) are governed by [the configurable quick durations decision](../feature/2026-12-19-configurable-quick-durations.md). User-facing "事项" terminology, additive `tags` columns (`archived_at_ms`, `sort_order`), pure selection dialogs, and dedicated matter management are governed by [the matter management and dialog redesign](../feature/2026-12-18-matter-management-and-dialog-redesign.md). Opt-in immersive fullscreen focus mode (`set_immersive_mode`), landscape desk clock, and session-scoped Android DND (`set_focus_dnd`, `open_dnd_settings`) are governed by [the immersive focus mode and DND decision](../feature/2026-12-18-immersive-focus-mode-and-dnd.md). Local full-history statistics aggregation (`get_stats`) and `#stats` charts extend the MVP boundary in [the dedicated focus statistics view](../feature/2026-12-19-focus-statistics-view.md). Open-ended count-up timing (`planned_sec = 0`, `last_timer_mode`) partially extends the countdown-only timing engine in [the open-ended count-up timer mode decision](../feature/2026-12-19-count-up-timer-mode.md). Optional self-hosted Docker account sync, soft-delete tombstones, and the shared Rust `reqwest` sync client extend the zero-account local baseline in [the self-hosted account and sync decision](2026-12-19-self-hosted-account-and-sync.md).

## Alternatives considered

- **Pure timer with no history or stats**: Faster initial delivery, but leaves optional tags and overtime flow duration with no lasting feedback or accumulation.
- **Full-featured focus suite (ambient noise, forced break timers, heatmaps, cloud sync)**: Violates the minimalist, distraction-free positioning and bloats MVP scope.
- **Pause-at-zero waiting window before counting up from `+00:01`**: Creates an awkward hesitation and ambiguity over whether waiting seconds count as focus, breaking seamless flow continuity.
- **Completely silent countdown end with visual-only transition**: Zero audio/haptic interruption, but unusable when the phone is locked or resting face-down on a desk.
- **Timestamp recovery + scheduled notifications without an Android Foreground Service**: Avoids Kotlin service code, but scheduled notifications are frequently delayed by Android Doze and Chinese OEM ROMs, and the status bar lacks a live timer indicator.
- **JSON file storage instead of SQLite**: Fewer dependencies, but weaker crash recovery for active sessions and clumsier tag/date aggregation.
- **Vue 3 or Svelte 5 frontend**: Viable alternatives, but React 19 + TypeScript + Vite provides the strongest Tauri v2 desktop/mobile ecosystem for future Windows expansion.
- **Disallow pausing during focus**: Simpler state machine, but real-world interruptions (phone calls, errands) force frustrating session restarts.
- **Screen always-on by default with vibrate-only cue**: Convenient as a desk clock, but increases battery drain and OLED burn-in risk; making sleep default with an explicit Settings toggle handles both desk and pocket usage safely.

## Consequences

- **Verified invariants**: 8 Rust unit tests verify every state transition, grace-window boundary, `< 60s` early discard, pause exclusion, backward clock-jump clamping, SQLite cold-restart recovery, and tag deletion preserving session totals; 8 frontend Vitest tests and 16 strict headless Chromium captures verify UI behavior; Android universal Debug APK builds cleanly with `minSdk = 26` and NDK 27.
- **Android 14+ Foreground Service & permission degradation**: The plugin declares `foregroundServiceType="specialUse"` with a `PROPERTY_SPECIAL_USE_FGS_SUBTYPE` explanation and requests runtime `POST_NOTIFICATIONS` on Android 13+. If notification permission is denied, Flowis continues working safely through SQLite timestamp recovery without crashing.
- **WebView touch gesture isolation**: `DurationRuler` uses explicit pointer capture and `touch-action: pan-y` so horizontal scrubbing does not collide with Android vertical scroll or edge-back gestures.
- **Manual on-device checks required per release**: Screen-off completion cues, persistent notification `+MM:SS` transitions, and mid-session force-close recovery depend on Android OEM firmware behavior and require physical device verification.

Custom early-end interruption reasons (`interrupt_reasons` entity, additive `focus_sessions.interrupt_reason_id`, and optional `FinishConfirmSheet` capture on `>= 60s` countdown early ends) extend this core persistence and finish flow in [the custom interruption reasons decision](../feature/2026-12-20-custom-interruption-reasons-and-review.md).
