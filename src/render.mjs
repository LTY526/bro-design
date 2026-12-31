import fs from 'node:fs';
import path from 'node:path';
import { resolveCoreColorRef, resolveNamedRef } from './tokens.mjs';

export const CANONICAL_SWIFT_FILES = [
  'BroTheme.swift',
  'BroButtonStyle.swift',
  'BroComponents.swift',
  'BroAppearance.swift',
];

export const GENERATED_SWIFT_BANNER = [
  '// GENERATED FILE — DO NOT EDIT DIRECTLY.',
  '// Source: LTY526/bro-design (tokens.json + swift/)',
  '// Regenerate via `npm run build` in bro-design and sync via `scripts/sync.mjs`.',
  '',
].join('\n');

export const GENERATED_MD_BANNER = [
  '<!-- GENERATED FILE — DO NOT EDIT DIRECTLY. Synced from LTY526/bro-design via scripts/sync.mjs. -->',
  '',
].join('\n');

function hexToSwiftLiteral(hex) {
  return `0x${hex.slice(1).toUpperCase()}`;
}

function formatSwiftNumber(n) {
  if (Number.isInteger(n)) return String(n);
  return String(n);
}

function formatSwiftOpacity(n) {
  return n.toFixed(2);
}

function renderTypographyRole(name, spec) {
  let expr;
  if ('textStyle' in spec) {
    if (spec.design && spec.design !== 'default') {
      expr = `.system(.${spec.textStyle}, design: .${spec.design}, weight: .${spec.weight})`;
    } else {
      expr = `.${spec.textStyle}.weight(.${spec.weight})`;
    }
  } else {
    const designPart = spec.design ? `, design: .${spec.design}` : '';
    expr = `.system(size: ${formatSwiftNumber(spec.size)}, weight: .${spec.weight}${designPart})`;
  }
  if (spec.monospacedDigit) {
    expr += '.monospacedDigit()';
  }
  return `    static let ${name}: Font = ${expr}`;
}

export function renderBroTokensSwift(tokens) {
  const spacingLines = Object.entries(tokens.spacing).map(
    ([k, v]) => `    static let ${k}: CGFloat = ${formatSwiftNumber(v)}`,
  );

  const radiusLines = Object.entries(tokens.radius).map(
    ([k, v]) => `    static let ${k}: CGFloat = ${formatSwiftNumber(v)}`,
  );

  const borderLines = Object.entries(tokens.border).map(
    ([k, v]) => `    static let ${k}: CGFloat = ${formatSwiftNumber(v)}`,
  );

  const opacityLines = Object.entries(tokens.opacity).map(
    ([k, v]) => `    static let ${k}: Double = ${formatSwiftOpacity(v)}`,
  );

  const motionLines = Object.entries(tokens.motion).map(
    ([k, v]) => `    static let ${k}: Double = ${formatSwiftNumber(v)}`,
  );

  const typographyLines = Object.entries(tokens.typography).map(([k, spec]) =>
    renderTypographyRole(k, spec),
  );

  const summaryTileRadiusRef = resolveNamedRef(
    tokens,
    tokens.layout.summaryTileRadius,
    'radius',
    'layout.summaryTileRadius',
  );

  const presetNames = Object.keys(tokens.presets);
  const presetCases = presetNames.map((name) => `    case ${name}`).join('\n');
  const displayNameCases = presetNames
    .map((name) => `        case .${name}: ${JSON.stringify(tokens.presets[name].displayName)}`)
    .join('\n');
  const subtitleCases = presetNames
    .map((name) => `        case .${name}: ${JSON.stringify(tokens.presets[name].subtitle)}`)
    .join('\n');
  const paletteCases = presetNames
    .map((name) => `        case .${name}: Self.${name}Palette`)
    .join('\n');

  const paletteDefinitions = presetNames
    .map((name) => {
      const preset = tokens.presets[name];
      const slot = (slotName) => {
        const lightHex = resolveCoreColorRef(tokens, preset.light[slotName], `presets.${name}.light.${slotName}`);
        const darkHex = resolveCoreColorRef(tokens, preset.dark[slotName], `presets.${name}.dark.${slotName}`);
        return `BroPalette.dynamic(light: ${hexToSwiftLiteral(lightHex)}, dark: ${hexToSwiftLiteral(darkHex)})`;
      };
      return [
        `    private static let ${name}Palette = BroPalette(`,
        `        accentUIColor: ${slot('accent')},`,
        `        onAccentUIColor: ${slot('onAccent')},`,
        `        heroSurfaceUIColor: ${slot('heroSurface')},`,
        `        heroHighlightUIColor: ${slot('heroHighlight')},`,
        `        paperUIColor: ${slot('paper')},`,
        `        cardUIColor: ${slot('card')}`,
        `    )`,
      ].join('\n');
    })
    .join('\n\n');

  const semantic = tokens.color.semantic;
  const semanticDynamic = (key) => {
    const lightHex = resolveCoreColorRef(tokens, semantic[key].light, `color.semantic.${key}.light`);
    const darkHex = resolveCoreColorRef(tokens, semantic[key].dark, `color.semantic.${key}.dark`);
    return `BroPalette.dynamic(light: ${hexToSwiftLiteral(lightHex)}, dark: ${hexToSwiftLiteral(darkHex)})`;
  };

  const chartSeriesEntries = semantic.chartSeries
    .map((entry, idx) => {
      if (entry.presetAccent) {
        return '            BroColor.accent';
      }
      const lightHex = resolveCoreColorRef(tokens, entry.light, `color.semantic.chartSeries[${idx}].light`);
      const darkHex = resolveCoreColorRef(tokens, entry.dark, `color.semantic.chartSeries[${idx}].dark`);
      return `            Color(uiColor: BroPalette.dynamic(light: ${hexToSwiftLiteral(lightHex)}, dark: ${hexToSwiftLiteral(darkHex)}))`;
    })
    .join(',\n');

  const density = tokens.layout.listDensity;
  const densityKeys = Object.keys(density);
  const densityDisplayNames = densityKeys
    .map((k) => `        case .${k}: ${JSON.stringify(density[k].displayName)}`)
    .join('\n');
  const densityProp = (prop) =>
    densityKeys
      .map((k) => `        case .${k}: ${formatSwiftNumber(density[k][prop])}`)
      .join('\n');

  return `${GENERATED_SWIFT_BANNER}import Foundation
import Observation
import SwiftUI
import UIKit

// MARK: - Spacing, Radii, Borders, Opacity, Motion & Typography

enum BroSpacing {
${spacingLines.join('\n')}
}

enum BroRadius {
${radiusLines.join('\n')}
}

enum BroBorder {
${borderLines.join('\n')}
}

enum BroOpacity {
${opacityLines.join('\n')}
}

enum BroMotion {
${motionLines.join('\n')}
}

enum BroTypography {
${typographyLines.join('\n')}
}

enum BroLayoutMetrics {
    static let minimumHitSize: CGFloat = ${formatSwiftNumber(tokens.layout.minimumHitSize)}
    static let screenHorizontalPadding: CGFloat = ${formatSwiftNumber(tokens.layout.screenHorizontalPadding)}
    static let outerCardPadding: CGFloat = ${formatSwiftNumber(tokens.layout.outerCardPadding)}
    static let headerHorizontalInset: CGFloat = ${formatSwiftNumber(tokens.layout.headerHorizontalInset)}
    static let summaryTileRadius: CGFloat = BroRadius.${summaryTileRadiusRef.key}
    static let insetRowHorizontalPadding: CGFloat = ${formatSwiftNumber(tokens.layout.insetRowHorizontalPadding)}
    static let insetRowSpacing: CGFloat = ${formatSwiftNumber(tokens.layout.insetRowSpacing)}
    static let sectionSpacing: CGFloat = ${formatSwiftNumber(tokens.layout.sectionSpacing)}
    static let tabBarScrollClearance: CGFloat = ${formatSwiftNumber(tokens.layout.tabBarScrollClearance)}
    static let fabSize: CGFloat = ${formatSwiftNumber(tokens.layout.fabSize)}
    static let fabTrailingPadding: CGFloat = ${formatSwiftNumber(tokens.layout.fabTrailingPadding)}
    static let fabBottomPadding: CGFloat = ${formatSwiftNumber(tokens.layout.fabBottomPadding)}
    static let fabMinimizedBottomFloor: CGFloat = ${formatSwiftNumber(tokens.layout.fabMinimizedBottomFloor)}
    static let fabMinimizedTargetOffset: CGFloat = ${formatSwiftNumber(tokens.layout.fabMinimizedTargetOffset)}
    static let trayHeaderHeight: CGFloat = ${formatSwiftNumber(tokens.layout.trayHeaderHeight)}
    static let trayControlSize: CGFloat = ${formatSwiftNumber(tokens.layout.trayControlSize)}
    static let trayStepperWidth: CGFloat = ${formatSwiftNumber(tokens.layout.trayStepperWidth)}
    static let calendarArrowSize: CGFloat = ${formatSwiftNumber(tokens.layout.calendarArrowSize)}
    static let calendarDayCellSize: CGFloat = ${formatSwiftNumber(tokens.layout.calendarDayCellSize)}

    static func innerCornerRadius(for cardRadius: CGFloat) -> CGFloat {
        max(BroRadius.innerMin, cardRadius - outerCardPadding)
    }
}

// MARK: - Display List Density

enum BroListDensity: String, CaseIterable, Identifiable, Codable, Sendable {
${densityKeys.map((k) => `    case ${k}`).join('\n')}

    var id: String { rawValue }

    var displayName: String {
        switch self {
${densityDisplayNames}
        }
    }

    var iconSize: CGFloat {
        switch self {
${densityProp('iconSize')}
        }
    }

    var iconToTextGap: CGFloat {
        switch self {
${densityProp('iconToTextGap')}
        }
    }

    var verticalPadding: CGFloat {
        switch self {
${densityProp('verticalPadding')}
        }
    }

    var horizontalPadding: CGFloat {
        switch self {
${densityProp('horizontalPadding')}
        }
    }

    var dividerInset: CGFloat {
        horizontalPadding + iconSize + iconToTextGap
    }
}

// MARK: - Palette & Presets (WCAG 2.1 AA Verified)

struct BroPalette: Sendable {
    let accentUIColor: UIColor
    let onAccentUIColor: UIColor
    let heroSurfaceUIColor: UIColor
    let heroHighlightUIColor: UIColor
    let paperUIColor: UIColor
    let cardUIColor: UIColor

    var accent: Color { Color(uiColor: accentUIColor) }
    var onAccent: Color { Color(uiColor: onAccentUIColor) }
    var heroSurface: Color { Color(uiColor: heroSurfaceUIColor) }
    var heroHighlight: Color { Color(uiColor: heroHighlightUIColor) }
    var paper: Color { Color(uiColor: paperUIColor) }
    var card: Color { Color(uiColor: cardUIColor) }

    fileprivate static func dynamic(light: UInt32, dark: UInt32) -> UIColor {
        let lightColor = uiColor(hex: light)
        let darkColor = uiColor(hex: dark)
        return UIColor { traits in
            traits.userInterfaceStyle == .dark ? darkColor : lightColor
        }
    }

    fileprivate static func uiColor(hex: UInt32) -> UIColor {
        let r = CGFloat((hex >> 16) & 0xFF) / 255.0
        let g = CGFloat((hex >> 8) & 0xFF) / 255.0
        let b = CGFloat(hex & 0xFF) / 255.0
        return UIColor(red: r, green: g, blue: b, alpha: 1.0)
    }
}

enum BroPreset: String, CaseIterable, Identifiable, Codable, Sendable {
${presetCases}

    var id: String { rawValue }

    var displayName: String {
        switch self {
${displayNameCases}
        }
    }

    var subtitle: String {
        switch self {
${subtitleCases}
        }
    }

    var palette: BroPalette {
        switch self {
${paletteCases}
        }
    }

    var accentColor: Color { palette.accent }
    var onAccentColor: Color { palette.onAccent }
    var heroSurfaceColor: Color { palette.heroSurface }
    var heroHighlightColor: Color { palette.heroHighlight }
    var paperColor: Color { palette.paper }
    var cardColor: Color { palette.card }

${paletteDefinitions}
}

// MARK: - Reactive Runtime Palette

@MainActor
@Observable
final class BroActivePalette {
    static let shared = BroActivePalette(preset: BroDesignDefaults.defaultPreset)

    var preset: BroPreset
    var accentOverride: Color?
    var onAccentOverride: Color?

    init(
        preset: BroPreset = BroDesignDefaults.defaultPreset,
        accentOverride: Color? = nil,
        onAccentOverride: Color? = nil
    ) {
        self.preset = preset
        self.accentOverride = accentOverride
        self.onAccentOverride = onAccentOverride
    }

    var palette: BroPalette { preset.palette }
    var accent: Color { accentOverride ?? palette.accent }
    var onAccent: Color { onAccentOverride ?? palette.onAccent }
    var heroSurface: Color { palette.heroSurface }
    var heroHighlight: Color { palette.heroHighlight }
    var paper: Color { palette.paper }
    var card: Color { palette.card }
}

// MARK: - Semantic Color Tokens

enum BroColor {
    @MainActor static var accent: Color { BroActivePalette.shared.accent }
    @MainActor static var onAccent: Color { BroActivePalette.shared.onAccent }
    @MainActor static var heroSurface: Color { BroActivePalette.shared.heroSurface }
    @MainActor static var heroHighlight: Color { BroActivePalette.shared.heroHighlight }
    @MainActor static var paper: Color { BroActivePalette.shared.paper }
    @MainActor static var card: Color { BroActivePalette.shared.card }

    static let statusPositiveUIColor: UIColor = ${semanticDynamic('statusPositive')}
    static let statusWarningUIColor: UIColor = ${semanticDynamic('statusWarning')}
    static let statusNegativeUIColor: UIColor = ${semanticDynamic('statusNegative')}
    static let statusNeutralUIColor: UIColor = ${semanticDynamic('statusNeutral')}
    static let onNegativeUIColor: UIColor = ${semanticDynamic('onNegative')}
    /// Soft negative red designed specifically for dark \`BroColor.heroSurface\` cards
    /// (passes WCAG 2.1 AA >= 4.75:1 across all 6 presets in both Light and Dark modes).
    static let heroNegativeUIColor: UIColor = ${semanticDynamic('heroNegative')}
    static let chartReservedUIColor: UIColor = ${semanticDynamic('chartReserved')}

    static var statusPositive: Color { Color(uiColor: statusPositiveUIColor) }
    static var statusWarning: Color { Color(uiColor: statusWarningUIColor) }
    static var statusNegative: Color { Color(uiColor: statusNegativeUIColor) }
    static var statusNeutral: Color { Color(uiColor: statusNeutralUIColor) }
    static var onNegative: Color { Color(uiColor: onNegativeUIColor) }
    static var heroNegative: Color { Color(uiColor: heroNegativeUIColor) }
    static var chartReserved: Color { Color(uiColor: chartReservedUIColor) }

    /// Categorical palette for multi-series charts.
    @MainActor static var chartSeries: [Color] {
        [
${chartSeriesEntries}
        ]
    }

    static var border: Color { Color.primary.opacity(BroOpacity.border) }
    static var borderStrong: Color { Color.primary.opacity(BroOpacity.borderStrong) }
    static var surfaceSubtle: Color { Color.primary.opacity(BroOpacity.surfaceSubtle) }

    static func statusPillFill(for tint: Color, colorScheme: ColorScheme) -> Color {
        tint.opacity(colorScheme == .dark ? BroOpacity.statusPillDark : BroOpacity.statusPillLight)
    }

    /// Resolves a WCAG 2.1 AA-safe (\`>= 4.6:1\`) foreground color for \`BroStatusPill\`
    /// text drawn over \`statusPillFill(for: tint)\` composited against both \`palette.paper\`
    /// and \`palette.card\`. Preserves \`tint\` unchanged whenever it already meets the target.
    static func statusPillForeground(
        for tint: Color,
        colorScheme: ColorScheme,
        palette: BroPalette
    ) -> Color {
        let style: UIUserInterfaceStyle = colorScheme == .dark ? .dark : .light
        let traits = UITraitCollection(userInterfaceStyle: style)
        let alpha = colorScheme == .dark ? BroOpacity.statusPillDark : BroOpacity.statusPillLight

        let paperRGB = resolvedSRGB(palette.paperUIColor, traits: traits)
        let cardRGB = resolvedSRGB(palette.cardUIColor, traits: traits)
        let rawTint = resolvedSRGBWithAlpha(UIColor(tint), traits: traits)
        let tintOnPaper = composite(fg: rawTint.rgb, alpha: rawTint.alpha, over: paperRGB)
        let tintOnCard = composite(fg: rawTint.rgb, alpha: rawTint.alpha, over: cardRGB)

        let fillOnPaper = composite(fg: tintOnPaper, alpha: alpha, over: paperRGB)
        let fillOnCard = composite(fg: tintOnCard, alpha: alpha, over: cardRGB)

        let minInitialRatio = min(
            contrastRatio(tintOnPaper, fillOnPaper),
            contrastRatio(tintOnCard, fillOnCard)
        )
        let targetRatio = 4.6
        if minInitialRatio >= targetRatio {
            return tint
        }

        let anchor: (r: Double, g: Double, b: Double) = colorScheme == .dark ? (1, 1, 1) : (0, 0, 0)
        var low = 0.0
        var high = 1.0
        var best = anchor
        for _ in 0..<14 {
            let mid = (low + high) / 2.0
            let candidate = (
                r: tintOnPaper.r + (anchor.r - tintOnPaper.r) * mid,
                g: tintOnPaper.g + (anchor.g - tintOnPaper.g) * mid,
                b: tintOnPaper.b + (anchor.b - tintOnPaper.b) * mid
            )
            let ratio = min(
                contrastRatio(candidate, fillOnPaper),
                contrastRatio(candidate, fillOnCard)
            )
            if ratio >= targetRatio {
                best = candidate
                high = mid
            } else {
                low = mid
            }
        }
        return Color(red: best.r, green: best.g, blue: best.b)
    }

    static func glassTint(_ color: Color) -> Color {
        color.opacity(BroOpacity.glassTint)
    }

    // MARK: - WCAG 2.1 Contrast Helpers

    private static func resolvedSRGB(
        _ uiColor: UIColor,
        traits: UITraitCollection
    ) -> (r: Double, g: Double, b: Double) {
        let resolved = resolvedSRGBWithAlpha(uiColor, traits: traits)
        return resolved.rgb
    }

    private static func resolvedSRGBWithAlpha(
        _ uiColor: UIColor,
        traits: UITraitCollection
    ) -> (rgb: (r: Double, g: Double, b: Double), alpha: Double) {
        let resolved = uiColor.resolvedColor(with: traits)
        var r: CGFloat = 0
        var g: CGFloat = 0
        var b: CGFloat = 0
        var a: CGFloat = 0
        if resolved.getRed(&r, green: &g, blue: &b, alpha: &a) {
            return (
                (
                    min(max(Double(r), 0), 1),
                    min(max(Double(g), 0), 1),
                    min(max(Double(b), 0), 1)
                ),
                min(max(Double(a), 0), 1)
            )
        }
        var white: CGFloat = 0
        if resolved.getWhite(&white, alpha: &a) {
            let w = min(max(Double(white), 0), 1)
            return ((w, w, w), min(max(Double(a), 0), 1))
        }
        return ((0, 0, 0), 1)
    }

    private static func composite(
        fg: (r: Double, g: Double, b: Double),
        alpha: Double,
        over bg: (r: Double, g: Double, b: Double)
    ) -> (r: Double, g: Double, b: Double) {
        (
            r: fg.r * alpha + bg.r * (1.0 - alpha),
            g: fg.g * alpha + bg.g * (1.0 - alpha),
            b: fg.b * alpha + bg.b * (1.0 - alpha)
        )
    }

    private static func relativeLuminance(_ rgb: (r: Double, g: Double, b: Double)) -> Double {
        func linearize(_ channel: Double) -> Double {
            channel <= 0.04045 ? channel / 12.92 : pow((channel + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * linearize(rgb.r) + 0.7152 * linearize(rgb.g) + 0.0722 * linearize(rgb.b)
    }

    private static func contrastRatio(
        _ a: (r: Double, g: Double, b: Double),
        _ b: (r: Double, g: Double, b: Double)
    ) -> Double {
        let l1 = relativeLuminance(a)
        let l2 = relativeLuminance(b)
        return (max(l1, l2) + 0.05) / (min(l1, l2) + 0.05)
    }
}
`;
}

export function renderBroDesignDefaultsSwift(preset) {
  return `${GENERATED_SWIFT_BANNER}enum BroDesignDefaults {
    static let defaultPreset: BroPreset = .${preset}
}
`;
}

export function renderAccentColorset(lightHex, darkHex) {
  const splitHex = (hex) => {
    const clean = hex.slice(1).toUpperCase();
    return {
      red: `0x${clean.slice(0, 2)}`,
      green: `0x${clean.slice(2, 4)}`,
      blue: `0x${clean.slice(4, 6)}`,
      alpha: '1.000',
    };
  };

  const payload = {
    colors: [
      {
        color: {
          'color-space': 'srgb',
          components: splitHex(lightHex),
        },
        idiom: 'universal',
      },
      {
        color: {
          'color-space': 'srgb',
          components: splitHex(darkHex),
        },
        idiom: 'universal',
        appearances: [
          {
            appearance: 'luminosity',
            value: 'dark',
          },
        ],
      },
    ],
    info: {
      author: 'xcode',
      version: 1,
    },
  };

  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function renderDistTree(repoRoot, tokens) {
  const files = new Map();

  files.set('dist/swift/BroTokens.swift', Buffer.from(renderBroTokensSwift(tokens), 'utf8'));

  for (const filename of CANONICAL_SWIFT_FILES) {
    const srcPath = path.join(repoRoot, 'swift', filename);
    const body = fs.readFileSync(srcPath, 'utf8');
    files.set(`dist/swift/${filename}`, Buffer.from(`${GENERATED_SWIFT_BANNER}${body}`, 'utf8'));
  }

  const noticesBody = fs.readFileSync(path.join(repoRoot, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  files.set('dist/swift/THIRD_PARTY_NOTICES.md', Buffer.from(`${GENERATED_MD_BANNER}${noticesBody}`, 'utf8'));

  for (const [presetName, preset] of Object.entries(tokens.presets)) {
    const lightAccent = resolveCoreColorRef(tokens, preset.light.accent, `presets.${presetName}.light.accent`);
    const darkAccent = resolveCoreColorRef(tokens, preset.dark.accent, `presets.${presetName}.dark.accent`);
    const contents = renderAccentColorset(lightAccent, darkAccent);
    files.set(`dist/colorsets/${presetName}/AccentColor.colorset/Contents.json`, Buffer.from(contents, 'utf8'));
  }

  return files;
}
