# ADR: Custom grace window input and pause-gated timer finish

Status: implemented

## Problem

After shipping the initial focus engine in [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md), two timer UX and configuration constraints surfaced:

1. **Fixed grace-window presets were too rigid**: `SettingsView` and `src-tauri/src/db.rs` restricted `grace_sec` to four hard-coded stops (`0 / 15 / 30 / 60s`), rejecting any other value back to `30s`. Users who wanted a slightly longer wrap-up window (for example `45s` or several minutes) had no way to express it.
2. **Active timing controls exposed Finish alongside Pause**: During `Focusing`, `GraceOvertime`, and `Overtime`, `TimerView` rendered both a Pause button and a live Finish button on the primary stage. Exposing Finish while the clock is actively running added visual clutter to the single-stage focus screen and increased the chance of accidentally ending a session (especially in `GraceOvertime` and `Overtime`, where Finish submits immediately without confirmation).

## Decision

Flowis widens the grace window to a bounded custom integer (`0–3600s`) and gates the Finish action behind `Paused` in the UI, partially superseding the fixed `0 / 15 / 30 / 60s` grace-preset clause of [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md):

1. **Custom grace window (`0–3600s`, default `30s`) across UI and persistence**:
   - `src-tauri/src/db.rs` defines `MAX_GRACE_SEC = 3600` and clamps both read (`get_settings`) and written (`save_settings`) `grace_sec` values to `0..=3600` instead of whitelisting `0 | 15 | 30 | 60`.
   - `src/types/focus.ts` exports `DEFAULT_GRACE_SEC = 30` and `MAX_GRACE_SEC = 3600` and widens `AppSettings.graceSec` to `number`; `src/lib/tauriBridge.ts` mirrors integer rounding and `[0, 3600]` clamping in `createMockBridge.updateSettings`.
   - `src/views/SettingsView.tsx` replaces the 4-option grace `SegmentedControl` with a compact numeric seconds input (`inputMode="numeric"`, digits-only filtering). Values above `3600` show an inline `role="alert"` notice and clamp automatically on `blur` or `Enter`; clearing the input restores the last saved value without an extra save; an unmount cleanup effect flushes any pending valid numeric edit if the user leaves `SettingsView` via the Android back gesture before the input blurs.
2. **Pause-gated Finish workflow on `TimerView`** (partially superseded for `GraceOvertime` by [the direct finish in grace window decision](2026-12-19-direct-finish-in-grace-window.md), which replaces `暂停` with a single direct `结束` button during `GraceOvertime`):
   - During all active timing phases (`Focusing`, `GraceOvertime`, `Overtime`), `src/views/TimerView.tsx` renders only the `暂停` control and hides `结束`.
   - Only in the `Paused` state does the bottom bar render `结束` (using a `Flag` icon) alongside `继续专注`.
   - Clicking `结束` while paused from `Focusing` still opens `FinishConfirmSheet` for early-finish confirmation; clicking `结束` while paused from `GraceOvertime` or `Overtime` finishes directly without a confirmation modal.
   - `src/components/TimerDisplay.tsx` adds a distinct `paused-grace` badge (`已达目标 · 已暂停`) and updates running/paused grace and overtime copy to communicate that pausing inside the grace window still records an on-time completion.
   - The Rust timing engine (`FocusEngine::finish` in `src-tauri/src/timer.rs`) remains phase-agnostic and still supports finishing from any active state; the pause-first flow is strictly a UI safeguard.

## Alternatives considered

- **Keeping fixed grace-window presets (`0 / 15 / 30 / 60s` segmented control + Rust whitelist)**: Present in the previous implementation and simpler to validate, but unable to accommodate user-specific wrap-up intervals beyond the four hard-coded stops.
- **Keeping Finish visible alongside Pause during active timing (`Focusing`, `GraceOvertime`, `Overtime`)**: Present in the previous `TimerView` and one tap shorter to end a completed session, but cluttered the active focus stage and left one-tap immediate termination exposed during live grace and overtime flow.

## Consequences

- **Extra tap to end a session**: Ending from `GraceOvertime` or `Overtime` now requires `暂停 → 结束` (two taps instead of one) in exchange for a calmer active focus stage and protection against accidental termination.
- **Bounded persistence compatibility**: Existing `app_settings` rows (`0`, `15`, `30`, `60`) remain valid with zero schema migration; out-of-range values are clamped deterministically to `3600s` in both Rust SQLite persistence and the frontend mock bridge.
- **Android back-navigation flush**: Committing pending valid numeric edits in `SettingsView`'s unmount cleanup prevents lost edits when Android system back pops the screen without firing `onBlur`.
- **Verified automated coverage**: Rust unit test `custom_grace_window_persists_and_clamps` (`src-tauri/src/timer.rs`) verifies default `30s`, arbitrary persistence (`45s`) governing `GraceOvertime → Overtime`, and `MAX_GRACE_SEC` clamping; Vitest tests in `src/views/__tests__/TimerView.test.tsx` and `src/views/__tests__/SettingsView.test.tsx` verify pause-only running controls, paused-state finish routing (confirm vs. direct), and numeric grace input validation, empty restore, and clamping.
