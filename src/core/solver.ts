import { inputsFor, POWER_TAG_PREFIX, type GameData, type ItemId, type Machine, type Recipe, type RecipeId } from './model';
import { isRecipeEnabled, type Plan } from './plan';
import { craftsPerMinute, isHandMachine, machineFor } from './machines';
import { planLock } from './gameProgress';
import { coreMiningDemand } from './logistics';
import { targetProducer, targetRates } from './targets';

/** Minimal interface of the HiGHS one-shot API, so the core stays independent of the wasm loader. */
export interface LpSolver {
  solve(
    problem: string,
    options?: Record<string, unknown>,
  ): { Status: string; Columns: Record<string, { Primal: number }> };
}

export interface Flow {
  itemId: ItemId;
  perMin: number;
}

export interface RecipeRun {
  recipeId: RecipeId;
  machineId: string;
  craftsPerMin: number;
  /** Fractional machine count. */
  machines: number;
  inputs: Flow[];
  outputs: Flow[];
}

export interface ItemBalance {
  itemId: ItemId;
  produced: number;
  consumed: number;
  /** Supplied from outside: raw resources, user inputs, or missing recipes. */
  imported: number;
  /** Produced but not consumed and not a target. */
  surplus: number;
  target: number;
}

export type Warning =
  | { kind: 'imported-intermediate'; itemId: ItemId; perMin: number }
  | { kind: 'unknown-item'; itemId: ItemId }
  /** A machine-count target whose item has no enabled, buildable recipe. */
  | { kind: 'no-producer'; itemId: ItemId }
  /** The plan needs more of an item than its limit allows. */
  | { kind: 'limit-exceeded'; itemId: ItemId; perMin: number; limit: number }
  /** Maximize mode without a limit that bounds the targets: solved with factor 1. */
  | { kind: 'unbounded' };

export interface SolveResult {
  status: 'optimal' | 'empty' | 'failed';
  message?: string;
  runs: RecipeRun[];
  items: ItemBalance[];
  warnings: Warning[];
  /** Maximize mode: the factor applied to every target rate (achieved rate = factor × rate). */
  factor?: number;
  /** Core mining: fluid the ore vein miners need, already produced by the plan. */
  coreMining?: Flow[];
}

/** Objective weights. Small recipe cost breaks ties toward fewer crafts; imports of producible items are a last resort. */
export const COSTS = {
  recipe: 1e-4,
  surplus: 1e-3,
  rawSolid: 1,
  rawFluid: 1e-2,
  userInput: 0,
  intermediateImport: 1e5,
  /** Supply above a user limit. Above every other cost, so limits only break when nothing else works. */
  limitExceeded: 1e6,
};

const EPS = 1e-9;

interface Problem {
  lp: string;
  recipes: { recipe: Recipe; machine: Machine; col: string }[];
  itemIds: ItemId[];
}

export interface BuildOptions {
  /** Item rates to produce (default: the plan's targets). In maximize mode these are ratios. */
  rates?: Map<ItemId, number>;
  /** Maximize a factor k on the rates under hard limits, instead of meeting the rates at minimum cost. */
  maximize?: boolean;
  /** Extra consumption that is no target, e.g. fracking liquid for core mining. */
  demand?: Map<ItemId, number>;
}

/**
 * strict: a producible item may only be imported when no enabled recipe makes it. Otherwise the
 * solver could import a finished target instead of the one missing ingredient, since every
 * intermediate import costs the same. The relaxed problem is a fallback for loops that cannot
 * run without an outside source.
 *
 * Limits bound the import column s. In the normal problem an extra, very expensive column e may
 * supply more, so a plan that needs more than a limit still solves and reports which limit broke.
 */
export function buildProblem(data: GameData, plan: Plan, strict = true, options: BuildOptions = {}): Problem {
  const { maximize = false } = options;
  const inputs = new Set(plan.inputs);
  const targets = options.rates ?? targetRates(data, plan);
  const limits = activeLimits(data, plan);

  const recipes: Problem['recipes'] = [];
  const lock = planLock(data, plan);
  for (const recipe of data.recipes.values()) {
    if (!isRecipeEnabled(plan, recipe, lock)) continue;
    if (!powerRecipeAllowed(recipe, plan)) continue;
    const machine = machineFor(data, plan, recipe);
    if (!machine) continue;
    if (isHandMachine(machine) && !plan.allowHandCrafting) continue;
    recipes.push({ recipe, machine, col: `r${recipes.length}` });
  }
  const producible = new Set(recipes.flatMap(({ recipe }) => recipe.outputs.map((o) => o.itemId)));

  // Coefficients per item row.
  const itemIds = [...data.items.keys()];
  const rowIndex = new Map(itemIds.map((id, i) => [id, i]));
  const rows: Map<string, number>[] = itemIds.map(() => new Map());
  for (const { recipe, machine, col } of recipes) {
    for (const o of recipe.outputs) add(rows[rowIndex.get(o.itemId)!], col, o.amount);
    for (const i of inputsFor(recipe, machine.id)) add(rows[rowIndex.get(i.itemId)!], col, -i.amount);
  }

  const obj: string[] = [];
  if (maximize) obj.push(term(1, 'k'));
  else for (const { col } of recipes) obj.push(term(COSTS.recipe, col));
  const cons: string[] = [];
  const bounds: string[] = [];
  itemIds.forEach((id, i) => {
    const item = data.items.get(id)!;
    const importCost = inputs.has(id)
      ? COSTS.userInput
      : item.isRaw
        ? item.isFluid
          ? COSTS.rawFluid
          : COSTS.rawSolid
        : COSTS.intermediateImport;
    const canImport = !strict || importCost !== COSTS.intermediateImport || !producible.has(id);
    const limit = canImport ? limits.get(id) : undefined;
    const lhs = [...rows[i]].map(([col, c]) => term(c, col));
    if (canImport) {
      lhs.push(term(1, `s${i}`));
      if (!maximize) obj.push(term(importCost, `s${i}`));
      if (limit !== undefined) {
        bounds.push(` s${i} <= ${fmt(limit)}`);
        if (!maximize) {
          lhs.push(term(1, `e${i}`));
          obj.push(term(COSTS.limitExceeded, `e${i}`));
        }
      }
    }
    // Fluids count in liters, so the same per-unit surplus cost would weigh them far too heavily.
    if (!maximize) obj.push(term(item.isFluid ? COSTS.surplus * COSTS.rawFluid : COSTS.surplus, `w${i}`));
    lhs.push(term(-1, `w${i}`));
    const rate = (targets.get(id) ?? 0) + (options.demand?.get(id) ?? 0);
    if (maximize && rate > 0) cons.push(` c${i}: ${[...lhs, term(-rate, 'k')].join('\n ')} = 0`);
    else cons.push(` c${i}: ${lhs.join('\n ')} = ${fmt(maximize ? 0 : rate)}`);
  });

  const lp = [
    maximize ? 'Maximize' : 'Minimize',
    ` obj: ${obj.join('\n ')}`,
    'Subject To',
    ...cons,
    ...(bounds.length ? ['Bounds', ...bounds] : []),
    'End',
  ].join('\n');
  return { lp, recipes, itemIds };
}

/** Generator recipes only run for the power calculator's chosen plant type. */
function powerRecipeAllowed(recipe: Recipe, plan: Plan): boolean {
  const tag = recipe.tags.find((t) => t.startsWith(POWER_TAG_PREFIX));
  return !tag || tag.slice(POWER_TAG_PREFIX.length) === plan.powerSource;
}

/** Limits on known items with a finite, non-negative value. */
function activeLimits(data: GameData, plan: Plan): Map<ItemId, number> {
  return new Map(
    Object.entries(plan.limits ?? {}).filter(([id, v]) => data.items.has(id) && Number.isFinite(v) && v >= 0),
  );
}

/**
 * Maximize mode: the largest k such that k × every target rate fits the limits.
 * Undefined when nothing bounds k (no limit on anything the plan uses).
 */
function maxFactor(highs: LpSolver, data: GameData, plan: Plan, rates: Map<ItemId, number>): number | undefined {
  if (activeLimits(data, plan).size === 0) return undefined;
  // Strict only: in the relaxed problem producible items could be imported for free, so k would be unbounded.
  const solution = highs.solve(buildProblem(data, plan, true, { rates, maximize: true }).lp, { output_flag: false });
  if (solution.Status !== 'Optimal') return undefined;
  const k = solution.Columns.k?.Primal ?? 0;
  return Math.abs(k) < EPS ? 0 : k;
}

export function solvePlan(highs: LpSolver, data: GameData, plan: Plan): SolveResult {
  const warnings: Warning[] = [];
  for (const t of plan.targets) {
    if (!data.items.has(t.itemId)) warnings.push({ kind: 'unknown-item', itemId: t.itemId });
  }
  for (const t of plan.targets) {
    if (t.unit === 'machines' && t.rate > 0 && data.items.has(t.itemId) && !targetProducer(data, plan, t.itemId)) {
      warnings.push({ kind: 'no-producer', itemId: t.itemId });
    }
  }
  const baseRates = targetRates(data, plan);
  for (const id of baseRates.keys()) if (!data.items.has(id)) baseRates.delete(id);
  if (baseRates.size === 0) {
    return { status: 'empty', runs: [], items: [], warnings };
  }

  let rates = baseRates;
  let factor: number | undefined;
  let problem: Problem;
  let solution: ReturnType<LpSolver['solve']>;
  let demand: Map<ItemId, number> | undefined;
  try {
    if (plan.mode === 'maximize') {
      factor = maxFactor(highs, data, plan, baseRates);
      if (factor === undefined) {
        warnings.push({ kind: 'unbounded' });
        factor = 1;
      }
      const k = factor;
      rates = new Map([...baseRates].map(([id, r]) => [id, r * k]));
    }
    const run = (demand?: Map<ItemId, number>) => {
      let p = buildProblem(data, plan, true, { rates, demand });
      let sol = highs.solve(p.lp, { output_flag: false });
      if (sol.Status !== 'Optimal') {
        p = buildProblem(data, plan, false, { rates, demand });
        sol = highs.solve(p.lp, { output_flag: false });
      }
      return { p, sol };
    };
    ({ p: problem, sol: solution } = run());
    // Core mining: the fluid for the ore vein miners depends on how much ore the plan mines, so solve
    // again with that demand until it settles (the fracking liquid chain itself mines no ore).
    if (plan.coreMining && data.logistics) {
      for (let i = 0; i < 4 && solution.Status === 'Optimal'; i++) {
        const next = coreMiningDemand(data.logistics, plan, minedRates(data, plan, problem, solution), planLock(data, plan));
        if (sameRates(next, demand)) break;
        demand = next;
        ({ p: problem, sol: solution } = run(demand));
      }
    }
  } catch (e) {
    return { status: 'failed', message: String(e), runs: [], items: [], warnings };
  }
  if (solution.Status !== 'Optimal') {
    return { status: 'failed', message: solution.Status, runs: [], items: [], warnings };
  }
  const value = (col: string) => {
    const v = solution.Columns[col]?.Primal ?? 0;
    return Math.abs(v) < EPS ? 0 : v;
  };

  const runs: RecipeRun[] = [];
  const produced = new Map<ItemId, number>();
  const consumed = new Map<ItemId, number>();
  for (const { recipe, machine, col } of problem.recipes) {
    const x = value(col);
    if (x <= 0) continue;
    const run: RecipeRun = {
      recipeId: recipe.id,
      machineId: machine.id,
      craftsPerMin: x,
      machines: x / craftsPerMinute(recipe, machine),
      inputs: inputsFor(recipe, machine.id).map((i) => ({ itemId: i.itemId, perMin: i.amount * x })),
      outputs: recipe.outputs.map((o) => ({ itemId: o.itemId, perMin: o.amount * x })),
    };
    runs.push(run);
    for (const f of run.outputs) add(produced, f.itemId, f.perMin);
    for (const f of run.inputs) add(consumed, f.itemId, f.perMin);
  }

  const limits = activeLimits(data, plan);
  const items: ItemBalance[] = [];
  problem.itemIds.forEach((id, i) => {
    const overLimit = value(`e${i}`);
    const imported = value(`s${i}`) + overLimit;
    const surplus = value(`w${i}`);
    const p = produced.get(id) ?? 0;
    const c = (consumed.get(id) ?? 0) + (demand?.get(id) ?? 0);
    const target = rates.get(id) ?? 0;
    if (imported === 0 && surplus === 0 && p === 0 && c === 0 && target === 0) return;
    items.push({ itemId: id, produced: p, consumed: c, imported, surplus, target });
    const item = data.items.get(id)!;
    if (imported > EPS && !item.isRaw && !plan.inputs.includes(id)) {
      warnings.push({ kind: 'imported-intermediate', itemId: id, perMin: imported });
    }
    const limit = limits.get(id);
    if (limit !== undefined && overLimit > 1e-6 * Math.max(1, limit)) {
      warnings.push({ kind: 'limit-exceeded', itemId: id, perMin: imported, limit });
    }
  });

  runs.sort((a, b) => b.machines - a.machines);
  const coreMining = demand && [...demand].filter(([, v]) => v > EPS).map(([itemId, perMin]) => ({ itemId, perMin }));
  return {
    status: 'optimal',
    runs,
    items,
    warnings,
    ...(factor !== undefined && { factor }),
    ...(coreMining?.length && { coreMining }),
  };
}

/** Raw items the plan imports and mines itself (not marked as external input). */
function minedRates(data: GameData, plan: Plan, problem: Problem, solution: ReturnType<LpSolver['solve']>): [ItemId, number][] {
  const out: [ItemId, number][] = [];
  problem.itemIds.forEach((id, i) => {
    if (plan.inputs.includes(id) || !data.items.get(id)?.isRaw) return;
    const v = (solution.Columns[`s${i}`]?.Primal ?? 0) + (solution.Columns[`e${i}`]?.Primal ?? 0);
    if (v > EPS) out.push([id, v]);
  });
  return out;
}

function sameRates(a: Map<ItemId, number>, b: Map<ItemId, number> | undefined): boolean {
  if (!b) return a.size === 0;
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (Math.abs(v - (b.get(k) ?? 0)) > 1e-6 * Math.max(1, v)) return false;
  return true;
}

function add<K>(map: Map<K, number>, key: K, v: number) {
  map.set(key, (map.get(key) ?? 0) + v);
}

function term(coef: number, col: string): string {
  return `${coef < 0 ? '-' : '+'} ${fmt(Math.abs(coef))} ${col}`;
}

/** Plain decimal notation; the LP reader does not need exponents for our magnitudes. */
export function fmt(n: number): string {
  if (n === 0) return '0';
  const s = Math.abs(n) >= 1e-6 ? n.toFixed(12) : n.toExponential(12);
  return s.includes('.') && !s.includes('e') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}
