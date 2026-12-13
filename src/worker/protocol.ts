import type { Plan } from '../core/plan';
import type { SolveResult } from '../core/solver';
import type { RawGameFiles } from '../data/files';
import type { LayoutInput } from './layout';

export type WorkerRequest =
  | { id: number; type: 'load'; files: RawGameFiles }
  | { id: number; type: 'solve'; plan: Plan }
  | { id: number; type: 'layout'; graph: LayoutInput };

export type WorkerResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

export type SolveResponse = SolveResult;
