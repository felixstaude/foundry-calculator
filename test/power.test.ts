import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { POWER_ITEM } from '../src/core/model';
import { normalizeV1 } from '../src/data/normalizeV1';
import { v1FixtureFiles } from './loadFixture';
import { solve } from './helpers';
import { solarNight } from '../src/core/solar';
import { powerPlan } from '../src/core/power';
import { emptyPlan } from '../src/core/plan';

const logistics = JSON.parse(readFileSync(new URL('./fixtures/v1/logistics-draft-beta.json', import.meta.url), 'utf8'));
const data = normalizeV1({ ...v1FixtureFiles(), logistics }, 'de');
const target = (kW: number) => [{ itemId: POWER_ITEM, rate: kW }];

describe('power plants from logistics.json', () => {
  it('lists the plant types; the HP turbine only when its steam can be made', () => {
    const ids = data.generators!.map((g) => g.id);
    expect(ids).toEqual(expect.arrayContaining(['_base_turbine_i', '_base_burner_generator_lvg', '_base_biomass_burner', '_base_solar_panel_ii']));
    expect(ids).toContain('_base_npp_steam_turbine_base');
    expect(data.items.get(POWER_ITEM)?.name).toBe('Strom (kW)');
  });

  it('steam turbines: 36 MW = 10 turbines and 10 boilers, with fuel and water', async () => {
    const r = await solve(data, { targets: target(36000), powerSource: '_base_turbine_i', disabledRecipes: ['_base_geothermal_generator_internal'] });
    const turbine = r.runs.find((x) => x.recipeId === '_base_turbine_i:run')!;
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
    expect(r.runs.map((x) => x.recipeId)).toEqual(['_base_solar_panel_ii:run']);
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

describe('Update 5 logistics: Xeno reactor chain and core mining', () => {
  const u5 = JSON.parse(readFileSync(new URL('./fixtures/v1/logistics-v0.6.0.29665.json', import.meta.url), 'utf8'));
  const d = normalizeV1({ ...v1FixtureFiles(), logistics: u5 }, 'de');

  it('360 MW from HP turbines: 10 turbines, 1 steam generator, 1 reactor, 2 cooling towers', async () => {
    const r = await solve(d, { targets: target(360000), powerSource: '_base_npp_steam_turbine_base' });
    const count = (id: string) => r.runs.find((x) => x.recipeId === id || x.recipeId === `${id}:run`)?.machines;
    expect(count('_base_npp_steam_turbine_base')).toBeCloseTo(10);
    expect(count('_base_npp_steam_generator_base')).toBeCloseTo(1);
    expect(count('_base_npp_reactor_base')).toBeCloseTo(1);
    expect(count('_base_npp_cooling_tower_base')).toBeCloseTo(2);
    expect(count('_base_npp_press_internal_01')).toBeGreaterThan(0);
  });

  it('core mining adds fracking liquid for the ore vein miners and produces it', async () => {
    const miner = '_base_ore_vein_miner_i';
    const base = { targets: [{ itemId: '_base_ore_mineral_rock', rate: 1600 }], minerByItem: { _base_ore_mineral_rock: miner } };
    const off = await solve(d, base);
    expect(off.coreMining).toBeUndefined();
    const on = await solve(d, { ...base, coreMining: true });
    // 1600 / 160 per miner = 10 miners × 150 L/min.
    expect(on.coreMining).toEqual([{ itemId: '_base_fracking_liquid_i', perMin: 1500 }]);
    expect(on.runs.some((x) => x.recipeId === '_base_fracking_liquid_i')).toBe(true);
    const fl = on.items.find((i) => i.itemId === '_base_fracking_liquid_i')!;
    expect(fl.consumed).toBeCloseTo(1500);
    const eff = await solve(d, { ...base, coreMining: true, research: { mining: 5 } });
    expect(eff.coreMining![0].perMin).toBeCloseTo(1000);
  });
});

describe('unconfirmed miners and whole machines', async () => {
  const { minersFor } = await import('../src/core/logistics');
  const { wholeMachines } = await import('../src/core/machines');
  const u5 = JSON.parse(readFileSync(new URL('./fixtures/v1/logistics-v0.6.0.29665.json', import.meta.url), 'utf8'));
  const d = normalizeV1({ ...v1FixtureFiles(), logistics: u5 }, 'de');

  it('endless miners from pendingMiners mine xeno crystals, marked unverified', () => {
    const m = minersFor(d.logistics!, {}, '_base_crystal_i', 30)!;
    expect(m.miner.id).toBe('_base_endless_miner_crystals_i');
    expect(m.miner.unverified).toBe(true);
    expect(m.count).toBeCloseTo(3);
  });

  it('floating point noise above a whole count is no extra building', () => {
    expect(wholeMachines(1.000002)).toBe(1);
    expect(wholeMachines(1.01)).toBe(2);
    expect(wholeMachines(0.00001)).toBe(1);
    expect(wholeMachines(0)).toBe(0);
  });
});

describe('plants keep apart from their own crafting recipes', () => {
  it('the building is still craftable; the plant recipe gets its own id', () => {
    expect(data.recipes.get('_base_solar_panel_i')!.outputs.map((o) => o.itemId)).toEqual(['_base_solar_panel_i']);
    expect(data.generators!.find((g) => g.id === '_base_solar_panel_i')!.recipeIds).toEqual(['_base_solar_panel_i:run']);
  });

  it('a factory that disabled the crafting recipe or picked its machine still gets solar power', async () => {
    const base = { ...emptyPlan(), disabledRecipes: ['_base_solar_panel_i', '_base_solar_panel_i:run'], recipeMachine: { _base_solar_panel_i: 'x' } };
    const r = await solve(data, powerPlan(data, base, { kW: 3000, source: '_base_solar_panel_i' })!);
    expect(r.runs.map((x) => [x.recipeId, x.machines])).toEqual([['_base_solar_panel_i:run', 10]]);
    expect(r.items.filter((i) => i.imported > 1e-9)).toEqual([]);
  });
});

describe('solar around the clock', () => {
  it('marks solar panels and has wiki fallback values without export data', () => {
    const solar = data.generators!.find((g) => g.id === '_base_solar_panel_ii')!;
    expect(solar.solar).toBe(true);
    expect(data.generators!.find((g) => g.id === '_base_turbine_i')!.solar).toBeUndefined();
    expect(data.solarStorage).toMatchObject({ daySec: 825, nightSec: 975, source: 'wiki' });
    expect(data.solarStorage!.batteries[0]).toMatchObject({ id: '_base_battery_ii', capacityKJ: 1_000_000 });
  });

  // Update 5 values from the game (extractor solarCycle): 843.75 s sun, 956.25 s night.
  const cycle = { daySec: 843.75, nightSec: 956.25 };
  const large: [number, number][] = [[0, 650], [843.75, 650]];
  const small: [number, number][] = [[0, 100], [253.125, 300], [590.625, 300], [843.75, 100]];

  it('large panels: average 304.69 kW, the night needs 956.25 s of the demand', () => {
    const m = solarNight(1000, large, 1_000_000, cycle);
    expect(m.panels).toBeCloseTo(1000 / 304.6875, 2);
    expect(m.batteries).toBeCloseTo(0.95625, 3);
    expect(m.panelsPerBattery).toBeCloseTo(3.43, 2);
    expect(m.peakKW).toBeCloseTo(m.panels * 650, 1);
  });

  it('small panels: average 112.5 kW; dawn and dusk below the demand need more than the night alone', () => {
    const m = solarNight(1000, small, 250_000, cycle);
    expect(m.panels).toBeCloseTo(1000 / 112.5, 2);
    expect(m.batteries * 250_000).toBeGreaterThan(1000 * 956.25);
    expect(m.panels / m.batteries).toBeCloseTo(m.panelsPerBattery, 6);
  });

  it('wiki fallback: about 3.44 large panels per large battery', () => {
    const n = solarNight(298, [[0, 650], [825, 650]], 1_000_000, { daySec: 825, nightSec: 975 });
    expect(n.panelsPerBattery).toBeCloseTo(3.44, 2);
  });

  it('takes batteries and the day cycle from logistics.json when the export has them', () => {
    const d = normalizeV1(
      {
        ...v1FixtureFiles(),
        logistics: {
          ...logistics,
          batteries: [
            { id: '_base_battery_i', name: 'Battery (Small)', capacityKJ: 100_000 },
            { id: '_base_battery_ii', name: 'Battery (Large)', capacityKJ: 1_000_000 },
          ],
          solarCycle: { daySec: 900, nightSec: 900, panels: [{ id: '_base_solar_panel_i', profile: [[0, 100], [900, 100]] }] },
        },
      },
      'de',
    );
    expect(d.solarStorage).toMatchObject({ daySec: 900, nightSec: 900, source: 'data' });
    expect(d.solarStorage!.profiles).toEqual({ _base_solar_panel_i: [[0, 100], [900, 100]] });
    expect(d.solarStorage!.batteries.map((b) => b.id)).toEqual(['_base_battery_ii', '_base_battery_i']);
  });
});
