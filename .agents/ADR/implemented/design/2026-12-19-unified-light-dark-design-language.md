# ADR: Unified light and dark design language

Status: implemented

## Problem

Although [the graphite and electric-lime color system](2026-12-19-graphite-lime-color-system.md) aligned Flowis hues with the brand mark, switching between light and dark mode still produced measurable layout shifts and made the two themes feel like different design languages:

1. **2px layout shift & mismatched material**: `src/styles/global.css` added `border: 1px solid var(--border)` only under `[data-theme="dark"]` for `.surface-card`, `.sheet-panel`, `.dialog-panel`, and `.snackbar-panel`. Under `box-sizing: border-box`, toggling theme shrank inner dimensions by `2px` (`1px` top on sheets) and flipped cards from borderless soft-shadow paper in light mode to solid-bordered wireframes in dark mode.
2. **Inverted `--surface-sunken` polarity**: Light mode stepped `sunken (#eaecef, L=92.7%) < surface (#f4f5f6, L=96.1%) < raised (#ffffff, L=100%)`, whereas dark mode used an off-ramp `#292d33` (`L=18.0%`) that was *brighter* than both `--surface` (`#14171a, L=9.0%`) and `--surface-raised` (`#212428, L=14.3%`). Recessed tracks, segmented wells, and progress rails inverted into lifted grey boxes.
3. **Asymmetric border contrast**: Dark `--border` (`#33373e`, `1.51:1` on surface) and `--border-strong` (`#474c53`, `2.08:1` on surface) read noticeably harsher than light equivalents (`1.18:1` and `1.57:1`), reinforced by a dark-only `-1px 0 0 var(--border)` line on `--shadow-deck-edge`.
4. **Semantic hue/contrast drift**: Light `--flow-digits` / `--flow-fg` (`#4c7b08`, `H=84.5°`, `4.64 / 4.79:1`) and `--success-fg` (`6.27:1`) read restrained, while dark `--flow-digits` (`#c9f155`, `13.88:1`), `--flow-fg` (`#f6fcc5`, `H=66.5°`, shifted `18°` yellow), and `--success-fg` (`#a9eee1`, `13.71:1`) appeared harsh and neon.
5. **Transition tearing & edge parity**: Buttons with `transition-colors duration-150` animated while card surfaces/borders snapped in `0ms`; the `#212428` brand icon on `AboutView` merged into dark `#212428` cards; and `applyThemeToDocument` did not sync `<meta name="theme-color">`.

## Decision

Flowis partially supersedes the dark-mode border, `--surface-sunken`, and semantic foreground/border calibration sections of [the graphite and electric-lime color system](2026-12-19-graphite-lime-color-system.md) — while keeping its cool-graphite neutral ramp, brand alignment, `#c9f155` CTA, non-text chart binding, inverted Snackbar, and pure `#000000` ban intact.

### 1. Unified 1px hairline border geometry
- `.surface-card` and `.dialog-panel` carry `border: 1px solid var(--border)` in **both** light and dark modes; `.sheet-panel` carries `border-top/left/right: 1px solid var(--border)` in both modes; `.app-screen-pushed` carries `border-left: 1px solid var(--border)` in both modes (removing the dark-only `-1px 0 0 var(--border)` from `--shadow-deck-edge`).
- `.snackbar-panel` stays borderless in both modes so the light-background inverted Snackbar in dark mode is not ringed by a dark outline.
- Dark `--border` is softened to `#2f343b` (`1.24:1` on raised `#212428`, matching light `1.29:1`) and `--border-strong` to `#3d424a` (`1.78:1` on surface, closer to light `1.57:1`).

### 2. Monotonic surface hierarchy (`sunken < surface < raised`)
- `src/styles/tokens.css` adds `--neutral-975: #0d1013` (non-black) and `--neutral-850: #272b31`, replacing hardcoded `#292d33`.
- Dark `--surface-sunken` maps to `var(--neutral-975)` (`#0d1013`), yielding `raised vs sunken` symmetry of `1.18:1 / -7.3%` (light) vs `1.22:1 / -8.0%` (dark).
- Dark `--accent-subtle` and `--disabled-bg` map to `var(--neutral-850)` (`#272b31`).
- Direct-on-canvas `bg-surface-sunken` usages are split by role: card-internal wells, tracks, and skeletons remain `bg-surface-sunken`; canvas-level recessed segmented wells (`TimerView` mode switch, `StatsView` period switch) and the active-filter bar (`HistoryView`) carry `border border-border`; canvas-level lifted pills, skeletons, progress track, and empty-state icon circles (`TimerView`, `TimerDisplay`, `TagPill`, `HistoryView`, `MattersView`, `StatsView`) use `bg-accent-subtle` (with `border border-border` on empty-state icon circles).

### 3. Calibrated dark semantic colors & icon edge
- `--flow-cta` remains `#c9f155` to preserve the icon mark.
- Dark `--flow-digits` uses `#b8de4a` (`H=75.4°`, `11.64:1` on `#14171a`, `10.08:1` on `#212428`) and `--flow-fg` uses `#d7f084` (`H=73.9°`, `9.33:1` on `#243f04`), eliminating the `18°` yellow drift from `#f6fcc5`.
- Dark `--success-fg` uses `#63ccb6` (`6.35:1` on `#0b3c33`, matching light `6.39:1`) and `--danger-fg` uses `#ea9e9e` (`7.91:1` on `#3b0d0d`, matching light `7.76:1`), while raw `--success-200` / `--danger-200` tokens stay intact for the inverted Snackbar.
- Dark `--switch-thumb-off` uses `var(--neutral-200)` (`#e0e3e8`).
- `AboutView`'s `favicon.svg` container carries `border border-border` so the `#212428` icon stays crisply bounded on dark `#212428` cards.

### 4. Tear-free instant theme switching & meta theme-color sync
- `applyThemeToDocument` in `src/hooks/useFocusEngine.ts` sets `data-theme-switching="true"` on `document.documentElement` only when `data-theme` actually changes, clearing it after two `requestAnimationFrame` ticks guarded by a monotonic epoch counter so rapid toggles never clear early.
- `src/styles/global.css` disables `transition-duration` under `[data-theme-switching="true"]` to eliminate `0ms / 150ms` transition tearing.
- `applyThemeToDocument` syncs `<meta name="theme-color">` content attributes to `#f4f5f6` / `#14171a` matching the resolved theme.

## Alternatives considered

- **Light `border-color: transparent` + dark `1px` border**: Eliminates the 2px shift while keeping light mode borderless, but retains the material split (shadow-only cards vs bordered cards).
- **Borderless dark cards relying on surface stepping alone**: Unifies the borderless look, but `#14171a` vs `#212428` (`1.15:1`) feels too faint on low-brightness OLED panels.
- **Intermediate dark `--surface-sunken` (`#1a1d21`, between surface and raised)**: Fixes wells inside cards with minimal markup changes, but leaves canvas-level segmented switches raised above the page background rather than recessed.
- **Keep current neon dark semantic tokens**: Lower edit scope, but preserves the perceived split between calm olive/teal light mode and harsh neon dark mode.
- **Unified `150–180ms` global color transition**: Softer fade, but risks subtle desync with Recharts SVG fills and utility transition overrides compared to an atomic instant swap.

## Consequences

- **Verified zero geometry shift & full test coverage**: All 26 contrast pairs pass `check_contrast.py` (`>= 4.5:1`); `tsc --noEmit`, 99 Vitest tests across 20 files, Vite production build, and 8 `shoot.py --strict` captures (`1440px` / `400px` across `default,empty,loading,error`) pass with zero overflow and zero console errors. Headless Chromium measurements confirm `0.00px` bounding-rect delta across light ↔ dark toggles on `TimerView`, `HistoryView`, `StatsView`, `SettingsView`, `AboutView`, and `MatterPickerDialog`, plus clean `<meta name="theme-color">` sync and `data-theme-switching` cleanup.
- **Cohesive visual parity**: Light and dark screenshots confirm identical hairline geometry, monotonic recessed wells, crisply bounded `AboutView` icon, and calmer lime/teal/red semantic balance without neon glare.
- **Manual on-device confirmation**: Live Android `light / dark / system` system bar inversion and OLED low-brightness readability of `#0d1013` recessed wells remain for physical-device review.
