import { craftsPerMinute, machineFor } from './machines';
import { inputsFor, POWER_ITEM, type GameData, type Item, type ItemId, type Machine, type Recipe } from './model';
import type { Plan } from './plan';

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** Recipes that output an item, sorted by name. Includes disabled and hand-only recipes. */
export function producersOf(data: GameData, itemId: ItemId): Recipe[] {
  return (data.producers.get(itemId) ?? []).flatMap((id) => data.recipes.get(id) ?? []).sort(byName);
}

/** Recipes that take an item as input, sorted by name. */
export function consumersOf(data: GameData, itemId: ItemId): Recipe[] {
  return (data.consumers.get(itemId) ?? []).flatMap((id) => data.recipes.get(id) ?? []).sort(byName);
}

export interface RecipeRates {
  machine?: Machine;
  craftsPerMin: number;
  inputs: { itemId: ItemId; perCraft: number; perMin: number }[];
  outputs: { itemId: ItemId; perCraft: number; perMin: number }[];
}

/** Per-craft and per-minute amounts of one machine running a recipe, using the machine the plan would pick. */
export function recipeRates(data: GameData, plan: Plan, recipe: Recipe): RecipeRates {
  const machine = machineFor(data, plan, recipe);
  const cpm = machine ? craftsPerMinute(recipe, machine) : 0;
  const map = (list: Recipe['inputs']) =>
    list.map((io) => ({ itemId: io.itemId, perCraft: io.amount, perMin: io.amount * cpm }));
  return { machine, craftsPerMin: cpm, inputs: map(machine ? inputsFor(recipe, machine.id) : recipe.inputs), outputs: map(recipe.outputs) };
}

export type CodexFilter = 'all' | 'raw' | 'fluid' | 'plan';

/** Items of the codex list: filtered by kind and a case-insensitive name/id search, sorted by name. */
export function filterCodex(
  items: Iterable<Item>,
  query: string,
  filter: CodexFilter,
  inPlan: ReadonlySet<ItemId> = new Set(),
): Item[] {
  const q = query.trim().toLowerCase();
  const out: Item[] = [];
  for (const item of items) {
    if (item.id === POWER_ITEM) continue;
    if (filter === 'raw' && !item.isRaw) continue;
    if (filter === 'fluid' && !item.isFluid) continue;
    if (filter === 'plan' && !inPlan.has(item.id)) continue;
    if (q && !item.name.toLowerCase().includes(q) && !item.id.toLowerCase().includes(q)) continue;
    out.push(item);
  }
  return out.sort(byName);
}
