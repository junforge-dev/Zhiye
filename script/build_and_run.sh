#!/usr/bin/env bash
set -euo pipefail
MODE="${1:-run}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
APPNAME="纸页"
BINARY="ZhiyeReader"
ID="local.zhiye.paperreader"
FLAGS=(-O -whole-module-optimization -file-prefix-map "$ROOT=.")
SOURCES=(native/*.swift)
if [[ "$MODE" == "--test" ]]; then
  APPNAME="纸页验证"
  BINARY="ZhiyeVerification"
  ID="local.zhiye.verification"
  FLAGS+=(-D PREVIEW_TEST)
  SOURCES+=(script/Validation.swift)
fi
APP="$ROOT/dist/$APPNAME.app"
CONTENTS="$APP/Contents"
RES="$CONTENTS/Resources"
if [[ "$MODE" != "--build" ]]; then
  pkill -x "$BINARY" >/dev/null 2>&1 || true
fi
if [[ ! -d node_modules ]]; then npm ci --no-audit --no-fund; fi
npm run build
mkdir -p dist
if [[ ! -f dist/Paper.icns || script/icon.swift -nt dist/Paper.icns ]]; then
  mkdir -p dist/Paper.iconset
  xcrun swift script/icon.swift dist/Paper.iconset
  iconutil -c icns dist/Paper.iconset -o dist/Paper.icns
fi
xcrun swiftc -swift-version 5 -target arm64-apple-macosx14.0 "${FLAGS[@]}" "${SOURCES[@]}" -o "dist/$BINARY"
rm -rf "$APP"
mkdir -p "$CONTENTS/MacOS" "$RES"
mv "dist/$BINARY" "$CONTENTS/MacOS/$BINARY"
cp -R web examples "$RES/"
cp dist/Paper.icns "$RES/"
node script/credits.mjs > "$RES/ThirdPartyNotices.txt"
cat > "$CONTENTS/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>$BINARY</string>
<key>CFBundleIdentifier</key><string>$ID</string>
<key>CFBundleName</key><string>$APPNAME</string>
<key>CFBundleDisplayName</key><string>$APPNAME</string>
<key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
<key>CFBundleLocalizations</key><array><string>zh_CN</string></array>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleIconFile</key><string>Paper</string>
<key>CFBundleShortVersionString</key><string>1.3.0</string>
<key>CFBundleVersion</key><string>4</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSPrincipalClass</key><string>NSApplication</string>
</dict></plist>
PLIST
codesign --force --sign - "$APP"
codesign --verify --strict --deep "$APP"
case "$MODE" in
  --build) echo "$APP";;
  --test) mkdir -p ../qa; rm -f ../qa/validation-end.txt; /usr/bin/open -gn "$APP" --args "${@:2}";;
  --verify|verify) /usr/bin/open -n "$APP"; sleep 1; pgrep -x "$BINARY";;
  --debug|debug) lldb -- "$CONTENTS/MacOS/$BINARY";;
  --logs|logs) /usr/bin/open -n "$APP"; /usr/bin/log stream --info --style compact --predicate "process == \"$BINARY\"";;
  run) /usr/bin/open -n "$APP";;
  *) echo "usage: $0 [run|--build|--verify|--test|--debug|--logs]" >&2; exit 2;;
esac
