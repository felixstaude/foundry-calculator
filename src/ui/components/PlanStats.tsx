import { runPowerKW, wholeMachines } from '../../core/machines';
import type { SolveResult } from '../../core/solver';
import { fill, useT } from '../../i18n';
import { useStore } from '../../state/store';
import { itemOf, useData } from '../context';
import { useFormat } from '../format';
import { useMining } from '../mining';

/** Totals of a plan: buildings, miners, pumps (liquid intakes, counted apart from miners), raw input and power use of machines plus miners. `exact` ignores rounding. */
export function usePlanTotals(result: SolveResult | undefined, exact = false) {
  const data = useData();
  const roundMachines = useStore((s) => !exact && (s.plan.roundMachines ?? false));
  const mining = useMining(result);
  if (!result) return { buildings: 0, miners: 0, pumps: 0, machinePower: 0, minerPower: 0, power: 0, raw: 0, recipes: 0 };
  const buildings = result.runs.reduce((s, r) => s + wholeMachines(r.machines), 0);
  const miners = mining.reduce((s, m) => s + (m.mined.miner.pump ? 0 : wholeMachines(m.mined.count)), 0);
  const pumps = mining.reduce((s, m) => s + (m.mined.miner.pump ? wholeMachines(m.mined.count) : 0), 0);
  // Same counting as the tables: exact machines, or whole ones when rounding is on.
  const machinePower = result.runs.reduce((s, r) => s + runPowerKW(data, r, roundMachines), 0);
  const minerPower = mining.reduce(
    (s, m) => s + (data.logistics?.power[m.mined.miner.id] ?? 0) * (roundMachines ? wholeMachines(m.mined.count) : m.mined.count),
    0,
  );
  const raw = result.items.reduce((s, b) => s + (b.imported > 0 && itemOf(data, b.itemId).isRaw ? b.imported : 0), 0);
  return { buildings, miners, pumps, machinePower, minerPower, power: machinePower + minerPower, raw, recipes: result.runs.length };
}

/** Summary tiles shown above the overview and the production table. */
export function PlanStats({ result }: { result: SolveResult }) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const totals = usePlanTotals(result);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
        <Stat label={t.buildings} value={f.num(totals.buildings)} />
        <Stat label={t.recipesUsed} value={f.num(totals.recipes)} />
        <Stat label={`${t.rawPerMin} ${t.perMinute}`} value={f.num(totals.raw)} />
        {data.logistics && <Stat label={t.miners} value={f.num(totals.miners)} />}
        {data.logistics && totals.pumps > 0 && <Stat label={t.pumps} value={f.num(totals.pumps)} />}
        {data.power && (
          <Stat
            label={t.totalPower}
            value={f.power(totals.power)}
            hint={totals.minerPower > 0 ? fill(t.powerSplit, { machines: f.power(totals.machinePower), miners: f.power(totals.minerPower) }) : undefined}
          />
        )}
      </div>
      {!data.logistics && <p className="text-xs text-zinc-500">{t.noMinerData}</p>}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-4 py-3">
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-zinc-500">{hint}</div>}
    </div>
  );
}
