# Better Flashlight (FOUNDRY mod)

Adds the research **Better Flashlight** (50 each of science pack I, II and III, 45 s per item, requires Energy Cell,
like Portable Light). Once it is finished, every character's flashlight shines further (range x2.5), wider
(cone x1.6, max. 120°) and a little brighter (x1.25); colour, shadows and the fill light stay vanilla. Research is world-wide, so all players with the mod get it.

- `mod/Tweaks/ResearchTemplate.yaml`: the research, cloned from `_base_light_portable_i` without its recipe unlock.
- `src/BetterFlashlight.cs`: Harmony postfix on `HeadLamp.Update` that scales `HeadLamp.spotLight` / `fillLight`;
  the factors are constants at the top of the file. Original values are kept per lamp and restored without the research.
- `./build.sh [--install]` builds against the DLLs of the installed game and packs `dist/BetterFlashlight.zip`.

Server and all players need the mod (`modType: Both`). Installation for players: `mod/INSTALL.txt` (German).
