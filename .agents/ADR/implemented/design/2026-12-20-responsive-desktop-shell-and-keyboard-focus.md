# ADR: Responsive desktop shell and keyboard focus visibility

Status: implemented

## Problem

Flowis's UI shell previously locked `.app-viewport` to `--app-max-width: 480px` with a bottom navigation bar (`BottomNav`) designed for one-handed Android use, leaving wide desktop monitors mostly empty and cramping analytics charts. In addition, [the focus outline suppression decision](2026-12-19-suppress-focus-outlines.md) globally removed `:focus-visible` outlines across both WebView and desktop browsers, which left keyboard `Tab` users without visible focus indicators once desktop navigation and shortcuts were introduced.

## Decision

Flowis extends its Cool Graphite & Electric-Lime design system with a responsive desktop layout (`>= 768px`) and pure keyboard `:focus-visible` rings while leaving `< 768px` mobile and Android rendering intact.

### 1. Responsive dual-shell layout (`>= 768px` Linear / Things 3 workbench, `< 768px` BottomNav)
- Below `768px`: preserves the existing `480px` centered column and flush Material 3 `BottomNav` unchanged.
- At `>= 768px`: expands `.app-viewport` to `100%` flex-row width with a fixed `212px` recessed left `DesktopSidebar` (`border-r border-border bg-surface-sunken`) and a flexible right `.app-stage-shell` (`flex: 1; min-width: 0; height: 100dvh; overflow: hidden`).
- `src/App.tsx` uses `useIsWideViewport()` (`window.matchMedia("(min-width: 768px)")`) to mount `DesktopSidebar` and `BottomNav` mutually exclusively, avoiding duplicate `主导航` landmarks and accessibility nodes across breakpoints, and derives `desktopDest`, `settingsSection`, and `historyFromStats` from `nav` as a single source of truth.
- `DesktopSidebar` displays the Flowis brand mark and `窗口置顶` pin button (when supported) at top, 4 direct primary destinations (`专注 / 记录 / 统计 / 事项`, with active matter count and a live timer/overtime badge on `专注` when viewing another workspace), and a footer with compact account sync status + `设置` (with update dot). `设置` routes into split-pane `DesktopSettingsView` (`180px` vertical category tabs: `计时与心流 / 外观与窗口 / 账号与同步 / 关于 Flowis`), eliminating the mobile `我的` hub and back arrows on desktop. During normal active timing, the sidebar softens opacity (`opacity-65 hover:opacity-100`, animating `opacity` only); during immersive focus mode (`data-immersive="true"`), the sidebar, `BottomNav`, and `TopBar` hide completely so the timer spans `100%` of the viewport at any aspect ratio.
- Desktop workspace transitions use a flat `120ms` opacity fade instead of mobile deck slides. `BottomSheet` delegates to `CenterDialog` when `useIsWideViewport()` is `true` (avoiding duplicate `useAndroidBack` registration or scroll locks). `SnackbarHost` stays scoped inside `.app-stage-shell` so Snackbars remain centered in the right pane (`bottom: 24px` on non-timer/pushed/immersive routes, `152px` active / `206px` idle on wide `timer`).

### 2. Per-view density, bounds, and crisp desktop geometry
- Content remains bounded on wide monitors:
  - `TimerView` (non-immersive): `max-w-[560px]`, larger `.timer-digits-main` (`clamp(76px, 9.5vw, 108px)`, `letter-spacing: -0.03em`), mouse wheel duration adjustment, and subtle keyboard hint (`按 Space 开始专注 · 滚轮微调时长`).
  - `HistoryView`: `max-w-[820px]`, compact `SummaryCard` padding, and a mutually exclusive inline desktop toolbar via `useIsWideViewport()` (search input, status segmented control, `时间筛选`, and `返回统计` when drilling down from Stats).
  - `StatsView`: `max-w-[960px]`, single-row desktop period/pagination toolbar, side-by-side overview & streak cards (`md:grid-cols-[1.6fr_1fr]`), and lower breakdown cards in `grid-cols-1 gap-5 min-[960px]:grid-cols-2 min-[960px]:items-start`.
  - `DesktopSettingsView`: `max-w-[920px]` (`180px` tablist + `max-w-[620px]` pane); `AboutView` uses a compact horizontal header card on desktop.
  - `MattersView`, `AccountView`, `AboutView`, `SettingsFocusView`, `SettingsDisplayView`, `SettingsSystemView`, and `SettingsLoadingSkeleton`: `max-w-[640px]`.
- Because `src/styles/global.css` (`@theme inline`) maps `--radius-md` (`12px`) and `--radius-lg` (`16px`) for mobile cards and dialogs, desktop controls apply explicit arbitrary radii (`rounded-[8px]` / `md:rounded-[8px]` for buttons, sidebar rows, inputs, and segmented wells; `rounded-[6px]` / `md:rounded-[6px]` for inner thumbs, badges, icon actions, and chips) without modifying `src/styles/tokens.css` or mobile `< 768px` pill styling.
- `CloseFocusConfirmDialog` (built on `CenterDialog`) opens when a Windows/Linux user with `close_to_tray = false` clicks window close during an active session, offering `最小化到托盘` (primary, via `hide_to_tray`), `退出应用` (secondary), and `取消`.

### 3. Desktop keyboard shortcuts & pure keyboard `:focus-visible` restoration
- `src/hooks/useDesktopShortcuts.ts` stays inactive inside editable controls and open modals:
  - `Space` (no modifiers, on root `timer` tab, not editing duration, not busy): starts from `idle`, pauses from `focusing`/`overtime`, resumes from `paused` (intentionally unbound in `grace_overtime` to prevent accidental ending).
  - `Ctrl+1..5` / `Meta+1..5` and `Ctrl+,` / `Meta+,` (outside immersive mode): switches desktop workspaces (`1` `timer`, `2` `history`, `3` `stats`, `4` `matters`, `5` or `,` `settings`; falling back to `me` on narrow screens).
  - `Escape` remains owned solely by `useAndroidBack`'s LIFO stack (no duplicate listener).
- Partially supersedes [the focus outline suppression decision](2026-12-19-suppress-focus-outlines.md) by restoring `--focus-ring` (`#474c53` light, `#f4f5f6` dark) exclusively on `:focus-visible` while keeping `*:focus:not(:focus-visible) { outline: none }`. Form `<input>`, `<textarea>`, and `<select>` controls keep border-only focus emphasis (`border-text` / `border-danger-border`) and Recharts keeps `accessibilityLayer={false}` with zero tabbable chart descendants.
- Verified contrast pairs via `check_contrast.py`: light `--focus-ring` `#474c53` on `#f4f5f6` (`7.93:1`) and `#ffffff` (`8.65:1`); dark `--focus-ring` `#f4f5f6` on `#14171a` (`16.48:1`) and `#212428` (`14.28:1`); sidebar active/inactive/overtime-badge/dot pairs (`4.79:1`–`17.48:1` across all 16 pairs). Note: on light `--surface-sunken` (`#eaecef`), `#4c7b08` (`--flow-digits`) stays non-text only (the `8px` update dot, `3:1` threshold), while overtime badge text uses `bg-flow-subtle text-flow-fg border-flow-border` (`4.79:1` light / `9.33:1` dark).

### 4. Platform-adapted Settings and About surfaces
- On desktop (`platformInfo.isDesktop`), `SettingsFocusView` displays `声音 + 通知 / 仅通知 / 静音` and omits Android DND; `SettingsDisplayView` omits Android `keepScreenOn`, exposes `窗口置顶`, and exposes `关闭窗口时最小化到托盘` on Windows/Linux (with a platform-convention note on macOS); `TimerView` hides the immersive `常亮` pill; `MeView` shows `置顶` instead of `常亮`; `AboutView` adapts `ready` CTA to `重启并完成更新` and explains unsigned local builds when `unsupported`.

### Cross-references
- Paired with [the desktop client runtime and release pipeline decision](../architecture/2026-12-20-desktop-client-runtime-and-release-pipeline.md).
- Partially supersedes [the focus outline suppression decision](2026-12-19-suppress-focus-outlines.md) (global `:focus-visible` suppression clause only), [the bottom tab navigation shell and Me hub decision](2026-12-19-bottom-tab-navigation-and-me-hub.md) (wide-screen `>= 768px` shell only), [the Flowis design system](2026-12-18-flowis-design-system.md) (global `480px` cap on wide screens only), and [the floating Snackbar host decision](2026-12-19-floating-snackbar-host.md) (desktop right-pane offset).
- Respects [the immersive focus mode and DND decision](../feature/2026-12-18-immersive-focus-mode-and-dnd.md).
- `HistoryView` desktop max-width (`<= 720px`) and inline filter toolbar are partially superseded by [the history daily ledger redesign](2026-12-21-history-daily-ledger-redesign.md).

## Alternatives considered

- **Initial `72px` Material 3 `DesktopNavRail` + `我的` hub (superseded after visual review)**: The first desktop pass replaced `BottomNav` with a `72px` icon rail and kept the mobile `我的` hub, bottom confirmation sheets, pill buttons, and pushed back arrows. Visual review found it still felt too mobile-flavored on desktop, so it was replaced by the `212px` recessed `DesktopSidebar`, `DesktopSettingsView`, `BottomSheet` → `CenterDialog` delegation, inline `HistoryView` toolbar, and `8px`/`6px` desktop control geometry.
- **Compact `420×720` vertical desktop window only**: Zero layout work, but leaves large dead space on desktop monitors and squeezes analytics.
- **Keeping global `outline: none` on desktop with shortcuts only**: Zero CSS change, but leaves Tab keyboard navigation without visible focus indicators.

## Consequences

- **Verified automated & visual coverage**:
  - `check_contrast.py` passes all 16 focus-ring and desktop sidebar contrast pairs (`4.79:1`–`17.48:1`).
  - `pnpm test` passes 29/29 files (151/151 tests including `DesktopSidebar.test.tsx`, `BottomSheet.test.tsx` desktop `CenterDialog` delegation, `useDesktopShortcuts.test.ts` `Ctrl/Cmd+1–5` & `,`, `App.test.tsx` wide-viewport sidebar test, `SettingsSubViews.test.tsx` desktop adaptations, `AboutView.test.tsx`, and `StatsView.test.tsx` Recharts non-tabbable regression test); `pnpm build` succeeds in `2.52s`.
  - Playwright visual and geometry audit (`/tmp/d3-*.png`, 14 captures) across `960×680` (light & dark), `1440×900`, and `400×844` mobile covers `/`, `#history`, `#stats`, `#matters`, `#settings/display?state=desktop`, `#settings/focus?state=desktop`, `#account?state=desktop`, `#about?state=desktop`, and active-session `FinishConfirmSheet` centered dialog: zero horizontal overflow, zero console/page errors, exact computed `8px` / `6px` desktop control radii, `100%` preserved mobile pill CTA (`3.35544e+07px`) with `0` sidebar and `1` `BottomNav`.
- **Static `SnackbarHost` offsets & browser heuristics**: Desktop and mobile timer Snackbar offsets remain coupled to `TimerView` bottom CTA heights and need re-checking if CTA spacing changes. Exact `:focus-visible` triggering should be spot-checked in native WebView2 (Windows) and WKWebView (macOS) alongside Chromium/WebKitGTK.
- **Manual PR review checks remaining**: Confirm responsive resizing, `Tab` focus ring ergonomics, `Space` / `Ctrl/Cmd+1–5` / `Ctrl/Cmd+,` / `Esc` shortcuts, and native fullscreen presentation across physical Windows, macOS, and Linux desktops.
