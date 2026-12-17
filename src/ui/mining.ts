import { useMemo } from 'react';
import { planLock } from '../core/gameProgress';
import { minersFor, type MinerCount } from '../core/logistics';
import type { SolveResult } from '../core/solver';
import { useStore } from '../state/store';
import { useData } from './context';

export interface MinedItem {
  itemId: string;
  perMin: number;
  mined: MinerCount;
}

/** Raw items the plan takes from the ground and the miners for them. Items marked as input need none. */
export function useMining(result: SolveResult | undefined): MinedItem[] {
  const data = useData();
  const logistics = data.logistics;
  const game = useStore((s) => s.plan.game);
  const inputs = useStore((s) => s.plan.inputs);
  const minerByItem = useStore((s) => s.plan.minerByItem);
  const research = useStore((s) => s.plan.research);
  return useMemo(() => {
    if (!logistics || !result) return [];
    return result.items
      .filter((b) => b.imported > 0 && !inputs.includes(b.itemId))
      .sort((a, b) => b.imported - a.imported)
      .flatMap((b) => {
        const mined = minersFor(logistics, { minerByItem, research }, b.itemId, b.imported, planLock(data, { game }));
        return mined ? [{ itemId: b.itemId, perMin: b.imported, mined }] : [];
      });
  }, [data, logistics, result, inputs, minerByItem, research, game]);
}
