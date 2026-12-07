#!/bin/bash

set -e  # Exit on any error

# Detect OS and architecture
OS=$(uname -s | tr '[:upper:]' '[:lower:]')
ARCH=$(uname -m)

# Map architecture names
case "$ARCH" in
  x86_64)
    ARCH="x64"
    ;;
  arm64|aarch64)
    ARCH="arm64"
    ;;
  *)
    echo "⚠️  Warning: Unknown architecture $ARCH, using as-is"
    ;;
esac

# Map OS names
case "$OS" in
  linux)
    OS="linux"
    ;;
  darwin)
    OS="macos"
    ;;
  *)
    echo "⚠️  Warning: Unknown OS $OS, using as-is"
    ;;
esac

PLATFORM="${OS}-${ARCH}"

# Set CARGO_TARGET_DIR if not defined
if [ -z "$CARGO_TARGET_DIR" ]; then
  CARGO_TARGET_DIR="target"
fi

echo "🔍 Detected platform: $PLATFORM"
echo "🔧 Using target directory: $CARGO_TARGET_DIR"

echo "🧹 Cleaning previous builds..."
rm -rf npx-cli/dist
mkdir -p npx-cli/dist/$PLATFORM

echo "🔨 Building web app..."
(cd packages/local-web && npm run build)

echo "🔨 Building Rust binaries..."
cargo build --release --manifest-path Cargo.toml
cargo build --release --bin hivekanban-mcp --manifest-path Cargo.toml

echo "📦 Creating distribution package..."

# Copy the main binary
cp ${CARGO_TARGET_DIR}/release/server hivekanban
zip -q hivekanban.zip hivekanban
rm -f hivekanban 
mv hivekanban.zip npx-cli/dist/$PLATFORM/hivekanban.zip

# Copy the MCP binary
cp ${CARGO_TARGET_DIR}/release/hivekanban-mcp hivekanban-mcp
zip -q hivekanban-mcp.zip hivekanban-mcp
rm -f hivekanban-mcp
mv hivekanban-mcp.zip npx-cli/dist/$PLATFORM/hivekanban-mcp.zip

# Copy the Review CLI binary
cp ${CARGO_TARGET_DIR}/release/review hivekanban-review
zip -q hivekanban-review.zip hivekanban-review
rm -f hivekanban-review
mv hivekanban-review.zip npx-cli/dist/$PLATFORM/hivekanban-review.zip

echo "✅ CLI build complete!"
echo "📁 Files created:"
echo "   - npx-cli/dist/$PLATFORM/hivekanban.zip"
echo "   - npx-cli/dist/$PLATFORM/hivekanban-mcp.zip"
echo "   - npx-cli/dist/$PLATFORM/hivekanban-review.zip"

# Optionally build the Electron desktop app
if [[ "$1" == "--desktop" || "$1" == "--all" ]]; then
  case "$OS" in
    macos) DESKTOP_OS="darwin" ;;
    linux) DESKTOP_OS="linux" ;;
    *) DESKTOP_OS="$OS" ;;
  esac
  case "$ARCH" in
    arm64) DESKTOP_ARCH="aarch64" ;;
    x64) DESKTOP_ARCH="x86_64" ;;
    *) DESKTOP_ARCH="$ARCH" ;;
  esac
  DESKTOP_PLATFORM="${DESKTOP_OS}-${DESKTOP_ARCH}"

  echo ""
  echo "🖥️  Building Electron desktop app for $DESKTOP_PLATFORM..."

  pnpm --filter @vibe/desktop-electron run dist

  DESKTOP_DIST="npx-cli/dist/desktop/$DESKTOP_PLATFORM"
  mkdir -p "$DESKTOP_DIST"

  cp packages/desktop-electron/release/*.dmg "$DESKTOP_DIST/" 2>/dev/null || true
  cp packages/desktop-electron/release/*.zip "$DESKTOP_DIST/" 2>/dev/null || true
  cp packages/desktop-electron/release/*.AppImage "$DESKTOP_DIST/" 2>/dev/null || true
  cp packages/desktop-electron/release/*.exe "$DESKTOP_DIST/" 2>/dev/null || true

  echo "✅ Desktop app built:"
  ls -la "$DESKTOP_DIST/"
fi

echo ""
echo "📦 Installing npx-cli dependencies..."
(cd npx-cli && npm ci)

echo ""
echo "🔨 Building npx-cli TypeScript..."
(cd npx-cli && npm run build)

echo ""
echo "🚀 To test locally, run:"
echo "   cd npx-cli && node bin/cli.js                # browser mode (default)"
echo "   cd npx-cli && node bin/cli.js --desktop       # desktop mode (requires --desktop or --all build flag)"
