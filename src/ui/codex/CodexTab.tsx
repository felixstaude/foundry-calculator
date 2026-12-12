import { useMemo, useState } from 'react';
import { filterCodex, type CodexFilter } from '../../core/codex';
import type { SolveResult } from '../../core/solver';
import { fill, useT } from '../../i18n';
import { useUi } from '../../state/ui';
import { Badge } from '../components/Badge';
import { ItemIcon } from '../components/ItemIcon';
import { useData } from '../context';
import { useFormat } from '../format';

const FILTERS: { id: CodexFilter; key: 'filterAll' | 'filterRaw' | 'filterFluids' | 'filterInPlan' }[] = [
  { id: 'all', key: 'filterAll' },
  { id: 'raw', key: 'filterRaw' },
  { id: 'fluid', key: 'filterFluids' },
  { id: 'plan', key: 'filterInPlan' },
];

/** All items with search and filters; a click opens the item drawer. */
export function CodexTab({ result }: { result?: SolveResult }) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const openItem = useUi((s) => s.openItem);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<CodexFilter>('all');
  const inPlan = useMemo(() => new Set(result?.items.map((b) => b.itemId)), [result]);
  const shown = useMemo(() => filterCodex(data.items.values(), query, filter, inPlan), [data, query, filter, inPlan]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          aria-label={t.searchItems}
          placeholder={t.searchItems}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-64 rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm placeholder:text-zinc-500 focus:border-accent focus:outline-none"
        />
        <div role="group" aria-label={t.filterItems} className="flex overflow-hidden rounded border border-zinc-700 text-sm">
          {FILTERS.map(({ id, key }) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              className={`px-2.5 py-1 ${filter === id ? 'bg-zinc-700 text-zinc-50' : 'text-zinc-400 hover:bg-zinc-800'}`}
              onClick={() => setFilter(id)}
            >
              {t[key]}
            </button>
          ))}
        </div>
        <span className="text-xs text-zinc-500">{fill(t.codexCount, { n: f.num(shown.length) })}</span>
        <p className="text-xs text-zinc-500 lg:ml-auto">{t.codexHint}</p>
      </div>

      {shown.length === 0 && <p className="text-sm text-zinc-500">{t.noMatches}</p>}
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {shown.map((item) => {
          const made = data.producers.get(item.id)?.length ?? 0;
          const used = data.consumers.get(item.id)?.length ?? 0;
          return (
            <li key={item.id}>
              <button
                type="button"
                title={item.id}
                className="flex w-full items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-left hover:border-zinc-600 hover:bg-zinc-800/50"
                onClick={() => openItem(item.id)}
              >
                <ItemIcon item={item} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{item.name}</span>
                  <span className="block text-xs text-zinc-500">
                    {made > 0 && `${made === 1 ? t.oneRecipe : fill(t.alternatives, { n: made })} · `}
                    {fill(t.usedInCount, { n: used })}
                  </span>
                </span>
                {item.isRaw && <Badge>{t.raw}</Badge>}
                {item.isFluid && <Badge tone="sky">{t.fluid}</Badge>}
                {inPlan.has(item.id) && <Badge tone="green">{t.inUse}</Badge>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
