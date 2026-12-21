# ADR: Custom Flowis form controls and floating popovers

Status: implemented

## Problem

Although Flowis already established a unified Cool Graphite & Electric-Lime design system across light/dark modes, mobile (`< 768px`), and desktop (`>= 768px`), several interactive form controls still delegated their rendering and popups to browser/OS-native widgets:

1. **OS-native dropdown menus**: [the history daily ledger redesign decision](2026-12-21-history-daily-ledger-redesign.md) mounted transparent `<select>` overlays in `src/views/HistoryView.tsx` for matter, time range, status, and early-exit reason filters, causing jarring platform-default popup menus that ignored Flowis typography, radii, elevation, matter color dots, and archived grouping.
2. **Inconsistent native date, time, and month pickers**: `src/components/SessionFormDialog.tsx` used `<input type="date">` and `<input type="time">`, while `src/views/HistoryView.tsx` and `src/components/HistoryFilterDialog.tsx` used `<input type="month">`, rendering mismatched browser pickers across Linux WebKitGTK, Windows WebView2, macOS WebKit, and Android WebView.
3. **Browser-styled checkboxes, number spinners, search clear icons, and OS scrollbars**: `src/views/AccountView.tsx`, `src/components/LogoutConfirmSheet.tsx`, and `src/components/DeleteAccountDialog.tsx` relied on `<input type="checkbox">` tinted only via `accent-*`; `SessionFormDialog` exposed native `<input type="number">` spinners; `HistoryView` and `HistoryFilterDialog` used `<input type="search">` (risking duplicate WebKit clear icons); and `src/styles/global.css` left desktop scrollbars at OS defaults.

## Decision

Flowis eliminates all OS-native HTML form popups and chrome across the frontend (`src/`), establishing a durable negative guarantee: **no `<select>`, `<input type="date|time|month|number|search|range|color">`, or unstyled `<input type="checkbox">` widgets are used in product UI**. All selection menus, date/time/month pickers, and checkboxes use Flowis-owned primitives bound strictly to `src/styles/tokens.css`:

1. **Shared portal popover foundation (`src/components/FloatingPopover.tsx`, `POPOVER_VARIANTS` in `src/lib/motion.ts`)**:
   - Renders floating panels via `createPortal(..., document.body)` at `z-[60]` (above `BottomNav` and `CenterDialog`'s `z-50`) so menus and pickers inside dialogs or `overflow-hidden` views never clip.
   - Measures anchor bounds with viewport padding (`12px`), automatically flips upward when lower space is tight, clamps horizontally, repositions on window resize and capture-phase scroll, and registers `useAndroidBack(open, onClose)` so Escape and Android Back unwind only the topmost popover in LIFO order.
2. **Custom form primitives**:
   - `src/components/DropdownSelect.tsx`: Replaces all 4 native `<select>` filters in `HistoryView` (`role="combobox"` + portaled `role="listbox"`), supporting color dots, archive icons, `已归档` group headers, active checkmarks, rotating chevrons, and `ArrowUp`/`ArrowDown`/`Home`/`End`/`Enter`/`Space`/`Escape` keyboard control.
   - `src/components/MonthPicker.tsx`: Replaces all 3 `<input type="month">` pickers in `HistoryView` (`variant="inline"`) and `HistoryFilterDialog` (`variant="field"`) with a year-navigable 3×4 tabular month grid, future-month disabling via `max`, and a quick `回到本月` action. When `指定月份` is active on wide desktop viewports, `HistoryView`'s date-preset trigger shows `指定月份` so the selected `YYYY年M月` is not duplicated beside the inline picker.
   - `src/components/DatePicker.tsx` & `src/components/TimePicker.tsx`: Replace `<input type="date">` and `<input type="time">` in `SessionFormDialog` with a Monday-first calendar popover (`max` enforcement + quick `昨天` / `今天` shortcuts) and a dual-column hour/minute popover (paired with direct 2-digit `HH:MM` numeric inputs and auto-centered active rows).
   - `src/components/Checkbox.tsx`: Replaces all 3 native checkboxes (`AccountView`, `LogoutConfirmSheet`, `DeleteAccountDialog`) using a full-hit-area transparent native `<input type="checkbox">` paired with a `18px` custom rounded square (`default` accent or `danger` variant, spring checkmark animation, and `:focus-visible` ring).
3. **Numeric, search, and scrollbar hardening**:
   - `SessionFormDialog` duration input switches from `type="number"` to `type="text" inputMode="numeric" pattern="[0-9]*"` with digit sanitization and `ArrowUp`/`ArrowDown` stepping (matching `DurationEditor` and `SettingsFocusView`).
   - `HistoryView` and `HistoryFilterDialog` search inputs switch from `type="search"` to `type="text" inputMode="search"`, backed by WebKit search/spinner suppression rules and thin Cool Graphite custom scrollbars in `src/styles/global.css`.

This decision **partially supersedes** [the history daily ledger redesign decision](2026-12-21-history-daily-ledger-redesign.md) by replacing its transparent native `<select>` and inline `<input type="month">` filter clauses while preserving its borderless masthead, vertical timeline, SQLite filtered aggregation, and single hairline toolbar layout. It complements [the responsive desktop shell and keyboard focus decision](2026-12-20-responsive-desktop-shell-and-keyboard-focus.md) and [the Android-native interaction and motion decision](2026-12-18-android-native-interaction-and-motion.md) by extending LIFO back dismissal and `:focus-visible` semantics to floating popovers.

## Alternatives considered

- **Keep transparent native `<select>` and native `<input type="date|time|month">` with `color-scheme` styling**: Already shipped in [the history daily ledger redesign decision](2026-12-21-history-daily-ledger-redesign.md) and `SessionFormDialog`, but OS popups still broke Flowis's visual language on desktop WebViews and could not render matter color dots, grouped archived sections, or unified light/dark surfaces.
- **Adopt a third-party headless UI / date-picker library (e.g., Radix UI, React Aria, react-day-picker)**: Rejected because Flowis's surface area is compact (5 focused controls), adding external portal/focus managers introduces bundle weight and conflicts with Flowis's existing `useAndroidBack` LIFO stack and `motion/react` animation conventions.

## Consequences

- **Consistent cross-platform UI**: Every form control and popover now shares identical Cool Graphite geometry, tokens, dark-mode surfaces, and motion across Android, Windows, macOS, and Linux WebViews without extra npm dependencies.
- **Maintenance ownership**: Flowis owns positioning, keyboard handling, and calendar math in `src/components/{FloatingPopover,DropdownSelect,DatePicker,TimePicker,MonthPicker,Checkbox}.tsx`, covered by `src/components/__tests__/CustomFormControls.test.tsx` alongside updated `HistoryView`, `HistoryFilterDialog`, and `BackfillSessionDialog` tests.
- **Non-form OS chrome intentionally left separate**: Desktop window decorations (`decorations: true` in `src-tauri/tauri.conf.json`) and HTML `title` hover attributes remain outside this decision unless explicitly redesigned later.
