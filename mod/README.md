# Research Sync (FOUNDRY mod)

Sends the research you have finished in FOUNDRY to your group on [foundry.felixstaude.de](https://foundry.felixstaude.de),
so the calculator plans only with recipes, machines and miners you have unlocked, and takes the Pumpjack and Mining
Efficiency levels from the game.

## Use

1. Install the mod (see `mod/INSTALL.txt`; client only, the server and other players do not need it).
2. On the website open your group, then in the group menu click **Create mod code**. Everyone in the group sees the
   same mod code; **New code** ends the old one, **Remove** ends it without a new one.
3. In a running game press **Numpad 0** (changeable in the main menu under Mods), enter the 10 digit mod code or click
   **Paste**, then **Connect**.

The mod checks the research state every 20 seconds and sends it when it changed; **Send now** sends at once. While the
window is open, typed digits also reach the game (hotbar), close it with **Close**. On the
website the research section of the machine settings gets **Plan by the game's research** (on by default, a shared
setting that a single factory may switch off). Locked recipes show a lock in the recipes tab and in the codex, locked
machines are greyed out in the machine choice.

## Security

The mod is public and the endpoint is on the internet, so both sides assume the other side may be hostile:

- **Separate, write-only mod code.** The mod never gets the group code. A member creates a 10 digit mod code on the
  website; it can only replace one key of the group (`g|game`) and reads nothing. The answer is `{"ok":true}` or an
  error code, never group data, so a mod code seen on a stream or in a log cannot open the group. A new code ends the
  old one at once.
- **Strict server checks** (`server/modsync.mjs`): JSON only, at most 64 KB, exactly the fields `code`, `game`,
  `research`, `unlocks`, `levels`; ids only from `A-Z a-z 0-9 _ . : -` (at most 100 characters, 3000 ids), levels
  whole numbers. Anything else is refused as a whole.
- **Limits:** 10 unknown mod codes per address (IPv6: per /64) and 50 per IPv6 /48 in 10 minutes, then that
  address is blocked for the window; past 1000 unknown codes per hour overall, an address with any miss gets no
  further try; 60 requests per address and minute; one write per mod code every 2 seconds; a few new mod codes per
  connection and minute. The limit tables only drop expired entries, so cycling addresses cannot flush them. Mod codes
  and group codes never take the same value. A report that would make the group too large is refused.
- **The website only reads ids and numbers** from that key (`src/core/gameProgress.ts` checks the shape again) and
  renders them as text. Nothing from the game is ever run or inserted as HTML.
- **The mod talks to one fixed HTTPS address** (`Plugin.Endpoint`, no setting can change it), follows no redirects,
  never reads the answer body (only the status code), and builds its JSON only from ids that match the same character
  set (`src/Core.cs`). It only calls game methods whose names read (`get…`, `is…`, `has…`), changes nothing in the
  game and writes one file: the mod code and the world it belongs to in `<user data>/ResearchSync/modcode.txt`.
- **One world per code:** the code remembers the world it was entered in. Another world (a test save, a new game)
  sends nothing until you click Connect there, so it cannot overwrite the group's state by accident.

## How it reads the research

FOUNDRY's research API is not documented, so `src/ResearchReader.cs` finds it by reflection once per world:
`ResearchSystem` and `ExplorationSystem` (their singleton and a "is … done" check taking a template or its id), the
templates (`ResearchTemplate`, `ExplorationUnlockTemplate`, loaded objects or the `ItemTemplateManager` lists) and, for
endless research, a level/count method. What it picked is written to `Player.log`:

```
[ResearchSync] ResearchSystem candidates: …
[ResearchSync] research check: ResearchSystem.<method>(ResearchTemplate) -> Boolean via ResearchSystem.singleton; …
```

If a game update renames those, the window says that the research state cannot be read, and the log lists the methods
to choose from.

## Build

Needs the .NET SDK (6 or newer) and an installed FOUNDRY (the build references the game's DLLs; none are in this repo).

```bash
./build.sh             # tests + dist/felixstaude.ResearchSync/
./build.sh --install   # also copies it to <FOUNDRY>/Mods/felixstaude.ResearchSync/
./build.sh --zip       # also packs dist/ResearchSync.zip
```

The game folder defaults to `~/.local/share/Steam/steamapps/common/FOUNDRY`; set `FOUNDRY_DIR` for another one.
Without the game, `NO_GAME=1 ./build.sh --zip` builds the mod against Unity reference assemblies from NuGet and
stand-ins for the game's mod setting types (`stubs/`). At compile time the mod names nothing else of the game (patch
target, cursor and input calls, research API are all looked up by name), and the references match the game's own
(`Main` 0.0.0.0, `0Harmony` 2.2.2, Unity modules 0.0.0.0), so that DLL binds to the real game. CI builds it and runs
the tests of the game-independent parts (`.github/workflows/mod.yml`).

Upload to the Steam Workshop works like for the Inventory Expansion mod (FOUNDRY Mod Kit, Workshop Uploader).
