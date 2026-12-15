import { useMemo, useState } from 'react';
import { wholeMachines } from '../../core/machines';
import { RESEARCH_SERVER } from '../../core/model';
import { packsPerMinPerServer, researchNeed } from '../../core/research';
import { useT } from '../../i18n';
import { useStore } from '../../state/store';
import { ItemIcon } from '../components/ItemIcon';
import { Card } from '../components/Section';
import { useData } from '../context';
import { parseNumber, useFormat } from '../format';

const field = 'rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-100';
const label = 'flex flex-col gap-1 text-xs text-zinc-400';

type Mode = 'packs' | 'servers';

/** Research servers needed for a pack rate, or pack use of a server count, for one research project. */
export function ResearchTab() {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const updatePlan = useStore((s) => s.updatePlan);
  const setTab = useStore((s) => s.setTab);
  const projects = useMemo(
    () => [...(data.research ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [data.research],
  );
  const [id, setId] = useState<string>();
  const [mode, setMode] = useState<Mode>('servers');
  const [value, setValue] = useState(10);

  if (!projects.length) return <p className="text-sm text-zinc-400">{t.researchNoData}</p>;
  const project = projects.find((p) => p.id === id) ?? projects[0];
  const need = researchNeed(project, mode === 'servers' ? { servers: value } : { packsPerMin: value });
  const servers = wholeMachines(need.servers);
  const serverKW = data.power?.get(RESEARCH_SERVER) ?? 0;
  const hours = need.minutes / 60;

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end gap-4 p-4">
          <label className={label}>
            {t.researchProject}
            <select className={`${field} max-w-80`} value={project.id} onChange={(e) => setId(e.target.value)}>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.secondsPerPack} s)
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            {t.researchInput}
            <span className="flex gap-1">
              <input
                className={`${field} w-24 tabular-nums`}
                inputMode="decimal"
                aria-label={t.researchAmount}
                defaultValue={String(value)}
                onChange={(e) => {
                  const v = parseNumber(e.target.value);
                  if (v !== undefined && v >= 0) setValue(v);
                }}
              />
              <select
                className={field}
                aria-label={t.researchInput}
                value={mode}
                onChange={(e) => setMode(e.target.value as Mode)}
              >
                <option value="servers">{t.researchServers}</option>
                <option value="packs">{t.researchPacksPerMin}</option>
              </select>
            </span>
          </label>
        </div>
        <p className="px-4 pb-3 text-xs text-zinc-500">
          {t.researchCalcHint(f.num(project.secondsPerPack), f.num(packsPerMinPerServer(project)))}
        </p>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title={t.researchResult}>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 p-4 text-sm">
            <dt className="text-zinc-400">{t.researchServers}</dt>
            <dd className="text-right tabular-nums text-zinc-100" data-testid="research-servers">
              {servers} <span className="text-xs text-zinc-500">({f.num(need.servers)})</span>
            </dd>
            {serverKW > 0 && (
              <>
                <dt className="text-zinc-400">{t.researchPower}</dt>
                <dd className="text-right tabular-nums text-zinc-100">{f.power(servers * serverKW)}</dd>
              </>
            )}
            <dt className="text-zinc-400">{t.researchDuration}</dt>
            <dd className="text-right tabular-nums text-zinc-100">
              {Number.isFinite(need.minutes) ? (hours >= 1 ? `${f.num(hours)} h` : `${f.num(need.minutes)} min`) : '–'}
            </dd>
          </dl>
        </Card>
        <Card title={t.researchPacks}>
          <ul className="space-y-1 p-4 text-sm">
            {project.cost.map((c) => {
              const item = data.items.get(c.itemId);
              return (
                <li key={c.itemId} className="flex items-center justify-between gap-4">
                  <span className="flex items-center gap-2 text-zinc-300">
                    {item && <ItemIcon item={item} />}
                    {item?.name ?? c.itemId}
                    <span className="text-xs text-zinc-500">× {f.num(c.amount)}</span>
                  </span>
                  <span className="tabular-nums text-zinc-100">{f.num(need.packsPerMin)}/min</span>
                </li>
              );
            })}
          </ul>
          <div className="px-4 pb-4">
            <button
              type="button"
              className="rounded bg-accent px-3 py-1 text-sm font-medium text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
              disabled={need.packsPerMin <= 0}
              onClick={() => {
                const rate = need.packsPerMin;
                updatePlan((plan) => {
                  const ids = new Set(project.cost.map((c) => c.itemId));
                  const kept = plan.targets.filter((x) => !ids.has(x.itemId));
                  return { ...plan, targets: [...kept, ...project.cost.map((c) => ({ itemId: c.itemId, rate }))] };
                });
                setTab('production');
              }}
            >
              {t.researchAddTargets}
            </button>
          </div>
        </Card>
      </div>
    </div>
  );
}
