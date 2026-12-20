# ADR: Bottom tab navigation shell and Me hub architecture

Status: implemented

## Problem

Flowis previously kept all secondary destinations behind four uniform icon-only buttons in the Home `TopBar` (`事项` / `记录` / `统计` / `设置`) while packing account entry, theme selection, grace-window input, quick-duration preset editor, cue mode, focus mode, Android DND permission, screen-on toggle, Android background/notification permissions, and About entry into a single 924-line `SettingsView`.

1. **Overcrowded Home `TopBar`**: Placing four unrelated destinations in the top-right corner reduces discoverability (icon-only labels), crowds `360px` narrow Android viewports, and wastes the ergonomic thumb zone at the bottom edge.
2. **Bloated single-page `SettingsView`**: Mixing account status, everyday display preferences, complex numeric/chip editors, OS permission prompts, and app metadata on one scrolling page makes settings feel dense and leaves no clean structure for future options.
3. **Duplicated statistics entry**: With `记录` and `统计` promoted to sibling tabs, keeping a redundant `专注统计 >` footer row inside `HistoryView`'s `SummaryCard` adds unnecessary visual noise.

## Decision

Flowis uses an Android Material 3 bottom tab navigation shell (`src/components/BottomNav.tsx`) paired with a pure `MeView` hub (`src/views/MeView.tsx`) and three focused settings sub-pages, keeping the `TimerView` stage body, `--app-max-width: 480px` mobile-first shell, backend/SQLite/sync/updater logic, and Graphite & Electric-Lime design language intact.

### 1. Flush Material 3 4-tab bottom navigation (`BottomNav`)
- Root navigation exposes four equal-width tabs: **`专注`** (`timer`), **`记录`** (`history`), **`统计`** (`stats`), and **`我的`** (`me`).
- Visual chrome matches Flowis's light/dark unified hairline geometry: flush bottom bar (`bg-surface-raised`, `border-t border-border`, `h-16` plus `env(safe-area-inset-bottom)`), `layoutId="bottom-nav-indicator"` spring pill (`bg-accent-subtle`), `>= 400` weights (`font-medium` inactive, `font-semibold` active), and `whileTap={SNAPPY_TAP}`.
- Verified contrast pairs (via `check_contrast.py`): light active `#212428/#eaecef` (`13.17:1`), light inactive `#5b6069/#ffffff` (`6.32:1`), light update dot `#4c7b08/#ffffff` (`5.07:1`), light attention dot `#b62f2f/#ffffff` (`6.11:1`); dark active `#f4f5f6/#272b31` (`13.03:1`), dark inactive `#9aa1ac/#212428` (`5.99:1`), dark update dot `#b8de4a/#212428` (`10.08:1`), dark attention dot `#dc7171/#212428` (`4.93:1`).
- During normal (non-immersive) active timing, `BottomNav` stays mounted and softly recedes (`opacity: 0.45`, animating `opacity` only) so switching to records or stats remains possible without vertical layout jump; during immersive focus mode (`data-immersive="true"`), both `TopBar` and `BottomNav` hide completely.
- Non-receded `我的` tab shows at most one `8px` semantic status dot prioritizing account/sync attention (`bg-danger-cta`) over app updates (`--flow-digits`), with updated `aria-label`.

### 2. Minimal root `TopBar`, `pushedStack` deck routing & short-viewport spacing
- `专注` keeps a `48px` minimal `TopBar` (left `Flowis` wordmark receding during active focus; right empty when idle, single `Maximize2` fullscreen re-entry button during active non-immersive timing).
- `记录`, `统计`, and `我的` render left `<h1>` titles with no back arrow (`记录` retains the right `+` backfill button).
- `src/App.tsx` manages `activeTab: RootTab` + `pushedStack: PushedRoute[]` (`matters | history | account | about | settings-focus | settings-display | settings-system`). Pushed routes slide over the root shell via opaque deck transitions, naturally covering `BottomNav`, and display a `TopBar` back arrow.
- Clicking a matter row inside `StatsView` pushes a temporary filtered `history` pushed route (with separate `pushedHistoryBackfillOpen` and `drilldownHistoryFilter` state) so pressing Back returns directly to the original period and scroll position in `StatsView` without overwriting the `记录` tab's own filter state.
- `src/components/SummaryCard.tsx` omits its redundant bottom `专注统计 >` row.
- URL hash mapping preserves compatibility: `""`/`#timer`, `#history`, `#stats`, `#me`, `#settings` → `me`, `#matters`, `#account`, `#about`, `#settings/focus`, `#settings/display`, `#settings/system` (preserving `?state=` query suffixes). Browser previews accept `?state=android` on initial load to display Android-only permission rows.
- Android LIFO back handling (`src/hooks/useAndroidBack.ts`) unwinds: modal/sheet → immersive fullscreen → `pushedStack` → non-`timer` root tab back to `timer` → launcher exit.
- `SnackbarHost` bottom clearance clears the `65px` `BottomNav` (including `1px` top hairline) and `TimerView`'s bottom action stack: root `timer` uses `calc(env(safe-area-inset-bottom) + 218px)` (idle) / `+ 164px` (loading/active); root `history`/`stats`/`me` use `calc(env(safe-area-inset-bottom) + 77px)`; pushed screens and immersive fullscreen keep `max(16px, env(safe-area-inset-bottom))`.
- `src/styles/global.css` pairs `.app-screen-body-tab` (`padding-bottom: 16px`, since `BottomNav` absorbs `env(safe-area-inset-bottom)`) with a `@media (max-height: 720px)` adjustment scoped to `.app-viewport:not([data-immersive="true"])` so compact phones (`400×667`) display idle `TimerView` above `BottomNav` with zero scroll while leaving `>= 721px` layouts unchanged.

### 3. Pure `MeView` hub + 3 focused settings sub-pages
- Replaces the monolithic 924-line `SettingsView.tsx` with:
  - `src/components/SettingsControls.tsx` (`SettingSwitch`, `SegmentedControl`, `SettingsLoadingSkeleton`, `SettingsErrorBanner`) and `src/hooks/useBackgroundReminderStatus.ts`.
  - `src/views/MeView.tsx` (`#me`, pure directory hub with zero inline form controls):
    1. `账号与同步` card (`#account`) with username/offline summary and semantic status dot.
    2. `事项管理` card (`#matters`) showing active matter count.
    3. `偏好设置` card with live summaries: `计时与心流` (`#settings/focus`), `外观与显示` (`#settings/display`), and Android-only `后台与权限` (`#settings/system`, hidden when unsupported, showing `已就绪` or `N 项待开启`).
    4. `关于 Flowis` card (`#about`) showing version and optional update indicator.
  - `src/views/SettingsFocusView.tsx`: grace window (`0–3600s` with unmount flush), quick duration presets (`1–6`, `1–120m`, reset), cue mode, focus mode toggle, and DND integration/permission row.
  - `src/views/SettingsDisplayView.tsx`: theme mode (`跟随系统 / 浅色 / 深色`) and keep-screen-on toggle.
  - `src/views/SettingsSystemView.tsx`: Android battery optimization, notification permission, and DND permission overview (plus a calm notice when opened directly on non-Android runtimes).

### 4. Partial supersession of active `implemented/` records
This decision partially supersedes navigation, TopBar, settings-entry, and Snackbar-offset clauses while keeping all 6 records active in `implemented/` (cross-linked bidirectionally) because they retain live palette, motion, analytics, sync, updater, and Snackbar constraints:
- [the Flowis design system](2026-12-18-flowis-design-system.md) (zero-bottom-tab clause)
- [the Android-native interaction and motion decision](2026-12-18-android-native-interaction-and-motion.md) (zero-bottom-tab and single `SettingsView` clauses)
- [the focus statistics view decision](../feature/2026-12-19-focus-statistics-view.md) (4-icon Home `TopBar` and `SummaryCard` shortcut clauses)
- [the self-hosted account and sync decision](../architecture/2026-12-19-self-hosted-account-and-sync.md) (Home `TopBar` and `SettingsView` account-entry clauses)
- [the Android in-app auto-updater and About view decision](../feature/2026-12-19-android-in-app-updater-and-about-view.md) (Home `TopBar` update dot and `SettingsView` About-entry clauses)
- [the floating Snackbar host decision](2026-12-19-floating-snackbar-host.md) (static `snackbarBottomOffset` heights)

## Alternatives considered

- **5-tab flat bottom bar (`专注 · 事项 · 记录 · 统计 · 我的`)**: Gives direct access to matters, but leaves only `~72px` per tab on `360px` Android screens for a lower-frequency management screen.
- **4-tab bar merging `记录` and `统计` into `回顾`**: Frees a top-level slot for `事项`, but stacks a third control layer above `StatsView`'s period and pagination rows and adds a tap to reach analytics.
- **Floating rounded pill bottom bar**: Visually lighter, but consumes extra vertical space, reveals scrolled list rows underneath, and visually competes with the floating `SnackbarHost`.
- **Hybrid `MeView` hub exposing inline controls alongside navigation rows**: Saves one tap for theme switching, but mixes forms and directory rows and re-invites sprawl inside the root hub.
- **Segmented tabs inside a single `SettingsView`**: Avoids pushed sub-pages, but duplicates `#account` and `#about` navigation patterns and crowds the settings header.
- **2 settings sub-pages (`计时与心流` / `通用与系统`)**: Shorter directory list, but mixes display preferences with OS background permissions and loses the at-a-glance permission readiness summary.
- **Auto-hiding `BottomNav` during normal active timing**: Maximizes stage height, but causes vertical layout jumps on start/pause and blocks checking records/stats without pausing (immersive mode already owns zero-distraction focus).
- **Hiding the `专注` `TopBar` when idle**: Slightly taller timer stage, but causes inconsistent header alignment across root tabs and removes the `Flowis` root anchor.
- **Switching directly to the `记录` tab on `StatsView` matter drill-down**: Keeps one history destination, but overwrites any existing filter on the `记录` tab and sends Back to `专注` instead of `统计`.
- **Desktop wide-screen Navigation Rail in the same pass**: Deferred until formal desktop release; keeping `--app-max-width: 480px` avoids doubling layout and verification scope during mobile IA refactoring.

## Consequences

- **Verified automated coverage**:
  - `pnpm check` passes end-to-end: `version:check` (`0.1.0` across 4 files), `tsc --noEmit`, 26 Vitest files (130/130 tests including `BottomNav.test.tsx`, `TopBar.test.tsx`, `MeView.test.tsx`, `SettingsSubViews.test.tsx`, `HistoryView.test.tsx`, and `App.test.tsx`), Vite production build (`dist/assets/index-*.js` `314.50 kB` gzip; existing Recharts chunk warning unchanged), `cargo fmt` + `cargo clippy --all-targets -- -D warnings`, 32 `src-tauri` unit tests, 1 `sync_e2e` test, and 5 `flowis-server` integration tests.
  - `check_contrast.py` passes all 10 `BottomNav` light/dark semantic pairs (`4.93:1`–`15.58:1`).
  - `shoot.py --strict` passes all 18 captures across `/`, `#history`, `#stats`, `#me`, `#me?state=android`, `#settings/focus`, `#settings/display`, `#settings/system?state=android`, and `#matters` at `1440px` desktop and `400px` mobile with zero overflow, console errors, or broken images.
- **Measured compact-viewport & Snackbar verification**:
  - Initial `400×667` audit caught `overflowY: 50px` (`开始专注` clipped `-22px` behind `BottomNav`) and initial `+200px` Snackbar offset overlapped `ctaTop` by `-5px`. After adding `@media (max-height: 720px)` outer spacing compaction in `src/styles/global.css` and tuning `snackbarBottomOffset` to `+218px / +164px / +77px`, Playwright confirmed:
    - `400×667` idle `TimerView`: `scrollHeight: 548`, `clientHeight: 548`, `overflowY: 0`, `overflowX: 0`, `gapAboveNav: 10px`, zero console errors.
    - `400×844` light & dark live `discarded_short` Snackbar: `snackBottom: 626`, `ctaTop: 639`, `gapAboveCta: 13px`, `gapAboveNav: 153px`, zero console errors.
    - Fresh-tab dark `#me?state=android` renders `后台与权限 · 1 项待开启` with crisp `1px` borders and active tab contrast.
- **Static offset coupling & dual `history` mount state**: `snackbarBottomOffset` values (`218px / 164px / 77px`) remain coupled to `BottomNav` and `TimerView` CTA heights and must be re-measured if either height changes. Root `history` tab and Stats drill-down pushed `history` keep separate backfill modal booleans and filter state to avoid cross-contamination.
- **Manual on-device Android verification remaining**: Physical-device confirmation of `env(safe-area-inset-bottom)` gesture-bar alignment with `BottomNav`, tab haptic/spring feel, pushed sub-page deck occlusion over `BottomNav`, LIFO hardware/gesture Back unwinding (`sub-page → non-timer tab → 专注 → launcher`), normal-focus recession, and immersive hiding remains pending PR review.
- **Partial supersession**: The deferred wide-screen desktop layout clause is extended for `>= 768px` viewports by [the responsive desktop shell and keyboard focus decision](2026-12-20-responsive-desktop-shell-and-keyboard-focus.md); `< 768px` / Android 4-tab `BottomNav`, `MeView`, and LIFO back routing remain unchanged.
