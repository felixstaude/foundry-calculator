import { useMemo, useState } from 'react';
import type { TargetUnit } from '../../core/plan';
import type { SolveResult } from '../../core/solver';
import { useT } from '../../i18n';
import { useStore } from '../../state/store';
import { AssemblyLineCard } from '../components/AssemblyLineCard';
import { ItemIcon } from '../components/ItemIcon';
import { ItemLink } from '../components/ItemLink';
import { Card } from '../components/Section';
import { itemOf, useData } from '../context';
import { parseNumber, useFormat } from '../format';

const field = 'rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-100';
const label = 'flex flex-col gap-1 text-xs text-zinc-400';
const th = 'px-3 py-1.5 text-left text-xs font-medium uppercase tracking-wide text-zinc-500';

/**
 * Everything about assembly lines on one page: pick a robot and a rate (or line count) for the current
 * factory, then one card per robot with lines, producer order, feed, power, paint and the parts mode.
 */
export function AssemblyTab({ result, pending }: { result?: SolveResult; pending: boolean }) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const targets = useStore((s) => s.plan.targets);
  const updatePlan = useStore((s) => s.updatePlan);
  const setTarget = useStore((s) => s.setTarget);
  const lines = useMemo(
    () => [...(data.assemblyLines?.values() ?? [])].sort((a, b) => itemOf(data, a.itemId).name.localeCompare(itemOf(data, b.itemId).name)),
    [data],
  );
  const [recipeId, setRecipeId] = useState<string>();
  const [amount, setAmount] = useState(1);
  const [unit, setUnit] = useState<TargetUnit>('machines');

  if (!lines.length) return <p className="text-sm text-zinc-400">{t.alNoData}</p>;
  const line = lines.find((l) => l.recipeId === recipeId) ?? lines[0];
  const existing = targets.findIndex((x) => x.itemId === line.itemId);
  const apply = () => {
    if (!(amount > 0)) return;
    const target = { itemId: line.itemId, rate: amount, ...(unit === 'machines' && { unit }) };
    if (existing >= 0) setTarget(existing, target);
    else updatePlan((p) => ({ ...p, targets: [...p.targets, target] }));
  };
  const runs = (result?.runs ?? []).filter((r) => data.assemblyLines?.has(r.recipeId));

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end gap-4 p-4">
          <label className={label}>
            {t.alPick}
            <select aria-label={t.alPick} className={`${field} max-w-80`} value={line.recipeId} onChange={(e) => setRecipeId(e.target.value)}>
              {lines.map((l) => (
                <option key={l.recipeId} value={l.recipeId}>
                  {itemOf(data, l.itemId).name}
                </option>
              ))}
            </select>
          </label>
          <label className={label}>
            {t.alAmount}
            <span className="flex gap-1">
              <input
                className={`${field} w-24 tabular-nums`}
                inputMode="decimal"
                aria-label={t.alAmount}
                defaultValue={String(amount)}
                onChange={(e) => {
                  const v = parseNumber(e.target.value);
                  if (v !== undefined && v >= 0) setAmount(v);
                }}
              />
              <select className={field} aria-label={t.alAmount} value={unit} onChange={(e) => setUnit(e.target.value as TargetUnit)}>
                <option value="machines">{t.alUnitLines}</option>
                <option value="perMin">{t.alUnitPerMin}</option>
              </select>
            </span>
          </label>
          <button type="button" className="rounded bg-amber-500 px-3 py-1.5 text-sm font-medium text-zinc-950 hover:bg-amber-400" onClick={apply}>
            {existing >= 0 ? t.alUpdate : t.alApply}
          </button>
        </div>
        <p className="px-4 pb-3 text-xs text-zinc-500">{t.alPickHint}</p>
      </Card>

      {pending ? (
        <p className="text-sm text-zinc-500">{t.solving}</p>
      ) : runs.length ? (
        runs.map((run) => <AssemblyLineCard key={run.recipeId} run={run} line={data.assemblyLines!.get(run.recipeId)!} />)
      ) : (
        <p className="text-sm text-zinc-500">{t.alNone}</p>
      )}

      <Card title={t.alOverview}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-zinc-800">
              <tr>
                <th className={th}>{t.alPick}</th>
                <th className={th}>{t.alColParts}</th>
                <th className={`${th} text-right`}>{t.alColPerLine}</th>
                <th className={`${th} text-right`}>{t.alColEnergy}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const recipe = data.recipes.get(l.recipeId);
                return (
                  <tr key={l.recipeId} className="border-t border-zinc-800/70 first:border-t-0">
                    <td className="px-3 py-1.5">
                      <button type="button" className="flex items-center gap-2 text-left hover:text-accent" onClick={() => setRecipeId(l.recipeId)}>
                        <ItemIcon item={itemOf(data, l.itemId)} />
                        {itemOf(data, l.itemId).name}
                      </button>
                    </td>
                    <td className="px-3 py-1.5">
                      {recipe?.inputs.map((i) => (
                        <span key={i.itemId} className="mr-3 inline-flex items-center gap-1 whitespace-nowrap">
                          <span className="tabular-nums text-zinc-300">{f.num(i.amount)}×</span>
                          <ItemLink item={itemOf(data, i.itemId)} className="gap-1 text-zinc-400" />
                        </span>
                      ))}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">
                      {f.num(l.perLine)} {t.perMinute}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-zinc-400">{f.num(l.energyKJ)} kJ</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
