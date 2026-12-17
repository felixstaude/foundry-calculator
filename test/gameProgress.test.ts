import { describe, expect, it } from 'vitest';
import { gameLock, gameResearchLevels, readGameProgress, type GameProgress } from '../src/core/gameProgress';
import { defaultMachineForTag } from '../src/core/machines';
import { emptyPlan } from '../src/core/plan';
import { emptySettings, flattenSettings, resolvePlan, stripSettings, unflattenSettings } from '../src/core/settings';
import { solvePlan, type LpSolver } from '../src/core/solver';
import { decodeWorkspace, encodeWorkspace, gameOf, withoutGameKeys } from '../src/sync/codec';
import { getHighs, v1FixtureData } from './loadFixture';

const data = v1FixtureData();

const progress = (research: string[], extra: Partial<GameProgress> = {}): GameProgress => ({
  game: '0.6.0.26518',
  research,
  unlocks: [],
  levels: {},
  at: 1,
  ...extra,
});

/** A recipe that some research unlocks, and that research. */
const [lockedRecipe, [unlockingResearch]] = [...data.unlockedBy!].find(([id]) => data.recipes.get(id)?.outputs.length)!;

describe('game progress from the group document', () => {
  it('accepts only plain ids and numbers', () => {
    expect(readGameProgress({ game: '1', research: ['_base_a'], unlocks: [], levels: { x: 2 }, at: 5 })).toEqual(
      progress(['_base_a'], { game: '1', levels: { x: 2 }, at: 5 }),
    );
    expect(readGameProgress({ game: '1', research: ['<img onerror=x>'] })).toBeUndefined();
    expect(readGameProgress({ game: 1, research: [] })).toBeUndefined();
    expect(readGameProgress('x')).toBeUndefined();
    expect(readGameProgress({ game: '1', research: [], levels: { a: -1, b: 1.5, c: 3 } })!.levels).toEqual({ c: 3 });
  });

  it('is kept out of the workspace the website edits', () => {
    const doc = { ...encodeWorkspace({ settings: emptySettings(), factories: [] }), 'g|game': progress(['r']) as never };
    expect(gameOf(doc)?.research).toEqual(['r']);
    expect(withoutGameKeys(doc)['g|game']).toBeUndefined();
    expect(encodeWorkspace(decodeWorkspace(doc))['g|game']).toBeUndefined();
  });
});

describe('planning by the game research', () => {
  it('locks recipes until their research is done', () => {
    expect(gameLock(data, progress([])).recipes.has(lockedRecipe)).toBe(true);
    expect(gameLock(data, progress([unlockingResearch])).recipes.has(lockedRecipe)).toBe(false);
  });

  it('locks machines whose building recipe is locked; the fastest unlocked one is the default', () => {
    const all = [...new Set([...data.unlockedBy!.values()].flat())];
    // A tag with several machines whose fastest one research unlocks.
    const [tag, list] = [...data.machinesByTag].find(([, l]) => l.length > 1 && (data.producers.get(l.at(-1)!.gameId) ?? []).some((r) => data.unlockedBy?.get(r)?.length))!;
    const fastest = list.at(-1)!;
    const blocking = new Set((data.producers.get(fastest.gameId) ?? []).flatMap((r) => data.unlockedBy?.get(r) ?? []));
    const p = progress(all.filter((id) => !blocking.has(id)));
    const lock = gameLock(data, p);
    expect(lock.buildings.has(fastest.gameId)).toBe(true);
    expect(defaultMachineForTag(data, resolvePlan(emptyPlan(), emptySettings()), tag)).toBe(fastest);
    const picked = defaultMachineForTag(data, resolvePlan(emptyPlan(), emptySettings(), p), tag);
    expect(picked).toBeDefined();
    expect(picked).not.toBe(fastest);
    expect(lock.buildings.has(picked!.gameId)).toBe(false);
    expect(gameLock(data, progress(all)).buildings.size).toBe(0);
  });

  it('a factory can plan freely (setting), and stored plans never carry the game state', () => {
    const settings = { ...emptySettings(), ignoreGame: true };
    expect(resolvePlan(emptyPlan(), settings, progress([])).game).toBeUndefined();
    expect(unflattenSettings(flattenSettings(settings)).ignoreGame).toBe(true);
    const own = resolvePlan(emptyPlan(), emptySettings(), progress([]));
    expect(own.game).toBeDefined();
    expect(stripSettings(own).game).toBeUndefined();
    const overridden = resolvePlan({ ...emptyPlan(), overrides: { nogame: true } }, emptySettings(), progress([]));
    expect(overridden.game).toBeUndefined();
  });

  it('takes the endless research levels from the game', () => {
    const p = progress(['_base_pumpjack_efficiency_i'], { levels: { _base_pumpjack_efficiency: 3, _base_mining_efficiency: 2 } });
    expect(gameResearchLevels(p)).toEqual({ pumpjack: 4, mining: 2 });
    expect(resolvePlan({ ...emptyPlan(), research: { pumpjack: 9 } }, emptySettings(), p).research).toEqual({ pumpjack: 4, mining: 2 });
  });

  it('keeps hand-set levels the game did not report', () => {
    const settings = { ...emptySettings(), research: { pumpjack: 5, mining: 1 } };
    const p = progress(['_base_pumpjack_efficiency_i'], { levels: { _base_mining_efficiency: 0 } });
    expect(resolvePlan(emptyPlan(), settings, p).research).toEqual({ pumpjack: 5, mining: 0 });
  });

  it('the solver does not use locked recipes', async () => {
    const highs = (await getHighs()) as unknown as LpSolver;
    const recipe = data.recipes.get(lockedRecipe)!;
    const target = recipe.outputs[0].itemId;
    const plan = { ...emptyPlan(), targets: [{ itemId: target, rate: 10 }], allowHandCrafting: true };
    const free = solvePlan(highs, data, resolvePlan(plan, emptySettings()));
    const locked = solvePlan(highs, data, resolvePlan(plan, emptySettings(), progress([])));
    expect(locked.runs.some((r) => r.recipeId === lockedRecipe)).toBe(false);
    // Without the game every recipe may run (and this one is the item's only or chosen producer).
    if (data.producers.get(target)?.length === 1) expect(free.runs.some((r) => r.recipeId === lockedRecipe)).toBe(true);
  });
});
