# ADR: Open-ended count-up timer mode

Status: implemented

## Problem

Flowis previously modeled every focus session as a fixed-duration countdown (`1–120m`) that transitions into a grace window and seamless overtime flow. That works well when a user has a rough time commitment in mind, but adds unnecessary friction for open-ended work (reading, research, deep exploration) where the user simply wants to start timing from `00:00` without picking a duration or receiving an end-of-countdown cue.

Adding count-up timing also needed to stay faithful to three existing Flowis constraints:
1. Keep the Home `TopBar` at its 4 uniform `44×44px` icon destinations so `360px` Android screens do not crowd (see [the dedicated focus statistics view](2026-12-19-focus-statistics-view.md)).
2. Reserve electric lime (`--flow-*`) strictly for overtime flow semantics (see [the graphite and electric-lime color system](../design/2026-12-19-graphite-lime-color-system.md)).
3. Preserve zero-migration SQLite compatibility, pause-gated accidental-exit protection, and reliable Android foreground-service timing across screen lock and cold relaunch (see [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md) and [the custom grace window and pause-gated finish decision](2026-12-18-custom-grace-window-and-pause-gated-finish.md)).

## Decision

Flowis provides an open-ended **count-up mode** alongside countdown mode, partially extending the countdown-only scope of [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md) without altering any existing countdown, grace-window, or overtime behavior:

1. **In-stage mode switcher with persisted preference**:
   - `src/views/TimerView.tsx` renders a compact `layoutId` segmented pill (`倒计时 | 正计时`) above `TagPill` strictly in the `idle` state, reusing `SettingsView`'s `--surface-sunken` / `--surface-raised` / `INDICATOR_SPRING` styling (`15.58:1` / `7.31:1` light and `14.28:1` / `8.06:1` dark contrast).
   - The last-used mode persists in the existing `app_settings` KV table under key `"last_timer_mode"` (`"countdown" | "count_up"`, default `"countdown"`).
   - Both the mode switcher and `DurationRuler` exit when a session starts; switching to count-up hides `DurationRuler` while keeping a `min-h-[120px]` slot so the primary CTA stays vertically anchored, and idle stage spacing tightens (`gap-4 py-2`) for narrow portrait heights (`360×640`).
2. **Pure open-ended timing and Android foreground service**:
   - Count-up sessions start at `00:00` and accumulate elapsed focus seconds indefinitely (switching from `MM:SS` to `H:MM:SS` via `formatTimerDigits` at `>= 100m`, matching [the Flowis design system](../design/2026-12-18-flowis-design-system.md)).
   - There is no target duration, no end cue, no `GraceOvertime` phase, and no `Overtime` phase; `remaining_sec` and `overtime_sec` remain `0`.
   - `FocusForegroundService.kt` checks `plannedSec <= 0L` to skip `setAlarmClock` exact alarm scheduling and suppress completion cues (including in `ACTION_CUE_ALARM`), displaying `正计时 · 已专注 MM:SS` while running and `已暂停 · 已专注 MM:SS` while paused.
3. **Pause-gated finish with direct save at `>= 60s`**:
   - While running, count-up renders only `暂停` (neutral graphite, never `--flow-*`), keeping the active focus stage calm and resistant to accidental termination.
   - In the paused state, tapping `结束` with `< 60s` effective focus opens `FinishConfirmSheet` to warn and discard; tapping `结束` with `>= 60s` saves and finishes directly (without a misleading "提前结束" modal, matching paused `Overtime`).
4. **Zero-migration persistence using `planned_sec = 0`**:
   - Both `active_session` and `focus_sessions` keep their existing columns untouched. A count-up session is encoded by `planned_sec = 0` (`grace_sec = 0`, `cue_fired = false`).
   - `TimerSnapshot` exposes a derived `timer_mode: "countdown" | "count_up"` (computed from `rec.planned_sec == 0` when active, or `settings.last_timer_mode` when idle), and `start_count_up` is registered alongside `start_focus` in `src-tauri/src/commands.rs` and `src-tauri/src/lib.rs`.
   - Finishing a count-up session with `>= 60s` saves `status = 'completed'`, `planned_sec = 0`, `overtime_sec = 0`, and `actual_focus_sec = elapsed_sec`.
   - `src/components/SessionTimeline.tsx` renders `正计时` instead of `目标 0m` when `session.plannedSec === 0`.
   - `src/components/SessionFormDialog.tsx` surfaces a read-only `正计时` badge in edit mode, preserves `planned_sec = 0` and exact duration when only note, matter, or start time changes, and shows a tailored warning when explicitly converting duration to a fixed-duration record.
   - `StatsView` includes count-up sessions in total focus time, regular graphite trend bars (not `--flow-*`), matter breakdown, 24-hour distribution, lenient streak, and the `completed` status bucket.

## Alternatives considered

- **Placing the mode switch as a 5th icon in the Home `TopBar`**: Rejected because `360px` Android screens already fill the right-side bar with 4 uniform `44×44px` icon buttons, and a bare icon would be less self-explanatory than a labeled `倒计时 | 正计时` pill.
- **Putting mode selection inside `SettingsView`**: Keeps the timer stage slightly sparser, but creates excessive friction when users switch between timed and open-ended sessions day to day.
- **Optional interval / milestone reminders during count-up**: Turns count-up into a second alarm-scheduling feature with extra settings UI and weakens the clean boundary between open-ended timing and countdown-with-overtime.
- **Direct `结束` CTA while running (or `暂停` + `结束` side by side)**: One tap shorter to stop, but breaks the single-CTA calm focus stage and accidental-termination protection established by [the custom grace window and pause-gated finish decision](2026-12-18-custom-grace-window-and-pause-gated-finish.md).
- **Adding a `mode` SQLite column or a 4th `SessionStatus = 'count_up'`**: Enables dedicated mode filtering in `#history` and a separate slice in `StatsTimeAndStatus`, but requires schema migration and synchronized changes across Rust/TS enums, history filters, and statistics charts; `planned_sec = 0` is unambiguous and can be queried later without upfront columns.

## Consequences

- **Verified automated coverage**: `pnpm check` passes end-to-end — `version:check` (`0.1.0`), `tsc --noEmit`, 99 Vitest tests across 20 files (including `bridge.test.ts` count-up lifecycle/stats/mode persistence, `TimerDisplay.test.tsx`, `TimerView.test.tsx`, `SessionFormDialog.test.tsx`, and `HistoryView.test.tsx`), Vite production build (`dist/assets/index-D0p-Kd_w.js`), `cargo fmt --check` across both crates, `cargo clippy --all-targets -- -D warnings`, and 27 Rust unit tests (including `count_up_lifecycle_pause_cold_restart_and_short_discard`). Android universal Debug APK (`app-universal-debug.apk`) builds cleanly with NDK `27.3.13750724` and zero Kotlin errors in `FocusForegroundService.kt`.
- **Factual alignment with existing digit formatting**: The implementation reuses `formatTimerDigits` verbatim (`>= 100m` switches from `MM:SS` to `H:MM:SS`) rather than altering it to `>= 60m`, preserving [the Flowis design system](../design/2026-12-18-flowis-design-system.md) invariant.
- **Zero-migration rollback safety**: Opening a database containing `planned_sec = 0` rows or `last_timer_mode` with an older binary keeps all data intact and readable without crashing (though the older `SessionTimeline` UI would display `目标 0m`).
- **Manual on-device checks remaining for PR review**: Confirm `360px–400px` narrow-screen ergonomics for the mode pill + `TagPill` + digits + `专注模式` + CTA stack, screen-off/background notification displaying `正计时 · 已专注 MM:SS` with zero completion sound/vibration, process-kill cold relaunch recovery, landscape immersive `H:MM:SS` (`>= 100m`) centering, and `#history` / `#stats` presentation with regular graphite trend bars.
