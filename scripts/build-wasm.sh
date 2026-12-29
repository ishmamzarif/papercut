#!/bin/sh
# Rebuilds the browser engine from the Blood sources.
# Needs Blood 0.0.26 plus Homebrew's llvm and lld, because Apple's Clang cannot target wasm.
set -eu
cd "$(dirname "$0")/.."
export PATH="$HOME/.blood/bin:$PATH"
export BLOOD_CC="${BLOOD_CC:-/opt/homebrew/opt/llvm/bin/clang}"
export BLOOD_WASM_LD="${BLOOD_WASM_LD:-/opt/homebrew/opt/lld/bin/wasm-ld}"
blood build papercut_wasm.root -o web/src/engine/papercut.wasm --emit cdylib --target wasm32-unknown-unknown
ls -l web/src/engine/papercut.wasm
