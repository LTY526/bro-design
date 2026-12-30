#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTokens } from '../src/tokens.mjs';
import { renderDistTree } from '../src/render.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(__dirname, '..');

function walkFiles(dir, baseDir = dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, baseDir));
    } else if (entry.isFile()) {
      out.push(path.relative(baseDir, full).split(path.sep).join('/'));
    }
  }
  return out.sort();
}

export function buildDist({ repoRoot = DEFAULT_ROOT, check = false } = {}) {
  const { tokens } = loadTokens(repoRoot);
  const expectedFiles = renderDistTree(repoRoot, tokens);
  const distDir = path.join(repoRoot, 'dist');

  if (check) {
    const diffs = [];
    const existingRelPaths = walkFiles(distDir, repoRoot);
    const existingSet = new Set(existingRelPaths);

    for (const [relPath, expectedBuf] of expectedFiles.entries()) {
      const fullPath = path.join(repoRoot, relPath);
      if (!fs.existsSync(fullPath)) {
        diffs.push(`MISSING: ${relPath}`);
        continue;
      }
      const actualBuf = fs.readFileSync(fullPath);
      if (!actualBuf.equals(expectedBuf)) {
        diffs.push(`MODIFIED: ${relPath}`);
      }
    }

    for (const existingRel of existingSet) {
      if (!expectedFiles.has(existingRel)) {
        diffs.push(`UNEXPECTED: ${existingRel}`);
      }
    }

    if (diffs.length > 0) {
      const err = new Error(
        `dist/ is out of date with tokens.json / swift/ (${diffs.length} difference(s)):\n- ${diffs.join('\n- ')}\nRun \`npm run build\` to regenerate.`,
      );
      err.diffs = diffs;
      throw err;
    }

    return { ok: true, fileCount: expectedFiles.size };
  }

  fs.rmSync(distDir, { recursive: true, force: true });
  for (const [relPath, buf] of expectedFiles.entries()) {
    const fullPath = path.join(repoRoot, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, buf);
  }

  return { ok: true, fileCount: expectedFiles.size };
}

function main() {
  const args = new Set(process.argv.slice(2));
  const check = args.has('--check');
  try {
    const res = buildDist({ check });
    console.log(
      check
        ? `OK: dist/ matches tokens.json and swift/ deterministically (${res.fileCount} files).`
        : `Built dist/ deterministically (${res.fileCount} files).`,
    );
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
