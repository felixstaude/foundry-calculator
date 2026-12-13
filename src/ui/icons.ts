import icons from 'virtual:icons';
import type { Item } from '../core/model';

/** URL of the icon for a game id (item, fluid or building) in public/icons, or undefined when there is none. */
export function iconUrl(id: string): string | undefined {
  const file = icons[id];
  return file && `${import.meta.env.BASE_URL}icons/${file}`;
}

/** Stable hue (0–359) from an id. */
export function hueOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) % 360;
}

/** One or two letters from the display name, e.g. "Xenoferrite Plates" -> "XP", "Glass" -> "Gl". */
export function initialsOf(item: Pick<Item, 'name'>): string {
  const words = item.name.replace(/\(.*?\)/g, '').split(/[\s-]+/).filter((w) => /^[A-Za-z0-9]/.test(w));
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}
