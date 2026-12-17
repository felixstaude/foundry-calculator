// Game mod sync: the FOUNDRY mod reports the research state of the running game into one group.
//
// Security model (the mod is public, so anyone can send anything to this endpoint):
//  - The mod never sees the group code. It gets a separate 10 digit mod code, made on the website by a member of
//    the group. That code can only replace one key of the group (GAME_KEY) and read nothing: the answer of the
//    endpoint carries no group data, so a leaked mod code (screenshot, stream, log) cannot open the group.
//  - A member can make a new mod code at any time, which ends the old one.
//  - Every request is checked against a fixed schema (no unknown fields, ids from a small character set,
//    bounded counts and lengths), so the stored value is plain data the website only reads as ids and numbers.
//  - Guessing mod codes is limited per address; writes per mod code are limited in time.
import { randomInt } from 'node:crypto';

/** Group document key the mod writes; the website reads it (see src/sync/codec.ts). */
export const GAME_KEY = 'g|game';

export const MOD_CODE_RE = /^\d{10}$/;
const ID_RE = /^[A-Za-z0-9_.:-]{1,100}$/;
const VERSION_RE = /^[0-9A-Za-z._-]{1,40}$/;
export const MAX_BODY = 64 * 1024;
const MAX_IDS = 3000;
const MAX_LEVELS = 200;
const MAX_LEVEL = 1_000_000;

export function newModCode(exists) {
  for (;;) {
    let c = '';
    for (let i = 0; i < 10; i++) c += String(randomInt(10));
    if (!exists(c)) return c;
  }
}

const idList = (v) => {
  if (!Array.isArray(v) || v.length > MAX_IDS) return undefined;
  const out = new Set();
  for (const id of v) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return undefined;
    out.add(id);
  }
  return [...out].sort();
};

/**
 * Checks a mod report and returns the value to store, or undefined when anything is off.
 * Body: { code, game, research: [id], unlocks: [id], levels: { id: n } } — no other fields.
 */
export function parseReport(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const allowed = new Set(['code', 'game', 'research', 'unlocks', 'levels']);
  for (const k of Object.keys(body)) if (!allowed.has(k)) return undefined;
  const { code, game, research, unlocks = [], levels = {} } = body;
  if (typeof code !== 'string' || !MOD_CODE_RE.test(code)) return undefined;
  if (typeof game !== 'string' || !VERSION_RE.test(game)) return undefined;
  const r = idList(research);
  const u = idList(unlocks);
  if (!r || !u) return undefined;
  if (!levels || typeof levels !== 'object' || Array.isArray(levels)) return undefined;
  const entries = Object.entries(levels);
  if (entries.length > MAX_LEVELS) return undefined;
  const l = {};
  for (const [id, n] of entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!ID_RE.test(id) || !Number.isInteger(n) || n < 0 || n > MAX_LEVEL) return undefined;
    l[id] = n;
  }
  return { code, value: { game, research: r, unlocks: u, levels: l } };
}

/**
 * Key for per-address limits: IPv4 as is, IPv6 by its /64 network (one connection usually owns a whole /64, so
 * single IPv6 addresses would be free to change for every guess).
 */
export function addressKey(ip) {
  const a = String(ip ?? '').trim().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');
  if (!a.includes(':')) return a;
  const [head, tail = ''] = a.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = a.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return `${groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/** The /48 network of an IPv6 address key (a site usually gets a whole /48); IPv4 keys stay as they are. */
export const siteKey = (key) => (key.endsWith('::/64') ? `${key.split(':').slice(0, 3).join(':')}::/48` : key);

/**
 * Sliding-window counter per key. Only expired entries are ever dropped: when the table is full of live entries
 * (someone cycling through many addresses), new keys count as over the limit instead of pushing old ones out.
 */
export function windowCounter(limit, windowMs, now = Date.now, maxKeys = 50_000) {
  const hits = new Map();
  const recent = (key) => (hits.get(key) ?? []).filter((t) => now() - t < windowMs);
  const prune = () => {
    for (const [k, list] of hits) if (!list.some((t) => now() - t < windowMs)) hits.delete(k);
  };
  return {
    full: (key) => (!hits.has(key) && hits.size >= maxKeys ? (prune(), hits.size >= maxKeys) : recent(key).length >= limit),
    any: (key) => recent(key).length > 0,
    add: (key) => {
      if (!hits.has(key) && hits.size >= maxKeys) {
        prune();
        if (hits.size >= maxKeys) return;
      }
      const list = recent(key);
      list.push(now());
      hits.set(key, list);
    },
  };
}

/**
 * Handles POST /api/mod/research. `hub.setKey(code, key, value)` writes one key and tells the group's open clients
 * (null: no such group, false: the group is full).
 * Returns [status, body].
 */
export function createModSync(
  store,
  hub,
  { now = Date.now, maxMisses = 10, maxSiteMisses = 50, missWindowMs = 600_000, minIntervalMs = 2000, maxGlobalMisses = 1000, maxKeys = 50_000 } = {},
) {
  const misses = windowCounter(maxMisses, missWindowMs, now, maxKeys);
  // The same per IPv6 /48, so cycling through the /64s of one site does not reset the count.
  const siteMisses = windowCounter(maxSiteMisses, missWindowMs, now, maxKeys);
  // Guessing from many addresses: once there are many unknown codes per hour overall, an address with any miss
  // in its window gets no further lookup.
  const globalMisses = windowCounter(maxGlobalMisses, 3_600_000, now);
  const requests = windowCounter(60, 60_000, now, maxKeys);
  const lastWrite = new Map();

  function report(address, raw) {
    const ip = addressKey(address);
    const site = siteKey(ip);
    if (requests.full(ip) || misses.full(ip) || siteMisses.full(site)) return [429, { error: 'rate_limited' }];
    if (globalMisses.full('*') && misses.any(ip)) return [429, { error: 'rate_limited' }];
    requests.add(ip);
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return [400, { error: 'bad_request' }];
    }
    const parsed = parseReport(body);
    if (!parsed) return [400, { error: 'bad_request' }];
    const row = store.modGroup.get(parsed.code);
    if (!row) {
      misses.add(ip);
      siteMisses.add(site);
      globalMisses.add('*');
      return [404, { error: 'unknown_code' }];
    }
    const t = now();
    if (lastWrite.has(parsed.code) && t - lastWrite.get(parsed.code) < minIntervalMs) return [429, { error: 'too_often' }];
    lastWrite.set(parsed.code, t);
    if (lastWrite.size > 50_000) for (const [k, w] of lastWrite) if (t - w >= minIntervalMs) lastWrite.delete(k);
    // Written every time (also unchanged), so `at` says when the game last reported; the mod only sends on changes.
    const written = hub.setKey(row.code, GAME_KEY, { ...parsed.value, at: t });
    if (written === null) return [404, { error: 'unknown_code' }];
    if (!written) return [413, { error: 'group_full' }];
    store.modUsed.run(t, parsed.code);
    return [200, { ok: true }];
  }

  /** Mod code of a group for a member: 'get' (null when none), 'new' (replaces the old one), 'revoke'. */
  function manage(groupCode, op) {
    if (op === 'revoke') {
      store.modDelete.run(groupCode);
      return null;
    }
    if (op === 'new') {
      store.modDelete.run(groupCode);
      const code = newModCode((c) => !!store.modGroup.get(c) || !!store.get.get(c));
      store.modInsert.run(code, groupCode, now());
      return code;
    }
    return store.modOf.get(groupCode)?.mod_code ?? null;
  }

  return { report, manage };
}
