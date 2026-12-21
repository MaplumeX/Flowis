# ADR: Focus history borderless editorial timeline and hairline filter bar

Status: implemented

## Problem

Although [the focus record management decision](../feature/2026-12-19-focus-record-management.md) and [the responsive desktop shell decision](2026-12-20-responsive-desktop-shell-and-keyboard-focus.md) made `#history` functional across mobile and desktop, day-to-day browsing suffered from three structural UI flaws:

1. **Pill-carousel and stacked filter clutter**: A static white-boxed "today / week" `SummaryCard` sat above a horizontal rounded pill carousel (`全部 / 无事项 / 事项…`) that clipped awkwardly at the right edge next to lookalike filter/manage icons on mobile, and stacked two-to-three control rows on desktop while reopening `HistoryFilterDialog` with duplicated status and search fields.
2. **Card fatigue across both per-session and per-day boxes**: Wrapping records in bordered `.surface-card` containers created repetitive stacked white rounded rectangles (especially on days with 1–2 sessions), burying chronological rhythm behind card borders, grey matter pills, redundant `目标 Xm` metadata, and trailing `ChevronRight` arrows.
3. **Desktop geometry drift in companion dialogs**: `SessionFormDialog` and `HistoryFilterDialog` retained mobile `rounded-full` buttons and chips at `>= 768px`, clashing with Flowis's `8px`/`6px` desktop control geometry.

## Decision

Flowis redesigns `#history` across both mobile (`< 768px`) and desktop (`>= 768px`) as a **Borderless Editorial Timeline** reusing existing Cool Graphite & Electric-Lime semantic tokens (`src/styles/tokens.css`, zero new tokens):

1. **Borderless editorial masthead (`SummaryCard`) + SQLite filtered aggregation**:
   - `HistoryPayload` (`src-tauri/src/models.rs`, `src/types/focus.ts`) includes `filteredFocusSec` and `filteredOvertimeSec` (`#[serde(default)]` in Rust), computed inside `db::get_history`'s existing `SELECT COUNT(*)` aggregation query in `src-tauri/src/db.rs` and mirrored in `createMockBridge().getHistory` (`src/lib/tauriBridge.ts`).
   - `src/components/SummaryCard.tsx` drops the `.surface-card` container and sits directly on `--surface` as a typographic masthead: large tabular hero today duration (`28px`/`32px`) with secondary today count & week cumulative summary and right-aligned lime flow readout. When any filter is active, it switches to live matched totals (`filteredFocusSec`, `共 N 条`, optional `含心流 +Xm`) and a one-tap `重置筛选` action.
2. **Borderless vertical timeline (`SessionTimeline`) in a bounded `max-w-[720px]` column**:
   - `src/components/SessionTimeline.tsx` removes all `.surface-card` wrappers, grey matter pills, and trailing `ChevronRight` arrows.
   - Each date group renders a calm section header (`{label} · {count} 次` on the left; optional lime `+Xm` and `共 Xh Ym` on the right, backed by `SessionDateGroup.totalOvertimeSec` in `src/lib/format.ts`) above an `<ol>` vertical timeline.
   - A centered `1px` graphite spine connects nodes within multi-session days (and softly frames single-session notes), with `8px` solid tag-color nodes for tagged sessions and hollow `border-text-muted` rings for `无事项`.
   - Desktop (`>= 768px`) places the tabular time range (`100px`) on the left of the spine, matter + exception cue + `line-clamp-2` note to the right, and lime flow + tabular duration right-aligned; mobile (`< 768px`) anchors the spine on the left edge with matter/duration aligned on row 1, time range on row 2, and optional note on row 3. Normal completed countdown sessions stay quiet (no `目标 Xm`), surfacing status only for `正计时` and `提前结束` (`· <原因>`). Full-row hover/press uses subtle `--accent-subtle` fill rather than static borders. *(The plain-text `提前结束 · <原因>` row cue is partially superseded by [the early-ended visual semantics decision](2026-12-21-early-ended-visual-semantics.md), which upgrades early-ended rows to a warm-amber `TimerOff` badge plus right-aligned `actual / planned` duration while keeping the spine layout and matter dots unchanged.)*
3. **Single hairline filter toolbar replacing the horizontal pill carousel**:
   - `src/views/HistoryView.tsx` removes the horizontal matter pill bar (`LayoutGroup` tabs), mobile adjacent `管理事项` icon (and unused `onOpenMatters` prop from `src/App.tsx`), and heavy bordered desktop inputs.
   - A single hairline-bounded strip (`border-y border-border`) presents compact content-sized transparent native `<select>` triggers (`全部事项 ▾`, `全部时间 ▾`, plus desktop `全部状态 ▾` and conditional `全部早退原因 ▾`) with leading color dots / archive icons and keyboard `:focus-visible` outlines. *(The native `<select>` and inline `<input type="month">` widget clauses are partially superseded by [the custom Flowis form controls and floating popovers decision](2026-12-21-custom-form-controls-and-popovers.md), which replaces them with `DropdownSelect` and `MonthPicker` while preserving the hairline toolbar layout.)*
   - Desktop keeps a borderless inline note search input on the right of the same strip (plus inline `<input type="month">` when `month` is chosen) with no duplicate `HistoryFilterDialog` trigger. Mobile pairs `事项 ▾` + `时间 ▾` on the left with an expandable borderless search icon and a compact `筛选` text trigger (with active count badge) opening `HistoryFilterDialog` for status/early-exit-reason/date/search filtering.
   - `HistoryView` tracks `hasLoadedOnce` so filter-triggered reloads keep the hairline toolbar mounted and preserve input focus, while `?state=loading` explicitly resets `hasLoadedOnce` for deterministic loading skeleton previews.
4. **Desktop dialog geometry parity**:
   - `src/components/SessionFormDialog.tsx` and `src/components/HistoryFilterDialog.tsx` apply `md:rounded-[8px]` to buttons/inputs and `md:rounded-[6px]` to chips/badges at `>= 768px` while keeping `< 768px` mobile pills intact.

This decision partially supersedes `#history` layout, filter-bar icon, and card-row clauses in [the focus record management decision](../feature/2026-12-19-focus-record-management.md) and the `HistoryView` width/toolbar clauses in [the responsive desktop shell decision](2026-12-20-responsive-desktop-shell-and-keyboard-focus.md). Both older records retain active constraints (SQLite schema, overlap checks, undoable delete, desktop shell, and keyboard focus rings) and remain in `implemented/` with bidirectional cross-links.

## Alternatives considered

- **Grouped daily `.surface-card` ledger with horizontal pill rail**: Implemented first, but still read as stacked white rounded cards on sparse days and retained the clipped bulbous mobile pill carousel.
- **Unified full-bleed ledger sheet with underline tabs**: Highest scanning density, but visually more tabular/utilitarian than Flowis's calm editorial journal tone.
- **Interactive week-calendar strip + daily time-block view**: High visual novelty for daily rhythm review, but adds weekly aggregation queries and overlaps with `StatsView` (`专注统计`).
- **Desktop master-detail split workbench (`max-w-[1040px]`)**: Useful for heavy sequential note editing, but leaves the right pane sparse during casual browsing and splits mobile/desktop mental models.

## Consequences

- **Verified automated & visual coverage**:
  - Updated `HistoryView.test.tsx`, `SummaryCard.tsx`, `SessionTimeline.tsx`, `HistoryView.tsx`, and `DESIGN.md` while keeping SQLite `get_history` filtered aggregation (`filteredFocusSec` / `filteredOvertimeSec`) and dialog desktop radii intact.
  - All automated checks (`pnpm check`) and headless Chromium visual inspections (`shoot.py --strict` across light/dark, `1440px` and `400px`, `default/empty/loading/error`) verify zero horizontal overflow, clean vertical spine alignment, and crisp contrast using existing semantic tokens.
- **Trade-off accepted**: Filtering by matter moves from one-tap horizontal pills to one-tap native dropdown selection (`全部事项 ▾`), trading direct visibility of all tag names at once for complete elimination of clipped pill carousels and stacked filter rows.
