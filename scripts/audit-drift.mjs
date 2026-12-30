#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_EXCLUDES = [
  '**/BroDesign/**',
  'BroDesign/**',
  '**/.build/**',
  '**/.git/**',
  '**/DerivedData/**',
];

const SYSTEM_HUE_NAMES = 'green|red|orange|yellow|blue|mint|teal|indigo|purple|pink';
const VIEW_STYLING_MODIFIERS =
  'foregroundStyle|foregroundColor|tint|background|fill|stroke|strokeBorder|accentColor|badge';

/**
 * Strips Swift line comments, nested block comments, and string literal interiors
 * while preserving exact line count and character offsets so line numbers stay exact.
 */
export function stripSwiftCommentsAndStrings(source) {
  let out = '';
  let i = 0;
  const len = source.length;
  let blockDepth = 0;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (blockDepth > 0) {
      if (ch === '/' && next === '*') {
        blockDepth++;
        out += '  ';
        i += 2;
      } else if (ch === '*' && next === '/') {
        blockDepth--;
        out += '  ';
        i += 2;
      } else {
        out += ch === '\n' ? '\n' : ' ';
        i++;
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      out += '  ';
      i += 2;
      while (i < len && source[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      blockDepth = 1;
      out += '  ';
      i += 2;
      continue;
    }

    // Multi-line string literal """..."""
    if (ch === '"' && next === '"' && source[i + 2] === '"') {
      out += '"""';
      i += 3;
      while (i < len) {
        if (source[i] === '"' && source[i + 1] === '"' && source[i + 2] === '"') {
          out += '"""';
          i += 3;
          break;
        }
        out += source[i] === '\n' ? '\n' : ' ';
        i++;
      }
      continue;
    }

    // Single-line string literal "..."
    if (ch === '"') {
      out += '"';
      i++;
      while (i < len) {
        if (source[i] === '\\' && i + 1 < len) {
          out += source[i + 1] === '\n' ? ' \n' : '  ';
          i += 2;
          continue;
        }
        if (source[i] === '"') {
          out += '"';
          i++;
          break;
        }
        out += source[i] === '\n' ? '\n' : ' ';
        i++;
      }
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

function globToRegExp(pattern) {
  const normalized = pattern.split(path.sep).join('/');
  let re = '^';
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if (ch === '*' && normalized[i + 1] === '*') {
      if (normalized[i + 2] === '/') {
        re += '(?:.*/)?';
        i += 3;
      } else {
        re += '.*';
        i += 2;
      }
    } else if (ch === '*') {
      re += '[^/]*';
      i++;
    } else if ('\\.^$+{}[]()|?'.includes(ch)) {
      re += `\\${ch}`;
      i++;
    } else {
      re += ch;
      i++;
    }
  }
  re += '$';
  return new RegExp(re);
}

function matchesAnyPattern(relPath, patterns = []) {
  const normalized = relPath.split(path.sep).join('/');
  for (const pat of patterns) {
    if (!pat) continue;
    const cleanPat = pat.split(path.sep).join('/');
    if (normalized === cleanPat || normalized.endsWith(`/${cleanPat}`)) {
      return true;
    }
    if (cleanPat.includes('*') && globToRegExp(cleanPat).test(normalized)) {
      return true;
    }
  }
  return false;
}

function lineNumberAtOffset(text, offset) {
  let line = 1;
  for (let i = 0; i < offset; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

/**
 * Extracts balanced parenthesized argument slices for calls matching `callStartRegex`
 * (whose match ends right after the opening `(`).
 */
function findBalancedCalls(text, callStartRegex) {
  const calls = [];
  const re = new RegExp(callStartRegex.source, callStartRegex.flags.includes('g') ? callStartRegex.flags : `${callStartRegex.flags}g`);
  let match;
  while ((match = re.exec(text)) !== null) {
    const openIdx = match.index + match[0].length - 1;
    let depth = 1;
    let i = openIdx + 1;
    while (i < text.length && depth > 0) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')') depth--;
      i++;
    }
    if (depth === 0) {
      calls.push({
        start: match.index,
        argsStart: openIdx + 1,
        argsEnd: i - 1,
        args: text.slice(openIdx + 1, i - 1),
      });
    }
  }
  return calls;
}

export function auditSwiftSource(source, relPath, { ruleAllowlist = {} } = {}) {
  const stripped = stripSwiftCommentsAndStrings(source);
  const rawLines = source.split(/\r?\n/);
  const strippedLines = stripped.split(/\r?\n/);
  const violations = [];
  const seen = new Set();

  const isRuleAllowed = (rule) => matchesAnyPattern(relPath, ruleAllowlist[rule] ?? []);

  const addViolation = (rule, line, message) => {
    if (isRuleAllowed(rule)) return;
    const key = `${rule}:${line}:${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    violations.push({
      file: relPath,
      line,
      rule,
      message,
      snippet: (rawLines[line - 1] ?? '').trim(),
    });
  };

  // Rule 1: Hardcoded numeric corner radii
  const radiusPatterns = [
    { re: /\bcornerRadius\s*:\s*[0-9]+(?:\.[0-9]+)?\b/g, msg: 'Hardcoded numeric cornerRadius (use BroRadius.*)' },
    { re: /\.cornerRadius\s*\(\s*[0-9]+(?:\.[0-9]+)?\s*\)/g, msg: 'Hardcoded .cornerRadius(<number>) (use BroRadius.*)' },
    {
      re: /\b(?:topLeadingRadius|bottomLeadingRadius|bottomTrailingRadius|topTrailingRadius)\s*:\s*[0-9]+(?:\.[0-9]+)?\b/g,
      msg: 'Hardcoded numeric corner radius in UnevenRoundedRectangle / RectangleCornerRadii (use BroRadius.*)',
    },
  ];
  for (let idx = 0; idx < strippedLines.length; idx++) {
    const lineText = strippedLines[idx];
    for (const { re, msg } of radiusPatterns) {
      re.lastIndex = 0;
      if (re.test(lineText)) {
        addViolation('corner-radius', idx + 1, msg);
      }
    }
  }
  // Also catch positional numeric args in UnevenRoundedRectangle(...) / RectangleCornerRadii(...)
  for (const call of findBalancedCalls(stripped, /\b(?:UnevenRoundedRectangle|RectangleCornerRadii)\s*\(/g)) {
    const numericArg = call.args.match(/(?:^|[:,]\s*)[0-9]+(?:\.[0-9]+)?\b/);
    if (numericArg) {
      const line = lineNumberAtOffset(stripped, call.argsStart + numericArg.index);
      addViolation(
        'corner-radius',
        line,
        'Hardcoded numeric corner radius in UnevenRoundedRectangle / RectangleCornerRadii (use BroRadius.*)',
      );
    }
  }

  // Rule 2: Literal fixed font sizes (.font(.system(size: <number>)))
  // Explicitly allows variable expressions like .font(.system(size: styleDebug.heroSize)).
  const literalFontRe = /\.font\s*\(\s*\.system\s*\(\s*size\s*:\s*[0-9]+(?:\.[0-9]+)?\b/g;
  for (let idx = 0; idx < strippedLines.length; idx++) {
    literalFontRe.lastIndex = 0;
    if (literalFontRe.test(strippedLines[idx])) {
      addViolation(
        'literal-font-size',
        idx + 1,
        'Hardcoded literal .font(.system(size: <number>)) (use Dynamic Type or BroTypography.*)',
      );
    }
  }

  // Rule 3: Raw Color / UIColor constructors
  const rawColorPatterns = [
    /\bColor\s*\(\s*(?:\.(?:sRGB|sRGBLinear|displayP3)\s*,\s*)?red\s*:/g,
    /\bColor\s*\(\s*hue\s*:/g,
    /\bColor\s*\(\s*(?:\.(?:sRGB|sRGBLinear|displayP3)\s*,\s*)?white\s*:/g,
    /\bUIColor\s*\(\s*(?:red|white|hue|displayP3Red)\s*:/g,
  ];
  for (let idx = 0; idx < strippedLines.length; idx++) {
    const lineText = strippedLines[idx];
    for (const re of rawColorPatterns) {
      re.lastIndex = 0;
      if (re.test(lineText)) {
        addViolation('raw-color', idx + 1, 'Raw Color/UIColor constructor outside allowlist (use BroColor.*)');
      }
    }
  }

  // Rule 4: Raw .primary.opacity(...) outside BroDesign/
  const primaryOpacityRe = /(?:Color)?\.primary\.opacity\s*\(/g;
  for (let idx = 0; idx < strippedLines.length; idx++) {
    primaryOpacityRe.lastIndex = 0;
    if (primaryOpacityRe.test(strippedLines[idx])) {
      addViolation(
        'primary-opacity',
        idx + 1,
        'Raw .primary.opacity(...) outside BroDesign/ (use BroColor.border / borderStrong / surfaceSubtle)',
      );
    }
  }

  // Rule 5: Scoped SwiftUI system status hues in view styling
  // Explicitly exempts `role: .destructive` and non-styling enum references like `BroPreset.indigo`.
  const explicitColorHueRe = new RegExp(`\\bColor\\.(${SYSTEM_HUE_NAMES})\\b`, 'g');
  const namedColorArgRe = new RegExp(
    `\\b(?:color|tint|fill|stroke|foreground|background|borderColor|accentColor|filledForeground)\\s*:\\s*(?:[^,\\n)]*\\?\\s*)?(?<!\\w)\\.(${SYSTEM_HUE_NAMES})\\b`,
    'g',
  );
  const typedColorBindingRe = new RegExp(
    `(?::\\s*Color\\s*=\\s*|->\\s*Color\\s*\\{\\s*(?:return\\s+)?)(?:[^\\n]*\\?\\s*)?(?<!\\w)\\.(${SYSTEM_HUE_NAMES})\\b`,
    'g',
  );
  const hueTokenRe = new RegExp(`(?<![\\w.])\\.(${SYSTEM_HUE_NAMES})\\b`, 'g');

  for (let idx = 0; idx < strippedLines.length; idx++) {
    const lineText = strippedLines[idx];
    for (const re of [explicitColorHueRe, namedColorArgRe, typedColorBindingRe]) {
      re.lastIndex = 0;
      const m = re.exec(lineText);
      if (m) {
        addViolation(
          'system-status-hue',
          idx + 1,
          `Hardcoded SwiftUI system hue '.${m[1]}' in view styling (use BroColor.*)`,
        );
      }
    }
  }

  // Multi-line view styling modifiers: .foregroundStyle(...), .tint(...), .fill(...), etc.
  const stylingModStartRe = new RegExp(`\\.(?:${VIEW_STYLING_MODIFIERS})\\s*\\(`, 'g');
  for (const call of findBalancedCalls(stripped, stylingModStartRe)) {
    hueTokenRe.lastIndex = 0;
    let m;
    while ((m = hueTokenRe.exec(call.args)) !== null) {
      // Exclude explicit BroPreset.<hue> or case .<hue>
      const before = call.args.slice(Math.max(0, m.index - 24), m.index);
      if (/\b(?:BroPreset|ThemePreset|case)\s*$/.test(before)) {
        continue;
      }
      const line = lineNumberAtOffset(stripped, call.argsStart + m.index);
      addViolation(
        'system-status-hue',
        line,
        `Hardcoded SwiftUI system hue '.${m[1]}' in view styling modifier (use BroColor.*)`,
      );
    }
  }

  // Rule 6: Legacy app-prefixed color symbols and retired theme/component names
  const legacyPatterns = [
    {
      re: /\b(?:finance|scan|watch)(?:Accent|OnAccent|Card|Paper|Hero|HeroSurface|HeroHighlight|Highlight|Border|Surface|Positive|Negative|Warning|Neutral|Text|Background)[A-Za-z0-9_]*\b/g,
      msg: 'Legacy app-prefixed color symbol (use BroColor.*)',
    },
    {
      re: /\.(?:finance|scan|watch)(?:Accent|OnAccent|Card|Paper|Hero|HeroSurface|HeroHighlight|Highlight|Border|Surface|Positive|Negative|Warning|Neutral|Text|Background)[A-Za-z0-9_]*\b/g,
      msg: 'Legacy app-prefixed color symbol (use BroColor.*)',
    },
    {
      re: /\b(?:RegistryTheme|RegistryButtonStyle|EditorialSheetHeader|EditorialLayoutMetrics|EditorialEmptyStateCard|EditorialFilterChip)\b/g,
      msg: 'Legacy retired UI primitive (use BroDesign equivalent)',
    },
    {
      re: /\.(?:registryTheme|registrySurface)\b/g,
      msg: 'Legacy retired theme modifier (use .broTheme / .broSurface)',
    },
  ];
  for (let idx = 0; idx < strippedLines.length; idx++) {
    const lineText = strippedLines[idx];
    for (const { re, msg } of legacyPatterns) {
      re.lastIndex = 0;
      if (re.test(lineText)) {
        addViolation('legacy-symbols', idx + 1, msg);
      }
    }
  }

  violations.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
  return violations;
}

function walkSwiftFiles(rootDir, currentDir = rootDir, out = []) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === '.build' || entry.name === 'DerivedData' || entry.name === 'node_modules') {
      continue;
    }
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      walkSwiftFiles(rootDir, full, out);
    } else if (entry.isFile() && entry.name.endsWith('.swift')) {
      out.push(path.relative(rootDir, full).split(path.sep).join('/'));
    }
  }
  return out;
}

function resolveConfigFile(targetDir, configFlag) {
  if (configFlag) {
    const fromCwd = path.resolve(configFlag);
    if (fs.existsSync(fromCwd)) return fromCwd;
    const fromTarget = path.resolve(targetDir, configFlag);
    if (fs.existsSync(fromTarget)) return fromTarget;
    throw new Error(`Audit config not found: ${configFlag} (checked ${fromCwd} and ${fromTarget})`);
  }
  const defaultConfig = path.join(targetDir, 'bro-design-audit.json');
  return fs.existsSync(defaultConfig) ? defaultConfig : null;
}

export function auditDirectory({ targetDir, configPath = null, config = null } = {}) {
  if (!targetDir) {
    throw new Error('Target directory is required');
  }
  const absTarget = path.resolve(targetDir);
  if (!fs.existsSync(absTarget)) {
    throw new Error(`Target directory does not exist: ${absTarget}`);
  }

  let loadedConfig = config ?? {};
  const resolvedConfigPath = config ? null : resolveConfigFile(absTarget, configPath);
  if (resolvedConfigPath) {
    loadedConfig = JSON.parse(fs.readFileSync(resolvedConfigPath, 'utf8'));
  }

  const excludes = [...DEFAULT_EXCLUDES, ...(loadedConfig.exclude ?? [])];
  const allowlist = loadedConfig.allowlist ?? [];
  const ruleAllowlist = loadedConfig.ruleAllowlist ?? {};
  const scanRoots = Array.isArray(loadedConfig.scanPaths) && loadedConfig.scanPaths.length > 0
    ? loadedConfig.scanPaths
    : null;

  const allSwiftFiles = walkSwiftFiles(absTarget).sort();
  const scannedFiles = [];
  const violations = [];

  for (const relPath of allSwiftFiles) {
    if (scanRoots && !scanRoots.some((prefix) => relPath === prefix || relPath.startsWith(`${prefix.replace(/\/$/, '')}/`))) {
      continue;
    }
    if (matchesAnyPattern(relPath, excludes)) {
      continue;
    }
    if (matchesAnyPattern(relPath, allowlist)) {
      continue;
    }
    scannedFiles.push(relPath);
    const source = fs.readFileSync(path.join(absTarget, relPath), 'utf8');
    violations.push(...auditSwiftSource(source, relPath, { ruleAllowlist }));
  }

  return {
    targetDir: absTarget,
    configPath: resolvedConfigPath,
    scannedFileCount: scannedFiles.length,
    violations,
  };
}

function parseArgs(argv) {
  const opts = { targetDir: null, configPath: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--config' || arg === '-c') {
      opts.configPath = argv[++i];
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (!arg.startsWith('-') && !opts.targetDir) {
      opts.targetDir = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help || !opts.targetDir) {
      console.log('Usage: node scripts/audit-drift.mjs <consumer-dir> [--config bro-design-audit.json] [--json]');
      process.exitCode = opts.help ? 0 : 1;
      return;
    }

    const report = auditDirectory(opts);
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else if (report.violations.length === 0) {
      console.log(`PASS: 0 drift violations across ${report.scannedFileCount} Swift file(s) in ${report.targetDir}`);
    } else {
      console.error(
        `FAIL: ${report.violations.length} drift violation(s) across ${report.scannedFileCount} Swift file(s):`,
      );
      for (const v of report.violations) {
        console.error(`  ${v.file}:${v.line} [${v.rule}] ${v.message}`);
        if (v.snippet) {
          console.error(`    ${v.snippet}`);
        }
      }
    }

    if (report.violations.length > 0) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
