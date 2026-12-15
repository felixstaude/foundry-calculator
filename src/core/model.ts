/** Normalized, game-version-independent data model used by the solver and the UI. */

export type ItemId = string;
export type RecipeId = string;
export type MachineId = string;
export type Tag = string;

export interface Item {
  id: ItemId;
  name: string;
  isFluid: boolean;
  /** True when no recipe produces this item (ore, water, air ...). */
  isRaw: boolean;
}

export interface Machine {
  /** Unique key: "assembler@1.5" (legacy export) or the building identifier (v1 export). */
  id: MachineId;
  /** Older ids of this machine ("assembler@1.5"), so plans saved with legacy data keep their choice. */
  aliases?: MachineId[];
  /** Building identifier from the game, e.g. "_base_assembler_ii". */
  gameId: string;
  name: string;
  tags: Tag[];
  speed: number;
}

export interface RecipeIO {
  itemId: ItemId;
  /** Amount per craft. For chance outputs this is already the expected value. */
  amount: number;
  /** Original amount and chance, kept for display. */
  baseAmount: number;
  chance: number;
}

export interface Recipe {
  id: RecipeId;
  name: string;
  timeMs: number;
  inputs: RecipeIO[];
  outputs: RecipeIO[];
  tags: Tag[];
  /** Only craftable by hand (tag "character"). */
  handOnly: boolean;
  /**
   * A side route next to the item's normal recipe ("(Alternative)", "(Barrel Recycle)", "(Slag Reprocessing)").
   * Off unless the plan enables it. Tier recipes are progression, not alternatives.
   */
  alternative?: boolean;
  /**
   * Extra inputs per craft that depend on the machine variant, e.g. blast furnace hot air:
   * more towers raise speed by 25 % each but hot air only by 12.5 %.
   */
  machineInputs?: Record<MachineId, RecipeIO[]>;
}

/** All inputs per craft when the recipe runs in this machine. */
export const inputsFor = (recipe: Recipe, machineId: MachineId): RecipeIO[] =>
  recipe.machineInputs?.[machineId] ? [...recipe.inputs, ...recipe.machineInputs[machineId]] : recipe.inputs;

/** A belt or pipe tier. perMin is items (belts) or liters (pipes) per minute. */
export interface Carrier {
  id: string;
  name: string;
  perMin: number;
}

export interface Miner {
  id: string;
  name: string;
  outputs: { itemId: ItemId; perMin: number }[];
  /** Which endless research boosts this miner: Mining Efficiency or Pumpjack Efficiency (+10 % per level). */
  research: MinerResearch;
  /** Rate not confirmed in game yet (e.g. endless miners without power cores). */
  unverified?: boolean;
  /** Core mining (ore vein miners): fluid per miner and minute while mining an item. */
  coreMiningFluid?: { itemId: ItemId; element: ItemId; perMin: number }[];
}

export interface FrackingTower {
  id: string;
  name: string;
  element?: ItemId;
  /** Capacity per tower count, slowest first. */
  configurations: { towers: number; perMin: number; powerKW: number }[];
}

export type MinerResearch = 'mining' | 'pumpjack';

/** Belts, pipes and miners, from the optional logistics.json. Lists are sorted slowest first. */
export interface Logistics {
  belts: Carrier[];
  pipes: Carrier[];
  miners: Miner[];
  /** kW per machine or miner id. */
  power: Record<string, number>;
  frackingTowers?: FrackingTower[];
}

export interface GameData {
  version: string;
  items: Map<ItemId, Item>;
  recipes: Map<RecipeId, Recipe>;
  machines: Map<MachineId, Machine>;
  /** Machines per tag, sorted by speed ascending. */
  machinesByTag: Map<Tag, Machine[]>;
  tagNames: Map<Tag, string>;
  /** Recipes that output an item. */
  producers: Map<ItemId, RecipeId[]>;
  consumers: Map<ItemId, RecipeId[]>;
  /** Missing when the data repo has no valid logistics.json for this version. */
  logistics?: Logistics;
  /** kW per running machine. Missing when the export has no power data. */
  power?: Map<MachineId, number>;
  /** Research (or exploration unlock) ids that unlock a recipe. */
  unlockedBy?: Map<RecipeId, string[]>;
  /** Localized names of research and exploration unlocks. */
  researchNames?: Map<string, string>;
  /** Power plants from logistics.json, for the power calculator. */
  generators?: Generator[];
  /** Research projects that cost science packs, for the research calculator. */
  research?: ResearchProject[];
}

/** One research project: a research server uses one of each pack every `secondsPerPack` seconds. */
export interface ResearchProject {
  id: string;
  name: string;
  secondsPerPack: number;
  /** Packs of each type needed to finish the research once. */
  cost: { itemId: ItemId; amount: number }[];
}

/** Building that runs research. */
export const RESEARCH_SERVER = '_base_research_entity';

export const HAND_TAG = 'character';

/** Pseudo item for electric power. Its "per minute" rate is the sustained power in kW. */
export const POWER_ITEM = '__power';
/** Tag prefix of generator recipes; they only run in the power calculator for the chosen generator. */
export const POWER_TAG_PREFIX = 'power:';

/** A power plant type the power calculator can plan with. */
export interface Generator {
  /** Building id, e.g. "_base_turbine_i". */
  id: string;
  name: string;
  /** kW per building. */
  outputKW: number;
  /** Recipes producing POWER_ITEM in this building, one per fuel for burners. */
  recipeIds: RecipeId[];
  /**
   * What the plant can run on, to pick from: the burner recipe per fuel, or for turbines the recipes
   * that make its steam (boiler per fuel, geothermal). Disabling the others selects one.
   */
  supplies: { recipeId: RecipeId; name: string }[];
  /** Fluid the plant consumes (turbines), whose producers are the supplies. */
  inputItem?: ItemId;
}
