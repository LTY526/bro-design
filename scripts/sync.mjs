#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderBroDesignDefaultsSwift } from '../src/render.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SOURCE_REPO = path.resolve(__dirname, '..');
const DEFAULT_SOURCE_URL = 'https://github.com/LTY526/bro-design';
const DEFAULT_INTO = 'src/App/Shared/BroDesign';
const DEFAULT_COLORSET_PATH = 'src/App/Resources/Assets.xcassets/AccentColor.colorset/Contents.json';
const LOCKFILE_NAME = 'bro-design.lock.json';

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function gitText(repoDir, args) {
  return execFileSync('git', args, {
    cwd: repoDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function gitBuffer(repoDir, args) {
  return execFileSync('git', args, {
    cwd: repoDir,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function findAnnotatedTagAtHead(repoDir) {
  const tagsRaw = gitText(repoDir, ['tag', '--points-at', 'HEAD', '--sort=-creatordate']);
  if (!tagsRaw) return null;
  const tags = tagsRaw
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const tag of tags) {
    const objType = gitText(repoDir, ['cat-file', '-t', `refs/tags/${tag}`]);
    if (objType === 'tag') {
      return tag;
    }
  }
  return null;
}

function normalizePosixRel(relPath) {
  return relPath.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
}

function updateReadmeConsumersTable(sourceRepo, { consumerName, preset, tag, commit, syncedAt }) {
  const readmePath = path.join(sourceRepo, 'README.md');
  if (!fs.existsSync(readmePath)) {
    throw new Error(`Cannot record consumer: ${readmePath} does not exist`);
  }
  const content = fs.readFileSync(readmePath, 'utf8');
  const startMarker = '<!-- consumers:start -->';
  const endMarker = '<!-- consumers:end -->';
  const startIdx = content.indexOf(startMarker);
  const endIdx = content.indexOf(endMarker);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error(`README.md is missing ${startMarker} / ${endMarker} markers`);
  }

  const section = content.slice(startIdx + startMarker.length, endIdx);
  const existingLines = section
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|'));

  const headerLines = [
    '| Consumer | Preset | Tag | Commit | Synced |',
    '|---|---|---|---|---|',
  ];

  const rows = new Map();
  for (const line of existingLines.slice(2)) {
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length >= 5 && cells[0] && cells[0] !== '_None yet_') {
      rows.set(cells[0], cells);
    }
  }

  const shortCommit = `\`${commit.slice(0, 7)}\``;
  const tagCell = tag ? `\`${tag}\`` : '`untagged`';
  const dateCell = syncedAt.slice(0, 10);
  rows.set(`\`${consumerName}\``, [`\`${consumerName}\``, `\`${preset}\``, tagCell, shortCommit, dateCell]);

  const sortedRows = [...rows.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, cells]) => `| ${cells.join(' | ')} |`);

  const newSection = `\n${headerLines.join('\n')}\n${sortedRows.join('\n')}\n`;
  const updated = content.slice(0, startIdx + startMarker.length) + newSection + content.slice(endIdx);
  fs.writeFileSync(readmePath, updated, 'utf8');
}

export function syncConsumer({
  consumerDir,
  preset = null,
  into = null,
  colorsetPath = null,
  allowUntagged = false,
  recordConsumer = false,
  sourceRepo = DEFAULT_SOURCE_REPO,
  consumerName = null,
  now = () => new Date().toISOString(),
} = {}) {
  if (!consumerDir) {
    throw new Error('Consumer directory is required');
  }

  const absConsumer = path.resolve(consumerDir);
  const absSource = path.resolve(sourceRepo);
  if (!fs.existsSync(absConsumer)) {
    throw new Error(`Consumer directory does not exist: ${absConsumer}`);
  }

  const lockPath = path.join(absConsumer, LOCKFILE_NAME);
  let oldLock = null;
  if (fs.existsSync(lockPath)) {
    oldLock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  }

  const resolvedPreset = preset ?? oldLock?.preset ?? null;
  if (!resolvedPreset) {
    throw new Error('Missing --preset <name> (and no existing bro-design.lock.json to infer it from)');
  }

  const resolvedInto = normalizePosixRel(into ?? oldLock?.into ?? DEFAULT_INTO);
  const resolvedColorsetPath = normalizePosixRel(
    colorsetPath ?? oldLock?.colorsetPath ?? DEFAULT_COLORSET_PATH,
  );
  const resolvedConsumerName = consumerName ?? path.basename(absConsumer);

  const commit = gitText(absSource, ['rev-parse', 'HEAD']);
  const annotatedTag = findAnnotatedTagAtHead(absSource);
  if (!annotatedTag && !allowUntagged) {
    throw new Error(
      `Refusing to sync from untagged HEAD (${commit.slice(0, 7)}). Create an annotated git tag on HEAD or pass --allow-untagged.`,
    );
  }
  const tag = annotatedTag ?? null;

  // Validate preset against committed tokens.json (never dirty working tree)
  const committedTokensRaw = gitBuffer(absSource, ['show', `${commit}:tokens.json`]).toString('utf8');
  const committedTokens = JSON.parse(committedTokensRaw);
  const validPresets = Object.keys(committedTokens.presets ?? {});
  if (!validPresets.includes(resolvedPreset)) {
    throw new Error(
      `Unknown preset '${resolvedPreset}'. Valid committed presets: ${validPresets.join(', ')}`,
    );
  }

  // Collect committed bytes under dist/swift/ via git ls-tree + git show
  const swiftTreeRaw = gitText(absSource, ['ls-tree', '-r', '--name-only', commit, 'dist/swift']);
  if (!swiftTreeRaw) {
    throw new Error(`No committed files found under dist/swift at ${commit.slice(0, 7)}`);
  }
  const committedSwiftPaths = swiftTreeRaw
    .split(/\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .sort();

  const expectedFiles = new Map();

  for (const gitPath of committedSwiftPaths) {
    const relInSwift = gitPath.slice('dist/swift/'.length);
    const targetRel = normalizePosixRel(path.posix.join(resolvedInto, relInSwift));
    const buf = gitBuffer(absSource, ['show', `${commit}:${gitPath}`]);
    expectedFiles.set(targetRel, buf);
  }

  // Emit consumer-specific BroDesignDefaults.swift matched to --preset
  const defaultsRel = normalizePosixRel(path.posix.join(resolvedInto, 'BroDesignDefaults.swift'));
  expectedFiles.set(defaultsRel, Buffer.from(renderBroDesignDefaultsSwift(resolvedPreset), 'utf8'));

  // Committed AccentColor.colorset/Contents.json for --preset
  const colorsetGitPath = `dist/colorsets/${resolvedPreset}/AccentColor.colorset/Contents.json`;
  const colorsetBuf = gitBuffer(absSource, ['show', `${commit}:${colorsetGitPath}`]);
  expectedFiles.set(resolvedColorsetPath, colorsetBuf);

  // Build deterministic sorted hash map
  const expectedHashes = {};
  for (const rel of [...expectedFiles.keys()].sort()) {
    expectedHashes[rel] = sha256(expectedFiles.get(rel));
  }

  // Check for hand-edited files and stale files from previous lockfile
  const warnings = [];
  const removedFiles = [];
  const oldFiles = oldLock?.files ?? {};

  for (const [oldRel, oldHash] of Object.entries(oldFiles)) {
    const fullOld = path.join(absConsumer, oldRel);
    if (!expectedFiles.has(oldRel)) {
      if (fs.existsSync(fullOld)) {
        const currentHash = sha256(fs.readFileSync(fullOld));
        if (currentHash !== oldHash) {
          warnings.push(`Removing locally modified obsolete synced file: ${oldRel}`);
        }
      }
      removedFiles.push(oldRel);
    } else if (fs.existsSync(fullOld)) {
      const currentHash = sha256(fs.readFileSync(fullOld));
      if (currentHash !== oldHash) {
        warnings.push(`Overwriting locally modified synced file: ${oldRel}`);
      }
    }
  }

  // Check if consumer is already completely current (0 diff, preserve syncedAt)
  const isCurrent = (() => {
    if (!oldLock) return false;
    if (
      oldLock.tag !== tag ||
      oldLock.commit !== commit ||
      oldLock.preset !== resolvedPreset ||
      (oldLock.into ?? DEFAULT_INTO) !== resolvedInto ||
      (oldLock.colorsetPath ?? DEFAULT_COLORSET_PATH) !== resolvedColorsetPath
    ) {
      return false;
    }
    const oldKeys = Object.keys(oldFiles).sort();
    const newKeys = Object.keys(expectedHashes).sort();
    if (oldKeys.length !== newKeys.length) return false;
    for (let i = 0; i < newKeys.length; i++) {
      if (oldKeys[i] !== newKeys[i]) return false;
      const rel = newKeys[i];
      if (oldFiles[rel] !== expectedHashes[rel]) return false;
      const fullPath = path.join(absConsumer, rel);
      if (!fs.existsSync(fullPath)) return false;
      const diskHash = sha256(fs.readFileSync(fullPath));
      if (diskHash !== expectedHashes[rel]) return false;
    }
    return true;
  })();

  if (isCurrent) {
    if (recordConsumer) {
      updateReadmeConsumersTable(absSource, {
        consumerName: resolvedConsumerName,
        preset: resolvedPreset,
        tag,
        commit,
        syncedAt: oldLock.syncedAt,
      });
    }
    return {
      status: 'current',
      consumerName: resolvedConsumerName,
      tag,
      commit,
      preset: resolvedPreset,
      fileCount: expectedFiles.size,
      warnings,
      removedFiles: [],
      lockPath,
      recordedConsumer: recordConsumer,
    };
  }

  // Write all expected files
  for (const [rel, buf] of expectedFiles.entries()) {
    const dest = path.join(absConsumer, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
  }

  // Delete stale files tracked in previous lockfile
  for (const staleRel of removedFiles) {
    const staleFull = path.join(absConsumer, staleRel);
    if (fs.existsSync(staleFull)) {
      fs.unlinkSync(staleFull);
    }
  }

  const syncedAt = now();
  const newLock = {
    source: DEFAULT_SOURCE_URL,
    tag,
    commit,
    preset: resolvedPreset,
    into: resolvedInto,
    colorsetPath: resolvedColorsetPath,
    syncedAt,
    files: expectedHashes,
  };
  fs.writeFileSync(lockPath, `${JSON.stringify(newLock, null, 2)}\n`, 'utf8');

  if (recordConsumer) {
    updateReadmeConsumersTable(absSource, {
      consumerName: resolvedConsumerName,
      preset: resolvedPreset,
      tag,
      commit,
      syncedAt,
    });
  }

  return {
    status: 'synced',
    consumerName: resolvedConsumerName,
    tag,
    commit,
    preset: resolvedPreset,
    fileCount: expectedFiles.size,
    warnings,
    removedFiles,
    lockPath,
    lock: newLock,
    recordedConsumer: recordConsumer,
  };
}

function parseArgs(argv) {
  const opts = {
    consumerDir: null,
    preset: null,
    into: null,
    colorsetPath: null,
    allowUntagged: false,
    recordConsumer: false,
    sourceRepo: DEFAULT_SOURCE_REPO,
    consumerName: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--preset') {
      opts.preset = argv[++i];
    } else if (arg === '--into') {
      opts.into = argv[++i];
    } else if (arg === '--colorset-path') {
      opts.colorsetPath = argv[++i];
    } else if (arg === '--source-repo') {
      opts.sourceRepo = argv[++i];
    } else if (arg === '--consumer-name') {
      opts.consumerName = argv[++i];
    } else if (arg === '--allow-untagged') {
      opts.allowUntagged = true;
    } else if (arg === '--record-consumer') {
      opts.recordConsumer = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (!arg.startsWith('-') && !opts.consumerDir) {
      opts.consumerDir = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help || !opts.consumerDir) {
      console.log(
        'Usage: node scripts/sync.mjs <consumer-dir> [--preset <name>] [--into <rel-dir>] [--colorset-path <rel-path>] [--allow-untagged] [--record-consumer]',
      );
      process.exitCode = opts.help ? 0 : 1;
      return;
    }

    const res = syncConsumer(opts);
    for (const warning of res.warnings) {
      console.error(`WARNING: ${warning}`);
    }
    const refLabel = res.tag ?? `untagged@${res.commit.slice(0, 7)}`;
    if (res.status === 'current') {
      console.log(`current (${res.consumerName} @ ${refLabel}, preset=${res.preset}, ${res.fileCount} files)`);
    } else {
      console.log(
        `synced ${res.fileCount} file(s) to ${res.consumerName} @ ${refLabel} (preset=${res.preset}, removed=${res.removedFiles.length})`,
      );
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
