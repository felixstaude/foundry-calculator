import { describe, expect, it } from 'vitest';
import { defaultMachineForTag, machineFor, machinesForRecipe, runPowerKW } from '../src/core/machines';
import type { SolveResult } from '../src/core/solver';
import { normalizeV1 } from '../src/data/normalizeV1';
import { fixtureData, v1FixtureData, v1FixtureFiles } from './loadFixture';
import { plan, solve } from './helpers';

const legacy = fixtureData();
const en = v1FixtureData('en');
const de = v1FixtureData('de');

describe('normalizeV1 names', () => {
  it('uses the localization of the UI language', () => {
    expect(de.items.get('_base_admin_bot_i')?.name).toBe('Bediener-Bot');
    expect(de.items.get('_base_molten_te')?.name).toBe('Geschmolzenes Technum');
    expect(de.recipes.get('_base_barrel_empty')?.name).toBe('Tonne (Leer)');
    expect(de.tagNames.get('assembler')).toBe('Fertiger');
    expect(de.machines.get('_base_assembler_iii')?.name).toBe('Fertiger III');
  });

  it('uses English names in English', () => {
    expect(en.items.get('_base_admin_bot_i')?.name).toBe('Operator Bot');
    expect(en.items.get('_base_water')?.name).toBe('Water');
    expect(en.tagNames.get('crusher')).toBe('Crusher');
  });

  it('falls back to English when a language is missing', () => {
    expect(v1FixtureData('fr').items.get('_base_admin_bot_i')?.name).toBe('Operator Bot');
  });

  it('names the base_station tag, which crafting_tags.json lacks, after its building', () => {
    expect(en.tagNames.get('base_station')).toBe('Drop Pods');
  });
});

describe('normalizeV1 content', () => {
  // Assembly line robots (recipes "al:…", robots and paint) only exist in the v1 export.
  const isAl = (id: string) => id.startsWith('al:');
  const crafted = [...en.recipes.values()].filter((r) => !isAl(r.id));
  const alOnly = new Set(
    [...en.recipes.values()].filter((r) => isAl(r.id)).flatMap((r) => [...r.outputs, ...Object.values(r.machineInputs ?? {}).flat()].map((o) => o.itemId)),
  );

  it('has the same items and recipes as the legacy export', () => {
    expect([...en.items.keys()].filter((id) => !alOnly.has(id) || legacy.items.has(id))).toEqual([...legacy.items.keys()]);
    expect(crafted.map((r) => r.id).sort()).toEqual([...legacy.recipes.keys()].sort());
  });

  it('has the same recipe inputs and outputs, fluids included', () => {
    const sorted = (l: { itemId: string; amount: number }[]) => l.map((x) => [x.itemId, x.amount]).sort();
    for (const r of crafted) {
      const id = r.id;
      const old = legacy.recipes.get(id)!;
      expect(sorted(r.inputs), id).toEqual(sorted(old.inputs));
      expect(sorted(r.outputs), id).toEqual(sorted(old.outputs));
      expect(r.timeMs, id).toBe(old.timeMs);
    }
  });

  it('detects fluids and raw items like the legacy export', () => {
    for (const [id, item] of legacy.items) {
      expect(en.items.get(id)?.isFluid, id).toBe(item.isFluid);
      expect(en.items.get(id)?.isRaw, id).toBe(item.isRaw);
    }
    expect(en.items.get('_base_olumite')).toMatchObject({ isFluid: true, isRaw: true });
  });

  it('keeps fluid amounts in liters', () => {
    const drain = en.recipes.get('_base_barrel_drain_olumite')!;
    expect(drain.outputs.find((o) => o.itemId === '_base_olumite')?.amount).toBe(250);
  });

  it('drops hand crafting from recipes the game hides from it', () => {
    expect(en.recipes.get('_base_pipe_adapter')?.tags).toEqual([]);
  });
});

describe('normalizeV1 machines', () => {
  it('uses building ids and speeds', () => {
    expect(en.machinesByTag.get('assembler')!.map((m) => [m.id, m.speed])).toEqual([
      ['_base_assembler_i', 1],
      ['_base_assembler_ii', 1.5],
      ['_base_assembler_iii', 2],
    ]);
    expect(en.machinesByTag.get('heavy_caster')![0].speed).toBe(32);
  });

  it('gives fixed-recipe buildings the tags of their recipe', () => {
    expect(en.machinesByTag.get('geothermal_generator')?.map((m) => m.id)).toEqual(['_base_geothermal_generator_i']);
    expect(en.machinesByTag.get('npp_fuel_mixer')?.map((m) => m.id)).toEqual(['_base_npp_pressurizer_base']);
    expect(en.machinesByTag.get('base_station')?.map((m) => m.id)).toEqual(['_base_baseStation01']);
  });

  it('adds hand crafting at 3x', () => {
    expect(en.machinesByTag.get('character')).toEqual([expect.objectContaining({ id: 'character', speed: 3 })]);
  });

  it('offers the machines the export lists as producers', () => {
    const file = v1FixtureFiles().recipes as { recipes: { identifier: string; hiddenInCharacterCrafting: boolean; derived: { producers: { machine: string }[] } }[] };
    for (const r of file.recipes) {
      const ids = machinesForRecipe(en, en.recipes.get(r.identifier)!).map((m) => m.id).sort();
      const expected = r.derived.producers.map((p) => p.machine).filter((m) => !(r.hiddenInCharacterCrafting && m === 'character'));
      expect(ids, r.identifier).toEqual(expected.sort());
    }
  });

  it('keeps tier choices saved with legacy machine ids', () => {
    const recipe = en.recipes.get('_base_admin_bot_i')!;
    const p = plan({ tagMachine: { assembler: 'assembler@1.5' }, recipeMachine: {} });
    expect(defaultMachineForTag(en, p, 'assembler')?.id).toBe('_base_assembler_ii');
    expect(machineFor(en, plan({ recipeMachine: { [recipe.id]: 'assembler@1' } }), recipe)?.id).toBe('_base_assembler_i');
    // Unknown ids fall back to the fastest machine.
    expect(machineFor(en, plan({ recipeMachine: { [recipe.id]: 'nope' } }), recipe)?.id).toBe('_base_assembler_iii');
  });
});

describe('normalizeV1 extras', () => {
  it('has power per machine', () => {
    expect(en.power?.get('_base_assembler_iii')).toBe(250);
    expect(en.power?.get('_base_baseStation01')).toBe(0);
    expect(runPowerKW(en, { recipeId: 'x', machineId: '_base_crusher_ii', machines: 2.5, craftsPerMin: 1 })).toBe(500);
    expect(runPowerKW(en, { recipeId: 'x', machineId: 'character', machines: 4, craftsPerMin: 1 })).toBe(0);
    expect(legacy.power).toBeUndefined();
  });

  it('knows which research unlocks a recipe', () => {
    expect(en.unlockedBy?.get('_base_steel_t2')).toContain('_base_advanced_steelmaking');
    expect(de.researchNames?.get('_base_advanced_steelmaking')).toBeTruthy();
    expect(de.researchNames?.get('_base_advanced_steelmaking')).not.toBe(en.researchNames?.get('_base_advanced_steelmaking'));
  });
});

describe('solver results match the legacy export', () => {
  const summary = (r: SolveResult) => ({
    status: r.status,
    runs: r.runs.map((x) => [x.recipeId, round(x.craftsPerMin), round(x.machines)]).sort(),
    items: r.items.map((b) => [b.itemId, round(b.imported), round(b.surplus)]).sort(),
  });
  const round = (n: number) => Math.round(n * 1e6) / 1e6;

  it.each([
    [{ targets: [{ itemId: '_base_admin_bot_i', rate: 10 }] }],
    [{ targets: [{ itemId: '_base_science_pack_iii', rate: 30 }] }],
    [{ targets: [{ itemId: '_base_olumic_acid', rate: 1000 }, { itemId: '_base_xf_steel_beams', rate: 60 }] }],
    [{ targets: [{ itemId: '_base_conveyor_i', rate: 20 }], allowHandCrafting: true }],
  ])('%o', async (p) => {
    // The legacy export knows no alternative recipes, so switch all of them on for the comparison.
    const alternatives = [...en.recipes.values()].filter((r) => r.alternative).map((r) => r.id);
    const [a, b] = await Promise.all([solve(legacy, p), solve(en, { ...p, enabledAlternatives: alternatives })]);
    expect(a.status).toBe('optimal');
    expect(summary(b)).toEqual(summary(a));
  });
});

describe('alternative recipes', () => {
  it('marks side routes, not tiers, and keeps them off by default', async () => {
    const alt = [...en.recipes.values()].filter((r) => r.alternative).map((r) => r.id).sort();
    expect(alt).toEqual(expect.arrayContaining(['_base_ore_technum_crystals', '_base_ore_xenoferrite_crystals']));
    // Plain names with a qualifier ("Battery (Small)", "Barrel (Empty)") are no alternatives.
    const names = alt.map((id) => en.recipes.get(id)!.name);
    expect(names.every((n) => /Alternative|Recycle|Reprocessing|Primitive/.test(n))).toBe(true);
    expect(en.recipes.get('_base_technum_rods_t2')?.alternative ?? false).toBe(false);
    const off = await solve(en, { targets: [{ itemId: '_base_ore_technum', rate: 60 }] });
    expect(off.runs.map((r) => r.recipeId)).not.toContain('_base_ore_technum_crystals');
    const on = await solve(en, { targets: [{ itemId: '_base_ore_technum', rate: 60 }], disabledRecipes: ['_base_ore_technum'], enabledAlternatives: ['_base_ore_technum_crystals'] });
    expect(on.runs.map((r) => r.recipeId)).toContain('_base_ore_technum_crystals');
  });
});

describe('power from logistics.json', () => {
  it('overrides the 0 kW that machines.json has for some buildings', () => {
    const files = { ...v1FixtureFiles(), logistics: { power: { _base_assembler_iii: 300, _unknown_building: 5 } } };
    const data = normalizeV1(files, 'en');
    expect(data.power?.get('_base_assembler_iii')).toBe(300);
    expect(data.power?.has('_unknown_building')).toBe(false);
    expect(data.power?.get('_base_assembler_i')).toBe(en.power?.get('_base_assembler_i'));
  });
});
