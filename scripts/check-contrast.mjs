#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTokens, resolveCoreColorRef, resolveNamedRef } from '../src/tokens.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(__dirname, '..');

export function parseHex(hex) {
  if (typeof hex !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(hex)) {
    throw new Error(`Invalid #RRGGBB hex color: ${JSON.stringify(hex)}`);
  }
  const h = hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

export function compositeHex(fgHex, alpha, bgHex) {
  const fg = parseHex(fgHex);
  const bg = parseHex(bgHex);
  const out = fg.map((c, i) => c * alpha + bg[i] * (1 - alpha));
  return (
    '#' +
    out
      .map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export function relativeLuminance(hex) {
  const [r, g, b] = parseHex(hex);
  const linearize = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

export function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function evaluateContrast(tokens) {
  const semantic = tokens.color.semantic;
  const surfaceOpacity = semantic.surface;
  const pillAlpha = {
    light: resolveNamedRef(tokens, surfaceOpacity.statusPillLightOpacity, 'opacity').value,
    dark: resolveNamedRef(tokens, surfaceOpacity.statusPillDarkOpacity, 'opacity').value,
  };
  const glassTintAlpha = resolveNamedRef(tokens, surfaceOpacity.glassTintOpacity, 'opacity').value;

  const whiteHex = resolveCoreColorRef(tokens, 'color.core.neutral.white', 'contrast.white');

  const results = [];
  const failures = [];
  const summaryByPreset = [];

  const checkPair = (preset, mode, label, fg, bg, minRatio, category) => {
    const ratio = contrastRatio(fg, bg);
    const pass = ratio >= minRatio;
    const entry = { preset, mode, label, fg, bg, ratio, minRatio, category, pass };
    results.push(entry);
    if (!pass) {
      failures.push(entry);
    }
    return entry;
  };

  for (const [presetName, presetDef] of Object.entries(tokens.presets)) {
    for (const mode of ['light', 'dark']) {
      const p = {};
      for (const slot of ['accent', 'onAccent', 'heroSurface', 'heroHighlight', 'paper', 'card']) {
        p[slot] = resolveCoreColorRef(tokens, presetDef[mode][slot], `presets.${presetName}.${mode}.${slot}`);
      }

      const st = {};
      for (const key of [
        'statusPositive',
        'statusWarning',
        'statusNegative',
        'statusNeutral',
        'onNegative',
        'heroNegative',
        'chartReserved',
      ]) {
        st[key] = resolveCoreColorRef(tokens, semantic[key][mode], `color.semantic.${key}.${mode}`);
      }

      // 1. Core text & CTA contrast pairs (>= 4.5:1 WCAG 2.1 AA)
      const corePairs = [
        checkPair(presetName, mode, 'onAccent/accent', p.onAccent, p.accent, 4.5, 'core'),
        checkPair(presetName, mode, 'accent/card', p.accent, p.card, 4.5, 'core'),
        checkPair(presetName, mode, 'accent/paper', p.accent, p.paper, 4.5, 'core'),
        checkPair(presetName, mode, 'heroHighlight/heroSurface', p.heroHighlight, p.heroSurface, 4.5, 'core'),
        checkPair(presetName, mode, 'white/heroSurface', whiteHex, p.heroSurface, 4.5, 'core'),
        checkPair(presetName, mode, 'heroNegative/heroSurface', st.heroNegative, p.heroSurface, 4.5, 'core'),
        checkPair(presetName, mode, 'onNegative/statusNegative', st.onNegative, st.statusNegative, 4.5, 'core'),
      ];

      // 2. Composited 0.92 Liquid Glass prominent button & chip pairs (>= 4.5:1)
      for (const bgKey of ['card', 'paper']) {
        const glassAccentBg = compositeHex(p.accent, glassTintAlpha, p[bgKey]);
        checkPair(
          presetName,
          mode,
          `onAccent/glass(${glassTintAlpha})-accent-${bgKey}`,
          p.onAccent,
          glassAccentBg,
          4.5,
          'liquid-glass',
        );

        const glassNegativeBg = compositeHex(st.statusNegative, glassTintAlpha, p[bgKey]);
        checkPair(
          presetName,
          mode,
          `onNegative/glass(${glassTintAlpha})-negative-${bgKey}`,
          st.onNegative,
          glassNegativeBg,
          4.5,
          'liquid-glass',
        );
      }

      // 3. Semantic status colors direct & over composited tinted BroStatusPill fills (>= 4.5:1)
      const alpha = pillAlpha[mode];
      for (const statusKey of ['statusPositive', 'statusWarning', 'statusNegative', 'statusNeutral']) {
        const fg = st[statusKey];
        for (const bgKey of ['card', 'paper']) {
          checkPair(presetName, mode, `${statusKey}/${bgKey}`, fg, p[bgKey], 4.5, 'status-direct');
          const pillBg = compositeHex(fg, alpha, p[bgKey]);
          checkPair(
            presetName,
            mode,
            `${statusKey}/tinted(${alpha})-${bgKey}`,
            fg,
            pillBg,
            4.5,
            'status-pill',
          );
        }
      }

      // 4. Non-text graphical UI components (>= 3.0:1 WCAG 1.4.11)
      for (const bgKey of ['card', 'paper']) {
        checkPair(presetName, mode, `chartReserved/${bgKey}`, st.chartReserved, p[bgKey], 3.0, 'ui-graphic');
      }

      const minCore = Math.min(...corePairs.map((c) => c.ratio));
      summaryByPreset.push({
        preset: presetName,
        mode,
        minCore,
        onAccent: corePairs[0].ratio,
        accentOnPaper: corePairs[2].ratio,
      });
    }
  }

  return {
    checked: results.length,
    passed: results.length - failures.length,
    failed: failures.length,
    results,
    failures,
    summaryByPreset,
  };
}

function main() {
  const { tokens } = loadTokens(DEFAULT_ROOT);
  const report = evaluateContrast(tokens);

  for (const row of report.summaryByPreset) {
    console.log(
      `PASS ${row.preset.padEnd(9)} [${row.mode.padEnd(5)}]: min-core=${row.minCore.toFixed(2)} (onAccent=${row.onAccent.toFixed(2)}, accent/paper=${row.accentOnPaper.toFixed(2)})`,
    );
  }

  if (report.failed > 0) {
    console.error(`\nWCAG 2.1 AA contrast gate FAILED (${report.failed}/${report.checked} pairs failed):`);
    for (const f of report.failures) {
      console.error(
        `  FAIL ${f.preset}.${f.mode}.${f.label} (${f.fg} on ${f.bg}): ${f.ratio.toFixed(2)}:1 < ${f.minRatio.toFixed(1)}:1`,
      );
    }
    process.exitCode = 1;
    return;
  }

  console.log(
    `Total WCAG 2.1 AA pairs verified (core + 0.92 Liquid Glass + tinted status pills + UI graphics): ${report.passed}/${report.checked} PASS`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
