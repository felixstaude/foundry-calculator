import { emptySettings } from '../src/core/settings';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyPlan } from '../src/core/plan';
import {
  createFactory,
  exportFactories,
  importFactories,
  kindOf,
  mergeParts,
  partFactory,
  splitParts,
  migratePersisted,
  neighbourAfterDelete,
  nextFactoryName,
  sanitizePersisted,
  uniqueName,
} from '../src/state/factories';
import { COALESCE_MS, emptyHistory, HISTORY_LIMIT, recordEdit, redoEdit, undoEdit } from '../src/state/history';
import { syncedFactories, useStore } from '../src/state/store';
import { plan } from './helpers';

const firstName = (lang?: string) => (lang === 'de' ? 'Fabrik 1' : 'Factory 1');
const withTarget = (itemId: string, rate = 60) => plan({ targets: [{ itemId, rate }] });

describe('factory helpers', () => {
  it('picks the next free name', () => {
    const fs = [createFactory('Fabrik 1'), createFactory('Fabrik 3')];
    expect(nextFactoryName(fs, 'Fabrik')).toBe('Fabrik 4');
    expect(nextFactoryName([createFactory('Fabrik 1')], 'Fabrik')).toBe('Fabrik 2');
    expect(uniqueName(fs, 'Fabrik 1')).toBe('Fabrik 1 (2)');
    expect(uniqueName(fs, 'Neu')).toBe('Neu');
  });

  it('selects a neighbour after delete', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((n) => ({ ...createFactory(n), id: n }));
    expect(neighbourAfterDelete([a, b, c], 'b')).toBe('c');
    expect(neighbourAfterDelete([a, b, c], 'c')).toBe('b');
    expect(neighbourAfterDelete([a], 'a')).toBeUndefined();
  });
});

describe('persisted state migration', () => {
  it('moves the v1 plan into the first factory', () => {
    const v1 = { version: 'v0.6.0.26518', lang: 'de', plan: withTarget('_base_science_pack_i', 30) };
    const v2 = migratePersisted(v1, 1, firstName);
    expect(v2.version).toBe('v0.6.0.26518');
    expect(v2.lang).toBe('de');
    expect(v2.factories).toHaveLength(1);
    expect(v2.factories[0]).toMatchObject({ name: 'Fabrik 1', plan: withTarget('_base_science_pack_i', 30) });
    expect(v2.activeId).toBe(v2.factories[0].id);
  });

  it('fills defaults and survives missing or broken plans', () => {
    expect(migratePersisted({ lang: 'en' }, 1, firstName).factories[0]).toMatchObject({ name: 'Factory 1', plan: emptyPlan() });
    expect(migratePersisted({ plan: { targets: 'x' } }, 1, firstName).factories[0].plan).toEqual(emptyPlan());
    expect(migratePersisted(undefined, 0, firstName).factories).toHaveLength(1);
    expect(migratePersisted({ plan: { targets: [{ itemId: 'a', rate: 1 }] } }, 1, firstName).factories[0].plan).toEqual(
      withTarget('a', 1),
    );
  });

  it('drops invalid factories and repairs activeId', () => {
    const good = createFactory('A', withTarget('a'));
    const s = sanitizePersisted({ factories: [{ id: 1 }, good], activeId: 'gone' }, firstName);
    expect(s.factories).toEqual([good]);
    expect(s.activeId).toBe(good.id);
    expect(sanitizePersisted({ factories: [] }, firstName).factories).toHaveLength(1);
  });
});

describe('export and import', () => {
  it('roundtrips and adds with unique names and fresh ids', () => {
    const fs = [createFactory('A', withTarget('a', 5)), createFactory('B')];
    const r = importFactories(exportFactories(fs), fs);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.factories.map((f) => f.name)).toEqual(['A (2)', 'B (2)']);
    expect(r.factories[0].plan).toEqual(withTarget('a', 5));
    expect(r.factories.map((f) => f.id)).not.toContain(fs[0].id);
  });

  it.each([
    ['not json', '{'],
    ['wrong kind', JSON.stringify({ kind: 'x', v: 1, factories: [{ name: 'a', plan: {} }] })],
    ['no factories', JSON.stringify({ kind: 'foundry-calculator/factories', v: 1, factories: [] })],
    ['bad plan', JSON.stringify({ kind: 'foundry-calculator/factories', v: 1, factories: [{ name: 'a', plan: { targets: [{ itemId: 1 }] } }] })],
    ['empty name', JSON.stringify({ kind: 'foundry-calculator/factories', v: 1, factories: [{ name: ' ', plan: {} }] })],
  ])('rejects %s', (_, text) => {
    expect(importFactories(text, []).ok).toBe(false);
  });
});

describe('history helpers', () => {
  const p = (n: number) => ({ plan: withTarget('x', n), settings: emptySettings() });

  it('coalesces edits within the window', () => {
    let h = recordEdit(emptyHistory(), p(1), 1000);
    h = recordEdit(h, p(2), 1000 + COALESCE_MS - 1);
    h = recordEdit(h, p(3), 1000 + 2 * COALESCE_MS - 2);
    expect(h.past).toEqual([p(1)]);
    h = recordEdit(h, p(4), 1000 + 4 * COALESCE_MS);
    expect(h.past).toEqual([p(1), p(4)]);
  });

  it('is capped', () => {
    let h = emptyHistory();
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) h = recordEdit(h, p(i), i * 1000);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    expect(h.past[0]).toEqual(p(20));
  });

  it('undoes and redoes', () => {
    const h = recordEdit(emptyHistory(), p(1), 0);
    const u = undoEdit(h, p(2))!;
    expect(u.state).toEqual(p(1));
    const r = redoEdit(u.history, u.state)!;
    expect(r.state).toEqual(p(2));
    expect(undoEdit(emptyHistory(), p(1))).toBeUndefined();
    expect(redoEdit(h, p(1))).toBeUndefined();
  });
});

describe('store', () => {
  const s = () => useStore.getState();
  let now = 0;

  beforeEach(() => {
    vi.useFakeTimers();
    now += 10_000;
    vi.setSystemTime(now);
    const f = createFactory('Factory 1');
    useStore.setState({ factories: [f], activeId: f.id, plan: f.plan, ownPlan: f.plan, settings: emptySettings(), settingsScope: 'all', history: {}, lang: 'en' });
  });
  const later = () => {
    now += COALESCE_MS * 2;
    vi.setSystemTime(now);
  };

  it('switches modes: each mode has its own factories and returns to the last one', () => {
    s().addTarget('plate');
    const craft = s().activeId;
    s().setMode('assembly');
    const al = s().activeId;
    expect(al).not.toBe(craft);
    expect(kindOf(s().factories.find((f) => f.id === al))).toBe('assembly');
    expect(s().plan.targets).toEqual([]);
    s().newFactory();
    const al2 = s().activeId;
    expect(kindOf(s().factories.find((f) => f.id === al2))).toBe('assembly');
    s().setMode('crafting');
    expect(s().activeId).toBe(craft);
    expect(s().plan.targets[0].itemId).toBe('plate');
    s().setMode('assembly');
    expect(s().activeId).toBe(al2);
    // Deleting stays in the mode while it has factories left.
    s().deleteFactory(al2);
    expect(s().activeId).toBe(al);
  });

  it('creates, switches, renames, duplicates and deletes factories', () => {
    s().addTarget('a');
    const first = s().activeId;
    s().newFactory();
    expect(s().factories.map((f) => f.name)).toEqual(['Factory 1', 'Factory 2']);
    expect(s().plan).toEqual(emptyPlan());
    s().addTarget('b');

    s().switchFactory(first);
    expect(s().plan.targets.map((t) => t.itemId)).toEqual(['a']);
    expect(syncedFactories(s())[1].plan.targets.map((t) => t.itemId)).toEqual(['b']);

    s().renameFactory(first, '  Science  ');
    s().renameFactory(first, '   ');
    expect(s().factories[0].name).toBe('Science');

    s().duplicateFactory(first);
    expect(s().factories.map((f) => f.name)).toEqual(['Science', 'Science (copy)', 'Factory 2']);
    expect(s().plan.targets.map((t) => t.itemId)).toEqual(['a']);
    s().addTarget('c');
    expect(s().factories[0].plan.targets).toHaveLength(1);

    const copy = s().activeId;
    s().deleteFactory(copy);
    expect(s().factories.map((f) => f.name)).toEqual(['Science', 'Factory 2']);
    expect(s().activeId).toBe(s().factories[1].id);
    expect(s().plan.targets.map((t) => t.itemId)).toEqual(['b']);

    s().deleteFactory(s().factories[0].id);
    s().deleteFactory(s().factories[0].id);
    expect(s().factories).toHaveLength(1);
    expect(s().plan).toEqual(emptyPlan());
  });

  it('keeps undo history per factory and coalesces rapid edits', () => {
    s().addTarget('a');
    later();
    s().setTarget(0, { itemId: 'a', rate: 1 });
    s().setTarget(0, { itemId: 'a', rate: 12 });
    s().setTarget(0, { itemId: 'a', rate: 120 });
    later();
    const first = s().activeId;
    s().newFactory();
    s().addTarget('b');
    s().undo();
    expect(s().plan.targets).toEqual([]);
    s().redo();
    expect(s().plan.targets).toEqual([{ itemId: 'b', rate: 60 }]);

    s().switchFactory(first);
    expect(s().plan.targets).toEqual([{ itemId: 'a', rate: 120 }]);
    s().undo();
    expect(s().plan.targets).toEqual([{ itemId: 'a', rate: 60 }]);
    s().undo();
    expect(s().plan.targets).toEqual([]);
    s().undo();
    expect(s().plan.targets).toEqual([]);
    s().redo();
    s().redo();
    expect(s().plan.targets).toEqual([{ itemId: 'a', rate: 120 }]);
  });

  it('a new edit after undo clears redo', () => {
    s().addTarget('a');
    later();
    s().undo();
    s().addTarget('b');
    s().redo();
    expect(s().plan.targets.map((t) => t.itemId)).toEqual(['b']);
  });

  it('adds imported factories and switches to the first', () => {
    const r = importFactories(exportFactories([createFactory('X', withTarget('x'))]), s().factories);
    if (!r.ok) throw new Error(r.error);
    s().addFactories(r.factories);
    expect(s().factories.map((f) => f.name)).toEqual(['Factory 1', 'X']);
    expect(s().plan).toEqual(withTarget('x'));
  });
});

describe('factory tab titles', async () => {
  const { factoryTitle } = await import('../src/state/factories');
  const { emptyPlan } = await import('../src/core/plan');
  const plan = (...ids: string[]) => ({ ...emptyPlan(), targets: ids.map((itemId) => ({ itemId, rate: 60 })) });
  const name = (id: string) => id.toUpperCase();
  it('shows the outputs for default names and keeps chosen names', () => {
    expect(factoryTitle({ name: 'Fabrik 2', plan: plan() }, name)).toBe('Fabrik 2');
    expect(factoryTitle({ name: 'Fabrik 2', plan: plan('a', 'b') }, name)).toBe('A + B');
    expect(factoryTitle({ name: 'Factory 1', plan: plan('a', 'b', 'c', 'd', 'e') }, name)).toBe('A + B + C +2');
    expect(factoryTitle({ name: 'Science', plan: plan('a') }, name)).toBe('Science');
  });
});

describe('assembly line parts as separate factories', () => {
  const parts = [
    { itemId: 'arm', perMin: 20, name: 'Arm' },
    { itemId: 'head', perMin: 10, name: 'Head' },
  ];
  const main = createFactory('Robots', { ...emptyPlan(), targets: [{ itemId: 'robot', rate: 10 }] });

  it('creates one factory per part and takes the parts as inputs', () => {
    const out = splitParts([main], main.id, parts);
    expect(out.map((f) => f.name)).toEqual(['Robots', 'Arm', 'Head']);
    expect(out[0].plan.inputs).toEqual(['arm', 'head']);
    expect(out[1].plan.targets).toEqual([{ itemId: 'arm', rate: 20 }]);
  });

  it('updates the rates instead of adding factories when run again', () => {
    const once = splitParts([main], main.id, parts);
    const twice = splitParts(once, main.id, [{ ...parts[0], perMin: 40 }, parts[1]]);
    expect(twice).toHaveLength(3);
    expect(partFactory(twice, 'arm')?.plan.targets[0].rate).toBe(40);
    expect(twice[0].plan.inputs).toEqual(['arm', 'head']);
  });

  it('merges back: inputs removed, part factories deleted, others kept', () => {
    const other = createFactory('Plates', { ...emptyPlan(), targets: [{ itemId: 'plate', rate: 5 }] });
    const split = splitParts([main, other], main.id, parts);
    const merged = mergeParts(split, main.id, ['arm', 'head']);
    expect(merged.map((f) => f.name)).toEqual(['Robots', 'Plates']);
    expect(merged[0].plan.inputs).toEqual([]);
  });
});

describe('crafting and assembly line mode', () => {
  it('keeps the mode through persistence, export and import', () => {
    const al = createFactory('Robots', emptyPlan(), 'assembly');
    const craft = createFactory('Plates');
    expect(kindOf(al)).toBe('assembly');
    expect(kindOf(craft)).toBe('crafting');
    const restored = sanitizePersisted({ factories: [al, craft], activeId: al.id }, () => 'Fabrik 1');
    expect(restored.factories.map(kindOf)).toEqual(['assembly', 'crafting']);
    const imported = importFactories(exportFactories([al, craft]), []);
    expect(imported.ok && imported.factories.map(kindOf)).toEqual(['assembly', 'crafting']);
  });

  it('creates part factories in the active mode and leaves the other mode alone', () => {
    const al = createFactory('Robots', { ...emptyPlan(), targets: [{ itemId: 'robot', rate: 1, unit: 'machines' }] }, 'assembly');
    // A crafting factory that happens to make arms is not a part factory of the robot.
    const craftArms = createFactory('Arms', { ...emptyPlan(), targets: [{ itemId: 'arm', rate: 5 }] });
    const split = splitParts([al, craftArms], al.id, [{ itemId: 'arm', perMin: 20, name: 'Arm' }]);
    expect(split).toHaveLength(3);
    expect(kindOf(split[2])).toBe('assembly');
    expect(craftArms.plan.targets[0].rate).toBe(5);
    const merged = mergeParts(split, al.id, ['arm']);
    expect(merged.map((f) => f.name)).toEqual(['Robots', 'Arms']);
  });
});
