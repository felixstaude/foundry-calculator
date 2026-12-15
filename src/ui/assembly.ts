import { useMemo } from 'react';
import type { GameData } from '../core/model';
import { useData } from './context';

/** Robots built on assembly lines. */
export const robotIds = (data: GameData): Set<string> => new Set([...(data.assemblyLines?.values() ?? [])].map((l) => l.itemId));

export function useRobotIds(): Set<string> {
  const data = useData();
  return useMemo(() => robotIds(data), [data]);
}
