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

  it.each(['', 'garbage', '%%%', encodeShared({ plan: 5 } as never)])('rejects %j', (s) => {
    expect(decodeShared(s)).toBeUndefined();
  });
});
