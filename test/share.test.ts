import { compressToEncodedURIComponent } from 'lz-string';
import { describe, expect, it } from 'vitest';
import { decodeShared, encodeShared } from '../src/state/share';
import { plan } from './helpers';

describe('share links', () => {
  it('roundtrips a plan', () => {
    const state = {
      version: 'v0.6.0.26518',
      plan: plan({
        targets: [{ itemId: '_base_admin_bot_i', rate: 12.5 }],
        inputs: ['_base_water'],
        disabledRecipes: ['_base_xf_plates_t1'],
        tagMachine: { assembler: 'assembler@1' },
        recipeMachine: { _base_xf_plates_t1: 'advanced_smelter@1.5' },
        allowHandCrafting: true,
      }),
    };
    const encoded = encodeShared(state);
    expect(encoded).toMatch(/^[A-Za-z0-9+\-$]+$/);
    expect(decodeShared(encoded)).toEqual(state);
  });

  it('fills missing plan fields with defaults', () => {
    const encoded = encodeShared({ plan: { targets: [{ itemId: 'x', rate: 1 }] } as never });
    expect(decodeShared(encoded)?.plan).toEqual(plan({ targets: [{ itemId: 'x', rate: 1 }] }));
  });

  it('roundtrips the planning fields', () => {
    const state = {
      plan: plan({
        targets: [
          { itemId: 'a', rate: 3, unit: 'machines' as const },
          { itemId: 'b', rate: 1, unit: 'perMin' as const },
        ],
        limits: { _base_ore_xenoferrite: 240, _base_water: 0 },
        mode: 'maximize',
        roundMachines: true,
      }),
    };
    expect(decodeShared(encodeShared(state))).toEqual(state);
  });

  it('decodes an old link without the planning fields', () => {
    // Encoded before targets had units and plans had limits, mode or roundMachines.
    const old = compressToEncodedURIComponent(
      JSON.stringify({ v: 1, version: 'v1', plan: { targets: [{ itemId: 'x', rate: 2 }], inputs: [], allowHandCrafting: false } }),
    );
    const decoded = decodeShared(old)!;
    expect(decoded.plan).toEqual(plan({ targets: [{ itemId: 'x', rate: 2 }] }));
    expect(decoded.plan.targets[0].unit).toBeUndefined();
    expect('limits' in decoded.plan || 'mode' in decoded.plan || 'roundMachines' in decoded.plan).toBe(false);
  });

  it('rejects an unknown target unit', () => {
    const bad = compressToEncodedURIComponent(
      JSON.stringify({ v: 1, plan: { targets: [{ itemId: 'x', rate: 2, unit: 'stacks' }] } }),
    );
    expect(decodeShared(bad)).toBeUndefined();
  });

  it.each(['', 'garbage', '%%%', encodeShared({ plan: 5 } as never)])('rejects %j', (s) => {
    expect(decodeShared(s)).toBeUndefined();
  });
});
