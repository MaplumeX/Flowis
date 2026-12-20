# ADR: Suppress browser focus outlines globally and standardize input border focus

Status: implemented

## Problem

Inside Android WebView and desktop browsers, tapping buttons, pressing controls, auto-focusing dialog inputs, or clicking Recharts SVG charts displays browser-drawn `:focus-visible` / `:focus` outlines (such as thick outer boxes around icon buttons, numeric input wrappers, and chart containers). This breaks the native Android interaction feel established in [the Android-native interaction system](2026-12-18-android-native-interaction-and-motion.md).

At the same time, focus styling across the codebase was fragmented:

1. `src/styles/global.css` set a global `:focus-visible` `2px solid var(--focus-ring)` outline, backed by `--focus-ring` tokens in `src/styles/tokens.css`.
2. `src/components/SnackbarHost.tsx` appended a `focus-visible:outline-[var(--snackbar-fg)]` utility to five buttons, while `src/components/DurationRuler.tsx` applied a local `outline-none`.
3. Text/numeric/date/time/search/textarea inputs across `TimerDisplay`, `SettingsView`, `MatterFormDialog`, `SessionFormDialog`, and `HistoryFilterDialog` were inconsistent: `TimerDisplay` and `SettingsView` added `has-[:focus-visible]:outline-*` on numeric input wrappers (overlapping with `focus-within:border-text` and risking overwriting `border-danger-border` on error), while the other dialogs lacked unified border-only focus emphasis.
4. Recharts v3 `<BarChart>` enables its default `accessibilityLayer`, injecting `tabindex="0"` and `role="application"` onto `.recharts-surface` so tapping a chart produces an unwanted focus box.

## Decision

1. **Global focus-outline suppression**: Unlayered CSS in `src/styles/global.css` sets `outline: none` across `*:focus, *:focus-visible, .recharts-wrapper:focus, .recharts-wrapper *:focus` with zero JavaScript input-modality listeners. The dead light/dark `--focus-ring` tokens in `src/styles/tokens.css`, `focusRingClass` (and all 5 button usages) in `src/components/SnackbarHost.tsx`, and the redundant local `outline-none` in `src/components/DurationRuler.tsx` are removed.
2. **Border-only input focus**: All 10 form `<input>` and `<textarea>` controls across `src/components/TimerDisplay.tsx` (inline countdown duration editor wrapper/input, keeping `autoFocus` and `border-danger-border` when out of range), `src/views/SettingsView.tsx` (grace-window and quick-duration numeric wrappers/inputs), `src/components/MatterFormDialog.tsx` (name input), `src/components/SessionFormDialog.tsx` (date, start time, duration inputs, and note textarea), and `src/components/HistoryFilterDialog.tsx` (month and search inputs) use `transition-colors duration-150` with `border-text` / `focus-within:border-text` scoped strictly to the non-error branch so `border-danger-border` stays intact when invalid and focused. `MatterFormDialog` keeps `autoFocus`, and non-outline selected-state indicators (`MatterFormDialog` color swatch `ring-2` and `HistoryView` filter dot `ring-2`) remain untouched.
3. **Recharts v3 `accessibilityLayer={false}`**: Both `<BarChart>` instances (`src/components/StatsTrendChart.tsx` and `src/components/StatsTimeAndStatus.tsx`) pass `accessibilityLayer={false}`, reinforced by the `.recharts-wrapper` CSS rule. This removes `tabindex="0"` and `role="application"` from `.recharts-surface` while keeping `recharts@3.11.3`'s intentional non-tabbable `tabindex="-1"` portal/tooltip guards (`div.recharts-tooltip-wrapper` and 13 `<g class="recharts-zIndex-layer_*">` elements per chart) intact.
4. **Uniform application & docs**: The policy applies identically across Android WebView and desktop browsers, and `DESIGN.md` documents the convention while removing stale `focus-visible` entries from the Section 3 component matrix.

## Alternatives considered

- **Keyboard-only modality-gated focus rings (Q1 Option A)**: Rejected to avoid maintaining JavaScript input-modality listeners and to guarantee zero WebView/pointer focus artifacts. Reintroduction condition: when full desktop keyboard navigation becomes a product priority, replace this rule via a superseding ADR.
- **Tight `1px` inner/outer ring on focused inputs (Q2 Option B)**: Rejected as visually heavy inside narrow two-column date/time inputs compared with pure `border-text` border darkening.
- **CSS-only hiding while keeping Recharts `accessibilityLayer` enabled (Q3 Option B)**: Rejected because chart wrappers would retain redundant `tabindex="0"` keyboard focus stops.

## Consequences

- **Verified automated coverage**:
  - Static scans: `0` matches for `--focus-ring`, `focus-visible:outline`, and `has-[:focus-visible]` across `src/`; `0` matches for `focus-visible` across `DESIGN.md`.
  - Unit & type/build checks: `tsc --noEmit` exits 0; Vitest passes **21/21 files (113/113 tests)**, including `SnackbarHost.test.tsx` (7), `SettingsView.test.tsx` (8), `SessionFormDialog.test.tsx` (3), `HistoryFilterDialog.test.tsx` (2), `TimerDisplay.test.tsx` (15), `TimerView.test.tsx` (13), `useFocusEngine.test.ts` (1), and `StatsView.test.tsx` (5, with a regression test stubbing `ResizeObserver` to verify `>= 2` `.recharts-wrapper` containers, no `tabindex` or `role="application"` on `.recharts-wrapper`/`.recharts-surface`, and `0` `[tabindex]:not([tabindex="-1"])` descendants); `vite build` succeeds in `2.44s`.
  - Visual & interactive Chromium checks: `shoot.py --strict` passes desktop (`1440px`) and mobile (`400px`) with zero overflow and zero console errors. Playwright interactive checks on `vite preview` confirm `outlineStyle === "none"` on `TopBar` button click, `MatterFormDialog` autofocused input (with `borderColor: rgb(33, 36, 40)` and swatch `ring-2` `boxShadow` preserved), `SettingsView` grace-window input and parent wrapper (with `borderColor: rgb(33, 36, 40)`), and `StatsView` `.recharts-wrapper` / `.recharts-surface` (zero tabbable descendants, click leaves `document.activeElement === BODY`, bar hover tooltip displays `周四总计 45m · 1 次`, zero console errors).
- **Recharts v3 non-tabbable `tabindex="-1"` detail**: `recharts@3.11.3` hardcodes `tabIndex: -1` on `TooltipBoundingBox.js:126` and `ZIndexPortal.js:36` (14 descendants per chart) specifically to prevent Chromium from making portal `<g>` layers tabbable; regression tests assert `[tabindex]:not([tabindex="-1"])` rather than all `[tabindex]`.
- **Keyboard focus visibility trade-off**: Suppressing focus outlines globally removes default keyboard Tab rings on desktop browsers. Acceptable for Flowis's touch-first Android WebView primary target; re-enabling desktop Tab rings requires a superseding ADR.
- **Manual PR review check**: Final tap/focus feel across interactive controls, inputs, and charts should be confirmed on a physical Android WebView device.
- **Partial supersession**: The global `:focus-visible` suppression clause is superseded by [the responsive desktop shell and keyboard focus decision](2026-12-20-responsive-desktop-shell-and-keyboard-focus.md) (restoring `2px` `--focus-ring` strictly on `:focus-visible` for desktop keyboard navigation); pointer/touch suppression, border-only input focus, and Recharts `accessibilityLayer={false}` remain active.
