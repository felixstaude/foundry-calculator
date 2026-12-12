import type { Item } from '../../core/model';
import { hueOf, iconUrl, initialsOf } from '../icons';

const SIZES = { sm: 'h-5 w-5 text-[9px]', md: 'h-7 w-7 text-[11px]' };

/** Item image, or a colored placeholder with initials. Fluids get a droplet shape. */
export function ItemIcon({ item, size = 'sm' }: { item: Item; size?: keyof typeof SIZES }) {
  const url = iconUrl(item.id);
  const box = `${SIZES[size]} inline-flex shrink-0 select-none items-center justify-center`;
  if (url) return <img src={url} alt="" className={`${box} object-contain`} loading="lazy" />;
  const hue = hueOf(item.id);
  return (
    <span
      aria-hidden
      className={`${box} font-bold leading-none ${item.isFluid ? 'rounded-full rounded-tl-none' : 'rounded'}`}
      style={{
        background: `hsl(${hue} 45% ${item.isFluid ? 30 : 24}%)`,
        color: `hsl(${hue} 80% 82%)`,
        boxShadow: `inset 0 0 0 1px hsl(${hue} 50% 40%)`,
      }}
    >
      {initialsOf(item)}
    </span>
  );
}
