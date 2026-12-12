import type { ItemId, MachineId, RecipeId, Tag } from './model';

export interface Target {
  itemId: ItemId;
  /** Items per minute. */
  rate: number;
}

/** Everything the user configures. Serializable (URL + localStorage). */
export interface Plan {
  targets: Target[];
  /** Items supplied from outside the factory (treated as free inputs). */
  inputs: ItemId[];
  disabledRecipes: RecipeId[];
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
}

export const emptyPlan = (): Plan => ({
  targets: [],
  inputs: [],
  disabledRecipes: [],
  tagMachine: {},
  recipeMachine: {},
  allowHandCrafting: false,
});
