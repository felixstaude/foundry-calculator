import type { PlanMode } from '../../core/plan';
import { useT } from '../../i18n';
import { useStore } from '../../state/store';
import { Section } from '../components/Section';

/** Exact vs. maximize mode and the whole-machines display option. */
export function PlanningPanel() {
  const t = useT();
  const mode = useStore((s) => s.plan.mode ?? 'exact');
  const roundMachines = useStore((s) => s.plan.roundMachines ?? false);
  const updatePlan = useStore((s) => s.updatePlan);
  const setMode = (m: PlanMode) => updatePlan((p) => ({ ...p, mode: m }));

  const modes: { id: PlanMode; label: string }[] = [
    { id: 'exact', label: t.modeExact },
    { id: 'maximize', label: t.modeMaximize },
  ];

  return (
    <Section title={t.planning}>
      <div role="radiogroup" aria-label={t.modeLabel} className="grid grid-cols-2 rounded-md border border-zinc-700 p-0.5 text-sm">
        {modes.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={mode === id}
            className={`rounded px-2 py-1 ${mode === id ? 'bg-zinc-700 text-zinc-50' : 'text-zinc-400 hover:text-zinc-200'}`}
            onClick={() => setMode(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-zinc-500">{mode === 'maximize' ? t.modeMaximizeHint : t.modeExactHint}</p>
      <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm text-zinc-300">
        <input
          type="checkbox"
          className="mt-0.5 accent-amber-500"
          checked={roundMachines}
          onChange={(e) => updatePlan((p) => ({ ...p, roundMachines: e.target.checked }))}
        />
        <span>
          {t.roundMachines}
          <span className="block text-xs text-zinc-500">{t.roundMachinesHint}</span>
        </span>
      </label>
    </Section>
  );
}
