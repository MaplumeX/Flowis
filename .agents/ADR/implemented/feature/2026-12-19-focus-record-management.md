# ADR: Focus record management with editing, notes, multi-filter pagination, and undoable delete

Status: implemented

## Problem

After shipping manual session backfill in [the manual session backfill decision](2026-12-19-manual-session-backfill.md), Flowis still had several friction points in day-to-day focus history management (`#history`):

1. **No in-place editing or optional notes**: Mistyped times, durations, or misassigned matters could not be edited from `#history` (even though `update_session_tag` already existed for post-finish assignment), forcing users to delete and re-create entries. Users also had no lightweight way to attach a short reflection note to a focus session.
2. **Rigid single-axis history browsing**: `get_history` enforced a hard `LIMIT 200` with no pagination and only supported filtering by a single matter, making older sessions or specific date ranges, statuses, and reflections hard to locate.
3. **High-risk inline delete without recovery**: Every timeline row kept a permanent trash button on the right edge, leaving no room for editing, inviting accidental taps, and offering no undo path after confirmation.

## Decision

Flowis evolves `#history` into a complete single-record management loop while preserving zero external dependencies, strict non-overlapping time intervals, and the calm `max-width: 480px` mobile layout:

1. **Additive SQLite `note` column (zero table rebuild)**:
   - `init_schema` in `src-tauri/src/db.rs` runs an idempotent `migrate_focus_sessions_columns` (`PRAGMA table_info(focus_sessions)` + `ALTER TABLE focus_sessions ADD COLUMN note TEXT NULL`), mirroring the pattern established in [the matter management and dialog redesign](2026-12-18-matter-management-and-dialog-redesign.md).
   - Notes are trimmed on write, empty strings normalize to `NULL`, and length is capped at `200` characters (`MAX_NOTE_LENGTH`). Existing queries use explicit column lists so rollback to earlier binaries remains non-destructive.
2. **Unified create/edit session dialog (`SessionFormDialog`)**:
   - `src/components/SessionFormDialog.tsx` replaces the original create-only form (`src/components/BackfillSessionDialog.tsx` remains as a thin wrapper delegating to `mode="create"`) with a shared `CenterDialog` form (`mode: "create" | "edit"`) supporting date, start time, duration (`1–120m` with quick chips and live interval preview), optional matter (retaining an already-archived matter chip when editing an older session), and optional note with `x/200` counter.
   - `update_session` keeps `new_started_at_ms` and `new_duration_min` independently optional, and the frontend tracks explicit user edits (`startTouched`, `durationTouched`):
     - Editing only matter or note preserves all stored durations and `status` untouched (even if a real overtime session exceeds `120m` total).
     - Editing only `started_at_ms` shifts `ended_at_ms` by the same delta while keeping original durations and `status`.
     - Editing `duration_min` validates `1–120m` and normalizes `planned_sec = actual_focus_sec = duration_min * 60`, `overtime_sec = 0`, `paused_sec = 0`, and `status = 'completed'`.
   - Overlap checks (`check_interval_overlap`) exclude the edited row's own `id` while still rejecting overlaps against all other `focus_sessions` rows and any running `active_session`.
   - In edit mode, read-only metadata surfaces overtime/pause/status context and a demoted destructive `删除` action sits in the dialog footer, delegating to the existing `DeleteSessionConfirmSheet`.
3. **Cursor pagination and multi-dimensional filtering (`HistoryFilterDialog`)**:
   - `get_history` accepts `HistoryQuery` (`tag_id`, `status_filter`, `range_start_ms`, `range_end_ms`, `search`, `cursor_started_at_ms`, `cursor_id`, `limit`) defaulting to `LIMIT 50` (`HISTORY_PAGE_SIZE = 50`) using composite `(started_at_ms, id)` cursor ordering to prevent duplicate or skipped rows on identical timestamps.
   - Returns `has_more` and `total_count` alongside `summary` (unchanged global today/week snapshot) and `used_tag_ids` (still computed over all `focus_sessions` so archived matters stay filterable across pages).
   - Note search uses case-insensitive SQL `LIKE` with `\`, `%`, and `_` escaped (`ESCAPE '\'`).
   - `#history` keeps the single horizontal matter chip rail for fast switching, placing a filter icon button (`ListFilter` with an inset-offset active indicator dot ringed in `--surface`) and the matters management icon button (`SlidersHorizontal`) on the right; date presets (`all | today | last_7d | last_30d | month`), status (`all | completed | overtime | early_ended`), and note keyword search live inside `src/components/HistoryFilterDialog.tsx`. Active non-default filters display a compact clearable summary strip below the rail.
4. **Full-card click interaction and 6s single-slot Snackbar undo**:
   - `src/components/SessionTimeline.tsx` removes the permanent right-side trash icon and turns each session row into an accessible clickable card showing a single-line truncated note preview when present, plus a bottom `加载更多` button (with loading, retry, and end-of-list states).
   - Confirming deletion triggers a `session_deleted` item on the root-level floating [SnackbarHost](../design/2026-12-19-floating-snackbar-host.md) for `6000ms` with a `撤销` action.
   - `resolveActiveSnackbar` prioritizes `error > session_deleted > post_finish > update` because reversing an explicit delete is immediately time-sensitive.
   - Only the single most recently deleted session snapshot is kept in memory inside `src/App.tsx`. `restore_session` re-inserts the full row inside a SQLite transaction, rejects overlapping intervals against `focus_sessions` and `active_session`, and gracefully nulls `tag_id` if the matter was deleted during the undo window.

This record partially supersedes [the manual session backfill decision](2026-12-19-manual-session-backfill.md) specifically on its zero-migration and create-only clauses; its `#history`-scoped entry, `1–120m` manual bounds, strict open-interval overlap check, and no-`is_manual`-badge invariants remain active.

## Alternatives considered

- **Zero-migration edit without `note` (or matter-only editing)**: Smaller change with no schema update, but leaves users unable to capture brief session reflections or fix mistyped durations without deleting and re-entering.
- **Resetting `overtime_sec`, `paused_sec`, and `status` on any timestamp edit**: Simpler update rule, but discards valuable flow-overtime records when a user only shifts a start time or adds a note; locking real-timer rows from time edits similarly blocks legitimate corrections.
- **500-character notes with 2-line timeline previews or no note search**: Longer previews clutter compact `400px` timeline cards, and omitting search leaves recorded notes difficult to revisit.
- **Always-visible second filter row or hiding the horizontal matter rail**: Two stacked control bars crowd mobile screens, while hiding the matter rail adds an extra tap to the most frequent filter action.
- **No delete undo, unconditional force-insert undo, or multi-item undo stack**: Dropping undo keeps delete unrecoverable after a confirmed mistake; skipping overlap validation risks double-counted totals; a multi-item stack conflicts with the single-slot `SnackbarHost` model.
- **Separate `BackfillSessionDialog` and `EditSessionDialog` forms**: Avoids refactoring the existing dialog, but duplicates date/duration/overlap logic and leaves manual backfill without note support.
- **Bundling batch multi-select operations or JSON/CSV export**: Useful future workflows, but introduces distinct multi-select chrome and Android file-sharing requirements outside a cohesive single-record management delivery.

## Consequences

- **Verified automated coverage**: `pnpm check` passes end-to-end — `version:check` (`0.1.0`), `tsc --noEmit`, 93 Vitest tests across 20 files (including `bridge.test.ts`, `format.test.ts`, `SessionFormDialog.test.tsx`, `HistoryFilterDialog.test.tsx`, `BackfillSessionDialog.test.tsx`, `SnackbarHost.test.tsx`, and `HistoryView.test.tsx`), Vite production build (`dist/assets/index-B7UC5RjD.js`), `cargo fmt --check` across both crates, `cargo clippy --all-targets -- -D warnings`, and 26 Rust unit tests (covering legacy `note` migration, trim/length validation, overtime preservation on note/shift edits, duration normalization, self-excluded overlap checks, restore conflict/deleted-tag fallback, escaped `LIKE` search, and `(started_at_ms, id)` cursor pagination).
- **Visual audit & zero new tokens**: Reuses existing semantic tokens and `CenterDialog`; headless Chromium captures (`shoot.py --strict`) on `/#history` across `default`, `empty`, `loading`, and `error` at `1440px` and `400px` pass with zero overflow or console errors.
- **Trade-offs & risks managed**:
  - `newDurationMin` is sent only after explicit user duration edits so editing notes/matters/start-time on `>120m` overtime sessions never clears flow data.
  - Deleting a session and immediately backfilling an overlapping interval within 6s rejects undo cleanly via `restore_session` transactional overlap validation and surfaces the error through `SnackbarHost`.
  - Keeping `BackfillSessionDialog.tsx` as a thin wrapper preserves existing call/test compatibility while centralizing validation in `SessionFormDialog.tsx`.
  - Pre-existing behavior noted out of scope: in `/#history?state=error`, both the inline `#history` error banner and the root-level `SnackbarHost` error bar appear simultaneously because preview error mode triggers both views.
- **Manual on-device checks remaining for PR review**: Confirm `360px–400px` filter rail ergonomics and 1-line note truncation, overtime preservation on note/shift edits vs. normalization warning on duration edits, full edit → delete → 6s undo (and overlapping-backfill rejection) flow, pagination past 50 items with combined filters, and Android hardware LIFO back unwinding (`DeleteSessionConfirmSheet` → `SessionFormDialog` / `HistoryFilterDialog` → `#history` → Home).

`SessionTimeline`, `SessionFormDialog`, `HistoryFilterDialog`, and `restore_session` are extended for optional `early_ended` custom interruption reasons in [the custom interruption reasons decision](2026-12-20-custom-interruption-reasons-and-review.md). `#history` timeline grouping, filter-bar controls, and desktop dialog radii are partially superseded by [the history daily ledger redesign](../design/2026-12-21-history-daily-ledger-redesign.md).
