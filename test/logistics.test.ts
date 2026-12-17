import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { carriersNeeded, minersFor, minersOf, selectedBelt, selectedPipe } from '../src/core/logistics';
import { normalizeLogistics } from '../src/data/normalize';
import { decodeShared, encodeShared } from '../src/state/share';
import { plan } from './helpers';

// Test values only, not game data.
const logistics = normalizeLogistics({
  belts: [
    { id: 'fast', name: 'Fast Belt', itemsPerMinute: 200 },
    { id: 'slow', name: 'Slow Belt', itemsPerMinute: 100 },
  ],
  pipes: [{ id: 'pipe', name: 'Pipe', litersPerMinute: 1000 }],
  miners: [
    { id: 'drill', name: 'Drill', outputs: [{ itemId: 'ore', perMinute: 30 }, { itemId: 'rock', perMinute: 10 }] },
    { id: 'big_drill', name: 'Big Drill', outputs: [{ itemId: 'ore', perMinute: 60 }] },
    { id: 'pump', name: 'Pump', outputs: [{ itemId: 'water', perMinute: 500 }] },
  ],
})!;

describe('logistics data', () => {
  it('normalizes and defaults missing keys', () => {
    expect(logistics.belts.map((b) => b.id)).toEqual(['slow', 'fast']);
    expect(logistics.power).toEqual({});
    expect(normalizeLogistics({})).toEqual({ belts: [], pipes: [], miners: [], power: {}, frackingTowers: [] });
  });

  it('marks liquid intakes as pumps, not miners', () => {
    const l = normalizeLogistics(JSON.parse(readFileSync('test/fixtures/v1/logistics-v0.6.0.29665.json', 'utf8')))!;
    const pumps = l.miners.filter((m) => m.pump).map((m) => m.id);
    expect(pumps).toEqual(['_base_pipe_intake_i', '_base_pipeline_intake_i']);
  });

  it('treats missing or invalid files as unavailable', () => {
    expect(normalizeLogistics(undefined)).toBeUndefined();
    expect(normalizeLogistics({ belts: [{ id: 'x' }] })).toBeUndefined();
    expect(normalizeLogistics('<html>')).toBeUndefined();
  });
});

describe('carriers', () => {
  it('defaults to the fastest tier and honors a choice', () => {
    expect(selectedBelt(logistics, {})?.id).toBe('fast');
    expect(selectedBelt(logistics, { belt: 'slow' })?.id).toBe('slow');
    expect(selectedBelt(logistics, { belt: 'gone' })?.id).toBe('fast');
    expect(selectedPipe(logistics, {})?.id).toBe('pipe');
  });

  it('uses belts for solids and pipes for fluids', () => {
    expect(carriersNeeded(logistics, {}, 300, false)).toMatchObject({ count: 1.5, carrier: { id: 'fast' } });
    expect(carriersNeeded(logistics, { belt: 'slow' }, 300, false)?.count).toBe(3);
    expect(carriersNeeded(logistics, {}, 250, true)).toMatchObject({ count: 0.25, carrier: { id: 'pipe' } });
  });

  it('returns undefined without a matching tier', () => {
    expect(carriersNeeded({ ...logistics, pipes: [] }, {}, 10, true)).toBeUndefined();
  });
});

describe('miners', () => {
  it('lists miners of an item fastest first', () => {
    expect(minersOf(logistics, 'ore').map((m) => m.id)).toEqual(['big_drill', 'drill']);
    expect(minersOf(logistics, 'sand')).toEqual([]);
  });

  it('counts miners for a rate', () => {
    expect(minersFor(logistics, {}, 'ore', 90)).toMatchObject({ count: 1.5, miner: { id: 'big_drill' } });
    expect(minersFor(logistics, { minerByItem: { ore: 'drill' } }, 'ore', 90)?.count).toBe(3);
    expect(minersFor(logistics, { minerByItem: { ore: 'pump' } }, 'ore', 90)?.miner.id).toBe('big_drill');
    expect(minersFor(logistics, {}, 'rock', 25)?.count).toBe(2.5);
    expect(minersFor(logistics, {}, 'sand', 25)).toBeUndefined();
  });
});

describe('plan selections in share links', () => {
  it('roundtrips belt, pipe and miner choices', () => {
    const state = { plan: plan({ belt: 'slow', pipe: 'pipe', minerByItem: { ore: 'drill' } }) };
    expect(decodeShared(encodeShared(state))).toEqual(state);
  });
});

describe('efficiency research', () => {
  const pumpjacks = normalizeLogistics({
    miners: [
      { id: '_base_pumpjack_i', name: 'Pumpjack I', outputs: [{ itemId: 'oil', perMinute: 100 }] },
      { id: 'scoop', name: 'Scoop', research: 'pumpjack', outputs: [{ itemId: 'tar', perMinute: 10 }] },
    ],
  })!;

  it('infers the research kind from the id unless given', () => {
    expect(logistics.miners.map((m) => m.research)).toEqual(['mining', 'mining', 'mining']);
    expect(pumpjacks.miners.map((m) => m.research)).toEqual(['pumpjack', 'pumpjack']);
  });

  it('adds 10 % per Pumpjack Efficiency level to pumpjacks only', () => {
    // 60 ore/min from the big drill; level 5 gives 90/min, so 180/min needs 2.
    // Mining Efficiency does not raise output per minute (game text), so drills ignore it.
    expect(minersFor(logistics, plan({ research: { mining: 5 } }), 'ore', 180)?.count).toBeCloseTo(3);
    expect(minersFor(logistics, plan({ research: { pumpjack: 5 } }), 'ore', 180)?.count).toBeCloseTo(3);
    expect(minersFor(pumpjacks, plan({ research: { pumpjack: 10 } }), 'oil', 400)?.count).toBeCloseTo(2);
  });

  it('survives a share link', () => {
    const p = plan({ research: { mining: 3, pumpjack: 1 } });
    expect(decodeShared(encodeShared({ plan: p }))?.plan.research).toEqual({ mining: 3, pumpjack: 1 });
  });
});
