import { HAND_TAG, type GameData, type Item, type Machine, type Recipe, type RecipeIO } from '../core/model';
import {
  machinesFileSchema,
  recipesFileSchema,
  tagsFileSchema,
  type MachinesFile,
  type RecipesFile,
  type TagsFile,
} from './schema';

/** "_base_xenoferrite_plates" -> "Xenoferrite Plates" */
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
): GameData {
  const recipesFile: RecipesFile = recipesFileSchema.parse(rawRecipes);
  const machinesFile: MachinesFile = machinesFileSchema.parse(rawMachines);
  const tagsFile: TagsFile = tagsFileSchema.parse(rawTags);

  const machines = new Map<string, Machine>();
  const machinesByTag = new Map<string, Machine[]>();
  for (const [key, m] of Object.entries(machinesFile.machines)) {
    const machine: Machine = {
      id: key,
      gameId: m.identifier ?? key,
      name: m.name,
      tags: m.craftingTags,
      speed: m.craftingSpeedMultiplier,
    };
    machines.set(key, machine);
    for (const tag of machine.tags) {
      const list = machinesByTag.get(tag) ?? [];
      list.push(machine);
      machinesByTag.set(tag, list);
    }
  }
  for (const list of machinesByTag.values()) list.sort((a, b) => a.speed - b.speed);

  const tagNames = new Map<string, string>();
  for (const t of tagsFile.tags) tagNames.set(t.identifier, t.name || prettifyId(t.identifier));

  const recipes = new Map<string, Recipe>();
  const producers = new Map<string, string[]>();
  const consumers = new Map<string, string[]>();
  const itemNames = new Map<string, string>();
  const fluids = new Set<string>();
  const allItems = new Set<string>();

  const toIO = (io: RecipesFile['recipes'][number]['inputs'][number]): RecipeIO => {
    if (io.type === 'fluid') fluids.add(io.identifier);
    allItems.add(io.identifier);
    const chance = io.chance ?? 1;
    return { itemId: io.identifier, amount: io.amount * chance, baseAmount: io.amount, chance };
  };

  for (const r of recipesFile.recipes) {
    const tags = r.tags;
    const recipe: Recipe = {
      id: r.identifier,
      name: r.name || prettifyId(r.identifier),
      timeMs: r.timeMs,
      inputs: r.inputs.map(toIO),
      outputs: r.outputs.map(toIO),
      tags,
      handOnly: tags.length > 0 && tags.every((t) => t === HAND_TAG),
    };
    recipes.set(recipe.id, recipe);
    for (const o of recipe.outputs) {
      push(producers, o.itemId, recipe.id);
      // A recipe whose id equals its output, or which has a single output, names that item.
      if (r.name && (recipe.id === o.itemId || (recipe.outputs.length === 1 && !itemNames.has(o.itemId)))) {
        if (recipe.id === o.itemId || !itemNames.has(o.itemId)) itemNames.set(o.itemId, r.name);
      }
    }
    for (const i of recipe.inputs) push(consumers, i.itemId, recipe.id);
  }

  const { craftable, resources } = findResources(recipes, producers);

  const items = new Map<string, Item>();
  for (const id of [...allItems].sort()) {
    items.set(id, {
      id,
      name: itemNames.get(id) ?? prettifyId(id),
      isFluid: fluids.has(id),
      isRaw: !producers.has(id) || resources.has(id) || !craftable.has(id),
    });
  }

  return { version, items, recipes, machines, machinesByTag, tagNames, producers, consumers };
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
 * resources. An uncraftable item is a resource when each of its recipes closes a loop of one or
 * two steps back to it. Repeats until everything else is craftable from never-produced items
 * and resources.
 */
export function findResources(recipes: Map<string, Recipe>, producers: Map<string, string[]>) {
  const resources = new Set<string>();
  const craftable = new Set<string>();
  const isBase = (id: string) => !producers.has(id) || resources.has(id) || craftable.has(id);
  const consumesItem = (recipeId: string, item: string) =>
    recipes.get(recipeId)!.inputs.some((i) => i.itemId === item);

  for (;;) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const recipe of recipes.values()) {
        if (recipe.inputs.length === 0 || !recipe.inputs.every((i) => isBase(i.itemId))) continue;
        for (const o of recipe.outputs) {
          if (!craftable.has(o.itemId)) {
            craftable.add(o.itemId);
            changed = true;
          }
        }
      }
    }
    let added = false;
    for (const [item, recipeIds] of producers) {
      if (isBase(item)) continue;
      const loops = recipeIds.every((rid) =>
        recipes.get(rid)!.inputs.some(
          (i) => i.itemId === item || (producers.get(i.itemId) ?? []).some((p) => consumesItem(p, item)),
        ),
      );
      if (loops) {
        resources.add(item);
        added = true;
      }
    }
    if (!added) return { craftable, resources };
  }
}
