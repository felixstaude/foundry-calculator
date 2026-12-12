import { useEffect, useState } from 'react';
import type { GameData } from '../core/model';
import type { SolveResult } from '../core/solver';
import { loadIndex, loadVersionFiles } from '../data/load';
import { normalizeGameData } from '../data/normalize';
import type { IndexFile } from '../data/schema';
import { getSolverClient } from '../worker/client';
import { useStore } from './store';

export type GameState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; index: IndexFile; data: GameData };

/** Loads the version index and the selected version, and hands the data to the solver worker. */
export function useGameData(): GameState {
  const version = useStore((s) => s.version);
  const [state, setState] = useState<GameState>({ status: 'loading' });

  // On a version switch the previous data stays on screen until the new version is ready.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const index = await loadIndex();
      const v = version && index.versions.some((x) => x.version === version) ? version : index.latest;
      const files = await loadVersionFiles(v);
      const data = normalizeGameData(v, files.recipes, files.machines, files.tags, files.logistics);
      // A newer version request may have started meanwhile; never let an old load reach the worker after it.
      if (cancelled) return;
      await getSolverClient().load(files);
      if (!cancelled) setState({ status: 'ready', index, data });
    })().catch((e: unknown) => {
      if (!cancelled) setState({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    });
    return () => {
      cancelled = true;
    };
  }, [version]);

  return state;
}

export type SolveState = { pending: boolean; result?: SolveResult; error?: string };

/** Re-solves in the worker whenever the plan changes. Stale answers are dropped. */
export function useSolve(data: GameData | undefined): SolveState {
  const plan = useStore((s) => s.plan);
  const [state, setState] = useState<SolveState>({ pending: false });

  useEffect(() => {
    if (!data) return;
    let stale = false;
    setState((s) => ({ ...s, pending: true }));
    const timer = setTimeout(() => {
      getSolverClient()
        .solve(plan)
        .then((result) => !stale && setState({ pending: false, result }))
        .catch((e: unknown) => !stale && setState({ pending: false, error: String(e) }));
    }, 50);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [data, plan]);

  return state;
}
