import { POWER_ITEM, POWER_TAG_PREFIX, type Generator, type Machine, type Recipe } from '../core/model';
import { toRecipe, toRecipeIO } from './normalize';
import type { LogisticsFile } from './schema';

/** Localized name lookup: (section, id, fallback). */
type Name = (section: string, id: string, fallback?: string) => string;

export interface LogisticsProduction {
  recipes: Recipe[];
  machines: Machine[];
  fluids: string[];
  tagNames: [string, string][];
  power: [string, number][];
  generators: Generator[];
}

/** A solid fuel: energy per item and what is left after burning it (fuel rods leave a casing). */
export interface Fuel {
  itemId: string;
  name: string;
  kJ: number;
  residual?: { itemId: string; count: number };
}

const MINUTE_MS = 60000;
const BLAST_FURNACE_TAG = 'blast_furnace';

const variant = (id: string, gameId: string, name: string, tag: string, speed: number): Machine => ({
  id,
  gameId,
  name,
  tags: [tag],
  speed,
});

/**
 * Blast furnace modes and resource converters are not crafting recipes in the game, but behave like them:
 * fixed amounts per minute at speed 1, and a module count that sets the speed. Each module count becomes a
 * machine variant ("Blast Furnace · 3 towers"), so the existing tier selection and machine counts apply.
 */
export function logisticsProduction(
  file: LogisticsFile | undefined,
  lang: string,
  name: Name,
  fuels: Fuel[] = [],
): LogisticsProduction {
  const out: LogisticsProduction = { recipes: [], machines: [], fluids: [], tagNames: [], power: [], generators: [] };
  if (!file) return out;
  const towers = (n: number) => (lang === 'de' ? `${n} ${n === 1 ? 'Turm' : 'Türme'}` : `${n} ${n === 1 ? 'tower' : 'towers'}`);
  const modules = (n: number) => (lang === 'de' ? `${n} Module` : `${n} modules`);

  const bf = file.blastFurnace;
  if (bf) {
    const machineInputs: NonNullable<Recipe['machineInputs']> = {};
    for (const f of bf.furnaces) {
      const furnaceName = name('machines', f.id, f.name);
      out.tagNames.push([BLAST_FURNACE_TAG, furnaceName]);
      out.fluids.push(f.hotAir.element);
      for (const c of f.configurations) {
        const id = `${f.id}#${c.towers}`;
        out.machines.push(variant(id, f.id, `${furnaceName} · ${towers(c.towers)}`, BLAST_FURNACE_TAG, c.speed));
        out.power.push([id, f.powerKW ?? 0]);
        // Per craft (one minute at speed 1): hot air per minute divided by the speed of this configuration.
        machineInputs[id] = [toRecipeIO(f.hotAir.element, c.hotAirLitersPerMinute / c.speed)];
      }
    }
    for (const m of bf.modes) {
      for (const o of m.fluidOutputsPerMinute) out.fluids.push(o.element);
      const recipe = toRecipe(
        m.identifier,
        `${out.tagNames[0]?.[1] ?? 'Blast Furnace'}: ${name('blastFurnaceModes', m.identifier, m.name)}`,
        MINUTE_MS,
        m.inputsPerMinute.map((i) => toRecipeIO(i.item, i.perMinute)),
        m.fluidOutputsPerMinute.map((o) => toRecipeIO(o.element, o.litersPerMinute)),
        [BLAST_FURNACE_TAG],
      );
      out.recipes.push({ ...recipe, machineInputs });
    }
  }

  for (const c of file.resourceConverters) {
    const converterName = name('machines', c.id, c.name);
    const tag = `converter:${c.id}`;
    out.tagNames.push([tag, converterName]);
    const configs = c.configurations.length ? c.configurations : [{ modules: 0, speed: 1 }];
    for (const k of configs) {
      const id = `${c.id}#${k.modules}`;
      out.machines.push(variant(id, c.id, k.modules ? `${converterName} · ${modules(k.modules)}` : converterName, tag, k.speed));
      out.power.push([id, c.powerKW ?? 0]);
    }
    for (const f of [...c.inputsPerMinute, ...c.outputsPerMinute]) out.fluids.push(f.element);
    out.recipes.push(
      toRecipe(
        c.id,
        converterName,
        MINUTE_MS,
        c.inputsPerMinute.map((i) => toRecipeIO(i.element, i.litersPerMinute)),
        c.outputsPerMinute.map((o) => toRecipeIO(o.element, o.litersPerMinute)),
        [tag],
      ),
    );
  }
  powerProduction(file, name, fuels, out);
  return out;
}

/** Fuel items per minute for a burner that turns fuelKW (kJ per second) into heat. */
const fuelPerMinute = (fuelKW: number, fuel: Fuel) => (fuelKW * 60) / fuel.kJ;

function fuelIO(fuel: Fuel, perMinute: number) {
  return fuel.residual ? [toRecipeIO(fuel.residual.itemId, perMinute * fuel.residual.count)] : [];
}

/**
 * Boilers become steam recipes, one per solid fuel; they serve every plan that needs steam.
 * Generators become recipes that output POWER_ITEM (kW as the per-minute rate), tagged so that only the
 * power calculator's chosen plant type runs them. The reactor chain's other buildings (reactor, cooling
 * tower) are plain recipes; the steam generator comes in as a resource converter.
 */
function powerProduction(file: LogisticsFile, name: Name, fuels: Fuel[], out: LogisticsProduction) {
  for (const b of file.boilers) {
    const boilerName = name('machines', b.id, b.name);
    const tag = `boiler:${b.id}`;
    out.tagNames.push([tag, boilerName]);
    out.machines.push(variant(b.id, b.id, boilerName, tag, 1));
    out.power.push([b.id, 0]);
    out.fluids.push(b.input.element, b.output.element);
    for (const fuel of fuels) {
      const n = fuelPerMinute(b.fuelKW, fuel);
      out.recipes.push(
        toRecipe(
          `${b.id}:${fuel.itemId}`,
          `${boilerName}: ${fuel.name}`,
          MINUTE_MS,
          [toRecipeIO(b.input.element, b.input.litersPerMinute), toRecipeIO(fuel.itemId, n)],
          [toRecipeIO(b.output.element, b.output.litersPerMinute), ...fuelIO(fuel, n)],
          [tag],
        ),
      );
    }
  }

  for (const g of file.generators) {
    const kW = g.outputKW ?? 0;
    if (kW <= 0) {
      if (g.input) plantPart(g, name, out);
      continue;
    }
    const generatorName = name('machines', g.id, g.name);
    const tag = `${POWER_TAG_PREFIX}${g.id}`;
    out.tagNames.push([tag, generatorName]);
    out.machines.push(variant(g.id, g.id, generatorName, tag, 1));
    out.power.push([g.id, 0]);
    const generator: Generator = { id: g.id, name: generatorName, outputKW: kW, recipeIds: [], supplies: [] };
    const add = (recipe: Recipe, fuel?: Fuel) => {
      out.recipes.push(recipe);
      generator.recipeIds.push(recipe.id);
      if (fuel) generator.supplies.push({ recipeId: recipe.id, name: fuel.name });
    };
    const power = [toRecipeIO(POWER_ITEM, kW)];
    if (g.input) {
      // Fluid-driven (steam turbine): the export gives the input per minute at full output.
      out.fluids.push(g.input.element);
      generator.inputItem = g.input.element;
      const residual = g.residual ? [toRecipeIO(g.residual.element, g.residual.litersPerMinute)] : [];
      if (g.residual) out.fluids.push(g.residual.element);
      add(toRecipe(g.id, generatorName, MINUTE_MS, [toRecipeIO(g.input.element, g.input.litersPerMinute)], [...power, ...residual], [tag]));
    } else if (g.efficiency) {
      // Solid fuel burner: fuel energy = output / efficiency.
      const usable = g.lockedItem ? fuels.filter((f) => f.itemId === g.lockedItem) : fuels;
      for (const fuel of usable) {
        const n = fuelPerMinute(kW / g.efficiency, fuel);
        add(toRecipe(`${g.id}:${fuel.itemId}`, `${generatorName}: ${fuel.name}`, MINUTE_MS, [toRecipeIO(fuel.itemId, n)], [...power, ...fuelIO(fuel, n)], [tag]), fuel);
      }
    } else {
      // Solar: no input. The export's outputKW is the daytime peak.
      generator.solar = true;
      add(toRecipe(g.id, generatorName, MINUTE_MS, [], power, [tag]));
    }
    if (generator.recipeIds.length) out.generators.push(generator);
  }
}

/**
 * A plant building without power output: the Xeno reactor (fuel mix in, energized compound out) or the
 * cooling tower (takes the turbines' exhaust steam; it has no output, so it is a sink recipe).
 */
function plantPart(g: LogisticsFile['generators'][number], name: Name, out: LogisticsProduction) {
  if (!g.input) return;
  const partName = name('machines', g.id, g.name);
  const tag = `plant:${g.id}`;
  out.tagNames.push([tag, partName]);
  out.machines.push(variant(g.id, g.id, partName, tag, 1));
  out.power.push([g.id, 0]);
  out.fluids.push(g.input.element);
  if (g.output) out.fluids.push(g.output.element);
  out.recipes.push(
    toRecipe(
      g.id,
      partName,
      MINUTE_MS,
      [toRecipeIO(g.input.element, g.input.litersPerMinute)],
      g.output ? [toRecipeIO(g.output.element, g.output.litersPerMinute)] : [],
      [tag],
    ),
  );
}
