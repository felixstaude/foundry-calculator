import { POWER_ITEM, type GameData, type Generator } from './model';
import { emptyPlan, type Plan } from './plan';

const DEFAULT_GENERATOR = '_base_turbine_i';

export interface PowerRequest {
  kW: number;
  /** Generator building id; undefined or unknown = first generator. */
  source?: string;
  /** Recipe id of the fuel or steam supply; undefined = whatever is cheapest. */
  supply?: string;
}

export function findGenerator(data: GameData, id: string | undefined): Generator | undefined {
  const list = data.generators ?? [];
  // Default: the classic steam turbine when the data has it, else the first plant.
  return list.find((g) => g.id === id) ?? list.find((g) => g.id === DEFAULT_GENERATOR) ?? list[0];
}

/**
 * The power calculator's plan: produce `kW` of power with one plant type. Machine tiers, disabled
 * recipes and external inputs come from the factory plan, so the fuel chain is built the same way.
 */
export function powerPlan(data: GameData, base: Plan, req: PowerRequest): Plan | undefined {
  const generator = findGenerator(data, req.source);
  if (!generator || !(req.kW > 0)) return undefined;
  const supplies = generator.supplies.map((s) => s.recipeId);
  // The plant itself always runs, even if the factory disabled a recipe of the same name.
  const own = new Set([...generator.recipeIds, ...supplies]);
  const chosen = req.supply && supplies.includes(req.supply) ? req.supply : undefined;
  const others = chosen ? supplies.filter((id) => id !== chosen) : [];
  return {
    ...emptyPlan(),
    inputs: base.inputs,
    disabledRecipes: [...new Set([...base.disabledRecipes.filter((id) => !own.has(id)), ...others])],
    tagMachine: base.tagMachine,
    recipeMachine: base.recipeMachine,
    allowHandCrafting: base.allowHandCrafting,
    ...(base.belt && { belt: base.belt }),
    ...(base.pipe && { pipe: base.pipe }),
    ...(base.minerByItem && { minerByItem: base.minerByItem }),
    ...(base.research && { research: base.research }),
    roundMachines: base.roundMachines,
    targets: [{ itemId: POWER_ITEM, rate: req.kW }],
    powerSource: generator.id,
  };
}
