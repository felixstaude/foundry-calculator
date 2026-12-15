import { logisticsProduction, type Fuel } from './logisticsRecipes';
import { logisticsFileSchema, type LogisticsFile } from './schema';
import { HAND_TAG, POWER_ITEM, type GameData, type Logistics, type Machine, type Recipe, type SolarStorage } from '../core/model';
import type { V1Files } from './files';
import { assemblyLineProduction } from './assemblyLine';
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

type Section =
  | 'items'
  | 'elements'
  | 'recipes'
  | 'machines'
  | 'craftingTags'
  | 'research'
  | 'explorationUnlocks'
  | 'assemblyLineObjects'
  | 'assemblyLineActions'
  | 'assemblyLineTypes';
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
  const alternativeIds = alternativeRecipes(recipesFile.recipes);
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

  const projects = research.research.flatMap((x) =>
    x.secondsPerScienceItem && x.cost?.length
      ? [
          {
            id: x.identifier,
            name: researchNames.get(x.identifier) ?? x.identifier,
            secondsPerPack: x.secondsPerScienceItem,
            cost: x.cost.map((c) => ({ itemId: c.item, amount: c.amount })),
          },
        ]
      : [],
  );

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
  // Plants and converters share their building id with the building's own crafting recipe (solar panel, turbine,
  // reactor …). Same id would replace the crafting recipe and mix up settings stored per recipe id, so rename them.
  const craftingIds = new Set(recipes.map((r) => r.id));
  const renamed = new Map<string, string>();
  for (const r of extra.recipes) {
    if (!craftingIds.has(r.id)) continue;
    renamed.set(r.id, `${r.id}:run`);
    r.id = `${r.id}:run`;
  }
  for (const g of extra.generators) g.recipeIds = g.recipeIds.map((id) => renamed.get(id) ?? id);
  for (const g of extra.generators) for (const x of g.supplies) x.recipeId = renamed.get(x.recipeId) ?? x.recipeId;
  recipes.push(...extra.recipes);
  machines.push(...extra.machines);
  for (const f of extra.fluids) fluids.add(f);
  for (const [tag, tagName] of extra.tagNames) if (!tagNames.has(tag)) tagNames.set(tag, tagName);
  for (const [id, kw] of extra.power) power.set(id, kw);

  // Robots from the assembly line, one recipe per robot at the rate of one line.
  const stackSizes = new Map(itemList.map((i) => [i.identifier, i.stackSize ?? undefined]));
  const al = assemblyLineProduction(files.assemblyLine, lang, (s, id, fb) => name(s as Section, id, fb), (id) => stackSizes.get(id));
  recipes.push(...al.recipes);
  machines.push(...al.machines);
  for (const f of al.fluids) fluids.add(f);
  for (const [tag, tagName] of al.tagNames) if (!tagNames.has(tag)) tagNames.set(tag, tagName);
  for (const [id, kw] of al.power) power.set(id, kw);
  for (const [id, research] of al.unlockedBy) unlockedBy.set(id, [research]);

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
    extras: {
      logistics,
      power,
      unlockedBy,
      researchNames,
      research: projects,
      ...(extra.generators.length && { generators: extra.generators }),
      ...(extra.generators.some((g) => g.solar) && {
        solarStorage: solarStorage(parsedLogistics?.success ? parsedLogistics.data : undefined, name),
      }),
      ...(al.lines.size && { assemblyLines: al.lines }),
    },
  });
}

/**
 * Day/night cycle and batteries from logistics.json. Older exports have neither; then the values come from the
 * Foundry wiki (Battery (Large) stores 1000 MJ) and player measurements (825 s sun, 975 s night per 30 min day).
 */
function solarStorage(file: LogisticsFile | undefined, name: Lookup): SolarStorage {
  const batteries = (file?.batteries ?? []).map((b) => ({ id: b.id, name: name('machines', b.id, b.name), capacityKJ: b.capacityKJ }));
  const cycle = file?.solarCycle;
  return {
    daySec: cycle?.daySec ?? 825,
    nightSec: cycle?.nightSec ?? 975,
    ...(cycle?.panels.length && { profiles: Object.fromEntries(cycle.panels.map((p) => [p.id, p.profile])) }),
    batteries: batteries.length
      ? batteries.sort((a, b) => b.capacityKJ - a.capacityKJ)
      : [{ id: '_base_battery_ii', name: name('machines', '_base_battery_ii', 'Battery (Large)'), capacityKJ: 1_000_000 }],
    source: cycle && batteries.length ? 'data' : 'wiki',
  };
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

const BASE_AND_QUALIFIER = /^(.*?)\s*\(([^)]+)\)\s*$/;

/**
 * Side routes to an item that has a normal recipe of the same name: "Technum Ore (Alternative)" next to
 * "Technum Ore", "Cement (Slag Reprocessing)" next to "Cement", "Xenoferrite Plates (Barrel Recycle)" next
 * to "Xenoferrite Plates (Tier 1)". Tiers are progression, and "Battery (Small)" or "Barrel (Empty)" are
 * plain names, so neither counts. Uses the export's English names.
 */
export function alternativeRecipes(list: V1Recipes['recipes']): Set<string> {
  type R = V1Recipes['recipes'][number];
  const split = (name: string | null | undefined) => {
    const m = name ? BASE_AND_QUALIFIER.exec(name) : null;
    return { base: m?.[1] ?? name ?? '', qualifier: m && !/^tier\b/i.test(m[2]) ? m[2] : undefined };
  };
  const outputsOf = (r: R) => [...r.outputs.map((o) => o.item), ...r.fluidOutputs.map((o) => o.element)];
  const producers = new Map<string, R[]>();
  for (const r of list) for (const id of outputsOf(r)) producers.set(id, [...(producers.get(id) ?? []), r]);
  const out = new Set<string>();
  for (const r of list) {
    const { base, qualifier } = split(r.name);
    if (!qualifier) continue;
    // A normal recipe (no qualifier, or a tier) of the same name makes the same item.
    const hasNormal = outputsOf(r).some((id) =>
      (producers.get(id) ?? []).some((o) => o !== r && split(o.name).base === base && !split(o.name).qualifier),
    );
    if (hasNormal) out.add(r.identifier);
  }
  return out;
}
