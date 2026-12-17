import { planLock } from '../../core/gameProgress';
import { isRecipeEnabled } from '../../core/plan';
import { memo, useMemo, useState } from 'react';
import type { Item, Recipe, RecipeIO } from '../../core/model';
import type { SolveResult } from '../../core/solver';
import { useT } from '../../i18n';
import { useStore } from '../../state/store';
import { Badge } from '../components/Badge';
import { ItemIcon } from '../components/ItemIcon';
import { ItemLink } from '../components/ItemLink';
import { Card } from '../components/Section';
import { SettingsScopeSwitch } from '../components/SettingsScope';
import { itemOf, useData } from '../context';
import { useFormat } from '../format';

export function RecipesTab({ result }: { result?: SolveResult }) {
  const t = useT();
  const data = useData();
  const query = useStore((s) => s.recipeQuery);
  const setQuery = useStore((s) => s.setRecipeQuery);
  const disabled = useStore((s) => s.plan.disabledRecipes);
  const enabledAlternatives = useStore((s) => s.plan.enabledAlternatives);
  const game = useStore((s) => s.plan.game);
  const locked = useMemo(() => planLock(data, { game })?.recipes ?? EMPTY, [data, game]);
  const [onlyInPlan, setOnlyInPlan] = useState(false);

  const multi = useMemo(
    () =>
      [...data.producers]
        .filter(([, list]) => list.length > 1)
        .map(([id, list]) => ({ item: itemOf(data, id), recipes: list.map((r) => data.recipes.get(r)!).filter(Boolean) }))
        .sort((a, b) => a.item.name.localeCompare(b.item.name)),
    [data],
  );
  const active = useMemo(() => new Set(result?.runs.map((r) => r.recipeId)), [result]);
  const inPlan = useMemo(() => new Set(result?.items.map((b) => b.itemId)), [result]);
  // Recipes that do not run: disabled ones plus alternatives that were not switched on.
  const disabledSet = useMemo(() => {
    const plan = { disabledRecipes: disabled, enabledAlternatives };
    return new Set([...data.recipes.values()].filter((r) => !isRecipeEnabled(plan, r)).map((r) => r.id));
  }, [data, disabled, enabledAlternatives]);

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => {
    const list = multi.filter(
      ({ item }) =>
        (!onlyInPlan || inPlan.has(item.id)) && (!q || item.name.toLowerCase().includes(q) || item.id.toLowerCase().includes(q)),
    );
    // Items of the current plan first; the sort is stable, so names stay alphabetical within each group.
    return list.sort((a, b) => Number(inPlan.has(b.item.id)) - Number(inPlan.has(a.item.id)));
  }, [multi, inPlan, onlyInPlan, q]);

  return (
    <div className="space-y-3">
      <SettingsScopeSwitch />
      <div className="flex flex-wrap items-center gap-3">
        <input
            type="search"
            aria-label={t.filterItems}
            placeholder={t.filterItems}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          className="w-64 rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm placeholder:text-zinc-500 focus:border-accent focus:outline-none"
        />
        <label className="flex cursor-pointer items-center gap-2 text-sm text-zinc-300">
          <input type="checkbox" className="accent-amber-500" checked={onlyInPlan} onChange={(e) => setOnlyInPlan(e.target.checked)} />
          {t.onlyInPlan}
        </label>
        <p className="text-xs text-zinc-500 lg:ml-auto">{t.recipesHint}</p>
      </div>

      {shown.length === 0 && (
        <p className="text-sm text-zinc-500">
          {t.noRecipeItems}{' '}
          {q && (
            <button type="button" className="text-accent hover:underline" onClick={() => setQuery('')}>
              {t.clearFilter}
            </button>
          )}
        </p>
      )}
      <div className="grid items-start gap-3 xl:grid-cols-2">
        {shown.map(({ item, recipes }) => (
          <ItemRecipes key={item.id} item={item} recipes={recipes} active={active} disabled={disabledSet} locked={locked} />
        ))}
      </div>
    </div>
  );
}

interface ItemRecipesProps {
  item: Item;
  recipes: Recipe[];
  active: ReadonlySet<string>;
  disabled: ReadonlySet<string>;
  /** Not researched in the group's game yet. */
  locked: ReadonlySet<string>;
}

const EMPTY: ReadonlySet<string> = new Set();

const ItemRecipes = memo(function ItemRecipes({ item, recipes, active, disabled, locked }: ItemRecipesProps) {
  const t = useT();
  const data = useData();
  const toggleRecipe = useStore((s) => s.toggleRecipe);
  return (
    <Card title={<ItemLink item={item} />}>
      <ul className="divide-y divide-zinc-800/70">
        {recipes.map((r) => (
          <li key={r.id}>
            <label className="flex cursor-pointer items-start gap-3 px-4 py-2 text-sm hover:bg-zinc-800/30">
              <input
                type="checkbox"
                aria-label={`${t.enableRecipe}: ${r.name}`}
                className="mt-1 accent-amber-500"
                checked={!disabled.has(r.id)}
                onChange={() => toggleRecipe(r)}
              />
              <div className={`min-w-0 flex-1 ${disabled.has(r.id) || locked.has(r.id) ? 'opacity-50' : ''}`}>
                <div className="flex items-center gap-2">
                  <span className="font-medium">{r.name}</span>
                  {r.alternative && <Badge tone="amber">{t.alternativeRecipe}</Badge>}
                  {locked.has(r.id) && <Badge tone="zinc">{`🔒 ${t.notResearched}`}</Badge>}
                  <span className="text-xs text-zinc-500">{r.tags.map((tag) => data.tagNames.get(tag) ?? tag).join(', ')}</span>
                  {active.has(r.id) && (
                    <Badge tone="green" className="ml-auto">
                      {t.inUse}
                    </Badge>
                  )}
                </div>
                <RecipeFormula recipe={r} />
              </div>
            </label>
          </li>
        ))}
      </ul>
    </Card>
  );
});

function RecipeFormula({ recipe }: { recipe: Recipe }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-400">
      <IOList list={recipe.inputs} />
      <span className="text-zinc-600">→</span>
      <IOList list={recipe.outputs} />
      <span className="text-zinc-600">({recipe.timeMs / 1000} s)</span>
    </div>
  );
}

function IOList({ list }: { list: RecipeIO[] }) {
  const data = useData();
  const f = useFormat();
  return (
    <>
      {list.map((io) => {
        const item = itemOf(data, io.itemId);
        return (
          <span key={io.itemId} className="inline-flex items-center gap-1" title={item.name}>
            <span className="tabular-nums">{f.num(io.baseAmount)}×</span>
            <ItemLink item={item} className="gap-1 hover:underline">
              <ItemIcon item={item} />
              <span>{item.name}</span>
            </ItemLink>
            {io.chance < 1 && <span className="text-zinc-500">({f.num(io.chance * 100)} %)</span>}
          </span>
        );
      })}
    </>
  );
}
