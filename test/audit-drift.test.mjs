import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { auditDirectory, auditSwiftSource } from '../scripts/audit-drift.mjs';

test('auditSwiftSource catches all 6 drift categories', () => {
  const sample = `
import SwiftUI

struct DriftFixture: View {
    var body: some View {
        VStack {
            RoundedRectangle(cornerRadius: 12, style: .continuous)
            Text("A").cornerRadius(8)
            UnevenRoundedRectangle(topLeadingRadius: 24, bottomLeadingRadius: 0)
            Rectangle().clipShape(.rect(cornerRadius: 16))
            Text("B").font(.system(size: 15, weight: .bold))
            Color(red: 0.1, green: 0.2, blue: 0.3)
            Color(.sRGB, red: 0.2, green: 0.3, blue: 0.4)
            Color(hue: 0.5, saturation: 0.5, brightness: 0.5)
            let _ = UIColor(red: 0.1, green: 0.2, blue: 0.3, alpha: 1)
            let _ = UIColor(white: 0.5, alpha: 1)
            Divider().background(.primary.opacity(0.08))
            Text("C").foregroundStyle(.red)
            Text("D").tint(.green)
            Circle().fill(Color.orange)
            Text("E").foregroundStyle(
                true ? .blue : .purple
            )
            let legacy1 = Color.financeAccent
            let legacy2 = Color.scanCard
            let legacy3 = Color.watchPaper
            let _ = RegistryTheme()
            let _ = RegistryButtonStyle()
            Text("F").registrySurface()
            EditorialSheetHeader(title: "Old")
        }
    }
}
`;

  const violations = auditSwiftSource(sample, 'src/App/Pages/DriftFixture.swift');
  const byRule = new Map();
  for (const v of violations) {
    byRule.set(v.rule, (byRule.get(v.rule) ?? 0) + 1);
  }

  assert.ok((byRule.get('corner-radius') ?? 0) >= 4, `Expected >=4 corner-radius hits, got ${byRule.get('corner-radius')}`);
  assert.equal(byRule.get('literal-font-size'), 1);
  assert.equal(byRule.get('raw-color'), 5);
  assert.equal(byRule.get('primary-opacity'), 1);
  assert.ok((byRule.get('system-status-hue') ?? 0) >= 5, `Expected >=5 system-status-hue hits, got ${byRule.get('system-status-hue')}`);
  assert.ok((byRule.get('legacy-symbols') ?? 0) >= 7, `Expected >=7 legacy-symbols hits, got ${byRule.get('legacy-symbols')}`);
});

test('auditSwiftSource exempts role: .destructive, variable font sizes, tokenized UnevenRoundedRectangle, non-styling enums, comments, and strings', () => {
  const cleanSample = `
import SwiftUI

// Color.red cornerRadius: 12 .primary.opacity(0.5) RegistryTheme
/*
  UnevenRoundedRectangle(topLeadingRadius: 24)
  .font(.system(size: 18))
  Color.financeAccent
*/
struct CleanView: View {
    let styleDebugSize: CGFloat = 20
    let preset: BroPreset = .indigo
    let note = "Color(red: 1, green: 0, blue: 0) cornerRadius: 12 .foregroundStyle(.red)"

    static var shortcutTileColor: ShortcutTileColor { .teal }

    var body: some View {
        VStack {
            UnevenRoundedRectangle(
                topLeadingRadius: BroRadius.card,
                bottomLeadingRadius: BroRadius.none,
                bottomTrailingRadius: BroRadius.none,
                topTrailingRadius: BroRadius.card,
                style: .continuous
            )
            Text("Dynamic").font(.system(size: styleDebugSize, weight: .bold))
            Button("Delete", role: .destructive) {}
            Text(preset == .indigo ? "Indigo" : "Other")
                .foregroundStyle(BroColor.accent)
                .background(BroColor.card)
                .broTheme(.finance)
        }
    }
}
`;

  const violations = auditSwiftSource(cleanSample, 'src/App/Pages/CleanView.swift');
  assert.deepEqual(violations, []);
});

test('auditDirectory skips BroDesign/ by default and honors bro-design-audit.json allowlists', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bro-design-audit-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src/App/Shared/BroDesign'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src/App/Shared'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src/App/Pages'), { recursive: true });

    // Inside BroDesign/: raw UIColor and .primary.opacity are allowed by default
    fs.writeFileSync(
      path.join(tmpDir, 'src/App/Shared/BroDesign/BroTokens.swift'),
      'let c = UIColor(red: 1, green: 1, blue: 1, alpha: 1)\nlet b = Color.primary.opacity(0.08)\n',
    );

    // Allowlisted domain palette file
    fs.writeFileSync(
      path.join(tmpDir, 'src/App/Shared/StyleDebugStore.swift'),
      'let c = Color(red: 0.1, green: 0.2, blue: 0.3)\n',
    );

    // Clean app view
    fs.writeFileSync(
      path.join(tmpDir, 'src/App/Pages/HomeView.swift'),
      'import SwiftUI\nstruct HomeView: View { var body: some View { Text("Hi").foregroundStyle(BroColor.accent) } }\n',
    );

    // Config inside consumer root
    fs.writeFileSync(
      path.join(tmpDir, 'bro-design-audit.json'),
      JSON.stringify({
        scanPaths: ['src/App'],
        allowlist: ['src/App/Shared/StyleDebugStore.swift'],
      }),
    );

    // Auto-loaded config from consumer root
    const cleanReport = auditDirectory({ targetDir: tmpDir });
    assert.equal(cleanReport.violations.length, 0);
    assert.equal(cleanReport.scannedFileCount, 1);

    // Explicit relative --config flag resolved inside targetDir
    const explicitConfigReport = auditDirectory({
      targetDir: tmpDir,
      configPath: 'bro-design-audit.json',
    });
    assert.equal(explicitConfigReport.violations.length, 0);

    // Introducing a real view drift triggers failure
    fs.writeFileSync(
      path.join(tmpDir, 'src/App/Pages/HomeView.swift'),
      'import SwiftUI\nstruct HomeView: View { var body: some View { Text("Hi").foregroundStyle(.red) } }\n',
    );
    const dirtyReport = auditDirectory({ targetDir: tmpDir });
    assert.equal(dirtyReport.violations.length, 1);
    assert.equal(dirtyReport.violations[0].rule, 'system-status-hue');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
