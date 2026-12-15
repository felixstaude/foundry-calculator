import { useEffect, useMemo, useState } from 'react';
import type { SolveResult } from '../../core/solver';
import { usePlanTotals } from '../components/PlanStats';
import { POWER_ITEM } from '../../core/model';
import { findGenerator, powerPlan } from '../../core/power';
import { panelProfile, solarNight } from '../../core/solar';
import { fill, useT } from '../../i18n';
import { usePlanSolve } from '../../state/game';
import { POWER_UNIT_KW, useStore, type PowerUnit } from '../../state/store';
import { FlowList } from '../components/FlowList';
import { Card } from '../components/Section';
import { useData } from '../context';
import { parseNumber, useFormat } from '../format';
import { ProductionTab } from './ProductionTab';

/** Above this the plant type cannot really power itself; cap to keep the numbers finite. */
const MAX_OWN_SHARE = 0.9;
const roundKW = (kW: number) => Math.round(kW * 1000) / 1000;

const field = 'rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-100';
const label = 'flex flex-col gap-1 text-xs text-zinc-400';

/** Separate power calculator: a power output and a plant type in, plants, fuel and supply chain out. */
export function PowerTab({ factory }: { factory?: SolveResult }) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const calc = useStore((s) => s.powerCalc);
  const setCalc = useStore((s) => s.setPowerCalc);
  const base = useStore((s) => s.plan);
  const generator = findGenerator(data, calc.source);
  const factoryKW = usePlanTotals(factory).power;
  const auto = (calc.auto ?? true) && factoryKW > 0;
  const demandKW = auto ? factoryKW : calc.value * POWER_UNIT_KW[calc.unit];
  // Share of the produced power that the plants' own supply chain uses (pumps, miners, crushers …).
  // The chain scales linearly with the output, so one solve gives the share and the gross output follows.
  const [ownShare, setOwnShare] = useState(0);
  // Solar around the clock: more panels, whose surplus by day charges the batteries for the night.
  const storage = generator?.solar ? data.solarStorage : undefined;
  const battery = storage && (storage.batteries.find((b) => b.id === calc.battery) ?? storage.batteries[0]);
  const night =
    generator && storage && battery && (calc.night ?? true)
      ? solarNight(demandKW, panelProfile(storage, generator.id, generator.outputKW), battery.capacityKJ, storage)
      : undefined;
  // The plan counts panels at their full output, so ask for that many panels' worth.
  const kW = roundKW((night && generator ? night.panels * generator.outputKW : demandKW) / (1 - ownShare));
  const plan = useMemo(
    () => powerPlan(data, base, { kW, source: generator?.id, supply: calc.supply }),
    [data, base, kW, generator?.id, calc.supply],
  );
  const solve = usePlanSolve(data, plan);
  const solved = solve.result?.status === 'optimal' ? solve.result : undefined;
  const chainKW = usePlanTotals(solved, true).power;
  const solvedKW = solved?.items.find((i) => i.itemId === POWER_ITEM)?.produced ?? 0;
  const share = solvedKW > 0 ? Math.min(chainKW / solvedKW, MAX_OWN_SHARE) : 0;
  useEffect(() => {
    if (solved && Math.abs(share - ownShare) > 1e-6) setOwnShare(share);
  }, [solved, share, ownShare]);

  if (!data.generators?.length) return <p className="text-sm text-zinc-400">{t.powerNoData}</p>;

  const result = solve.result?.status === 'optimal' ? solve.result : undefined;
  const plants = result?.runs.filter((r) => r.outputs.some((o) => o.itemId === POWER_ITEM)) ?? [];
  const raw =
    result?.items.filter((i) => i.imported > 1e-9).map((i) => ({ itemId: i.itemId, perMin: i.imported })) ?? [];

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end gap-4 p-4">
          {factoryKW > 0 && (
            <label className="flex items-center gap-2 self-center text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={auto}
                onChange={(e) => setCalc((c) => ({ ...c, auto: e.target.checked }))}
              />
              {t.powerFromFactory}
            </label>
          )}
          {auto ? (
            <div className={label}>
              {t.powerAmount}
              <span className="py-1 text-sm tabular-nums text-zinc-100" data-testid="power-demand">
                {f.power(factoryKW)}
              </span>
            </div>
          ) : (
            <label className={label}>
              {t.powerAmount}
              <span className="flex gap-1">
                <input
                  className={`${field} w-28 tabular-nums`}
                  inputMode="decimal"
                  aria-label={t.powerAmount}
                  defaultValue={String(calc.value)}
                  onChange={(e) => {
                    const v = parseNumber(e.target.value);
                    if (v !== undefined && v >= 0) setCalc((c) => ({ ...c, value: v }));
                  }}
                />
                <select
                  className={field}
                  aria-label={t.powerUnit}
                  value={calc.unit}
                  onChange={(e) => setCalc((c) => ({ ...c, unit: e.target.value as PowerUnit }))}
                >
                  {(Object.keys(POWER_UNIT_KW) as PowerUnit[]).map((u) => (
                    <option key={u}>{u}</option>
                  ))}
                </select>
              </span>
            </label>
          )}
          <label className={label}>
            {t.powerPlant}
            <select
              className={field}
              value={generator?.id}
              onChange={(e) => setCalc((c) => ({ ...c, source: e.target.value, supply: undefined }))}
            >
              {data.generators.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({f.power(g.outputKW)})
                </option>
              ))}
            </select>
          </label>
          {storage && (
            <label className="flex items-center gap-2 self-center text-sm text-zinc-300">
              <input
                type="checkbox"
                checked={calc.night ?? true}
                onChange={(e) => setCalc((c) => ({ ...c, night: e.target.checked }))}
              />
              {t.powerSolarNight}
            </label>
          )}
          {night && storage && storage.batteries.length > 1 && (
            <label className={label}>
              {t.powerBattery}
              <select
                className={field}
                value={battery?.id}
                onChange={(e) => setCalc((c) => ({ ...c, battery: e.target.value }))}
              >
                {storage.batteries.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({f.energy(b.capacityKJ)})
                  </option>
                ))}
              </select>
            </label>
          )}
          {generator && generator.supplies.length > 1 && (
            <label className={label}>
              {t.powerSupply}
              <select
                className={field}
                value={calc.supply ?? ''}
                onChange={(e) => setCalc((c) => ({ ...c, supply: e.target.value || undefined }))}
              >
                <option value="">{t.powerSupplyAuto}</option>
                {generator.supplies.map((s) => (
                  <option key={s.recipeId} value={s.recipeId}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <p className="px-4 pb-3 text-xs text-zinc-500">
          {t.powerHint} {generator?.solar && !night && t.powerSolarNote}
        </p>
        {result && ownShare > 0 && (
          <p className="px-4 pb-3 text-sm text-zinc-300" data-testid="power-breakdown">
            {fill(t.powerBreakdown, {
              demand: f.power(demandKW),
              own: f.power(kW - demandKW),
              total: f.power(kW),
            })}
          </p>
        )}
      </Card>

      {(solve.error || solve.result?.status === 'failed') && (
        <p role="alert" className="rounded border border-red-800 bg-red-950/40 p-3 text-sm text-red-300">
          {t.powerFailed} {solve.error ?? solve.result?.message}
        </p>
      )}
      {result && (
        <>
          {night && storage && battery && (
            <Card title={t.powerStorage}>
              <div className="space-y-2 p-4 text-sm" data-testid="solar-storage">
                <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
                  <dt className="text-zinc-400">{t.powerSolarPanels}</dt>
                  <dd className="tabular-nums text-zinc-100">
                    {f.machines(plants.reduce((sum, r) => sum + r.machines, 0))} × {generator?.name}
                  </dd>
                  <dt className="text-zinc-400">{t.powerSolarBatteries}</dt>
                  <dd className="tabular-nums text-zinc-100">
                    {f.machines(night.batteries)} × {battery.name}
                  </dd>
                  <dt className="text-zinc-400">{t.powerSolarRatio}</dt>
                  <dd className="tabular-nums text-zinc-100">
                    {fill(t.powerSolarRatioValue, { ratio: f.num(night.panelsPerBattery) })}
                  </dd>
                </dl>
                <p className="text-zinc-300">
                  {fill(t.powerSolarSplit, {
                    total: f.power(night.peakKW),
                    demand: f.power(demandKW),
                  })}
                </p>
                <p className="text-xs text-zinc-500">
                  {fill(t.powerSolarCycle, { day: f.num(storage.daySec), night: f.num(storage.nightSec) })}{' '}
                  {storage.source === 'wiki' && t.powerSolarWiki}
                </p>
              </div>
            </Card>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <Card title={t.powerPlants}>
              <ul className="space-y-1 p-4 text-sm">
                {plants.map((r) => (
                  <li key={r.recipeId} className="flex justify-between gap-4">
                    <span className="text-zinc-300">{data.recipes.get(r.recipeId)?.name ?? r.recipeId}</span>
                    <span className="tabular-nums text-zinc-100">{f.machines(r.machines)}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title={t.powerRaw}>
              <div className="p-4 text-sm">
                <FlowList flows={raw} />
              </div>
            </Card>
          </div>
          <h3 className="text-sm font-semibold text-zinc-200">{t.powerChain}</h3>
          <ProductionTab result={result} />
        </>
      )}
    </div>
  );
}
