import type { Plan } from '../core/plan';
import type { Settings } from '../core/settings';

/** What one undo step restores: the factory's stored plan and the shared settings. */
export interface Snapshot {
  plan: Plan;
  settings: Settings;
}

/** Undo/redo stacks of one factory. Not persisted. */
export interface PlanHistory {
  past: Snapshot[];
  future: Snapshot[];
  /** Time of the last recorded edit, for coalescing. */
  lastAt: number;
}

export const HISTORY_LIMIT = 100;
/** Edits closer together than this (e.g. typing a rate) become one undo step. */
export const COALESCE_MS = 500;

export const emptyHistory = (): PlanHistory => ({ past: [], future: [], lastAt: 0 });

/** Records that the plan changed away from `previous` at time `now`. */
export function recordEdit(h: PlanHistory, previous: Snapshot, now: number): PlanHistory {
  if (h.past.length > 0 && h.future.length === 0 && now - h.lastAt < COALESCE_MS) {
    return { ...h, lastAt: now };
  }
  return { past: [...h.past, previous].slice(-HISTORY_LIMIT), future: [], lastAt: now };
}

/** Steps back from `current`. Undefined when there is nothing to undo. */
export function undoEdit(h: PlanHistory, current: Snapshot): { history: PlanHistory; state: Snapshot } | undefined {
  const state = h.past.at(-1);
  if (!state) return undefined;
  return { state, history: { past: h.past.slice(0, -1), future: [current, ...h.future], lastAt: 0 } };
}

/** Steps forward from `current`. Undefined when there is nothing to redo. */
export function redoEdit(h: PlanHistory, current: Snapshot): { history: PlanHistory; state: Snapshot } | undefined {
  const state = h.future[0];
  if (!state) return undefined;
  return { state, history: { past: [...h.past, current], future: h.future.slice(1), lastAt: 0 } };
}

/** Applies a change made by someone else to every step, so undo only takes back this user's own edits. */
export function rebaseHistory(h: PlanHistory, fn: (s: Snapshot) => Snapshot): PlanHistory {
  return { ...h, past: h.past.map(fn), future: h.future.map(fn) };
}
