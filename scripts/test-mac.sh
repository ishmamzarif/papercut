#!/bin/sh
# Builds the Mac self-test and drives the real app with it, off screen.
# Usage: scripts/test-mac.sh [OUT_DIR [BIG_PDF]]   (screenshots and saved files go to OUT_DIR)
set -eu
cd "$(dirname "$0")/.."
out="${1:-build/mac-selftest}"
mkdir -p "$out/home"
rm -rf "$out/home/files" "$out/home/notes" "$out/home/work" "$out/home/library.json" "$out/home/settings.json"
fonts="$out/fonts"
mkdir -p "$fonts"
cp web/node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-[456]00-normal.woff2 web/node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2 "$fonts/"
blood build papercut_mac.selftest.main -o "$out/selftest"
rm -f "$out"/*.pdf
PAPERCUT_HOME="$out/home" PAPERCUT_FONTS="$fonts" "$out/selftest" fixtures "$out" ${2:+"$2"}
# An independent checker reads everything the app saved.
if command -v qpdf >/dev/null; then
  for f in annotated compressed merged part1 part2 part3; do qpdf --check "$out/$f.pdf" >/dev/null && echo "ok   qpdf accepts $f.pdf"; done
fi
