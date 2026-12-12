import type { Plan } from '../core/plan';

/** Undo/redo stacks of one factory. Not persisted. */
export interface PlanHistory {
  past: Plan[];
  future: Plan[];
  /** Time of the last recorded edit, for coalescing. */
  lastAt: number;
}

export const HISTORY_LIMIT = 100;
/** Edits closer together than this (e.g. typing a rate) become one undo step. */
export const COALESCE_MS = 500;

export const emptyHistory = (): PlanHistory => ({ past: [], future: [], lastAt: 0 });

/** Records that the plan changed away from `previous` at time `now`. */
export function recordEdit(h: PlanHistory, previous: Plan, now: number): PlanHistory {
  if (h.past.length > 0 && h.future.length === 0 && now - h.lastAt < COALESCE_MS) {
    return { ...h, lastAt: now };
  }
  return { past: [...h.past, previous].slice(-HISTORY_LIMIT), future: [], lastAt: now };
}

/** Steps back from `current`. Undefined when there is nothing to undo. */
export function undoEdit(h: PlanHistory, current: Plan): { history: PlanHistory; plan: Plan } | undefined {
  const plan = h.past.at(-1);
  if (!plan) return undefined;
  return { plan, history: { past: h.past.slice(0, -1), future: [current, ...h.future], lastAt: 0 } };
}

/** Steps forward from `current`. Undefined when there is nothing to redo. */
export function redoEdit(h: PlanHistory, current: Plan): { history: PlanHistory; plan: Plan } | undefined {
  const plan = h.future[0];
  if (!plan) return undefined;
  return { plan, history: { past: [...h.past, current], future: h.future.slice(1), lastAt: 0 } };
}
