# Research Loop (FOUNDRY mod)

Loops FOUNDRY's endless research. You set an order once, for example Pumpjack Efficiency, Pumpjack Efficiency,
Mining Efficiency, and whenever the research queue runs empty the mod queues the next step. After the last step it
starts again at the first. Meant for the late game, when the science factory runs on its own and the endless
research should never stand still.

Not related to the calculator website; it lives in this repository next to the Research Sync mod (`../mod/`).

## Use

1. Install the mod (see `mod/INSTALL.txt`; client only, the server and other players do not need it).
2. In a running game press **Numpad 1** (changeable in the main menu under Mods → Research Loop).
3. Click **+ …** under *Add* to append endless research to the loop. The same research may be added several times:
   - `A` repeats A forever,
   - `A B` alternates,
   - `A A B` does A twice per B, and so on (up to 32 steps).
   ^ / v move a step, x removes it, **> here** makes that step the next one.
4. Tick **Loop on (this world)**.

Rules:

- **Your own research always goes first.** The mod only queues when nothing is running or queued. Research you queue
  by hand runs, and the loop continues after it.
- One step at a time: the mod queues one research, waits until it runs, and moves the > marker on only then.
- Steps that are not unlocked yet (their prerequisites are not researched) are skipped, not removed, and are used as
  soon as they are unlocked.
- Every world (save) has its own loop and its own on/off switch, kept in `<user data>/ResearchLoop/loops.txt`.
- The list offers every research with the game flag `ENDLESS_RESEARCH`, so endless research added by other mods shows
  up too. In FOUNDRY 0.6 that is Mining Efficiency and Pumpjack Efficiency (the numbered levels (1), (2) are normal
  research and are not offered).
- Multiplayer: install it on one player's game only; two players with an active loop would both queue.

## How it talks to the game

FOUNDRY's research API is not documented, so `src/ResearchApi.cs` finds it by reflection when a world loads and writes
what it picked to `Player.log` (`[ResearchLoop] …`):

| Needed | How it is found |
|---|---|
| templates, endless flag, dependencies | `ResearchTemplate` objects (`identifier`, `flags`, `list_researchDependencies_str`) |
| finished? | `ResearchSystem` bool method `is…Done/Completed/Researched(template or id)` |
| level | `ResearchSystem` integer method `get…Endless…/…Level…/…Count…(template or id)` (display only) |
| research running or queued? | `ResearchSystem`: `isResearchQueueEmpty()`-like and `isResearching()`-like methods, queue collections, current-research fields |
| queue a research | preferred: a lockstep event type with "Research" in its name handed to `GameRoot.addLockstepEvent` (works in multiplayer); otherwise a `ResearchSystem` queue method (`queueResearch`, `addResearchToQueue`, …) |

Parameters are filled by their names (research template / id / identifier, local player hash). Methods and event
types whose names contain finish, complete, unlock, cheat, debug, instant, force, remove, cancel, clear, reset and
similar are never called, so the mod cannot finish research for free.

Safety net: when a queued research does not start within 8 seconds, the loop switches itself off and says so in the
window, so a wrong pick never calls the game again and again. If there are several candidates, **Other method**
switches to the next one (remembered per game version). **Diagnose** writes every research type of the game with its
fields, constructors and methods to `<user data>/ResearchLoop/diagnose.txt` (only names and signatures). The window and `Player.log` show the full path of that file.

## Build

Needs the .NET SDK (6 or newer).

```bash
./build.sh                    # tests + dist/felixstaude.ResearchLoop/ against an installed FOUNDRY
./build.sh --install          # also copies it to <FOUNDRY>/Mods/felixstaude.ResearchLoop/
NO_GAME=1 ./build.sh --zip    # without the game: packs dist/ResearchLoop.zip
```

The game folder defaults to `~/.local/share/Steam/steamapps/common/FOUNDRY`; set `FOUNDRY_DIR` for another one.
Like Research Sync, the mod names only the mod setting types of the game at compile time (stand-ins in `stubs/`), every
other game member is looked up by name, so the `NO_GAME=1` build binds to the real game. CI
(`.github/workflows/research-loop.yml`) compiles it and runs the tests of the loop logic (`tests/`).

## Steam Workshop

Upload works like for the other mods (FOUNDRY Mod Kit, Workshop Uploader). Before the upload: in-game test on a save
with Science 5 (queue, loop order, own research first, skip of locked steps, multiplayer host), a thumbnail for
`modInfo.json`, and the Workshop text (English).
