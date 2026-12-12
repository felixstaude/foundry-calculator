import { createContext, useContext } from 'react';
import type { GameData, Item } from '../core/model';

export const GameDataContext = createContext<GameData | undefined>(undefined);

/** The loaded game data. Only use below <GameDataContext.Provider>. */
export function useData(): GameData {
  const data = useContext(GameDataContext);
  if (!data) throw new Error('useData outside GameDataContext');
  return data;
}

/** Item lookup with a placeholder for ids missing from this game version. */
export function itemOf(data: GameData, id: string): Item {
  return data.items.get(id) ?? { id, name: id, isFluid: false, isRaw: false };
}
