import { describe, expect, it } from 'vitest';
import { consumersOf, filterCodex, producersOf, recipeRates } from '../src/core/codex';
import { fixtureData } from './loadFixture';
import { miniData, plan } from './helpers';

const data = miniData([
  { id: 'plate', timeMs: 3000, inputs: [['ore', 1]], outputs: [['plate', 1], ['slag', 0.5]], tags: ['smelter'] },
  { id: 'gear', timeMs: 6000, inputs: [['plate', 2]], outputs: [['gear', 1]], tags: ['assembler'] },
  { id: 'rod', timeMs: 2000, inputs: [['plate', 1]], outputs: [['rod', 2]], tags: ['assembler'] },
  { id: 'gear_alt', name: 'Alt Gear', timeMs: 6000, inputs: [['rod', 4]], outputs: [['gear', 1]], tags: ['assembler'] },
]);

describe('producersOf / consumersOf', () => {
  it('lists all recipes that make or use an item, sorted by name', () => {
    expect(producersOf(data, 'gear').map((r) => r.id)).toEqual(['gear_alt', 'gear']);
    expect(consumersOf(data, 'plate').map((r) => r.id).sort()).toEqual(['gear', 'rod']);
    expect(producersOf(data, 'ore')).toEqual([]);
    expect(consumersOf(data, 'gear')).toEqual([]);
    expect(producersOf(data, 'slag').map((r) => r.id)).toEqual(['plate']);
  });

  it('includes disabled recipes', () => {
    // The codex shows every recipe; disabling only affects the solver.
    expect(producersOf(data, 'gear')).toHaveLength(2);
  });

  it('works on the real data', () => {
    const real = fixtureData();
    const id = '_base_xenoferrite_plates';
    expect(producersOf(real, id).length).toBeGreaterThan(1);
    expect(consumersOf(real, id).length).toBeGreaterThan(0);
    for (const r of consumersOf(real, id)) expect(r.inputs.some((io) => io.itemId === id)).toBe(true);
  });
});

describe('recipeRates', () => {
  it('uses the fastest machine by default', () => {
    const rates = recipeRates(data, plan({}), data.recipes.get('gear')!);
    expect(rates.machine?.name).toBe('Assembler III');
    expect(rates.craftsPerMin).toBeCloseTo(20); // 10/min × 2
    expect(rates.inputs).toEqual([{ itemId: 'plate', perCraft: 2, perMin: 40 }]);
    expect(rates.outputs).toEqual([{ itemId: 'gear', perCraft: 1, perMin: 20 }]);
  });

  it('follows the machine chosen in the plan', () => {
    const rates = recipeRates(data, plan({ tagMachine: { assembler: 'assembler@1' } }), data.recipes.get('gear')!);
    expect(rates.machine?.name).toBe('Assembler I');
    expect(rates.outputs[0].perMin).toBeCloseTo(10);
  });
});

describe('filterCodex', () => {
  const items = [...data.items.values()];
  it('filters by kind, plan and search', () => {
    expect(filterCodex(items, '', 'raw').map((i) => i.id)).toEqual(['ore']);
    expect(filterCodex(items, 'GEA', 'all').map((i) => i.id)).toEqual(['gear']);
    expect(filterCodex(items, '', 'plan', new Set(['gear', 'rod'])).map((i) => i.id)).toEqual(['gear', 'rod']);
    expect(filterCodex(items, '', 'fluid')).toEqual([]);
    expect(filterCodex(items, '', 'all')).toHaveLength(items.length);
  });

  it('finds fluids in the real data', () => {
    const fluids = filterCodex(fixtureData().items.values(), '', 'fluid');
    expect(fluids.length).toBeGreaterThan(0);
    expect(fluids.every((i) => i.isFluid)).toBe(true);
  });
});
