import { useMemo } from 'react';
import { minersFor, minersOf, type MinerCount } from '../../core/logistics';
import { runPowerKW, wholeMachines } from '../../core/machines';
import type { ItemBalance, SolveResult, Warning } from '../../core/solver';
import { fill, useT } from '../../i18n';
import { useStore } from '../../state/store';
import { Badge } from '../components/Badge';
import { ItemLink } from '../components/ItemLink';
import { LimitInput } from '../components/LimitInput';
import { MachineIcon } from '../components/MachineIcon';
import { Card } from '../components/Section';
import { itemOf, useData } from '../context';
import { formatUtilization, useFormat } from '../format';
import { carrierUnit, useCarriers } from '../logistics';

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
  const minerByItem = useStore((s) => s.plan.minerByItem);
  const research = useStore((s) => s.plan.research);
  const setMiner = useStore((s) => s.setMiner);
  const carriers = useCarriers();
  const logistics = data.logistics;
  const limits = useStore((s) => s.plan.limits);
  const roundMachines = useStore((s) => s.plan.roundMachines ?? false);
  const updatePlan = useStore((s) => s.updatePlan);
  const setLimit = (itemId: string, v: number | undefined) =>
    updatePlan((p) => {
      const next = { ...p.limits };
      if (v === undefined) delete next[itemId];
      else next[itemId] = v;
      return { ...p, limits: next };
    });

  const machines = useMemo(() => {
    const byMachine = new Map<string, { exact: number; built: number }>();
    for (const run of result.runs) {
      const m = byMachine.get(run.machineId) ?? { exact: 0, built: 0 };
      m.exact += run.machines;
      m.built += wholeMachines(run.machines);
      byMachine.set(run.machineId, m);
    }
    return [...byMachine]
      .map(([id, v]) => ({ id, name: data.machines.get(id)?.name ?? id, ...v }))
      .sort((a, b) => b.built - a.built);
  }, [result, data]);
  const totalBuilt = machines.reduce((s, m) => s + m.built, 0);
  // Same counting as the production table: exact machines, or whole ones when rounding is on.
  const totalPower = result.runs.reduce((s, r) => s + runPowerKW(data, r.machineId, r.machines, roundMachines), 0);

  // Limited items stay listed when the plan no longer uses them, so their limit can be changed back.
  const imported = useMemo(() => {
    const list = result.items.filter((b) => b.imported > 0).sort((a, b) => b.imported - a.imported);
    for (const id of Object.keys(limits ?? {})) {
      if (data.items.has(id) && !list.some((b) => b.itemId === id)) list.push(unusedBalance(id));
    }
    return list;
  }, [result, limits, data]);
  const surplus = useMemo(
    () => result.items.filter((b) => b.surplus > 0).sort((a, b) => b.surplus - a.surplus),
    [result],
  );
  const rawTotal = imported.reduce((s, b) => s + (itemOf(data, b.itemId).isRaw ? b.imported : 0), 0);
  // Items marked as input come from outside, so they need no miners.
  const mining = useMemo(() => {
    if (!logistics) return new Map<string, MinerCount>();
    return new Map(
      imported
        .filter((b) => !inputs.includes(b.itemId))
        .flatMap((b) => {
          const m = minersFor(logistics, { minerByItem, research }, b.itemId, b.imported);
          return m ? [[b.itemId, m] as const] : [];
        }),
    );
  }, [logistics, imported, inputs, minerByItem, research]);
  const totalMiners = [...mining.values()].reduce((s, m) => s + wholeMachines(m.count), 0);
  const achieved = result.items.filter((b) => b.target > 0);
  const warningText = (w: Warning) => {
    switch (w.kind) {
      case 'unknown-item':
        return fill(t.warnUnknown, { item: w.itemId });
      case 'imported-intermediate':
        return fill(t.warnImported, { item: itemOf(data, w.itemId).name, rate: f.num(w.perMin) });
      case 'limit-exceeded':
        return fill(t.warnLimit, { item: itemOf(data, w.itemId).name, rate: f.num(w.perMin), limit: f.num(w.limit) });
      case 'no-producer':
        return fill(t.warnNoProducer, { item: itemOf(data, w.itemId).name });
      case 'unbounded':
        return t.warnUnbounded;
    }
  };

  return (
    <div className="space-y-4">
      {result.warnings.length > 0 && (
        <Card title={t.warnings} className="border-amber-700/50">
          <ul className="space-y-1 px-4 py-2 text-sm text-amber-200">
            {result.warnings.map((w) => (
              <li key={w.kind + ('itemId' in w ? w.itemId : '')} className="flex flex-wrap items-center gap-x-3">
                <span>⚠ {warningText(w)}</span>
                {w.kind === 'imported-intermediate' && (
                  <button type="button" className={linkBtn} onClick={() => toggleInput(w.itemId)}>
                    {t.markAsInput}
                  </button>
                )}
                {w.kind === 'limit-exceeded' && (
                  <button type="button" className={linkBtn} onClick={() => setLimit(w.itemId, undefined)}>
                    {t.raiseLimit}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {result.factor !== undefined && !result.warnings.some((w) => w.kind === 'unbounded') && (
        <Card title={`${t.maximized}: ${t.factor} × ${f.num(result.factor)}`} className="border-accent/40">
          <p className="px-4 pt-2 text-xs text-zinc-500">{fill(t.maximizedHint, { factor: f.num(result.factor) })}</p>
          <ul className="flex flex-wrap gap-x-6 gap-y-1 px-4 py-2 text-sm" aria-label={t.maximized}>
            {achieved.map((b) => (
              <li key={b.itemId} className="flex items-center gap-2">
                <ItemLink item={itemOf(data, b.itemId)} />
                <span className="font-semibold tabular-nums">
                  {f.num(b.target)} {t.perMinute}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {result.coreMining && <CoreMiningCard flows={result.coreMining} />}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
        <Stat label={t.buildings} value={f.num(totalBuilt)} />
        <Stat label={t.recipesUsed} value={f.num(result.runs.length)} />
        <Stat label={`${t.rawPerMin} ${t.perMinute}`} value={f.num(rawTotal)} />
        {logistics && <Stat label={t.miners} value={f.num(totalMiners)} />}
        {data.power && <Stat label={t.totalPower} value={f.power(totalPower)} />}
      </div>

      <div className="grid gap-4 xl:grid-cols-2 [&>*]:min-w-0">
        <Card title={t.buildings}>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={th}>{t.machineType}</th>
                <th className={`${th} text-right`}>{t.count}</th>
                {roundMachines && <th className={`${th} text-right`}>{t.utilization}</th>}
              </tr>
            </thead>
            <tbody>
              {machines.map((m) => (
                <tr key={m.id} className="border-t border-zinc-800/70">
                  <td className={td}>
                    <span className="flex items-center gap-2">
                      <MachineIcon gameId={data.machines.get(m.id)?.gameId} />
                      {m.name}
                    </span>
                  </td>
                  <td className={`${td} text-right tabular-nums`}>
                    <span className="font-medium">{f.num(m.built)}</span>
                    {!roundMachines && Math.abs(m.exact - m.built) > 1e-4 && (
                      <span className="ml-2 text-xs text-zinc-500">({f.num(m.exact)})</span>
                    )}
                  </td>
                  {roundMachines && (
                    <td className={`${td} text-right tabular-nums text-zinc-400`}>{formatUtilization(m.exact, m.built, f.lang)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card title={t.resourcesNeeded} className="xl:order-first xl:col-span-2">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={th}>{t.item}</th>
                  <th className={`${th} text-right`}>{t.perMinute}</th>
                  <th className={th}>{t.source}</th>
                  <th className={`${th} text-right`}>{t.limit}</th>
                  {logistics && <th className={th}>{t.miners}</th>}
                </tr>
              </thead>
              <tbody>
                {imported.map((b) => {
                  const item = itemOf(data, b.itemId);
                  const isInput = inputs.includes(b.itemId);
                  return (
                    <tr key={b.itemId} className="group border-t border-zinc-800/70">
                      <td className={td}>
                        <ItemLink item={item} />
                      </td>
                      <td className={`${td} text-right tabular-nums`}>
                        {f.num(b.imported)}
                        <CarrierCount count={carriers(b.imported, item.isFluid)?.count} unit={carrierUnit(t, item.isFluid, carriers(b.imported, item.isFluid)?.count ?? 0)} />
                      </td>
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
                      <td className={`${td} text-right`}>
                        <LimitInput
                          label={`${t.limitFor} ${item.name}`}
                          placeholder={t.limitPlaceholder}
                          value={limits?.[b.itemId]}
                          onChange={(v) => setLimit(b.itemId, v)}
                        />
                      </td>
                      {logistics && (
                        <td className={td}>
                          <MinerCell itemId={b.itemId} itemName={item.name} mined={mining.get(b.itemId)} onChange={setMiner} />
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!logistics && <p className="border-t border-zinc-800/70 px-4 py-2 text-xs text-zinc-500">{t.logisticsMissing}</p>}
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
                        <ItemLink item={item} />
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

const unusedBalance = (itemId: string): ItemBalance => ({ itemId, produced: 0, consumed: 0, imported: 0, surplus: 0, target: 0 });

/** Fracking liquid the ore vein miners need and the fracking towers to pump it, per tower count. */
function CoreMiningCard({ flows }: { flows: { itemId: string; perMin: number }[] }) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const towers = data.logistics?.frackingTowers ?? [];
  return (
    <Card title={t.coreMining}>
      <ul className="space-y-2 px-4 py-2 text-sm">
        {flows.map((flow) => {
          const tower = towers.find((x) => !x.element || x.element === flow.itemId) ?? towers[0];
          const best = tower?.configurations.at(-1);
          const count = best ? flow.perMin / best.perMin : undefined;
          return (
            <li key={flow.itemId} className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="flex items-center gap-2">
                <ItemLink item={itemOf(data, flow.itemId)} />
                <span className="font-semibold tabular-nums">{f.num(flow.perMin)} {t.perMinute}</span>
              </span>
              {tower && best && count !== undefined && (
                <span className="text-zinc-400">
                  {fill(t.frackingTowers, {
                    count: f.machines(count),
                    name: tower.name,
                    towers: best.towers,
                    power: f.power(wholeMachines(count) * best.powerKW),
                  })}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="px-4 pb-2 text-xs text-zinc-500">{t.coreMiningHint}</p>
    </Card>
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

function CarrierCount({ count, unit }: { count?: number; unit: string }) {
  const f = useFormat();
  if (count === undefined) return null;
  return (
    <div className="text-xs text-zinc-500">
      {f.num(count)} {unit}
    </div>
  );
}

interface MinerCellProps {
  itemId: string;
  itemName: string;
  mined?: MinerCount;
  onChange(itemId: string, minerId: string): void;
}

function MinerCell({ itemId, itemName, mined, onChange }: MinerCellProps) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  if (!mined) return <span className="text-zinc-600">–</span>;
  const options = minersOf(data.logistics!, itemId);
  return (
    <div className="flex items-center gap-2 whitespace-nowrap">
      <span className="font-medium tabular-nums">{f.machines(mined.count)}</span>
      {options.length > 1 ? (
        <select
          aria-label={`${t.minerFor} ${itemName}`}
          className="max-w-40 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-xs"
          value={mined.miner.id}
          onChange={(e) => onChange(itemId, e.target.value)}
        >
          {options.map((m) => (
            <option key={m.id} value={m.id}>
              {m.unverified ? `${m.name} (${t.unverified})` : m.name}
            </option>
          ))}
        </select>
      ) : (
        <span className="text-xs text-zinc-400">{mined.miner.name}</span>
      )}
      {mined.miner.unverified && (
        <span title={t.unverifiedHint}>
          <Badge tone="amber">{t.unverified}</Badge>
        </span>
      )}
    </div>
  );
}
