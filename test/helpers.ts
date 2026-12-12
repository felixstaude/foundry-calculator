import { normalizeGameData } from '../src/data/normalize';
import { emptyPlan, type Plan } from '../src/core/plan';
import { solvePlan, type LpSolver } from '../src/core/solver';
import type { GameData } from '../src/core/model';
import { getHighs } from './loadFixture';

type IO = [id: string, amount: number, extra?: { type?: string; chance?: number }];

export interface MiniRecipe {
  id: string;
  name?: string;
  timeMs: number;
  inputs?: IO[];
  outputs: IO[];
  tags: string[];
}

const io = ([identifier, amount, extra]: IO) => ({ identifier, amount, ...extra });

/** Small hand-built game: smelter (1x), assembler I-III (1x, 1.5x, 2x) and hand crafting (3x). */
export function miniData(recipes: MiniRecipe[]): GameData {
  const machines = {
    'smelter@1': { name: 'Smelter', craftingTags: ['smelter'], craftingSpeedMultiplier: 1 },
    'assembler@1': { name: 'Assembler I', craftingTags: ['assembler'], craftingSpeedMultiplier: 1 },
    'assembler@1.5': { name: 'Assembler II', craftingTags: ['assembler'], craftingSpeedMultiplier: 1.5 },
    'assembler@2': { name: 'Assembler III', craftingTags: ['assembler'], craftingSpeedMultiplier: 2 },
    'character@3': { name: 'Character', craftingTags: ['character'], craftingSpeedMultiplier: 3 },
  };
  const raw = recipes.map((r) => ({
    identifier: r.id,
    name: r.name,
    timeMs: r.timeMs,
    inputs: (r.inputs ?? []).map(io),
    outputs: r.outputs.map(io),
    tags: r.tags,
  }));
  return normalizeGameData('test', { recipes: raw }, { machines }, { tags: [] });
}

export const plan = (p: Partial<Plan>): Plan => ({ ...emptyPlan(), ...p });

export async function solve(data: GameData, p: Partial<Plan>) {
  const highs = (await getHighs()) as unknown as LpSolver;
  return solvePlan(highs, data, plan(p));
}
