import { beforeEach, describe, expect, it } from 'vitest';
import { emptyPlan, type Plan } from '../src/core/plan';
import {
  applySettingsEdit,
  diffFlat,
  emptySettings,
  flattenSettings,
  overridesFor,
  pickSettings,
  resolvePlan,
  stripSettings,
  unflattenSettings,
  type Settings,
} from '../src/core/settings';
import { createFactory, migratePersisted } from '../src/state/factories';
import { useStore } from '../src/state/store';

const settings = (s: Partial<Settings>): Settings => ({ ...emptySettings(), ...s });

describe('flat settings', () => {
  it('roundtrips', () => {
    const s = settings({
      disabledRecipes: ['r1', 'r2'],
      enabledAlternatives: ['alt'],
      tagMachine: { smelt: 'm2' },
      recipeMachine: { r3: 'm1' },
      allowHandCrafting: true,
      belt: 'b2',
      minerByItem: { ore: 'drill' },
      research: { pumpjack: 3 },
      coreMining: true,
    });
    expect(unflattenSettings(flattenSettings(s))).toEqual(s);
  });

  it('diffs entry by entry, removed entries as null', () => {
    const a = flattenSettings(settings({ disabledRecipes: ['r1'], belt: 'b1' }));
    const b = flattenSettings(settings({ disabledRecipes: ['r2'], belt: 'b1' }));
    expect(diffFlat(a, b)).toEqual({ 'd:r2': true, 'd:r1': null });
  });
});

describe('shared settings with overrides', () => {
  const shared = settings({ disabledRecipes: ['r1'], tagMachine: { smelt: 'm1' } });

  it('resolves a plan from shared settings and its overrides', () => {
    const plan: Plan = { ...emptyPlan(), overrides: { 'd:r1': null, 't:smelt': 'm2' } };
    const r = resolvePlan(plan, shared);
    expect(r.disabledRecipes).toEqual([]);
    expect(r.tagMachine).toEqual({ smelt: 'm2' });
  });

  it("scope 'all' changes the shared settings and drops this factory's override of that entry", () => {
    const before = settings({ disabledRecipes: [], tagMachine: { smelt: 'm1' } });
    const after = settings({ disabledRecipes: ['r5'], tagMachine: { smelt: 'm1' } });
    const r = applySettingsEdit(shared, { 'd:r1': null, 'd:r5': false }, before, after, 'all');
    expect(r.shared.disabledRecipes).toEqual(['r1', 'r5']);
    expect(r.overrides).toEqual({ 'd:r1': null });
  });

  it("scope 'factory' records an override, and removes it when it equals the shared value again", () => {
    const before = pickSettings(resolvePlan(emptyPlan(), shared));
    const changed = { ...before, tagMachine: { smelt: 'm3' } };
    const r = applySettingsEdit(shared, undefined, before, changed, 'factory');
    expect(r.shared).toBe(shared);
    expect(r.overrides).toEqual({ 't:smelt': 'm3' });
    const back = applySettingsEdit(shared, r.overrides, changed, before, 'factory');
    expect(back.overrides).toBeUndefined();
  });

  it('turns a foreign plan into overrides against the shared settings', () => {
    expect(overridesFor(shared, settings({ disabledRecipes: ['r1'], tagMachine: { smelt: 'm1' } }))).toBeUndefined();
    expect(overridesFor(shared, settings({ tagMachine: { smelt: 'm1' } }))).toEqual({ 'd:r1': null });
  });
});

describe('migration of saved state to shared settings', () => {
  it("takes the active factory's settings as shared and keeps the others' differences as overrides", () => {
    const a = createFactory('A', { ...emptyPlan(), disabledRecipes: ['r1'], belt: 'b2' });
    const b = createFactory('B', { ...emptyPlan(), disabledRecipes: ['r1'] });
    const out = migratePersisted({ factories: [a, b], activeId: a.id }, 2, () => 'Factory 1');
    expect(out.settings.disabledRecipes).toEqual(['r1']);
    expect(out.settings.belt).toBe('b2');
    expect(out.factories[0].plan.overrides).toBeUndefined();
    expect(out.factories[1].plan.overrides).toEqual({ belt: null });
    expect(out.factories[1].plan.disabledRecipes).toEqual([]);
  });
});

describe('store: settings apply to all factories by default', () => {
  const s = () => useStore.getState();
  beforeEach(() => {
    const f = createFactory('Factory 1');
    useStore.setState({ factories: [f], activeId: f.id, plan: f.plan, ownPlan: f.plan, settings: emptySettings(), settingsScope: 'all', history: {}, lang: 'en' });
  });

  it('a recipe switched off in one factory is off in every factory', () => {
    s().toggleRecipe({ id: 'r1' });
    s().newFactory();
    expect(s().plan.disabledRecipes).toEqual(['r1']);
    expect(s().ownPlan.overrides).toBeUndefined();
  });

  it('one factory can deviate, be reset, or make its deviation the shared setting', () => {
    const first = s().activeId;
    s().setSettingsScope('factory');
    s().setBelt('fast');
    expect(s().ownPlan.overrides).toEqual({ belt: 'fast' });
    s().newFactory();
    expect(s().plan.belt).toBeUndefined();
    s().switchFactory(first);
    expect(s().plan.belt).toBe('fast');
    s().resetOverrides();
    expect(s().plan.belt).toBeUndefined();
    s().setBelt('fast');
    s().adoptOverrides();
    expect(s().settings.belt).toBe('fast');
    expect(s().ownPlan.overrides).toBeUndefined();
  });

  it('undo takes back a change of the shared settings', () => {
    s().setAllowHandCrafting(true);
    expect(s().settings.allowHandCrafting).toBe(true);
    s().undo();
    expect(s().settings.allowHandCrafting).toBe(false);
  });

  it('stored factory plans hold no settings of their own', () => {
    s().setTagMachine('smelt', 'm2');
    s().newFactory();
    expect(s().factories[0].plan).toEqual(stripSettings(s().factories[0].plan));
    expect(s().factories[0].plan.tagMachine).toEqual({});
  });
});
