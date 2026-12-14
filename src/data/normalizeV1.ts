import { logisticsProduction, type Fuel } from './logisticsRecipes';
import { logisticsFileSchema } from './schema';
import { HAND_TAG, POWER_ITEM, type GameData, type Logistics, type Machine, type Recipe } from '../core/model';
import type { V1Files } from './files';
import { assembleGameData, normalizeLogistics, prettifyId, toRecipe, toRecipeIO } from './normalize';
import {
  v1ElementsSchema,
  v1ItemsSchema,
  v1LocalizationSchema,
  v1MachinesSchema,
  v1RecipesSchema,
  v1ResearchSchema,
  v1TagsSchema,
  type V1Localization,
  type V1Recipes,
} from './schemaV1';

type Section = 'items' | 'elements' | 'recipes' | 'machines' | 'craftingTags' | 'research' | 'explorationUnlocks';
type Lookup = (section: Section, id: string, fallback?: string | null) => string;

/** Name in the UI language, else the English localization, else the export's own name, else the prettified id. */
function localizer(files: V1Files, lang: string): Lookup {
  const parse = (raw: unknown): V1Localization | undefined => {
    const r = v1LocalizationSchema.safeParse(raw);
    return r.success ? r.data : undefined;
  };
  const tables = [parse(files.loc[lang]), parse(files.loc.en)];
  return (section, id, fallback) => {
    for (const t of tables) {
      const e = t?.strings[section]?.[id];
      const text = e?.name || e?.title;
      if (text) return text;
    }
    return fallback || prettifyId(id);
  };
}

export function normalizeV1(files: V1Files, lang: string): GameData {
  const name = localizer(files, lang);
  const recipesFile = v1RecipesSchema.parse(files.recipes);
  const machinesFile = v1MachinesSchema.parse(files.machines);
  const itemList = v1ItemsSchema.parse(files.items).items;
  const items = new Map(itemList.map((i) => [i.identifier, i.name]));
  const elements = new Map(v1ElementsSchema.parse(files.elements).elements.map((e) => [e.identifier, e.name]));
  const tags = v1TagsSchema.parse(files.tags).tags;
  const research = v1ResearchSchema.parse(files.research);

  const fluids = new Set<string>();
  const fluidIO = (f: { element: string; liters: number }) => {
    fluids.add(f.element);
    return toRecipeIO(f.element, f.liters);
  };
  const recipes = recipesFile.recipes.map((r): Recipe =>
    toRecipe(
      r.identifier,
      name('recipes', r.identifier, r.name),
      r.timeMs,
      [...r.inputs.map((i) => toRecipeIO(i.item, i.amount)), ...r.fluidInputs.map(fluidIO)],
      [...r.outputs.map((o) => toRecipeIO(o.item, o.amount, o.chance)), ...r.fluidOutputs.map(fluidIO)],
      // The pipe adapter keeps the "character" tag although the game hides it from hand crafting.
      r.hiddenInCharacterCrafting ? r.tags.filter((t) => t !== HAND_TAG) : r.tags,
    ),
  );
  // The export's own names are English; a qualifier other than "(Tier n)" marks a side route.
  const alternativeIds = new Set(recipesFile.recipes.filter((r) => isAlternativeName(r.name)).map((r) => r.identifier));
  for (const r of recipes) if (alternativeIds.has(r.id)) r.alternative = true;
  const recipeTags = new Map(recipes.map((r) => [r.id, r.tags]));

  const power = new Map<string, number>();
  const machines: Machine[] = [];
  for (const m of machinesFile.machines) {
    if (!m.crafting) continue;
    // Fixed-recipe and base-station buildings list no tags of their own; they take their recipes' tags.
    const own = m.crafting.tags.length
      ? m.crafting.tags
      : [...new Set((m.crafting.derived?.recipes ?? []).flatMap((id) => recipeTags.get(id) ?? []))];
    machines.push(machine(m.identifier, name('machines', m.identifier, m.name), own, m.crafting.speedMultiplier));
    power.set(m.identifier, m.power?.consumptionKW ?? 0);
  }
  machines.push(...handMachines(recipesFile, name('craftingTags', HAND_TAG)));

  const tagNames = new Map(tags.map((t) => [t.identifier, name('craftingTags', t.identifier, t.name)]));
  // Tags used by recipes but missing from crafting_tags.json (base_station) fall back to their machine's name.
  for (const m of machines) for (const t of m.tags) if (!tagNames.has(t)) tagNames.set(t, m.name);

  const unlockedBy = new Map<string, string[]>();
  for (const r of recipesFile.recipes) {
    const u = r.derived?.unlockedBy;
    const ids = [...(u?.research ?? []), ...(u?.explorationUnlocks ?? [])];
    if (ids.length) unlockedBy.set(r.identifier, ids);
  }
  const researchNames = new Map([
    ...research.research.map((x) => [x.identifier, name('research', x.identifier, x.name)] as const),
    ...research.explorationUnlocks.map((x) => [x.identifier, name('explorationUnlocks', x.identifier, x.title)] as const),
  ]);

  const logistics = localizeLogistics(normalizeLogistics(files.logistics), name);
  // machines.json has 0 kW for some buildings (research server, air intake, hot air stove); logistics.json carries the real values.
  for (const [id, kw] of Object.entries(logistics?.power ?? {})) if (power.has(id)) power.set(id, kw);

  // Blast furnace and air/hot air converters become recipes, so molten metals are no longer raw resources.
  const parsedLogistics = logistics ? logisticsFileSchema.safeParse(files.logistics) : undefined;
  const fuels: Fuel[] = itemList.flatMap((i) =>
    i.fuel
      ? [
          {
            itemId: i.identifier,
            name: name('items', i.identifier, i.name),
            kJ: i.fuel.fuelValueKJ,
            ...(i.fuel.residualItem && { residual: { itemId: i.fuel.residualItem, count: i.fuel.residualCount ?? 1 } }),
          },
        ]
      : [],
  );
  const extra = logisticsProduction(
    parsedLogistics?.success ? parsedLogistics.data : undefined,
    lang,
    (s, id, fb) => name(s as Section, id, fb),
    fuels,
  );
  recipes.push(...extra.recipes);
  machines.push(...extra.machines);
  for (const f of extra.fluids) fluids.add(f);
  for (const [tag, tagName] of extra.tagNames) if (!tagNames.has(tag)) tagNames.set(tag, tagName);
  for (const [id, kw] of extra.power) power.set(id, kw);

  // Turbines run on whatever makes their steam: boilers (one recipe per fuel) or geothermal vents.
  for (const g of extra.generators) {
    if (!g.inputItem) continue;
    for (const r of recipes) {
      if (r.outputs.some((o) => o.itemId === g.inputItem)) g.supplies.push({ recipeId: r.id, name: r.name });
    }
  }
  // A turbine whose steam nothing makes (reactor chain incomplete in the data) would only import it.
  extra.generators = extra.generators
    .filter((g) => !g.inputItem || g.supplies.length > 0)
    .sort((a, b) => a.outputKW - b.outputKW);

  return assembleGameData({
    version: files.version,
    recipes,
    machines,
    tagNames,
    fluids,
    itemName: (id) =>
      id === POWER_ITEM
        ? lang === 'de'
          ? 'Strom (kW)'
          : 'Power (kW)'
        : fluids.has(id)
          ? name('elements', id, elements.get(id))
          : name('items', id, items.get(id)),
    extras: { logistics, power, unlockedBy, researchNames, ...(extra.generators.length && { generators: extra.generators }) },
  });
}

const machine = (id: string, name: string, tags: string[], speed: number): Machine => ({
  id,
  gameId: id,
  name,
  tags,
  speed,
  aliases: tags.map((t) => `${t}@${speed}`),
});

/** Hand crafting is no building in machines.json; recipes list it as a producer of kind "Character". */
function handMachines(file: V1Recipes, name: string) {
  const found = new Map<string, Machine>();
  for (const r of file.recipes) {
    for (const p of r.derived?.producers ?? []) {
      if (p.kind === 'Character' && !found.has(p.machine)) found.set(p.machine, machine(p.machine, name, [HAND_TAG], p.speedMultiplier));
    }
  }
  return [...found.values()];
}

/** logistics.json names are English; belts, pipes and miners are items in the game, fracking towers buildings. */
function localizeLogistics(l: Logistics | undefined, name: Lookup): Logistics | undefined {
  if (!l) return l;
  const item = <T extends { id: string; name: string }>(x: T): T => ({ ...x, name: name('items', x.id, x.name) });
  return {
    ...l,
    belts: l.belts.map(item),
    pipes: l.pipes.map(item),
    miners: l.miners.map(item),
    frackingTowers: l.frackingTowers?.map((x) => ({ ...x, name: name('machines', x.id, x.name) })),
  };
}

/** "Technum Ore (Alternative)", "Cement (Slag Reprocessing)" — but not "Technum Rods (Tier 2)". */
export const isAlternativeName = (name: string | null | undefined) => !!name && /\((?!tier\b)[^)]+\)\s*$/i.test(name);
