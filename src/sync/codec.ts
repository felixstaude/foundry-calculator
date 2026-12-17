import { readGameProgress, type GameProgress } from '../core/gameProgress';
import { emptyPlan, type Plan } from '../core/plan';
import { flattenSettings, SETTING_FIELDS, unflattenSettings, type FlatSettings, type Settings } from '../core/settings';
import type { Factory } from '../state/factories';
import type { Snapshot } from '../state/history';

/**
 * A group workspace as a flat key/value document, so concurrent edits merge entry by entry (last write wins per key).
 *  s|<setting key>            shared setting (see core/settings.ts)
 *  f|<id>|name, kind, pos     factory tab; a factory exists while it has a name
 *  f|<id>|t|<item>            target: [position, rate] or [position, rate, 'machines']
 *  f|<id>|p|<field>           other own plan field (mode, powerSource, …) as JSON
 *  f|<id>|i|<item>            input item (true)
 *  f|<id>|l|<item>            supply limit per minute
 *  f|<id>|o|<setting key>     override; false stands for "absent in this factory"
 *  g|game                     research state of the group's game, written by the server for the game mod
 *                             (server/modsync.mjs); the website only reads it
 * `null` in an op deletes the key.
 */
export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
export type Doc = Record<string, Json>;
export type Op = [key: string, value: Json];

export interface Workspace {
  settings: Settings;
  factories: Factory[];
}

const SKIP = new Set<string>([...SETTING_FIELDS, 'overrides', 'inputs', 'limits', 'targets', 'game']);

const isDefault = (v: unknown) =>
  v === undefined || v === null || v === false || (Array.isArray(v) && v.length === 0) || (typeof v === 'object' && v !== null && Object.keys(v).length === 0);

function encodePlan(doc: Doc, prefix: string, plan: Plan) {
  for (const [k, v] of Object.entries(plan)) if (!SKIP.has(k) && !isDefault(v)) doc[`${prefix}p|${k}`] = v as Json;
  // One key per target, so two people adding targets at the same time both keep theirs.
  plan.targets.forEach((t, pos) => (doc[`${prefix}t|${t.itemId}`] = t.unit === 'machines' ? [pos, t.rate, 'machines'] : [pos, t.rate]));
  for (const item of plan.inputs) doc[`${prefix}i|${item}`] = true;
  for (const [item, v] of Object.entries(plan.limits ?? {})) doc[`${prefix}l|${item}`] = v;
  for (const [k, v] of Object.entries(plan.overrides ?? {})) doc[`${prefix}o|${k}`] = v === null ? false : v;
}

export function encodeWorkspace(ws: Workspace): Doc {
  const doc: Doc = {};
  for (const [k, v] of Object.entries(flattenSettings(ws.settings))) doc[`s|${k}`] = v;
  ws.factories.forEach((f, pos) => {
    const prefix = `f|${f.id}|`;
    doc[`${prefix}name`] = f.name;
    doc[`${prefix}pos`] = pos;
    if (f.kind) doc[`${prefix}kind`] = f.kind;
    encodePlan(doc, prefix, f.plan);
  });
  return doc;
}

interface Partial_ {
  name?: string;
  pos: number;
  kind?: 'assembly';
  plan: Record<string, unknown>;
  targets: { pos: number; itemId: string; rate: number; machines: boolean }[];
  inputs: string[];
  limits: Record<string, number>;
  overrides: FlatSettings;
}

export function decodeWorkspace(doc: Doc): Workspace {
  const flat: FlatSettings = {};
  const byId = new Map<string, Partial_>();
  const get = (id: string) => {
    let f = byId.get(id);
    if (!f) byId.set(id, (f = { pos: 0, plan: {}, targets: [], inputs: [], limits: {}, overrides: {} }));
    return f;
  };
  for (const [key, v] of Object.entries(doc)) {
    if (v === null) continue;
    if (key.startsWith('s|')) {
      if (typeof v !== 'object') flat[key.slice(2)] = v;
      continue;
    }
    if (!key.startsWith('f|')) continue;
    const bar = key.indexOf('|', 2);
    if (bar < 0) continue;
    const f = get(key.slice(2, bar));
    const rest = key.slice(bar + 1);
    if (rest === 'name' && typeof v === 'string') f.name = v;
    else if (rest === 'pos' && typeof v === 'number') f.pos = v;
    else if (rest === 'kind' && v === 'assembly') f.kind = v;
    else if (rest.startsWith('p|')) f.plan[rest.slice(2)] = v;
    else if (rest.startsWith('t|') && Array.isArray(v) && typeof v[0] === 'number' && typeof v[1] === 'number')
      f.targets.push({ pos: v[0], itemId: rest.slice(2), rate: v[1], machines: v[2] === 'machines' });
    else if (rest.startsWith('i|') && v === true) f.inputs.push(rest.slice(2));
    else if (rest.startsWith('l|') && typeof v === 'number') f.limits[rest.slice(2)] = v;
    else if (rest.startsWith('o|') && typeof v !== 'object') f.overrides[rest.slice(2)] = v === false ? null : v;
  }
  const factories = [...byId]
    .filter(([, f]) => f.name)
    .sort(([a, x], [b, y]) => x.pos - y.pos || a.localeCompare(b))
    .map(([id, f]): Factory => {
      const plan: Plan = { ...emptyPlan(), ...(f.plan as Partial<Plan>), inputs: f.inputs };
      // Documents from before per-target keys keep their targets under p|targets.
      if (f.targets.length || !Array.isArray(f.plan.targets))
        plan.targets = f.targets
          .sort((x, y) => x.pos - y.pos || x.itemId.localeCompare(y.itemId))
          .map((t) => ({ itemId: t.itemId, rate: t.rate, ...(t.machines && { unit: 'machines' as const }) }));
      if (Object.keys(f.limits).length) plan.limits = f.limits;
      if (Object.keys(f.overrides).length) plan.overrides = f.overrides;
      return { id, name: f.name!, plan, ...(f.kind && { kind: f.kind }) };
    });
  return { settings: unflattenSettings(flat), factories };
}

/** Game mod keys (g|…) are not part of the workspace the website edits. */
export const GAME_KEY = 'g|game';
export const gameOf = (doc: Doc): GameProgress | undefined => readGameProgress(doc[GAME_KEY]);
export const withoutGameKeys = (doc: Doc): Doc => {
  if (!Object.keys(doc).some((k) => k.startsWith('g|'))) return doc;
  return Object.fromEntries(Object.entries(doc).filter(([k]) => !k.startsWith('g|')));
};

const same = (a: Json | undefined, b: Json | undefined) =>
  a === b || (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));

/** Ops that turn `from` into `to`. */
export function diffDocs(from: Doc, to: Doc): Op[] {
  const ops: Op[] = [];
  for (const [k, v] of Object.entries(to)) if (!same(from[k], v)) ops.push([k, v]);
  for (const k of Object.keys(from)) if (!(k in to)) ops.push([k, null]);
  return ops;
}

export function applyOps(doc: Doc, ops: readonly Op[]): Doc {
  if (ops.length === 0) return doc;
  const out = { ...doc };
  for (const [k, v] of ops) {
    if (v === null) delete out[k];
    else out[k] = v;
  }
  return out;
}

/**
 * Applies someone else's ops to an undo step of factory `id`, so undoing later only takes back this user's edits.
 */
export function rebaseSnapshot(snap: Snapshot, id: string, ops: readonly Op[]): Snapshot {
  const prefix = `f|${id}|`;
  const relevant = ops.filter(([k]) => k.startsWith('s|') || (k.startsWith(prefix) && /^(p|i|l|o)\|/.test(k.slice(prefix.length))));
  if (relevant.length === 0) return snap;
  const doc = encodeWorkspace({ settings: snap.settings, factories: [{ id, name: '-', plan: snap.plan }] });
  const ws = decodeWorkspace(applyOps(doc, relevant));
  return { settings: ws.settings, plan: ws.factories[0]?.plan ?? snap.plan };
}

/**
 * Group codes: 10 digits, shown as 12345-67890 (easy to type in the game mod too). The first groups had
 * 10 letters/digits without look-alikes; those codes keep working.
 */
const LEGACY_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const normalizeCode = (input: string): string | undefined => {
  const c = input.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (/^\d{10}$/.test(c)) return c;
  return c.length === 10 && [...c].every((ch) => LEGACY_ALPHABET.includes(ch)) ? c : undefined;
};
export const formatCode = (code: string) => `${code.slice(0, 5)}-${code.slice(5)}`;
