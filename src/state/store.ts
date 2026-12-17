import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { GameProgress } from '../core/gameProgress';
import { emptyPlan, type Plan, type Target } from '../core/plan';
import {
  applySettingsEdit,
  emptySettings,
  overridesFor,
  pickSettings,
  pruneOverrides,
  resolvePlan,
  stripSettings,
  flattenSettings,
  type Settings,
} from '../core/settings';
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
import { emptyHistory, recordEdit, redoEdit, undoEdit, type PlanHistory, type Snapshot } from './history';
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

export type SettingsScope = 'all' | 'factory';

export const POWER_UNIT_KW: Record<PowerUnit, number> = { kW: 1, MW: 1e3, GW: 1e6 };

export interface AppState {
  /** Selected game data version, e.g. "v0.6.0.26518". Undefined = latest. */
  version?: string;
  lang: Lang;
  /**
   * Plan of the active factory as the views and the solver use it: its own fields plus the shared settings with
   * its overrides applied. Derived from `ownPlan` and `settings`; never set it alone.
   */
  plan: Plan;
  /** Stored plan of the active factory (own fields + overrides). The copy in `factories` is only updated on switch and save. */
  ownPlan: Plan;
  /** Settings shared by all factories of the workspace (local or group). */
  settings: Settings;
  /** Research state of the open group's game (game mod), or undefined. Set with setGameProgress. Not persisted. */
  game?: GameProgress;
  /** Where setting changes go: the shared settings ('all', default) or only the active factory. Not persisted. */
  settingsScope: SettingsScope;
  setSettingsScope(scope: SettingsScope): void;
  /** Drops the active factory's deviations from the shared settings. */
  resetOverrides(): void;
  /** Makes the active factory's deviations the shared settings. */
  adoptOverrides(): void;
  factories: Factory[];
  activeId: string;
  /** This browser's own factories while a group is open (then `factories` are the group's). */
  localStash?: { factories: Factory[]; activeId: string; settings: Settings };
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
  /** Edits the active factory: `fn` gets and returns the resolved plan; setting changes go where `settingsScope` says. */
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
export const syncedFactories = (s: Pick<AppState, 'factories' | 'activeId' | 'ownPlan'>): Factory[] =>
  s.factories.map((f) => (f.id === s.activeId && f.plan !== s.ownPlan ? { ...f, plan: s.ownPlan } : f));

/** Game progress of the open group; resolved plans follow it (see resolvePlan). */
let gameProgress: GameProgress | undefined;

/** State for a new stored plan of the active factory (or new shared settings). */
const withOwn = (ownPlan: Plan, settings: Settings) => ({ ownPlan, settings, plan: resolvePlan(ownPlan, settings, gameProgress) });

/** The plan of the active factory resolved with the current game progress (for code outside the store). */
export const resolveActive = (ownPlan: Plan, settings: Settings) => resolvePlan(ownPlan, settings, gameProgress);

/** Applies an edit of the resolved plan: own fields to the factory, setting changes to `settingsScope`. */
function editPlan(s: AppState, fn: (plan: Plan) => Plan): Partial<AppState> | AppState {
  const after = fn(s.plan);
  if (after === s.plan) return s;
  const r = applySettingsEdit(s.settings, s.ownPlan.overrides, pickSettings(s.plan), pickSettings(after), s.settingsScope);
  const ownPlan = setOverrides(stripSettings(after), r.overrides);
  if (r.shared === s.settings) return withOwn(ownPlan, s.settings);
  // Other factories may now match the shared settings where they deviated.
  const factories = s.factories.map((f) => {
    if (f.id === s.activeId || !f.plan.overrides) return f;
    const pruned = pruneOverrides(r.shared, f.plan.overrides);
    return pruned === f.plan.overrides ? f : { ...f, plan: setOverrides(f.plan, pruned) };
  });
  return { ...withOwn(ownPlan, r.shared), factories };
}

const setOverrides = (plan: Plan, overrides: Plan['overrides']): Plan => {
  const out = { ...plan };
  if (overrides) out.overrides = overrides;
  else delete out.overrides;
  return out;
};

/** A plan from outside (link, file) as stored factory plan: settings that differ from the shared ones become overrides. */
export const importPlan = (plan: Plan, shared: Settings): Plan =>
  setOverrides(stripSettings(plan), overridesFor(shared, pickSettings(plan)));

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
      ...withOwn(initialFactory.plan, emptySettings()),
      settingsScope: 'all',
      setSettingsScope: (settingsScope) => set({ settingsScope }),
      resetOverrides: () => set((s) => (s.ownPlan.overrides ? withOwn(setOverrides(s.ownPlan, undefined), s.settings) : s)),
      adoptOverrides: () =>
        set((s) => {
          if (!s.ownPlan.overrides) return s;
          const settings = pickSettings(s.plan);
          const factories = s.factories.map((f) => (f.id === s.activeId || !f.plan.overrides ? f : { ...f, plan: setOverrides(f.plan, pruneOverrides(settings, f.plan.overrides)) }));
          return { ...withOwn(setOverrides(s.ownPlan, undefined), settings), factories };
        }),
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
      updatePlan: (fn) => set((s) => editPlan(s, fn)),

      addTarget: (itemId, rate = 60) =>
        set((s) => editPlan(s, (p) => (p.targets.some((t) => t.itemId === itemId) ? p : { ...p, targets: [...p.targets, { itemId, rate }] }))),
      setTarget: (index, target) =>
        set((s) => editPlan(s, (p) => ({ ...p, targets: p.targets.map((t, i) => (i === index ? target : t)) }))),
      removeTarget: (index) => set((s) => editPlan(s, (p) => ({ ...p, targets: p.targets.filter((_, i) => i !== index) }))),
      toggleInput: (itemId) => set((s) => editPlan(s, (p) => ({ ...p, inputs: toggle(p.inputs, itemId) }))),
      toggleRecipe: (recipe) =>
        set((s) =>
          editPlan(s, (p) =>
            recipe.alternative
              ? { ...p, enabledAlternatives: toggle(p.enabledAlternatives ?? [], recipe.id) }
              : { ...p, disabledRecipes: toggle(p.disabledRecipes, recipe.id) },
          ),
        ),
      setTagMachine: (tag, machineId) => set((s) => editPlan(s, (p) => ({ ...p, tagMachine: { ...p.tagMachine, [tag]: machineId } }))),
      setRecipeMachine: (recipeId, machineId) =>
        set((s) =>
          editPlan(s, (p) => {
            const recipeMachine = { ...p.recipeMachine };
            if (machineId) recipeMachine[recipeId] = machineId;
            else delete recipeMachine[recipeId];
            return { ...p, recipeMachine };
          }),
        ),
      setAllowHandCrafting: (allowHandCrafting) => set((s) => editPlan(s, (p) => ({ ...p, allowHandCrafting }))),
      setBelt: (belt) => set((s) => editPlan(s, (p) => ({ ...p, belt }))),
      setPipe: (pipe) => set((s) => editPlan(s, (p) => ({ ...p, pipe }))),
      setMiner: (itemId, minerId) => set((s) => editPlan(s, (p) => ({ ...p, minerByItem: { ...p.minerByItem, [itemId]: minerId } }))),
      // Clears the factory's own plan and deviations; the shared settings stay.
      reset: () => set((s) => withOwn(emptyPlan(), s.settings)),

      newFactory: () =>
        set((s) => {
          const kind = kindOf(s.factories.find((f) => f.id === s.activeId));
          const f = createFactory(nextFactoryName(s.factories, msgs(s.lang).factory), emptyPlan(), kind);
          return { factories: [...syncedFactories(s), f], activeId: f.id, ...withOwn(f.plan, s.settings) };
        }),
      setMode: (kind) =>
        set((s) => {
          if (kindOf(s.factories.find((f) => f.id === s.activeId)) === kind) return s;
          const factories = syncedFactories(s);
          const remembered = factories.find((f) => f.id === lastActive[kind]);
          const target = remembered && kindOf(remembered) === kind ? remembered : ofKind(factories, kind)[0];
          if (target) return { factories, activeId: target.id, ...withOwn(target.plan, s.settings) };
          const f = createFactory(nextFactoryName(factories, msgs(s.lang).factory), emptyPlan(), kind);
          return { factories: [...factories, f], activeId: f.id, ...withOwn(f.plan, s.settings) };
        }),
      switchFactory: (id) =>
        set((s) => {
          const target = s.factories.find((f) => f.id === id);
          if (!target || id === s.activeId) return s;
          return { factories: syncedFactories(s), activeId: id, ...withOwn(target.plan, s.settings) };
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
          return { factories: factories.toSpliced(i + 1, 0, copy), activeId: copy.id, ...withOwn(copy.plan, s.settings) };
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
          return { factories, history, activeId: active.id, ...withOwn(active.plan, s.settings) };
        }),
      addFactories: (added) =>
        set((s) =>
          added.length === 0
            ? s
            : { factories: [...syncedFactories(s), ...added], activeId: added[0].id, ...withOwn(added[0].plan, s.settings) },
        ),
      splitParts: (parts) =>
        set((s) => {
          const factories = splitPartFactories(syncedFactories(s), s.activeId, parts);
          return { factories, ...withOwn(factories.find((f) => f.id === s.activeId)!.plan, s.settings) };
        }),
      mergeParts: (itemIds) =>
        set((s) => {
          const factories = mergePartFactories(syncedFactories(s), s.activeId, itemIds);
          return { factories, ...withOwn(factories.find((f) => f.id === s.activeId)!.plan, s.settings) };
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
          const step = undoEdit(s.history[s.activeId] ?? emptyHistory(), snapshotOf(s));
          return step ? { ...withOwn(step.state.plan, step.state.settings), history: { ...s.history, [s.activeId]: step.history } } : s;
        }),
      redo: () =>
        set((s) => {
          const step = redoEdit(s.history[s.activeId] ?? emptyHistory(), snapshotOf(s));
          return step ? { ...withOwn(step.state.plan, step.state.settings), history: { ...s.history, [s.activeId]: step.history } } : s;
        }),
    }),
    {
      name: 'foundry-calculator',
      version: PERSIST_VERSION,
      partialize: (s) => ({
        version: s.version,
        lang: s.lang,
        // While a group is open only the local factories are saved here; the group has its own cache.
        factories: s.localStash?.factories ?? syncedFactories(s),
        activeId: s.localStash?.activeId ?? s.activeId,
        settings: s.localStash?.settings ?? s.settings,
        powerCalc: s.powerCalc,
      }),
      migrate: (persisted, fromVersion) => migratePersisted(persisted, fromVersion, firstFactoryName),
      merge: (persisted, current) => {
        const saved = persisted
          ? sanitizePersisted(persisted, firstFactoryName)
          : { factories: current.factories, activeId: current.activeId, settings: current.settings, version: undefined, lang: undefined };
        const merged: AppState = {
          ...current,
          version: saved.version ?? current.version,
          lang: saved.lang ?? current.lang,
          powerCalc: savedPowerCalc(persisted) ?? current.powerCalc,
          factories: saved.factories,
          activeId: saved.activeId,
          settings: saved.settings,
          history: {},
        };
        // A shared link opens as a new factory; an untouched single empty factory is replaced by it.
        const shared = readHash();
        if (shared) {
          const only = merged.factories.length === 1 ? merged.factories[0] : undefined;
          const fresh = only && isEmptyPlan(only.plan);
          // Someone who never changed a setting takes the link's settings as their own.
          if (fresh && Object.keys(flattenSettings(merged.settings)).length === 0) merged.settings = pickSettings(shared.plan);
          const f = createFactory(msgs(merged.lang).sharedFactory, importPlan(shared.plan, merged.settings));
          merged.factories = fresh ? [f] : [...merged.factories, f];
          merged.factories = merged.factories.map((x) =>
            x === f ? { ...f, name: uniqueName(merged.factories.filter((y) => y !== f), f.name) } : x,
          );
          merged.activeId = f.id;
          merged.sharedFactoryId = f.id;
          if (shared.version) merged.version = shared.version;
          clearHash();
        }
        return { ...merged, ...withOwn(merged.factories.find((f) => f.id === merged.activeId)!.plan, merged.settings) };
      },
    },
  ),
);

const snapshotOf = (s: Pick<AppState, 'ownPlan' | 'settings'>): Snapshot => ({ plan: s.ownPlan, settings: s.settings });

/** Changes that did not come from this user (group sync) are not undo steps. */
let recording = true;
export function withoutUndo(fn: () => void): void {
  recording = false;
  try {
    fn();
  } finally {
    recording = true;
  }
}

// Every change of the active factory or the shared settings becomes an undo step, whichever action made it.
// Undo/redo and factory switches change `history` or `activeId` in the same update and are skipped.
useStore.subscribe((s, prev) => {
  if (!recording || (s.ownPlan === prev.ownPlan && s.settings === prev.settings)) return;
  if (s.activeId !== prev.activeId || s.history !== prev.history) return;
  const h = recordEdit(s.history[s.activeId] ?? emptyHistory(), snapshotOf(prev), Date.now());
  useStore.setState({ history: { ...s.history, [s.activeId]: h } });
});

// Remember the active factory of each mode for setMode.
useStore.subscribe((s, prev) => {
  if (s.activeId === prev.activeId && s.factories === prev.factories) return;
  lastActive[kindOf(s.factories.find((f) => f.id === s.activeId))] = s.activeId;
});

/** Mode of the active factory. */
export const useMode = () => useStore((s) => kindOf(s.factories.find((f) => f.id === s.activeId)));

/** Sets the game progress of the open group (undefined: none) and re-resolves the active plan. */
export function setGameProgress(game: GameProgress | undefined): void {
  const key = (g: GameProgress | undefined) => (g ? JSON.stringify({ ...g, at: 0 }) : '');
  if (game === gameProgress) return;
  if (key(game) === key(gameProgress)) {
    // Only the report time changed: no new plan (and no new solve).
    gameProgress = game;
    useStore.setState({ game });
    return;
  }
  gameProgress = game;
  withoutUndo(() => useStore.setState((s) => ({ game, plan: resolvePlan(s.ownPlan, s.settings, game) })));
}
