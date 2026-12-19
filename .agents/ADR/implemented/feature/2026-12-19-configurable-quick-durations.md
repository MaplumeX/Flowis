# ADR: Configurable quick duration presets

Status: implemented

## Problem

In [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md), the horizontal duration ruler's quick anchor buttons were fixed at `15 / 25 / 45 / 60` minutes (`QUICK_ANCHORS` hardcoded in `src/components/DurationRuler.tsx`). Users with different focus rhythms (for example short `5 / 10m` sprints or extended `90 / 120m` deep-work blocks) could not adapt those one-tap presets without scrubbing the dial every time.

## Decision

Flowis exposes quick duration presets as a persisted `AppSettings` preference (`quickDurationsMin` / `quick_durations_min`), partially superseding the fixed `15 / 25 / 45 / 60` quick-anchor clause of [the Flowis core engine decision](../architecture/2026-12-18-flowis-core-and-overtime-engine.md):

1. **Persistence and backward compatibility**:
   - `quick_durations_min` is stored in the existing SQLite `app_settings (key, value)` table as a JSON array string (default `"[15,25,45,60]"`), requiring zero schema migration.
   - `AppSettings.quick_durations_min` in `src-tauri/src/models.rs` carries `#[serde(default = "default_quick_durations_min")]` so legacy JSON payloads deserialize cleanly to `[15, 25, 45, 60]`.
2. **Shared normalization invariants (Rust & TypeScript)**:
   - Valid duration range matches the ruler (`MIN_DURATION_MIN = 1`, `MAX_DURATION_MIN = 120` minutes).
   - Valid count range is `1–6` items (`MAX_QUICK_DURATIONS = 6`, `DEFAULT_QUICK_DURATIONS_MIN = [15, 25, 45, 60]`).
   - `normalize_quick_durations` (`src-tauri/src/db.rs`) and `normalizeQuickDurations` (`src/types/focus.ts`) drop invalid/zero entries, clamp out-of-range values to `1–120`, deduplicate, sort ascending, truncate to `6`, and fall back to `[15, 25, 45, 60]` if empty or corrupted.
   - `createMockBridge` (`src/lib/tauriBridge.ts`) mirrors normalization and returns copied arrays on `getSettings` / `updateSettings`.
3. **Settings-only configuration UX**:
   - `src/views/SettingsView.tsx` includes a `快捷时长` row inside the `专注与心流` card with removable chips (`tabular-digits`, remove button hidden when only 1 item remains alongside a `至少保留 1 个` hint), a digits-only numeric add input (`1–120` min, placeholder `如 20`) with inline `role="alert"` validation (range, duplicate, max 6), an `添加` button (using explicit `bg-surface-sunken text-text-muted` styling when disabled to keep WCAG contrast above `5.3:1` in both themes), and a `恢复默认` action shown whenever the list differs from `[15, 25, 45, 60]`.
   - Every add, remove, and reset persists immediately to avoid uncommitted edits on Android Back navigation.
   - Changing quick durations does not mutate `lastDurationMin` or `selectedDurationMin`.
4. **Responsive ruler anchor row**:
   - `src/App.tsx` threads `engine.settings.quickDurationsMin` through `src/views/TimerView.tsx` into `src/components/DurationRuler.tsx` (`quickAnchors`).
   - The anchor container renders a centered `flex-wrap` row for `1–5` presets and a balanced `3×2` grid (`mx-auto grid max-w-[260px] grid-cols-3 gap-2`) when `6` presets are configured, avoiding a `5 + 1` orphan wrap on `360px–400px` screens while retaining `min-h-[44px] min-w-[56px]` touch targets.

## Alternatives considered

- **Adding an inline edit button or modal sheet on the focus screen**: Shorter path to edit presets, but adds a management entry to the intentionally minimal single-stage focus screen and duplicates settings state management.
- **Fixed 4-slot preset editing**: Guarantees a single-row layout matching the 4-pill loading skeleton, but prevents users from trimming to 2–3 presets or expanding to 5–6.
- **Allowing 0 presets (hiding the quick row)**: Adds layout-height churn and requires extra empty-state guidance on how to restore the row.
- **Preserving user-defined order instead of auto-sorting ascending**: Lets users pin a favorite preset first, but breaks alignment with the left-to-right ascending ruler and would invite drag-reordering UX.
- **Comma-separated text input or horizontal scroll row**: Comma input is awkward on Android numeric keyboards (`inputMode="numeric"`), and horizontal scrolling hides presets and risks fighting horizontal ruler pointer capture.

## Consequences

- **Zero-migration backward compatibility**: Existing `app_settings` rows and older JSON payloads deserialize safely with default `[15, 25, 45, 60]`; older builds ignore any persisted `quick_durations_min` key.
- **Balanced narrow-screen layout at max capacity**: Switching strictly at `6` items to a centered `3×2` grid prevents an orphan trailing button on `360px–400px` screens at the cost of a slightly taller `DurationRuler` block when all 6 slots are filled.
- **Clear disabled-control contrast**: Explicit conditional classes avoid missing Tailwind `text-disabled-fg` utility fallback (`#5b6069` on `#eaecef` = `5.34:1` light; `#9aa1ac` on `#292d33` = `5.32:1` dark).
- **Verified automated and visual coverage**:
  - Rust unit tests (`src-tauri/src/timer.rs` `quick_durations_persist_normalize_and_fallback`, `src-tauri/src/db.rs` `corrupt_quick_durations_json_falls_back_to_default`) pass (`18/18`), covering defaults, ascending deduplication, `0`-drop, `>120` clamping, `6`-item cap, empty/corrupt JSON fallback, and legacy deserialization.
  - Vitest tests (`src/views/__tests__/SettingsView.test.tsx`, `src/views/__tests__/TimerView.test.tsx`) pass (`51/51` across `12` files).
  - Playwright visual checks at `360×800` and `400×844` in light and dark modes confirm zero horizontal overflow and zero console/page errors.
  - **Remaining manual verification**: On-device Android numeric keyboard ergonomics, live `layoutId` spring highlight transitions while switching across `3×2` rows, and persistence across cold app relaunch.
