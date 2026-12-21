# ADR: Graphite and electric-lime color system

Status: implemented

## Problem

The shipped brand icon (`public/favicon.svg`, Android launcher icons, and Tauri desktop icons) uses a cool graphite background (`#212428`), crisp cool-white arc (`#E6E6F1`), and electric-lime dot (`#C9F155`), while the app UI previously used the warm beige (`#f9f8f6`), warm brown-charcoal (`#231f1a`), and amber (`#a86421` / `#c97a2b`) palette defined in [the Flowis design system](2026-12-18-flowis-design-system.md). This created a noticeable visual disconnect between the brand mark and the app surfaces.

In addition, several surface dim overlays and deck shadows (`src/styles/global.css`, `src/App.tsx`) hardcoded warm-brown `rgba(...)` values outside `src/styles/tokens.css`, and swapping `--flow-cta` directly to bright `#c9f155` would drop chart-bar contrast on light raised white cards to `1.30:1`.

## Decision

Flowis partially supersedes the color ramp and surface temperature section of [the Flowis design system](2026-12-18-flowis-design-system.md) — keeping its typography, spacing, radii, `480px` max-width bound, state completeness, and pure `#000000` ban intact — with a **cool graphite + electric-lime** palette aligned to the brand icon, preserving dual-state restraint where normal focus stays neutral and lime surfaces strictly for overtime flow and key highlights. Dark-mode border geometry, `--surface-sunken` hierarchy, semantic foreground contrast calibration, and theme-switch frame handling below are subsequently partially superseded by [the unified light and dark design language](2026-12-19-unified-light-dark-design-language.md).

### Programmatic color ramps
Defined in `src/styles/tokens.css` (generated via `generate_ramp.py`, calibrated to low-saturation graphite `6–11%` with zero pure `#000000` values):

- **Neutral (cool graphite)**: `50 #ffffff`, `100 #f4f5f6`, `150 #eaecef`, `200 #e0e3e8`, `300 #c1c6ce`, `400 #9aa1ac`, `500 #6f757e`, `600 #5b6069`, `700 #474c53`, `800 #33373e`, `900 #212428`, `950 #14171a`.
- **Flow Lime**: `100 #f4fce0`, `200 #e6f7b5`, `300 #d9f57f`, `400 #c9f155`, `500 #b6e135`, `600 #8eba0c`, `700 #618007`, `800 #4c7b08`, `900 #243f04`.
- **Success (cool teal-emerald, shifted away from lime)**: `100 #e9fbf8`, `200 #a9eee1`, `300 #69e1ca`, `400 #2cd0b1`, `700 #156657`, `900 #0b3c33`.
- **Danger (cool red)**: `100 #fceeee`, `200 #f2c3c3`, `400 #dc7171`, `600 #b62f2f`, `700 #8d2323`, `900 #3b0d0d`.
- **Tag Dots (retaining the 6 existing `TagColorKey` enum keys)**: `stone #717882`, `amber #c48234`, `sage #3d8a78`, `slate #557899`, `clay #bf675e`, `plum #7d6a94`. *(A restrained warm-amber `--early-*` semantic ramp derived from `#c48234` extends this palette for early-ended countdown status in [the early-ended visual semantics decision](2026-12-21-early-ended-visual-semantics.md).)*

### Semantic mapping & contrast
| Role | Light (`:root`) | Dark (`[data-theme="dark"]`) | Measured Contrast |
|---|---|---|---|
| `--surface` / `--surface-raised` / `--surface-sunken` | `#f4f5f6` / `#ffffff` / `#eaecef` | `#14171a` / `#212428` / `#292d33` | Dark elevation uses raised surface + `1px` `#33373e` border |
| `--text` / `--text-secondary` / `--text-muted` | `#212428` / `#474c53` / `#5b6069` | `#f4f5f6` / `#c1c6ce` / `#9aa1ac` | Light `14.28 / 7.93 / 5.79:1`; Dark `16.48 / 10.48 / 6.91:1` |
| `--accent-fg` on `--accent` | `#f4f5f6` on `#212428` | `#14171a` on `#f4f5f6` | Light `14.28:1`; Dark `16.48:1` |
| `--flow-digits` on `--surface` (and raised card) | `#4c7b08` on `#f4f5f6` (`#ffffff`) | `#c9f155` on `#14171a` (`#212428`) | Light `4.64:1` (`5.07:1`); Dark `13.88:1` (`12.02:1`) |
| `--flow-fg` on `--flow-subtle` | `#4c7b08` on `#f4fce0` | `#f6fcc5` on `#243f04` | Light `4.79:1`; Dark `10.99:1` |
| `--flow-cta-fg` on `--flow-cta` (hover) | `#212428` on `#c9f155` (`#b6e135`) | `#14171a` on `#c9f155` (`#d9f57f`) | Light `12.02:1` (`10.25:1`); Dark `13.88:1` (`14.84:1`) |
| `--danger-fg` on `--danger-subtle` | `#8d2323` on `#fceeee` | `#f2c3c3` on `#3b0d0d` | Light `7.76:1`; Dark `10.70:1` |
| `--danger-cta-fg` on `--danger-cta` | `#ffffff` on `#b62f2f` | `#14171a` on `#dc7171` | Light `6.11:1`; Dark `5.69:1` |
| `--success-fg` on `--success-subtle` | `#156657` on `#e9fbf8` | `#a9eee1` on `#0b3c33` | Light `6.39:1`; Dark `9.37:1` |

### Key implementation boundaries
- **Dual-state restraint**: Normal `--accent` remains cool graphite (`#212428`) in light mode and cool off-white (`#f4f5f6`) in dark mode; electric lime is reserved for overtime flow and highlights.
- **High-contrast solid lime CTA in both themes**: `--flow-cta` uses `#c9f155` paired with dark graphite ink (`#212428` light / `#14171a` dark).
- **Non-text chart binding**: `StatsTrendChart` and `StatsTimeAndStatus` bind overtime bars and legend dots to `var(--flow-digits)` instead of `var(--flow-cta)` so light-mode marks keep `5.07:1` contrast on white cards.
- **Tokenized overlays and launch parity**: `--surface-deck-dim` and `--shadow-deck-edge` replace hardcoded warm-brown `rgba(...)` values in `src/styles/global.css` and `src/App.tsx`; `index.html` `theme-color` and Android `values/themes.xml` / `values-night/themes.xml` mirror `#f4f5f6` / `#14171a`; `DESIGN.md` reflects the updated thesis and token bindings.

## Alternatives considered

- **Cool grey-white + cobalt/slate blue (Apple / Things 3 direction)**: Previously dismissed in [the Flowis design system](2026-12-18-flowis-design-system.md) and rejected again because it diverges from the electric-lime icon mark.
- **Celadon grey-white + deep teal-pine**: Calmer than electric lime, but still leaves a hue gap with the new brand icon.
- **Pure monochrome neutral + single spot accent**: Minimal distraction, but weaker brand identity across everyday views.
- **Using brand lime on all primary buttons and active controls**: Rejected in favor of dual-state restraint so the focus countdown remains calm and overtime flow carries the strongest visual transition.
- **Dark-olive light `--flow-cta` with white text**: Rejected because `#c9f155` with dark graphite ink preserves the signature icon contrast (`12.02:1`) without making buttons look muddy.
- **Keeping existing warm tag dots and hardcoded shadows**: Rejected because warm taupe/brown overlays clash with cool graphite surfaces while adjusting the hex values requires zero schema migration.

## Consequences

- **Verified automated coverage**: All 22 body contrast pairs and 5 non-text chart pairs pass `check_contrast.py`; `tsc --noEmit`, 49 Vitest tests across 12 files, Vite production build (`dist/`), and 8 `shoot.py --strict` captures (`1440px` desktop & `400px` mobile across `default`, `empty`, `loading`, `error`) pass with zero overflow and zero console errors.
- **Visual light/dark verification**: Headless Chromium captures of `TimerView`, `HistoryView`, `StatsView` (including scrolled `会话状态` bar), and `SettingsView` in both light and dark modes confirm cohesive icon-to-UI alignment and clear separation between teal-emerald `正常完成` and lime `心流超时`.
- **Zero migration impact**: Existing `TagColorKey` enum names, SQLite storage, icon assets, typography, spacing, radii, and motion curves remain unchanged.
- **Manual on-device confirmation**: Android cold-launch window background parity (`#F4F5F6` / `#14171A`) and live system bar icon inversion across `light / dark / system` switches remain for physical-device review.
