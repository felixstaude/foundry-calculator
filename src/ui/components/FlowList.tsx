import type { Flow } from '../../core/solver';
import { itemOf, useData } from '../context';
import { useFormat } from '../format';
import { ItemIcon } from './ItemIcon';

/** Compact list of item rates, one per line. */
export function FlowList({ flows }: { flows: Flow[] }) {
  const data = useData();
  const f = useFormat();
  return (
    <ul className="space-y-0.5">
      {flows.map((flow) => {
        const item = itemOf(data, flow.itemId);
        return (
          <li key={flow.itemId} className="flex items-center gap-1.5 whitespace-nowrap" title={item.name}>
            <ItemIcon item={item} />
            <span className="tabular-nums text-zinc-300">{f.num(flow.perMin)}</span>
            <span className="max-w-40 truncate text-zinc-400">{item.name}</span>
          </li>
        );
      })}
    </ul>
  );
}
