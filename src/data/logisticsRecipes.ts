import type { Machine, Recipe } from '../core/model';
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
export function logisticsProduction(file: LogisticsFile | undefined, lang: string, name: Name): LogisticsProduction {
  const out: LogisticsProduction = { recipes: [], machines: [], fluids: [], tagNames: [], power: [] };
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
  return out;
}
