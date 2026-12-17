import { describe, expect, it } from 'vitest';
import { emptyPlan } from '../src/core/plan';
import { emptySettings } from '../src/core/settings';
import { createFactory } from '../src/state/factories';
import { applyOps, decodeWorkspace, diffDocs, encodeWorkspace, formatCode, normalizeCode, rebaseSnapshot } from '../src/sync/codec';

const ws = () => ({
  settings: { ...emptySettings(), disabledRecipes: ['r1'], belt: 'b2' },
  factories: [
    createFactory('A', { ...emptyPlan(), targets: [{ itemId: 'plate', rate: 30 }], inputs: ['ore'], limits: { ore: 100 }, overrides: { 'd:r1': null, belt: 'b3' } }),
    createFactory('B', { ...emptyPlan(), mode: 'maximize' }, 'assembly'),
  ],
});

describe('group document', () => {
  it('roundtrips a workspace', () => {
    const w = ws();
    expect(decodeWorkspace(encodeWorkspace(w))).toEqual(w);
  });

  it('merges concurrent edits of different entries of the same factory', () => {
    const w = ws();
    const base = encodeWorkspace(w);
    const id = w.factories[0].id;
    const a = diffDocs(base, encodeWorkspace({ ...w, factories: [{ ...w.factories[0], plan: { ...w.factories[0].plan, inputs: ['ore', 'coal'] } }, w.factories[1]] }));
    const b = diffDocs(base, encodeWorkspace({ ...w, settings: { ...w.settings, disabledRecipes: ['r1', 'r2'] } }));
    expect(a).toEqual([[`f|${id}|i|coal`, true]]);
    const merged = decodeWorkspace(applyOps(applyOps(base, a), b));
    expect(merged.factories[0].plan.inputs).toEqual(['ore', 'coal']);
    expect(merged.settings.disabledRecipes).toEqual(['r1', 'r2']);
  });

  it('keeps both targets when two people add one at the same time', () => {
    const w = ws();
    const base = encodeWorkspace(w);
    const f = w.factories[0];
    const add = (itemId: string) =>
      diffDocs(base, encodeWorkspace({ ...w, factories: [{ ...f, plan: { ...f.plan, targets: [...f.plan.targets, { itemId, rate: 5 }] } }, w.factories[1]] }));
    const merged = decodeWorkspace(applyOps(applyOps(base, add('gear')), add('wire')));
    expect(merged.factories[0].plan.targets.map((t) => t.itemId).sort()).toEqual(['gear', 'plate', 'wire']);
  });

  it('reads targets of documents written before per-target keys', () => {
    const w = ws();
    const id = w.factories[0].id;
    const doc = Object.fromEntries(Object.entries(encodeWorkspace(w)).filter(([k]) => !k.startsWith(`f|${id}|t|`)));
    doc[`f|${id}|p|targets`] = [{ itemId: 'plate', rate: 30 }];
    expect(decodeWorkspace(doc).factories[0].plan.targets).toEqual([{ itemId: 'plate', rate: 30 }]);
  });

  it('a factory without name (deleted) disappears', () => {
    const w = ws();
    const id = w.factories[1].id;
    const doc = applyOps(encodeWorkspace(w), [[`f|${id}|name`, null]]);
    expect(decodeWorkspace(doc).factories.map((f) => f.name)).toEqual(['A']);
  });

  it("rebases undo steps onto someone else's change", () => {
    const w = ws();
    const f = w.factories[0];
    const snap = { plan: f.plan, settings: w.settings };
    const out = rebaseSnapshot(snap, f.id, [['s|hand', true], [`f|${f.id}|p|mode`, 'maximize'], ['f|other|name', 'X']]);
    expect(out.settings.allowHandCrafting).toBe(true);
    expect(out.plan.mode).toBe('maximize');
    expect(out.plan.targets).toEqual(f.plan.targets);
  });

  it('reads codes with or without dash, in any case', () => {
    expect(normalizeCode('48213-90577')).toBe('4821390577');
    expect(normalizeCode('482 139 0577')).toBe('4821390577');
    expect(normalizeCode('k7qmx-4pr9t')).toBe('K7QMX4PR9T');
    expect(normalizeCode('K7QMX4PR9')).toBeUndefined();
    expect(normalizeCode('O0000-11111')).toBeUndefined();
    expect(formatCode('K7QMX4PR9T')).toBe('K7QMX-4PR9T');
  });
});
