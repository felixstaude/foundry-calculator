import { planLock } from './gameProgress';
import { craftsPerMinute, isHandMachine, machineFor } from './machines';
import type { GameData, ItemId, Machine, Recipe } from './model';
import { isRecipeEnabled, type Plan, type Target } from './plan';

export interface TargetProducer {
  recipe: Recipe;
  machine: Machine;
  /** Items per minute of the target item made by one machine. */
  perMachine: number;
}

/** The recipe a machine-count target refers to: the item's first enabled recipe that can be built under the plan. */
export function targetProducer(data: GameData, plan: Plan, itemId: ItemId): TargetProducer | undefined {
  const lock = planLock(data, plan);
  for (const id of data.producers.get(itemId) ?? []) {
    const recipe = data.recipes.get(id);
    if (!recipe || !isRecipeEnabled(plan, recipe, lock)) continue;
    const machine = machineFor(data, plan, recipe);
    if (!machine || (isHandMachine(machine) && !plan.allowHandCrafting)) continue;
    const amount = recipe.outputs.reduce((s, o) => s + (o.itemId === itemId ? o.amount : 0), 0);
    if (amount <= 0) continue;
    return { recipe, machine, perMachine: amount * craftsPerMinute(recipe, machine) };
  }
  return undefined;
}

/** Items per minute a target asks for. A machine-count target without a buildable recipe yields 0. */
export function targetRate(data: GameData, plan: Plan, target: Target): number {
  if (target.unit !== 'machines') return target.rate;
  const producer = targetProducer(data, plan, target.itemId);
  return producer ? target.rate * producer.perMachine : 0;
}

/** Sum of per-minute rates per item, for all targets with a positive rate. */
export function targetRates(data: GameData, plan: Plan): Map<ItemId, number> {
  const rates = new Map<ItemId, number>();
  for (const t of plan.targets) {
    const r = targetRate(data, plan, t);
    if (r > 0) rates.set(t.itemId, (rates.get(t.itemId) ?? 0) + r);
  }
  return rates;
}
