#!/bin/sh
# Builds build/Papercut.app for this Mac. Needs Blood on the PATH, Xcode's command line tools, and
# the fonts that `npm ci` puts in web/node_modules.
set -eu
cd "$(dirname "$0")/.."
version=$(sed -n 's/.*ENGINE_VERSION: str = "\(.*\)".*/\1/p' core/version.blood)
fonts=web/node_modules/@fontsource
[ -d "$fonts" ] || { echo "The fonts are missing. Run: npm --prefix web ci" >&2; exit 1; }
app=build/Papercut.app
part=build/Papercut.app.part
rm -rf "$part"
mkdir -p "$part/Contents/MacOS" "$part/Contents/Resources/fonts" build/icon.iconset
blood build papercut_mac.main -o "$part/Contents/MacOS/Papercut" --release
cp "$fonts"/ibm-plex-mono/files/ibm-plex-mono-latin-[456]00-normal.woff2 "$fonts"/anton/files/anton-latin-400-normal.woff2 "$part/Contents/Resources/fonts/"
cp "$fonts/ibm-plex-mono/LICENSE" "$part/Contents/Resources/fonts/IBM Plex Mono LICENSE.txt"
cp "$fonts/anton/LICENSE" "$part/Contents/Resources/fonts/Anton LICENSE.txt"
for n in 16 32 128 256 512; do
  sips -z $n $n mac/icon.png --out "build/icon.iconset/icon_${n}x${n}.png" >/dev/null
  sips -z $((n * 2)) $((n * 2)) mac/icon.png --out "build/icon.iconset/icon_${n}x${n}@2x.png" >/dev/null
done
iconutil -c icns build/icon.iconset -o "$part/Contents/Resources/Papercut.icns"
rm -rf build/icon.iconset
cat > "$part/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Papercut</string>
  <key>CFBundleDisplayName</key><string>Papercut</string>
  <key>CFBundleIdentifier</key><string>local.papercut.app</string>
  <key>CFBundleExecutable</key><string>Papercut</string>
  <key>CFBundleIconFile</key><string>Papercut</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>LSMinimumSystemVersion</key><string>15.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>CFBundleDocumentTypes</key><array><dict>
    <key>CFBundleTypeName</key><string>PDF document</string>
    <key>CFBundleTypeRole</key><string>Editor</string>
    <key>LSHandlerRank</key><string>Alternate</string>
    <key>LSItemContentTypes</key><array><string>com.adobe.pdf</string></array>
  </dict></array>
</dict></plist>
PLIST
plutil -lint -s "$part/Contents/Info.plist"
codesign --force --sign - "$part"
rm -rf "$app"
mv "$part" "$app"
echo "Built $app ($version). To install it, drag it to Applications."
