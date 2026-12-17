import type { GameData, Machine, RecipeId } from './model';

/**
 * Research state of a running game, reported by the FOUNDRY mod into a group (doc key `g|game`, written by the
 * server only through the mod endpoint, see server/modsync.mjs). Plain ids and numbers.
 */
export interface GameProgress {
  /** Game version the mod runs in, e.g. "0.6.0.29665". */
  game: string;
  /** Finished research ids. */
  research: string[];
  /** Finished exploration unlocks (alien tech) ids. */
  unlocks: string[];
  /** Completed levels of endless research, by research id. */
  levels: Record<string, number>;
  /** Server time of the report (ms). */
  at: number;
}

const ID = /^[A-Za-z0-9_.:-]{1,100}$/;
const ids = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.length <= 3000 && v.every((x) => typeof x === 'string' && ID.test(x)) ? (v as string[]) : undefined;

/** The doc value as GameProgress, or undefined when it is not one (never trust the shape of synced data). */
export function readGameProgress(v: unknown): GameProgress | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const research = ids(o.research);
  const unlocks = ids(o.unlocks ?? []);
  if (!research || !unlocks || typeof o.game !== 'string' || o.game.length > 40) return undefined;
  const levels: Record<string, number> = {};
  if (o.levels && typeof o.levels === 'object' && !Array.isArray(o.levels)) {
    for (const [k, n] of Object.entries(o.levels as Record<string, unknown>))
      if (ID.test(k) && Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 1_000_000) levels[k] = n as number;
  }
  return { game: o.game, research, unlocks, levels, at: typeof o.at === 'number' && o.at >= 0 && o.at < 8.64e15 ? o.at : 0 };
}

const PUMPJACK = '_base_pumpjack_efficiency';
const MINING = '_base_mining_efficiency';

/**
 * Level of an endless research: its first levels are separate research (`<id>_i`, `<id>_ii`, …) and the
 * endless one counts on from there. Undefined when the game did not report the endless research (the mod could
 * not read levels), so the level set by hand stays.
 */
function endlessLevel(p: GameProgress, id: string): number | undefined {
  if (!(id in p.levels)) return undefined;
  const done = new Set(p.research);
  const manual = ['_i', '_ii', '_iii', '_iv', '_v'].filter((s) => done.has(id + s)).length;
  return manual + p.levels[id];
}

/** Endless research levels the game reported (only those). */
export function gameResearchLevels(p: GameProgress): { pumpjack?: number; mining?: number } {
  const out: { pumpjack?: number; mining?: number } = {};
  const pumpjack = endlessLevel(p, PUMPJACK);
  const mining = endlessLevel(p, MINING);
  if (pumpjack !== undefined) out.pumpjack = pumpjack;
  if (mining !== undefined) out.mining = mining;
  return out;
}

export interface GameLock {
  /** Recipes whose research is not done yet. */
  recipes: ReadonlySet<RecipeId>;
  /** Machines and miners (building ids) that cannot be built yet. */
  buildings: ReadonlySet<string>;
}

const cache = new WeakMap<GameData, WeakMap<GameProgress, GameLock>>();

/** What the game does not allow yet. A recipe without any unlocking research is always available. */
export function gameLock(data: GameData, progress: GameProgress): GameLock {
  let byData = cache.get(data);
  if (!byData) cache.set(data, (byData = new WeakMap()));
  const hit = byData.get(progress);
  if (hit) return hit;
  const done = new Set([...progress.research, ...progress.unlocks]);
  const recipes = new Set<RecipeId>();
  for (const [id, by] of data.unlockedBy ?? []) if (by.length > 0 && !by.some((r) => done.has(r))) recipes.add(id);
  const buildings = new Set<string>();
  const ids = new Set<string>([...[...data.machines.values()].map((m) => m.gameId), ...(data.logistics?.miners.map((m) => m.id) ?? [])]);
  for (const id of ids) {
    const makers = data.producers.get(id) ?? [];
    if (makers.length > 0 && makers.every((r) => recipes.has(r))) buildings.add(id);
  }
  const lock = { recipes, buildings };
  byData.set(progress, lock);
  return lock;
}

/** The lock that applies to a plan, if it follows a game. */
export const planLock = (data: GameData, plan: { game?: GameProgress }): GameLock | undefined =>
  plan.game ? gameLock(data, plan.game) : undefined;

export const isMachineLocked = (lock: GameLock | undefined, m: Machine) => !!lock && lock.buildings.has(m.gameId);
