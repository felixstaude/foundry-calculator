import { useMemo } from 'react';
import { useT } from '../../i18n';
import { useMode, useStore } from '../../state/store';
import { ItemIcon } from '../components/ItemIcon';
import { ItemLink } from '../components/ItemLink';
import { ItemName } from '../components/ItemName';
import { Card } from '../components/Section';
import { itemOf, useData } from '../context';
import { useFormat } from '../format';

const EXAMPLES = ['_base_science_pack_i', '_base_eic_ii', '_base_conveyor_i', '_base_robot_parts_i', '_base_xenoferrite_plates'];

export function EmptyState() {
  const t = useT();
  const data = useData();
  const addTarget = useStore((s) => s.addTarget);
  const mode = useMode();
  const examples = EXAMPLES.flatMap((id) => data.items.get(id) ?? []);
  if (mode === 'assembly') return <AssemblyEmptyState />;

  return (
    <div className="mx-auto mt-16 max-w-lg text-center">
      <h2 className="text-xl font-semibold">{t.emptyTitle}</h2>
      <p className="mt-2 text-sm text-zinc-400">{t.emptyHint}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {examples.map((item) => (
          <button
            key={item.id}
            type="button"
            className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm hover:border-accent"
            onClick={() => addTarget(item.id)}
          >
            <ItemName item={item} />
          </button>
        ))}
      </div>
    </div>
  );
}

const th = 'px-3 py-1.5 text-left text-xs font-medium uppercase tracking-wide text-zinc-500';

/** Assembly line mode without a target: every robot with its parts, rate per line and energy, one click to add. */
function AssemblyEmptyState() {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const updatePlan = useStore((s) => s.updatePlan);
  const lines = useMemo(
    () => [...(data.assemblyLines?.values() ?? [])].sort((a, b) => itemOf(data, a.itemId).name.localeCompare(itemOf(data, b.itemId).name)),
    [data],
  );
  const add = (itemId: string) =>
    updatePlan((p) => (p.targets.some((x) => x.itemId === itemId) ? p : { ...p, targets: [...p.targets, { itemId, rate: 1, unit: 'machines' }] }));

  return (
    <div className="mx-auto mt-8 max-w-4xl space-y-4">
      <div className="text-center">
        <h2 className="text-xl font-semibold">{t.emptyAssemblyTitle}</h2>
        <p className="mt-2 text-sm text-zinc-400">{t.emptyAssemblyHint}</p>
      </div>
      <Card title={t.alOverview}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-zinc-800">
              <tr>
                <th className={th}>{t.alPick}</th>
                <th className={th}>{t.alColParts}</th>
                <th className={`${th} text-right`}>{t.alColPerLine}</th>
                <th className={`${th} text-right`}>{t.alColEnergy}</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const robot = itemOf(data, l.itemId);
                return (
                  <tr key={l.recipeId} className="border-t border-zinc-800/70 first:border-t-0">
                    <td className="px-3 py-1.5">
                      <span className="flex items-center gap-2">
                        <ItemIcon item={robot} />
                        {robot.name}
                      </span>
                    </td>
                    <td className="px-3 py-1.5">
                      {data.recipes.get(l.recipeId)?.inputs.map((i) => (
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
                    <td className="px-3 py-1.5 text-right">
                      <button
                        type="button"
                        aria-label={`${t.alAdd}: ${robot.name}`}
                        className="whitespace-nowrap rounded border border-zinc-700 px-2 py-0.5 text-xs hover:border-accent"
                        onClick={() => add(l.itemId)}
                      >
                        {t.alAdd}
                      </button>
                    </td>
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
