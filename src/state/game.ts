import { useEffect, useMemo, useState } from 'react';
import type { GameData } from '../core/model';
import type { Plan } from '../core/plan';
import type { SolveResult } from '../core/solver';
import { normalizeFiles } from '../data';
import type { RawGameFiles } from '../data/files';
import { loadIndex, loadVersionFiles } from '../data/load';
import { defaultVersion } from '../data/versions';
import type { IndexFile } from '../data/schema';
import { getSolverClient } from '../worker/client';
import { useStore } from './store';

export type GameState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; index: IndexFile; data: GameData };

type Loaded = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; index: IndexFile; files: RawGameFiles };

/**
 * Loads the version index and the selected version, and hands the data to the solver worker.
 * Names are localized per UI language, so a language switch re-normalizes without refetching.
 */
export function useGameData(): GameState {
  const version = useStore((s) => s.version);
  const lang = useStore((s) => s.lang);
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });

  // On a version switch the previous data stays on screen until the new version is ready.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { format, index } = await loadIndex();
      const v = version && index.versions.some((x) => x.version === version) ? version : defaultVersion(index);
      const files = await loadVersionFiles(format, v);
      // A newer version request may have started meanwhile; never let an old load reach the worker after it.
      if (cancelled) return;
      // The worker validates while normalizing, and only solves, so it gets no localization.
      await getSolverClient().load(files.format === 'v1' ? { ...files, loc: {} } : files);
      if (!cancelled) setLoaded({ status: 'ready', index, files });
    })().catch((e: unknown) => {
      if (!cancelled) setLoaded({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    });
    return () => {
      cancelled = true;
    };
  }, [version]);

  const files = loaded.status === 'ready' ? loaded.files : undefined;
  const data = useMemo(() => files && normalizeFiles(files, lang), [files, lang]);
  return loaded.status === 'ready' ? { status: 'ready', index: loaded.index, data: data! } : loaded;
}

export type SolveState = { pending: boolean; result?: SolveResult; error?: string };

/** Re-solves in the worker whenever the plan changes. Stale answers are dropped. */
export function useSolve(data: GameData | undefined): SolveState {
  return usePlanSolve(data, useStore((s) => s.plan));
}

/** Solves any plan in the worker, e.g. the power calculator's derived plan. */
export function usePlanSolve(data: GameData | undefined, plan: Plan | undefined): SolveState {
  const [state, setState] = useState<SolveState>({ pending: false });

  useEffect(() => {
    if (!data || !plan) return;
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
