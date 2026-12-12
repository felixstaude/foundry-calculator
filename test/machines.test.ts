import { describe, expect, it } from 'vitest';
import { craftsPerMinute, machineFor, machinesForRecipe } from '../src/core/machines';
import { fixtureData } from './loadFixture';
import { plan } from './helpers';

const data = fixtureData();
const recipe = (id: string) => data.recipes.get(id)!;

describe('machineFor', () => {
  it('defaults to the fastest tier of the first tag', () => {
    expect(machineFor(data, plan({}), recipe('_base_admin_bot_i'))?.id).toBe('assembler@2');
  });

  it('uses the tier chosen for the tag', () => {
    const p = plan({ tagMachine: { assembler: 'assembler@1' } });
    expect(machineFor(data, p, recipe('_base_admin_bot_i'))?.id).toBe('assembler@1');
  });

  it('lets a recipe override beat the tag choice', () => {
    const p = plan({ tagMachine: { assembler: 'assembler@1' }, recipeMachine: { _base_admin_bot_i: 'assembler@1.5' } });
    expect(machineFor(data, p, recipe('_base_admin_bot_i'))?.id).toBe('assembler@1.5');
  });

  it('can switch a multi-tag recipe to a machine of another tag', () => {
    const r = recipe('_base_xf_plates_t1');
    expect(machineFor(data, plan({}), r)?.id).toBe('smelter@1');
    const p = plan({ recipeMachine: { [r.id]: 'advanced_smelter@1.5' } });
    expect(machineFor(data, p, r)?.id).toBe('advanced_smelter@1.5');
  });

  it('ignores overrides that cannot run the recipe', () => {
    const p = plan({ recipeMachine: { _base_admin_bot_i: 'smelter@1' }, tagMachine: { assembler: 'nope' } });
    expect(machineFor(data, p, recipe('_base_admin_bot_i'))?.id).toBe('assembler@2');
  });

  it('runs hand-only recipes by hand', () => {
    expect(machineFor(data, plan({}), recipe('_base_plumber_tool'))?.id).toBe('character@3');
  });

  it('lists hand crafting last', () => {
    const list = machinesForRecipe(data, recipe('_base_logistics_tower_i'));
    expect(list.at(-1)?.id).toBe('character@3');
    expect(list.slice(0, -1).every((m) => m.tags.includes('assembler'))).toBe(true);
  });
});

it('craftsPerMinute scales with speed', () => {
  const r = recipe('_base_admin_bot_i'); // 20 s
  expect(craftsPerMinute(r, data.machines.get('assembler@1')!)).toBeCloseTo(3);
  expect(craftsPerMinute(r, data.machines.get('assembler@2')!)).toBeCloseTo(6);
});
