import { isMachineLocked, planLock } from './gameProgress';
import { HAND_TAG, type GameData, type Machine, type Recipe } from './model';
import type { Plan } from './plan';

/** Machines that can run a recipe (hand crafting last). */
export function machinesForRecipe(data: GameData, recipe: Recipe): Machine[] {
  const result: Machine[] = [];
  for (const tag of recipe.tags) {
    if (tag === HAND_TAG) continue;
    for (const m of data.machinesByTag.get(tag) ?? []) if (!result.includes(m)) result.push(m);
  }
  if (recipe.tags.includes(HAND_TAG)) result.push(...(data.machinesByTag.get(HAND_TAG) ?? []));
  return result;
}

/**
 * The machine a recipe runs in under the given plan, or undefined if it cannot be built.
 * When the plan follows the game, machines the game has not unlocked yet are skipped (also a chosen one).
 */
export function machineFor(data: GameData, plan: Plan, recipe: Recipe): Machine | undefined {
  const lock = planLock(data, plan);
  const options = machinesForRecipe(data, recipe).filter((m) => !isMachineLocked(lock, m));
  const override = plan.recipeMachine[recipe.id];
  const chosen = override ? options.find((m) => isMachine(m, override)) : undefined;
  if (chosen) return chosen;

  const tag = recipe.tags.find((t) => t !== HAND_TAG && data.machinesByTag.has(t));
  if (tag) {
    const m = defaultMachineForTag(data, plan, tag);
    if (m) return m;
    // Every machine of the first tag is locked: another tag of the recipe may still have one.
    return options.find((o) => !isHandMachine(o)) ?? options[0];
  }
  return options[0];
}

export function defaultMachineForTag(data: GameData, plan: Plan, tag: string): Machine | undefined {
  const lock = planLock(data, plan);
  const list = (data.machinesByTag.get(tag) ?? []).filter((m) => !isMachineLocked(lock, m));
  const picked = plan.tagMachine[tag];
  return list.find((m) => isMachine(m, picked)) ?? list[list.length - 1];
}

const isMachine = (m: Machine, id: string | undefined) => m.id === id || (!!id && !!m.aliases?.includes(id));

export const isHandMachine = (m: Machine) => m.tags.includes(HAND_TAG);

/** Crafts per minute of one machine running this recipe. */
export const craftsPerMinute = (recipe: Recipe, machine: Machine) => (60000 / recipe.timeMs) * machine.speed;

/**
 * Buildings to place for an exact machine count. The solver's floating point can leave a count a hair
 * above a whole number (1.000002), which must not become an extra building.
 */
export const wholeMachines = (exact: number) => (exact > 0 ? Math.max(1, Math.ceil(exact - 1e-4)) : 0);

/**
 * kW of the machines a run needs (whole machines if asked); hand crafting and machines without power data use none.
 * Recipes with energy per craft (assembly line) use that energy at the real rate, whole lines or not.
 */
export function runPowerKW(
  data: GameData,
  run: { recipeId: string; machineId: string; machines: number; craftsPerMin: number },
  whole = false,
): number {
  const energyKJ = data.recipes.get(run.recipeId)?.energyKJ;
  if (energyKJ) return (energyKJ * run.craftsPerMin) / 60;
  return (data.power?.get(run.machineId) ?? 0) * (whole ? wholeMachines(run.machines) : run.machines);
}
