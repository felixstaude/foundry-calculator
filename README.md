# Foundry Calculator

Production calculator for [Foundry](https://store.steampowered.com/app/983870/FOUNDRY/). Pick what you want per minute and it shows machines, resources, byproducts and a production graph.

Live: https://felixstaude.github.io/foundry-calculator/

## How it works

- **Data** is loaded at runtime from [foundry-recipe-data](https://github.com/felixstaude/foundry-recipe-data). The app prefers the `v1/` export (recipes, items, machines with power, research, localization) and falls back to the older root layout (`recipes_clean.json`, `machines.json`, `tags.json`) when `v1/index.json` is missing. With v1, item, recipe, machine and tag names follow the UI language (German or English), the production table and overview show power use, and the codex shows which research unlocks a recipe. Item and recipe ids are the same in both layouts, so saved plans and links keep working; machine choices saved with the old ids (`assembler@2`) map to the v1 building ids. A new game update only needs a new data folder there; the version picker lists every published version.
- **Solver**: the plan is a linear program (crafts per minute per recipe, imports and surplus per item) solved by [HiGHS](https://highs.dev) compiled to WebAssembly, in a web worker. It handles byproducts, loops (seeds, barrels) and alternative recipes, and stays fast for any factory size because the model is bounded by the number of recipes, not by the rates.
- **Belts and miners**: an optional `logistics.json` per data version (`v1/<version>/logistics.json`, or `<version>/logistics.json` in the legacy layout) adds belt/pipe counts per flow and miner counts per resource ([format](docs/logistics-format.md)). Without it everything else works as before.
- **Planning**: a target can be a rate or a machine count ("15 × Assembler III"). Any resource can get a per-minute limit; in *Maximize* mode the target rates are ratios and the solver finds the largest factor that fits the limits. *Whole machines* shows rounded-up counts with their utilization.
- **Graph**: one node per recipe, laid out with ELK in the worker, drawn with React Flow.
- **State**: several named factories (plans) saved in localStorage, with undo/redo (Ctrl+Z / Ctrl+Shift+Z) and JSON export/import; "Link kopieren" puts the active plan into the URL, and opening such a link adds it as a new factory.

## Layout

```
src/core     data model, plan, solver (LP), flow graph — pure TypeScript, no React
src/data     fetch + schema validation + normalization of both export layouts
src/worker   web worker: solve and layout
src/state    zustand store, share links, data/solve hooks
src/i18n     German and English strings
src/ui       React components (panels, tabs, graph)
test         Vitest unit tests against a snapshot of the real data (legacy and v1)
```

## Development

```bash
npm install
npm run dev      # http://localhost:5173/foundry-calculator/
npm test
npm run build
```

Set `VITE_DATA_BASE_URL` to load data from somewhere else (for example a local copy of foundry-recipe-data).

## Item icons

Not included yet. Put images at `public/icons/<item id>.webp` and enable `iconUrl` in `src/ui/icons.ts`.

## Deploy

GitHub Actions builds, tests and deploys `main` to GitHub Pages (Settings → Pages → Source: GitHub Actions).
