# ADR: Dedicated focus statistics view with Recharts and SQLite aggregation

Status: implemented

## Problem

Flowis previously limited historical insight to `SummaryCard` (today and current-week totals) inside `HistoryView` (`#history`), and `get_history` capped returned sessions at `LIMIT 200`. Users could not inspect longer-term focus trends across weeks, months, or years, see how time was distributed across matters or hours of the day, review completion vs. overtime flow vs. early-ended ratios, or track consecutive active focus days.

Adding a fourth destination (`统计`) to the Home `TopBar` also exposed a layout constraint: on `360px` narrow Android screens (`320px` inner width after `px-5`), three labeled icon+text pills plus a settings icon overflow and crowd the header.

## Decision

Flowis provides a dedicated, local-only `StatsView` (`#stats`) backed by full-history SQLite aggregation in Rust and rendered with `recharts@3.11.3` (React `19.3.1`), evolving two active decisions while preserving Flowis's calm, non-judgmental, mobile-first (`max-width: 480px`) design:

1. **Dedicated `#stats` route and unified icon-only Home `TopBar`**:
   - Statistics lives on a pushed deck route (`#stats`, title `专注统计`) in `src/App.tsx`, directly reachable from the Home `TopBar` and from a lightweight `统计 →` shortcut inside `HistoryView`'s `SummaryCard` (which remains on `#history` for quick today/week checks).
   - Partially supersedes the Home `TopBar` clause of [the matter management and dialog redesign](2026-12-18-matter-management-and-dialog-redesign.md): all 4 right-side destinations (`事项` / `记录` / `统计` / `设置`) are uniform `44×44px` icon-only buttons with `aria-label` and `title` attributes, keeping comfortable breathing room on `360px–400px` screens.
2. **Full insights scope with semantic Recharts visualization**:
   - `StatsView` combines a global lenient streak strip, a unified period overview card (`StatsOverviewCard`, avoiding 3 identical stat cards in a row), a stacked trend bar chart (`StatsTrendChart`, planned focus vs. overtime flow), a clickable matter breakdown ranking (`StatsMatterBreakdown`, including `无事项` and archived matters), a 24-hour focus distribution bar chart, and a session status proportion bar (`StatsTimeAndStatus`, `completed` / `overtime` / `early_ended`).
   - Charts use `recharts@3.11.3` themed strictly through `src/styles/tokens.css` semantic variables (`--text-secondary` for planned focus, `--flow-cta` strictly reserved for overtime flow, `--success-fg` for completed, `--text-muted` for early-ended and 24h bars), plotting Y-axis series in minutes for clean tick steps and disabling Recharts animations when `useReducedMotion()` is active.
   - Partially extends the MVP scope boundary in [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md) to allow local read-only analytics while keeping zero external services, no accounts, no daily-goal nagging, and no heatmaps.
3. **Natural calendar periods with full SQLite aggregation (no `LIMIT 200`)**:
   - `src/lib/stats.ts` computes natural week (Monday start), month, and year ranges with previous/next pagination (disabling forward navigation past the current period).
   - Tauri command `get_stats` delegates to `Database::get_stats` in `src-tauri/src/db.rs` with zero schema migrations and zero new Rust crates. The frontend passes local `[rangeStartMs, rangeEndMs)`, `bucketStartsMs`, `todayStartMs`, and `tzOffsetMin` (negated JS `getTimezoneOffset()`) so Rust buckets sessions via binary search over `idx_focus_sessions_started`.
   - Daily average divides by elapsed days (inclusive of today) for the active period and full period days for past periods.
4. **Global lenient streak rules**:
   - Any saved session (`>= 60s`) marks that local day active (independent of the currently selected period filter).
   - If today has no session yet but yesterday was active, `currentStreakDays` preserves yesterday's count with a gentle reminder rather than dropping to `0`; also displays `longestStreakDays` and `totalActiveDays`.
5. **Drill-down from matter breakdown to `#history`**:
   - Clicking any row in `StatsMatterBreakdown` (including `__untagged__` and archived matters with sessions) pushes `#history` with `initialFilter` pre-applied, keeping `StatsView` free of a third stacked control bar.

## Alternatives considered

- **Stats tab inside `#history` (`明细 / 统计`)**: Avoids adding a 4th Home `TopBar` button, but hides statistics behind an extra tap inside history.
- **Expanded inline stats block above `HistoryView` timeline**: Eliminates navigation switching, but makes `#history` dense and mixes overview charts with session-log filtering.
- **Minimal core stats (overview + trend + matter breakdown only)**: Lighter scope, but omits streak continuity, time-of-day rhythm, and status distribution requested for deeper self-review.
- **Heatmap-first view**: Interesting annual snapshot, but less actionable than stacked period trends and matter/hour breakdowns for everyday review.
- **Rolling 7/30-day or custom date-range pickers**: Rolling windows cannot inspect a specific past calendar month/week; custom date pickers add heavy mobile UI complexity.
- **Hand-rolled SVG/Flex charts without `recharts`**: Zero new dependency, but `recharts` provides mature responsive layout, tooltips, and stacked bar primitives for the richer multi-chart insight page.
- **Mixed Home `TopBar` (labeled `事项`/`记录` + icon-only `统计`/`设置`)**: Preserves previous labels, but leaves only ~22px gap on `360px` screens and creates inconsistent button styles.
- **Removing `SummaryCard` from `#history`**: Eliminates minor duplication with `#stats`, but removes quick today/week totals when browsing the session timeline.
- **Strict streak (reset to `0` before today's first session) or daily-minute target streak**: Strict reset feels discouraging in the morning; minute targets require new settings schema and violate zero-config simplicity.
- **Duplicating a matter filter bar inside `StatsView`**: Allows filtering all charts by one matter, but crowds mobile screens with three stacked control layers.

## Consequences

- **Verified automated coverage**: `pnpm check` passes end-to-end — `version:check` (`0.1.0`), `tsc --noEmit`, 49 Vitest tests across 12 files (including `stats.test.ts`, `TopBar.test.tsx`, `StatsView.test.tsx`, `HistoryView.test.tsx` drill-down, and `bridge.test.ts` `getStats` parity), Vite production build, `cargo fmt` across both crates, `cargo clippy --all-targets -- -D warnings`, and 16 Rust unit tests (including `> 200` sessions aggregation, lenient streak, archived/deleted tags, and local hour bucketing). All 8 light/dark chart series contrast pairs pass `check_contrast.py` (`4.66:1`–`11.89:1`). Headless Chromium captures (`shoot.py --strict`) across `/#stats` (`default`, `empty`, `loading`, `error`), `/`, and `/#history` pass at `1440px` and `400px` with zero overflow or console errors.
- **Bundle weight note**: Adding `recharts@3.11.3` brings the main JS chunk to `943.49 kB` (`284.41 kB` gzip), triggering Vite's default `500 kB` chunk warning; lazy-loading `StatsView` can be considered later if startup time becomes noticeable on low-end Android devices.
- **DST edge case (±1h) for 24h and streak bucketing**: Passing a single `tzOffsetMin` from JS keeps Rust crate-free and tests deterministic, and is exact in non-DST zones (e.g., UTC+8). In DST-observing zones, sessions recorded on a DST transition day may shift by 1 hour.
- **Internal scrolling vs. `--full-page` captures**: Because `.app-viewport` locks to `100dvh` with internal scrolling on `.app-screen-body`, below-the-fold cards (`StatsTimeAndStatus`) are covered by unit tests and runtime layout checks rather than a single un-scrolled screenshot.
- **Manual on-device checks required**: Physical `360px–400px` Home `TopBar` 4-icon ergonomics and discoverability, dark-mode Recharts tooltips, period pagination feel, Android LIFO back unwinding (`#history` drill-down → `#stats` → home), and large-history (>200 sessions) responsiveness remain for PR/device review. *(The 4-icon Home `TopBar` and `SummaryCard` shortcut clauses are partially superseded by [the bottom tab navigation shell and Me hub decision](../design/2026-12-19-bottom-tab-navigation-and-me-hub.md), which promotes `记录` and `统计` to sibling root tabs while retaining matter drill-down to pushed `#history`.)*

Conditional `早退原因` breakdown (`StatsInterruptBreakdown`) and all-time `#history` drill-down extend `#stats` in [the custom interruption reasons decision](2026-12-20-custom-interruption-reasons-and-review.md).

The `all` period, activity heatmap, period-over-period comparison, matter slicing, weekday/matter-stacked charts, and period-scoped `#history` drill-down partially evolve the MVP scope and drill-down clauses above in [the enhanced focus statistics decision](2026-12-23-enhanced-focus-statistics.md).
