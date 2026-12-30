#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SDK_PATH="$(xcrun --sdk iphonesimulator --show-sdk-path)"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

cat > "$TMP_DIR/BroDesignDefaults.swift" <<'EOF'
// Temporary stub supplied for standalone Swift 6 typecheck of dist/swift/*.swift.
// Consumer repositories receive a generated BroDesignDefaults.swift from scripts/sync.mjs.
enum BroDesignDefaults {
    static let defaultPreset: BroPreset = .evergreen
}
EOF

echo "Typechecking dist/swift/*.swift under Swift 6 strict concurrency..."
echo "SDK: $SDK_PATH"

xcrun swiftc \
  -typecheck \
  -swift-version 6 \
  -strict-concurrency=complete \
  -sdk "$SDK_PATH" \
  -target arm64-apple-ios26.0-simulator \
  -module-name BroDesignTypecheck \
  "$ROOT_DIR"/dist/swift/*.swift \
  "$TMP_DIR/BroDesignDefaults.swift"

echo "PASS: dist/swift/*.swift compiled cleanly under Swift 6 strict concurrency."
