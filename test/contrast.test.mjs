import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { contrastRatio, evaluateContrast } from '../scripts/check-contrast.mjs';
import { loadTokens } from '../src/tokens.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('canonical tokens.json passes >= 230 WCAG 2.1 AA pairs with zero failures', () => {
  const { tokens } = loadTokens(REPO_ROOT);
  const report = evaluateContrast(tokens);

  assert.ok(report.checked >= 230, `Expected >= 230 contrast pairs, checked ${report.checked}`);
  assert.equal(report.failed, 0, `Unexpected contrast failures: ${JSON.stringify(report.failures)}`);
  assert.equal(report.passed, report.checked);
});

test('contrast gate catches legacy Ocean Light #0891B2 failure', () => {
  const { tokens } = loadTokens(REPO_ROOT);
  const mutated = structuredClone(tokens);
  mutated.color.core.ocean['700'] = '#0891B2';

  const report = evaluateContrast(mutated);
  assert.ok(report.failed > 0, 'Expected legacy #0891B2 to fail WCAG 2.1 AA');
  assert.ok(
    report.failures.some((f) => f.preset === 'ocean' && f.mode === 'light' && f.label === 'onAccent/accent'),
    'Expected ocean.light.onAccent/accent failure',
  );
  assert.ok(contrastRatio('#FFFFFF', '#0891B2') < 4.5);
});

test('contrast gate catches Light #DC2626 failure on paper and tinted status-pill failure', () => {
  const { tokens } = loadTokens(REPO_ROOT);

  // Legacy candidate #DC2626 fails on evergreen.light.paper (#F5F6F2) at ~4.45:1
  const badRed = structuredClone(tokens);
  badRed.color.core.status.red700 = '#DC2626';
  const redReport = evaluateContrast(badRed);
  assert.ok(
    redReport.failures.some(
      (f) => f.preset === 'evergreen' && f.mode === 'light' && f.label === 'statusNegative/paper',
    ),
    'Expected #DC2626 to fail on evergreen.light.paper',
  );

  // Tinted status pill check: #15803D passes directly on white (5.02:1) but fails on 10% tinted pill (~4.38:1)
  const badPillGreen = structuredClone(tokens);
  badPillGreen.color.core.status.green700 = '#15803D';
  const pillReport = evaluateContrast(badPillGreen);
  assert.ok(
    pillReport.failures.some((f) => f.category === 'status-pill' && f.label.includes('statusPositive')),
    'Expected composited tinted status pill check to catch #15803D',
  );
});

test('contrast gate catches composited 0.92 Liquid Glass tint failure', () => {
  const { tokens } = loadTokens(REPO_ROOT);
  const badGlass = structuredClone(tokens);
  // Lowering glassTint alpha to 0.70 washes out ocean.light accent on white card below 4.5:1
  badGlass.opacity.glassTint = 0.7;

  const report = evaluateContrast(badGlass);
  assert.ok(
    report.failures.some((f) => f.category === 'liquid-glass' && f.preset === 'ocean' && f.mode === 'light'),
    'Expected 0.70 Liquid Glass composite to fail AA on ocean.light',
  );
});
