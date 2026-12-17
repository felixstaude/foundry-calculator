#!/usr/bin/env bash
# Build the Research Sync mod into dist/felixstaude.ResearchSync/ and optionally install it into the game.
#
#   ./build.sh             build only
#   ./build.sh --install   build and copy into <FOUNDRY>/Mods/felixstaude.ResearchSync/
#   ./build.sh --zip       build and pack dist/ResearchSync.zip for sharing
#
# Game folder: FOUNDRY_DIR, default ~/.local/share/Steam/steamapps/common/FOUNDRY
set -euo pipefail

MOD_ID="felixstaude.ResearchSync"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FOUNDRY_DIR="${FOUNDRY_DIR:-$HOME/.local/share/Steam/steamapps/common/FOUNDRY}"
OUT="$ROOT/dist/$MOD_ID"

dotnet run --project "$ROOT/tests"
dotnet build "$ROOT/src/ResearchSync.csproj" -c Release -nologo -v quiet -p:FoundryDir="$FOUNDRY_DIR"

rm -rf "$OUT"
mkdir -p "$OUT"
cp "$ROOT/mod/modInfo.json" "$ROOT/mod/INSTALL.txt" "$OUT/"
cp "$ROOT/src/bin/Release/netstandard2.1/$MOD_ID.dll" "$OUT/"
echo "built: $OUT"
ls -l "$OUT"

case "${1:-}" in
  --install)
    if [ ! -d "$FOUNDRY_DIR/foundry_Data" ]; then
        echo "FOUNDRY not found at $FOUNDRY_DIR (set FOUNDRY_DIR)" >&2
        exit 1
    fi
    TARGET="$FOUNDRY_DIR/Mods/$MOD_ID"
    rm -rf "$TARGET"
    mkdir -p "$FOUNDRY_DIR/Mods"
    cp -r "$OUT" "$TARGET"
    echo "installed: $TARGET"
    ;;
  --zip)
    (cd "$ROOT/dist" && rm -f ResearchSync.zip && zip -qr ResearchSync.zip "$MOD_ID")
    echo "zip: $ROOT/dist/ResearchSync.zip"
    ;;
esac
