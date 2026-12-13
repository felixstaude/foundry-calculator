import { useMemo } from 'react';
import { POWER_ITEM } from '../../core/model';
import { findGenerator, powerPlan } from '../../core/power';
import { useT } from '../../i18n';
import { usePlanSolve } from '../../state/game';
import { POWER_UNIT_KW, useStore, type PowerUnit } from '../../state/store';
import { FlowList } from '../components/FlowList';
import { Card } from '../components/Section';
import { useData } from '../context';
import { parseNumber, useFormat } from '../format';
import { ProductionTab } from './ProductionTab';

const field = 'rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-sm text-zinc-100';
const label = 'flex flex-col gap-1 text-xs text-zinc-400';

/** Separate power calculator: a power output and a plant type in, plants, fuel and supply chain out. */
export function PowerTab() {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const calc = useStore((s) => s.powerCalc);
  const setCalc = useStore((s) => s.setPowerCalc);
  const base = useStore((s) => s.plan);
  const generator = findGenerator(data, calc.source);
  const kW = calc.value * POWER_UNIT_KW[calc.unit];
  const plan = useMemo(
    () => powerPlan(data, base, { kW, source: generator?.id, supply: calc.supply }),
    [data, base, kW, generator?.id, calc.supply],
  );
  const solve = usePlanSolve(data, plan);

  if (!data.generators?.length) return <p className="text-sm text-zinc-400">{t.powerNoData}</p>;

  const result = solve.result?.status === 'optimal' ? solve.result : undefined;
  const plants = result?.runs.filter((r) => r.outputs.some((o) => o.itemId === POWER_ITEM)) ?? [];
  const raw = result?.items.filter((i) => i.imported > 1e-9).map((i) => ({ itemId: i.itemId, perMin: i.imported })) ?? [];
  const isSolar = generator && !generator.supplies.length && !generator.inputItem;

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end gap-4 p-4">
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
          {t.powerHint} {isSolar && t.powerSolarNote}
        </p>
      </Card>

      {(solve.error || solve.result?.status === 'failed') && (
        <p role="alert" className="rounded border border-red-800 bg-red-950/40 p-3 text-sm text-red-300">
          {t.powerFailed} {solve.error ?? solve.result?.message}
        </p>
      )}
      {result && (
        <>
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
