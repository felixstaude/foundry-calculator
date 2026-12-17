import { z } from 'zod';
import { emptyPlan, type Plan } from '../core/plan';
import { emptySettings, flattenSettings, overridesFor, pickSettings, resolvePlan, stripSettings, unflattenSettings, type Settings } from '../core/settings';
import { planSchema } from './share';

/** Calculator mode: normal crafting, or assembly lines (robots). Each mode has its own factory tabs. */
export type FactoryKind = 'crafting' | 'assembly';

/** One saved plan with a name. */
export interface Factory {
  id: string;
  name: string;
  plan: Plan;
  /** Missing = crafting. */
  kind?: 'assembly';
}

export const kindOf = (f: Pick<Factory, 'kind'> | undefined): FactoryKind => (f?.kind === 'assembly' ? 'assembly' : 'crafting');
export const ofKind = (factories: readonly Factory[], kind: FactoryKind) => factories.filter((f) => kindOf(f) === kind);

export const newFactoryId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export const createFactory = (name: string, plan: Plan = emptyPlan(), kind: FactoryKind = 'crafting'): Factory => ({
  id: newFactoryId(),
  name,
  plan,
  ...(kind === 'assembly' && { kind }),
});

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

/** 3: settings moved from each factory into shared `settings` + per-factory overrides. */
export const PERSIST_VERSION = 3;

const kindSchema = z.literal('assembly').optional().catch(undefined);
const persistedFactorySchema = z.object({ id: z.string(), name: z.string(), plan: planSchema, kind: kindSchema });

/** What is written to localStorage (version 3). */
export interface PersistedV2 {
  version?: string;
  lang?: 'de' | 'en';
  factories: Factory[];
  activeId: string;
  settings: Settings;
}

/** Stored settings are kept flat-compatible: unknown shapes fall back to none. */
const readSettings = (v: unknown): Settings | undefined => {
  if (!v || typeof v !== 'object') return undefined;
  const r = planSchema.partial().safeParse(v);
  if (!r.success) return undefined;
  return unflattenSettings(flattenSettings(pickSettings(r.data as Partial<Plan>)));
};

/**
 * Before version 3 every factory had all settings. The active factory's become the shared settings; the others
 * keep theirs as overrides where they differ.
 */
export function moveSettingsOut(factories: Factory[], activeId: string): { factories: Factory[]; settings: Settings } {
  const active = factories.find((f) => f.id === activeId) ?? factories[0];
  const settings = active ? pickSettings(active.plan) : emptySettings();
  return {
    settings,
    factories: factories.map((f) => {
      const overrides = overridesFor(settings, pickSettings(f.plan));
      return { ...f, plan: { ...stripSettings(f.plan), ...(overrides && { overrides }) } };
    }),
  };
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
  if (fromVersion >= 3) return sanitizePersisted(old, firstName);
  if (fromVersion === 2 && Array.isArray(old.factories)) {
    const s = sanitizePersisted(old, firstName);
    return { ...s, ...moveSettingsOut(s.factories, s.activeId) };
  }
  const factory = createFactory(firstName(lang), fullPlan(old.plan) ?? emptyPlan());
  return { version, lang, ...moveSettingsOut([factory], factory.id), activeId: factory.id };
}

/** Drops invalid factories and makes sure at least one exists and `activeId` points to one. */
export function sanitizePersisted(persisted: unknown, firstName: (lang?: string) => string): PersistedV2 {
  const old = (persisted && typeof persisted === 'object' ? persisted : {}) as Record<string, unknown>;
  const lang = old.lang === 'de' || old.lang === 'en' ? old.lang : undefined;
  const version = typeof old.version === 'string' ? old.version : undefined;
  const factories: Factory[] = [];
  for (const f of Array.isArray(old.factories) ? old.factories : []) {
    const r = persistedFactorySchema.safeParse(f);
    if (r.success) {
      factories.push({
        id: r.data.id,
        name: r.data.name,
        plan: { ...emptyPlan(), ...(r.data.plan as Partial<Plan>) },
        ...(r.data.kind && { kind: r.data.kind }),
      });
    }
  }
  if (factories.length === 0) factories.push(createFactory(firstName(lang)));
  const activeId = factories.some((f) => f.id === old.activeId) ? (old.activeId as string) : factories[0].id;
  return { version, lang, factories, activeId, settings: readSettings(old.settings) ?? emptySettings() };
}

// ---------- Export / import file ----------

export const EXPORT_KIND = 'foundry-calculator/factories';

const exportSchema = z.object({
  kind: z.literal(EXPORT_KIND),
  v: z.literal(1),
  factories: z.array(z.object({ name: z.string().trim().min(1).max(200), plan: planSchema, kind: kindSchema })).min(1),
});

/** Exported plans carry their resolved settings, so a file stands on its own. */
export function exportFactories(factories: readonly Factory[], settings: Settings = emptySettings()): string {
  const resolved = (plan: Plan) => {
    const { overrides: _, ...rest } = resolvePlan(plan, settings);
    return rest;
  };
  return JSON.stringify(
    { kind: EXPORT_KIND, v: 1, factories: factories.map(({ name, plan, kind }) => ({ name, plan: resolved(plan), ...(kind && { kind }) })) },
    null,
    2,
  );
}

/** Parses an export file. Returns new factories (fresh ids, names made unique against `existing`) or an error. */
export function importFactories(
  text: string,
  existing: readonly Factory[],
  settings: Settings = emptySettings(),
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
    const plan = { ...emptyPlan(), ...(f.plan as Partial<Plan>) };
    const overrides = overridesFor(settings, pickSettings(plan));
    added.push(createFactory(uniqueName([...existing, ...added], f.name), { ...stripSettings(plan), ...(overrides && { overrides }) }, kindOf(f)));
  }
  return { ok: true, factories: added };
}

// ---------- Assembly line parts as separate factories ----------

/** A robot part the line consumes, at the rate the current plan needs it. */
export interface PartDemand {
  itemId: string;
  perMin: number;
  name: string;
}

/** The factory that makes only this part: its single target is the part. */
export const partFactory = (factories: readonly Factory[], itemId: string) =>
  factories.find((f) => f.plan.targets.length === 1 && f.plan.targets[0].itemId === itemId);

/**
 * Moves each part into its own factory (target = the rate needed) and lets the active plan take the parts
 * as inputs, so its raw materials no longer include theirs. Running it again updates the part rates.
 * `factories` must already contain the live plan of the active factory.
 */
export function splitParts(factories: readonly Factory[], activeId: string, parts: readonly PartDemand[]): Factory[] {
  let out = [...factories];
  for (const p of parts) {
    const kind = kindOf(factories.find((f) => f.id === activeId));
    const existing = partFactory(ofKind(out, kind).filter((f) => f.id !== activeId), p.itemId);
    const target = { itemId: p.itemId, rate: p.perMin };
    if (existing) {
      out = out.map((f) => (f.id === existing.id ? { ...f, plan: { ...f.plan, targets: [target] } } : f));
    } else {
      out.push(createFactory(uniqueName(out, p.name), { ...emptyPlan(), targets: [target] }, kind));
    }
  }
  return out.map((f) =>
    f.id === activeId ? { ...f, plan: { ...f.plan, inputs: [...new Set([...f.plan.inputs, ...parts.map((p) => p.itemId)])] } } : f,
  );
}

/** Undoes splitParts: the active plan makes the parts again and the part factories (same mode) are removed. */
export function mergeParts(factories: readonly Factory[], activeId: string, itemIds: readonly string[]): Factory[] {
  const ids = new Set(itemIds);
  const kind = kindOf(factories.find((f) => f.id === activeId));
  return factories
    .filter((f) => f.id === activeId || kindOf(f) !== kind || !(f.plan.targets.length === 1 && ids.has(f.plan.targets[0].itemId)))
    .map((f) => (f.id === activeId ? { ...f, plan: { ...f.plan, inputs: f.plan.inputs.filter((i) => !ids.has(i)) } } : f));
}
