/// <reference lib="webworker" />
import loadHighs from 'highs';
import wasmUrl from 'highs/runtime?url';
import { normalizeGameData } from '../data/normalize';
import { solvePlan, type LpSolver } from '../core/solver';
import type { GameData } from '../core/model';
import { layoutGraph } from './layout';
import type { WorkerRequest, WorkerResponse } from './protocol';

const highsPromise = loadHighs({ locateFile: () => wasmUrl });
let data: GameData | undefined;

async function handle(req: WorkerRequest): Promise<unknown> {
  switch (req.type) {
    case 'load': {
      const f = req.files;
      data = normalizeGameData(f.version, f.recipes, f.machines, f.tags);
      return { version: data.version };
    }
    case 'solve': {
      if (!data) throw new Error('No game data loaded');
      const highs = (await highsPromise) as unknown as LpSolver;
      return solvePlan(highs, data, req.plan);
    }
    case 'layout':
      return layoutGraph(req.graph);
  }
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  let res: WorkerResponse;
  try {
    res = { id: req.id, ok: true, result: await handle(req) };
  } catch (err) {
    res = { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(res);
};
