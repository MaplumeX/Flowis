# ADR: Flowis design system

Status: implemented

## Problem

Flowis needs a minimalist yet refined visual system that feels calm and well-crafted in everyday use without relying on heavy thematic styling or decorative bloat. The interface must work comfortably in both light and dark modes on mobile Android screens (`~400px`) while scaling cleanly to future desktop windows, and it must visually distinguish normal countdown focus from overtime flow without jarring color flashes or contrast failures.

## Decision

Flowis uses a **warm off-white everyday utility** design system implemented via semantic CSS custom properties (`src/styles/tokens.css`), Tailwind CSS v4 `@theme inline` mappings (`src/styles/global.css`), and documented in `DESIGN.md`.

### 3-line direction
- **Visual thesis**: Soft warm off-white surfaces and warm charcoal typography form a calm, understated everyday instrument, deriving refinement from generous harmonious radii (`12px` cards, `16px` sheets, full-pill primary actions and tags), subtle surface stepping, and generous whitespace rather than ornamental borders or gimmicks.
- **Content plan**: Single-screen action stage (minimal top bar → optional tag pill → large tabular time display → horizontal precision ruler dial + quick anchors → single solid pill CTA) with no bottom tab bar; secondary History view pairs a unified Today/Week summary card with a date-grouped timeline.
- **Interaction thesis**: Two restrained micro-interactions — damped tick-snapping on the horizontal duration ruler, and `250ms ease-out` opacity/transform recession of non-essential controls when focus begins or transitions smoothly into warm-amber overtime flow.

### Programmatic color ramps & verified contrast
Generated via `generate_ramp.py` and verified via `check_contrast.py` (pure `#000000` is banned across all tokens):

- **Neutral (`--neutral-*`)**: `50 #ffffff`, `100 #f9f8f6`, `150 #f1eee9`, `200 #ded9d2`, `300 #c2baaf`, `400 #a69b8d`, `500 #897c6c`, `600 #706557`, `700 #574e42`, `800 #3d372e`, `900 #231f1a`, `950 #181613`.
- **Flow Amber (`--flow-*`)**: `100 #fdf5ed`, `200 #f4d6b8`, `300 #eab785`, `400 #dd9954`, `500 #c97a2b`, `600 #a86421`, `700 #864f18`, `800 #623910`, `900 #3e2409`.
- **Danger (`--danger-*`)**: `100 #fcefee`, `200 #f1c4c1`, `400 #d7726b`, `600 #aa3730`, `700 #862923`, `900 #3b100d`.
- **Success (`--success-*`)**: `100 #f0faf4`, `200 #bce5cf`, `700 #286142`, `900 #133422`.

Semantic mapping (components consume semantic tokens only; dark mode swaps `[data-theme="dark"]` aliases without per-component overrides):

| Role | Light (`:root`) | Dark (`[data-theme="dark"]`) | Measured Contrast |
|---|---|---|---|
| `--surface` / `--surface-raised` | `#f9f8f6` / `#ffffff` | `#181613` / `#231f1a` | Dark elevation uses raised surface + `1px` `#3d372e` border |
| `--text` / `--text-secondary` / `--text-muted` | `#231f1a` / `#574e42` / `#706557` | `#f9f8f6` / `#c2baaf` / `#a69b8d` | Light `15.43 / 7.69 / 5.36:1`; Dark `17.01 / 9.40 / 6.62:1` |
| `--accent` / `--accent-fg` | `#231f1a` / `#f9f8f6` | `#f9f8f6` / `#181613` | Light `15.43:1`; Dark `17.01:1` |
| `--flow-digits` (large timer) | `#a86421` on `#f9f8f6` | `#dd9954` on `#181613` | Light `4.39:1`; Dark `7.53:1` (>= 3:1 large) |
| `--flow-fg` on `--flow-subtle` | `#864f18` on `#fdf5ed` | `#f4d6b8` on `#3e2409` | Light `6.19:1`; Dark `10.37:1` |
| `--flow-cta-fg` on `--flow-cta` | `#ffffff` on `#a86421` | `#181613` on `#dd9954` | Light `4.66:1`; Dark `7.53:1` |
| `--danger-cta-fg` on `--danger-cta` | `#ffffff` on `#aa3730` | `#181613` on `#d7726b` | Light `6.37:1`; Dark `5.60:1` |
| `--success-fg` on `--success-subtle` | `#286142` on `#f0faf4` | `#bce5cf` on `#133422` | Light `6.84:1`; Dark `9.89:1` |

### Typography, layout, radii & motion guardrails
- **Typography**: System sans stack with CJK clarity (`-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", Roboto, "Segoe UI", sans-serif`). Timer digits enforce `font-variant-numeric: tabular-nums; font-weight: 600; line-height: 1.0;` at `clamp(56px, 16vw, 72px)`. Body UI text uses `14px/16px` (`400/500`, never `< 400`), CJK line-height `1.6`.
- **Spacing & Bounds**: Fixed spacing scale (`4 8 12 16 24 32 48 64`); group gap strictly exceeds inner gap. Main app container is centered with `max-width: 480px`, `min-height: 100dvh`, respecting mobile safe-area insets. Touch targets are minimum `44×44px` with `>= 8px` gap.
- **Radii**: Strictly `12px` (`--radius-md`, cards/inputs/list items), `16px` (`--radius-lg`, bottom sheets/dialogs), and `9999px` (`--radius-pill`, primary CTAs and tag pills) — with `.surface-card` and `.sheet-panel` placed inside `@layer components` so utility radius overrides (`rounded-full`, `rounded-b-none`) take precedence cleanly.
- **Motion & Anti-slop**: Animate `transform` and `opacity` only (`150–300ms`, never `transition: all`); disable translation/scaling under `prefers-reduced-motion: reduce`. Single-sided crescent card borders, frosted glass on flat pages, gradient text, and identical 3-card stat rows are prohibited.
- **State completeness**: Every interactive surface implements `default`, `empty`, `loading` (dimension-matched skeletons), `error` (actionable recovery), and `edge` (CJK/long tag truncation with `title` reveal, `>= 100m` `H:MM:SS` formatting) states. Android `themes.xml` and `values-night/themes.xml` mirror `#F9F8F6` and `#181613` window backgrounds to avoid startup flash.

### Companion architecture & interaction records
Core timing engine, SQLite persistence, and Android foreground service architecture are governed by [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md). Android-native bottom sheets (`--radius-sheet: 28px`), `SettingsView` route promotion, `motion/react` Shared Axis transitions, and native shell ergonomics (back stack, haptics, system bar sync) incrementally extend this record in [the Android-native interaction and motion decision](2026-12-18-android-native-interaction-and-motion.md). The color ramps and warm off-white surface temperature above are partially superseded by [the graphite and electric-lime color system](2026-12-19-graphite-lime-color-system.md), while typography, spacing, radii, `480px` layout bounds, state completeness, and the pure `#000000` ban remain active here. The zero-bottom-tab single-stage shell clause is partially superseded by [the bottom tab navigation shell and Me hub decision](2026-12-19-bottom-tab-navigation-and-me-hub.md).

## Alternatives considered

- **Themed aesthetics (Swiss watch / anodized aluminum, Japanese moss-paper, Braun industrial, E-Ink publication)**: Rejected because the product targets an understated, everyday-refined utility feel centered on clean proportions and smooth corners rather than a strong stylistic theme.
- **Pure monochrome neutral with teal/amber flow accent**: Considered for maximum restraint, but a subtle warm off-white surface temperature provides greater visual comfort during long sessions than stark cool white.
- **Cool grey-white with slate-blue primary (Apple / Things 3 palette)**: Clean and familiar, but cooler than the chosen warm off-white + warm charcoal direction.
- **Dark-first nocturnal indigo palette**: Better suited exclusively for night-time usage rather than an all-day light/dark adaptive focus app.
- **Bottom 2-tab navigation shell / circular dial drag**: Rejected in favor of a single-screen stage with a horizontal precision ruler and lightweight top-right history entry, keeping focus sessions distraction-free and ensuring mouse/wheel ergonomy for future Windows support.

## Consequences

- **Verified contrast and visual integrity**: All 10 primary light/dark semantic contrast pairs pass `check_contrast.py`; both Timer (`default`, `empty`, `loading`, `error`) and History (`#history`, `default`, `empty`, `loading`, `error`) views pass `shoot.py --strict` across `1440px` desktop and `400px` mobile viewports with zero overflow and zero console errors.
- **Warm-white calibration across OLED Android panels**: Keeping `neutral-100` saturation low (`#f9f8f6`) prevents noticeable yellowing across diverse mobile displays while softening pure-white glare.
- **Dark-mode elevation readability**: Without heavy cast shadows in dark mode, raised cards and sheets depend on `--surface-raised` (`#231f1a`) plus `1px solid var(--border)` (`#3d372e`), which must be preserved in future components.
- **Partial supersession**: The global `480px` container cap is extended on `>= 768px` viewports by [the responsive desktop shell and keyboard focus decision](2026-12-20-responsive-desktop-shell-and-keyboard-focus.md); color/type/radius/elevation rules remain active.
