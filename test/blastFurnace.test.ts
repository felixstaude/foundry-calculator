import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inputsFor } from '../src/core/model';
import { normalizeV1 } from '../src/data/normalizeV1';
import { v1FixtureData, v1FixtureFiles } from './loadFixture';
import { solve } from './helpers';

// Draft logistics.json from the Update 5 beta: final structure, values not yet confirmed in game.
const logistics = JSON.parse(readFileSync(new URL('./fixtures/v1/logistics-draft-beta.json', import.meta.url), 'utf8'));
const data = normalizeV1({ ...v1FixtureFiles(), logistics }, 'de');

describe('blast furnace and converters from logistics.json', () => {
  it('makes molten metals, hot air and air producible', () => {
    for (const id of ['_base_molten_te', '_base_molten_xf', '_base_hot_air', '_base_air']) {
      expect(data.items.get(id)?.isRaw, id).toBe(false);
    }
    expect(v1FixtureData('de').items.get('_base_molten_te')?.isRaw).toBe(true);
  });

  it('has one machine per tower count, with hot air per craft = liters per minute / speed', () => {
    const furnaces = data.machinesByTag.get('blast_furnace')!;
    expect(furnaces.map((m) => m.speed)).toEqual([1, 1.25, 1.5, 1.75, 2]);
    expect(furnaces[4].name).toBe('Hochofen · 5 Türme');
    const mode = data.recipes.get('_base_bfm_te')!;
    const hotAir = (i: number) => inputsFor(mode, furnaces[i].id).find((x) => x.itemId === '_base_hot_air')?.amount;
    expect(hotAir(0)).toBe(216000);
    expect(hotAir(4)).toBe(162000);
  });

  it('solves technum rods down to rubble through crusher and blast furnace', async () => {
    const r = await solve(data, { targets: [{ itemId: '_base_technum_rods', rate: 240 }] });
    const used = r.runs.map((x) => x.recipeId);
    expect(used).toEqual(expect.arrayContaining(['_base_bfm_te', '_base_air_intake_1', '_base_hot_air_stove_base_energy_1']));
    const bf = r.runs.find((x) => x.recipeId === '_base_bfm_te')!;
    // 720 L molten technum per minute; one 5-tower furnace makes 5760 × 2 = 11520 L/min.
    expect(bf.machines).toBeCloseTo(720 / 11520);
    const imported = r.items.filter((i) => i.imported > 0).map((i) => i.itemId);
    expect(imported).not.toContain('_base_molten_te');
    expect(imported).toContain('_base_rubble_technum');
  });

  it('takes converter power from the file', () => {
    expect(data.power?.get('_base_air_intake_1#7')).toBe(1400);
    expect(data.power?.get('_base_hot_air_stove_base_energy_1#2')).toBe(5000);
  });

  it('respects a chosen tower count', async () => {
    const one = data.machinesByTag.get('blast_furnace')![0];
    const r = await solve(data, { targets: [{ itemId: '_base_technum_rods', rate: 240 }], tagMachine: { blast_furnace: one.id } });
    expect(r.runs.find((x) => x.recipeId === '_base_bfm_te')?.machines).toBeCloseTo(720 / 5760);
  });
});
