import { minersOf, type MinerCount } from '../../core/logistics';
import { useT } from '../../i18n';
import { useData } from '../context';
import { useFormat } from '../format';
import { Badge } from './Badge';

interface MinerCellProps {
  itemId: string;
  itemName: string;
  mined?: MinerCount;
  onChange(itemId: string, minerId: string): void;
}

export function MinerCell({ itemId, itemName, mined, onChange }: MinerCellProps) {
  const t = useT();
  const data = useData();
  const f = useFormat();
  if (!mined) return <span className="text-zinc-600">–</span>;
  const options = minersOf(data.logistics!, itemId);
  return (
    <div className="flex items-center gap-2 whitespace-nowrap">
      <span className="font-medium tabular-nums">{f.machines(mined.count)}</span>
      {options.length > 1 ? (
        <select
          aria-label={`${t.minerFor} ${itemName}`}
          className="max-w-40 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-xs"
          value={mined.miner.id}
          onChange={(e) => onChange(itemId, e.target.value)}
        >
          {options.map((m) => (
            <option key={m.id} value={m.id}>
              {m.unverified ? `${m.name} (${t.unverified})` : m.name}
            </option>
          ))}
        </select>
      ) : (
        <span className="text-xs text-zinc-400">{mined.miner.name}</span>
      )}
      {mined.miner.unverified && (
        <span title={t.unverifiedHint}>
          <Badge tone="amber">{t.unverified}</Badge>
        </span>
      )}
    </div>
  );
}
