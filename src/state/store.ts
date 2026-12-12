import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { emptyPlan, type Plan, type Target } from '../core/plan';
import type { Lang } from '../i18n';
import { readHash } from './share';

export type TabId = 'overview' | 'production' | 'recipes' | 'graph' | 'codex';

export interface AppState {
  /** Selected game data version, e.g. "v0.6.0.26518". Undefined = latest. */
  version?: string;
  lang: Lang;
  plan: Plan;
  /** UI only, not persisted. */
  tab: TabId;
  /** Search text of the recipes tab, so other views can jump to an item there. */
  recipeQuery: string;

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
  toggleRecipe(recipeId: string): void;
  setTagMachine(tag: string, machineId: string): void;
  setRecipeMachine(recipeId: string, machineId: string | undefined): void;
  setAllowHandCrafting(allow: boolean): void;
  setBelt(beltId: string): void;
  setPipe(pipeId: string): void;
  setMiner(itemId: string, minerId: string): void;
  reset(): void;
}

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export const useStore = create<AppState>()(
  persist(
    (set) => ({
      version: undefined,
      lang: navigator.language?.startsWith('de') ? 'de' : 'en',
      plan: emptyPlan(),
      tab: 'overview',
      recipeQuery: '',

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
      toggleRecipe: (recipeId) =>
        set((s) => ({ plan: { ...s.plan, disabledRecipes: toggle(s.plan.disabledRecipes, recipeId) } })),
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
    }),
    {
      name: 'foundry-calculator',
      version: 1,
      partialize: (s) => ({ version: s.version, lang: s.lang, plan: s.plan }),
      // A shared link in the URL wins over the locally saved plan.
      merge: (persisted, current) => {
        const merged = { ...current, ...(persisted as Partial<AppState>) };
        const shared = readHash();
        if (shared) {
          merged.plan = shared.plan;
          if (shared.version) merged.version = shared.version;
        }
        return merged;
      },
    },
  ),
);
