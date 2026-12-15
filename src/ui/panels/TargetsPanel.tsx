import { useMemo } from 'react';
import type { Target, TargetUnit } from '../../core/plan';
import { targetProducer } from '../../core/targets';
import { fill, useT } from '../../i18n';
import { useMode, useStore } from '../../state/store';
import { useRobotIds } from '../assembly';
import { IconButton } from '../components/IconButton';
import { ItemLink } from '../components/ItemLink';
import { ItemPicker } from '../components/ItemPicker';
import { RateInput } from '../components/RateInput';
import { Section } from '../components/Section';
import { itemOf, useData } from '../context';
import { useFormat } from '../format';

export function TargetsPanel() {
  const t = useT();
  const data = useData();
  const f = useFormat();
  const plan = useStore((s) => s.plan);
  const targets = plan.targets;
  const addTarget = useStore((s) => s.addTarget);
  const setTarget = useStore((s) => s.setTarget);
  const removeTarget = useStore((s) => s.removeTarget);
  const mode = useMode();
  const robots = useRobotIds();
  // Assembly line mode offers only robots; crafting mode leaves them out.
  const exclude = useMemo(
    () => [...targets.map((x) => x.itemId), ...(mode === 'crafting' ? robots : [])],
    [targets, mode, robots],
  );
  const updatePlan = useStore((s) => s.updatePlan);
  const add = (itemId: string) =>
    mode === 'assembly'
      ? updatePlan((p) => (p.targets.some((x) => x.itemId === itemId) ? p : { ...p, targets: [...p.targets, { itemId, rate: 1, unit: 'machines' }] }))
      : addTarget(itemId);

  return (
    <Section title={t.targets}>
      {targets.length > 0 && (
        <ul className="mb-2 space-y-1">
          {targets.map((target, i) => {
            const item = itemOf(data, target.itemId);
            const machines = target.unit === 'machines';
            const producer = targetProducer(data, plan, target.itemId);
            return (
              <li key={target.itemId}>
                <div className="flex items-center gap-2">
                  <ItemLink item={item} className={`flex-1 text-sm ${data.items.has(item.id) ? '' : 'text-red-400'}`} />
                  <RateInput
                    label={`${machines ? t.machineCountLabel : t.rateLabel}: ${item.name}`}
                    value={target.rate}
                    onChange={(rate) => setTarget(i, { ...target, rate })}
                  />
                  <select
                    aria-label={`${t.targetUnit} ${item.name}`}
                    className="rounded border border-zinc-700 bg-zinc-900 px-1 py-1 text-xs text-zinc-300"
                    value={target.unit ?? 'perMin'}
                    onChange={(e) => setTarget(i, convertTarget(target, e.target.value as TargetUnit, producer?.perMachine))}
                  >
                    <option value="perMin">{t.unitPerMin}</option>
                    <option value="machines" disabled={!producer && !machines}>
                      {mode === 'assembly' ? t.alUnitLines : t.unitMachines}
                    </option>
                  </select>
                  <IconButton label={`${t.removeTarget}: ${item.name}`} onClick={() => removeTarget(i)}>
                    ✕
                  </IconButton>
                </div>
                {machines && (
                  <p className={`ml-7 text-xs ${producer ? 'text-zinc-500' : 'text-amber-400'}`}>
                    {producer
                      ? fill(t.targetAsRate, { rate: f.num(target.rate * producer.perMachine), machine: producer.machine.name })
                      : t.targetNoProducer}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <ItemPicker
        placeholder={mode === 'assembly' ? t.addRobot : t.addTarget}
        exclude={exclude}
        only={mode === 'assembly' ? robots : undefined}
        onPick={add}
      />
    </Section>
  );
}

/** Switches the unit and keeps the same per-minute rate when the recipe is known. */
function convertTarget(target: Target, unit: TargetUnit, perMachine: number | undefined): Target {
  const from = target.unit ?? 'perMin';
  if (from === unit) return target;
  const round = (n: number) => Math.round(n * 1e4) / 1e4;
  if (!perMachine) return { ...target, unit };
  const rate = unit === 'machines' ? target.rate / perMachine : target.rate * perMachine;
  return { ...target, unit, rate: round(rate) };
}
