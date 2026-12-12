import { createContext, useContext, type ReactNode } from 'react';
import type { Item } from '../../core/model';
import { useUi } from '../../state/ui';
import { ItemIcon } from './ItemIcon';

/** True inside the codex drawer: links there navigate (with history) instead of opening a new drawer. */
export const InDrawerContext = createContext(false);

/** Opens an item in the codex drawer, or navigates to it when already inside the drawer. */
export function useOpenItem(): (itemId: string) => void {
  const inDrawer = useContext(InDrawerContext);
  const openItem = useUi((s) => s.openItem);
  const navigateItem = useUi((s) => s.navigateItem);
  return inDrawer ? navigateItem : openItem;
}

interface Props {
  item: Item;
  className?: string;
  /** Replaces the default icon + name content. */
  children?: ReactNode;
}

/** Icon plus name as a button that opens the item codex. Looks like ItemName. */
export function ItemLink({ item, className = '', children }: Props) {
  const open = useOpenItem();
  return (
    <button
      type="button"
      title={item.id}
      className={`inline-flex min-w-0 cursor-pointer items-center gap-2 rounded text-left hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${className}`}
      onClick={(e) => {
        // Rows and labels around the link have their own click handlers.
        e.stopPropagation();
        e.preventDefault();
        open(item.id);
      }}
    >
      {children ?? (
        <>
          <ItemIcon item={item} />
          <span className="truncate">{item.name}</span>
        </>
      )}
    </button>
  );
}
