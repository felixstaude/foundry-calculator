#!/usr/bin/env bash
# Build the Waypoint Folders mod into dist/felixstaude.WaypointFolders/ and optionally install it into the game.
#
#   ./build.sh             build only
#   ./build.sh --install   build and copy into <FOUNDRY>/Mods/felixstaude.WaypointFolders/
#   ./build.sh --zip       build and pack dist/WaypointFolders.zip for sharing
#
# Game folder: FOUNDRY_DIR, default ~/.local/share/Steam/steamapps/common/FOUNDRY
# NO_GAME=1 ./build.sh --zip   builds without an installed game (see README)
set -euo pipefail

MOD_ID="felixstaude.WaypointFolders"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FOUNDRY_DIR="${FOUNDRY_DIR:-$HOME/.local/share/Steam/steamapps/common/FOUNDRY}"
OUT="$ROOT/dist/$MOD_ID"

dotnet run --project "$ROOT/tests"
if [ "${NO_GAME:-}" = "1" ]; then
    # Without the game: Unity reference assemblies from NuGet + stand-ins for the mod setting types (stubs/).
    # The mod names nothing else of the game at compile time, so this DLL binds to the real game by name.
    dotnet build "$ROOT/src/WaypointFolders.csproj" -c Release -nologo -v quiet -p:CheckBuild=true
else
    dotnet build "$ROOT/src/WaypointFolders.csproj" -c Release -nologo -v quiet -p:FoundryDir="$FOUNDRY_DIR"
fi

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
    (cd "$ROOT/dist" && rm -f WaypointFolders.zip && zip -qr WaypointFolders.zip "$MOD_ID")
    echo "zip: $ROOT/dist/WaypointFolders.zip"
    ;;
esac
