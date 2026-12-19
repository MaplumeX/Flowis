# ADR: Immersive focus mode with Android Do Not Disturb

Status: implemented

## Problem

During an active focus session, Flowis previously left the top navigation bar (`事项`, `记录`, `设置`) and Android system status/navigation bars visible, kept the pause button permanently on screen, and did not silence incoming notification banners from other apps. Users who want the distraction-free "focus mode" common in Pomodoro apps needed both a clean full-screen visual sanctuary (including landscape desk-clock use) and automatic system notification silencing that still respects Flowis's seamless overtime flow (`+MM:SS`) and existing screen-on and pause-gated finish contracts.

## Decision

Flowis provides an opt-in **Immersive Focus Mode** with optional **Android Do Not Disturb (DND)** integration, extending [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md), [the Flowis design system](../design/2026-12-18-flowis-design-system.md), [the Android-native interaction and motion decision](../design/2026-12-18-android-native-interaction-and-motion.md), and [the custom grace window and pause-gated finish decision](2026-12-18-custom-grace-window-and-pause-gated-finish.md) without weakening their invariants:

1. **Additive persisted preferences (`app_settings`)**:
   - `src-tauri/src/models.rs` and `src-tauri/src/db.rs` add `focus_mode_enabled` and `focus_mode_dnd` booleans (both defaulting to `false` with `#[serde(default)]`) to `AppSettings`, persisted in the existing `app_settings (key, value)` table with zero schema migration.
   - `src/types/focus.ts`, `src/lib/tauriBridge.ts`, and `src/hooks/useFocusEngine.ts` mirror both settings and expose `immersiveActive`, `dndGranted`, `dndActive`, `toggleFocusMode`, `toggleKeepScreenOn`, `enterImmersive`, and `exitImmersive`.

2. **Same-stage seamless immersive UI & landscape desk clock**:
   - Immersive mode stays on `src/views/TimerView.tsx` using the active warm off-white / warm charcoal theme and Flow Amber overtime tokens (no forced dark switch, no pure `#000`).
   - Idle `TimerView` renders a compact `专注模式` toggle pill (`aria-pressed`) that remembers `focusModeEnabled`. Starting a session or cold-recovering an active session with `focusModeEnabled: true` enters immersive fullscreen automatically; finishing exits immersive fullscreen before presenting the post-finish Snackbar (`SnackbarHost`).
   - While immersive fullscreen is active (`data-immersive="true"` in `src/App.tsx`), `TopBar` hides and `FocusServicePlugin.setImmersiveMode` hides Android system bars (`WindowInsetsControllerCompat` + `BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`), re-syncing light/dark system bar icons upon exit. During active non-immersive timing, `src/components/TopBar.tsx` offers a compact fullscreen re-entry button so users can step out temporarily without interrupting timing or session-level DND.
   - On running phases (`focusing`, `grace_overtime`, `overtime`), controls and secondary hints auto-hide after `3000ms` of inactivity (`opacity`/`transform` only), leaving enlarged tabular digits (`src/components/TimerDisplay.tsx`), hairline progress bar, and subtle matter label (or clean empty space when matterless).
   - Tapping empty stage space toggles the floating overlay (`退出全屏`, `免打扰中` status badge when active, `常亮` quick toggle reusing `keepScreenOn`, and bottom `暂停`). While `paused` or when a modal sheet/dialog is open, controls remain visible and preserve the pause-gated `结束` + `继续专注` flow.
   - Android Back (registered on `useAndroidBack` above root in `src/App.tsx`) and keyboard `Escape` exit immersive fullscreen prior to route navigation or app exit.
   - In landscape orientation (`@media (orientation: landscape)` in `src/styles/global.css`), `.app-viewport[data-immersive="true"]` widens from `480px` to `100%` to display centered oversized tabular digits (`clamp(72px, 24vh, 144px)`, scaling gracefully for `H:MM:SS` / `+MM:SS`) as a desk clock while portrait stays bounded at `480px`.

3. **Android DND lifecycle & graceful degradation**:
   - `tauri-plugin-focus-service` declares `ACCESS_NOTIFICATION_POLICY` in `android/src/main/AndroidManifest.xml` and delegates DND control to `FocusDndManager.kt`, using `NotificationManager.INTERRUPTION_FILTER_PRIORITY`.
   - `FocusDndManager` checks `isNotificationPolicyAccessGranted` and only takes ownership when `currentInterruptionFilter == INTERRUPTION_FILTER_ALL`, recording ownership and prior filter in `SharedPreferences` (`flowis_focus_dnd`) so finishing never turns off a user's preexisting system DND.
   - `src-tauri/src/commands.rs` keeps DND active across `focusing`, `paused`, `grace_overtime`, and `overtime` whenever an active session runs with `focus_mode_enabled && focus_mode_dnd`, and restores the prior filter on `finish_focus`, settings toggle-off, or idle startup snapshot. `FocusForegroundService.kt` also invokes `FocusDndManager.restoreIfManaged` on `ACTION_STOP` and `onDestroy()` as a force-stop safety net.
   - While Flowis manages DND, `FocusForegroundService.playSingleNotificationTone` uses `AudioAttributes.USAGE_ALARM` so Flowis's own gentle completion chime is not muted by Flowis's priority filter; outside Flowis-managed DND it retains `USAGE_NOTIFICATION`.
   - `SettingsView.tsx` exposes `专注模式` and `联动系统免打扰` under `专注与心流`: Android displays live `dndGranted` status with a `去授权` shortcut (`openDndSettings`) refreshed on focus/visibility return, while desktop (`desktop.rs`) and ungranted environments degrade silently to pure immersive fullscreen without blocking timer startup.

4. **Independent screen-on reuse**:
   - Entering immersive fullscreen never mutates `keepScreenOn` automatically; the floating overlay's `常亮` control writes to the same `keepScreenOn` setting, preserving default battery and OLED safety.

## Alternatives considered

- **Strict app-blocking / anti-exit lock mode (UsageStats + overlay / accessibility service)**: Rejected because Android lock-screen permissions and OEM background quirks introduce heavy maintenance and permission friction incompatible with Flowis's minimalist positioning.
- **In-app strict rules only (disallowing pause / harsh early-exit penalties)**: Rejected because it cannot silence external system notification banners and conflicts with Flowis's pause-friendly flow philosophy.
- **Forcing warm-charcoal dark overlay regardless of light/dark theme**: Rejected because daytime light-mode users experience an abrupt dark flash and lose theme consistency.
- **Always-visible muted bottom bar without auto-hide**: Rejected because persistent buttons weaken the calm "time-only" sanctuary during deep focus.
- **Auto-entering Focus Mode on every start with Settings-only toggle**: Rejected because users switch between background timing and deep immersive focus per session; a remembered lightweight toggle on the timer stage avoids extra navigation.
- **Releasing DND upon reaching `00:00` (before overtime flow) or during `paused`**: Rejected because overtime flow is a continuation of deep focus and brief pauses should not trigger a flood of queued notifications.
- **Using `INTERRUPTION_FILTER_ALARMS` instead of `INTERRUPTION_FILTER_PRIORITY`**: Rejected because silencing all calls risks missing urgent starred contacts.
- **Forcing `keepScreenOn` automatically when entering immersive mode**: Rejected because it violates the battery and OLED burn-in safeguard established in [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md).

## Consequences

- **Verified automated coverage**:
  - 12 Rust unit tests (`cargo test --manifest-path src-tauri/Cargo.toml`), including `focus_mode_settings_default_false_and_roundtrip` verifying default `false`, SQLite roundtrip, and legacy JSON compatibility.
  - TypeScript typecheck (`npx tsc --noEmit`), 32 Vitest tests across 8 files (including `bridge.test.ts`, `TimerView.test.tsx`, and `SettingsView.test.tsx` covering idle toggle, 3s auto-hide, tap-to-reveal, paused persistence, `Escape` exit, Android DND permission flow, and desktop degradation), and Vite production build (`pnpm build`).
  - Contrast audit (`check_contrast.py` passing 8 body semantic pairs `>= 4.5:1` and 2 large flow-digit pairs `>= 3.0:1`) and 12 strict headless Chromium captures (`shoot.py --strict` across `/`, `/?state=immersive`, and `#settings` at `400px` portrait and `1440px` landscape with zero overflow or console errors).
  - Android universal Debug APK (`app-universal-debug.apk`) and AAB compiled cleanly with NDK `27.3.13750724`, confirming Kotlin (`FocusDndManager.kt`, `FocusServicePlugin.kt`, `FocusForegroundService.kt`) and merged `AndroidManifest.xml` build cleanly.
- **Permission-revocation resilience**: Every `NotificationManager.setInterruptionFilter` call is guarded by `isNotificationPolicyAccessGranted` and `runCatching`, preventing `SecurityException` crashes if a user revokes DND access mid-session.
- **Modal / auto-hide coordination**: Opening `FinishConfirmSheet` or `MatterPickerDialog` pauses the 3-second fade timer so controls never shift beneath an open modal.
- **Manual on-device Android verification required per release**: Physical device testing is still required to verify OEM system-bar transient swipe-reveal behavior, landscape desk-clock ergonomics, DND priority filtering and completion chime audibility under DND, preservation of preexisting user DND, and restoration after force-close.
