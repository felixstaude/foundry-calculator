import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runPowerKW } from '../src/core/machines';
import { normalizeV1 } from '../src/data/normalizeV1';
import { metalLineId, paintedLineId } from '../src/data/assemblyLine';
import { solve } from './helpers';
import { v1FixtureData, v1FixtureFiles } from './loadFixture';

const en = v1FixtureData('en');
const de = v1FixtureData('de');
const update5 = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixtures/v1/assembly_line-v0.6.0.29665.json', import.meta.url)), 'utf8'),
);

describe('assembly line recipes', () => {
  it('turns each robot into a recipe at the rate of one line', () => {
    const recipe = en.recipes.get('al:_base_mining_robot_i')!;
    expect(recipe.outputs).toMatchObject([{ itemId: '_base_mining_robot_i', amount: 1 }]);
    expect(recipe.inputs.map((i) => [i.itemId, i.amount])).toEqual([
      ['_base_mining_robot_01_arm', 2],
      ['_base_mining_robot_01_head', 1],
      ['_base_mining_robot_01_leg', 2],
      ['_base_mining_robot_01_torso', 1],
    ]);
    // 31.8584 robots per minute from one start.
    expect((60000 / recipe.timeMs) * 1).toBeCloseTo(31.8584, 4);
    expect(recipe.energyKJ).toBe(3975);
    expect(recipe.machineInputs?.[paintedLineId('_base_al')]).toMatchObject([{ itemId: '_base_paint', amount: 100 }]);
    expect(en.producers.get('_base_mining_robot_i')).toEqual(['al:_base_mining_robot_i']);
    expect(en.items.get('_base_mining_robot_i')?.isRaw).toBe(false);
    expect(en.unlockedBy?.get('al:_base_mining_robot_i')).toEqual(['_base_mining_robot_i']);
  });

  it('offers a metal and a painted line, metal by default', () => {
    const list = en.machinesByTag.get('al:_base_al')!;
    expect(list.map((m) => m.id)).toEqual([paintedLineId('_base_al'), metalLineId('_base_al')]);
    expect(de.machines.get(metalLineId('_base_al'))?.name).toMatch(/Metall/);
    expect(de.recipes.get('al:_base_mining_robot_i')?.name).toBe(de.items.get('_base_mining_robot_i')?.name);
  });

  it('lists the producer steps in a buildable order, weld after attach', () => {
    const line = en.assemblyLines!.get('al:_base_mining_robot_i')!;
    expect(line.steps).toHaveLength(10);
    const ids = line.steps.map((s) => s.id);
    expect(ids.indexOf('_mir01_weldArmLeft')).toBe(ids.indexOf('_mir01_attachArmLeft') + 1);
    expect(line.steps.filter((s) => s.items.length).map((s) => s.items[0].itemId)).toContain('_base_mining_robot_01_head');
    expect(line.endCapacity).toBe(400);
    expect(line.painterKJ).toBe(425);
  });

  it('uses energy per robot for power, not per whole line', async () => {
    const r = await solve(en, { targets: [{ itemId: '_base_mining_robot_i', rate: 10 }] });
    expect(r.status).toBe('optimal');
    const run = r.runs.find((x) => x.recipeId === 'al:_base_mining_robot_i')!;
    expect(run.machineId).toBe(metalLineId('_base_al'));
    expect(run.machines).toBeCloseTo(10 / 31.8584, 4);
    // 3975 kJ × 10 / 60 s
    expect(runPowerKW(en, run, true)).toBeCloseTo(662.5, 3);
    // Parts come from their normal assembler recipes.
    expect(r.runs.some((x) => x.outputs.some((o) => o.itemId === '_base_mining_robot_01_arm'))).toBe(true);
  });

  it('needs paint on the painted line', async () => {
    const r = await solve(en, {
      targets: [{ itemId: '_base_mining_robot_i', rate: 10 }],
      tagMachine: { 'al:_base_al': paintedLineId('_base_al') },
    });
    const run = r.runs.find((x) => x.recipeId === 'al:_base_mining_robot_i')!;
    expect(run.inputs.find((i) => i.itemId === '_base_paint')?.perMin).toBeCloseTo(1000);
  });

  it('skips line types without buildings (Update 5 small line)', () => {
    const data = normalizeV1({ ...v1FixtureFiles(), assemblyLine: update5 }, 'en');
    expect(data.recipes.has('al:_base_mining_robot_i')).toBe(true);
    expect(data.recipes.has('al:_base_transport_bot_ii')).toBe(false);
    expect(data.tagNames.get('al:_base_al')).toBe('Large Assembly Line');
  });

  it('ignores a missing or broken assembly_line.json', () => {
    expect(normalizeV1({ ...v1FixtureFiles(), assemblyLine: undefined }, 'en').assemblyLines).toBeUndefined();
    expect(normalizeV1({ ...v1FixtureFiles(), assemblyLine: { objects: 'x' } }, 'en').assemblyLines).toBeUndefined();
  });
});
