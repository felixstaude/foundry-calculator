import { z } from 'zod';
import { emptyPlan, type Plan } from '../core/plan';
import { planSchema } from './share';

/** One saved plan with a name. */
export interface Factory {
  id: string;
  name: string;
  plan: Plan;
}

export const newFactoryId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export const createFactory = (name: string, plan: Plan = emptyPlan()): Factory => ({ id: newFactoryId(), name, plan });

/** First "<base> N" that is not taken, e.g. "Fabrik 3". */
export function nextFactoryName(factories: readonly Factory[], base: string): string {
  const names = new Set(factories.map((f) => f.name));
  for (let n = factories.length + 1; ; n++) if (!names.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** "Fabrik 3" / "Factory 3": a name nobody chose, so the tab shows the factory's outputs instead. */
export const isDefaultName = (name: string) => /^(Fabrik|Factory) \d+$/.test(name);

/** Tab title: the chosen name, or for a default name the target items ("Science Pack I + Science Pack II"). */
export function factoryTitle(f: Pick<Factory, 'name' | 'plan'>, itemName: (id: string) => string): string {
  if (!isDefaultName(f.name) || f.plan.targets.length === 0) return f.name;
  const names = f.plan.targets.map((t) => itemName(t.itemId));
  return names.length > 3 ? `${names.slice(0, 3).join(' + ')} +${names.length - 3}` : names.join(' + ');
}

/** `name`, or `name (2)`, `name (3)`… if it is taken. */
export function uniqueName(factories: readonly Factory[], name: string): string {
  const names = new Set(factories.map((f) => f.name));
  if (!names.has(name)) return name;
  for (let n = 2; ; n++) if (!names.has(`${name} (${n})`)) return `${name} (${n})`;
}

/** The factory to show after `id` is deleted: the right neighbour, else the left one. */
export function neighbourAfterDelete(factories: readonly Factory[], id: string): string | undefined {
  const i = factories.findIndex((f) => f.id === id);
  const rest = factories.filter((f) => f.id !== id);
  return rest[Math.min(Math.max(i, 0), rest.length - 1)]?.id;
}

// ---------- Persistence ----------

export const PERSIST_VERSION = 2;

const persistedFactorySchema = z.object({ id: z.string(), name: z.string(), plan: planSchema });

/** What is written to localStorage (version 2). */
export interface PersistedV2 {
  version?: string;
  lang?: 'de' | 'en';
  factories: Factory[];
  activeId: string;
}

const fullPlan = (p: unknown): Plan | undefined => {
  const r = planSchema.safeParse(p);
  return r.success ? { ...emptyPlan(), ...(r.data as Partial<Plan>) } : undefined;
};

/**
 * Upgrades older saved state. Version 1 kept a single `plan`; it becomes the first factory.
 * `firstName` is the localized name for it ("Fabrik 1").
 */
export function migratePersisted(persisted: unknown, fromVersion: number, firstName: (lang?: string) => string): PersistedV2 {
  const old = (persisted && typeof persisted === 'object' ? persisted : {}) as Record<string, unknown>;
  const lang = old.lang === 'de' || old.lang === 'en' ? old.lang : undefined;
  const version = typeof old.version === 'string' ? old.version : undefined;
  if (fromVersion >= 2 && Array.isArray(old.factories)) return sanitizePersisted(old, firstName);
  const factory = createFactory(firstName(lang), fullPlan(old.plan) ?? emptyPlan());
  return { version, lang, factories: [factory], activeId: factory.id };
}

/** Drops invalid factories and makes sure at least one exists and `activeId` points to one. */
export function sanitizePersisted(persisted: unknown, firstName: (lang?: string) => string): PersistedV2 {
  const old = (persisted && typeof persisted === 'object' ? persisted : {}) as Record<string, unknown>;
  const lang = old.lang === 'de' || old.lang === 'en' ? old.lang : undefined;
  const version = typeof old.version === 'string' ? old.version : undefined;
  const factories: Factory[] = [];
  for (const f of Array.isArray(old.factories) ? old.factories : []) {
    const r = persistedFactorySchema.safeParse(f);
    if (r.success) factories.push({ id: r.data.id, name: r.data.name, plan: { ...emptyPlan(), ...(r.data.plan as Partial<Plan>) } });
  }
  if (factories.length === 0) factories.push(createFactory(firstName(lang)));
  const activeId = factories.some((f) => f.id === old.activeId) ? (old.activeId as string) : factories[0].id;
  return { version, lang, factories, activeId };
}

// ---------- Export / import file ----------

export const EXPORT_KIND = 'foundry-calculator/factories';

const exportSchema = z.object({
  kind: z.literal(EXPORT_KIND),
  v: z.literal(1),
  factories: z.array(z.object({ name: z.string().trim().min(1).max(200), plan: planSchema })).min(1),
});

export function exportFactories(factories: readonly Factory[]): string {
  return JSON.stringify({ kind: EXPORT_KIND, v: 1, factories: factories.map(({ name, plan }) => ({ name, plan })) }, null, 2);
}

/** Parses an export file. Returns new factories (fresh ids, names made unique against `existing`) or an error. */
export function importFactories(
  text: string,
  existing: readonly Factory[],
): { ok: true; factories: Factory[] } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: 'invalid JSON' };
  }
  const r = exportSchema.safeParse(json);
  if (!r.success) return { ok: false, error: r.error.issues[0]?.message ?? 'invalid file' };
  const added: Factory[] = [];
  for (const f of r.data.factories) {
    added.push(createFactory(uniqueName([...existing, ...added], f.name), { ...emptyPlan(), ...(f.plan as Partial<Plan>) }));
  }
  return { ok: true, factories: added };
}
