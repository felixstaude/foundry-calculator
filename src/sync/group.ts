import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { createFactory, type Factory } from '../state/factories';
import { rebaseHistory } from '../state/history';
import { resolveActive, setGameProgress, syncedFactories, useStore, withoutUndo, type AppState } from '../state/store';
import { applyOps, decodeWorkspace, diffDocs, encodeWorkspace, gameOf, normalizeCode, rebaseSnapshot, withoutGameKeys, type Doc, type Op } from './codec';

/** Groups need the sync server; the GitHub Pages build has none. */
export const GROUPS_ENABLED = import.meta.env.VITE_GROUPS === '1';

export type GroupStatus = 'connecting' | 'online' | 'offline' | 'not_found';

interface GroupUi {
  /** Codes this browser has joined, newest first. */
  groups: string[];
  /** Code of the open group; undefined = local factories. */
  active?: string;
  status: GroupStatus;
  peers: number;
  /** Mod code of the open group for the game mod (write-only access to the research state); null: none. */
  modCode?: string | null;
}

export const useGroups = create<GroupUi>()(
  persist((): GroupUi => ({ groups: [], active: undefined, status: 'offline', peers: 0 }), {
    name: 'foundry-calculator-groups',
    partialize: (s) => ({ groups: s.groups, active: s.active }),
  }),
);

const apiBase = () => `${import.meta.env.BASE_URL}api`;
const wsUrl = () => {
  const loc = window.location;
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}${apiBase()}/ws`;
};

// ---------- Local workspace while a group is open ----------

/** The browser's own factories; kept aside while a group is open and restored when it is left. */
export interface Stash {
  factories: Factory[];
  activeId: string;
  settings: AppState['settings'];
}

const workspaceOf = (s: AppState) => ({ settings: s.settings, factories: syncedFactories(s) });

/** Puts a decoded workspace into the store, keeping the user's tab and unchanged objects. */
function showWorkspace(doc: Doc, opts: { ops?: readonly Op[]; activeId?: string } = {}) {
  const s = useStore.getState();
  const ws = decodeWorkspace(doc);
  const old = new Map(syncedFactories(s).map((f) => [f.id, f]));
  let factories = ws.factories.map((f) => {
    const prev = old.get(f.id);
    return prev && JSON.stringify(prev) === JSON.stringify(f) ? prev : f;
  });
  if (factories.length === 0) factories = [createFactory(s.lang === 'de' ? 'Fabrik 1' : 'Factory 1')];
  const settings = JSON.stringify(ws.settings) === JSON.stringify(s.settings) ? s.settings : ws.settings;
  const wanted = opts.activeId ?? s.activeId;
  const active = factories.find((f) => f.id === wanted) ?? factories[0];
  let history = s.history;
  if (opts.ops) {
    history = Object.fromEntries(Object.entries(s.history).map(([id, h]) => [id, rebaseHistory(h, (snap) => rebaseSnapshot(snap, id, opts.ops!))]));
  }
  withoutUndo(() =>
    useStore.setState({
      factories,
      settings,
      activeId: active.id,
      ownPlan: active.plan,
      plan: active.plan === s.ownPlan && settings === s.settings ? s.plan : resolveActive(active.plan, settings),
      history,
    }),
  );
}

// ---------- Connection ----------

interface Batch {
  id: number;
  ops: Op[];
}

class Connection {
  private ws?: WebSocket;
  private server: Doc;
  private pending: Batch[] = [];
  private view: Doc;
  private nextId = 1;
  private joined = false;
  private closed = false;
  private retry = 500;
  private timer?: ReturnType<typeof setTimeout>;
  private unsub: () => void;

  constructor(readonly code: string, cached: { server: Doc; pending: Batch[] } | undefined, seeded = false) {
    this.server = cached?.server ?? {};
    this.pending = cached?.pending ?? [];
    this.nextId = Math.max(0, ...this.pending.map((b) => b.id)) + 1;
    const start = this.pending.reduce((d, b) => applyOps(d, b.ops), this.server);
    setGameProgress(gameOf(start));
    showWorkspace(withoutGameKeys(start), { activeId: cachedActive(code) });
    this.view = encodeWorkspace(workspaceOf(useStore.getState()));
    // Keep the start state (e.g. a new group's seed) even if the server is not reached before a reload.
    if (seeded) this.cache();
    this.unsub = useStore.subscribe((s, prev) => {
      if (s.factories === prev.factories && s.ownPlan === prev.ownPlan && s.settings === prev.settings && s.activeId === prev.activeId) return;
      if (s.activeId !== prev.activeId) saveActive(code, s.activeId);
      this.schedule();
    });
    this.connect();
  }

  private sendTimer?: ReturnType<typeof setTimeout>;
  /** Local edits are collected for a moment (typing) and sent as one batch. */
  private schedule() {
    this.sendTimer ??= setTimeout(() => {
      this.sendTimer = undefined;
      this.collect();
    }, 120);
  }

  private collect() {
    const cur = encodeWorkspace(workspaceOf(useStore.getState()));
    const ops = diffDocs(this.view, cur);
    this.view = cur;
    if (ops.length === 0) return;
    const batch = { id: this.nextId++, ops };
    this.pending.push(batch);
    this.send(batch);
    this.cache();
  }

  private send(batch: Batch) {
    if (this.joined && this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'ops', ...batch }));
  }

  private connect() {
    if (this.closed) return;
    useGroups.setState({ status: this.joined ? 'offline' : 'connecting' });
    const ws = new WebSocket(wsUrl());
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', code: this.code }));
    ws.onmessage = (e) => this.onMessage(JSON.parse(String(e.data)));
    ws.onclose = () => {
      this.joined = false;
      if (this.closed) return;
      if (useGroups.getState().status !== 'not_found') {
        useGroups.setState({ status: 'offline', peers: 0 });
        this.timer = setTimeout(() => this.connect(), this.retry);
        this.retry = Math.min(this.retry * 2, 15_000);
      }
    };
  }

  private onMessage(m: { t: string; [k: string]: unknown }) {
    if (m.t === 'state') {
      this.collect();
      this.server = m.doc as Doc;
      this.joined = true;
      this.retry = 500;
      useGroups.setState({ status: 'online' });
      for (const b of this.pending) this.send(b);
      this.ws?.send(JSON.stringify({ t: 'modcode' }));
      this.refresh();
    } else if (m.t === 'ops') {
      this.collect();
      const ops = m.ops as Op[];
      this.server = applyOps(this.server, ops);
      this.refresh(ops);
    } else if (m.t === 'ack') {
      const i = this.pending.findIndex((b) => b.id === m.id);
      if (i >= 0) {
        this.server = applyOps(this.server, this.pending[i].ops);
        this.pending.splice(i, 1);
        this.cache();
      }
    } else if (m.t === 'modcode') {
      useGroups.setState({ modCode: typeof m.code === 'string' && /^\d{10}$/.test(m.code) ? m.code : null });
    } else if (m.t === 'peers') {
      useGroups.setState({ peers: m.n as number });
    } else if (m.t === 'error') {
      // Unknown code, or too many unknown codes tried from this address: stop retrying.
      if (m.error === 'not_found' || m.error === 'rate_limited') {
        useGroups.setState({ status: 'not_found' });
        this.ws?.close();
      } else if (m.id !== undefined) {
        // Refused batch (too large or invalid): drop it, the server state wins.
        this.pending = this.pending.filter((b) => b.id !== m.id);
        this.refresh();
      }
    }
  }

  /** Shows server state + own pending edits. */
  private refresh(ops?: readonly Op[]) {
    const full = this.pending.reduce((d, b) => applyOps(d, b.ops), this.server);
    setGameProgress(gameOf(full));
    const view = withoutGameKeys(full);
    if (diffDocs(this.view, view).length > 0) showWorkspace(view, { ops });
    this.view = encodeWorkspace(workspaceOf(useStore.getState()));
    this.cache();
  }

  private cacheTimer?: ReturnType<typeof setTimeout>;
  private cache() {
    this.cacheTimer ??= setTimeout(() => {
      this.cacheTimer = undefined;
      try {
        localStorage.setItem(cacheKey(this.code), JSON.stringify({ server: this.server, pending: this.pending }));
      } catch {
        // Storage full or unavailable: the server still has the group.
      }
    }, 500);
  }

  /** Asks the server for a new mod code (ends the old one) or to remove it. */
  modCode(op: 'new' | 'revoke') {
    if (this.joined && this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'modcode', op }));
  }

  close() {
    this.collect();
    this.closed = true;
    clearTimeout(this.timer);
    clearTimeout(this.sendTimer);
    if (this.cacheTimer) {
      clearTimeout(this.cacheTimer);
      this.cacheTimer = undefined;
      localStorage.setItem(cacheKey(this.code), JSON.stringify({ server: this.server, pending: this.pending }));
    }
    this.unsub();
    this.ws?.close();
  }
}

const cacheKey = (code: string) => `foundry-calculator-group:${code}`;
const activeKey = (code: string) => `foundry-calculator-group-active:${code}`;
const readCache = (code: string) => {
  try {
    const raw = localStorage.getItem(cacheKey(code));
    return raw ? (JSON.parse(raw) as { server: Doc; pending: Batch[] }) : undefined;
  } catch {
    return undefined;
  }
};
const cachedActive = (code: string) => localStorage.getItem(activeKey(code)) ?? undefined;
const saveActive = (code: string, id: string) => localStorage.setItem(activeKey(code), id);

let conn: Connection | undefined;

/** New mod code for the open group (the old one stops working) or none ('revoke'). */
export const changeModCode = (op: 'new' | 'revoke') => conn?.modCode(op);

/** Opens a group: the local factories are put aside and the group's are shown and synced. */
export function openGroup(code: string, seed?: Doc) {
  if (conn?.code === code) return;
  conn?.close();
  conn = undefined;
  const s = useStore.getState();
  if (!s.localStash) useStore.setState({ localStash: { factories: syncedFactories(s), activeId: s.activeId, settings: s.settings } });
  withoutUndo(() => useStore.setState({ history: {} }));
  useGroups.setState((g) => ({ active: code, groups: [code, ...g.groups.filter((c) => c !== code)], status: 'connecting', peers: 0, modCode: undefined }));
  const cached = readCache(code);
  conn = new Connection(code, cached ?? (seed ? { server: seed, pending: [] } : undefined), !cached && !!seed);
}

/** Back to this browser's own factories. */
export function openLocal() {
  conn?.close();
  conn = undefined;
  const stash = useStore.getState().localStash;
  useGroups.setState({ active: undefined, status: 'offline', peers: 0, modCode: undefined });
  setGameProgress(undefined);
  if (!stash) return;
  const active = stash.factories.find((f) => f.id === stash.activeId) ?? stash.factories[0];
  withoutUndo(() =>
    useStore.setState({
      factories: stash.factories,
      activeId: active.id,
      settings: stash.settings,
      ownPlan: active.plan,
      plan: resolveActive(active.plan, stash.settings),
      history: {},
      localStash: undefined,
    }),
  );
}

/** Forgets a group in this browser (the group itself stays on the server). */
export function forgetGroup(code: string) {
  if (useGroups.getState().active === code) openLocal();
  useGroups.setState((g) => ({ groups: g.groups.filter((c) => c !== code) }));
  localStorage.removeItem(cacheKey(code));
  localStorage.removeItem(activeKey(code));
}

/** Creates a group from the current local factories and opens it. */
export async function createGroup(): Promise<string> {
  const s = useStore.getState();
  const local = s.localStash ?? { factories: syncedFactories(s), settings: s.settings };
  const doc = encodeWorkspace({ settings: local.settings, factories: local.factories });
  const res = await fetch(`${apiBase()}/groups`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ doc }) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { code } = (await res.json()) as { code: string };
  openGroup(code, doc);
  return code;
}

export function joinGroup(input: string): boolean {
  const code = normalizeCode(input);
  if (!code) return false;
  openGroup(code);
  return true;
}

export const inviteLink = (code: string) => {
  const url = new URL(window.location.href);
  url.hash = `g=${code}`;
  return url.toString();
};

/** On start: open a group from an invite link (#g=CODE) or the group open last time. */
export function initGroups() {
  if (!GROUPS_ENABLED) return;
  const m = /[#&]g=([^&]+)/.exec(window.location.hash);
  if (m) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (joinGroup(decodeURIComponent(m[1]))) return;
  }
  const { active } = useGroups.getState();
  // A plan opened from a share link lands in the local factories, so they stay open.
  if (active && !useStore.getState().sharedFactoryId) openGroup(active);
  else if (active) useGroups.setState({ active: undefined });
}
