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
}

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
}

export type MinerResearch = 'mining' | 'pumpjack';

/** Belts, pipes and miners, from the optional logistics.json. Lists are sorted slowest first. */
export interface Logistics {
  belts: Carrier[];
  pipes: Carrier[];
  miners: Miner[];
  /** kW per machine or miner id. */
  power: Record<string, number>;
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
}

export const HAND_TAG = 'character';
