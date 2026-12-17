import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import WebSocket from 'ws';
import { startServer } from './server.mjs';

const port = 39000 + Math.floor(Math.random() * 1000);
const dir = mkdtempSync(join(tmpdir(), 'foundry-calc-'));
let app;
before(() => {
  app = startServer({ port, host: '127.0.0.1', dataDir: dir });
});
after(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

const base = `http://127.0.0.1:${port}`;
const create = async (doc) => (await (await fetch(`${base}/api/groups`, { method: 'POST', body: JSON.stringify({ doc }) })).json()).code;

/** A client that collects messages and can wait for one of a type. */
async function client() {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/ws`);
  const inbox = [];
  const waiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(String(d));
    const i = waiters.findIndex((w) => w.t === m.t);
    if (i >= 0) waiters.splice(i, 1)[0].resolve(m);
    else inbox.push(m);
  });
  await new Promise((r) => ws.on('open', r));
  return {
    send: (m) => ws.send(JSON.stringify(m)),
    next: (t) => {
      const i = inbox.findIndex((m) => m.t === t);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      return new Promise((resolve) => waiters.push({ t, resolve }));
    },
    close: () => ws.close(),
  };
}

test('creates a group with a 10 digit code', async () => {
  const code = await create({ 'f|a|name': 'A' });
  assert.match(code, /^\d{10}$/);
});

test('two clients see each other\'s ops; the sender gets an ack', async () => {
  const code = await create({ 'f|a|name': 'A' });
  const a = await client();
  const b = await client();
  a.send({ t: 'join', code });
  b.send({ t: 'join', code });
  assert.deepEqual((await a.next('state')).doc, { 'f|a|name': 'A' });
  await b.next('state');
  a.send({ t: 'ops', id: 1, ops: [['f|a|p|mode', 'maximize'], ['f|a|name', null]] });
  assert.equal((await a.next('ack')).id, 1);
  assert.deepEqual((await b.next('ops')).ops, [['f|a|p|mode', 'maximize'], ['f|a|name', null]]);
  a.close();
  b.close();
  // Persisted: a new client gets the changed doc.
  const c = await client();
  c.send({ t: 'join', code });
  assert.deepEqual((await c.next('state')).doc, { 'f|a|p|mode': 'maximize' });
  c.close();
});

test('unknown codes and bad ops are refused', async () => {
  const a = await client();
  a.send({ t: 'join', code: '0000000000' });
  assert.equal((await a.next('error')).error, 'not_found');
  const code = await create({});
  a.send({ t: 'join', code });
  await a.next('state');
  a.send({ t: 'ops', id: 2, ops: [['evil', 1]] });
  assert.equal((await a.next('error')).error, 'bad_ops');
  a.close();
});

test('serves the API health check', async () => {
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
});

test('guessing codes is limited per address', async () => {
  const { createHub } = await import('./server.mjs');
  const store = { get: { get: () => undefined }, touch: { run() {} } };
  const hub = createHub(store, { maxMisses: 3 });
  const sent = [];
  const ws = { ip: '1.2.3.4', readyState: 1, send: (m) => sent.push(JSON.parse(m).error) };
  for (let i = 0; i < 5; i++) hub.onMessage(ws, { t: 'join', code: '1234567890' });
  assert.deepEqual(sent, ['not_found', 'not_found', 'not_found', 'rate_limited', 'rate_limited']);
});

// ---------- Game mod sync ----------

const report = (body, headers = { 'content-type': 'application/json' }) =>
  fetch(`${base}/api/mod/research`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });

async function groupWithModCode() {
  const code = await create({ 'f|a|name': 'A' });
  const a = await client();
  a.send({ t: 'join', code });
  await a.next('state');
  a.send({ t: 'modcode' });
  assert.equal((await a.next('modcode')).code, null);
  a.send({ t: 'modcode', op: 'new' });
  const mod = (await a.next('modcode')).code;
  assert.match(mod, /^\d{10}$/);
  assert.notEqual(mod, code);
  return { code, mod, a };
}

test('the mod writes the research state into the group; members see it live', async () => {
  const { code, mod, a } = await groupWithModCode();
  const res = await report({ code: mod, game: '0.6.0.29665', research: ['_base_b', '_base_a', '_base_a'], unlocks: ['_base_x'], levels: { _base_pumpjack_efficiency: 3 } });
  assert.equal(res.status, 200);
  // The answer carries nothing from the group.
  assert.deepEqual(await res.json(), { ok: true });
  const { ops } = await a.next('ops');
  assert.equal(ops[0][0], 'g|game');
  assert.deepEqual(ops[0][1].research, ['_base_a', '_base_b']);
  assert.deepEqual(ops[0][1].levels, { _base_pumpjack_efficiency: 3 });
  assert.equal(typeof ops[0][1].at, 'number');
  a.close();
  // Stored with the group.
  const c = await client();
  c.send({ t: 'join', code });
  assert.deepEqual((await c.next('state')).doc['g|game'].unlocks, ['_base_x']);
  c.close();
});

test('the group code itself is no mod code, and a new mod code ends the old one', async () => {
  const { code, mod, a } = await groupWithModCode();
  assert.equal((await report({ code, game: '1', research: [] })).status, 404);
  a.send({ t: 'modcode', op: 'new' });
  const mod2 = (await a.next('modcode')).code;
  assert.notEqual(mod2, mod);
  assert.equal((await report({ code: mod, game: '1', research: [] })).status, 404);
  assert.equal((await report({ code: mod2, game: '1', research: [] })).status, 200);
  a.send({ t: 'modcode', op: 'revoke' });
  assert.equal((await a.next('modcode')).code, null);
  await new Promise((r) => setTimeout(r, 2100));
  assert.equal((await report({ code: mod2, game: '1', research: [] })).status, 404);
  a.close();
});

test('mod reports are checked strictly', async () => {
  const { parseReport } = await import('./modsync.mjs');
  const ok = { code: '0123456789', game: '0.6.0.29665', research: ['_base_a'] };
  assert.ok(parseReport(ok));
  assert.equal(parseReport({ ...ok, extra: 1 }), undefined);
  assert.equal(parseReport({ ...ok, code: '012345678' }), undefined);
  assert.equal(parseReport({ ...ok, code: 12345678901 }), undefined);
  assert.equal(parseReport({ ...ok, research: ['<script>'] }), undefined);
  assert.equal(parseReport({ ...ok, research: ['a'.repeat(101)] }), undefined);
  assert.equal(parseReport({ ...ok, research: Array.from({ length: 3001 }, (_, i) => `r${i}`) }), undefined);
  assert.equal(parseReport({ ...ok, research: '_base_a' }), undefined);
  assert.equal(parseReport({ ...ok, levels: { a: -1 } }), undefined);
  assert.equal(parseReport({ ...ok, levels: { a: 1.5 } }), undefined);
  assert.equal(parseReport({ ...ok, levels: { 'a b': 1 } }), undefined);
  assert.equal(parseReport({ ...ok, levels: [] }), undefined);
  assert.equal(parseReport({ ...ok, game: '../x' }), undefined);
  assert.equal(parseReport({ ...ok, __proto__: { x: 1 } }).value.research[0], '_base_a');
  assert.equal(parseReport(JSON.parse('{"code":"0123456789","game":"1","research":[],"__proto__":{"x":1}}')), undefined);
  assert.equal(parseReport(null), undefined);
  assert.equal(parseReport([]), undefined);

  assert.equal((await report('{nope')).status, 400);
  assert.equal((await report(ok, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await fetch(`${base}/api/mod/research`)).status, 405);
  const big = JSON.stringify({ ...ok, research: ['x'.repeat(70_000)] });
  assert.equal((await report(big)).status, 413);
});

test('guessing mod codes and writing too often are limited', async () => {
  const { createModSync } = await import('./modsync.mjs');
  let t = 0;
  const store = { modGroup: { get: (c) => (c === '1111111111' ? { code: 'G' } : undefined) }, modUsed: { run() {} } };
  const writes = [];
  const hub = { setKey: (...a) => writes.push(a) };
  const sync = createModSync(store, hub, { now: () => t, maxMisses: 3 });
  const body = (code, research = []) => JSON.stringify({ code, game: '1', research });
  for (let i = 0; i < 3; i++) assert.equal(sync.report('ip', body('2222222222'))[0], 404);
  assert.equal(sync.report('ip', body('1111111111'))[0], 429);
  assert.equal(sync.report('other', body('1111111111'))[0], 200);
  t += 500;
  assert.equal(sync.report('other', body('1111111111', ['a']))[0], 429);
  t += 2000;
  assert.equal(sync.report('other', body('1111111111', ['a']))[0], 200);
  assert.equal(writes.length, 2);
  // An unchanged report is written too (it updates the time of the last report).
  t += 2001;
  assert.equal(sync.report('other', body('1111111111', ['a']))[0], 200);
  assert.equal(writes.length, 3);
  t += 600_001;
  assert.equal(sync.report('ip', body('1111111111', ['b']))[0], 200);

  // Many addresses guessing: after the overall budget, an address with a miss gets no second try.
  const wide = createModSync(store, hub, { now: () => t, maxGlobalMisses: 2 });
  assert.equal(wide.report('a', body('2222222222'))[0], 404);
  assert.equal(wide.report('b', body('2222222222'))[0], 404);
  assert.equal(wide.report('a', body('2222222222'))[0], 429);
  assert.equal(wide.report('c', body('2222222222'))[0], 404);
  t += 2001;
  assert.equal(wide.report('d', body('1111111111', ['c']))[0], 200);
});

test('limits count IPv6 addresses by their /64 network', async () => {
  const { addressKey } = await import('./modsync.mjs');
  assert.equal(addressKey('203.0.113.7'), '203.0.113.7');
  assert.equal(addressKey('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(addressKey('2a01:4f8:231:710::2'), '2a01:4f8:231:710::/64');
  assert.equal(addressKey('2a01:04f8:0231:0710:dead:beef:1:2'), '2a01:4f8:231:710::/64');
  assert.equal(addressKey('2a01:4f8::1'), '2a01:4f8:0:0::/64');
});

test('rate-limit tables never drop live entries, and IPv6 sites are counted as a whole', async () => {
  const { createModSync, windowCounter } = await import('./modsync.mjs');
  let t = 0;
  const c = windowCounter(1, 1000, () => t, 3);
  for (const k of ['a', 'b', 'c']) c.add(k);
  // Full of live entries: a new key counts as over the limit instead of evicting 'a'.
  assert.equal(c.full('d'), true);
  c.add('d');
  assert.equal(c.full('a'), true);
  t += 1001;
  assert.equal(c.full('d'), false);

  const store = { modGroup: { get: () => undefined }, modUsed: { run() {} } };
  const sync = createModSync(store, { setKey() {} }, { now: () => t, maxMisses: 100, maxSiteMisses: 3 });
  const body = JSON.stringify({ code: '2222222222', game: '1', research: [] });
  const statuses = [1, 2, 3, 4, 5].map((i) => sync.report(`2001:db8:1:${i}::1`, body)[0]);
  assert.deepEqual(statuses, [404, 404, 404, 429, 429]);
  assert.equal(sync.report('2001:db8:2:1::1', body)[0], 404);
});

test('mod codes and group codes never collide; a full group refuses the report', async () => {
  const { createModSync } = await import('./modsync.mjs');
  const store = {
    modGroup: { get: (c) => (c === '1111111111' ? { code: 'G' } : undefined) },
    modUsed: { run() {} },
    get: { get: () => ({}) },
  };
  const sync = createModSync(store, { setKey: () => false });
  assert.equal(sync.report('x', JSON.stringify({ code: '1111111111', game: '1', research: [] }))[0], 413);
  // Every candidate is "taken" as a group code here, so a new mod code is never handed out as one.
  let tries = 0;
  const { newModCode } = await import('./modsync.mjs');
  const code = newModCode((c) => ++tries < 5 || !!store.modGroup.get(c));
  assert.equal(tries, 5);
  assert.match(code, /^\d{10}$/);
});
