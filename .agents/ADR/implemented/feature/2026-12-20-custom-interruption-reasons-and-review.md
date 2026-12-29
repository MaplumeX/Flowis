# ADR: Custom interruption reasons, early-end capture, sync, and review

Status: implemented

## Problem

Flowis previously recorded countdown sessions ended before `planned_sec` (with `>= 60s` effective focus) only as `status = 'early_ended'` with aggregate `paused_sec` and an empty `note`. Neither the early-finish confirmation sheet (`FinishConfirmSheet`), the local SQLite schema, the self-hosted sync protocol, `#history`, nor `#stats` captured *why* a countdown session ended early.

At the same time, Flowis must preserve its calm, non-judgmental, single-stage focus experience: `< 60s` accidental taps remain silently discarded, valid focus time `>= 60s` continues to count toward totals and streaks, and no built-in interruption taxonomy should be forced on users who prefer their own labels.

## Decision

Flowis provides an opt-in, user-defined **interruption reasons** entity spanning local persistence, self-hosted sync, early-end capture, record management, and statistics review — extending [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md), [the focus record management decision](2026-12-19-focus-record-management.md), [the focus statistics view decision](2026-12-19-focus-statistics-view.md), and [the self-hosted account and sync decision](../architecture/2026-12-19-self-hosted-account-and-sync.md) without archiving or deleting any of them.

### 1. Independent `interrupt_reasons` entity (no built-in presets)
- Fresh databases start with **0 rows** in `interrupt_reasons (id, name, created_at_ms, archived_at_ms, sort_order, updated_at_ms, deleted_at_ms, sync_dirty)` with partial unique index `idx_interrupt_reasons_active_name` (`name COLLATE NOCASE WHERE deleted_at_ms IS NULL`).
- Bounds: at most **12 active** (non-archived, non-deleted) reasons (`MAX_ACTIVE_INTERRUPT_REASONS = 12`), trimmed names of **1–16 characters** (`MAX_INTERRUPT_REASON_LEN = 16`), case-insensitive uniqueness, allowed to reach 0.
- Full two-state lifecycle mirroring matters (`tags`):
  - **Archive** (`archived_at_ms`): hides the reason from `FinishConfirmSheet`, frees a slot in the 12-active limit, preserves historical attribution and filterability/stats badges (`已归档`), and can be restored while active count `< 12`.
  - **Delete** (`deleted_at_ms`): requires explicit confirmation (`DeleteInterruptReasonConfirmDialog`), soft-deletes the row, and clears `focus_sessions.interrupt_reason_id = NULL` (`sync_dirty = 1`) on linked sessions without losing historical focus time (rolling those sessions into `未记录原因`).
- Drag-and-drop ordering via `sort_order` with dedicated `touch-action: none` drag handles (matching [the matter management and dialog redesign](2026-12-18-matter-management-and-dialog-redesign.md)).
- `focus_sessions` gains an additive nullable foreign key `interrupt_reason_id TEXT NULL REFERENCES interrupt_reasons(id) ON DELETE SET NULL` and index `idx_focus_sessions_interrupt_reason`. Non-`early_ended` records (`completed`, `overtime`, count-up, manual backfill) always keep `interrupt_reason_id = NULL`.

### 2. Optional early-end capture in `FinishConfirmSheet`
- Only countdown `early_ended` finishes (`>= 60s`) show the optional capture UI; `< 60s` discard, count-up, `grace_overtime`, and `overtime` remain unchanged.
- `FinishConfirmSheet` pins its dual CTAs via `BottomSheet`'s `footer` and offers:
  - Toggleable single-select reason chips (default unselected; users can finish immediately without selecting any).
  - Inline `+ 新增原因` pill inside the chip area (hidden at 12 active with `已达 12 个上限` hint) that creates and auto-selects a new custom reason during first-time cold start.
  - A non-autofocused single-line optional note input writing directly to existing `focus_sessions.note` (max 200 characters).
- Validation of `note` and `interrupt_reason_id` runs before clearing `active_session` in both `FocusEngine::finish` and `createMockBridge.finishFocus` so invalid input never discards a running session.

### 3. Management route under `计时与心流`
- `SettingsFocusView` adds an `提前结束原因` entry inside its `计时规则` card, pushing `#settings/interrupt-reasons` (`InterruptReasonsView`) onto the existing deck navigation stack and reusing `useAndroidBack` LIFO unwinding.
- All UI strictly reuses existing Graphite & Electric-Lime semantic tokens (zero new tokens; no `--flow-*` accents and no color-dot palette on reasons). *(The "zero new tokens" UI clause and plain-text `提前结束 · <原因>` timeline rendering below are partially superseded by [the early-ended visual semantics decision](../design/2026-12-21-early-ended-visual-semantics.md), which introduces restrained warm-amber `--early-*` tokens, the `TimerOff` badge, and right-aligned `actual / planned` duration ratios while preserving the no-color-dot rule on individual reasons.)*

### 4. History, editing, filtering, and `#stats` review
- `SessionTimeline` displays `提前结束 · <原因>` (truncated with `title`) when present.
- `SessionFormDialog` (`mode="edit"`) allows selecting, changing, clearing, inline-creating (`+ 新增原因`, even when 0 active reasons exist), or retaining an already-archived reason on `early_ended` records; explicitly editing duration to normalize a record to `completed` clears `interrupt_reason_id` and warns the user.
- `HistoryFilterDialog` adds an `早退原因` filter (`全部`, `未记录原因` / `__none__`, active reasons, and archived reasons with history). Choosing a reason auto-scopes `statusFilter = "early_ended"`, while switching status to `completed` or `overtime` clears the reason filter.
- `StatsView` renders a conditional `早退原因` card (`StatsInterruptBreakdown`) below `会话状态` whenever the selected period has `earlyEndedCount > 0`. Named reasons sort descending by count then duration, with `未记录原因` (`__none__`) placed last so counts reconcile 100% with `earlyEndedCount`. Clicking any row pushes `#history` with `statusFilter = "early_ended"` + reason ID *(evolved from all-time scope to carry the active period range and matter filter in [the enhanced focus statistics decision](2026-12-23-enhanced-focus-statistics.md))*.

### 5. Self-hosted sync protocol extension
- `server/` adds `sync_interrupt_reasons` and an idempotent additive `sync_sessions.interrupt_reason_id` column, expanding `pull_changes` unified `server_seq` pagination across all 4 tables and `push_changes` with LWW, 1–16 char validation, `clear_deleted_interrupt_reason_references`, and `(created_at_ms, id)` canonical duplicate-name merging.
- Client sync pushes `interrupt_reasons` before `sessions`, bypasses the local 12-active cap during remote pulls so sync never deadlocks, and checks `Option<Vec<String>>` for `acceptedInterruptReasonIds` on push acks so an older server cannot silently drop interruption-reason data and clear `sync_dirty`.

## Alternatives considered

- **Mid-session live interruption markers, pause count, and pause reasons**: Considered during scope selection, but rejected because it adds controls to the calm active focus stage and complicates `active_session` state before validating early-end capture.
- **Allowing `< 60s` discard persistence or a strict-Pomodoro "void session" option on `>= 60s` early end**: Rejected because Flowis treats real invested focus time (`>= 60s`) as valid and non-judgmental, and keeps `< 60s` accidental taps out of history.
- **Reusing `note` free text without a structured entity**: Smaller diff, but cannot reliably distinguish interruption reasons from general reflections or power structured filtering and `#stats` aggregation.
- **Fixed built-in 6-item enum (`提前完成` / `外界打扰` / etc.)**: Zero settings UI, but the user explicitly requested fully custom CRUD with zero built-in presets.
- **Storing reasons as JSON in `app_settings` with text snapshots on `focus_sessions` (with or without rename backfill)**: Avoids a 4th sync table, but weakens offline multi-device rename/delete convergence compared to a dedicated entity referenced by ID.
- **Soft-disable without an archive UI, or hard/soft delete without archive recovery**: Rejected in favor of full matters parity (`archive` to hide while preserving history + `delete` to clear references) for finer control.
- **Top-level `MeView` entry beside `事项管理`**: More visible, but adds root hub weight for a secondary countdown setting that belongs inside `计时与心流`.
- **Settings-only reason creation (no inline `+ 新增原因` in `FinishConfirmSheet`)**: Simpler sheet, but blocks first-time users from capturing a brand-new reason in the moment of an empty list.
- **Chip-only `FinishConfirmSheet` without the single-line note input**: Smaller sheet, but forces a post-finish detour into `#history` just to jot down brief context.
- **Read-only interruption reason display in `SessionFormDialog`**: Prevents retroactive assignment or correction when users leave in a hurry without selecting a chip.
- **Read-only `#stats` card without `#history` filtering or drill-down**: Breaks parity with `StatsMatterBreakdown` and leaves users unable to inspect matching sessions.
- **Period-scoped `#stats` drill-down into `#history`**: Matches counts 1:1 with the visible period card, but would require adding arbitrary week/year custom date range filters to `HistoryView` instead of reusing all-time drill-down parity.
- **Creation-order list without drag-and-drop reordering**: Simpler settings UI, but rejected because the user explicitly requested manual ordering (`sort_order`) for chips.

## Consequences

- **Verified automated coverage**:
  - `pnpm check` passes end-to-end: `version:check` (`0.1.1` across 4 files), `tsc --noEmit`, 28 Vitest files / 148 tests (including `bridge.test.ts`, `useFocusEngine.test.ts`, `FinishConfirmSheet.test.tsx`, `InterruptReasonsView.test.tsx`, `SettingsSubViews.test.tsx`, `TimerView.test.tsx`, `SessionFormDialog.test.tsx`, `HistoryFilterDialog.test.tsx`, `HistoryView.test.tsx`, and `StatsView.test.tsx`), Vite production build (`dist/assets/index-DS851w4O.js`, `41.59 kB` CSS), `cargo fmt --check` across all 3 crates, `cargo clippy --all-targets -- -D warnings` (0 warnings), 36 `src-tauri` unit tests, 2 `sync_e2e` tests (including legacy raw-TCP server missing `acceptedInterruptReasonIds` guard), and 7 `flowis-server` integration tests (including 4-table pagination and legacy `sync_sessions` volume migration).
  - `check_contrast.py` passes all 8 semantic pairs (`5.34:1`–`16.48:1`).
  - `shoot.py --strict` captures for `#settings/interrupt-reasons` and `#stats` (`default / empty / loading / error` at `1440px` and `400px`, 16 PNGs) plus 3 targeted mobile captures (`#stats` month `早退原因` card, `#settings/focus` entry row, `#history` `提前结束 · 临时会议` row) report 0 horizontal overflow and 0 runtime/console errors.
  - Pre-existing note observed on `?state=error`: both inline error banner and root `SnackbarHost` error bar appear simultaneously in preview error mode (same as documented in [the focus record management decision](2026-12-19-focus-record-management.md)).
- **Android SDK/NDK note**: `ANDROID_HOME` and `NDK_HOME` are not configured in this dev container, so `pnpm android:build:debug` was not run locally and remains for CI or an Android-SDK machine.
- **Operational constraints & rollback**:
  - Client SQLite remains safe on downgrade because `interrupt_reasons` is additive and `focus_sessions.interrupt_reason_id` is nullable while existing queries select explicit columns.
  - Server SQLite (`/data/flowis-server.db`) upgrades idempotently on startup (`sync_interrupt_reasons` + `ALTER TABLE sync_sessions ADD COLUMN interrupt_reason_id`); back up `/data/flowis-server.db` before upgrading so any rollback restores cleanly without losing column values.
  - Un-upgraded sync servers are guarded client-side via `Option<Vec<String>>` for `acceptedInterruptReasonIds`, refusing to clear `sync_dirty`.
- **Manual PR review checks remaining**: Confirm `360–400px` `FinishConfirmSheet` feel with 0 reasons (inline `+ 新增原因`), 12 max-length chips, and soft keyboard open over note input; `#settings/interrupt-reasons` drag-handle scroll isolation and archive/restore 12-cap messaging; `#stats` `早退原因` reconciliation and LIFO Android Back drill-down unwinding; and upgraded Docker `server/` container sync between two devices.
