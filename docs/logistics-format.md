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

## Solar storage (optional)

The power tab plans solar panels around the clock with batteries. Two optional top-level fields carry the values; until an
export has both, the calculator uses the Foundry wiki (Battery (Large) stores 1000 MJ) and player measurements (825 s sun,
975 s night per 30 minute day).

```json
{
  "batteries": [{ "id": "_base_battery_ii", "name": "Battery (Large)", "capacityKJ": 1000000 }],
  "solarCycle": { "daySec": 825, "nightSec": 975 }
}
```

- `batteries[].capacityKJ`: stored energy per building (`battery_capacityKJ_str`).
- `solarCycle`: seconds of sunlight and of night per game day.

`solarCycle.panels[]` (optional): output curve per panel as `profile: [[seconds since sunrise, kW], …]`, linear in between and 0 from
`daySec` to the end of the day. With it the calculator sizes panels by the energy per day and batteries by the largest shortfall
(night plus dawn and dusk below the demand). Without it a panel delivers `outputKW` for the whole `daySec`.
