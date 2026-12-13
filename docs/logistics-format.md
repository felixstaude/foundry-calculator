# logistics.json

Optional file per version folder in foundry-recipe-data, next to `recipes_clean.json`
(e.g. `v0.6.0.26518/logistics.json`). With it, the calculator shows how many belts or pipes each
flow needs and how many miners each raw resource needs. Without it (404 or invalid JSON) the
calculator works as before and shows a hint that this data is missing.

All four keys are optional; a missing key means an empty list / object. Rates are **per minute**.

| Key      | Content |
| -------- | ------- |
| `belts`  | Conveyor tiers: `id`, `name`, `itemsPerMinute` (max throughput of one belt) |
| `pipes`  | Pipe tiers: `id`, `name`, `litersPerMinute` (max throughput of one pipe) |
| `miners` | Drills and pumps: `id`, `name`, `outputs` = list of `{ itemId, perMinute }` for one miner. `itemId` is the item id from `recipes_clean.json` (e.g. `_base_ore_technum`). A miner that can extract several resources lists each of them. |
| `power`  | Optional power use in kW, keyed by machine id (key in `machines.json`) or building identifier, or miner `id`. Only used with the legacy layout; the v1 export has power in `machines.json`. |

The app defaults to the fastest belt, pipe and miner; users can pick others.

## Example

**Example values only — not real game numbers.**

```json
{
  "belts": [
    { "id": "conveyor_i", "name": "Conveyor I", "itemsPerMinute": 100 },
    { "id": "conveyor_ii", "name": "Conveyor II", "itemsPerMinute": 200 }
  ],
  "pipes": [
    { "id": "pipe", "name": "Pipe", "litersPerMinute": 1000 }
  ],
  "miners": [
    {
      "id": "drill_i",
      "name": "Drill I",
      "outputs": [
        { "itemId": "_base_ore_technum", "perMinute": 30 },
        { "itemId": "_base_ore_xenoferrite", "perMinute": 30 }
      ]
    },
    { "id": "water_pump", "name": "Water Pump", "outputs": [{ "itemId": "_base_water", "perMinute": 600 }] }
  ],
  "power": { "drill_i": 100 }
}
```
