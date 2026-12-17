import { gameResearchLevels, type GameProgress } from './gameProgress';
import type { Plan } from './plan';

/**
 * Settings shared by all factories of a workspace (the local one or a group): which recipes run, machine and
 * carrier tiers, miners, research levels. Each factory may deviate per entry; those deviations are its overrides.
 */
export type Settings = Pick<
  Plan,
  | 'disabledRecipes'
  | 'enabledAlternatives'
  | 'tagMachine'
  | 'recipeMachine'
  | 'allowHandCrafting'
  | 'belt'
  | 'pipe'
  | 'minerByItem'
  | 'research'
  | 'coreMining'
  | 'roundMachines'
  | 'ignoreGame'
>;

export const SETTING_FIELDS = [
  'disabledRecipes',
  'enabledAlternatives',
  'tagMachine',
  'recipeMachine',
  'allowHandCrafting',
  'belt',
  'pipe',
  'minerByItem',
  'research',
  'coreMining',
  'roundMachines',
  'ignoreGame',
] as const satisfies readonly (keyof Settings)[];

export const emptySettings = (): Settings => ({
  disabledRecipes: [],
  tagMachine: {},
  recipeMachine: {},
  allowHandCrafting: false,
});

/** A JSON value of one flat setting entry. `null` means the entry is absent (off / not chosen). */
export type FlatValue = string | number | boolean | null;
/** Settings as one entry per recipe, tag, item or scalar, e.g. `d:<recipe>`: true when that recipe is off. */
export type FlatSettings = Record<string, FlatValue>;
/** A factory's deviations from the shared settings, in the flat form. `null` = absent in this factory. */
export type Overrides = FlatSettings;

/**
 * Flat keys:
 *  d:<recipe> disabled normal recipe · a:<recipe> enabled alternative · t:<tag> machine per tag ·
 *  m:<recipe> machine per recipe · n:<item> miner per item · hand · belt · pipe · core · round ·
 *  rm (Mining Efficiency level) · rp (Pumpjack Efficiency level) · nogame (plan freely, not by the game's research).
 * Absent entries are left out, so two flat maps compare entry by entry.
 */
export function flattenSettings(s: Partial<Settings>): FlatSettings {
  const out: FlatSettings = {};
  for (const id of s.disabledRecipes ?? []) out[`d:${id}`] = true;
  for (const id of s.enabledAlternatives ?? []) out[`a:${id}`] = true;
  for (const [k, v] of Object.entries(s.tagMachine ?? {})) out[`t:${k}`] = v;
  for (const [k, v] of Object.entries(s.recipeMachine ?? {})) out[`m:${k}`] = v;
  for (const [k, v] of Object.entries(s.minerByItem ?? {})) out[`n:${k}`] = v;
  if (s.allowHandCrafting) out.hand = true;
  if (s.belt) out.belt = s.belt;
  if (s.pipe) out.pipe = s.pipe;
  if (s.coreMining) out.core = true;
  if (s.roundMachines) out.round = true;
  if (s.research?.mining) out.rm = s.research.mining;
  if (s.research?.pumpjack) out.rp = s.research.pumpjack;
  if (s.ignoreGame) out.nogame = true;
  return out;
}

export function unflattenSettings(flat: FlatSettings): Settings {
  const s = emptySettings();
  const alts: string[] = [];
  const miners: Record<string, string> = {};
  const research: { mining?: number; pumpjack?: number } = {};
  for (const [key, v] of Object.entries(flat)) {
    if (v === null || v === false) continue;
    const i = key.indexOf(':');
    const kind = i < 0 ? key : key.slice(0, i);
    const id = i < 0 ? '' : key.slice(i + 1);
    if (kind === 'd') s.disabledRecipes.push(id);
    else if (kind === 'a') alts.push(id);
    else if (kind === 't' && typeof v === 'string') s.tagMachine[id] = v;
    else if (kind === 'm' && typeof v === 'string') s.recipeMachine[id] = v;
    else if (kind === 'n' && typeof v === 'string') miners[id] = v;
    else if (key === 'hand') s.allowHandCrafting = true;
    else if (key === 'belt' && typeof v === 'string') s.belt = v;
    else if (key === 'pipe' && typeof v === 'string') s.pipe = v;
    else if (key === 'core') s.coreMining = true;
    else if (key === 'round') s.roundMachines = true;
    else if (key === 'rm' && typeof v === 'number') research.mining = v;
    else if (key === 'rp' && typeof v === 'number') research.pumpjack = v;
    else if (key === 'nogame') s.ignoreGame = true;
  }
  if (alts.length) s.enabledAlternatives = alts;
  if (Object.keys(miners).length) s.minerByItem = miners;
  if (research.mining !== undefined || research.pumpjack !== undefined) s.research = research;
  return s;
}

/** Entries that differ from `from` to `to`; an entry missing in `to` becomes `null`. */
export function diffFlat(from: FlatSettings, to: FlatSettings): FlatSettings {
  const out: FlatSettings = {};
  for (const [k, v] of Object.entries(to)) if (from[k] !== v) out[k] = v;
  for (const k of Object.keys(from)) if (!(k in to)) out[k] = null;
  return out;
}

/** `flat` with `changes` applied; `null` removes an entry. */
export function applyFlat(flat: FlatSettings, changes: FlatSettings): FlatSettings {
  const out = { ...flat };
  for (const [k, v] of Object.entries(changes)) {
    if (v === null || v === false) delete out[k];
    else out[k] = v;
  }
  return out;
}

export const pickSettings = (p: Partial<Plan>): Settings => {
  const s = emptySettings() as Record<string, unknown>;
  for (const k of SETTING_FIELDS) if (p[k] !== undefined) s[k] = p[k];
  return s as Settings;
};

/** The settings a factory runs with: the shared ones with its overrides applied. */
export const effectiveSettings = (shared: Settings, overrides: Overrides | undefined): Settings =>
  overrides && Object.keys(overrides).length ? unflattenSettings(applyFlat(flattenSettings(shared), overrides)) : shared;

/**
 * The plan the solver and views use: the factory's own fields plus its effective settings. With the group's game
 * progress (and the factory not set to plan freely) the plan follows the game: `game` is set, and the endless
 * research levels come from the game.
 */
export function resolvePlan(plan: Plan, shared: Settings, game?: GameProgress): Plan {
  const settings = effectiveSettings(shared, plan.overrides);
  const out: Plan = { ...plan, ...emptySettingsFields(), ...settings, game: undefined };
  if (game && !settings.ignoreGame) {
    out.game = game;
    const levels = gameResearchLevels(game);
    if (Object.keys(levels).length) out.research = { ...out.research, ...levels };
  }
  return out;
}

/** Undefined for every setting field, so a resolved plan has no stale per-factory value left. */
const emptySettingsFields = () => Object.fromEntries(SETTING_FIELDS.map((k) => [k, undefined])) as Partial<Plan>;

/** A factory plan as stored: own fields only, settings live in `shared` and `overrides`. */
export function stripSettings(plan: Plan): Plan {
  const out = { ...plan, ...emptySettings() } as Record<string, unknown>;
  delete out.game;
  for (const k of SETTING_FIELDS) if (!(k in emptySettings())) delete out[k];
  return out as unknown as Plan;
}

/**
 * Writes a change of settings into the shared settings or into the factory's overrides.
 * `before`/`after` are the factory's effective settings around the edit.
 * scope 'all': the shared settings change, and this factory stops deviating in the changed entries.
 * scope 'factory': only this factory's overrides change; an override equal to the shared value is dropped.
 */
export function applySettingsEdit(
  shared: Settings,
  overrides: Overrides | undefined,
  before: Settings,
  after: Settings,
  scope: 'all' | 'factory',
): { shared: Settings; overrides: Overrides | undefined } {
  const changes = diffFlat(flattenSettings(before), flattenSettings(after));
  const keys = Object.keys(changes);
  if (keys.length === 0) return { shared, overrides };
  const own = { ...overrides };
  if (scope === 'all') {
    for (const k of keys) delete own[k];
    return { shared: unflattenSettings(applyFlat(flattenSettings(shared), changes)), overrides: tidy(own) };
  }
  const base = flattenSettings(shared);
  for (const k of keys) {
    const v = changes[k];
    if ((base[k] ?? null) === (v === false ? null : v)) delete own[k];
    else own[k] = v === false ? null : v;
  }
  return { shared, overrides: tidy(own) };
}

/** Drops overrides that equal the shared value (e.g. after the shared settings changed to match). */
export function pruneOverrides(shared: Settings, overrides: Overrides | undefined): Overrides | undefined {
  if (!overrides) return undefined;
  const base = flattenSettings(shared);
  const own: Overrides = {};
  for (const [k, v] of Object.entries(overrides)) if ((base[k] ?? null) !== v) own[k] = v;
  return tidy(own);
}

/** Overrides needed so a factory with these settings keeps them under `shared` (import, migration). */
export const overridesFor = (shared: Settings, settings: Settings): Overrides | undefined =>
  tidy(diffFlat(flattenSettings(shared), flattenSettings(settings)));

const tidy = (o: Overrides): Overrides | undefined => (Object.keys(o).length ? o : undefined);

/** Kind of an override key, for listing deviations. */
export function describeKey(key: string): { kind: 'recipe' | 'alternative' | 'tag' | 'recipeMachine' | 'miner' | 'scalar'; id: string } {
  const i = key.indexOf(':');
  const prefix = i < 0 ? '' : key.slice(0, i);
  const id = i < 0 ? key : key.slice(i + 1);
  const kind = ({ d: 'recipe', a: 'alternative', t: 'tag', m: 'recipeMachine', n: 'miner' } as const)[prefix as 'd'] ?? 'scalar';
  return { kind, id };
}
