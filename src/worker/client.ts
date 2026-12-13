import type { Plan } from '../core/plan';
import type { SolveResult } from '../core/solver';
import type { RawGameFiles } from '../data/files';
import type { LayoutInput, LayoutOutput } from './layout';
import type { WorkerRequest, WorkerResponse } from './protocol';

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

/** Promise wrapper around the solver web worker. */
export class SolverClient {
  private worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' });
  private nextId = 1;
  private pending = new Map<number, Pending>();

  constructor() {
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.result);
      else p.reject(new Error(e.data.error));
    };
  }

  private call<T>(req: WithoutId<WorkerRequest>): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ ...req, id } as WorkerRequest);
    });
  }

  load(files: RawGameFiles) {
    return this.call<{ version: string }>({ type: 'load', files });
  }

  solve(plan: Plan) {
    return this.call<SolveResult>({ type: 'solve', plan });
  }

  /** ELK layered layout, left to right. */
  layout(graph: LayoutInput) {
    return this.call<LayoutOutput>({ type: 'layout', graph });
  }
}

let client: SolverClient | undefined;
export const getSolverClient = () => (client ??= new SolverClient());
