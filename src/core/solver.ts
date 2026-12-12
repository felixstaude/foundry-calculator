import type { GameData, ItemId, Machine, Recipe, RecipeId } from './model';
import type { Plan } from './plan';
import { craftsPerMinute, isHandMachine, machineFor } from './machines';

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
  | { kind: 'unknown-item'; itemId: ItemId };

export interface SolveResult {
  status: 'optimal' | 'empty' | 'failed';
  message?: string;
  runs: RecipeRun[];
  items: ItemBalance[];
  warnings: Warning[];
}

/** Objective weights. Small recipe cost breaks ties toward fewer crafts; imports of producible items are a last resort. */
export const COSTS = {
  recipe: 1e-4,
  surplus: 1e-3,
  rawSolid: 1,
  rawFluid: 1e-2,
  userInput: 0,
  intermediateImport: 1e5,
};

const EPS = 1e-9;

interface Problem {
  lp: string;
  recipes: { recipe: Recipe; machine: Machine; col: string }[];
  itemIds: ItemId[];
}

/**
 * strict: a producible item may only be imported when no enabled recipe makes it. Otherwise the
 * solver could import a finished target instead of the one missing ingredient, since every
 * intermediate import costs the same. The relaxed problem is a fallback for loops that cannot
 * run without an outside source.
 */
export function buildProblem(data: GameData, plan: Plan, strict = true): Problem {
  const disabled = new Set(plan.disabledRecipes);
  const inputs = new Set(plan.inputs);
  const targets = new Map<ItemId, number>();
  for (const t of plan.targets) {
    if (t.rate > 0) targets.set(t.itemId, (targets.get(t.itemId) ?? 0) + t.rate);
  }

  const recipes: Problem['recipes'] = [];
  for (const recipe of data.recipes.values()) {
    if (disabled.has(recipe.id)) continue;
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
  for (const { recipe, col } of recipes) {
    for (const o of recipe.outputs) add(rows[rowIndex.get(o.itemId)!], col, o.amount);
    for (const i of recipe.inputs) add(rows[rowIndex.get(i.itemId)!], col, -i.amount);
  }

  const obj: string[] = [];
  for (const { col } of recipes) obj.push(term(COSTS.recipe, col));
  const cons: string[] = [];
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
    if (canImport) obj.push(term(importCost, `s${i}`));
    obj.push(term(COSTS.surplus, `w${i}`));
    const lhs = [...rows[i]].map(([col, c]) => term(c, col));
    if (canImport) lhs.push(term(1, `s${i}`));
    lhs.push(term(-1, `w${i}`));
    cons.push(` c${i}: ${lhs.join('\n ')} = ${fmt(targets.get(id) ?? 0)}`);
  });

  const lp = ['Minimize', ` obj: ${obj.join('\n ')}`, 'Subject To', ...cons, 'End'].join('\n');
  return { lp, recipes, itemIds };
}

export function solvePlan(highs: LpSolver, data: GameData, plan: Plan): SolveResult {
  const warnings: Warning[] = [];
  for (const t of plan.targets) {
    if (!data.items.has(t.itemId)) warnings.push({ kind: 'unknown-item', itemId: t.itemId });
  }
  if (!plan.targets.some((t) => t.rate > 0 && data.items.has(t.itemId))) {
    return { status: 'empty', runs: [], items: [], warnings };
  }

  let problem = buildProblem(data, plan);
  let solution: ReturnType<LpSolver['solve']>;
  try {
    solution = highs.solve(problem.lp, { output_flag: false });
    if (solution.Status !== 'Optimal') {
      problem = buildProblem(data, plan, false);
      solution = highs.solve(problem.lp, { output_flag: false });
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
      inputs: recipe.inputs.map((i) => ({ itemId: i.itemId, perMin: i.amount * x })),
      outputs: recipe.outputs.map((o) => ({ itemId: o.itemId, perMin: o.amount * x })),
    };
    runs.push(run);
    for (const f of run.outputs) add(produced, f.itemId, f.perMin);
    for (const f of run.inputs) add(consumed, f.itemId, f.perMin);
  }

  const targetMap = new Map<ItemId, number>();
  for (const t of plan.targets) if (t.rate > 0) add(targetMap, t.itemId, t.rate);

  const items: ItemBalance[] = [];
  problem.itemIds.forEach((id, i) => {
    const imported = value(`s${i}`);
    const surplus = value(`w${i}`);
    const p = produced.get(id) ?? 0;
    const c = consumed.get(id) ?? 0;
    const target = targetMap.get(id) ?? 0;
    if (imported === 0 && surplus === 0 && p === 0 && c === 0 && target === 0) return;
    items.push({ itemId: id, produced: p, consumed: c, imported, surplus, target });
    const item = data.items.get(id)!;
    if (imported > EPS && !item.isRaw && !plan.inputs.includes(id)) {
      warnings.push({ kind: 'imported-intermediate', itemId: id, perMin: imported });
    }
  });

  runs.sort((a, b) => b.machines - a.machines);
  return { status: 'optimal', runs, items, warnings };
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
