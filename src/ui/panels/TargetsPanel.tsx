import { useMemo } from 'react';
import { useT } from '../../i18n';
import { useStore } from '../../state/store';
import { IconButton } from '../components/IconButton';
import { ItemName } from '../components/ItemName';
import { ItemPicker } from '../components/ItemPicker';
import { RateInput } from '../components/RateInput';
import { Section } from '../components/Section';
import { itemOf, useData } from '../context';

export function TargetsPanel() {
  const t = useT();
  const data = useData();
  const targets = useStore((s) => s.plan.targets);
  const addTarget = useStore((s) => s.addTarget);
  const setTarget = useStore((s) => s.setTarget);
  const removeTarget = useStore((s) => s.removeTarget);
  const exclude = useMemo(() => targets.map((x) => x.itemId), [targets]);

  return (
    <Section title={t.targets}>
      {targets.length > 0 && (
        <ul className="mb-2 space-y-1">
          {targets.map((target, i) => {
            const item = itemOf(data, target.itemId);
            return (
              <li key={target.itemId} className="flex items-center gap-2">
                <ItemName item={item} className={`flex-1 text-sm ${data.items.has(item.id) ? '' : 'text-red-400'}`} />
                <RateInput
                  label={`${t.rateLabel}: ${item.name}`}
                  value={target.rate}
                  onChange={(rate) => setTarget(i, { ...target, rate })}
                />
                <span className="text-xs text-zinc-500">{t.perMinute}</span>
                <IconButton label={`${t.removeTarget}: ${item.name}`} onClick={() => removeTarget(i)}>
                  ✕
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}
      <ItemPicker placeholder={t.addTarget} exclude={exclude} onPick={(id) => addTarget(id)} />
    </Section>
  );
}
