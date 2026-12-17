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
  overrides: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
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

/** Old long format behind "#p=": lz-compressed JSON of the whole plan. Still read so saved links keep working. */
export function encodeShared(state: SharedState): string {
  return compressToEncodedURIComponent(JSON.stringify({ v: 1, ...state }));
}

// Short format behind "#s=": short keys, no defaults, "_base_" written as "!", then lz-compressed.
const KEYS = {
  inputs: 'i',
  disabledRecipes: 'd',
  enabledAlternatives: 'a',
  tagMachine: 'm',
  recipeMachine: 'r',
  allowHandCrafting: 'h',
  belt: 'b',
  pipe: 'p',
  minerByItem: 'n',
  research: 's',
  limits: 'l',
  mode: 'o',
  roundMachines: 'w',
  coreMining: 'c',
} as const satisfies Partial<Record<keyof Plan, string>>;
const BASE = /_base_/g;

const isEmpty = (v: unknown) =>
  v === undefined ||
  v === false ||
  (Array.isArray(v) && v.length === 0) ||
  (typeof v === 'object' && v !== null && Object.keys(v).length === 0);

/** Compact encoding for short share links. */
export function encodeShort({ version, plan }: SharedState): string {
  const p: Record<string, unknown> = {
    t: plan.targets.map((t) => (t.unit === 'machines' ? [t.itemId, t.rate, 1] : [t.itemId, t.rate])),
  };
  for (const [key, short] of Object.entries(KEYS)) {
    let v = plan[key as keyof Plan] as unknown;
    if (key === 'research' && plan.research) {
      const { mining, pumpjack } = plan.research;
      v = { ...(mining && { m: mining }), ...(pumpjack && { p: pumpjack }) };
    }
    if (key === 'mode' && v === 'exact') continue;
    if (!isEmpty(v)) p[short] = v;
  }
  const json = JSON.stringify([2, version?.replace(/^v/, '') ?? '', p]).replace(BASE, '!');
  return compressToEncodedURIComponent(json);
}

export function decodeShort(encoded: string): SharedState | undefined {
  try {
    const json = decompressFromEncodedURIComponent(encoded);
    if (!json) return undefined;
    const [v, version, p] = JSON.parse(json.replace(/!/g, '_base_')) as [number, string, Record<string, unknown>];
    if (v !== 2 || !p || typeof p !== 'object') return undefined;
    const plan: Record<string, unknown> = {
      targets: ((p.t ?? []) as [string, number, number?][]).map(([itemId, rate, machines]) => ({
        itemId,
        rate,
        ...(machines && { unit: 'machines' }),
      })),
    };
    for (const [key, short] of Object.entries(KEYS)) {
      const val = p[short];
      if (val === undefined) continue;
      plan[key] =
        key === 'research'
          ? { mining: (val as { m?: number }).m ?? 0, pumpjack: (val as { p?: number }).p ?? 0 }
          : val;
    }
    const parsed = planSchema.parse(plan);
    return { version: version ? `v${version}` : undefined, plan: { ...emptyPlan(), ...parsed } };
  } catch {
    return undefined;
  }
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

/** Reads a plan from "#s=<short>" or the old "#p=<encoded>". */
export function readHash(hash: string = browserLocation()?.hash ?? ''): SharedState | undefined {
  const m = /[#&]([sp])=([^&]+)/.exec(hash);
  if (!m) return undefined;
  return m[1] === 's' ? decodeShort(m[2]) : decodeShared(m[2]);
}

/** Removes "#s=…" / "#p=…" from the address bar so a reload does not open the shared plan again. */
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
  url.hash = `s=${encodeShort(state)}`;
  return url.toString();
}
