# Flowis Design System

## 1 · Product & Brand Context

- **Audience & Context**: Everyday individual focus sessions on Android (mobile-first, ~400px) and future desktop windows (`max-width: 480px`), designed for quick entry, minimal friction, and uninterrupted transition from countdown into flow overtime.
- **Voice & Tone**: Calm, concise, non-judgmental.
  - Primary actions: `开始专注` / `暂停` / `继续` / `结束专注`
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
- **Radii**: `--radius-md: 12px` (cards, inputs, list items), `--radius-lg: 16px` (elevated surfaces), `--radius-sheet: 28px` (top corners of flush Android modal bottom sheets), `--radius-pill: 9999px` (primary buttons, tag pills).
- **Elevation**: Light mode uses surface contrast (`#ffffff` on `#f9f8f6`) + soft warm `--shadow-sm/md/lg`. Dark mode uses raised `#231f1a` on `#181613` + `1px solid var(--border)` (`#3d372e`).
- **Motion & Android Shell**: Powered by `motion/react` (`src/lib/motion.ts`) under `<MotionConfig reducedMotion="user">`. Secondary destinations (`HistoryView`, `SettingsView`) push/pop as opaque full-screen deck layers (`100% ↔ 0%` over `-18%` parallax dimmed background, each carrying its own sticky `TopBar`) with LIFO Android back-stack dismissal (`useAndroidBack`). Non-input WebView text disables selection/callouts and overscroll; theme switches sync Android status & navigation bar icon appearance; ruler scrubbing and key controls trigger native `HapticFeedbackConstants` via `tauri-plugin-focus-service`.
- **Button Tiers**: 1 solid pill primary (`--accent` or `--flow-cta`), secondary outline/subtle pill, tertiary text button. Destructive actions stay low-emphasis until inside a confirmation sheet (`--danger-cta`).

## 3 · Component Index & State Matrix

| Component | Path | Variants | Supported States | Token Bindings |
|---|---|---|---|---|
| `TopBar` | `src/components/TopBar.tsx` | Root Timer / Pushed History & Settings header | `default`, `focus-receded`, `focus-visible` | `--text`, `--text-muted`, `--accent-subtle` |
| `BottomSheet` | `src/components/BottomSheet.tsx` | Draggable modal sheet (`28px` top radius, scroll-top handoff, overscroll skirt) | `open`, `dragging`, `dismiss-disabled` | `--surface-raised`, `--surface-scrim`, `--border-strong`, `--shadow-lg` |
| `TimerDisplay` | `src/components/TimerDisplay.tsx` | `idle`, `focusing`, `paused`, `grace`, `overtime` | `default`, `loading`, `edge` (`>= 100m` `H:MM:SS`) | `--text`, `--flow-digits`, `--flow-subtle`, `--flow-fg` |
| `DurationRuler` | `src/components/DurationRuler.tsx` | Interactive horizontal dial + `layoutId` anchors | `default`, `dragging`, `focus-visible`, `disabled` | `--text`, `--border-strong`, `--text-muted`, `--accent` |
| `TagPill` / `TagPickerSheet` | `src/components/TagPill.tsx`, `src/components/TagPickerSheet.tsx` | Tagless / Tagged pill + draggable bottom sheet | `default`, `empty`, `loading`, `error`, `edge` (CJK truncate) | `--surface-raised`, `--surface-sunken`, `--tag-*`, `--danger-fg` |
| `TagManageSheet` | `src/components/TagManageSheet.tsx` | Draggable bottom sheet for renaming/recoloring/deleting tags | `default`, `editing`, `empty`, `error` | `--surface-raised`, `--surface-sunken`, `--tag-*`, `--danger-fg` |
| `FinishConfirmSheet` | `src/components/FinishConfirmSheet.tsx` | Early exit bottom sheet (`< 60s` discard vs partial save) | `default`, `loading`, `focus-visible` | `--surface-raised`, `--danger-cta`, `--accent` |
| `DeleteSessionConfirmSheet` | `src/components/DeleteSessionConfirmSheet.tsx` | Destructive session deletion bottom sheet | `default`, `loading`, `focus-visible` | `--surface-raised`, `--danger-cta`, `--border-strong` |
| `PostFinishToast` | `src/components/PostFinishToast.tsx` | Spring swipe-dismissable post-session summary + tag assign | `default`, `empty` (tagless), `error` | `--surface-raised`, `--success-subtle`, `--flow-fg` |
| `SummaryCard` / `SessionTimeline` | `src/components/SummaryCard.tsx`, `src/components/SessionTimeline.tsx` | Today/Week stats + date-grouped timeline | `default`, `empty`, `loading`, `error`, `edge` | `--surface-raised`, `--text`, `--flow-fg`, `--border` |
| `SettingsView` | `src/views/SettingsView.tsx` | Full-screen pushed Android settings page with grouped cards, `layoutId` segments & spring switch | `default`, `loading`, `error`, `focus-visible`, `disabled` | `--surface-raised`, `--surface-sunken`, `--accent`, `--success-fg` |
