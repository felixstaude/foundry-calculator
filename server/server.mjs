// Foundry Calculator group server: serves the built app and syncs group workspaces over WebSocket.
// A group is a flat key/value document (see src/sync/codec.ts); every op sets or deletes keys, last write wins.
// Config (env): PORT (3200), HOST (127.0.0.1), DATA_DIR (./data), STATIC_DIR (../dist), GROUP_TTL_DAYS (180).
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer } from 'ws';
import { addressKey, createModSync, MAX_BODY as MAX_MOD_BODY, siteKey, windowCounter } from './modsync.mjs';

const here = new URL('.', import.meta.url).pathname;
const PORT = Number(process.env.PORT ?? 3200);
const HOST = process.env.HOST ?? '127.0.0.1';
const DATA_DIR = resolve(process.env.DATA_DIR ?? join(here, 'data'));
const STATIC_DIR = resolve(process.env.STATIC_DIR ?? join(here, '..', 'dist'));
const TTL_DAYS = Number(process.env.GROUP_TTL_DAYS ?? 180);

// New codes are 10 digits; the first groups got 10 letters/digits without look-alikes and keep working.
const CODE_RE = /^(\d{10}|[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{10})$/;
const MAX_KEY = 400;
const MAX_VALUE = 64 * 1024;
const MAX_DOC = 8 * 1024 * 1024;
const MAX_KEYS = 100_000;
const MAX_MESSAGE = 2 * 1024 * 1024;

// ---------- Storage ----------

export function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS groups (
      code TEXT PRIMARY KEY,
      doc TEXT NOT NULL,
      seq INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      accessed_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mod_codes (
      mod_code TEXT PRIMARY KEY,
      group_code TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      used_at INTEGER
    );`);
  return {
    get: db.prepare('SELECT doc, seq FROM groups WHERE code = ?'),
    insert: db.prepare('INSERT INTO groups (code, doc, seq, created_at, accessed_at) VALUES (?, ?, 0, ?, ?)'),
    save: db.prepare('UPDATE groups SET doc = ?, seq = ?, accessed_at = ? WHERE code = ?'),
    touch: db.prepare('UPDATE groups SET accessed_at = ? WHERE code = ?'),
    expire: db.prepare('DELETE FROM groups WHERE accessed_at < ?'),
    // Mod codes (see modsync.mjs): one per group, write-only access to the game state key.
    modGroup: db.prepare('SELECT group_code AS code FROM mod_codes WHERE mod_code = ?'),
    modOf: db.prepare('SELECT mod_code FROM mod_codes WHERE group_code = ?'),
    modInsert: db.prepare('INSERT INTO mod_codes (mod_code, group_code, created_at) VALUES (?, ?, ?)'),
    modDelete: db.prepare('DELETE FROM mod_codes WHERE group_code = ?'),
    modUsed: db.prepare('UPDATE mod_codes SET used_at = ? WHERE mod_code = ?'),
    modOrphans: db.prepare('DELETE FROM mod_codes WHERE group_code NOT IN (SELECT code FROM groups)'),
    close: () => db.close(),
  };
}

// ---------- Validation ----------

const docSize = (doc) => JSON.stringify(doc).length;

/** Valid ops: [[key, value | null], ...] with string keys of known shape and JSON values of bounded size. */
export function validOps(ops) {
  if (!Array.isArray(ops) || ops.length === 0 || ops.length > 20_000) return false;
  for (const op of ops) {
    if (!Array.isArray(op) || op.length !== 2) return false;
    const [k, v] = op;
    if (typeof k !== 'string' || k.length === 0 || k.length > MAX_KEY || !/^(s|f|g)\|/.test(k)) return false;
    if (v !== null && JSON.stringify(v).length > MAX_VALUE) return false;
  }
  return true;
}

export function applyOps(doc, ops) {
  for (const [k, v] of ops) {
    if (v === null) delete doc[k];
    else doc[k] = v;
  }
}

export function newCode(exists) {
  for (;;) {
    let c = '';
    for (let i = 0; i < 10; i++) c += String(randomInt(10));
    if (!exists(c)) return c;
  }
}

// ---------- Live groups ----------

export function createHub(store, { now = Date.now, maxMisses = 20, maxSiteMisses = 60, maxGlobalMisses = 1000, missWindowMs = 600_000 } = {}) {
  // Guessing codes: after `maxMisses` unknown codes per address (IPv6 /64) or `maxSiteMisses` per IPv6 /48 in the
  // window, joins from there are refused; past `maxGlobalMisses` per hour overall, an address with any miss gets no
  // further try. The tables only drop expired entries (see windowCounter).
  const misses = windowCounter(maxMisses, missWindowMs, now);
  const siteMisses = windowCounter(maxSiteMisses, missWindowMs, now);
  const globalMisses = windowCounter(maxGlobalMisses, 3_600_000, now);
  const blocked = (ip) => misses.full(ip) || siteMisses.full(siteKey(ip)) || (globalMisses.full('*') && misses.any(ip));
  const miss = (ip) => {
    misses.add(ip);
    siteMisses.add(siteKey(ip));
    globalMisses.add('*');
  };

  /** code -> { doc, seq, clients: Set<ws>, dirty, timer } */
  const live = new Map();

  function load(code) {
    let g = live.get(code);
    if (g) return g;
    const row = store.get.get(code);
    if (!row) return undefined;
    g = { code, doc: JSON.parse(row.doc), seq: row.seq, clients: new Set(), dirty: false, timer: undefined };
    live.set(code, g);
    store.touch.run(now(), code);
    return g;
  }

  function flush(g) {
    clearTimeout(g.timer);
    g.timer = undefined;
    if (g.dirty) store.save.run(JSON.stringify(g.doc), g.seq, now(), g.code);
    g.dirty = false;
    if (g.clients.size === 0) live.delete(g.code);
  }

  const schedule = (g) => {
    g.dirty = true;
    g.timer ??= setTimeout(() => flush(g), 1000);
  };

  const send = (ws, msg) => {
    if (ws.readyState === 1) ws.send(JSON.stringify(msg));
  };
  const peers = (g) => {
    for (const c of g.clients) send(c, { t: 'peers', n: g.clients.size });
  };

  function create(doc) {
    // Never equal to a mod code (both are 10 digits).
    const code = newCode((c) => !!store.get.get(c) || !!store.modGroup?.get(c));
    const t = now();
    store.insert.run(code, JSON.stringify(doc), t, t);
    return code;
  }

  /**
   * Server-side write of one key (game mod sync); open clients get it as a normal op.
   * null: no such group; false: the doc would get too large (nothing written).
   */
  function setKey(code, key, value) {
    const g = load(code);
    if (!g) return null;
    const ops = [[key, value]];
    const backup = g.doc[key];
    applyOps(g.doc, ops);
    if (Object.keys(g.doc).length > MAX_KEYS || docSize(g.doc) > MAX_DOC) {
      applyOps(g.doc, [[key, backup === undefined ? null : backup]]);
      if (g.clients.size === 0 && !g.dirty) live.delete(code);
      return false;
    }
    g.seq++;
    schedule(g);
    for (const c of g.clients) send(c, { t: 'ops', seq: g.seq, ops });
    return true;
  }

  let modCodes;
  const setModCodes = (m) => (modCodes = m);

  function onMessage(ws, msg) {
    if (msg.t === 'modcode') {
      const g = ws.group;
      if (!g || !modCodes) return send(ws, { t: 'error', error: 'not_joined' });
      const op = msg.op === 'new' || msg.op === 'revoke' ? msg.op : 'get';
      // A few changes per connection and minute are plenty.
      ws.modChanges = (ws.modChanges ?? []).filter((t) => now() - t < 60_000);
      if (op !== 'get' && ws.modChanges.length >= 10) return send(ws, { t: 'error', error: 'rate_limited' });
      if (op !== 'get') ws.modChanges.push(now());
      const code = modCodes.manage(g.code, op);
      // Everyone in the group sees the current mod code (members already have full access to the group).
      if (op === 'get') return send(ws, { t: 'modcode', code });
      for (const c of g.clients) send(c, { t: 'modcode', code });
      return;
    }
    if (msg.t === 'join') {
      if (ws.group) leave(ws);
      if (blocked(ws.ip)) return send(ws, { t: 'error', error: 'rate_limited' });
      const g = typeof msg.code === 'string' && CODE_RE.test(msg.code) ? load(msg.code) : undefined;
      if (!g) {
        miss(ws.ip);
        return send(ws, { t: 'error', error: 'not_found' });
      }
      ws.group = g;
      g.clients.add(ws);
      send(ws, { t: 'state', code: g.code, seq: g.seq, doc: g.doc });
      return peers(g);
    }
    if (msg.t === 'ops') {
      const g = ws.group;
      if (!g) return send(ws, { t: 'error', error: 'not_joined' });
      if (!validOps(msg.ops)) return send(ws, { t: 'error', error: 'bad_ops', id: msg.id });
      const backup = { ...g.doc };
      applyOps(g.doc, msg.ops);
      if (Object.keys(g.doc).length > MAX_KEYS || docSize(g.doc) > MAX_DOC) {
        g.doc = backup;
        return send(ws, { t: 'error', error: 'too_large', id: msg.id });
      }
      g.seq++;
      schedule(g);
      for (const c of g.clients) send(c, c === ws ? { t: 'ack', id: msg.id, seq: g.seq } : { t: 'ops', seq: g.seq, ops: msg.ops });
    }
  }

  function leave(ws) {
    const g = ws.group;
    if (!g) return;
    g.clients.delete(ws);
    ws.group = undefined;
    peers(g);
    if (g.clients.size === 0) flush(g);
  }

  const flushAll = () => {
    for (const g of [...live.values()]) flush(g);
  };
  const expire = () => {
    store.expire.run(now() - TTL_DAYS * 86_400_000);
    store.modOrphans.run();
  };
  return { create, onMessage, leave, flushAll, expire, live, setKey, setModCodes };
}

// ---------- HTTP ----------

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(req, res) {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = normalize(join(STATIC_DIR, path));
  if (!file.startsWith(STATIC_DIR + sep) && file !== STATIC_DIR) return end(res, 403, 'forbidden');
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(STATIC_DIR, 'index.html');
  if (!existsSync(file)) return end(res, 404, 'not found');
  const hashed = file.includes(`${sep}assets${sep}`);
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
  });
  createReadStream(file).pipe(res);
}

const end = (res, status, body, type = 'text/plain; charset=utf-8') => {
  if (res.headersSent) return;
  res.writeHead(status, { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
  res.end(body);
};

/** Simple per-IP budget for creating groups. */
function rateLimiter(limit, windowMs) {
  const hits = new Map();
  return (ip) => {
    const t = Date.now();
    const list = (hits.get(ip) ?? []).filter((x) => t - x < windowMs);
    if (list.length >= limit) return false;
    list.push(t);
    hits.set(ip, list);
    return true;
  };
}

export function startServer({ port = PORT, host = HOST, dataDir = DATA_DIR } = {}) {
  mkdirSync(dataDir, { recursive: true });
  const store = openDb(join(dataDir, 'groups.db'));
  const hub = createHub(store);
  const modSync = createModSync(store, hub);
  hub.setModCodes(modSync);
  hub.expire();
  const expiry = setInterval(() => hub.expire(), 86_400_000);
  const canCreate = rateLimiter(30, 3_600_000);
  // Behind nginx (server listens on localhost): the last X-Forwarded-For entry is the address nginx saw;
  // earlier entries come from the client and can be forged.
  const ipOf = (req) => (req.headers['x-forwarded-for']?.split(',').at(-1) ?? req.socket.remoteAddress ?? '').trim();

  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/health') return end(res, 200, JSON.stringify({ ok: true }), 'application/json');
    if (url.pathname === '/api/groups' && req.method === 'POST') {
      if (!canCreate(ipOf(req))) return end(res, 429, JSON.stringify({ error: 'rate_limited' }), 'application/json');
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (c) => {
        body += c;
        if (body.length > MAX_DOC) req.destroy();
      });
      req.on('end', () => {
        let doc;
        try {
          doc = JSON.parse(body).doc ?? {};
        } catch {
          return end(res, 400, JSON.stringify({ error: 'bad_json' }), 'application/json');
        }
        const ops = Object.entries(doc);
        if (typeof doc !== 'object' || Array.isArray(doc) || (ops.length > 0 && !validOps(ops)))
          return end(res, 400, JSON.stringify({ error: 'bad_doc' }), 'application/json');
        end(res, 200, JSON.stringify({ code: hub.create(doc) }), 'application/json');
      });
      return;
    }
    if (url.pathname === '/api/mod/research') {
      if (req.method !== 'POST') return end(res, 405, JSON.stringify({ error: 'method' }), 'application/json');
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json'))
        return end(res, 415, JSON.stringify({ error: 'content_type' }), 'application/json');
      if (Number(req.headers['content-length'] ?? 0) > MAX_MOD_BODY)
        return end(res, 413, JSON.stringify({ error: 'too_large' }), 'application/json');
      let body = '';
      let tooLarge = false;
      req.setEncoding('utf8');
      req.on('data', (c) => {
        if (tooLarge) return;
        body += c;
        if (body.length > MAX_MOD_BODY) {
          tooLarge = true;
          end(res, 413, JSON.stringify({ error: 'too_large' }), 'application/json');
          req.destroy();
        }
      });
      req.on('end', () => {
        if (tooLarge) return;
        const [status, answer] = modSync.report(ipOf(req), body);
        end(res, status, JSON.stringify(answer), 'application/json');
      });
      return;
    }
    if (url.pathname.startsWith('/api/')) return end(res, 404, 'not found');
    if (req.method !== 'GET' && req.method !== 'HEAD') return end(res, 405, 'method not allowed');
    serveStatic(req, res);
  });

  const wss = new WebSocketServer({ server, path: '/api/ws', maxPayload: MAX_MESSAGE });
  wss.on('connection', (ws, req) => {
    ws.ip = addressKey(ipOf(req));
    ws.alive = true;
    ws.on('pong', () => (ws.alive = true));
    ws.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      if (msg && typeof msg === 'object') hub.onMessage(ws, msg);
    });
    ws.on('close', () => hub.leave(ws));
  });
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 30_000);

  server.listen(port, host, () => console.log(`foundry-calc listening on http://${host}:${port}, static ${STATIC_DIR}, data ${dataDir}`));

  const close = () =>
    new Promise((done) => {
      clearInterval(heartbeat);
      clearInterval(expiry);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      server.close(() => {
        hub.flushAll();
        store.close();
        done();
      });
    });
  return { server, hub, close };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const app = startServer();
  for (const sig of ['SIGINT', 'SIGTERM'])
    process.on(sig, () => {
      app.close().then(() => process.exit(0));
    });
}
