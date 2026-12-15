#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -m)" == arm64 ]] || { echo "Please build on Apple silicon." >&2; exit 1; }
./script/build_and_run.sh --build
APP="dist/纸页.app"
VERSION=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")
IMAGE="Zhiye-$VERSION-macOS-arm64.dmg"
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
ditto --norsrc --noextattr "$APP" "$STAGE/纸页.app"
codesign --verify --deep --strict "$STAGE/纸页.app"
ln -s /Applications "$STAGE/Applications"
cp "guides/quickstart.txt" "$STAGE/使用说明.txt"
hdiutil create -volname "纸页" -srcfolder "$STAGE" -ov -format UDZO "dist/$IMAGE"
hdiutil verify "dist/$IMAGE"
(cd dist && shasum -a 256 "$IMAGE" > SHA256SUMS.txt)
