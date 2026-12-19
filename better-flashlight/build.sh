#!/usr/bin/env bash
# Build the Better Flashlight mod into dist/felixstaude.BetterFlashlight/ and dist/BetterFlashlight.zip,
# and optionally install it into the game.
#
#   ./build.sh             build only
#   ./build.sh --install   build and copy into <FOUNDRY>/Mods/felixstaude.BetterFlashlight/
#
# Game folder: FOUNDRY_DIR, default ~/.local/share/Steam/steamapps/common/FOUNDRY
set -euo pipefail

MOD_ID="felixstaude.BetterFlashlight"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FOUNDRY_DIR="${FOUNDRY_DIR:-$HOME/.local/share/Steam/steamapps/common/FOUNDRY}"
OUT="$ROOT/dist/$MOD_ID"

dotnet build "$ROOT/src/BetterFlashlight.csproj" -c Release -nologo -v quiet -p:FoundryDir="$FOUNDRY_DIR"

rm -rf "$OUT"
mkdir -p "$OUT/Tweaks"
cp "$ROOT/mod/modInfo.json" "$ROOT/mod/INSTALL.txt" "$OUT/"
cp "$ROOT/mod/Tweaks/"*.yaml "$OUT/Tweaks/"
cp "$ROOT/src/bin/Release/netstandard2.1/$MOD_ID.dll" "$OUT/"
(cd "$ROOT/dist" && rm -f BetterFlashlight.zip && zip -qr BetterFlashlight.zip "$MOD_ID")
echo "built: $OUT (+ dist/BetterFlashlight.zip)"
ls -l "$OUT" "$OUT/Tweaks"

if [ "${1:-}" = "--install" ]; then
    if [ ! -d "$FOUNDRY_DIR/foundry_Data" ]; then
        echo "FOUNDRY not found at $FOUNDRY_DIR (set FOUNDRY_DIR)" >&2
        exit 1
    fi
    TARGET="$FOUNDRY_DIR/Mods/$MOD_ID"
    rm -rf "$TARGET"
    mkdir -p "$FOUNDRY_DIR/Mods"
    cp -r "$OUT" "$TARGET"
    echo "installed: $TARGET"
fi
