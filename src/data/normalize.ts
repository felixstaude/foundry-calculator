import {
  HAND_TAG,
  type GameData,
  type Item,
  type Logistics,
  type Machine,
  type Recipe,
  type RecipeIO,
} from '../core/model';
import {
  logisticsFileSchema,
  machinesFileSchema,
  recipesFileSchema,
  tagsFileSchema,
  type MachinesFile,
  type RecipesFile,
  type TagsFile,
} from './schema';

/** "_base_xenoferrite_plates" -> "Xenoferrite Plates" */
/** Items no recipe names, where the id abbreviation would be unreadable. */
const KNOWN_NAMES: Record<string, string> = {
  _base_molten_te: 'Molten Technum',
  _base_molten_xf: 'Molten Xenoferrite',
  _base_bf_slag: 'Blast Furnace Slag',
};

export function prettifyId(id: string): string {
  const words = id.replace(/^_base_/, '').replace(/^_/, '').split(/[_\s]+/).filter(Boolean);
  return words
    .map((w) => (/^(i|ii|iii|iv|v)$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

export function normalizeGameData(
  version: string,
  rawRecipes: unknown,
  rawMachines: unknown,
  rawTags: unknown,
  rawLogistics?: unknown,
): GameData {
  const recipesFile: RecipesFile = recipesFileSchema.parse(rawRecipes);
  const machinesFile: MachinesFile = machinesFileSchema.parse(rawMachines);
  const tagsFile: TagsFile = tagsFileSchema.parse(rawTags);

  const machines: Machine[] = Object.entries(machinesFile.machines).map(([key, m]) => ({
    id: key,
    gameId: m.identifier ?? key,
    name: m.name,
    tags: m.craftingTags,
    speed: m.craftingSpeedMultiplier,
  }));
  const tagNames = new Map(tagsFile.tags.map((t) => [t.identifier, t.name || prettifyId(t.identifier)]));

  const fluids = new Set<string>();
  const nameCandidates = new Map<string, { recipeId: string; name: string }[]>();
  const toIO = (io: RecipesFile['recipes'][number]['inputs'][number]): RecipeIO => {
    if (io.type === 'fluid') fluids.add(io.identifier);
    return toRecipeIO(io.identifier, io.amount, io.chance);
  };
  const recipes = recipesFile.recipes.map((r): Recipe => {
    const recipe = toRecipe(r.identifier, r.name || prettifyId(r.identifier), r.timeMs, r.inputs.map(toIO), r.outputs.map(toIO), r.tags);
    // A recipe whose id equals its output, or which has a single output, can name that item.
    for (const o of recipe.outputs) {
      if (r.name && (recipe.id === o.itemId || recipe.outputs.length === 1)) {
        push(nameCandidates, o.itemId, { recipeId: recipe.id, name: r.name });
      }
    }
    return recipe;
  });

  const logistics = normalizeLogistics(rawLogistics);
  const power = logistics && Object.keys(logistics.power).length ? legacyPower(machines, logistics.power) : undefined;
  return assembleGameData({
    version,
    recipes,
    machines,
    tagNames,
    fluids,
    itemName: (id) => KNOWN_NAMES[id] ?? itemName(id, nameCandidates.get(id) ?? []),
    extras: { logistics, power },
  });
}

/** logistics.json keys power by machine key or building id. */
function legacyPower(machines: Machine[], kw: Record<string, number>) {
  const power = new Map<string, number>();
  for (const m of machines) {
    const value = kw[m.id] ?? kw[m.gameId];
    if (value !== undefined) power.set(m.id, value);
  }
  return power;
}

export const toRecipeIO = (itemId: string, amount: number, chance = 1): RecipeIO => ({
  itemId,
  amount: amount * chance,
  baseAmount: amount,
  chance,
});

export const toRecipe = (id: string, name: string, timeMs: number, inputs: RecipeIO[], outputs: RecipeIO[], tags: string[]): Recipe => ({
  id,
  name,
  timeMs,
  inputs,
  outputs,
  tags,
  handOnly: tags.length > 0 && tags.every((t) => t === HAND_TAG),
});

export interface GameDataParts {
  version: string;
  recipes: Recipe[];
  machines: Machine[];
  tagNames: Map<string, string>;
  fluids: Set<string>;
  itemName: (id: string) => string;
  extras?: Pick<GameData, 'logistics' | 'power' | 'unlockedBy' | 'researchNames' | 'research' | 'generators' | 'solarStorage' | 'assemblyLines'>;
}

/** Builds the indexes, items and raw detection shared by both export formats. */
export function assembleGameData({ version, recipes: list, machines: machineList, tagNames, fluids, itemName, extras }: GameDataParts): GameData {
  const machines = new Map<string, Machine>();
  const machinesByTag = new Map<string, Machine[]>();
  for (const machine of machineList) {
    machines.set(machine.id, machine);
    for (const tag of machine.tags) push(machinesByTag, tag, machine);
  }
  for (const l of machinesByTag.values()) l.sort((a, b) => a.speed - b.speed);

  const recipes = new Map<string, Recipe>();
  const producers = new Map<string, string[]>();
  const consumers = new Map<string, string[]>();
  const allItems = new Set<string>();
  for (const recipe of list) {
    recipes.set(recipe.id, recipe);
    for (const o of recipe.outputs) {
      push(producers, o.itemId, recipe.id);
      allItems.add(o.itemId);
    }
    for (const i of [...recipe.inputs, ...Object.values(recipe.machineInputs ?? {}).flat()]) {
      push(consumers, i.itemId, recipe.id);
      allItems.add(i.itemId);
    }
  }

  const { craftable, resources } = findResources(recipes, producers);
  const items = new Map<string, Item>();
  for (const id of [...allItems].sort()) {
    items.set(id, {
      id,
      name: itemName(id),
      isFluid: fluids.has(id),
      isRaw: !producers.has(id) || resources.has(id) || !craftable.has(id),
    });
  }
  return { version, items, recipes, machines, machinesByTag, tagNames, producers, consumers, ...extras };
}

/** Invalid logistics data must not break the calculator, so it is dropped instead of thrown. */
export function normalizeLogistics(raw: unknown): Logistics | undefined {
  if (raw === undefined) return undefined;
  const parsed = logisticsFileSchema.safeParse(raw);
  if (!parsed.success) {
    console.warn('logistics.json ignored:', parsed.error.message);
    return undefined;
  }
  const { belts, pipes, miners, power, frackingTowers, pendingMiners } = parsed.data;
  const bySpeed = <T extends { perMin: number }>(list: T[]) => list.sort((a, b) => a.perMin - b.perMin);
  return {
    belts: bySpeed(belts.map((b) => ({ id: b.id, name: b.name, perMin: b.itemsPerMinute }))),
    pipes: bySpeed(pipes.map((p) => ({ id: p.id, name: p.name, perMin: p.litersPerMinute }))),
    miners: miners.map(({ details, type, ...m }) => ({
      ...m,
      ...((type === 'PipeIntake' || /_intake_/i.test(m.id)) && { pump: true }),
      research: m.research ?? (/pumpjack/i.test(m.id) ? 'pumpjack' : 'mining'),
      outputs: m.outputs.map((o) => ({ itemId: o.itemId, perMin: o.perMinute })),
      ...(details?.coreMiningFluid?.length && {
        coreMiningFluid: details.coreMiningFluid.map((c) => ({ itemId: c.item, element: c.element, perMin: c.litersPerMinute })),
      }),
    })).concat(
      // Unconfirmed miners come last, so a confirmed miner for the same item stays the default.
      pendingMiners.map((m) => ({
        id: m.id,
        name: m.name,
        research: 'mining' as const,
        outputs: [{ itemId: m.item, perMin: m.perMinuteAtSpeed1 }],
        unverified: true,
      })),
    ),
    power,
    frackingTowers: frackingTowers.map((f) => ({
      id: f.id,
      name: f.name,
      ...(f.inputElements[0] && { element: f.inputElements[0] }),
      configurations: f.configurations
        .map((c) => ({ towers: c.towers, perMin: c.litersPerMinute, powerKW: c.powerKW ?? 0 }))
        .sort((a, b) => a.perMin - b.perMin),
    })),
  };
}

const QUALIFIER = /\s*\([^)]*\)$/;

/**
 * Alternative recipes carry qualifiers ("Xenoferrite Plates (Tier 2)"), so prefer an unqualified
 * name, then the only candidate or the recipe with the item's id, else strip the qualifier.
 */
export function itemName(itemId: string, candidates: { recipeId: string; name: string }[]): string {
  if (candidates.length === 0) return prettifyId(itemId);
  const plain = candidates.filter((c) => !QUALIFIER.test(c.name));
  if (plain.length) return (plain.find((c) => c.recipeId === itemId) ?? plain[0]).name;
  if (candidates.length === 1) return candidates[0].name;
  const own = candidates.find((c) => c.recipeId === itemId);
  return own ? own.name : candidates[0].name.replace(QUALIFIER, '');
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) {
    if (!list.includes(value)) list.push(value);
  } else map.set(key, [value]);
}

/**
 * Items like olumite only come out of a recipe that needs them first (draining a filled barrel),
 * and seeds multiply themselves. In the game they are gathered in the world, so they count as
 * resources. An uncraftable item is a resource candidate when each of its recipes closes a loop of
 * one or two steps back to it. Self-loops are resources right away. Of a two-step loop
 * (olumite <-> olumite barrel) only one side is the resource: the one without a recipe of its own
 * id, i.e. the byproduct. It is added alone, so the other side becomes craftable from it.
 * Repeats until no candidates are left.
 */
export function findResources(recipes: Map<string, Recipe>, producers: Map<string, string[]>) {
  const resources = new Set<string>();
  const craftable = new Set<string>();
  const isBase = (id: string) => !producers.has(id) || resources.has(id) || craftable.has(id);
  const consumes = (recipeId: string, item: string) => recipes.get(recipeId)!.inputs.some((i) => i.itemId === item);
  const producersOf = (item: string) => producers.get(item) ?? [];
  const selfLoop = (item: string) => producersOf(item).every((rid) => consumes(rid, item));
  const loops = (item: string) =>
    producersOf(item).every((rid) =>
      recipes.get(rid)!.inputs.some((i) => i.itemId === item || producersOf(i.itemId).some((p) => consumes(p, item))),
    );

  const propagate = () => {
    for (let changed = true; changed; ) {
      changed = false;
      for (const recipe of recipes.values()) {
        if (!recipe.inputs.every((i) => isBase(i.itemId))) continue;
        for (const o of recipe.outputs) {
          if (craftable.has(o.itemId)) continue;
          craftable.add(o.itemId);
          changed = true;
        }
      }
    }
  };

  for (;;) {
    propagate();
    const candidates = [...producers.keys()].filter((item) => !isBase(item) && loops(item));
    if (candidates.length === 0) return { craftable, resources };
    const selfLoops = candidates.filter(selfLoop);
    if (selfLoops.length) selfLoops.forEach((item) => resources.add(item));
    else resources.add(candidates.find((item) => !recipes.has(item)) ?? candidates[0]);
  }
}
