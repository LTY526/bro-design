import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { syncConsumer } from '../scripts/sync.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test User',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test User',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim();
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function createTempSourceRepo() {
  const srcRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'bro-design-src-'));
  for (const item of [
    'tokens.json',
    'tokens.schema.json',
    'THIRD_PARTY_NOTICES.md',
    'SweetUI-LICENSE.txt',
    'README.md',
    'swift',
    'dist',
  ]) {
    fs.cpSync(path.join(REPO_ROOT, item), path.join(srcRepo, item), { recursive: true });
  }
  git(srcRepo, ['init', '-b', 'main']);
  git(srcRepo, ['add', '.']);
  git(srcRepo, ['commit', '-m', 'Initial bro-design snapshot']);
  return srcRepo;
}

test('sync.mjs refuses untagged HEAD and lightweight tags unless --allow-untagged', () => {
  const srcRepo = createTempSourceRepo();
  const consumerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bro-design-consumer-'));
  try {
    // Untagged HEAD refused
    assert.throws(
      () => syncConsumer({ consumerDir, preset: 'evergreen', sourceRepo: srcRepo }),
      /Refusing to sync from untagged HEAD/,
    );

    // Lightweight tag also refused (must be annotated tag)
    git(srcRepo, ['tag', 'v0.1.0-light']);
    assert.throws(
      () => syncConsumer({ consumerDir, preset: 'evergreen', sourceRepo: srcRepo }),
      /Refusing to sync from untagged HEAD/,
    );

    // --allow-untagged writes tag: null
    const res = syncConsumer({
      consumerDir,
      preset: 'evergreen',
      allowUntagged: true,
      sourceRepo: srcRepo,
      now: () => '2026-12-30T00:00:00.000Z',
    });
    assert.equal(res.status, 'synced');
    assert.equal(res.tag, null);

    const lock = JSON.parse(fs.readFileSync(path.join(consumerDir, 'bro-design.lock.json'), 'utf8'));
    assert.equal(lock.tag, null);
    assert.equal(lock.preset, 'evergreen');
  } finally {
    fs.rmSync(srcRepo, { recursive: true, force: true });
    fs.rmSync(consumerDir, { recursive: true, force: true });
  }
});

test('sync.mjs end-to-end: tagged sync, committed bytes only, lockfile hashes, zero-diff current re-sync, hand-edit warning, stale cleanup, and opt-in --record-consumer', () => {
  const srcRepo = createTempSourceRepo();
  const consumerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bro-design-consumer-'));
  try {
    git(srcRepo, ['tag', '-a', 'v0.1.0', '-m', 'Release v0.1.0']);
    const headCommit = git(srcRepo, ['rev-parse', 'HEAD']);
    const readmeBefore = fs.readFileSync(path.join(srcRepo, 'README.md'), 'utf8');

    // Dirty the source working tree to prove sync reads committed git objects only
    fs.appendFileSync(path.join(srcRepo, 'dist/swift/BroTokens.swift'), '\n// DIRTY WORKING TREE\n');

    // 1. Fresh tagged sync for ocean preset
    const first = syncConsumer({
      consumerDir,
      preset: 'ocean',
      sourceRepo: srcRepo,
      consumerName: 'bro-watch-ios',
      now: () => '2026-12-30T01:00:00.000Z',
    });

    assert.equal(first.status, 'synced');
    assert.equal(first.tag, 'v0.1.0');
    assert.equal(first.commit, headCommit);
    assert.equal(first.warnings.length, 0);

    // Dirty working tree bytes must NOT appear in synced file
    const syncedTokens = fs.readFileSync(
      path.join(consumerDir, 'src/App/Shared/BroDesign/BroTokens.swift'),
      'utf8',
    );
    assert.ok(!syncedTokens.includes('DIRTY WORKING TREE'));

    // BroDesignDefaults.swift generated for ocean
    const defaultsSwift = fs.readFileSync(
      path.join(consumerDir, 'src/App/Shared/BroDesign/BroDesignDefaults.swift'),
      'utf8',
    );
    assert.ok(defaultsSwift.includes('static let defaultPreset: BroPreset = .ocean'));

    // AccentColor.colorset matches Ocean Light #0E7490 & Dark #22D3EE
    const colorsetPath = path.join(
      consumerDir,
      'src/App/Resources/Assets.xcassets/AccentColor.colorset/Contents.json',
    );
    const colorset = JSON.parse(fs.readFileSync(colorsetPath, 'utf8'));
    assert.equal(colorset.colors[0].color.components.red, '0x0E');
    assert.equal(colorset.colors[0].color.components.green, '0x74');
    assert.equal(colorset.colors[0].color.components.blue, '0x90');
    assert.equal(colorset.colors[1].color.components.red, '0x22');

    // Lockfile lives at repo root and hashes every synced Swift file + notices + AccentColor.colorset
    const lockPath = path.join(consumerDir, 'bro-design.lock.json');
    const lockBeforeText = fs.readFileSync(lockPath, 'utf8');
    const lock = JSON.parse(lockBeforeText);
    assert.equal(lock.tag, 'v0.1.0');
    assert.equal(lock.commit, headCommit);
    assert.equal(lock.preset, 'ocean');
    assert.ok(lock.files['src/App/Shared/BroDesign/BroTokens.swift']);
    assert.ok(lock.files['src/App/Shared/BroDesign/BroDesignDefaults.swift']);
    assert.ok(lock.files['src/App/Shared/BroDesign/THIRD_PARTY_NOTICES.md']);
    assert.ok(lock.files['src/App/Resources/Assets.xcassets/AccentColor.colorset/Contents.json']);
    for (const [rel, expectedHash] of Object.entries(lock.files)) {
      assert.equal(sha256File(path.join(consumerDir, rel)), expectedHash, `SHA-256 mismatch for ${rel}`);
    }

    // Source README.md untouched without --record-consumer
    assert.equal(fs.readFileSync(path.join(srcRepo, 'README.md'), 'utf8'), readmeBefore);

    // 2. Re-sync WITHOUT --preset (inferred from lockfile) -> `current` and 0 diff (syncedAt unchanged)
    const second = syncConsumer({
      consumerDir,
      sourceRepo: srcRepo,
      consumerName: 'bro-watch-ios',
      now: () => '2026-12-30T09:99:99.000Z',
    });
    assert.equal(second.status, 'current');
    assert.equal(fs.readFileSync(lockPath, 'utf8'), lockBeforeText, 'Lockfile must not change when current');

    // 3. Hand-edit a synced file -> warns and overwrites back to canonical bytes
    const editedFile = path.join(consumerDir, 'src/App/Shared/BroDesign/BroTheme.swift');
    fs.appendFileSync(editedFile, '\n// accidental hand edit\n');
    const afterHandEdit = syncConsumer({
      consumerDir,
      sourceRepo: srcRepo,
      consumerName: 'bro-watch-ios',
      now: () => '2026-12-30T02:00:00.000Z',
    });
    assert.equal(afterHandEdit.status, 'synced');
    assert.ok(
      afterHandEdit.warnings.some((w) => w.includes('Overwriting locally modified synced file: src/App/Shared/BroDesign/BroTheme.swift')),
      `Expected overwrite warning, got: ${JSON.stringify(afterHandEdit.warnings)}`,
    );
    assert.ok(!fs.readFileSync(editedFile, 'utf8').includes('accidental hand edit'));

    // 4. Obsolete previously tracked file gets deleted on sync
    const staleRel = 'src/App/Shared/BroDesign/BroLegacyRemoved.swift';
    const staleAbs = path.join(consumerDir, staleRel);
    fs.writeFileSync(staleAbs, '// old file\n');
    const staleLock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    staleLock.files[staleRel] = sha256File(staleAbs);
    fs.writeFileSync(lockPath, `${JSON.stringify(staleLock, null, 2)}\n`);

    const afterCleanup = syncConsumer({
      consumerDir,
      sourceRepo: srcRepo,
      consumerName: 'bro-watch-ios',
      now: () => '2026-12-30T03:00:00.000Z',
    });
    assert.equal(afterCleanup.status, 'synced');
    assert.deepEqual(afterCleanup.removedFiles, [staleRel]);
    assert.equal(fs.existsSync(staleAbs), false, 'Obsolete synced file must be removed');

    // 5. Opt-in --record-consumer updates README.md Consumers table
    const recorded = syncConsumer({
      consumerDir,
      sourceRepo: srcRepo,
      consumerName: 'bro-watch-ios',
      recordConsumer: true,
      now: () => '2026-12-30T04:00:00.000Z',
    });
    assert.equal(recorded.status, 'current');
    assert.equal(recorded.recordedConsumer, true);
    const readmeAfter = fs.readFileSync(path.join(srcRepo, 'README.md'), 'utf8');
    assert.ok(readmeAfter.includes('| `bro-watch-ios` | `ocean` | `v0.1.0` |'));
    assert.ok(!readmeAfter.includes('_None yet_'));
  } finally {
    fs.rmSync(srcRepo, { recursive: true, force: true });
    fs.rmSync(consumerDir, { recursive: true, force: true });
  }
});
