import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { POWER_ITEM } from '../src/core/model';
import { normalizeV1 } from '../src/data/normalizeV1';
import { v1FixtureFiles } from './loadFixture';
import { solve } from './helpers';

const logistics = JSON.parse(readFileSync(new URL('./fixtures/v1/logistics-draft-beta.json', import.meta.url), 'utf8'));
const data = normalizeV1({ ...v1FixtureFiles(), logistics }, 'de');
const target = (kW: number) => [{ itemId: POWER_ITEM, rate: kW }];

describe('power plants from logistics.json', () => {
  it('lists the plant types without the reactor buildings', () => {
    const ids = data.generators!.map((g) => g.id);
    expect(ids).toEqual(expect.arrayContaining(['_base_turbine_i', '_base_burner_generator_lvg', '_base_biomass_burner', '_base_solar_panel_ii']));
    expect(ids.some((id) => id.startsWith('_base_npp'))).toBe(false);
    expect(data.items.get(POWER_ITEM)?.name).toBe('Strom (kW)');
  });

  it('steam turbines: 36 MW = 10 turbines and 10 boilers, with fuel and water', async () => {
    const r = await solve(data, { targets: target(36000), powerSource: '_base_turbine_i', disabledRecipes: ['_base_geothermal_generator_internal'] });
    const turbine = r.runs.find((x) => x.recipeId === '_base_turbine_i')!;
    expect(turbine.machines).toBeCloseTo(10);
    const boilers = r.runs.filter((x) => x.recipeId.startsWith('_base_boiler_i:'));
    expect(boilers.reduce((s, x) => s + x.machines, 0)).toBeCloseTo(10);
    const water = r.items.find((i) => i.itemId === '_base_water')!;
    expect(water.consumed).toBeCloseTo(12000);
  });

  it('a chosen fuel sets the fuel rate: coked ignium 3600 kW × 60 / 5500 kJ per boiler', async () => {
    const coke = '_base_boiler_i:_base_coked_ignium';
    const turbine = data.generators!.find((g) => g.id === '_base_turbine_i')!;
    expect(turbine.supplies.map((x) => x.recipeId)).toEqual(expect.arrayContaining([coke, '_base_geothermal_generator_internal']));
    const others = turbine.supplies.map((x) => x.recipeId).filter((id) => id !== coke);
    const r = await solve(data, { targets: target(3600), powerSource: '_base_turbine_i', disabledRecipes: others });
    const boiler = r.runs.find((x) => x.recipeId === coke)!;
    expect(boiler.inputs.find((i) => i.itemId === '_base_coked_ignium')!.perMin).toBeCloseTo((3600 * 60) / 5500);
  });

  it('only the chosen plant type runs', async () => {
    const r = await solve(data, { targets: target(1300), powerSource: '_base_solar_panel_ii' });
    expect(r.runs.map((x) => x.recipeId)).toEqual(['_base_solar_panel_ii']);
    expect(r.runs[0].machines).toBeCloseTo(2);
  });

  it('burner generator uses fuel / efficiency', async () => {
    const r = await solve(data, {
      targets: target(1800),
      powerSource: '_base_burner_generator_lvg',
      disabledRecipes: data.generators!.find((g) => g.id === '_base_burner_generator_lvg')!.supplies
        .filter((f) => !f.recipeId.endsWith(':_base_biomass'))
        .map((f) => f.recipeId),
    });
    const run = r.runs.find((x) => x.recipeId === '_base_burner_generator_lvg:_base_biomass')!;
    expect(run.inputs[0].perMin).toBeCloseTo(((1800 / 0.8) * 60) / 5000);
  });

  it('normal plans never use generators', async () => {
    const r = await solve(data, { targets: [{ itemId: '_base_technum_rods', rate: 60 }] });
    expect(r.runs.some((x) => data.recipes.get(x.recipeId)!.tags.some((t) => t.startsWith('power:')))).toBe(false);
  });
});

describe('power calculator plan', async () => {
  const { powerPlan } = await import('../src/core/power');
  const { emptyPlan } = await import('../src/core/plan');

  it('targets the power item with the chosen plant and supply', async () => {
    const p = powerPlan(data, emptyPlan(), { kW: 7200, source: '_base_turbine_i', supply: '_base_boiler_i:_base_coked_ignium' })!;
    expect(p.targets).toEqual([{ itemId: POWER_ITEM, rate: 7200 }]);
    expect(p.powerSource).toBe('_base_turbine_i');
    expect(p.disabledRecipes).toContain('_base_geothermal_generator_internal');
    expect(p.disabledRecipes).not.toContain('_base_boiler_i:_base_coked_ignium');
    const r = await solve(data, p);
    expect(r.runs.find((x) => x.recipeId === '_base_boiler_i:_base_coked_ignium')!.machines).toBeCloseTo(2);
  });

  it('returns nothing without power or generators', () => {
    expect(powerPlan(data, emptyPlan(), { kW: 0 })).toBeUndefined();
  });
});
