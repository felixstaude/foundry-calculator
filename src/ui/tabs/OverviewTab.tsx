import { useMemo } from 'react';
import type { SolveResult } from '../../core/solver';
import { fill, useT } from '../../i18n';
import { useStore } from '../../state/store';
import { Badge } from '../components/Badge';
import { ItemName } from '../components/ItemName';
import { Card } from '../components/Section';
import { itemOf, useData } from '../context';
import { useFormat } from '../format';

const th = 'px-4 py-1.5 text-left text-xs font-medium uppercase tracking-wide text-zinc-500';
const td = 'px-4 py-1.5';
const linkBtn = 'text-xs text-accent hover:underline';

export function OverviewTab({ result }: { result: SolveResult }) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const inputs = useStore((s) => s.plan.inputs);
  const targetIds = useStore((s) => s.plan.targets.map((x) => x.itemId).join('\n'));
  const toggleInput = useStore((s) => s.toggleInput);
  const addTarget = useStore((s) => s.addTarget);

  const machines = useMemo(() => {
    const byMachine = new Map<string, { exact: number; built: number }>();
    for (const run of result.runs) {
      const m = byMachine.get(run.machineId) ?? { exact: 0, built: 0 };
      m.exact += run.machines;
      m.built += Math.ceil(run.machines - 1e-6);
      byMachine.set(run.machineId, m);
    }
    return [...byMachine]
      .map(([id, v]) => ({ id, name: data.machines.get(id)?.name ?? id, ...v }))
      .sort((a, b) => b.built - a.built);
  }, [result, data]);
  const totalBuilt = machines.reduce((s, m) => s + m.built, 0);

  const imported = useMemo(
    () => result.items.filter((b) => b.imported > 0).sort((a, b) => b.imported - a.imported),
    [result],
  );
  const surplus = useMemo(
    () => result.items.filter((b) => b.surplus > 0).sort((a, b) => b.surplus - a.surplus),
    [result],
  );
  const rawTotal = imported.reduce((s, b) => s + (itemOf(data, b.itemId).isRaw ? b.imported : 0), 0);

  return (
    <div className="space-y-4">
      {result.warnings.length > 0 && (
        <Card title={t.warnings} className="border-amber-700/50">
          <ul className="space-y-1 px-4 py-2 text-sm text-amber-200">
            {result.warnings.map((w) => {
              const item = itemOf(data, w.itemId);
              return (
                <li key={w.kind + w.itemId} className="flex flex-wrap items-center gap-x-3">
                  <span>
                    ⚠{' '}
                    {w.kind === 'unknown-item'
                      ? fill(t.warnUnknown, { item: w.itemId })
                      : fill(t.warnImported, { item: item.name, rate: f.num(w.perMin) })}
                  </span>
                  {w.kind === 'imported-intermediate' && (
                    <button type="button" className={linkBtn} onClick={() => toggleInput(w.itemId)}>
                      {t.markAsInput}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label={t.buildings} value={f.num(totalBuilt)} />
        <Stat label={t.recipesUsed} value={f.num(result.runs.length)} />
        <Stat label={`${t.rawPerMin} ${t.perMinute}`} value={f.num(rawTotal)} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={t.buildings}>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={th}>{t.machineType}</th>
                <th className={`${th} text-right`}>{t.count}</th>
              </tr>
            </thead>
            <tbody>
              {machines.map((m) => (
                <tr key={m.id} className="border-t border-zinc-800/70">
                  <td className={td}>{m.name}</td>
                  <td className={`${td} text-right tabular-nums`}>
                    <span className="font-medium">{f.num(m.built)}</span>
                    {Math.abs(m.exact - m.built) > 1e-6 && <span className="ml-2 text-xs text-zinc-500">({f.num(m.exact)})</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title={t.resourcesNeeded}>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={th}>{t.item}</th>
                <th className={`${th} text-right`}>{t.perMinute}</th>
                <th className={th}>{t.source}</th>
              </tr>
            </thead>
            <tbody>
              {imported.map((b) => {
                const item = itemOf(data, b.itemId);
                const isInput = inputs.includes(b.itemId);
                return (
                  <tr key={b.itemId} className="group border-t border-zinc-800/70">
                    <td className={td}>
                      <ItemName item={item} />
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{f.num(b.imported)}</td>
                    <td className={td}>
                      <div className="flex items-center gap-2">
                        {isInput ? (
                          <Badge tone="sky">{t.sourceInput}</Badge>
                        ) : item.isRaw ? (
                          <Badge>{t.sourceRaw}</Badge>
                        ) : (
                          <Badge tone="amber">{t.sourceMissing}</Badge>
                        )}
                        {(isInput || !item.isRaw) && (
                          <button
                            type="button"
                            className={`${linkBtn} opacity-0 group-hover:opacity-100 focus:opacity-100`}
                            onClick={() => toggleInput(b.itemId)}
                          >
                            {isInput ? t.unmarkInput : t.markAsInput}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>

        <Card title={t.byproducts}>
          {surplus.length === 0 ? (
            <p className="px-4 py-3 text-sm text-zinc-500">{t.noByproducts}</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {surplus.map((b) => {
                  const item = itemOf(data, b.itemId);
                  const isTarget = targetIds.split('\n').includes(b.itemId);
                  return (
                    <tr key={b.itemId} className="group border-t border-zinc-800/70 first:border-t-0">
                      <td className={td}>
                        <ItemName item={item} />
                      </td>
                      <td className={`${td} text-right tabular-nums`}>
                        {f.num(b.surplus)} {t.perMinute}
                      </td>
                      <td className={`${td} w-0 whitespace-nowrap`}>
                        {!isTarget && (
                          <button
                            type="button"
                            className={`${linkBtn} opacity-0 group-hover:opacity-100 focus:opacity-100`}
                            onClick={() => addTarget(b.itemId, Math.round(b.surplus * 100) / 100)}
                          >
                            {t.addAsTarget}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-4 py-3">
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}
