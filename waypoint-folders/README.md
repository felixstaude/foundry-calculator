# Waypoint Folders (FOUNDRY mod)

Sorts your waypoints into folders. When the map is open, a panel next to it lists every waypoint in your own folder
structure:

- **New folder**, then type a name and press Enter. Folders can hold subfolders (any depth).
- Click waypoints to mark them (yellow, "> "), then **Move to ...** and pick a folder (or *No folder*).
- The tick box in front of a folder shows or hides **all waypoints in it and its subfolders**, like the eye of a single
  waypoint in the game. `~` means only some are shown. Each waypoint has its own tick box too.
- **+ / -** (or a click on the name) collapses and expands a folder.
- **...** on a folder: rename, add a subfolder, ^ / v to order it among its siblings, move it into another folder,
  delete it. Deleting never loses a waypoint: its waypoints and subfolders move one level up.
- **Show all / Hide all** for every waypoint.
- **Numpad 2** hides/shows the panel while the map is open, and opens it outside the map too (changeable in the main
  menu under Mods → Waypoint Folders, together with "Open with the map" and "Panel on the left").

Waypoints without a folder (new ones too) are listed under *No folder*. Shared waypoints are marked *(shared)*.

The folders are client only and kept per world in `<user data>/WaypointFolders/folders-<world>-<hash>.txt` (one line
per folder and per filed waypoint, readable). Other players see nothing of them and do not need the mod. Showing and
hiding goes through the game itself, so it is saved and behaves like the game's own eye button.

Not related to the calculator website; it lives in this repository next to the other mods (`../mod/`,
`../research-loop/`).

## How it talks to the game

FOUNDRY's waypoint code is not documented, so `src/WaypointApi.cs` finds it by reflection when a world loads and
writes what it picked to `Player.log` (`[WaypointFolders] …`):

| Needed | How it is found |
|---|---|
| waypoints | type `Waypoint`; lists/arrays/dictionaries of it on the local character (`GameRoot.getClientCharacter()`) and on `SharedWaypointSystem` |
| name, shown flag, id, position, colour | members of `Waypoint` by type and name (`name`, `visible`/`isVisible`/`hidden`, `id`, `position`, `Color`) |
| show / hide | preferred: the game's lockstep event (`Character/ToggleWaypointVisibility`, handed to `GameRoot.addLockstepEvent`, the same as clicking the eye, synced in multiplayer); otherwise a method with *waypoint* and *visib/toggle/hide/show* in its name; last resort: writing the flag (local only) |
| map open | `MapFrame` active (and its open flag / canvas alpha if it has one) |
| typing | while a folder name is typed, `GlobalStateManager.IsInputFieldFocused()` answers true, so keys do not trigger game actions |
| clicks | while the mouse is over the panel, the game's UI input module skips the frame, so clicks do not reach the map below |

A waypoint is remembered by its id (or, without one, its position), so renaming it in the game keeps its folder.
Methods and events whose names contain add, remove, delete, edit, global, teleport, open, frame and similar are never
called.

Safety net: after showing/hiding, the mod checks 4 seconds later that the game applied it. If not, it switches to the
next candidate method (remembered per game version); **Method n/m** switches by hand. **Diagnose** writes every
waypoint type of the game with fields, constructors and methods, plus the waypoints the mod read, to
`<user data>/WaypointFolders/diagnose.txt`.

Known limit: the mouse wheel over the panel may also zoom the map (the map reads the wheel directly).

## Build

Needs the .NET SDK (6 or newer).

```bash
./build.sh                    # tests + dist/felixstaude.WaypointFolders/ against an installed FOUNDRY
./build.sh --install          # also copies it to <FOUNDRY>/Mods/felixstaude.WaypointFolders/
NO_GAME=1 ./build.sh --zip    # without the game: packs dist/WaypointFolders.zip
```

The game folder defaults to `~/.local/share/Steam/steamapps/common/FOUNDRY`; set `FOUNDRY_DIR` for another one.
The mod names only the mod setting types of the game at compile time (stand-ins in `stubs/`), every other game member
is looked up by name, so the `NO_GAME=1` build binds to the real game. CI (`.github/workflows/waypoint-folders.yml`)
compiles it and runs the tests of the folder logic (`tests/`).
