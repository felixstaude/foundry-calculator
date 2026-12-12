import { describe, expect, it } from 'vitest';
import type { SolveResult } from '../src/core/solver';
import { targetProducer, targetRate } from '../src/core/targets';
import { miniData, plan, solve } from './helpers';

const run = (r: SolveResult, recipeId: string) => r.runs.find((x) => x.recipeId === recipeId);
const balance = (r: SolveResult, itemId: string) => r.items.find((x) => x.itemId === itemId);

// ore -> plate (smelter, 3 s); sand -> plate (smelter, 3 s, 2 sand); plate -> gear (assembler, 6 s, 2 plates);
// plate -> 2 rods (assembler, 2 s); 4 rods -> gear (assembler, 6 s).
const data = miniData([
  { id: 'plate', timeMs: 3000, inputs: [['ore', 1]], outputs: [['plate', 1]], tags: ['smelter'] },
  { id: 'plate_sand', timeMs: 3000, inputs: [['sand', 2]], outputs: [['plate', 1]], tags: ['smelter'] },
  { id: 'gear', timeMs: 6000, inputs: [['plate', 2]], outputs: [['gear', 1]], tags: ['assembler'] },
  { id: 'rod', timeMs: 2000, inputs: [['plate', 1]], outputs: [['rod', 2]], tags: ['assembler'] },
  { id: 'gear_alt', timeMs: 6000, inputs: [['rod', 4]], outputs: [['gear', 1]], tags: ['assembler'] },
]);

describe('machine-count targets', () => {
  it('converts machines of the first enabled recipe to a rate', () => {
    // Assembler III (2x): 10 crafts/min × 2 = 20 gears/min per machine.
    expect(targetProducer(data, plan({}), 'gear')).toMatchObject({ perMachine: 20 });
    expect(targetProducer(data, plan({}), 'gear')!.machine.id).toBe('assembler@2');
    expect(targetRate(data, plan({}), { itemId: 'gear', rate: 1.5, unit: 'machines' })).toBeCloseTo(30);
    expect(targetRate(data, plan({}), { itemId: 'gear', rate: 1.5, unit: 'perMin' })).toBe(1.5);
    expect(targetRate(data, plan({}), { itemId: 'gear', rate: 1.5 })).toBe(1.5);
    // Rods: 2 per craft, 30 crafts/min × 2 speed.
    expect(targetProducer(data, plan({}), 'rod')!.perMachine).toBeCloseTo(120);
  });

  it('follows the chosen tier and disabled recipes', () => {
    expect(targetProducer(data, plan({ tagMachine: { assembler: 'assembler@1' } }), 'gear')!.perMachine).toBeCloseTo(10);
    const alt = targetProducer(data, plan({ disabledRecipes: ['gear'] }), 'gear')!;
    expect(alt.recipe.id).toBe('gear_alt');
    expect(alt.perMachine).toBeCloseTo(20);
    expect(targetProducer(data, plan({}), 'ore')).toBeUndefined();
  });

  it('solves a machine-count target', async () => {
    const r = await solve(data, { targets: [{ itemId: 'gear', rate: 1.5, unit: 'machines' }] });
    expect(r.status).toBe('optimal');
    expect(balance(r, 'gear')!.target).toBeCloseTo(30);
    expect(run(r, 'gear')!.machines).toBeCloseTo(1.5);
    expect(run(r, 'plate')!.machines).toBeCloseTo(3);
  });

  it('mixes units for the same item', async () => {
    const r = await solve(data, {
      targets: [
        { itemId: 'gear', rate: 1, unit: 'machines' },
        { itemId: 'gear', rate: 5 },
      ],
    });
    expect(balance(r, 'gear')!.target).toBeCloseTo(25);
  });

  it('warns when no recipe can make a machine-count target', async () => {
    const r = await solve(data, {
      targets: [{ itemId: 'gear', rate: 2, unit: 'machines' }],
      disabledRecipes: ['gear', 'gear_alt'],
    });
    expect(r.status).toBe('empty');
    expect(r.warnings).toEqual([{ kind: 'no-producer', itemId: 'gear' }]);
  });
});

describe('resource limits', () => {
  it('ignores a limit that is not reached', async () => {
    const r = await solve(data, { targets: [{ itemId: 'gear', rate: 30 }], limits: { ore: 100 } });
    expect(balance(r, 'ore')!.imported).toBeCloseTo(60);
    expect(r.warnings).toEqual([]);
    expect(r.factor).toBeUndefined();
  });

  it('switches to another resource when a limit binds', async () => {
    // 60 plates: 20 from ore (the limit), 40 from sand (80 sand).
    const r = await solve(data, { targets: [{ itemId: 'gear', rate: 30 }], limits: { ore: 20 } });
    expect(balance(r, 'ore')!.imported).toBeCloseTo(20);
    expect(balance(r, 'sand')!.imported).toBeCloseTo(80);
    expect(run(r, 'plate_sand')!.craftsPerMin).toBeCloseTo(40);
    expect(r.warnings).toEqual([]);
  });

  it('reports the limits that make an exact plan infeasible', async () => {
    const r = await solve(data, { targets: [{ itemId: 'gear', rate: 30 }], limits: { ore: 20, sand: 10 } });
    expect(r.status).toBe('optimal');
    // 10 sand give 5 plates; the other 55 come from ore, the cheaper resource, so only its limit breaks.
    expect(r.warnings).toEqual([{ kind: 'limit-exceeded', itemId: 'ore', perMin: 55, limit: 20 }]);
    expect(balance(r, 'gear')!.target).toBeCloseTo(30);
    expect(balance(r, 'sand')!.imported).toBeCloseTo(10);
  });

  it('a zero limit forbids a resource', async () => {
    const r = await solve(data, { targets: [{ itemId: 'gear', rate: 30 }], limits: { ore: 0 } });
    expect(balance(r, 'ore')).toBeUndefined();
    expect(balance(r, 'sand')!.imported).toBeCloseTo(120);
  });
});

describe('maximize mode', () => {
  it('scales the targets as far as the limits allow', async () => {
    // Per unit of k: 1 gear (2 plates) + 2 rods (1 plate) = 3 plates. 30 ore / 3 = 10.
    const r = await solve(data, {
      mode: 'maximize',
      targets: [
        { itemId: 'gear', rate: 1 },
        { itemId: 'rod', rate: 2 },
      ],
      limits: { ore: 30, sand: 0 },
    });
    expect(r.status).toBe('optimal');
    expect(r.factor).toBeCloseTo(10);
    expect(balance(r, 'gear')!.target).toBeCloseTo(10);
    expect(balance(r, 'rod')!.target).toBeCloseTo(20);
    expect(balance(r, 'ore')!.imported).toBeCloseTo(30);
    expect(r.warnings).toEqual([]);
  });

  it('uses every limited resource', async () => {
    // 30 ore → 30 plates, 60 sand → 30 plates: 60 plates = 30 gears.
    const r = await solve(data, { mode: 'maximize', targets: [{ itemId: 'gear', rate: 2 }], limits: { ore: 30, sand: 60 } });
    expect(r.factor).toBeCloseTo(15);
    expect(balance(r, 'gear')!.target).toBeCloseTo(30);
  });

  it('treats machine-count targets as ratios too', async () => {
    // 1 machine = 20 gears/min = 40 ore per k. 30 ore → k = 0.75.
    const r = await solve(data, {
      mode: 'maximize',
      targets: [{ itemId: 'gear', rate: 1, unit: 'machines' }],
      limits: { ore: 30, sand: 0 },
    });
    expect(r.factor).toBeCloseTo(0.75);
    expect(run(r, 'gear')!.machines).toBeCloseTo(0.75);
  });

  it('warns and keeps the rates when nothing limits them', async () => {
    const r = await solve(data, { mode: 'maximize', targets: [{ itemId: 'gear', rate: 30 }], limits: { ore: 30 } });
    // Sand is unlimited.
    expect(r.factor).toBe(1);
    expect(r.warnings).toEqual([{ kind: 'unbounded' }]);
    expect(balance(r, 'gear')!.target).toBeCloseTo(30);
  });

  it('reports factor 0 when a needed resource is forbidden', async () => {
    const r = await solve(data, { mode: 'maximize', targets: [{ itemId: 'gear', rate: 1 }], limits: { ore: 0, sand: 0 } });
    expect(r.status).toBe('optimal');
    expect(r.factor).toBe(0);
    expect(r.runs).toEqual([]);
  });
});
