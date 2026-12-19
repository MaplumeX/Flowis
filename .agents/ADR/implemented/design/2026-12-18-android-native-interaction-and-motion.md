# ADR: Android-native interaction, navigation, and motion system

Status: implemented

## Problem

Although Flowis already has a verified warm off-white color and typography system (see [the Flowis design system](2026-12-18-flowis-design-system.md)), the application still felt like a Web page inside an Android WebView rather than a native Android app:

1. **Modal sheets lacked physical motion and gesture dismissal**: `SettingsSheet`, `TagPickerSheet`, `FinishConfirmSheet`, and the session deletion dialog mounted and unmounted instantaneously (`if (!open) return null`), displayed a non-interactive decorative drag bar, used `16px` modal radii, and relied on a desktop-style top-right `X` close button.
2. **Views and timer phases hard-cut without spatial continuity**: `TimerView ↔ HistoryView`, timer phase transitions (`Idle ↔ Focusing ↔ Grace ↔ Overtime`), bottom CTA swaps, `PostFinishToast`, and inline tag management in `HistoryView` switched abruptly with zero transition.
3. **Navigation hierarchy mixed destinations and lightweight sheets**: Settings grew to 5 grouped sections (including Android battery/notification setup) yet sat in a bottom sheet, while tag management expanded inline inside `HistoryView`.
4. **Android native shell seams leaked Web behavior**: Android system back gestures were not intercepted per overlay/route layer, interactive controls had no native haptic feedback or touch-press feedback, switching light/dark theme inside the app did not update system status/navigation bar icon appearance, and non-input text remained long-press selectable inside the WebView.

## Decision

Flowis incrementally extends [the Flowis design system](2026-12-18-flowis-design-system.md) — keeping its warm off-white light/dark palette, verified contrast ratios, typography scale, and distraction-free zero-bottom-tab focus stage intact — with a cohesive Android-native interaction, navigation, motion, and shell-bridge layer built on `motion` (`motion/react` `15.0.3`) and the existing Android plugin boundary from [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md).

### 1. Layered Android navigation architecture
- `src/App.tsx` maintains a route stack (`["timer"]` pushing `"history"` and/or `"settings"`, preserving `#history` and `#settings` initial hash compatibility for previews and automated visual audits) paired with `src/components/TopBar.tsx`.
- **Settings** is promoted from a bottom sheet to a dedicated pushed full-screen destination (`src/views/SettingsView.tsx`) styled with elevated grouped cards, spring-animated segmented controls, and native-feeling switches. *(Subsequently split into the `#me` hub and three pushed settings sub-pages alongside a flush 4-tab `BottomNav` by [the bottom tab navigation shell and Me hub decision](2026-12-19-bottom-tab-navigation-and-me-hub.md).)*
- All transient contextual actions — `TagPickerSheet`, `TagManageSheet` (extracted from `HistoryView`'s inline panel), `FinishConfirmSheet`, and `DeleteSessionConfirmSheet` — use the unified gesture-driven `src/components/BottomSheet.tsx` primitive without desktop-style top-right `X` close buttons. *(Partially superseded for matter picking and management by [the matter management and dialog redesign](../feature/2026-12-18-matter-management-and-dialog-redesign.md), which replaces `TagPickerSheet` / `TagManageSheet` with `CenterDialog` and the pushed `MattersView` route while keeping `BottomSheet` for `FinishConfirmSheet` and `DeleteSessionConfirmSheet`.)*

### 2. Physics-driven motion system (`motion/react`)
- The app is wrapped globally in `<MotionConfig reducedMotion="user">` so accessibility preferences automatically disable spring/translational motion while keeping transitions instant and clear.
- Shared animation tokens live in `src/lib/motion.ts` and animate GPU-composited `transform` and `opacity` only (never `transition: all` or layout box properties).
- **Modal `BottomSheet` primitive (`src/components/BottomSheet.tsx`)**:
  - Uses `--radius-sheet: 28px` top corners (`border-radius: 28px 28px 0 0`) anchored flush to the bottom edge within the `480px` column, plus a bottom overscroll skirt (`h-24`) so upward rubber-band overdrag never exposes a gap over the scrim.
  - Combines `drag="y"`, `useDragControls()`, `useMotionValue`, and `useTransform` so dragging the top handle/header (or pulling downward when inner scroll is at `scrollTop <= 0`) pulls the sheet smoothly, applies upward rubber-band resistance, and interpolates backdrop scrim opacity live.
  - Dismisses when downward displacement exceeds `min(140px, 30% of panel height)` or downward velocity exceeds `500 px/s`; otherwise snaps back with spring physics.
- **Page & stage transitions**:
  - Native Android opaque deck push/pop transitions (`DECK_PUSHED_SCREEN_VARIANTS` / `DECK_ROOT_SCREEN_VARIANTS` in `src/lib/motion.ts`) animate each full-screen opaque route layer (`bg-surface`, with its own sticky `TopBar`) strictly along `x` (`100% ↔ 0%`) over a gently shifted (`-18%`) and softly dimmed underlying screen, eliminating translucent cross-fade ghosting while preserving background scroll state.
  - `AnimatePresence` transitions smooth `TimerView` stage changes (`DurationRuler ↔ focus guidance`, bottom CTA swaps, `TimerDisplay` phase badges) and `PostFinishToast` entry/exit + swipe-up dismiss. *(Inline `PostFinishToast` layout and swipe-up dismiss are partially superseded by [the root-level floating Snackbar host](2026-12-19-floating-snackbar-host.md), which moves `PostFinishToast`, `timer-error`, and `timer-update-hint` into a bottom `z-40` Material 3 Snackbar overlay.)*
  - `layoutId` shared sliding indicators animate segmented controls (`SettingsView`), quick duration anchors (`DurationRuler`), and tag filter chips (`HistoryView`), paired with `whileTap` spring press feedback across controls.

### 3. Android native shell integration & WebView hardening
- Local plugin `tauri-plugin-focus-service` (`FocusServicePlugin.kt`, Rust `mobile.rs` + desktop no-op `desktop.rs`, Tauri commands in `src-tauri/src/commands.rs`, and `src/lib/tauriBridge.ts`) exposes 3 thin UI-shell commands:
  - `perform_haptic(kind: "tick" | "tap" | "confirm" | "heavy")` → Android `View.performHapticFeedback` (`CLOCK_TICK`, `CONTEXT_CLICK`, `CONFIRM` on API 30+ with `CONTEXT_CLICK` fallback on API 26–29, `LONG_PRESS`), respecting the system touch-feedback setting via `src/lib/haptics.ts` (with 22ms debounce on ruler ticks).
  - `set_system_bars_theme(is_dark: bool)` → `WindowInsetsControllerCompat` toggling `isAppearanceLightStatusBars` and `isAppearanceLightNavigationBars` whenever `useFocusEngine` resolves a light/dark theme change.
  - `set_back_intercept(enabled: bool)` → `ComponentActivity.onBackPressedDispatcher` callback registered in `FocusServicePlugin.load(webView)` and controlled by a centralized LIFO handler stack (`src/hooks/useAndroidBack.ts`). When a sheet is open or a secondary route is active, Android back dispatches `flowis:android-back` to dismiss the topmost layer; at the root `TimerView` with no sheets open, `isEnabled = false` leaves native Android back-to-home intact.
- `src/styles/global.css` hardens WebView ergonomics with Roboto-first Android sans + CJK font stack, non-input `user-select: none` and `-webkit-touch-callout: none` (restored for `input`/`textarea`), `overscroll-behavior: none`, `overflow-x: clip` on `.app-shell`, and `.no-scrollbar` on horizontal filter rails. Global focus-outline suppression and border-only input focus are specified in [the global focus-outline suppression decision](2026-12-19-suppress-focus-outlines.md).

## Alternatives considered

- **Full Material You / Material 3 visual palette overhaul**: Rejected because the existing warm off-white + warm charcoal + flow amber palette gives Flowis distinct identity and already passes all light/dark contrast checks; the core issue was web-like interaction feel rather than color temperature.
- **Keeping Settings as a bottom sheet**: Rejected because Settings holds 5 distinct sections including Android system permission shortcuts, making a bottom sheet feel cramped and modal-stacked (especially when opened from History).
- **Adding a bottom 2-tab navigation bar**: Rejected to preserve the distraction-free single-stage focus screen already committed in [the Flowis design system](2026-12-18-flowis-design-system.md).
- **Zero-dependency CSS + hand-rolled pointer physics**: Rejected in favor of `motion` (`motion/react`) so interruptible spring physics, velocity-based sheet dragging, `AnimatePresence` exit orchestration, and `layoutId` shared element transitions are first-class without reimplementing a physics engine.
- **Adding `vaul` alongside `motion`**: Rejected because `motion/react` already provides `drag="y"`, `useDragControls`, velocity detection, and `useMotionValue` scrim linking without introducing React 19 peer-dependency or Android WebView scroll-lock conflicts.
- **Frontend-only overhaul without Kotlin plugin extensions**: Rejected because native back-gesture stacking, ruler haptic ticks, and system bar icon contrast sync are essential to eliminating WebView seams on real Android devices and fit cleanly into the existing `tauri-plugin-focus-service` plugin.

## Consequences

- **Verified automated coverage**: 8 Rust unit tests (`cargo test`), TypeScript check (`tsc --noEmit`), 14 Vitest tests across 5 files (including `BottomSheet`, `SettingsView`, and `HistoryView`), `check_contrast.py` across 8 light/dark semantic pairs, 22 strict headless Chromium captures (`shoot.py --strict` across `/`, `#history`, and `#settings` at `400px` and `1440px` with zero overflow and zero console errors), and Android universal Debug APK compilation (`app-universal-debug.apk` with NDK `27.3.13750724`) all pass.
- **Bundle & test-setup footprint**: Adding `motion@15.0.3` keeps Vite production bundles cleanly code-split (`index` `139.36 kB` gzip + lazy motion chunks); jsdom unit tests rely on lightweight `matchMedia` and `ResizeObserver` polyfills in `src/test/setup.ts`.
- **Android API & scroll ergonomics**: `HapticFeedbackConstants.CONFIRM` safely falls back to `CONTEXT_CLICK` on Android 8–10 (API 26–29); tall scrollable bottom sheets hand off downward drags only at `scrollTop <= 0`, avoiding scroll-capture fights.
- **Manual on-device verification**: Drag-to-dismiss velocity feel, scroll-top handoff, Android back gesture stacking (sheet → route → launcher), physical haptic crispness, live status/nav bar icon inversion on theme switch, and disabled WebView long-press selection require final confirmation on a physical Android device.
