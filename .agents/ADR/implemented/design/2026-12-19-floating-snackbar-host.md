# ADR: Root-level floating Material 3 Snackbar host

Status: implemented

## Problem

Flowis previously rendered `PostFinishToast`, `timer-error`, and `timer-update-hint` inside a reserved in-flow `<div className="min-h-[48px]">` slot at the top of `TimerView`. Although named and animated like a toast, this layout behaved as a persistent inline banner:

1. **Wrong spatial model for Android**: Android `Toast` is transient and non-interactive, while actionable transient feedback (like `补选事项` / `换事项`) belongs in a floating bottom Material 3 `Snackbar` overlay with clear elevation, auto-dismiss timing, and swipe dismissal.
2. **Unnecessary top layout reservation**: Multiplexing `immersive-top-overlay` and three non-immersive notices inside one inline `min-h-[48px]` slot left blank space above the timer stage even when no feedback was active.
3. **Indefinite persistence & visual ambiguity**: `postFinish` remained on screen indefinitely until manually dismissed via `X`, swipe-up, or starting the next session, and reused pale inline alert fills (`--success-subtle`) rather than a distinct floating surface.

## Decision

Flowis uses a single-slot root-level floating Snackbar layer (`src/components/SnackbarHost.tsx`) mounted inside `.app-viewport` in `src/App.tsx` at `z-40` (above page screens and deck scrims, below `z-50` `BottomSheet` and `CenterDialog`), partially superseding the inline `PostFinishToast` entry/exit and swipe-up dismiss behavior in [the Android-native interaction system](2026-12-18-android-native-interaction-and-motion.md).

### 1. Inverted high-contrast semantic tokens
- `src/styles/tokens.css` defines `--snackbar-bg`, `--snackbar-fg`, `--snackbar-muted`, `--snackbar-success`, and `--snackbar-danger` (mapped in `src/styles/global.css`), reusing existing cool graphite, emerald, and cool red ramp steps so `--flow-*` electric lime remains strictly reserved for overtime flow semantics:
  - Light mode: `#212428` background with `#f4f5f6` text (`14.28:1`), `#c1c6ce` secondary (`9.08:1`), `#a9eee1` success (`11.88:1`), `#f2c3c3` danger (`9.92:1`).
  - Dark mode: `#f4f5f6` background with `#14171a` text (`16.48:1`), `#474c53` secondary (`7.93:1`), `#156657` success (`6.27:1`), `#8d2323` danger (`8.03:1`).
- `.snackbar-panel` applies `--shadow-md` in light mode and `1px solid var(--border)` plus `--shadow-md` in dark mode; `.snackbar-action:hover` uses `color-mix(in srgb, var(--snackbar-fg) 12%, transparent)` so hover feedback works on both inverted polarities.

### 2. Single-slot priority arbitration & tiered auto-dismiss
- `resolveActiveSnackbar` arbitrates one active Snackbar at a time in priority order (extended with `session_deleted` undo in [focus record management](../feature/2026-12-19-focus-record-management.md)):
  1. `error` (`role="alert"`): persistent (never auto-dismisses), with `重新加载` recovery action (or `知道了` for dismissible undo-conflict errors).
  2. `session_deleted` (`role="status"`): `已删除 X 专注记录` + `撤销` action, auto-dismisses after `6000ms` (takes precedence over `post_finish` so reversing an explicit delete stays reachable).
  3. `post_finish` / `discarded_short` (`role="status"`):
     - `discarded_short` (`不足 1 分钟，已直接放弃未记入记录`): pure pill without `X`, auto-dismisses after `3500ms`.
     - `post_finish` (`已专注 ...` + `补选事项` / `换事项`): no `X`, auto-dismisses after `6000ms`; pauses timer on pointer hover/press and while `MatterPickerDialog` is open (resuming with at least `2500ms` remaining so updated matter feedback remains visible).
  4. `update` (`role="status"`): displays `发现新版本 vX` + `查看` + lightweight `X`; auto-hides in memory only after `6000ms`, whereas explicit `X` click or swipe dismisses permanently via `useAppUpdater.dismissBanner()`. Suppressed on `#about` and during immersive focus.
- Dismissible kinds support downward (`offset.y > 28` or `velocity.y > 300`) and horizontal (`|offset.x| > 64` or `|velocity.x| > 400`) swipe-to-dismiss with `hapticTap()` and `dragDirectionLock`. `TOAST_VARIANTS` enters/exits from the bottom animating `transform` and `opacity` only.

### 3. Safe CTA avoidance & TimerView cleanup
- `App.tsx` offsets the floating Snackbar above `TimerView`'s bottom action bar (`calc(max(24px, env(safe-area-inset-bottom)) + 140px)` when idle with focus-mode toggle, `+ 86px` when active/paused, leaving a measured `12px` gap) and anchors at `max(16px, env(safe-area-inset-bottom))` on pushed secondary routes.
- `TimerView` drops the inline `min-h-[48px]` top slot in non-immersive mode and renders `immersive-top-overlay` as an `absolute inset-x-0 top-3 z-20` overlay.
- `App.tsx` owns the `post_finish` `MatterPickerDialog` state so opening it directly pauses the Snackbar timer and renders at `z-50` above the `z-40` Snackbar.

## Alternatives considered

- **Top floating banner below `TopBar`**: Rejected because bottom Snackbars align with Android Material 3 conventions and keep actionable buttons like `补选事项` within thumb reach.
- **Hybrid native `android.widget.Toast` for non-interactive notices**: Rejected because native Toast cannot host actions like `补选事项`, which would require Kotlin/Rust bridge additions and split feedback across two inconsistent visual/motion systems.
- **Keeping an inline top banner with softened styling**: Rejected because it still occupies document flow and violates standard Android expectations for transient feedback.
- **Vertical stack of concurrent Snackbars**: Rejected because stacking multiple bars on a `400px` viewport crowds the `DurationRuler` and bottom CTA.
- **Fixed bottom overlay overlapping `开始专注` / `专注模式`**: Rejected because it temporarily blocks the primary focus action right when a session finishes or errors.

## Consequences

- **Verified automated coverage**: `check_contrast.py` passes all 8 `--snackbar-*` light/dark pairs (`>= 6.27:1`), `tsc --noEmit` exits 0, Vitest passes 73/73 tests across 16 files (including 6 new `SnackbarHost` tests and updated `TimerView` tests), `vite build` succeeds, `rg -n "PostFinishToast" src/ DESIGN.md` returns 0 matches, and `shoot.py --strict` passes desktop (`1440px`) and mobile (`400px`) with zero overflow or console errors.
- **Measured visual clearance**: Headless Chromium captures of the live `discarded_short` flow in both light and dark modes confirm an exact `12.0px` gap above `TimerView`'s bottom action bar with zero console errors.
- **Static CTA offsets**: Bottom offsets for `TimerView` (`140px` idle / `86px` active) depend on the current bottom bar height and padding; changing button heights or text wrapping requires updating `snackbarBottomOffset` in `src/App.tsx`. *(Updated to `218px` / `164px` / `77px` on root tabs to clear `BottomNav` in [the bottom tab navigation shell and Me hub decision](2026-12-19-bottom-tab-navigation-and-me-hub.md).)*
- **Session-scoped update auto-hide**: Auto-hiding the `update` Snackbar after `6s` only clears it in memory for the current session (`TopBar`'s settings indicator dot remains visible).
- **Manual on-device checks remaining**: Android physical-device swipe-down/horizontal gesture feel, safe-area inset hugging, `MatterPickerDialog` z-order/pause feel, and live dark-mode hover contrast remain for PR review.
