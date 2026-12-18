# Flowis Design System

## 1 · Product & Brand Context

- **Audience & Context**: Everyday individual focus sessions on Android (mobile-first, ~400px) and future desktop windows (`max-width: 480px`), designed for quick entry, minimal friction, and uninterrupted transition from countdown into flow overtime.
- **Voice & Tone**: Calm, concise, non-judgmental.
  - Primary actions: `开始专注` / `暂停` / `继续专注` / `结束` (while timing, only `暂停` is shown; `继续专注` and `结束` appear only when paused)
  - Empty state: `还没有专注记录` — `选一个顺手的时长，开始第一段专注。` — `去专注`
  - Error state: `暂时无法读取本地数据` — `重新加载`
- **Aesthetic Thesis**: Soft warm off-white surfaces (`#f9f8f6`) and warm charcoal ink (`#231f1a`) paired with an Android-native interaction skeleton — flush `28px` top-corner draggable modal sheets, Material 3 Shared Axis X secondary routes, spring press feedback, native haptics, and synchronized system bars. Warm amber (`--flow-*`) is reserved strictly for overtime flow semantics.
- **What NOT to do**:
  - Never use pure black `#000000` or default Tailwind `gray` / `indigo`.
  - Never use `transition: all` or animate layout properties (`width`, `height`, `top`, `left`, `margin`, `padding`); animate `opacity` and `transform` only (wrapped in `<MotionConfig reducedMotion="user">`).
  - Never place single-sided colored borders (`border-left`) on rounded cards, frosted glass on flat surfaces, gradient text, desktop `X` close buttons on mobile bottom sheets, or 3 identical stat cards in a row.

## 2 · Tokens & Cross-Component Conventions

- **Source of truth**: `src/styles/tokens.css` (raw programmatic ramps + light/dark semantic aliases via `[data-theme="dark"]`), mapped to Tailwind v4 in `src/styles/global.css`.
- **Typography**: Android-first sans with CJK legibility (`Roboto`, `Noto Sans SC`, `PingFang SC`). Timer digits use `tabular-nums`, `font-weight: 600`, `line-height: 1.0`, `clamp(56px, 16vw, 72px)`. UI body uses `14px/16px`, weights `400/500/600` (never `< 400`), CJK line-height `1.6`.
- **Spacing & Targets**: Fixed scale (`4 8 12 16 24 32 48 64`); group gap > inner gap; touch controls `>= 44×44px` with `>= 8px` spacing.
- **Radii**: `--radius-md: 12px` (cards, inputs, list items), `--radius-lg: 16px` (elevated surfaces, centered modal dialogs), `--radius-sheet: 28px` (top corners of flush Android confirmation bottom sheets), `--radius-pill: 9999px` (primary buttons, matter pills).
- **Elevation**: Light mode uses surface contrast (`#ffffff` on `#f9f8f6`) + soft warm `--shadow-sm/md/lg`. Dark mode uses raised `#231f1a` on `#181613` + `1px solid var(--border)` (`#3d372e`).
- **Motion & Android Shell**: Powered by `motion/react` (`src/lib/motion.ts`) under `<MotionConfig reducedMotion="user">`. Secondary destinations (`MattersView`, `HistoryView`, `StatsView`, `SettingsView`) push/pop as opaque full-screen deck layers (`100% ↔ 0%` over `-18%` parallax dimmed background, each carrying its own sticky `TopBar`) with LIFO Android back-stack dismissal (`useAndroidBack`). Matter picking and CRUD use `CenterDialog` instead of bottom drawers. Non-input WebView text disables selection/callouts and overscroll; theme switches sync Android status & navigation bar icon appearance; ruler scrubbing and key controls trigger native `HapticFeedbackConstants` via `tauri-plugin-focus-service`. In opt-in Immersive Focus Mode (`data-immersive="true"`), `TopBar` and Android system bars hide, controls fade after `3s` of running inactivity (revealing on tap and staying visible while paused), portrait stays within `480px`, and landscape expands to a centered `100%` desk clock (`clamp(72px, 24vh, 144px)`).
- **Button Tiers**: 1 solid pill primary (`--accent` or `--flow-cta`), secondary outline/subtle pill, tertiary text button. Destructive actions stay low-emphasis until inside a confirmation sheet (`--danger-cta`).

## 3 · Component Index & State Matrix

| Component | Path | Variants | Supported States | Token Bindings |
|---|---|---|---|---|
| `TopBar` | `src/components/TopBar.tsx` | Root Timer (4 uniform `44×44px` icon buttons: `事项` / `记录` / `统计` / `设置` + active fullscreen re-entry) / Pushed Matters, History, Stats & Settings header | `default`, `focus-receded`, `active-fullscreen-entry`, `focus-visible` | `--text`, `--text-muted`, `--accent-subtle` |
| `BottomSheet` | `src/components/BottomSheet.tsx` | Draggable confirmation sheet (`28px` top radius, scroll-top handoff, overscroll skirt) | `open`, `dragging`, `dismiss-disabled` | `--surface-raised`, `--surface-scrim`, `--border-strong`, `--shadow-lg` |
| `CenterDialog` | `src/components/CenterDialog.tsx` | Centered modal card (`16px` radius, `max-w-[380px]`, LIFO back/Esc dismiss) | `open`, `dismiss-disabled` | `--surface-raised`, `--surface-scrim`, `--border`, `--shadow-lg` |
| `TimerDisplay` / `TimerView` (Immersive Stage) | `src/components/TimerDisplay.tsx`, `src/views/TimerView.tsx` | `idle` (+ Focus Mode toggle pill), `focusing`, `paused`, `paused-grace`, `paused-overtime`, `grace`, `overtime`, same-stage immersive (`480px` portrait / `100%` landscape desk clock + 3s auto-hide overlay) | `default`, `immersive-resting`, `immersive-revealed`, `paused`, `loading`, `error`, `edge` (`>= 100m` `H:MM:SS`, long CJK matter) | `--surface`, `--surface-raised`, `--surface-sunken`, `--text`, `--text-muted`, `--flow-digits`, `--flow-subtle`, `--flow-fg`, `--accent` |
| `DurationRuler` | `src/components/DurationRuler.tsx` | Interactive horizontal dial + `layoutId` anchors | `default`, `dragging`, `focus-visible`, `disabled` | `--text`, `--border-strong`, `--text-muted`, `--accent` |
| `TagPill` / `MatterPickerDialog` | `src/components/TagPill.tsx`, `src/components/MatterPickerDialog.tsx` | Matterless (`无事项`) / Matter pill + pure-selection centered dialog (no inline creation) | `default`, `empty`, `edge` (CJK truncate) | `--surface-raised`, `--surface-sunken`, `--tag-*`, `--accent-subtle` |
| `MattersView` / `MatterFormDialog` / `DeleteMatterConfirmDialog` | `src/views/MattersView.tsx`, `src/components/MatterFormDialog.tsx`, `src/components/DeleteMatterConfirmDialog.tsx` | Full-screen pushed matter management (CRUD via centered dialogs, collapsible archive, sort-mode drag handles) | `default`, `sorting`, `empty`, `loading`, `error`, `edge` | `--surface-raised`, `--surface-sunken`, `--tag-*`, `--accent`, `--danger-cta` |
| `FinishConfirmSheet` | `src/components/FinishConfirmSheet.tsx` | Early exit bottom sheet (`< 60s` discard vs partial save) | `default`, `loading`, `focus-visible` | `--surface-raised`, `--danger-cta`, `--accent` |
| `DeleteSessionConfirmSheet` | `src/components/DeleteSessionConfirmSheet.tsx` | Destructive session deletion bottom sheet | `default`, `loading`, `focus-visible` | `--surface-raised`, `--danger-cta`, `--border-strong` |
| `PostFinishToast` | `src/components/PostFinishToast.tsx` | Spring swipe-dismissable post-session summary + matter assign (`补选事项` / `换事项`) | `default`, `empty` (matterless), `error` | `--surface-raised`, `--success-subtle`, `--flow-fg` |
| `SummaryCard` / `SessionTimeline` | `src/components/SummaryCard.tsx`, `src/components/SessionTimeline.tsx` | Today/Week stats + `统计 →` shortcut + date-grouped timeline + active/archived matter filter bar (accepts drill-down `initialFilter`) | `default`, `empty`, `loading`, `error`, `edge` | `--surface-raised`, `--text`, `--flow-fg`, `--border` |
| `StatsView` / `Stats*` | `src/views/StatsView.tsx`, `src/components/Stats{OverviewCard,TrendChart,MatterBreakdown,TimeAndStatus}.tsx` | Full-screen pushed focus analytics powered by `recharts` + SQLite `get_stats` (natural week/month/year pagination, global lenient streak, stacked planned/flow trend, clickable matter breakdown, 24h bars, session status bar; respects `useReducedMotion()`) | `default`, `empty`, `period-empty`, `loading`, `error`, `edge` | `--surface-raised`, `--surface-sunken`, `--text-secondary`, `--text-muted`, `--flow-cta`, `--success-fg`, `--tag-*` |
| `SettingsView` | `src/views/SettingsView.tsx` | Full-screen pushed Android settings page with grouped cards, numeric grace-window input (`0–3600s`), Focus Mode & Android DND permission rows, `layoutId` segments & spring switches | `default`, `loading`, `error`, `validation-alert`, `dnd-ungranted`, `desktop-degraded`, `focus-visible`, `disabled` | `--surface-raised`, `--surface-sunken`, `--accent`, `--success-fg`, `--danger-fg`, `--danger-border` |
