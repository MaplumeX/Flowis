# ADR: Manual session backfill in focus history

Status: implemented

## Problem

Users occasionally finish a focus session without remembering to start the timer in Flowis, leaving gaps in daily/weekly summaries, timeline records, statistics, and active-day streaks. However, Flowis previously only created `focus_sessions` rows through the live timing state machine (`start_focus` → `finish_focus`).

Adding backfill must preserve Flowis's minimalist home stage (already saturated at 4 uniform `44×44px` icons on `360px` Android screens in [the dedicated focus statistics view](2026-12-19-focus-statistics-view.md)), avoid unrequested SQLite schema migrations, keep manual entries consistent with real-time ruler bounds (`1–120m`), and prevent duplicate/overlapping time ranges that would inflate totals.

## Decision

Flowis provides a create-only manual session backfill flow anchored strictly in `#history` and backed by a zero-migration Rust command (`create_manual_session`):

1. **Entry point scoped to `#history`**:
   - `#history`'s `TopBar` (`src/components/TopBar.tsx`) replaces its right-side "打开设置" icon button with a `44×44px` `+` backfill button (`aria-label="补记专注记录"`, `title="补记"`). Settings remains directly accessible from the Home `TopBar`.
   - In `#history`'s global empty state (`src/views/HistoryView.tsx`), `去专注` remains the primary CTA alongside a secondary `补记一条` pill button.
2. **Duration-first centered dialog (`BackfillSessionDialog`)**:
   - `src/components/BackfillSessionDialog.tsx` builds on `src/components/CenterDialog.tsx` (consistent with [the matter management and dialog redesign](2026-12-18-matter-management-and-dialog-redesign.md) and LIFO Android back-stack dismissal via `useAndroidBack`).
   - Inputs: local date (`max` today), local start time (defaulting to `now - defaultDuration`, rolling back across midnight to yesterday when needed), duration in minutes (`1–120m`, defaulting to `lastDurationMin` with `quickDurationsMin` quick chips), and optional active (unarchived) matter selection (`无事项` + active matters, no inline creation).
   - Displays a live preview of the computed interval (`将记录 HH:MM – HH:MM（X 分钟）`, prefixing `次日 ` when spanning midnight).
3. **Zero-migration persistence as standard `completed` rows**:
   - `create_manual_session(started_at_ms, duration_min, tag_id)` inserts directly into `focus_sessions` with `planned_sec = actual_focus_sec = duration_min * 60`, `overtime_sec = 0`, `paused_sec = 0`, and `status = 'completed'`.
   - No `is_manual` column or timeline badge is introduced; `get_history` and `get_stats` naturally include backfilled sessions in summaries, trends, matter breakdowns, 24h distributions, and lenient streaks.
4. **Strict validation and atomic overlap rejection**:
   - Inside a SQLite transaction in `src-tauri/src/db.rs` (mirrored identically in `src/lib/tauriBridge.ts`'s `createMockBridge`):
     - Require `MIN_DURATION_MIN <= duration_min <= MAX_DURATION_MIN` (`1..=120`).
     - Compute `ended_at_ms` with checked arithmetic and require `ended_at_ms <= now_ms`.
     - Verify `tag_id` exists in `tags` when provided.
     - Reject strict open-interval overlap against existing `focus_sessions` (`started_at_ms < new_end AND ended_at_ms > new_start`; back-to-back boundaries are allowed) and against any running `active_session` (`started_at_ms < new_end`).
   - When saving under an incompatible `#history` matter filter, `HistoryView` resets the filter to `全部` so the new record is immediately visible.
5. **Create-only scope (later evolved)**:
   - Initially deferred editing existing sessions and optional session notes; both (along with `focus_sessions.note`, multi-filter cursor pagination, and 6s delete undo) are now implemented in [focus record management](2026-12-19-focus-record-management.md), while the `#history`-scoped entry, `1–120m` manual bounds, strict open-interval overlap checks, and no-`is_manual`-badge invariants remain active.

## Alternatives considered

- **Adding a backfill entry on Home `TimerView` or `StatsView` empty state**: Makes entry one tap shorter from the timer or stats screen, but crowds the already-full `360px` Home `TopBar`, weakens the calm focus stage, and fragments entry points across views.
- **Start time + end time dual-picker input**: Helpful when recalling exact endpoints, but requires two time selections and invites inverted-range input errors compared to start time + duration.
- **Dual-mode toggle (duration vs. start/end)**: Covers both mental models, but makes the mobile modal heavier than necessary.
- **Adding an `is_manual` column and neutral timeline badge**: Preserves provenance for future auditing, but introduces a schema migration and extra timeline chrome not needed for a personal local-only tool.
- **Excluding manual sessions from streaks or stats**: Prevents inflated streaks, but creates a confusing mismatch between recorded totals and analytics in a single-user app.
- **Allowing `1–480m` duration or warning-only overlap handling**: Accommodates half-day sessions and soft edits, but diverges from the `1–120m` ruler invariant and permits double-counted focus time.
- **Bundling manual session editing and a `note` field**: Avoids delete-and-recreate on typos, but expands schema, timeline density, and modal complexity beyond the minimal backfill loop.

## Consequences

- **Verified automated coverage**: `pnpm check` passes end-to-end — `version:check` (`0.1.0`), `tsc --noEmit`, 84 Vitest tests across 18 files (including `BackfillSessionDialog.test.tsx`, `TopBar.test.tsx`, `HistoryView.test.tsx`, `bridge.test.ts`, and `format.test.ts`), Vite production build, `cargo fmt --check` across both crates, `cargo clippy --all-targets -- -D warnings`, and 22 Rust unit tests (including valid insert, exact boundaries, invalid duration/future/missing tag, and history/active-session overlap rejection).
- **Visual audit & zero new tokens**: Reuses existing semantic tokens and `CenterDialog`; headless Chromium captures (`shoot.py --strict`) on `/#history` across `default`, `empty`, `loading`, and `error` at `1440px` and `400px` pass with zero overflow or console errors.
- **Trade-offs accepted**: Removing the Settings shortcut from `#history` `TopBar` means navigating `#history → Settings` goes through Home first; strict overlap blocking prevents double-counting totals but requires adjusting approximate timestamps if they clip an existing session; local date/time input parsing (`parseLocalDateTimeMs`) stays aligned with `getLocalDayAndWeekBounds` and `get_stats`.
- **Manual on-device checks remaining for PR review**: Confirm `#history` `+` button ergonomics and midnight rollover default start time, inline Chinese error UX for future/overlapping entries, immediate updates across `SummaryCard`/`SessionTimeline`/`#stats`, and Android physical LIFO back dismissal (dialog → pop `#history`).
