import { useId, useMemo, useRef, useState } from 'react';
import { POWER_ITEM, type Item } from '../../core/model';
import { useT } from '../../i18n';
import { useData } from '../context';
import { Badge } from './Badge';
import { ItemIcon } from './ItemIcon';

const MAX_RESULTS = 50;

/** Case-insensitive search over name and id; name prefix matches first. */
export function searchItems(items: Iterable<Item>, query: string, exclude: ReadonlySet<string>, only?: ReadonlySet<string>): Item[] {
  const q = query.trim().toLowerCase();
  const scored: { item: Item; score: number }[] = [];
  for (const item of items) {
    if (exclude.has(item.id) || item.id === POWER_ITEM || (only && !only.has(item.id))) continue;
    const name = item.name.toLowerCase();
    let score: number;
    if (!q) score = 2;
    else if (name.startsWith(q)) score = 0;
    else if (name.includes(q)) score = 1;
    else if (item.id.toLowerCase().includes(q)) score = 2;
    else continue;
    scored.push({ item, score });
  }
  scored.sort((a, b) => a.score - b.score || a.item.name.localeCompare(b.item.name));
  return scored.map((s) => s.item);
}

interface Props {
  placeholder: string;
  onPick(itemId: string): void;
  exclude?: readonly string[];
  /** Offer only these items. */
  only?: ReadonlySet<string>;
}

/** Searchable item combobox (ARIA 1.2 pattern). Enter picks, Escape closes. */
export function ItemPicker({ placeholder, onPick, exclude = [], only }: Props) {
  const t = useT();
  const data = useData();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const matches = useMemo(
    () => (open ? searchItems(data.items.values(), query, new Set(exclude), only) : []),
    [data, query, exclude, open, only],
  );
  const shown = matches.slice(0, MAX_RESULTS);

  const pick = (item: Item | undefined) => {
    if (!item) return;
    onPick(item.id);
    setQuery('');
    setActive(0);
    setOpen(false);
  };

  const move = (delta: number) => {
    if (!shown.length) return;
    const next = (active + delta + shown.length) % shown.length;
    setActive(next);
    listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <div className="relative">
      <input
        type="text"
        role="combobox"
        aria-label={placeholder}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
        placeholder={placeholder}
        value={query}
        className="w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm placeholder:text-zinc-500 focus:border-accent focus:outline-none"
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!open) setOpen(true);
            else move(1);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            move(-1);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            pick(shown[active]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {open && (
        <ul
          id={listId}
          ref={listRef}
          role="listbox"
          aria-label={t.searchItems}
          className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-xl"
        >
          {shown.length === 0 && <li className="px-2 py-1.5 text-zinc-500">{t.noMatches}</li>}
          {shown.map((item, i) => (
            <li
              key={item.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`flex cursor-pointer items-center gap-2 px-2 py-1 ${i === active ? 'bg-zinc-800' : ''}`}
              // mousedown instead of click: fires before the input's blur closes the list.
              onMouseDown={(e) => {
                e.preventDefault();
                pick(item);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <ItemIcon item={item} />
              <span className="truncate">{item.name}</span>
              {item.isRaw && <Badge className="ml-auto">{t.raw}</Badge>}
            </li>
          ))}
          {matches.length > MAX_RESULTS && <li className="px-2 py-1 text-xs text-zinc-500">{t.moreMatches}</li>}
        </ul>
      )}
    </div>
  );
}
