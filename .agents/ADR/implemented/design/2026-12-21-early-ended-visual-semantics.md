# ADR: Early-ended session visual semantics and warm-amber tokens

Status: implemented

## Problem

Although [the custom interruption reasons decision](../feature/2026-12-20-custom-interruption-reasons-and-review.md) and [the history borderless editorial timeline decision](2026-12-21-history-daily-ledger-redesign.md) surfaced early-ended sessions in `#history`, `SessionFormDialog`, and `#stats`, early exits previously read like ordinary muted notes rather than a structured session state:

1. In `SessionTimeline`, `提前结束 · <原因>` rendered as plain `text-xs text-text-muted` text beside the matter title with no icon, badge container, semantic color, or actual-vs-planned duration context (`actualFocusSec / plannedSec`), causing it to blend into free-text notes (`text-text-secondary`).
2. In `SessionFormDialog` (edit mode), overtime received a lime pill badge with a `Sparkles` icon, while `early_ended` rendered as bare muted text (`提前结束`) without planned-duration context.
3. In `StatsTimeAndStatus` and `StatsInterruptBreakdown`, `正常完成` used teal-emerald (`--success-fg`) and `心流超时` used electric lime (`--flow-digits`), while `提前结束` and interruption-reason bars fell back to neutral grey (`--text-muted` / `--text-secondary`).
4. `DesktopSettingsView` used `Flag` for the `提前结束原因` navigation tab, carrying a milestone/finish-line connotation mismatched with an incomplete focus countdown.

## Decision

Flowis establishes a cohesive, non-judgmental visual language for `early_ended` sessions across `#history`, `SessionFormDialog`, `#stats`, and desktop settings, partially superseding the "zero new tokens" UI clause and plain-text timeline cue of [the custom interruption reasons decision](../feature/2026-12-20-custom-interruption-reasons-and-review.md), the plain-text `提前结束 · <原因>` clause of [the history borderless editorial timeline decision](2026-12-21-history-daily-ledger-redesign.md), and extending the semantic palette of [the graphite and electric-lime color system](2026-12-19-graphite-lime-color-system.md). All three older records retain load-bearing constraints and stay active in `implemented/` with bidirectional cross-links.

### 1. Warm-amber `--early-*` semantic token ramp
- `src/styles/tokens.css` defines a programmatic 9-step warm-amber ramp derived from Flowis's existing `--tag-amber` (`#c48234`): `--early-100: #fcf5ee` through `--early-900: #3c260c`, mapped in `src/styles/global.css` (`@theme inline`) as `--color-early-{subtle,border,fg,mark}`.
- Light mode: `--early-subtle: var(--early-100)` (`#fcf5ee`), `--early-border: var(--early-200)` (`#f2d9bb`), `--early-fg: var(--early-700)` (`#82541e`; `6.01:1` on subtle, `5.95:1` on `--surface`, `6.49:1` on `--surface-raised`, `5.48:1` on `--surface-sunken`), `--early-mark: var(--early-600)` (`#a46b28`; `4.46:1` on `#ffffff`, `4.08:1` on `#f4f5f6`).
- Dark mode: `--early-subtle: var(--early-900)` (`#3c260c`), `--early-border: var(--early-700)` (`#82541e`), `--early-fg: var(--early-300)` (`#e6bc8b`; `8.09:1` on subtle, `8.85:1` on `--surface-raised`, `10.22:1` on `--surface`), `--early-mark: var(--early-400)` (`#d79f5d`; `6.68:1` on `#212428`, `7.72:1` on `#14171a`).
- Electric lime (`--flow-*`) stays strictly reserved for overtime flow, cool red (`--danger-*`) stays reserved for errors and destructive actions, and custom interruption reasons continue to have no per-reason color dots.

### 2. Structured inline badge + actual/planned duration ratio in `SessionTimeline`
- `src/components/SessionTimeline.tsx` renders early-ended sessions with a single-DOM warm-amber badge (`rounded-full md:rounded-[6px] border border-early-border bg-early-subtle text-early-fg`) led by `lucide-react`'s `TimerOff` (`h-3 w-3`), displaying the interruption reason name directly when present and falling back to `提前结束` when unspecified, while preserving the full `提前结束 · <原因>` text in `title` and row `aria-label`.
- Responsive single-node placement avoids duplicated accessible text: on desktop (`>= 768px`), the badge sits inline right after the matter title on row 1; on mobile (`< 768px`), the matter title spans row 1 (`basis-full`) while the time range and early-ended badge share row 2 cleanly above any optional note.
- Right-aligned tabular duration mirrors overtime's `+Xm` anchor by rendering `actual / planned` (e.g. `19m / 25m`, with `/ 25m` muted in `text-xs font-medium text-text-muted`) whenever `status === "early_ended" && plannedSec > 0`.
- The vertical timeline spine dot remains strictly matter-encoded (solid matter color dot or hollow untagged ring), never altered for early-ended status. Count-up (`正计时`) rows remain quiet neutral `text-text-muted`.

### 3. Global visual parity across `SessionFormDialog`, `#stats`, and `DesktopSettingsView`
- `src/components/SessionFormDialog.tsx` (edit mode) renders the read-only `early_ended` status indicator as a warm-amber `TimerOff` pill badge (`提前结束 · <actual> / <planned>` when `plannedSec > 0`, else `提前结束`), matching overtime's lime `Sparkles` pill geometry (`rounded-full md:rounded-[6px]`).
- `src/components/StatsTimeAndStatus.tsx` binds the `提前结束` bar segment and legend dot to `var(--early-mark)`.
- `src/components/StatsInterruptBreakdown.tsx` binds named interruption-reason bars to `var(--early-mark)` while keeping `未记录原因` on `var(--text-muted)` to separate attributed and unspecified early exits.
- `src/views/DesktopSettingsView.tsx` replaces `Flag` with `TimerOff` on the `提前结束原因` settings tab so the interrupted-timer icon stays consistent across the app.

## Alternatives considered

- **Dedicated third metadata row in `SessionTimeline` (matter / early-ended badge + `计划 Xm` / note)**: Gives long 16-char reasons maximum room, but adds a full line of vertical height to every early-ended entry and slows chronological scanning.
- **Inline badge only without right-side `actual / planned` duration**: Smaller visual change, but omits how far into the planned countdown the session stopped (e.g. `3m / 25m` vs `55m / 60m`).
- **Zero new tokens (monochrome graphite bordered badge only)**: Avoids extending the palette, but leaves early-ended rows and `#stats` status segments visually weak compared to lime overtime and teal completed bars.
- **Reusing `--danger-*` cool red for early exit**: Zero new tokens and high salience, but feels punitive and violates Flowis's calm, non-judgmental voice.
- **Scoping changes to `#history` only (excluding `SessionFormDialog` or `#stats`)**: Smaller surface area, but creates visual inconsistency when drilling down from `#stats` or opening a row in `SessionFormDialog`.
- **Always prefixing `提前结束 · ` inside the timeline badge**: Self-explanatory in plain text, but repeats semantics already carried by warm amber, `TimerOff`, and `/ 25m`, and truncates earlier on `360–400px` mobile screens.
- **Altering the timeline spine dot for early-ended rows**: Visually highlights early exits along the spine, but risks colliding with the existing hollow-ring encoding for `无事项` or obscuring the matter's color at `8px`.
- **Keeping `Flag`, or using `CircleStop` / `CircleDashed` as the icon**: `Flag` implies a milestone/finish line rather than an incomplete countdown; `CircleStop` feels closer to generic media playback; `CircleDashed` is more abstract in a settings sidebar than `TimerOff`, which directly echoes Flowis's `Timer` icon.

## Consequences

- **Verified automated & visual coverage**:
  - `check_contrast.py` passes all 7 `--early-fg` body contrast pairs (`5.48:1`–`10.22:1`, threshold `4.5:1`) and all 4 `--early-mark` chart mark pairs (`4.08:1`–`7.72:1`, threshold `3.0:1`).
  - `pnpm check` passes end-to-end: `version:check` (`0.1.2` across 4 files), `tsc --noEmit`, 32 Vitest files / 173 tests (including updated `HistoryView.test.tsx`, `SessionFormDialog.test.tsx`, and `StatsView.test.tsx`), Vite production build (`53.05 kB` CSS), `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, and all `src-tauri` + `sync_e2e` + `flowis-server` tests.
  - Headless Chromium visual checks (`shoot.py --strict` across `#history` `default/empty/loading/error` and `#stats` `default` at `1440px` and `400px`, plus targeted Playwright captures of dark `#history`, scrolled mobile light/dark `#history`, dark `SessionFormDialog`, light/dark month `#stats`, and desktop `#settings`) confirm 0 horizontal overflow, 0 runtime errors, crisp light/dark legibility, and aligned timeline geometry.
- **Trade-off accepted**: Very long CJK matter names paired with `actual / planned` on `360px` screens truncate slightly earlier than single-duration rows; mitigated by `min-w-0` / `truncate` on the matter title and placing the badge on row 2 beside the time range on `< 768px`.
- **Manual PR review checks remaining**: Confirm `360–400px` mobile wrapping with a long CJK matter name + 16-char custom reason + 2-line note, light/dark edit dialog status badge legibility, and desktop settings `TimerOff` sidebar visual balance.
