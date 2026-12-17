import { useMemo } from 'react';
import { isMachineLocked, planLock } from '../../core/gameProgress';
import { selectedBelt, selectedPipe } from '../../core/logistics';
import { defaultMachineForTag } from '../../core/machines';
import { HAND_TAG, type Carrier } from '../../core/model';
import { useT } from '../../i18n';
import { useStore } from '../../state/store';
import { Section } from '../components/Section';
import { SettingsScopeSwitch } from '../components/SettingsScope';
import { useData } from '../context';
import { useFormat } from '../format';

export function MachinesPanel() {
  const t = useT();
  const data = useData();
  const plan = useStore((s) => s.plan);
  const game = useStore((s) => s.game);
  const lock = planLock(data, plan);
  const fromGame = !!plan.game;
  const setTagMachine = useStore((s) => s.setTagMachine);
  const setAllowHandCrafting = useStore((s) => s.setAllowHandCrafting);
  const setBelt = useStore((s) => s.setBelt);
  const setPipe = useStore((s) => s.setPipe);
  const updatePlan = useStore((s) => s.updatePlan);
  const setResearch = (key: 'pumpjack' | 'mining', level: number) =>
    updatePlan((p) => ({ ...p, research: { ...p.research, [key]: level } }));
  const logistics = data.logistics;
  const hasCoreMining = !!logistics?.miners.some((m) => m.coreMiningFluid?.length);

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
      <SettingsScopeSwitch className="mb-2.5" />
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
                <option key={m.id} value={m.id} disabled={isMachineLocked(lock, m)}>
                  {isMachineLocked(lock, m) ? '🔒 ' : ''}
                  {m.name} (×{m.speed})
                </option>
              ))}
            </select>
          </label>
        ))}
        {logistics && (
          <>
            <CarrierSelect label={t.beltTier} list={logistics.belts} value={selectedBelt(logistics, plan)} onChange={setBelt} />
            <CarrierSelect label={t.pipeTier} list={logistics.pipes} value={selectedPipe(logistics, plan)} onChange={setPipe} />
          </>
        )}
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
      <h3 className="mt-4 mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">{t.research}</h3>
      {game && (
        <label className="mb-2 flex cursor-pointer items-start gap-2 text-sm text-zinc-300">
          <input
            type="checkbox"
            className="mt-0.5 accent-amber-500"
            checked={!plan.ignoreGame}
            onChange={(e) => updatePlan((p) => ({ ...p, ignoreGame: e.target.checked ? undefined : true }))}
          />
          <span>
            {t.followGame}
            <span className="block text-xs text-zinc-500">{t.followGameHint}</span>
          </span>
        </label>
      )}
      <div className="space-y-1.5">
        <LevelInput
          label={data.researchNames?.get('_base_pumpjack_efficiency') ?? t.pumpjackEfficiency}
          value={plan.research?.pumpjack ?? 0}
          onChange={(v) => setResearch('pumpjack', v)}
          fromGame={fromGame}
        />
        {hasCoreMining && plan.coreMining && (
          <LevelInput
            label={data.researchNames?.get('_base_mining_efficiency') ?? t.miningEfficiency}
            value={plan.research?.mining ?? 0}
            onChange={(v) => setResearch('mining', v)}
            fromGame={fromGame}
            effect={(level) => `−${Math.round((1 - 1 / (1 + 0.1 * level)) * 100)} %`}
          />
        )}
      </div>
      {hasCoreMining && (
        <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm text-zinc-300">
          <input
            type="checkbox"
            className="mt-0.5 accent-amber-500"
            checked={plan.coreMining ?? false}
            onChange={(e) => updatePlan((p) => ({ ...p, coreMining: e.target.checked }))}
          />
          <span>
            {t.coreMining}
            <span className="block text-xs text-zinc-500">{t.coreMiningToggleHint}</span>
          </span>
        </label>
      )}
      <p className="mt-1 text-xs text-zinc-500">{t.researchHint}</p>
    </Section>
  );
}

function CarrierSelect(props: { label: string; list: Carrier[]; value?: Carrier; onChange(id: string): void }) {
  const { label, list, value, onChange } = props;
  const f = useFormat();
  if (list.length === 0) return null;
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span className="truncate text-zinc-300">{label}</span>
      <select
        aria-label={label}
        className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-sm"
        value={value?.id}
        onChange={(e) => onChange(e.target.value)}
      >
        {list.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} ({f.num(c.perMin)}/min)
          </option>
        ))}
      </select>
    </label>
  );
}

function LevelInput(props: { label: string; value: number; onChange(level: number): void; effect?(level: number): string; fromGame?: boolean }) {
  const t = useT();
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span className="truncate text-zinc-300">{props.label}</span>
      <span className="flex items-center gap-1.5 text-xs text-zinc-500">
        {t.level}
        <input
          type="number"
          min={0}
          step={1}
          aria-label={props.label}
          className="w-14 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-right text-sm text-zinc-100 disabled:opacity-60"
          title={props.fromGame ? t.fromGame : undefined}
          disabled={props.fromGame}
          value={props.value}
          onChange={(e) => props.onChange(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
        />
        <span className="w-12 text-right tabular-nums">{props.effect ? props.effect(props.value) : `+${props.value * 10} %`}</span>
      </span>
    </label>
  );
}
