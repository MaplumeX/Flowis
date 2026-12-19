# ADR: Direct finish button during grace window

Status: implemented

## Problem

Under [the custom grace window and pause-gated finish decision](2026-12-18-custom-grace-window-and-pause-gated-finish.md), all active timing phases (`Focusing`, `GraceOvertime`, `Overtime`) hid `结束` behind `暂停`. While that safeguard keeps `Focusing` and deep `Overtime` calm and resistant to accidental termination, it forced users inside the short post-goal `GraceOvertime` window (default `30s`) to tap `暂停` first—entering an awkward `已达目标 · 已暂停（剩 Ns）` state—before tapping `结束` to record an on-time completion.

## Decision

Flowis exempts `GraceOvertime` from pause-gated finishing and replaces its bottom action with a single direct `结束` button, partially superseding clause 2 of [the custom grace window and pause-gated finish decision](2026-12-18-custom-grace-window-and-pause-gated-finish.md):

1. **Single direct `结束` CTA in `GraceOvertime`**:
   - `src/views/TimerView.tsx` assigns a distinct `running-grace` `ctaKey` and renders a single `结束` button (with the `Flag` icon and flow-accent outline styling) instead of `暂停` while `effectivePhase === "grace_overtime"` and the timer is running.
   - Tapping `结束` routes through `handleRequestFinish`, triggers `hapticConfirm()`, and calls `onFinish()` directly without opening `FinishConfirmSheet` (recording `completed` with `actual_focus_sec = planned_sec` and `overtime_sec = 0`).
   - `Focusing` and `Overtime` continue to show only `暂停` while running and require `暂停 → 结束`.
2. **Engine and legacy paused-grace compatibility preserved**:
   - The Rust timing engine (`src-tauri/src/timer.rs`) remains unchanged: `FocusEngine::finish` is already phase-agnostic, and `pause`/`resume` remain supported so any session persisted in `paused` with `paused_from_phase = grace_overtime` continues to render (`TimerDisplay.tsx`) and resume or finish cleanly.
3. **Notification copy updated**:
   - `FocusForegroundService.kt` updates the grace-window notification body from `暂停可按时结束` to `打开可按时结束`.

## Alternatives considered

- **Keeping `暂停 → 结束` in `GraceOvertime`**: Preserved uniform pause-gating across all three running phases and allowed freezing long custom grace windows (up to `3600s`), but forced an unintuitive two-step flow and an awkward `已达目标 · 已暂停` state during the default `30s` wrap-up window.
- **Showing both `结束` and `暂停` side by side in `GraceOvertime`**: Accommodated pausing long custom grace windows alongside one-tap finishing, but cluttered the single-CTA focus stage for the default `30s` grace window.

## Consequences

- **One-tap on-time completion**: Users wrapping up during `GraceOvertime` finish in a single tap without an intermediate paused state.
- **No in-UI pause during `GraceOvertime`**: Users who configure a long custom grace window (up to `3600s`) can no longer freeze the grace countdown from the timer stage.
- **Lower accidental-tap cost**: An accidental tap on `结束` during `GraceOvertime` records a standard `completed` session rather than interrupting an incomplete countdown or active overtime flow.
- **Existing tests updated**: `src/views/__tests__/TimerView.test.tsx` verifies that `focusing` and `overtime` show only `暂停`, while `grace_overtime` shows only `结束` and invokes `onFinish` directly without confirmation.
