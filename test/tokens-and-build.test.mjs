import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildDist } from '../scripts/build.mjs';
import { renderBroDesignDefaultsSwift, renderBroTokensSwift } from '../src/render.mjs';
import { loadTokens, parseJsonStrict, validateTokens } from '../src/tokens.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('tokens.json validates cleanly against tokens.schema.json', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const { tokens } = loadTokens(REPO_ROOT);
  assert.equal(pkg.version, '0.1.6');
  assert.equal(tokens.version, '0.1.6');
  assert.deepEqual(Object.keys(tokens.presets), [
    'evergreen',
    'ocean',
    'indigo',
    'ember',
    'rose',
    'graphite',
  ]);
  assert.equal(tokens.radius.presetTile, 18);
  assert.equal(tokens.opacity.glassTint, 0.92);
  assert.equal(tokens.opacity.statusPillLight, 0.1);
  assert.equal(tokens.opacity.statusPillDark, 0.14);
  assert.equal(tokens.layout.outerCardPadding, 12);
  assert.equal(tokens.layout.headerHorizontalInset, 6);
  assert.equal(tokens.layout.fabSize, 48);
  assert.equal(tokens.layout.fabTrailingPadding, 28);
  assert.equal(tokens.layout.fabBottomPadding, 16);
  assert.equal(tokens.layout.fabMinimizedBottomFloor, 12);
  assert.equal(tokens.layout.fabMinimizedTargetOffset, 55);
});

test('validateTokens rejects missing or negative FAB layout tokens', () => {
  const { tokens, schema } = loadTokens(REPO_ROOT);

  for (const key of [
    'fabTrailingPadding',
    'fabBottomPadding',
    'fabMinimizedBottomFloor',
    'fabMinimizedTargetOffset',
  ]) {
    const missing = structuredClone(tokens);
    delete missing.layout[key];
    assert.throws(() => validateTokens(missing, schema), new RegExp(`missing required property '${key}'`));

    const negative = structuredClone(tokens);
    negative.layout[key] = -1;
    assert.throws(() => validateTokens(negative, schema), new RegExp(`tokens\\.layout\\.${key}`));
  }
});

test('parseJsonStrict rejects duplicate keys at root and nested levels', () => {
  assert.throws(
    () => parseJsonStrict('{"a": 1, "a": 2}', 'dup-root.json'),
    /duplicate key 'a'/,
  );
  assert.throws(
    () => parseJsonStrict('{"color": {"core": {"neutral": {"white": "#FFFFFF", "white": "#000000"}}}}', 'dup-nested.json'),
    /duplicate key 'color\.core\.neutral\.white'/,
  );
});

test('validateTokens rejects raw hex in semantic colors and presets', () => {
  const { tokens, schema } = loadTokens(REPO_ROOT);

  const badPreset = structuredClone(tokens);
  badPreset.presets.evergreen.light.accent = '#126451';
  assert.throws(() => validateTokens(badPreset, schema), /presets\.evergreen\.light\.accent/);

  const badSemantic = structuredClone(tokens);
  badSemantic.color.semantic.statusNegative.light = '#B91C1C';
  assert.throws(() => validateTokens(badSemantic, schema), /color\.semantic\.statusNegative\.light/);

  const badChart = structuredClone(tokens);
  badChart.color.semantic.chartSeries[1].dark = '#F5B552';
  assert.throws(() => validateTokens(badChart, schema), /color\.semantic\.chartSeries\[1\]\.dark/);
});

test('validateTokens rejects dangling core, radius, and opacity references', () => {
  const { tokens, schema } = loadTokens(REPO_ROOT);

  const danglingColor = structuredClone(tokens);
  danglingColor.presets.ocean.light.accent = 'color.core.ocean.9999';
  assert.throws(() => validateTokens(danglingColor, schema), /unresolved core color reference/);

  const danglingRadius = structuredClone(tokens);
  danglingRadius.radiusRoles.card = 'radius.nonexistent';
  assert.throws(() => validateTokens(danglingRadius, schema), /unresolved reference/);

  const danglingOpacity = structuredClone(tokens);
  danglingOpacity.color.semantic.surface.glassTintOpacity = 'opacity.missing';
  assert.throws(() => validateTokens(danglingOpacity, schema), /unresolved reference/);
});

test('generated BroTokens.swift omits BroDesignDefaults and contains all required tokens', () => {
  const { tokens } = loadTokens(REPO_ROOT);
  const swift = renderBroTokensSwift(tokens);

  assert.ok(!swift.includes('enum BroDesignDefaults'), 'BroTokens.swift must not declare BroDesignDefaults');
  assert.ok(swift.includes('static let presetTile: CGFloat = 18'));
  assert.ok(swift.includes('enum BroMotion'));
  assert.ok(swift.includes('enum BroBorder'));
  assert.ok(swift.includes('enum BroListDensity'));
  assert.ok(swift.includes('struct BroPalette: Sendable'));
  assert.ok(swift.includes('final class BroActivePalette'));
  assert.ok(swift.includes('static let fabSize: CGFloat = 48'));
  assert.ok(swift.includes('static let fabTrailingPadding: CGFloat = 28'));
  assert.ok(swift.includes('static let fabBottomPadding: CGFloat = 16'));
  assert.ok(swift.includes('static let fabMinimizedBottomFloor: CGFloat = 12'));
  assert.ok(swift.includes('static let fabMinimizedTargetOffset: CGFloat = 55'));
  assert.ok(swift.includes('BroPalette.dynamic(light: 0x0E7490, dark: 0x22D3EE)'));

  const defaultsSwift = renderBroDesignDefaultsSwift('ocean');
  assert.ok(defaultsSwift.includes('enum BroDesignDefaults'));
  assert.ok(defaultsSwift.includes('static let defaultPreset: BroPreset = .ocean'));
});

test('canonical swift sources and dist/swift contain zero app-specific symbols and no literal cornerRadius 18', () => {
  const forbidden = ['StyleDebugStore', 'BroFinance', 'BroScanner', 'BroWatch', 'Ledger', 'AppearanceStore'];
  const appearanceSrc = fs.readFileSync(path.join(REPO_ROOT, 'swift/BroAppearance.swift'), 'utf8');
  assert.ok(!appearanceSrc.includes('cornerRadius: 18'), 'BroAppearance.swift must use BroRadius.presetTile');
  assert.ok(appearanceSrc.includes('BroRadius.presetTile'));

  const componentsSrc = fs.readFileSync(path.join(REPO_ROOT, 'swift/BroComponents.swift'), 'utf8');
  assert.ok(
    componentsSrc.includes('headerInset: CGFloat = 0'),
    'BroCardContainer must default headerInset to 0 so card headers align flush with card content',
  );
  assert.ok(
    componentsSrc.includes('BroSectionHeader(title, horizontalInset: headerInset)'),
    'BroCardContainer must pass headerInset to BroSectionHeader instead of double-insetting',
  );
  assert.ok(
    !componentsSrc.includes('minHeight: 38'),
    'BroFilterChipLabel must match native BroFilterChip .regular capsule height instead of forcing minHeight: 38',
  );

  for (const symbol of [
    'static func minimizedFabBottomPadding(safeAreaBottom: CGFloat) -> CGFloat',
    'static func minimizedFabVerticalOffset(safeAreaBottom: CGFloat) -> CGFloat',
    'final class BroTabBarCollapseState',
    'private(set) var hasNativeTabBarObserver: Bool = false',
    'func syncWithNativeTabBar()',
    'func syncFromNativeTabBar(isCollapsed: Bool)',
    'struct BroScrollDeltaTracker: Sendable',
    'final class BroTabBarTapGestureRecognizer: UITapGestureRecognizer',
    'final class BroTabBarScrollPanGestureRecognizer: UIPanGestureRecognizer',
    'CADisplayLink',
    '.hitTest(',
    'struct BroTabBarTapObserver: UIViewControllerRepresentable',
    'func broTabBarStyle(',
    'func broTrackTabBarScroll()',
    'struct BroFloatingActionButtonLabel: View',
    'struct BroFloatingActionButton: View',
    'func broFloatingActionOverlay<FABContent: View>(',
  ]) {
    assert.ok(
      componentsSrc.includes(symbol),
      `swift/BroComponents.swift must export '${symbol}'`,
    );
  }

  const overlayStart = componentsSrc.indexOf('struct BroFloatingActionOverlayModifier');
  const overlayEnd = componentsSrc.indexOf('extension View {', overlayStart);
  assert.ok(overlayStart !== -1 && overlayEnd > overlayStart, 'BroFloatingActionOverlayModifier must exist');
  const overlayBody = componentsSrc.slice(overlayStart, overlayEnd);
  assert.ok(
    !overlayBody.includes('BroTabBarTapObserver'),
    'BroFloatingActionOverlayModifier must never host BroTabBarTapObserver',
  );
  assert.ok(
    overlayBody.includes('.padding(.bottom, BroLayoutMetrics.fabBottomPadding)'),
    'BroFloatingActionOverlayModifier must keep positive fabBottomPadding',
  );
  assert.ok(
    overlayBody.includes('.offset(y: isMinimized ? BroLayoutMetrics.minimizedFabVerticalOffset(safeAreaBottom: safeAreaBottom) : 0)'),
    'BroFloatingActionOverlayModifier must shift vertically with .offset(y:) using minimizedFabVerticalOffset',
  );
  assert.ok(
    !overlayBody.includes('minimizedFabBottomPadding'),
    'BroFloatingActionOverlayModifier must not apply negative minimizedFabBottomPadding directly',
  );

  const tabBarStyleStart = componentsSrc.indexOf('struct BroTabBarStyleModifier');
  const tabBarStyleEnd = componentsSrc.indexOf('private struct BroScrollMetrics', tabBarStyleStart);
  assert.ok(tabBarStyleStart !== -1 && tabBarStyleEnd > tabBarStyleStart, 'BroTabBarStyleModifier must exist');
  const tabBarStyleBody = componentsSrc.slice(tabBarStyleStart, tabBarStyleEnd);
  assert.ok(
    tabBarStyleBody.includes('BroTabBarTapObserver(collapseState: collapseState)'),
    'BroTabBarStyleModifier must be the sole host of BroTabBarTapObserver',
  );

  for (const dir of ['swift', 'dist/swift']) {
    for (const file of fs.readdirSync(path.join(REPO_ROOT, dir))) {
      if (!file.endsWith('.swift')) continue;
      const content = fs.readFileSync(path.join(REPO_ROOT, dir, file), 'utf8');
      for (const word of forbidden) {
        assert.ok(
          !new RegExp(`\\b${word}\\b`).test(content),
          `${dir}/${file} must not reference app-specific symbol '${word}'`,
        );
      }
    }
  }
});

test('buildDist is deterministic and --check catches modified, missing, and unexpected files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bro-design-build-'));
  try {
    for (const rel of ['tokens.json', 'tokens.schema.json', 'THIRD_PARTY_NOTICES.md']) {
      fs.copyFileSync(path.join(REPO_ROOT, rel), path.join(tmpDir, rel));
    }
    fs.cpSync(path.join(REPO_ROOT, 'swift'), path.join(tmpDir, 'swift'), { recursive: true });

    const first = buildDist({ repoRoot: tmpDir, check: false });
    assert.equal(first.ok, true);
    const snapshotA = fs.readFileSync(path.join(tmpDir, 'dist/swift/BroTokens.swift'));

    const second = buildDist({ repoRoot: tmpDir, check: false });
    assert.equal(second.fileCount, first.fileCount);
    const snapshotB = fs.readFileSync(path.join(tmpDir, 'dist/swift/BroTokens.swift'));
    assert.ok(snapshotA.equals(snapshotB), 'Repeated builds must be byte-identical');

    assert.equal(buildDist({ repoRoot: tmpDir, check: true }).ok, true);

    // Modified file caught
    const tokensSwiftPath = path.join(tmpDir, 'dist/swift/BroTokens.swift');
    fs.appendFileSync(tokensSwiftPath, '\n// manual edit\n');
    assert.throws(() => buildDist({ repoRoot: tmpDir, check: true }), /MODIFIED: dist\/swift\/BroTokens\.swift/);

    // Rebuild clean, then test unexpected file
    buildDist({ repoRoot: tmpDir, check: false });
    fs.writeFileSync(path.join(tmpDir, 'dist/swift/Stray.swift'), '// stray\n');
    assert.throws(() => buildDist({ repoRoot: tmpDir, check: true }), /UNEXPECTED: dist\/swift\/Stray\.swift/);

    // Rebuild clean, then test missing file
    buildDist({ repoRoot: tmpDir, check: false });
    fs.unlinkSync(path.join(tmpDir, 'dist/colorsets/ocean/AccentColor.colorset/Contents.json'));
    assert.throws(
      () => buildDist({ repoRoot: tmpDir, check: true }),
      /MISSING: dist\/colorsets\/ocean\/AccentColor\.colorset\/Contents\.json/,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
