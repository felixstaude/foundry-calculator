import { lazy, Suspense } from 'react';
import type { SolveState } from '../state/game';
import { useT } from '../i18n';
import { useStore, type TabId } from '../state/store';
import { useData } from './context';
import { EmptyState } from './tabs/EmptyState';
import { OverviewTab } from './tabs/OverviewTab';
import { ProductionTab } from './tabs/ProductionTab';
import { PowerTab } from './tabs/PowerTab';
import { RecipesTab } from './tabs/RecipesTab';
import { ResearchTab } from './tabs/ResearchTab';
import { AssemblyTab } from './tabs/AssemblyTab';
import { CodexTab } from './codex/CodexTab';
import { ItemDrawer } from './codex/ItemDrawer';
import { ExportActions } from './export/ExportActions';

// React Flow is only needed on the graph tab, so it loads on demand.
const GraphView = lazy(() => import('./GraphView').then((m) => ({ default: m.GraphView })));

const TABS: { id: TabId; key: 'tabOverview' | 'tabProduction' | 'tabRecipes' | 'tabGraph' | 'tabCodex' | 'tabPower' | 'tabResearch' | 'tabAssembly' }[] = [
  { id: 'overview', key: 'tabOverview' },
  { id: 'production', key: 'tabProduction' },
  { id: 'assembly', key: 'tabAssembly' },
  { id: 'recipes', key: 'tabRecipes' },
  { id: 'graph', key: 'tabGraph' },
  { id: 'codex', key: 'tabCodex' },
  { id: 'power', key: 'tabPower' },
  { id: 'research', key: 'tabResearch' },
];

export function MainArea({ solve }: { solve: SolveState }) {
  const t = useT();
  const data = useData();
  const tab = useStore((s) => s.tab);
  const setTab = useStore((s) => s.setTab);
  const hasTargets = useStore((s) => s.plan.targets.length > 0);
  const result = solve.result;
  const ready = result?.status === 'optimal';

  let body;
  if (tab === 'recipes') body = <RecipesTab result={ready ? result : undefined} />;
  else if (tab === 'power') body = <PowerTab factory={ready && hasTargets ? result : undefined} />;
  else if (tab === 'research') body = <ResearchTab />;
  else if (tab === 'assembly') body = <AssemblyTab result={ready && hasTargets ? result : undefined} pending={hasTargets && !ready && !solve.error} />;
  else if (tab === 'codex') body = <CodexTab result={ready && hasTargets ? result : undefined} />;
  else if (!hasTargets) body = <EmptyState />;
  else if (solve.error || result?.status === 'failed')
    body = (
      <p role="alert" className="rounded border border-red-800 bg-red-950/40 p-3 text-sm text-red-300">
        {t.solveFailed}: {solve.error ?? result?.message}
      </p>
    );
  else if (!ready) body = <p className="text-sm text-zinc-500">{t.solving}</p>;
  else if (tab === 'overview') body = <OverviewTab result={result} />;
  else if (tab === 'production') body = <ProductionTab result={result} />;
  else
    body = (
      <div className="h-[calc(100vh-8rem)] min-h-96 overflow-hidden rounded-lg border border-zinc-800">
        <Suspense fallback={<p className="p-4 text-sm text-zinc-500">{t.solving}</p>}>
          <GraphView data={data} result={result} />
        </Suspense>
      </div>
    );

  return (
    <main className="flex min-w-0 flex-1 flex-col md:overflow-hidden">
      <nav role="tablist" aria-label="Tabs" className="flex shrink-0 gap-1 overflow-x-auto border-b border-zinc-800 px-4">
        {TABS.map(({ id, key }) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${
              tab === id ? 'border-accent text-zinc-50' : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
            onClick={() => setTab(id)}
          >
            {t[key]}
          </button>
        ))}
        {ready && hasTargets && tab !== 'power' && tab !== 'research' && (
          <div className="ml-auto hidden items-center pl-3 sm:flex">
            <ExportActions result={result} />
          </div>
        )}
      </nav>
      <div role="tabpanel" className={`flex-1 p-4 transition-opacity md:overflow-y-auto ${solve.pending ? 'opacity-80 delay-200' : ''}`}>
        {body}
      </div>
      <ItemDrawer result={ready && hasTargets ? result : undefined} />
    </main>
  );
}
