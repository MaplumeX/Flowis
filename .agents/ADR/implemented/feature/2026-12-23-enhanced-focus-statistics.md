# ADR: Enhanced focus statistics with heatmap, comparison, matter slicing, and period-scoped drill-down

Status: implemented

## Problem

Flowis's initial `#stats` view ([the focus statistics view decision](2026-12-19-focus-statistics-view.md)) established natural week/month/year totals, lenient streaks, stacked planned-vs-overtime trends, matter ranking, 24-hour distribution, and session status ratios, later extended with a conditional early-end interruption breakdown ([the custom interruption reasons decision](2026-12-20-custom-interruption-reasons-and-review.md)).

However, deeper self-review still hit five structural gaps:
1. **No long-term continuity visualization or all-time horizon**: users could not inspect an activity heatmap across months/years or view cumulative all-time trends beyond a single calendar year.
2. **No period-over-period comparison or session-quality depth**: totals lacked comparison against the previous period, average/longest session metrics, completion rate, pause overhead, and day-of-week rhythm.
3. **No matter-level slicing inside `#stats`**: users could not filter the entire statistics page (including trends, heatmap, hourly/weekday rhythm, status, and streak) to a single matter.
4. **No matter composition view in trends**: the stacked trend chart only separated planned vs. overtime time, not which matters drove each day or month.
5. **All-time drill-down disconnected `#stats` from `#history`**: clicking a matter or interruption reason while inspecting a specific week, month, or year jumped to unfiltered all-time `#history`, and neither trend bars, status rows, nor calendar days were drillable.

## Decision

Flowis extends `#stats` and its `#history` handoff purely via read-only local SQLite aggregation (`Database::get_stats` in `src-tauri/src/db.rs`) and isomorphic mock/frontend analytics (`src/lib/stats.ts`, `src/lib/tauriBridge.ts`, `src/views/StatsView.tsx`, `src/components/Stats*.tsx`) — with zero database schema migrations, zero `app_settings` additions, zero `server/` sync protocol changes, and zero new npm/Rust dependencies. This partially evolves [the focus statistics view decision](2026-12-19-focus-statistics-view.md) and [the custom interruption reasons decision](2026-12-20-custom-interruption-reasons-and-review.md) (keeping both active in `implemented/`), while respecting [the Flowis design system](../design/2026-12-18-flowis-design-system.md), [the graphite-lime color system](../design/2026-12-19-graphite-lime-color-system.md), [the responsive desktop shell decision](../design/2026-12-20-responsive-desktop-shell-and-keyboard-focus.md), and [the history daily ledger redesign](../design/2026-12-21-history-daily-ledger-redesign.md).

### 1. Four-period horizon (`week | month | year | all`) and matter-scoped slicing
- The top period selector provides `周 | 月 | 年 | 全部`. When `全部` is active, previous/next pagination arrows hide, `firstSessionMs` drives the span subtitle (`YYYY年M月 至今`) and elapsed-day denominator, and `get_stats` automatically buckets trends by calendar month (or calendar year when spanning `> 24` calendar months).
- A compact `DropdownSelect` (`按事项筛选统计`) sits beside the period controls (offering `全部事项`, `无事项`, active matters, and archived matters with history via global `usedTagIds`).
- Selecting a single matter slices every statistic on the page — totals, previous-period comparison, heatmap, trend, 24h/weekday rhythm, status, early-end reasons, and the streak card (displaying the selected matter name above `当前连续 N 天`) — hides the redundant 100%-single-row `StatsMatterBreakdown`, and arranges `StatsTimeAndStatus` horizontally across two columns on desktop (`>= 960px`).
- `StatsPayload` distinguishes `hasAnySessionsGlobal` from `hasAnySessions` so selecting a zero-session matter preserves the filter toolbar and shows a filtered empty state (`查看全部事项`) instead of trapping the user in the global empty state.

### 2. Calm comparison and focus-quality metrics
- **Previous-period comparison**: for active current periods (`isCurrent`), `buildStatsPeriod` queries the **same elapsed window** of the previous period (`较上期同期`) to avoid misleading Monday/early-month drops; for past periods, it queries the full previous period (`较上期`); `全部` omits comparison. Positive/new deltas use `--success-fg` on `--success-subtle`; lower/flat deltas stay neutral `--text-muted` on `--surface-sunken` (never alarming `--danger-fg`).
- **Overview & status depth**: `StatsOverviewCard` displays `日均 · 活跃天数 · 均次 · 最长 · 心流占比`; `StatsTimeAndStatus` surfaces completion rate (`(completed + overtime) / total`) and conditional total pause duration/share whenever `totalPausedSec > 0`.
- **Day-of-week rhythm**: `StatsTimeAndStatus` provides an in-card `24 小时 / 星期` segmented toggle inside `专注时段分布` to inspect Monday–Sunday patterns (`weekdayBuckets`, `0 = Monday .. 6 = Sunday`) without adding another stacked card.

### 3. Always-present activity heatmap (`StatsHeatmapCard`)
- `src/styles/tokens.css` defines light/dark semantic tokens `--heat-0`..`--heat-4` using a calm teal-emerald ramp aligned with `--success-*`, keeping `--flow-*` electric lime strictly reserved for overtime flow. Fixed daily duration thresholds (`0`, `< 30m`, `< 60m`, `< 120m`, `>= 120m`) keep intensity shades consistent across periods and matter filters.
- `StatsHeatmapCard` renders Monday–Sunday rows across the most recent 18 weeks on mobile (`< 768px`, zero page horizontal overflow in `week / month / all`) and up to 52 weeks on desktop (`>= 768px`, inside `max-w-[960px]`), aligning to the full calendar year in `year` mode (with card-internal horizontal scroll on mobile).
- Hovering, focusing, or tapping a cell updates a fixed-height inline detail strip (`日期 · 星期`, duration, session count, and `查看当日记录 →` button) so color is never the sole carrier of information and mobile taps never trigger accidental navigation.

### 4. Matter-composition stacked trend mode
- `StatsTrendChart` adds an in-header `计划与心流 / 按事项` toggle whenever `全部事项` is active and period tag data exists, stacking the top 5 period matters using existing `--tag-*` swatches plus `其他` in `--text-muted` from per-bucket `TrendBucket.tagSegments`. Switching to a single matter automatically resets and hides the toggle.
- Non-empty trend bars are clickable and pass `[bucketStartMs, bucketEndMs)` with a human-readable range label into `#history`.

### 5. Full period-scoped drill-down into `#history`
- Clicking any matter row, status row, interruption reason row, trend bar, or heatmap day action dispatches a structured `HistoryDrilldownFilter` carrying the matching `[rangeStartMs, rangeEndMs)` interval (`null` when drilling from `全部` summary cards) and active matter filter.
- `HistoryView` and `HistoryFilterDialog` accept `initialCustomRange` (`HistoryCustomDateRange`) on top of `HistoryQuery`'s existing `rangeStartMs`/`rangeEndMs` parameters, displaying the injected range label in the hairline date dropdown/filter dialog and clearing it cleanly on preset switch or filter reset.

## Alternatives considered

- **Adding daily/weekly focus goals and attainment percentages**: Rejected to keep Flowis zero-config and non-nagging, and to avoid adding new `app_settings` fields and `server/` sync schema changes.
- **Splitting `#stats` into nested sub-tabs (`概览 / 深度分析`)**: Rejected in favor of a calm single-page card flow (with compact in-card toggles for `计划与心流 / 按事项` and `24 小时 / 星期`) so users avoid nested tab navigation below the period selector.
- **Adding a standalone `日` period or arbitrary two-date custom range picker**: Rejected because 5 period segments crowd `360px` mobile screens, custom date ranges complicate previous-period comparison semantics, and single-day review is served directly by clicking any trend bar or heatmap day into `#history`.
- **Showing the heatmap only on `年` / `全部` periods**: Rejected because seeing multi-month consistency directly inside the default `周` / `月` views is a core value of the heatmap.
- **Using Electric Lime (`--flow-*`) or dynamic per-period quartiles for the heatmap**: Rejected because `--flow-*` is reserved strictly for overtime flow semantics, and shifting quartiles change what a given shade represents across periods.
- **Comparing current in-progress periods against the full previous period**: Rejected because Monday/early-month views would routinely show discouraging large negative percentages.
- **Exporting CSV/JSON or generating shareable recap cards in this delivery**: Deferred to keep this delivery focused on local analytical depth and interactive exploration.
- **Keeping `#stats` drill-down all-time or read-only on trend bars/statuses**: Rejected because period-scoped drill-down across all breakdown points eliminates count mismatches between `#stats` and `#history`.

## Consequences

- **Verified automated coverage**:
  - `pnpm check` passes end-to-end: `version:check` (`0.1.2` across 4 files), `tsc --noEmit`, 32 Vitest test files / 177 tests (including expanded `stats.test.ts`, `bridge.test.ts`, `StatsView.test.tsx`, `HistoryView.test.tsx`, `HistoryFilterDialog.test.tsx`, and `App.test.tsx`), Vite production build (`dist/assets/index-BEkDC50d.js`, `54.34 kB` CSS), `cargo fmt --check` across all 3 crates, `cargo clippy --all-targets -- -D warnings` (0 warnings), 39 `src-tauri` unit tests (including `stats_supports_matter_slicing_comparison_heatmap_weekdays_and_all_period`), 2 `sync_e2e` tests, and 7 `flowis-server` integration tests.
  - `check_contrast.py` passes all 6 light/dark contrast pairs for comparison badges and heatmap accents (`5.34:1`–`8.05:1`).
  - `shoot.py --strict` captures for `/#stats` across `1440px` and `400px` (`default`, `empty`, `loading`, `error` — 8 PNGs) pass with 0 horizontal overflow and 0 console/page errors.
- **DST ±1h boundary inherited**: Weekday and heatmap day bucketing inherits the single `tzOffsetMin` design from [the focus statistics view decision](2026-12-19-focus-statistics-view.md); sessions recorded on DST transition days in DST-observing zones may shift by 1 hour.
- **Manual PR review checks remaining**: Confirm `360–400px` mobile toolbar ergonomics (4 period tabs + pagination + matter dropdown) and heatmap 18-week / scrollable year feel, light/dark distinction of `--heat-0..4` and `按事项` stacked trend bars, and end-to-end period-scoped drill-down counts and back unwinding across desktop and Android.
