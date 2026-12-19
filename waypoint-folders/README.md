# Waypoint Folders (FOUNDRY mod)

Folders for waypoints, built into the game's own waypoint list in the map window (same rows, fonts, buttons and
scroll bar as the game):

- **New Folder** (button above the list) makes a folder and opens its name for typing; Enter keeps it.
- **Drag** a waypoint onto a folder to put it in. Dropping it on a waypoint that is in a folder puts it into that
  folder; dropping it on free space or on a waypoint without folder takes it out. Dragging near the top or bottom
  edge scrolls the list.
- **Drag a folder** onto another folder to make it a subfolder (any depth), onto free space to make it top level.
- **Click** a folder to collapse or expand it (the arrow shows which).
- Folder buttons, like a waypoint's: **eye** shows/hides every waypoint in the folder and its subfolders (dimmed eye =
  only some shown), **pen** renames, **bin** deletes the folder. Deleting never loses a waypoint: its waypoints and
  subfolders move one level up.
- Folders are sorted by name (numbers as numbers: "Mine 2" before "Mine 10"), waypoints inside keep the game's order,
  waypoints without folder come last. Clicking a waypoint row still centres the map on it, as in the game.

The folders are client only and kept per world in `<user data>/WaypointFolders/folders-<id>-<hash>.txt`, keyed by the
save's playthrough id (`GameRoot.getPlaythroughId()`, the same for every save of a world and for multiplayer
clients). Other players and the server do not need the mod. Showing and hiding goes through the game's own lockstep
event (`Character.ToggleWaypointVisibility`), exactly like the eye button of a single waypoint.

## How it works

Read from the decompiled game (0.6.0.29665), not guessed:

- The list is `WaypointFrameManager.getWaypointFrame().container_waypoints` (`Content_Waypoints`, a
  VerticalLayoutGroup in a ScrollRect). Its rows are the game's `WaypointEntry` objects (`waypointId`).
- A folder row is an instance of the game's row prefab (`ResourceDB.ui_waypointEntry`) whose `WaypointEntry` is
  removed and whose three buttons are rewired (prefab click targets switched off). The shared/personal icon slot
  shows the game's arrow sprite as the open/closed marker.
- The mod only orders rows (`SetSiblingIndex`), indents them (row padding + colour bar) and hides rows of collapsed
  folders. It re-sorts twice a second while the list is open and right after the game adds, edits or removes an entry
  (Harmony postfixes on `WaypointFrame.generateNewWaypointEntry/removeWaypointEntry`,
  `WaypointFrameManager.refreshWaypointAfterUpdate`).
- Renaming uses a copy of the game's text field from the waypoint edit window, with all of its events removed.

## Build

Needs the .NET SDK (6 or newer) and the game: the DLL for the game is built against the installed game's DLLs.

```bash
./build.sh                    # tests + dist/felixstaude.WaypointFolders/ against an installed FOUNDRY
./build.sh --install          # also copies it to <FOUNDRY>/Mods/felixstaude.WaypointFolders/
./build.sh --zip              # also packs dist/WaypointFolders.zip
```

The game folder defaults to `~/.local/share/Steam/steamapps/common/FOUNDRY`; set `FOUNDRY_DIR` for another one.
`NO_GAME=1 ./build.sh` only checks that the code compiles, against stand-ins with the names and signatures of the game,
UnityEngine.UI and TextMeshPro types the mod uses (`stubs/`); CI (`.github/workflows/waypoint-folders.yml`) does the
same and runs the tests of the folder logic (`tests/`).
