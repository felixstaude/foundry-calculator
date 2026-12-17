import type { GameProgress } from './gameProgress';
import type { ItemId, MachineId, RecipeId, Tag } from './model';
import type { Overrides } from './settings';

export interface Target {
  itemId: ItemId;
  /** Items per minute, or a machine count when unit is 'machines'. */
  rate: number;
  /** Default 'perMin'. 'machines': rate is a number of machines of the item's first enabled recipe. */
  unit?: TargetUnit;
}

export type TargetUnit = 'perMin' | 'machines';
export type PlanMode = 'exact' | 'maximize';

/** Everything the user configures. Serializable (URL + localStorage). */
export interface Plan {
  targets: Target[];
  /** Items supplied from outside the factory (treated as free inputs). */
  inputs: ItemId[];
  disabledRecipes: RecipeId[];
  /** Alternative recipes the user switched on; they are off by default. */
  enabledAlternatives?: RecipeId[];
  /** Machine tier chosen per crafting tag. Default: fastest. */
  tagMachine: Record<Tag, MachineId>;
  /** Machine chosen for one recipe, overrides tagMachine. */
  recipeMachine: Record<RecipeId, MachineId>;
  allowHandCrafting: boolean;
  /** Belt and pipe tier ids for carrier counts. Default: fastest. */
  belt?: string;
  pipe?: string;
  /** Miner chosen per raw item. Default: fastest miner that outputs it. */
  minerByItem?: Record<ItemId, string>;
  /** Levels of the endless Mining Efficiency and Pumpjack Efficiency research (+10 % output per level). */
  research?: { mining?: number; pumpjack?: number };
  /** Upper bound per minute on the supply of an item from outside (usually a raw resource). */
  limits?: Record<ItemId, number>;
  /** 'maximize': target rates are ratios, scaled up as far as the limits allow. Default 'exact'. */
  mode?: PlanMode;
  /** Ore vein miners mine the core: they need fracking liquid, which the plan then produces. */
  coreMining?: boolean;
  /** Power plant building id whose generator recipes may run (power calculator). Others never run. */
  powerSource?: string;
  /** Show whole machine counts (rounded up) as the primary number. Display only. */
  roundMachines?: boolean;
  /**
   * Where this factory deviates from the shared settings (see core/settings.ts). Only in stored factory plans;
   * the setting fields above then hold the resolved values in the plan the views and the solver get.
   */
  overrides?: Overrides;
  /** Shared setting: plan freely instead of following the game's research state (group with the game mod). */
  ignoreGame?: boolean;
  /**
   * Research state of the group's game when the plan follows it. Only in the resolved plan (never stored or shared):
   * locked recipes and buildings are left out.
   */
  game?: GameProgress;
}

export const emptyPlan = (): Plan => ({
  targets: [],
  inputs: [],
  disabledRecipes: [],
  tagMachine: {},
  recipeMachine: {},
  allowHandCrafting: false,
});

/**
 * Whether a recipe may run: normal recipes unless disabled, alternatives only when enabled.
 * With a game lock (plan follows the game), recipes whose research is not done never run.
 */
export function isRecipeEnabled(
  plan: Pick<Plan, 'disabledRecipes' | 'enabledAlternatives'>,
  recipe: { id: RecipeId; alternative?: boolean },
  lock?: { recipes: ReadonlySet<RecipeId> },
): boolean {
  if (lock?.recipes.has(recipe.id)) return false;
  return recipe.alternative ? (plan.enabledAlternatives ?? []).includes(recipe.id) : !plan.disabledRecipes.includes(recipe.id);
}
