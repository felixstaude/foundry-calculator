import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { emptyPlan, type Plan, type Target } from '../core/plan';
import type { Lang } from '../i18n';
import { de } from '../i18n/de';
import { en } from '../i18n/en';
import {
  createFactory,
  kindOf,
  ofKind,
  mergeParts as mergePartFactories,
  migratePersisted,
  neighbourAfterDelete,
  nextFactoryName,
  PERSIST_VERSION,
  sanitizePersisted,
  splitParts as splitPartFactories,
  uniqueName,
  type Factory,
  type FactoryKind,
  type PartDemand,
} from './factories';
import { emptyHistory, recordEdit, redoEdit, undoEdit, type PlanHistory } from './history';
import { clearHash, readHash } from './share';

export type TabId = 'overview' | 'production' | 'recipes' | 'graph' | 'codex' | 'power' | 'research';
export type PowerUnit = 'kW' | 'MW' | 'GW';

/** Input of the separate power calculator: how much power, from which plant type, running on what. */
export interface PowerCalc {
  value: number;
  unit: PowerUnit;
  /** Generator building id. Undefined = first available. */
  source?: string;
  /** Recipe id of the chosen fuel or steam supply. Undefined = cheapest. */
  supply?: string;
  /** Take the demand from the active factory instead of `value`. Default on. */
  auto?: boolean;
  /** Solar: also cover the night with batteries. Default on. */
  night?: boolean;
  /** Solar: battery building id. Undefined = largest. */
  battery?: string;
}

export const POWER_UNIT_KW: Record<PowerUnit, number> = { kW: 1, MW: 1e3, GW: 1e6 };

export interface AppState {
  /** Selected game data version, e.g. "v0.6.0.26518". Undefined = latest. */
  version?: string;
  lang: Lang;
  /** Plan of the active factory. The copy in `factories` is only updated on switch and save. */
  plan: Plan;
  factories: Factory[];
  activeId: string;
  /** Undo/redo per factory id. Not persisted. */
  history: Record<string, PlanHistory>;
  /** Factory opened from a shared link, to be named after its first target once item names are known. */
  sharedFactoryId?: string;
  /** UI only, not persisted. */
  tab: TabId;
  /** Search text of the recipes tab, so other views can jump to an item there. */
  recipeQuery: string;
  powerCalc: PowerCalc;
  setPowerCalc(fn: (p: PowerCalc) => PowerCalc): void;

  setTab(tab: TabId): void;
  setRecipeQuery(query: string): void;
  /** Opens the recipes tab filtered to one item. */
  showRecipesFor(itemName: string): void;
  setVersion(version: string | undefined): void;
  setLang(lang: Lang): void;
  setPlan(plan: Plan): void;
  updatePlan(fn: (plan: Plan) => Plan): void;

  addTarget(itemId: string, rate?: number): void;
  setTarget(index: number, target: Target): void;
  removeTarget(index: number): void;
  toggleInput(itemId: string): void;
  toggleRecipe(recipe: { id: string; alternative?: boolean }): void;
  setTagMachine(tag: string, machineId: string): void;
  setRecipeMachine(recipeId: string, machineId: string | undefined): void;
  setAllowHandCrafting(allow: boolean): void;
  setBelt(beltId: string): void;
  setPipe(pipeId: string): void;
  setMiner(itemId: string, minerId: string): void;
  reset(): void;

  newFactory(): void;
  /** Switches between crafting and assembly line mode: to that mode's last factory, or a new one. */
  setMode(kind: FactoryKind): void;
  switchFactory(id: string): void;
  renameFactory(id: string, name: string): void;
  duplicateFactory(id: string): void;
  deleteFactory(id: string): void;
  /** Appends factories (e.g. from an import) and switches to the first of them. */
  addFactories(factories: Factory[]): void;
  /** Names the factory opened from a link; `kind` moves it to the assembly line mode when it builds robots. */
  nameSharedFactory(name: string | undefined, kind?: FactoryKind): void;
  /** Assembly line: make each robot part in its own factory, or in this one again. */
  splitParts(parts: PartDemand[]): void;
  mergeParts(itemIds: string[]): void;
  undo(): void;
  redo(): void;
}

const msgs = (lang?: string) => (lang === 'de' ? de : en);
const firstFactoryName = (lang?: string) => `${msgs(lang).factory} 1`;
const isEmptyPlan = (p: Plan) => JSON.stringify(p) === JSON.stringify(emptyPlan());

/** All factories with the live plan written into the active one. */
export const syncedFactories = (s: Pick<AppState, 'factories' | 'activeId' | 'plan'>): Factory[] =>
  s.factories.map((f) => (f.id === s.activeId && f.plan !== s.plan ? { ...f, plan: s.plan } : f));

const browserLang = (): Lang =>
  typeof navigator !== 'undefined' && navigator.language?.startsWith('de') ? 'de' : 'en';
const initialLang = browserLang();
const initialFactory = createFactory(firstFactoryName(initialLang));

const savedPowerCalc = (persisted: unknown): PowerCalc | undefined => {
  const p = (persisted as { powerCalc?: Partial<PowerCalc> } | undefined)?.powerCalc;
  if (!p || typeof p.value !== 'number' || !Number.isFinite(p.value) || !(p.unit && p.unit in POWER_UNIT_KW)) return undefined;
  return {
    value: p.value,
    unit: p.unit,
    ...(typeof p.source === 'string' && { source: p.source }),
    ...(typeof p.supply === 'string' && { supply: p.supply }),
    ...(typeof p.auto === 'boolean' && { auto: p.auto }),
    ...(typeof p.night === 'boolean' && { night: p.night }),
    ...(typeof p.battery === 'string' && { battery: p.battery }),
  };
};

/** Last active factory per mode, so switching back returns to it. Not persisted. */
const lastActive: Partial<Record<FactoryKind, string>> = {};

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export const useStore = create<AppState>()(
  persist(
    (set) => ({
      version: undefined,
      lang: initialLang,
      plan: initialFactory.plan,
      factories: [initialFactory],
      activeId: initialFactory.id,
      history: {},
      tab: 'overview',
      recipeQuery: '',
      powerCalc: { value: 100, unit: 'MW' },
      setPowerCalc: (fn) => set((s) => ({ powerCalc: fn(s.powerCalc) })),

      setTab: (tab) => set({ tab }),
      setRecipeQuery: (recipeQuery) => set({ recipeQuery }),
      showRecipesFor: (itemName) => set({ tab: 'recipes', recipeQuery: itemName }),
      setVersion: (version) => set({ version }),
      setLang: (lang) => set({ lang }),
      setPlan: (plan) => set({ plan }),
      updatePlan: (fn) => set((s) => ({ plan: fn(s.plan) })),

      addTarget: (itemId, rate = 60) =>
        set((s) =>
          s.plan.targets.some((t) => t.itemId === itemId)
            ? s
            : { plan: { ...s.plan, targets: [...s.plan.targets, { itemId, rate }] } },
        ),
      setTarget: (index, target) =>
        set((s) => ({ plan: { ...s.plan, targets: s.plan.targets.map((t, i) => (i === index ? target : t)) } })),
      removeTarget: (index) =>
        set((s) => ({ plan: { ...s.plan, targets: s.plan.targets.filter((_, i) => i !== index) } })),
      toggleInput: (itemId) => set((s) => ({ plan: { ...s.plan, inputs: toggle(s.plan.inputs, itemId) } })),
      toggleRecipe: (recipe) =>
        set((s) => ({
          plan: recipe.alternative
            ? { ...s.plan, enabledAlternatives: toggle(s.plan.enabledAlternatives ?? [], recipe.id) }
            : { ...s.plan, disabledRecipes: toggle(s.plan.disabledRecipes, recipe.id) },
        })),
      setTagMachine: (tag, machineId) =>
        set((s) => ({ plan: { ...s.plan, tagMachine: { ...s.plan.tagMachine, [tag]: machineId } } })),
      setRecipeMachine: (recipeId, machineId) =>
        set((s) => {
          const recipeMachine = { ...s.plan.recipeMachine };
          if (machineId) recipeMachine[recipeId] = machineId;
          else delete recipeMachine[recipeId];
          return { plan: { ...s.plan, recipeMachine } };
        }),
      setAllowHandCrafting: (allowHandCrafting) => set((s) => ({ plan: { ...s.plan, allowHandCrafting } })),
      setBelt: (belt) => set((s) => ({ plan: { ...s.plan, belt } })),
      setPipe: (pipe) => set((s) => ({ plan: { ...s.plan, pipe } })),
      setMiner: (itemId, minerId) =>
        set((s) => ({ plan: { ...s.plan, minerByItem: { ...s.plan.minerByItem, [itemId]: minerId } } })),
      reset: () => set({ plan: emptyPlan() }),

      newFactory: () =>
        set((s) => {
          const kind = kindOf(s.factories.find((f) => f.id === s.activeId));
          const f = createFactory(nextFactoryName(s.factories, msgs(s.lang).factory), emptyPlan(), kind);
          return { factories: [...syncedFactories(s), f], activeId: f.id, plan: f.plan };
        }),
      setMode: (kind) =>
        set((s) => {
          if (kindOf(s.factories.find((f) => f.id === s.activeId)) === kind) return s;
          const factories = syncedFactories(s);
          const remembered = factories.find((f) => f.id === lastActive[kind]);
          const target = remembered && kindOf(remembered) === kind ? remembered : ofKind(factories, kind)[0];
          if (target) return { factories, activeId: target.id, plan: target.plan };
          const f = createFactory(nextFactoryName(factories, msgs(s.lang).factory), emptyPlan(), kind);
          return { factories: [...factories, f], activeId: f.id, plan: f.plan };
        }),
      switchFactory: (id) =>
        set((s) => {
          const target = s.factories.find((f) => f.id === id);
          if (!target || id === s.activeId) return s;
          return { factories: syncedFactories(s), activeId: id, plan: target.plan };
        }),
      renameFactory: (id, name) => {
        const trimmed = name.trim();
        if (trimmed) set((s) => ({ factories: s.factories.map((f) => (f.id === id ? { ...f, name: trimmed } : f)) }));
      },
      duplicateFactory: (id) =>
        set((s) => {
          const factories = syncedFactories(s);
          const i = factories.findIndex((f) => f.id === id);
          if (i < 0) return s;
          const name = uniqueName(factories, `${factories[i].name} ${msgs(s.lang).copySuffix}`);
          const copy = createFactory(name, structuredClone(factories[i].plan), kindOf(factories[i]));
          return { factories: factories.toSpliced(i + 1, 0, copy), activeId: copy.id, plan: copy.plan };
        }),
      deleteFactory: (id) =>
        set((s) => {
          const history = { ...s.history };
          delete history[id];
          let factories = syncedFactories(s).filter((f) => f.id !== id);
          if (factories.length === 0) factories = [createFactory(firstFactoryName(s.lang))];
          if (id !== s.activeId) return { factories, history };
          // Stay in the same mode while it has factories left.
          const kind = kindOf(s.factories.find((f) => f.id === id));
          const activeId = neighbourAfterDelete(ofKind(s.factories, kind), id) ?? factories[0].id;
          const active = factories.find((f) => f.id === activeId) ?? factories[0];
          return { factories, history, activeId: active.id, plan: active.plan };
        }),
      addFactories: (added) =>
        set((s) =>
          added.length === 0
            ? s
            : { factories: [...syncedFactories(s), ...added], activeId: added[0].id, plan: added[0].plan },
        ),
      splitParts: (parts) =>
        set((s) => {
          const factories = splitPartFactories(syncedFactories(s), s.activeId, parts);
          return { factories, plan: factories.find((f) => f.id === s.activeId)!.plan };
        }),
      mergeParts: (itemIds) =>
        set((s) => {
          const factories = mergePartFactories(syncedFactories(s), s.activeId, itemIds);
          return { factories, plan: factories.find((f) => f.id === s.activeId)!.plan };
        }),
      nameSharedFactory: (name, kind) =>
        set((s) => {
          if (!s.sharedFactoryId) return s;
          const id = s.sharedFactoryId;
          const others = s.factories.filter((f) => f.id !== id);
          const factories = s.factories.map((f) =>
            f.id === id ? { ...f, ...(name && { name: uniqueName(others, name) }), ...(kind === 'assembly' && { kind }) } : f,
          );
          return { factories, sharedFactoryId: undefined };
        }),
      undo: () =>
        set((s) => {
          const step = undoEdit(s.history[s.activeId] ?? emptyHistory(), s.plan);
          return step ? { plan: step.plan, history: { ...s.history, [s.activeId]: step.history } } : s;
        }),
      redo: () =>
        set((s) => {
          const step = redoEdit(s.history[s.activeId] ?? emptyHistory(), s.plan);
          return step ? { plan: step.plan, history: { ...s.history, [s.activeId]: step.history } } : s;
        }),
    }),
    {
      name: 'foundry-calculator',
      version: PERSIST_VERSION,
      partialize: (s) => ({
        version: s.version,
        lang: s.lang,
        factories: syncedFactories(s),
        activeId: s.activeId,
        powerCalc: s.powerCalc,
      }),
      migrate: (persisted, fromVersion) => migratePersisted(persisted, fromVersion, firstFactoryName),
      merge: (persisted, current) => {
        const saved = persisted
          ? sanitizePersisted(persisted, firstFactoryName)
          : { factories: current.factories, activeId: current.activeId, version: undefined, lang: undefined };
        const merged: AppState = {
          ...current,
          version: saved.version ?? current.version,
          lang: saved.lang ?? current.lang,
          powerCalc: savedPowerCalc(persisted) ?? current.powerCalc,
          factories: saved.factories,
          activeId: saved.activeId,
          history: {},
        };
        // A shared link opens as a new factory; an untouched single empty factory is replaced by it.
        const shared = readHash();
        if (shared) {
          const f = createFactory(msgs(merged.lang).sharedFactory, shared.plan);
          const only = merged.factories.length === 1 ? merged.factories[0] : undefined;
          merged.factories = only && isEmptyPlan(only.plan) ? [f] : [...merged.factories, f];
          merged.factories = merged.factories.map((x) =>
            x === f ? { ...f, name: uniqueName(merged.factories.filter((y) => y !== f), f.name) } : x,
          );
          merged.activeId = f.id;
          merged.sharedFactoryId = f.id;
          if (shared.version) merged.version = shared.version;
          clearHash();
        }
        merged.plan = merged.factories.find((f) => f.id === merged.activeId)!.plan;
        return merged;
      },
    },
  ),
);

// Every plan change of the active factory becomes an undo step, whichever action made it.
// Undo/redo and factory switches change `history` or `activeId` in the same update and are skipped.
useStore.subscribe((s, prev) => {
  if (s.plan === prev.plan || s.activeId !== prev.activeId || s.history !== prev.history) return;
  const h = recordEdit(s.history[s.activeId] ?? emptyHistory(), prev.plan, Date.now());
  useStore.setState({ history: { ...s.history, [s.activeId]: h } });
});

// Remember the active factory of each mode for setMode.
useStore.subscribe((s, prev) => {
  if (s.activeId === prev.activeId && s.factories === prev.factories) return;
  lastActive[kindOf(s.factories.find((f) => f.id === s.activeId))] = s.activeId;
});

/** Mode of the active factory. */
export const useMode = () => useStore((s) => kindOf(s.factories.find((f) => f.id === s.activeId)));
