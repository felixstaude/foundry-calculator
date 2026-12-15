import { wholeMachines } from '../../core/machines';
import type { AssemblyLine } from '../../core/model';
import type { RecipeRun } from '../../core/solver';
import { kindOf, ofKind, partFactory, type PartDemand } from '../../state/factories';
import { fill, useT } from '../../i18n';
import { useStore } from '../../state/store';
import { itemOf, useData } from '../context';
import { formatUtilization, useFormat } from '../format';
import { Card } from './Section';
import { ItemIcon } from './ItemIcon';
import { ItemLink } from './ItemLink';
import { MachineIcon } from './MachineIcon';

const th = 'px-3 py-1.5 text-left text-xs font-medium uppercase tracking-wide text-zinc-500';

/** Robot parts the line consumes (solid inputs), at the rate this plan needs them. */
export function partDemands(run: RecipeRun, isFluid: (id: string) => boolean, name: (id: string) => string): PartDemand[] {
  return run.inputs.filter((i) => !isFluid(i.itemId) && i.perMin > 0).map((i) => ({ itemId: i.itemId, perMin: i.perMin, name: name(i.itemId) }));
}

/**
 * How to build the lines for one robot: line count, the producer order with feed rates, power and paint,
 * and whether the parts are made here or in their own factories.
 */
export function AssemblyLineCard({ run, line }: { run: RecipeRun; line: AssemblyLine }) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const inputs = useStore((s) => s.plan.inputs);
  const factories = useStore((s) => s.factories);
  const activeId = useStore((s) => s.activeId);
  const splitParts = useStore((s) => s.splitParts);
  const mergeParts = useStore((s) => s.mergeParts);

  const robot = itemOf(data, line.itemId);
  const lines = wholeMachines(run.machines);
  const perLine = lines > 0 ? run.craftsPerMin / lines : 0;
  const parts = partDemands(run, (id) => itemOf(data, id).isFluid, (id) => itemOf(data, id).name);
  const split = parts.length > 0 && parts.every((p) => inputs.includes(p.itemId));
  const others = ofKind(factories, kindOf(factories.find((x) => x.id === activeId))).filter((x) => x.id !== activeId);
  const outdated =
    split &&
    parts.some((p) => {
      const rate = partFactory(others, p.itemId)?.plan.targets[0];
      return !rate || (rate.unit ?? 'perMin') !== 'perMin' || Math.abs(rate.rate - p.perMin) > 1e-6 * Math.max(1, p.perMin);
    });
  const paint = run.inputs.filter((i) => line.fullPaint.some((p) => p.itemId === i.itemId));
  const starter = line.starterItemId ? itemOf(data, line.starterItemId) : undefined;

  const modeButton = (active: boolean, label: string, onClick: () => void) => (
    <button
      type="button"
      aria-pressed={active}
      className={`rounded border px-2 py-1 text-xs ${active ? 'border-amber-500 bg-amber-500/10 text-amber-300' : 'border-zinc-700 text-zinc-300 hover:border-zinc-500'}`}
      onClick={onClick}
    >
      {label}
    </button>
  );

  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          <ItemIcon item={robot} size="md" />
          {fill(t.alTitle, { type: line.typeName, robot: robot.name })}
          <span className="text-zinc-400">· {lines === 1 ? t.alLine : fill(t.alLines, { count: f.num(lines) })}</span>
          <span className="text-xs font-normal text-zinc-500">({formatUtilization(run.machines, lines, f.lang)})</span>
        </span>
      }
    >
      <div className="space-y-3 px-4 py-3 text-sm">
        <p className="text-zinc-300">
          {fill(t.alSummary, { rate: f.num(run.craftsPerMin), perLine: f.num(line.perLine), rail: f.num(line.railMax ?? line.perLine) })}
        </p>
        <p className="text-xs text-zinc-500">
          {fill(t.alPowerHint, { kj: f.num(line.energyKJ) })} {t.alUnverified}
        </p>

        {parts.length > 0 && (
          <div>
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{t.alPartsMode}</span>
              {modeButton(!split, t.alPartsHere, () => split && mergeParts(parts.map((p) => p.itemId)))}
              {modeButton(split, t.alPartsSplit, () => !split && splitParts(parts))}
              {outdated && (
                <button type="button" className="text-xs text-accent hover:underline" onClick={() => splitParts(parts)}>
                  {t.alPartsUpdate}
                </button>
              )}
            </div>
            <p className="text-xs text-zinc-500">
              {split ? t.alPartsSplitHint : t.alPartsHereHint}
              {outdated && <span className="ml-1 text-amber-300">{t.alPartsOutdated}</span>}
            </p>
          </div>
        )}

        {starter && (
          <p className="flex items-center gap-2 text-zinc-300">
            <MachineIcon gameId="_base_al_start" />
            <span>
              {fill(t.alStart, { item: starter.name })} · {f.num(perLine)} {t.perMinute} {t.alPerLine}
            </span>
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-zinc-800">
              <tr>
                <th className={th}>{t.alStep}</th>
                <th className={th}>{t.alStepAction}</th>
                <th className={th}>{t.alFeed}</th>
                <th className={`${th} text-right`}>{t.alEnergy}</th>
              </tr>
            </thead>
            <tbody>
              {line.steps.map((step, i) => (
                <tr key={step.id} className="border-t border-zinc-800/70 first:border-t-0">
                  <td className="px-3 py-1 tabular-nums text-zinc-500">{i + 1}</td>
                  <td className={`px-3 py-1 ${step.parent ? 'pl-7 text-zinc-400' : ''}`}>{step.name}</td>
                  <td className="px-3 py-1">
                    {step.items.map((it) => {
                      const item = itemOf(data, it.itemId);
                      return (
                        <span key={it.itemId} className="mr-3 inline-flex items-center gap-1 whitespace-nowrap">
                          <ItemLink item={item} className="gap-1 text-zinc-400" />
                          <span className="tabular-nums">
                            {f.num(it.amount * perLine)} {t.perMinute}
                          </span>
                        </span>
                      );
                    })}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1 text-right tabular-nums text-zinc-400">{f.num(step.kJ)} kJ</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="space-y-1 text-xs text-zinc-400">
          <li>
            {paint.length
              ? paint
                  .map((p) => fill(t.alPainterPaint, { liters: f.num(p.perMin / Math.max(run.craftsPerMin, 1e-9)), paint: itemOf(data, p.itemId).name }))
                  .join(' · ')
              : t.alPainter}{' '}
            ({f.num(line.painterKJ)} kJ)
          </li>
          {line.endCapacity && perLine > 0 && (
            <li>{fill(t.alEnd, { count: f.num(line.endCapacity), time: `${f.num(line.endCapacity / perLine)} min` })}</li>
          )}
        </ul>
      </div>
    </Card>
  );
}
