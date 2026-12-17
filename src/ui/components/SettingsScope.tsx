import { useState } from 'react';
import { describeKey, type FlatValue } from '../../core/settings';
import { fill, useT } from '../../i18n';
import { useStore, type SettingsScope } from '../../state/store';
import { itemOf, useData } from '../context';

/** Where setting changes go: all factories (default) or only the active one. */
export function SettingsScopeSwitch({ className = '' }: { className?: string }) {
  const t = useT();
  const scope = useStore((s) => s.settingsScope);
  const setScope = useStore((s) => s.setSettingsScope);
  const options: [SettingsScope, string][] = [
    ['all', t.scopeAll],
    ['factory', t.scopeFactory],
  ];
  return (
    <div className={className}>
      <div role="radiogroup" aria-label={t.settingsScope} title={t.scopeHint} className="flex items-center gap-2 text-xs">
        <span className="text-zinc-500">{t.settingsScope}</span>
        <span className="flex overflow-hidden rounded border border-zinc-700">
          {options.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={scope === id}
              className={`px-2 py-0.5 ${
                scope === id ? (id === 'factory' ? 'bg-amber-500/90 text-zinc-950' : 'bg-zinc-700 text-zinc-50') : 'text-zinc-400 hover:bg-zinc-800'
              }`}
              onClick={() => setScope(id)}
            >
              {label}
            </button>
          ))}
        </span>
      </div>
    </div>
  );
}

/** Small yellow note when the active factory deviates from the shared settings. */
export function OverridesBanner() {
  const t = useT();
  const data = useData();
  const overrides = useStore((s) => s.ownPlan.overrides);
  const [open, setOpen] = useState(false);
  if (!overrides) return null;
  const entries = Object.entries(overrides);
  const n = entries.length;

  const label = (key: string, v: FlatValue): string => {
    const { kind, id } = describeKey(key);
    const recipe = () => data.recipes.get(id)?.name ?? id;
    const machine = (m: FlatValue) => (typeof m === 'string' ? (data.machines.get(m)?.name ?? data.logistics?.miners.find((x) => x.id === m)?.name ?? m) : t.overrideDefault);
    const onOff = (on: boolean) => (on ? '✓' : '✗');
    switch (kind) {
      case 'recipe':
        return `${v ? t.overrideRecipeOff : t.overrideRecipeOn}: ${recipe()}`;
      case 'alternative':
        return `${v ? t.overrideRecipeOn : t.overrideRecipeOff}: ${recipe()}`;
      case 'tag':
        return `${t.overrideMachine} ${data.tagNames.get(id) ?? id}: ${machine(v)}`;
      case 'recipeMachine':
        return `${t.overrideMachine} ${recipe()}: ${machine(v)}`;
      case 'miner':
        return `${t.overrideMiner} ${itemOf(data, id).name}: ${machine(v)}`;
      default: {
        const carrier = (list?: { id: string; name: string }[]) => list?.find((c) => c.id === v)?.name ?? (v === null ? t.overrideDefault : String(v));
        if (id === 'belt') return `${t.beltTier}: ${carrier(data.logistics?.belts)}`;
        if (id === 'pipe') return `${t.pipeTier}: ${carrier(data.logistics?.pipes)}`;
        if (id === 'hand') return `${t.overrideHand}: ${onOff(!!v)}`;
        if (id === 'core') return `${t.overrideCore}: ${onOff(!!v)}`;
        if (id === 'round') return `${t.overrideRound}: ${onOff(!!v)}`;
        if (id === 'rm') return `${t.miningEfficiency}: ${v ?? 0}`;
        if (id === 'rp') return `${t.pumpjackEfficiency}: ${v ?? 0}`;
        return `${id}: ${String(v)}`;
      }
    }
  };

  return (
    <div role="note" className="mb-3 rounded border border-amber-600/60 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>⚠ {fill(t.overridesBanner, { n, what: n === 1 ? t.overridesEntry : t.overridesEntries })}</span>
        <button type="button" className="underline hover:text-amber-100" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t.overridesHide : t.overridesShow}
        </button>
        <span className="ml-auto flex gap-2">
          <button type="button" className="rounded border border-amber-600/60 px-2 py-0.5 hover:bg-amber-500/20" onClick={() => useStore.getState().resetOverrides()}>
            {t.overridesReset}
          </button>
          <button type="button" className="rounded border border-amber-600/60 px-2 py-0.5 hover:bg-amber-500/20" onClick={() => useStore.getState().adoptOverrides()}>
            {t.overridesAdopt}
          </button>
        </span>
      </div>
      {open && (
        <ul className="mt-1.5 list-inside list-disc text-amber-100/90">
          {entries.map(([k, v]) => (
            <li key={k}>{label(k, v)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
