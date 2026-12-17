import { memo } from 'react';
import { isHandMachine, machinesForRecipe, runPowerKW, wholeMachines } from '../../core/machines';
import type { RecipeRun, SolveResult } from '../../core/solver';
import { fill, useT } from '../../i18n';
import { useStore } from '../../state/store';
import { AssemblyLineCard } from '../components/AssemblyLineCard';
import { FlowList } from '../components/FlowList';
import { ItemIcon } from '../components/ItemIcon';
import { ItemLink } from '../components/ItemLink';
import { MachineIcon } from '../components/MachineIcon';
import { MinerCell } from '../components/MinerCell';
import { PlanStats } from '../components/PlanStats';
import { useMining } from '../mining';
import { Card } from '../components/Section';
import { itemOf, useData } from '../context';
import { formatUtilization, useFormat } from '../format';

const th = 'px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-zinc-500';

export function ProductionTab({ result }: { result: SolveResult }) {
  const t = useT();
  const hasPower = !!useData().power;
  return (
    <div className="space-y-4">
      <PlanStats result={result} />
      <AssemblyLines result={result} />
      <MiningCard result={result} />
      <Card>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-zinc-800">
            <tr>
              <th className={th}>{t.recipe}</th>
              <th className={th}>{t.machine}</th>
              <th className={`${th} text-right`}>{t.machineCount}</th>
              {hasPower && <th className={`${th} text-right`}>{t.power}</th>}
              <th className={th}>{t.ingredients}</th>
              <th className={th}>{t.products}</th>
            </tr>
          </thead>
          <tbody>
            {result.runs.map((run) => (
              <RunRow key={run.recipeId} run={run} />
            ))}
          </tbody>
        </table>
      </div>
      </Card>
    </div>
  );
}

/** One card per robot that runs on an assembly line: lines, producer order, feed, power, parts mode. */
function AssemblyLines({ result }: { result: SolveResult }) {
  const lines = useData().assemblyLines;
  if (!lines) return null;
  return result.runs.map((run) => {
    const line = lines.get(run.recipeId);
    return line ? <AssemblyLineCard key={run.recipeId} run={run} line={line} /> : null;
  });
}

/** Miners per raw item, so the mining side of the plan is visible next to the machines. */
function MiningCard({ result }: { result: SolveResult }) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const setMiner = useStore((s) => s.setMiner);
  const mining = useMining(result);
  if (!data.logistics) return null;
  if (mining.length === 0) return null;
  const count = (pump: boolean) =>
    mining.reduce((s, m) => s + (!!m.mined.miner.pump === pump ? wholeMachines(m.mined.count) : 0), 0);
  const miners = count(false);
  const pumps = count(true);
  const title = [
    t.mining,
    ...(miners > 0 || pumps === 0 ? [`${f.num(miners)} ${t.miners}`] : []),
    ...(pumps > 0 ? [`${f.num(pumps)} ${t.pumps}`] : []),
  ].join(' · ');
  return (
    <Card title={title}>
      <table className="w-full text-sm">
        <tbody>
          {mining.map((m) => {
            const item = itemOf(data, m.itemId);
            return (
              <tr key={m.itemId} className="border-t border-zinc-800/70 first:border-t-0">
                <td className="px-3 py-1.5">
                  <ItemLink item={item} />
                </td>
                <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-zinc-300">
                  {f.num(m.perMin)} {t.perMinute}
                </td>
                <td className="px-3 py-1.5">
                  <MinerCell itemId={m.itemId} itemName={item.name} mined={m.mined} onChange={setMiner} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

const RunRow = memo(function RunRow({ run }: { run: RecipeRun }) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const setRecipeMachine = useStore((s) => s.setRecipeMachine);
  const showRecipesFor = useStore((s) => s.showRecipesFor);
  const roundMachines = useStore((s) => s.plan.roundMachines ?? false);
  const recipe = data.recipes.get(run.recipeId);
  if (!recipe) return null;
  const options = machinesForRecipe(data, recipe);
  const main = itemOf(data, recipe.outputs[0]?.itemId ?? recipe.id);
  const alternatives = recipe.outputs
    .map((o) => ({ item: itemOf(data, o.itemId), n: data.producers.get(o.itemId)?.length ?? 0 }))
    .filter((a) => a.n > 1);

  return (
    <tr className="border-t border-zinc-800/70 align-top first:border-t-0 hover:bg-zinc-800/20">
      <td className="px-3 py-2">
        <div className="flex items-center gap-2">
          <ItemIcon item={main} size="md" />
          <div className="min-w-0">
            <ItemLink item={main} className="font-medium">
              {recipe.name}
            </ItemLink>
            {alternatives.map((a) => (
              <button
                key={a.item.id}
                type="button"
                aria-label={`${t.showAlternatives} ${a.item.name}`}
                className="block text-xs text-accent hover:underline"
                onClick={() => showRecipesFor(a.item.name)}
              >
                {fill(t.alternatives, { n: a.n })}
                {alternatives.length > 1 || a.item.name !== recipe.name ? ` · ${a.item.name}` : ''} →
              </button>
            ))}
          </div>
        </div>
      </td>
      <td className="px-3 py-2">
        <div className="flex items-center gap-2">
          <MachineIcon gameId={data.machines.get(run.machineId)?.gameId} />
          {options.length > 1 ? (
            <select
              aria-label={`${t.machineFor} ${recipe.name}`}
              className="max-w-48 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1"
              value={run.machineId}
              onChange={(e) => setRecipeMachine(recipe.id, e.target.value)}
            >
              {options.map((m) => (
                <option key={m.id} value={m.id}>
                  {isHandMachine(m) ? t.handCrafting : `${m.name} (×${m.speed})`}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-zinc-300">{data.machines.get(run.machineId)?.name ?? run.machineId}</span>
          )}
        </div>
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
        {roundMachines ? <WholeMachines exact={run.machines} /> : <span className="text-base font-semibold">{f.machines(run.machines)}</span>}
      </td>
      {data.power && (
        <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-zinc-300">
          {f.power(runPowerKW(data, run, roundMachines))}
        </td>
      )}
      <td className="px-3 py-2">
        <FlowList flows={run.inputs} />
      </td>
      <td className="px-3 py-2">
        <FlowList flows={run.outputs} />
      </td>
    </tr>
  );
});

/** Rounded-up count as the main number, with the exact count and the utilization below. */
function WholeMachines({ exact }: { exact: number }) {
  const t = useT();
  const f = useFormat();
  const built = wholeMachines(exact);
  return (
    <>
      <div className="text-base font-semibold">{f.num(built)}</div>
      <div className="text-xs text-zinc-500" title={t.utilization}>
        {f.num(exact)} · {formatUtilization(exact, built, f.lang)}
      </div>
    </>
  );
}
