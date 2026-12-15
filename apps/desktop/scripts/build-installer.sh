#!/usr/bin/env bash
# Build the Windows installer from Linux/macOS without Wine.
# (On Windows, just run: npm run dist:desktop)
#
#   1. electron-vite build                     -> out/
#   2. electron-builder --win --dir            -> release/win-unpacked/
#   3. resedit (pure JS)                       -> app icon + version info in the .exe
#   4. makensis (native Linux binary)          -> release/ActivityMonitorPro-Setup-<version>.exe
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
ROOT=$(cd ../.. && pwd)

# get-windows ships a prebuilt Windows binary; fetch it if this machine is not Windows.
if [ ! -d "$ROOT/node_modules/get-windows/lib/binding/napi-9-win32-unknown-x64" ]; then
  (cd "$ROOT/node_modules/get-windows" && node ../@mapbox/node-pre-gyp/bin/node-pre-gyp install \
    --target_platform=win32 --target_arch=x64 --target_libc=unknown)
fi

npx electron-vite build
rm -rf release
npx electron-builder --win --x64 --dir --publish never -c.win.signAndEditExecutable=false

# Auto-update feed (electron-updater reads this from resources/).
cat > "release/win-unpacked/resources/app-update.yml" <<YML
provider: generic
url: https://desktop-activity.web.app/updates
updaterCacheDirName: activity-monitor-pro-updater
YML

TOOLS=$(mktemp -d)
(cd "$TOOLS" && npm init -y >/dev/null && npm i resedit@2 pe-library@1 --no-audit --no-fund >/dev/null)
cp scripts/set-exe-icon.mjs "$TOOLS/"
(cd "$TOOLS" && node set-exe-icon.mjs "$OLDPWD/release/win-unpacked/Activity Monitor Pro.exe" "$OLDPWD/build/icon.ico" "$VERSION")

NSISDIR=$(ls -d ~/.cache/electron-builder/nsis/nsis-3* | head -1)
chmod +x "$NSISDIR/linux/makensis" 2>/dev/null || true
MAKENSIS="$NSISDIR/linux/makensis"
[ "$(uname)" = "Darwin" ] && MAKENSIS="$NSISDIR/mac/makensis"
(cd installer && NSISDIR="$NSISDIR" "$MAKENSIS" -V2 -DAPP_VERSION="$VERSION" installer.nsi)
# latest.yml: what installed apps compare against to find and verify an update.
node scripts/write-latest-yml.mjs "release/ActivityMonitorPro-Setup-$VERSION.exe" "$VERSION"
echo "Installer: release/ActivityMonitorPro-Setup-$VERSION.exe"
echo "Publishing updates moves to /updates on the company server (Client-Session 4); copy release/ there by hand until then."
