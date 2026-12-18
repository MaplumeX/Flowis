# ADR: Matter terminology, pure selection dialog, and dedicated management screen

Status: implemented

## Problem

Flowis previously exposed focus categories as "标签" (tags) split across two bottom-sheet drawers:
1. `TagPickerSheet` combined picking a category with an inline creation form in the sheet footer, cluttering the fast selection flow on `TimerView`.
2. `TagManageSheet` was hidden behind a small icon in `HistoryView`'s filter bar (unreachable whenever history or tags were empty), lacked a creation entry, deleted tags without confirmation, and supported neither archiving nor manual ordering.
3. Both picking and managing lived inside bottom drawers (`BottomSheet`), which felt cramped for list browsing and form input on mobile screens.

## Decision

Flowis renames all user-facing terminology from "标签" to "事项" and replaces the tag bottom-sheet workflow with a drawer-free selection dialog and dedicated management screen, partially superseding [the Android-native interaction and motion decision](../design/2026-12-18-android-native-interaction-and-motion.md) (specifically its clause placing tag picking and management in `BottomSheet`; `BottomSheet` remains active for `FinishConfirmSheet` and `DeleteSessionConfirmSheet`):

1. **User-facing terminology ("事项") with backward-compatible SQLite storage**:
   - All UI copy, accessibility labels, Rust/mock validation error strings, and `DESIGN.md` use "事项" (`无事项`, `选择事项`, `事项管理`, `新建事项`, `补选事项`, `换事项`).
   - SQLite retains the `tags` table and `tag_id` foreign keys (`ON DELETE SET NULL`) in `src-tauri/src/db.rs`, while `init_schema` runs an idempotent additive migration (`migrate_tags_columns`) adding `archived_at_ms INTEGER NULL`, `sort_order INTEGER NOT NULL DEFAULT 0` (backfilled by `created_at_ms ASC`), and `idx_focus_sessions_tag` on `focus_sessions(tag_id)`.
   - Tauri commands expose `set_tag_archived` and transactional `reorder_tags` alongside existing tag commands; `get_history` returns `used_tag_ids` (`SELECT DISTINCT tag_id FROM focus_sessions WHERE tag_id IS NOT NULL`).
2. **Pure selection centered dialog (`MatterPickerDialog`)**:
   - Built on the shared `src/components/CenterDialog.tsx` primitive (portaled to `document.body`, `--radius-lg` card, `max-w-[380px]`, `transform`/`opacity`-only motion, scrim dismissal, and centralized LIFO Escape + Android back-gesture dismissal via `useAndroidBack`).
   - `src/components/MatterPickerDialog.tsx` displays only "无事项" and active (unarchived) matters ordered by `sortOrder ASC, createdAtMs ASC`, with no inline creation form.
   - Header and empty state provide direct navigation to `MattersView`.
3. **Dedicated full-screen "事项管理" route (`MattersView`, `#matters`)**:
   - Promoted to a pushed Android Deck route in `src/App.tsx` and directly reachable from Home `TopBar` (`事项` icon+label alongside `记录` icon+label and `设置` icon; later updated to 4 uniform icon-only `44×44px` buttons to accommodate `#stats` on `360px` screens in [the dedicated focus statistics view](2026-12-19-focus-statistics-view.md)), as well as from `MatterPickerDialog` and `HistoryView`.
   - `src/views/MattersView.tsx` provides full CRUD via `CenterDialog` (`src/components/MatterFormDialog.tsx` for create/edit name + 6-color swatch; `src/components/DeleteMatterConfirmDialog.tsx` confirming non-destructive unlink preserving historical focus totals), archive/unarchive with a collapsible `已归档` section, and explicit "排序" mode using `motion/react` `Reorder` + `useDragControls` bound strictly to `touch-action: none` drag handles to isolate vertical scrolling.
   - Archiving the currently idle-selected matter clears idle selection in `useFocusEngine` so the next session does not start with an archived matter, while an active focus session retains its matter undisturbed.
4. **History filtering with archived-matter preservation**:
   - `src/views/HistoryView.tsx` displays active matters in `sortOrder`, followed by archived matters present in `usedTagIds` with muted styling and an archive icon so completed/archived matters stay filterable without appearing in daily timer selection.
   - The filter bar management button pushes `MattersView` directly, replacing the deleted `TagManageSheet` and `TagPickerSheet`.

## Alternatives considered

- **Full-screen pushed selection page ("选择事项" route)**: Consistent with deck routes, but adds full-screen navigation overhead for a quick single tap before starting focus.
- **Inline horizontal chip rail on `TimerView`**: Fastest one-tap switching, but breaks the calm single-pill focus stage established in [the Flowis design system](../design/2026-12-18-flowis-design-system.md) and degrades scanability beyond 5–6 matters.
- **Placing `MattersView` entry inside `SettingsView` or only inside picker/history**: Keeps the Home `TopBar` unchanged, but buries everyday matter organization behind extra taps.
- **Icon-only Home `TopBar` (`事项`/`记录`/`设置`)**: Maximizes whitespace, but increases icon-recognition friction when `400px` mobile width comfortably fits labeled `事项` and `记录` pills.
- **Basic CRUD only (no archive or manual reorder)**: Simpler schema, but leaves long-term users unable to retire finished projects without losing filterable history or ordering active matters.
- **Inline row editing inside `MattersView`**: Avoids a modal overlay, but suffers from mobile soft-keyboard occlusion and list height jumps on compact Android viewports.
- **Up/down buttons or always-visible left drag handles for reordering**: Buttons are slower across multiple positions; permanent handles crowd `400px` rows alongside edit/archive/delete actions and risk accidental drags while scrolling.
- **Hiding all archived matters from `HistoryView` filters**: Cleaner filter bar, but defeats a key reason to archive instead of delete (reviewing historical focus sessions by finished project).
- **Full SQLite table and Rust/TS identifier rename (`tags` → `matters`)**: Aligns internal names with UI vocabulary, but adds risky SQLite table migration and wide mechanical churn with zero user-visible benefit.

## Consequences

- **Verified automated coverage**: 10 Rust unit tests (`cargo test --manifest-path src-tauri/Cargo.toml`, including legacy schema additive migration, archive/restore, transactional reorder, and `used_tag_ids`), TypeScript check (`npx tsc --noEmit`), 20 Vitest tests across 7 files (`MatterPickerDialog`, `MattersView`, `HistoryView`, `bridge`, `BottomSheet`, `SettingsView`, `format`), zero remaining `"标签"` copy matches across `src/`, `src-tauri/src/`, and `DESIGN.md`, `pnpm build` production bundle, 12 light/dark semantic contrast pairs via `check_contrast.py` (`5.36:1`–`16.38:1`), and 24 strict headless Chromium captures (`shoot.py --strict` across `/`, `#matters`, and `#history` at `400px` and `1440px` in `default`, `empty`, `loading`, and `error` states with zero overflow or console errors) all pass.
- **Centralized Escape & back-stack handling**: `CenterDialog` delegates both `Escape` and Android back gestures solely to `useAndroidBack` (avoiding duplicate close events) so stacked dialogs and pushed routes dismiss cleanly in LIFO order.
- **WebView drag-handle isolation**: Binding `useDragControls()` strictly to the `touch-action: none` handle inside explicit sort mode keeps normal list scrolling smooth and leaves row titles wide on `400px` screens.
- **Manual on-device verification**: Android soft-keyboard positioning over centered dialogs, physical LIFO back-gesture stacking (dialog → pushed route → launcher), drag-handle reorder feel with haptics, and Home `TopBar` (`Flowis` + `事项` + `记录` + `设置`) balance on narrow physical screens remain to be confirmed during PR/device review.
