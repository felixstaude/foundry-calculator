import { describe, expect, it } from 'vitest';
import type { GameData } from '../src/core/model';
import type { SolveResult } from '../src/core/solver';
import { fixtureData } from './loadFixture';
import { miniData, solve } from './helpers';

const data = fixtureData();

const run = (r: SolveResult, recipeId: string) => r.runs.find((x) => x.recipeId === recipeId);
const balance = (r: SolveResult, itemId: string) => r.items.find((x) => x.itemId === itemId);

/** produced + imported = consumed + surplus + target, for every item. */
function expectBalanced(r: SolveResult) {
  for (const b of r.items) {
    expect(b.produced + b.imported, b.itemId).toBeCloseTo(b.consumed + b.surplus + b.target, 6);
  }
}

// ore -> plate (smelter, 3 s) -> gear (assembler, 6 s, 2 plates); slag is a byproduct of plates.
const chain: GameData = miniData([
  { id: 'plate', timeMs: 3000, inputs: [['ore', 1]], outputs: [['plate', 1], ['slag', 0.5]], tags: ['smelter'] },
  { id: 'gear', timeMs: 6000, inputs: [['plate', 2]], outputs: [['gear', 1]], tags: ['assembler'] },
  { id: 'rod', timeMs: 2000, inputs: [['plate', 1]], outputs: [['rod', 2]], tags: ['assembler'] },
  { id: 'gear_alt', timeMs: 6000, inputs: [['rod', 4]], outputs: [['gear', 1]], tags: ['assembler'] },
  { id: 'tool', name: 'Tool', timeMs: 3000, inputs: [['gear', 1]], outputs: [['tool', 1]], tags: ['character'] },
]);

describe('solvePlan on a hand-built chain', () => {
  it('computes exact machine counts', async () => {
    const r = await solve(chain, { targets: [{ itemId: 'gear', rate: 30 }] });
    expect(r.status).toBe('optimal');
    // 30 gears/min, Assembler III (2x): 10 crafts/min * 2 = 20/min per machine.
    expect(run(r, 'gear')).toMatchObject({ machineId: 'assembler@2', craftsPerMin: 30 });
    expect(run(r, 'gear')!.machines).toBeCloseTo(1.5);
    // 60 plates/min, smelter 20/min.
    expect(run(r, 'plate')!.machines).toBeCloseTo(3);
    expect(balance(r, 'ore')!.imported).toBeCloseTo(60);
    expect(run(r, 'gear_alt')).toBeUndefined();
    expectBalanced(r);
  });

  it('uses the tier chosen for the tag', async () => {
    const r = await solve(chain, { targets: [{ itemId: 'gear', rate: 30 }], tagMachine: { assembler: 'assembler@1' } });
    expect(run(r, 'gear')!.machines).toBeCloseTo(3);
  });

  it('sums multiple targets of the same item', async () => {
    const r = await solve(chain, {
      targets: [
        { itemId: 'gear', rate: 10 },
        { itemId: 'gear', rate: 20 },
        { itemId: 'plate', rate: 5 },
      ],
    });
    expect(balance(r, 'gear')!.target).toBeCloseTo(30);
    expect(run(r, 'plate')!.craftsPerMin).toBeCloseTo(65);
  });

  it('reports byproducts as surplus', async () => {
    const r = await solve(chain, { targets: [{ itemId: 'gear', rate: 30 }] });
    expect(balance(r, 'slag')).toMatchObject({ produced: 30, surplus: 30, consumed: 0 });
  });

  it('switches to the alternative when a recipe is disabled', async () => {
    const r = await solve(chain, { targets: [{ itemId: 'gear', rate: 30 }], disabledRecipes: ['gear'] });
    expect(run(r, 'gear')).toBeUndefined();
    expect(run(r, 'gear_alt')!.craftsPerMin).toBeCloseTo(30);
    expect(run(r, 'rod')!.craftsPerMin).toBeCloseTo(60);
    expect(r.warnings).toEqual([]);
  });

  it('imports user inputs instead of producing them', async () => {
    const r = await solve(chain, { targets: [{ itemId: 'gear', rate: 30 }], inputs: ['plate'] });
    expect(run(r, 'plate')).toBeUndefined();
    expect(balance(r, 'plate')!.imported).toBeCloseTo(60);
    expect(r.warnings).toEqual([]);
  });

  it('imports an item without enabled recipes and warns', async () => {
    const r = await solve(chain, { targets: [{ itemId: 'gear', rate: 30 }], disabledRecipes: ['gear', 'gear_alt'] });
    expect(r.runs).toEqual([]);
    expect(r.warnings).toEqual([{ kind: 'imported-intermediate', itemId: 'gear', perMin: 30 }]);
  });

  it('only crafts by hand when allowed', async () => {
    const off = await solve(chain, { targets: [{ itemId: 'tool', rate: 6 }] });
    expect(run(off, 'tool')).toBeUndefined();
    expect(off.warnings).toContainEqual({ kind: 'imported-intermediate', itemId: 'tool', perMin: 6 });

    const on = await solve(chain, { targets: [{ itemId: 'tool', rate: 6 }], allowHandCrafting: true });
    // 3 s at 3x speed: 60 crafts/min per character.
    expect(run(on, 'tool')).toMatchObject({ machineId: 'character@3' });
    expect(run(on, 'tool')!.machines).toBeCloseTo(0.1);
    expect(on.warnings).toEqual([]);
  });

  it('returns empty for a plan without targets', async () => {
    const r = await solve(chain, {});
    expect(r).toMatchObject({ status: 'empty', runs: [], items: [] });
    const zero = await solve(chain, { targets: [{ itemId: 'gear', rate: 0 }] });
    expect(zero.status).toBe('empty');
  });

  it('warns about unknown target items', async () => {
    const r = await solve(chain, { targets: [{ itemId: 'nope', rate: 1 }] });
    expect(r.status).toBe('empty');
    expect(r.warnings).toEqual([{ kind: 'unknown-item', itemId: 'nope' }]);

    const mixed = await solve(chain, { targets: [{ itemId: 'nope', rate: 1 }, { itemId: 'gear', rate: 1 }] });
    expect(mixed.status).toBe('optimal');
    expect(mixed.warnings).toContainEqual({ kind: 'unknown-item', itemId: 'nope' });
  });
});

describe('solvePlan on game data', () => {
  it('solves Operator Bots without importing intermediates', async () => {
    const r = await solve(data, { targets: [{ itemId: '_base_admin_bot_i', rate: 10 }] });
    expect(r.status).toBe('optimal');
    expect(run(r, '_base_admin_bot_i')!.machines).toBeCloseTo(10 / 6);
    expect(r.warnings).toEqual([]);
    for (const b of r.items) if (b.imported > 0) expect(data.items.get(b.itemId)!.isRaw, b.itemId).toBe(true);
    expectBalanced(r);
  });

  it.each(['_base_biomass', '_base_tundra_seed_plants'])('solves self-loop resource %s', async (itemId) => {
    const r = await solve(data, { targets: [{ itemId, rate: 10 }] });
    expect(r.status).toBe('optimal');
    expect(balance(r, itemId)!.target).toBe(10);
    expect(r.warnings).toEqual([]);
    expectBalanced(r);
  });

  it('grows biomass in greenhouses when biomass is not importable for free', async () => {
    // With mineral rock and water supplied for free, growing is cheaper than importing.
    const r = await solve(data, {
      targets: [{ itemId: '_base_biomass', rate: 10 }],
      inputs: ['_base_ore_mineral_rock', '_base_water'],
    });
    const grow = run(r, '_base_biomass');
    expect(grow).toBeDefined();
    expectBalanced(r);
  });

  it('switches recipes when the chosen one is disabled', async () => {
    const target = { itemId: '_base_xenoferrite_plates', rate: 60 };
    const first = await solve(data, { targets: [target] });
    const used = first.runs.filter((x) => data.producers.get(target.itemId)!.includes(x.recipeId)).map((x) => x.recipeId);
    expect(used.length).toBeGreaterThan(0);
    const second = await solve(data, { targets: [target], disabledRecipes: used });
    expect(second.status).toBe('optimal');
    expect(second.runs.some((x) => used.includes(x.recipeId))).toBe(false);
    expect(second.runs.some((x) => data.producers.get(target.itemId)!.includes(x.recipeId))).toBe(true);
  });

  it('imports with a warning when every recipe of an item is disabled', async () => {
    const id = '_base_xenoferrite_plates';
    const r = await solve(data, { targets: [{ itemId: id, rate: 60 }], disabledRecipes: data.producers.get(id)! });
    expect(balance(r, id)!.imported).toBeCloseTo(60);
    expect(r.warnings).toContainEqual({ kind: 'imported-intermediate', itemId: id, perMin: 60 });
  });

  it('solves 30 diverse targets in under a second', async () => {
    await solve(data, { targets: [{ itemId: '_base_admin_bot_i', rate: 1 }] }); // warm up wasm
    const craftable = [...data.items.values()].filter((i) => !i.isRaw && data.producers.has(i.id));
    const step = Math.floor(craftable.length / 30);
    const targets = Array.from({ length: 30 }, (_, k) => ({ itemId: craftable[k * step].id, rate: 5 + k }));
    const t0 = performance.now();
    const r = await solve(data, { targets, allowHandCrafting: true });
    const ms = performance.now() - t0;
    expect(r.status).toBe('optimal');
    expect(new Set(r.items.filter((b) => b.target > 0).map((b) => b.itemId)).size).toBe(30);
    expectBalanced(r);
    expect(ms).toBeLessThan(1000);
  });
});

describe('disabled ingredient recipe', () => {
  it('imports only the missing ingredient, never the enabled target', async () => {
    const r = await solve(data, { targets: [{ itemId: '_base_admin_bot_i', rate: 10 }], disabledRecipes: ['_base_polymer_board'] });
    expect(r.status).toBe('optimal');
    const imported = r.items.filter((i) => i.imported > 0 && !data.items.get(i.itemId)!.isRaw).map((i) => i.itemId);
    expect(imported).toEqual(['_base_polymer_board']);
    expect(run(r, '_base_admin_bot_i')).toBeDefined();
  });
});
