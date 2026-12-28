#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -m)" == arm64 ]] || { echo "Please build on Apple silicon." >&2; exit 1; }
./script/build_and_run.sh --build
APP="dist/纸页.app"
VERSION=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")
IMAGE="Zhiye-$VERSION-macOS-arm64.dmg"
# Stage beside the destination. Even a failed rebuild of the same version
# must leave the last verified installer and checksum intact.
WORK=$(mktemp -d "$PWD/dist/.zhiye-dmg.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
STAGE="$WORK/volume"
mkdir "$STAGE"
pattern='^Zhiye-((0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*))-macOS-arm64\.dmg$'
[[ "$IMAGE" =~ $pattern ]] || { echo "Unexpected Mac version: $VERSION" >&2; exit 1; }
for target in "dist/$IMAGE" dist/SHA256SUMS.txt; do
  if [[ -L "$target" || ( -e "$target" && ! -f "$target" ) ]]; then
    echo "Not a regular build output: $target" >&2
    exit 1
  fi
done
old=()
for previous in dist/Zhiye-*-macOS-arm64.dmg; do
  [[ -f "$previous" && ! -L "$previous" && "$previous" != "dist/$IMAGE" ]] || continue
  [[ "${previous##*/}" =~ $pattern ]] || continue
  number="${BASH_REMATCH[1]}"
  newest=$(printf '%s\n' "$number" "$VERSION" | LC_ALL=C sort -t. -k1,1n -k2,2n -k3,3n | tail -1)
  if [[ "$newest" != "$VERSION" ]]; then
    echo "Keeping newer installer $previous. Use a separate output folder for an older build." >&2
    exit 1
  fi
  old+=("$PWD/$previous")
done
ditto --norsrc --noextattr "$APP" "$STAGE/纸页.app"
codesign --verify --deep --strict "$STAGE/纸页.app"
ln -s /Applications "$STAGE/Applications"
# Stamp the version from the signed application, never from a previous guide.
sed "1s/^纸页 · Mac 使用说明$/纸页 $VERSION · Mac 使用说明/" \
  "guides/quickstart.txt" > "$STAGE/使用说明.txt"
grep -Fxq "纸页 $VERSION · Mac 使用说明" "$STAGE/使用说明.txt"
cp "guides/给 AI 的提示词-复习.txt" "$STAGE/"
mkdir "$STAGE/交互笔记"
cp "guides/波形与延迟.md" "guides/交互演示模板.md" "guides/图表与本地演示.md" \
  "guides/给 AI 的提示词.txt" "guides/给 AI 的提示词-HTML 附件.txt" "$STAGE/交互笔记/"
mkdir "$STAGE/交互笔记/assets"
cp guides/assets/gray-window.html "$STAGE/交互笔记/assets/"
hdiutil create -volname "纸页" -srcfolder "$STAGE" -format UDZO "$WORK/$IMAGE"
hdiutil verify "$WORK/$IMAGE"
(cd "$WORK" && shasum -a 256 "$IMAGE" > SHA256SUMS.txt && shasum -a 256 -c SHA256SUMS.txt)
mv "$WORK/$IMAGE" dist/
mv "$WORK/SHA256SUMS.txt" dist/
(cd dist && shasum -a 256 -c SHA256SUMS.txt)

# Only generated installers of this product and architecture, never notes,
# other platforms, test artifacts, links or the user's installed app.
if (( ${#old[@]} )); then
  xcrun swift -e '
    import Foundation
    for path in CommandLine.arguments.dropFirst() {
      try FileManager.default.trashItem(at: URL(fileURLWithPath: path), resultingItemURL: nil)
    }' "${old[@]}"
fi
