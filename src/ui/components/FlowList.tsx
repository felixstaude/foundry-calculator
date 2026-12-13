import { POWER_ITEM } from '../../core/model';
import type { Flow } from '../../core/solver';
import { itemOf, useData } from '../context';
import { useT } from '../../i18n';
import { useFormat } from '../format';
import { carrierUnit, useCarriers } from '../logistics';
import { ItemIcon } from './ItemIcon';
import { ItemLink } from './ItemLink';

/** Compact list of item rates, one per line. */
export function FlowList({ flows }: { flows: Flow[] }) {
  const data = useData();
  const f = useFormat();
  const t = useT();
  const carriers = useCarriers();
  return (
    <ul className="space-y-0.5">
      {flows.map((flow) => {
        const item = itemOf(data, flow.itemId);
        if (flow.itemId === POWER_ITEM) {
          return (
            <li key={flow.itemId} className="whitespace-nowrap tabular-nums text-amber-300">
              ⚡ {f.power(flow.perMin)}
            </li>
          );
        }
        const c = carriers(flow.perMin, item.isFluid);
        return (
          <li key={flow.itemId} className="flex items-center gap-1.5 whitespace-nowrap" title={item.name}>
            <ItemLink item={item} className="gap-1.5 text-zinc-400">
              <ItemIcon item={item} />
              <span className="tabular-nums text-zinc-300">{f.num(flow.perMin)}</span>
              <span className="max-w-40 truncate">{item.name}</span>
            </ItemLink>
            {c && (
              <span className="text-xs text-zinc-500 tabular-nums" title={c.carrier.name}>
                {f.num(c.count)} {carrierUnit(t, item.isFluid, c.count)}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
