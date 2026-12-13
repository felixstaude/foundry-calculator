Item and building icons, one file per game identifier: `<id>.webp` (or `.png`), e.g. `_base_xenoferrite_plates.webp`.
The build lists this folder, so the app only requests icons that exist; everything else keeps the initials placeholder.

## Contents

The icons come from FOUNDRY Update 5 (0.6.0.29665, Steam build 27308550). They were extracted from the game's
`foundry_main_bundle`, from the sprites `<iconIdentifier>_512`, which the game itself loads via `ResourceDB.getIcon`. They are scaled to 128×128 and saved as WebP. There is one file per game id, using the
`iconIdentifier` from foundry-data `items.json` / `elements.json`; a building uses the icon of the item that builds it.

Icons © Channel 3 Entertainment (FOUNDRY). Used for this fan tool only, not covered by this repository's license.
