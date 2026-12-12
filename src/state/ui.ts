import { create } from 'zustand';
import type { ItemId } from '../core/model';

/** Transient UI state that is neither saved nor shared: the item codex drawer. */
export interface UiState {
  /** Items visited in the drawer; the last one is shown. Empty = closed. */
  codexStack: ItemId[];
  /** Opens the drawer on an item, starting a new history. */
  openItem(itemId: ItemId): void;
  /** Shows another item inside the open drawer; back returns to the current one. */
  navigateItem(itemId: ItemId): void;
  back(): void;
  closeItem(): void;
}

export const useUi = create<UiState>()((set) => ({
  codexStack: [],
  openItem: (itemId) => set({ codexStack: [itemId] }),
  navigateItem: (itemId) =>
    set((s) => (s.codexStack.at(-1) === itemId ? s : { codexStack: [...s.codexStack, itemId] })),
  back: () => set((s) => ({ codexStack: s.codexStack.slice(0, -1) })),
  closeItem: () => set({ codexStack: [] }),
}));
