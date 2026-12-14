import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';
import { z } from 'zod';
import { emptyPlan, type Plan } from '../core/plan';

export const planSchema = z.object({
  targets: z
    .array(z.object({ itemId: z.string(), rate: z.number(), unit: z.enum(['perMin', 'machines']).optional() }))
    .default([]),
  inputs: z.array(z.string()).default([]),
  disabledRecipes: z.array(z.string()).default([]),
  enabledAlternatives: z.array(z.string()).optional(),
  tagMachine: z.record(z.string(), z.string()).default({}),
  recipeMachine: z.record(z.string(), z.string()).default({}),
  allowHandCrafting: z.boolean().default(false),
  belt: z.string().optional(),
  pipe: z.string().optional(),
  minerByItem: z.record(z.string(), z.string()).optional(),
  research: z
    .object({ mining: z.number().int().min(0).optional(), pumpjack: z.number().int().min(0).optional() })
    .optional(),
  limits: z.record(z.string(), z.number()).optional(),
  mode: z.enum(['exact', 'maximize']).optional(),
  roundMachines: z.boolean().optional(),
  coreMining: z.boolean().optional(),
});

export const sharedStateSchema = z.object({
  v: z.literal(1),
  version: z.string().optional(),
  plan: planSchema,
});

export interface SharedState {
  version?: string;
  plan: Plan;
}

export function encodeShared(state: SharedState): string {
  return compressToEncodedURIComponent(JSON.stringify({ v: 1, ...state }));
}

export function decodeShared(encoded: string): SharedState | undefined {
  try {
    const json = decompressFromEncodedURIComponent(encoded);
    if (!json) return undefined;
    const parsed = sharedStateSchema.parse(JSON.parse(json));
    return { version: parsed.version, plan: { ...emptyPlan(), ...parsed.plan } };
  } catch {
    return undefined;
  }
}

// Typed by hand so this module also compiles for the Node tests, which have no DOM lib.
const browserLocation = () => (globalThis as unknown as { location?: { hash: string; href: string } }).location;

/** Reads a plan from "#p=<encoded>". */
export function readHash(hash: string = browserLocation()?.hash ?? ''): SharedState | undefined {
  const m = /[#&]p=([^&]+)/.exec(hash);
  return m ? decodeShared(m[1]) : undefined;
}

/** Removes "#p=…" from the address bar so a reload does not open the shared plan again. */
export function clearHash(): void {
  const g = globalThis as unknown as {
    location?: { hash: string; pathname: string; search: string };
    history?: { replaceState(data: unknown, unused: string, url: string): void };
  };
  if (!g.location?.hash || !g.history) return;
  g.history.replaceState(null, '', g.location.pathname + g.location.search);
}

export function shareUrl(state: SharedState): string {
  const url = new URL(browserLocation()!.href);
  url.hash = `p=${encodeShared(state)}`;
  return url.toString();
}
