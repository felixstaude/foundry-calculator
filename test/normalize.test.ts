import { describe, expect, it } from 'vitest';
import { itemName, prettifyId } from '../src/data/normalize';
import { fixtureData } from './loadFixture';
import { miniData } from './helpers';

const data = fixtureData();

describe('prettifyId', () => {
  it('strips the _base_ prefix and capitalizes words', () => {
    expect(prettifyId('_base_xenoferrite_plates')).toBe('Xenoferrite Plates');
    expect(prettifyId('_custom_thing')).toBe('Custom Thing');
  });
  it('keeps roman numerals upper case', () => {
    expect(prettifyId('_base_assembler_iii')).toBe('Assembler III');
    expect(prettifyId('_base_mic_i')).toBe('Mic I');
  });
});

describe('item names', () => {
  it('uses the recipe name of the item', () => {
    expect(data.items.get('_base_admin_bot_i')?.name).toBe('Operator Bot');
  });
  it('prefers unqualified names over alternative recipes', () => {
    expect(data.items.get('_base_xenoferrite_plates')?.name).toBe('Xenoferrite Plates');
    expect(data.items.get('_base_technum_rods')?.name).toBe('Technum Rods');
    expect(data.items.get('_base_explosives_i')?.name).toBe('Explosives');
  });
  it('strips the qualifier when every recipe is an alternative', () => {
    expect(data.items.get('_base_xf_steel_beams')?.name).toBe('Steel Beams');
  });
  it('keeps a qualifier that is part of the only name', () => {
    expect(data.items.get('_base_barrel_empty')?.name).toBe('Barrel (Empty)');
  });
  it('falls back to the prettified id for items without a naming recipe', () => {
    expect(data.items.get('_base_water')?.name).toBe('Water');
    expect(itemName('_base_ore_mineral_rock', [])).toBe('Ore Mineral Rock');
  });
});

describe('items', () => {
  it('detects fluids', () => {
    expect(data.items.get('_base_water')?.isFluid).toBe(true);
    expect(data.items.get('_base_olumite')?.isFluid).toBe(true);
    expect(data.items.get('_base_xenoferrite_plates')?.isFluid).toBe(false);
  });

  it('stores chance outputs as expected value', () => {
    const briquette = data.recipes.get('_base_reactive_briquette_i')!;
    const crystal = briquette.outputs.find((o) => o.itemId === '_base_crystal_i')!;
    expect(crystal).toMatchObject({ amount: 0.05, baseAmount: 1, chance: 0.05 });
    const main = briquette.outputs.find((o) => o.itemId === '_base_reactive_briquette_i')!;
    expect(main).toMatchObject({ amount: 32, baseAmount: 32, chance: 1 });
    const seed = data.recipes.get('_base_tundra_seed_plants')!.outputs[0];
    expect(seed.amount).toBeCloseTo(1.5);
  });

  it.each(['_base_olumite', '_base_water', '_base_biomass', '_base_tundra_seed_plants', '_base_ore_mineral_rock', '_base_crystal_i'])(
    '%s is raw',
    (id) => expect(data.items.get(id)?.isRaw).toBe(true),
  );

  it.each(['_base_xenoferrite_plates', '_base_admin_bot_i', '_base_barrel_empty', '_base_technum_rods', '_base_barrel_olumite', '_base_xeno_crystal_sludge'])(
    '%s is not raw',
    (id) => expect(data.items.get(id)?.isRaw).toBe(false),
  );

  it('marks hand-only recipes', () => {
    expect(data.recipes.get('_base_plumber_tool')?.handOnly).toBe(true);
    expect(data.recipes.get('_base_admin_bot_i')?.handOnly).toBe(false);
  });

  it('indexes producers and consumers', () => {
    expect(data.producers.get('_base_xenoferrite_plates')).toContain('_base_xf_plates_t2');
    expect(data.consumers.get('_base_ore_xenoferrite')).toContain('_base_xf_plates_t2');
  });

  it('sorts machines per tag by speed', () => {
    expect(data.machinesByTag.get('assembler')!.map((m) => m.speed)).toEqual([1, 1.5, 2]);
  });
});

describe('findResources on hand-built data', () => {
  const d = miniData([
    { id: 'seed', timeMs: 1000, inputs: [['seed', 1], ['water', 1, { type: 'fluid' }]], outputs: [['seed', 2]], tags: ['smelter'] },
    { id: 'oil_barrel', timeMs: 1000, inputs: [['oil', 1], ['barrel', 1]], outputs: [['oil_barrel', 1]], tags: ['smelter'] },
    { id: 'drain', timeMs: 1000, inputs: [['oil_barrel', 1]], outputs: [['oil', 1], ['barrel', 1]], tags: ['smelter'] },
    { id: 'barrel', timeMs: 1000, inputs: [['plate', 1]], outputs: [['barrel', 1]], tags: ['assembler'] },
    { id: 'plate', timeMs: 1000, inputs: [['ore', 1]], outputs: [['plate', 1]], tags: ['smelter'] },
  ]);
  it('treats self-multiplying and barrel-loop items as raw', () => {
    expect(d.items.get('seed')?.isRaw).toBe(true);
    expect(d.items.get('oil')?.isRaw).toBe(true);
    expect(d.items.get('ore')?.isRaw).toBe(true);
    expect(d.items.get('water')?.isRaw).toBe(true);
  });
  it('treats items craftable from raw items as intermediates', () => {
    expect(d.items.get('plate')?.isRaw).toBe(false);
    expect(d.items.get('barrel')?.isRaw).toBe(false);
    expect(d.items.get('oil_barrel')?.isRaw).toBe(false);
  });
});
