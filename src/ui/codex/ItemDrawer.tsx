import { planLock } from '../../core/gameProgress';
import { isRecipeEnabled } from '../../core/plan';
import { useEffect, useMemo, useRef } from 'react';
import { consumersOf, producersOf, recipeRates } from '../../core/codex';
import { isHandMachine, machinesForRecipe } from '../../core/machines';
import type { Item, Recipe, RecipeIO } from '../../core/model';
import type { SolveResult } from '../../core/solver';
import { fill, useT } from '../../i18n';
import { useStore } from '../../state/store';
import { useUi } from '../../state/ui';
import { Badge } from '../components/Badge';
import { ItemIcon } from '../components/ItemIcon';
import { InDrawerContext, ItemLink } from '../components/ItemLink';
import { itemOf, useData } from '../context';
import { useFormat } from '../format';

const btn = 'rounded border border-zinc-700 px-2.5 py-1 text-sm text-zinc-200 hover:bg-zinc-800 disabled:cursor-default disabled:opacity-50';

/** Side drawer with everything about one item: recipes that make it, recipes that use it, plan actions. */
export function ItemDrawer({ result }: { result?: SolveResult }) {
  const t = useT();
  const data = useData();
  const stack = useUi((s) => s.codexStack);
  const back = useUi((s) => s.back);
  const close = useUi((s) => s.closeItem);
  const itemId = stack.at(-1);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!itemId) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [itemId, close]);

  // New item: start at the top and move focus into the drawer.
  useEffect(() => {
    if (!itemId || !panel.current) return;
    panel.current.scrollTop = 0;
    if (!panel.current.contains(document.activeElement)) panel.current.focus();
  }, [itemId]);

  if (!itemId) return null;
  const item = itemOf(data, itemId);

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/50" data-testid="codex-backdrop" onClick={close} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="codex-title"
        tabIndex={-1}
        className="relative flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-zinc-800 bg-zinc-950 shadow-2xl outline-none"
      >
        <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-zinc-800 bg-zinc-950/95 px-4 py-2 backdrop-blur">
          {stack.length > 1 && (
            <button type="button" className="text-sm text-zinc-300 hover:text-accent" onClick={back}>
              ← {t.back}
            </button>
          )}
          <span className="ml-auto" />
          <button
            type="button"
            aria-label={t.close}
            title={`${t.close} (Esc)`}
            className="inline-flex h-7 w-7 items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            onClick={close}
          >
            ✕
          </button>
        </div>
        <InDrawerContext.Provider value={true}>
          <ItemDetails key={item.id} item={item} result={result} />
        </InDrawerContext.Provider>
      </div>
    </div>
  );
}

function ItemDetails({ item, result }: { item: Item; result?: SolveResult }) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const plan = useStore((s) => s.plan);
  const addTarget = useStore((s) => s.addTarget);
  const toggleInput = useStore((s) => s.toggleInput);
  const producers = useMemo(() => producersOf(data, item.id), [data, item.id]);
  const consumers = useMemo(() => consumersOf(data, item.id), [data, item.id]);
  const active = useMemo(() => new Set(result?.runs.map((r) => r.recipeId)), [result]);
  const balance = result?.items.find((b) => b.itemId === item.id);
  const isTarget = plan.targets.some((x) => x.itemId === item.id);
  const isInput = plan.inputs.includes(item.id);

  const stats = balance
    ? ([
        [t.produced, balance.produced],
        [t.consumed, balance.consumed],
        [t.imported, balance.imported],
        [t.graphTarget, balance.target],
        [t.graphSurplus, balance.surplus],
      ] as const).filter(([, v]) => v > 1e-9)
    : [];

  return (
    <div className="space-y-5 px-4 py-4">
      <div className="flex items-start gap-3">
        <ItemIcon item={item} size="md" />
        <div className="min-w-0 flex-1">
          <h2 id="codex-title" className="text-lg font-semibold leading-tight">
            {item.name}
          </h2>
          <div className="mt-0.5 font-mono text-xs text-zinc-500">{item.id}</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {item.isRaw && <Badge>{t.raw}</Badge>}
            {item.isFluid && <Badge tone="sky">{t.fluid}</Badge>}
            {isTarget && <Badge tone="amber">{t.graphTarget}</Badge>}
            {isInput && <Badge tone="sky">{t.sourceInput}</Badge>}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn} disabled={isTarget} onClick={() => addTarget(item.id)}>
          {isTarget ? `✓ ${t.isTarget}` : t.addAsTarget}
        </button>
        <button type="button" className={btn} onClick={() => toggleInput(item.id)}>
          {isInput ? t.unmarkInput : t.markAsInput}
        </button>
      </div>

      {stats.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-400">{t.inCurrentPlan}</h3>
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {stats.map(([label, v]) => (
              <div key={label} className="flex items-baseline gap-1.5">
                <dd className="font-semibold tabular-nums">
                  {f.num(v)}
                  {t.perMinute}
                </dd>
                <dt className="text-zinc-400">{label}</dt>
              </div>
            ))}
          </dl>
        </section>
      )}

      <RecipeSection title={t.producedBy} empty={t.noProducers} recipes={producers} item={item} active={active} toggle />
      <RecipeSection title={t.usedIn} empty={t.noConsumers} recipes={consumers} item={item} active={active} />
    </div>
  );
}

interface SectionProps {
  title: string;
  empty: string;
  recipes: Recipe[];
  item: Item;
  active: ReadonlySet<string>;
  toggle?: boolean;
}

function RecipeSection({ title, empty, recipes, item, active, toggle }: SectionProps) {
  return (
    <section aria-label={title}>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">
        {title} <span className="text-zinc-600">({recipes.length})</span>
      </h3>
      {recipes.length === 0 ? (
        <p className="text-sm text-zinc-500">{empty}</p>
      ) : (
        <ul className="space-y-2">
          {recipes.map((r) => (
            <RecipeBlock key={r.id} recipe={r} current={item.id} inUse={active.has(r.id)} toggle={toggle} />
          ))}
        </ul>
      )}
    </section>
  );
}

function RecipeBlock({ recipe, current, inUse, toggle }: { recipe: Recipe; current: string; inUse: boolean; toggle?: boolean }) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const plan = useStore((s) => s.plan);
  const toggleRecipe = useStore((s) => s.toggleRecipe);
  const locked = !!planLock(data, plan)?.recipes.has(recipe.id);
  const disabled = !isRecipeEnabled(plan, recipe) || locked;
  const rates = recipeRates(data, plan, recipe);
  const options = machinesForRecipe(data, recipe);
  const machineLabel = (m: (typeof options)[number]) => (isHandMachine(m) ? t.handCrafting : m.name);
  const unlocks = (data.unlockedBy?.get(recipe.id) ?? []).map((id) => data.researchNames?.get(id) ?? id);

  return (
    <li className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2">
      <div className="flex items-center gap-2">
        {toggle && (
          <input
            type="checkbox"
            aria-label={`${t.enableRecipe}: ${recipe.name}`}
            className="accent-amber-500"
            checked={!disabled}
            disabled={locked}
            onChange={() => toggleRecipe(recipe)}
          />
        )}
        <span className={`font-medium ${disabled ? 'text-zinc-500 line-through' : ''}`}>{recipe.name}</span>
        <span className="text-xs text-zinc-500">{fill(t.seconds, { n: f.num(recipe.timeMs / 1000) })}</span>
        <span className="ml-auto flex gap-1">
          {recipe.alternative && <Badge tone="amber">{t.alternativeRecipe}</Badge>}
          {locked ? <Badge tone="zinc">{`🔒 ${t.notResearched}`}</Badge> : disabled && <Badge tone="red">{t.disabledRecipe}</Badge>}
          {inUse && <Badge tone="green">{t.inUse}</Badge>}
        </span>
      </div>
      <div className="mt-0.5 text-xs text-zinc-500">
        {options.map((m, i) => (
          <span key={m.id} className={m.id === rates.machine?.id ? 'text-zinc-300' : ''}>
            {i > 0 && ' · '}
            {machineLabel(m)}
            {!isHandMachine(m) && ` ×${f.num(m.speed)}`}
          </span>
        ))}
      </div>
      {unlocks.length > 0 && (
        <div className="mt-0.5 text-xs text-zinc-500">
          {t.unlockedBy}: <span className="text-zinc-400">{unlocks.join(', ')}</span>
        </div>
      )}
      <div className={`mt-2 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2 ${disabled ? 'opacity-60' : ''}`}>
        <IOColumn title={t.ingredients} list={recipe.inputs} cpm={rates.craftsPerMin} current={current} />
        <IOColumn title={t.products} list={recipe.outputs} cpm={rates.craftsPerMin} current={current} />
      </div>
      {rates.machine && (
        <div className="mt-1.5 text-[11px] text-zinc-500">
          {t.perCraft} · {fill(t.perMinWith, { machine: machineLabel(rates.machine) })}
        </div>
      )}
    </li>
  );
}

function IOColumn({ title, list, cpm, current }: { title: string; list: RecipeIO[]; cpm: number; current: string }) {
  const data = useData();
  const f = useFormat();
  return (
    <div className="min-w-0">
      <div className="mb-0.5 flex gap-1.5 text-[10px] uppercase tracking-wide text-zinc-500">
        <span className="flex-1">{title}</span>
        <span>×</span>
        <span className="w-14 text-right normal-case">/min</span>
      </div>
      {list.length === 0 && <div className="text-zinc-600">–</div>}
      <ul className="space-y-0.5">
        {list.map((io) => {
          const item = itemOf(data, io.itemId);
          return (
            <li key={io.itemId} className="flex items-center gap-1.5">
              <ItemLink item={item} className={`flex-1 ${io.itemId === current ? 'font-semibold text-accent' : 'text-zinc-300'}`} />
              <span className="whitespace-nowrap text-xs tabular-nums text-zinc-400">
                {f.num(io.baseAmount)}
                {io.chance < 1 && <span className="text-zinc-500"> ({f.num(io.chance * 100)} %)</span>}
              </span>
              <span className="w-14 whitespace-nowrap text-right text-xs tabular-nums text-zinc-500">
                {cpm > 0 ? f.num(io.amount * cpm) : '–'}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
