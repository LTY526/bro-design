# bro-design

Canonical single source of truth for iOS 26 / Swift 6 design tokens, SwiftUI primitives, automated WCAG 2.1 AA contrast enforcement, Swift UI drift auditing, and tagged vendored copy-sync across the Bro Apps suite (`bro-finance`, `bro-scanner`, `bro-watch-ios`).

Zero third-party Swift or npm runtime dependencies (pure Node 22 built-ins).

## Repository Layout

- `tokens.json` & `tokens.schema.json` — Two-tier color tokens (`color.core` → `color.semantic` & 6 WCAG 2.1 AA `presets`), spacing, radii + roles, typography, layout metrics (`BroLayoutMetrics` `12/6/10`, `BroListDensity` `.roomy` & `.compact`, `48pt` FAB, `44pt` HIG tray controls), borders, opacities (`0.10`/`0.14` tinted pills, `0.92` Liquid Glass tint), and motion.
- `swift/` — Canonical app-agnostic SwiftUI primitives (`BroTheme.swift`, `BroButtonStyle.swift`, `BroComponents.swift`, `BroAppearance.swift`).
- `dist/` — Deterministically generated Swift tokens (`dist/swift/BroTokens.swift`), bannered Swift primitives + `THIRD_PARTY_NOTICES.md`, and per-preset `AccentColor.colorset/Contents.json` (`dist/colorsets/<preset>/`).
- `scripts/` — Zero-dependency Node 22 tooling:
  - `scripts/build.mjs` (`npm run build` / `npm run check`) — Validates `tokens.json` and regenerates/verifies `dist/`.
  - `scripts/check-contrast.mjs` (`npm run contrast`) — Verifies WCAG 2.1 AA contrast across all 6 presets, `0.92` Liquid Glass fills, tinted `BroStatusPill` fills, and non-text graphics.
  - `scripts/audit-drift.mjs` (`npm run audit`) — Read-only Swift drift scanner catching hardcoded corner radii, literal fixed font sizes, raw color constructors, `.primary.opacity(...)`, scoped SwiftUI system hues, and legacy symbols.
  - `scripts/sync.mjs` (`npm run sync`) — Tagged copy-sync CLI copying committed `git show` bytes into consumer apps, generating per-consumer `BroDesignDefaults.swift`, updating `AccentColor.colorset`, and maintaining repo-root `bro-design.lock.json`.
  - `scripts/typecheck-swift.sh` (`npm run typecheck:swift`) — Standalone Swift 6 strict-concurrency typecheck against the iOS 26 simulator SDK.
- `docs/` — Visual component catalog ([component-catalog.md](docs/component-catalog.md)), UI specimen poster ([bro-design-components-poster.png](docs/bro-design-components-poster.png)), and 16-screen reference sheet ([bro-design-system-sheet.png](docs/bro-design-system-sheet.png)).
- `THIRD_PARTY_NOTICES.md` & `SweetUI-LICENSE.txt` — MIT license attribution for `mangobyte-dev/sweetui`-derived primitives.

## Commands

```bash
npm run build            # Regenerate dist/ from tokens.json + swift/
npm run check            # Verify committed dist/ matches tokens.json + swift/
npm run contrast         # Run WCAG 2.1 AA contrast gate (348 pairs)
npm test                 # Run Node 22 built-in test suite
npm run typecheck:swift  # Typecheck dist/swift/*.swift under Swift 6 strict concurrency
```

### Syncing a Consumer App

```bash
# Sync from an annotated release tag on bro-design HEAD
node scripts/sync.mjs /path/to/consumer --preset evergreen

# Re-sync an already locked consumer (infers --preset from bro-design.lock.json; prints `current` with 0 diff when unchanged)
node scripts/sync.mjs /path/to/consumer

# Pre-release dry-run from an untagged commit (writes "tag": null)
node scripts/sync.mjs /path/to/consumer --preset evergreen --allow-untagged

# Opt-in: update the Consumers table in bro-design/README.md
node scripts/sync.mjs /path/to/consumer --record-consumer
```

### Auditing Consumer Drift

```bash
node scripts/audit-drift.mjs /path/to/consumer --config bro-design-audit.json
```

## Consumers

<!-- consumers:start -->
| Consumer | Preset | Tag | Commit | Synced |
|---|---|---|---|---|
| `bro-finance` | `evergreen` | `v0.1.6` | `84ba765` | 2026-12-31 |
| `bro-scanner` | `indigo` | `v0.1.6` | `84ba765` | 2026-12-31 |
| `bro-watch-ios` | `ocean` | `v0.1.6` | `84ba765` | 2026-12-31 |
<!-- consumers:end -->
