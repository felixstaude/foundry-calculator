import type { Item } from '../../core/model';
import { ItemIcon } from './ItemIcon';

/** Icon plus display name; the id is shown as tooltip. */
export function ItemName({ item, className = '' }: { item: Item; className?: string }) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-2 ${className}`} title={item.id}>
      <ItemIcon item={item} />
      <span className="truncate">{item.name}</span>
    </span>
  );
}
