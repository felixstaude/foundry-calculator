import { useMemo } from 'react';
import { defaultMachineForTag } from '../../core/machines';
import { HAND_TAG } from '../../core/model';
import { useT } from '../../i18n';
import { useStore } from '../../state/store';
import { Section } from '../components/Section';
import { useData } from '../context';

export function MachinesPanel() {
  const t = useT();
  const data = useData();
  const plan = useStore((s) => s.plan);
  const setTagMachine = useStore((s) => s.setTagMachine);
  const setAllowHandCrafting = useStore((s) => s.setAllowHandCrafting);

  const tags = useMemo(
    () =>
      [...data.machinesByTag]
        .filter(([tag, list]) => tag !== HAND_TAG && list.length > 1)
        .map(([tag, list]) => ({ tag, list, name: data.tagNames.get(tag) ?? tag }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [data],
  );

  return (
    <Section title={t.machines}>
      {tags.length === 0 && <p className="mb-2 text-xs text-zinc-500">{t.noMachineChoices}</p>}
      <div className="space-y-1.5">
        {tags.map(({ tag, list, name }) => (
          <label key={tag} className="flex items-center justify-between gap-2 text-sm">
            <span className="truncate text-zinc-300">{name}</span>
            <select
              aria-label={`${t.machineTier} ${name}`}
              className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-sm"
              value={defaultMachineForTag(data, plan, tag)?.id}
              onChange={(e) => setTagMachine(tag, e.target.value)}
            >
              {list.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} (×{m.speed})
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-zinc-300">
        <input
          type="checkbox"
          className="accent-amber-500"
          checked={plan.allowHandCrafting}
          onChange={(e) => setAllowHandCrafting(e.target.checked)}
        />
        {t.allowHandCrafting}
      </label>
    </Section>
  );
}
