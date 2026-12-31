# Bro Design System — Visual Component Catalog

**Captured on:** iPhone 18 Pro Max (iOS Simulator) from standalone native SwiftUI visual proofs  
**Scope:** `bro-finance`, `bro-scanner`, `bro-watch-ios` (iOS 26 / Swift 6)

![Bro Design System UI Component Specimen Poster](bro-design-components-poster.png)

![Bro Design System 16-Screen Reference Sheet](bro-design-system-sheet.png)

---

## 1. Foundations & Theme Kit (`BroAppearancePicker`, `92%` Liquid Glass Controls, Settings Option List)

- **6 WCAG 2.1 AA Presets + Light / Dark / System** shared across all 3 apps (`evergreen`, `ocean`, `indigo`, `ember`, `rose`, `graphite`), with live preset switching powered by `BroPalette` (`Sendable`) and `@MainActor @Observable BroActivePalette.shared`.
- **Buttons:** Native iOS 26 `.buttonStyle(.glassProminent)` at **`92%`** tint opacity (`BroOpacity.glassTint = 0.92`) for primary and destructive CTAs; `.buttonStyle(.glass)` for secondary and subtle destructive actions; comfortable touch sizes (`.controlSize(.regular)` / `.large`, `>= 38–44pt`, banning `.mini` and cramped `.small` action pills).
- **Interactive Chips (`BroFilterChip`):** `.glassProminent @ 92%` when active, `.glass` when idle (`.controlSize(.regular)`, `>= 44pt` hit target).
- **Read-Only Status Pills (`BroStatusPill`):** Borderless soft-tinted WCAG 2.1 AA capsules (`0.10` Light / `0.14` Dark fill alpha).
- **Option / Form Rows (`BroCardContainer` + `broInsetSubCard`):** Tactile `12pt` inset sub-cards inside `24pt` outer cards (`12pt` outer card padding) for interactive toggles, form inputs, and selectable rows.

---

## 2. Two-Tier List Grammar & Home Surfaces (`BroTableSection`, `BroListDensity`, `+` Glass FAB)

- **Display / Ledger Table (`BroTableSection`):** Small muted uppercase section header (`.caption.weight(.bold)`, `tracking(0.8)`, `.secondary`, `6pt` inset) sits above a single `24pt` `BroColor.card` container; rows sit directly on `BroColor.card` separated by inset hairline dividers (`BroTableRowDivider`).
  - Two canonical `BroListDensity` presets via `@Environment(\.broListDensity)`:
    - **`.roomy` (Default):** `40pt` Circle monochrome icon badge, `V13 / H16 / Gap 12`, `68pt` divider inset.
    - **`.compact`:** `36pt` Circle monochrome icon badge, `V11 / H14 / Gap 11`, `61pt` divider inset.
- **Iconography & Badges (`BroIconBadge`):** Monochrome SF Symbols inside `Circle()` badges everywhere (idle neutral monochrome, `accent` on `accent.opacity(0.12)` for positive/income emphasis, solid `BroColor.accent` fill + `BroColor.onAccent` glyph only when active/selected).
- **Floating `+` FAB (`BroFloatingActionButton` / `BroFloatingActionButtonLabel`):** `48×48pt` (`BroLayoutMetrics.fabSize`) circular `.glassEffect(.regular.tint(BroColor.glassTint(BroColor.accent)).interactive(), in: .circle)` with `BroColor.onAccent` glyph. Use `BroFloatingActionButton` for tap actions and `BroFloatingActionButtonLabel` inside `Menu` labels.
- **Scroll-Minimizing Tab Bar & Inline FAB Coordination (`.broTabBarStyle`, `.broTrackTabBarScroll`, `.broFloatingActionOverlay`):**
  - Apply `.broTabBarStyle(minimizeBehavior: .onScrollDown, collapseState:)` at the `TabView` root to standardize `.tint(BroColor.accent)`, `.tabBarMinimizeBehavior(.onScrollDown)`, `@Environment(\.broTabBarCollapseState)`, and the sole public-API `BroTabBarTapObserver` (`BroTabBarTapGestureRecognizer` on `UITabBarController.tabBar` plus `BroTabBarScrollPanGestureRecognizer` on `UITabBarController.view`, both simultaneous with `cancelsTouchesInView = false` and `delaysTouchesBegan = false`).
  - At runtime (`hasNativeTabBarObserver == true`), `BroTabBarCollapseState` uses Apple's native `UITabBar.hitTest(CGPoint(x: bounds.midX, y: bounds.midY), with: nil) == nil` as the single source of truth via bounded, zero-idle-drain `CADisplayLink` settle sampling (`~0.8s` on active pulse/tap, `~1.5s` on pan `.ended`/`.cancelled`, auto-invalidating when idle). This eliminates upward-scroll FAB desync across 2-tab, 3-tab, and 4-tab bars (LTR and RTL) with zero private APIs.
  - Pass `collapseState: nil` (zero-arg `.broTabBarStyle()`) on shells without floating action buttons.
  - On FAB-bearing screens, attach `.broTrackTabBarScroll()` to SwiftUI scroll views (or forward full inset-aware metrics through `BroScrollDeltaTracker` + `BroTabBarCollapseState` active-owner gating from UIKit scroll views) and place the FAB with `.broFloatingActionOverlay(isVisible:content:)`. When a native observer is active, `setMinimized(_:ownerID:)` delegates to `syncWithNativeTabBar()` while keeping headless unit-test fallback behavior intact when `hasNativeTabBarObserver == false`.
  - Token-backed layout metrics (`BroLayoutMetrics.fabTrailingPadding = 28`, `fabBottomPadding = 16`, `fabMinimizedBottomFloor = 12`, `fabMinimizedTargetOffset = 55`) drive `BroLayoutMetrics.minimizedFabVerticalOffset(safeAreaBottom:)` (derived from `minimizedFabBottomPadding(safeAreaBottom:)`), smoothly animating `.offset(y:)` (`.snappy(duration: BroMotion.standard)`) so the FAB aligns inline with the collapsed bottom-left tab pill while clamping above the bottom screen edge on smaller safe areas.
  - Call `collapseState.expand()` (or `collapseState.syncWithNativeTabBar()`) on tab switches, navigation transitions, search activation, and multi-select entry so the FAB and tab bar stay cleanly synchronized.

---

## 3. KPI Tiles, Progress Indicators & Empty States (`BroSummaryTile`, `ContentUnavailableView`)

- **Summary KPIs (`BroSummaryTile`):** `16pt` continuous rounded tiles with tabular monospaced figures (`BroTypography.metricValue`).
- **Empty States:** Native full-screen `ContentUnavailableView` with `.glassProminent @ 92%` primary CTA and native `.toolbar` across all 3 apps.

---

## 4. Native `.toolbar` Sheets & Picker Trays

- **Sheet Headers:** Native iOS 26 `.toolbar` Liquid Glass (`NavigationStack`, `.navigationBarTitleDisplayMode(.inline)`, `.cancellationAction`, and `.confirmationAction` with `.broConfirmToolbarStyle(enabled:)`).
- **Amount Entry:** Unboxed Hero (`Capsule` currency badge + `38pt` rounded tabular `BroTypography.amountHero`).
- **Bottom Trays:** `50–52pt` header bar with full `44pt` Apple HIG Liquid Glass controls (`46×44pt` per side `< >` field stepper, `44×44pt` close/edit buttons), spacious `40×40pt` 6×7 calendar cells with `42×42pt` vertical `chevron.up` / `chevron.down` month navigation, and `74pt` 3-column tile pickers (`14pt` radius, `32pt` Circle monochrome badges, `10pt` sub-tiles).

---

## 5. Cross-App Parity (`bro-finance`, `bro-scanner`, `bro-watch-ios`)

All 3 native iOS apps share the exact same hero surface contract, `92%` Liquid Glass controls, `BroTableSection` / `BroListDensity` list grammar, Circle monochrome SF Symbols, uppercase section headers, WCAG 2.1 AA status pills, and live 6-preset `BroAppearancePicker`, differentiated by each app's synced `BroDesignDefaults.defaultPreset` (`.evergreen` for `bro-finance`, `.indigo` for `bro-scanner`, `.ocean` for `bro-watch-ios`).
