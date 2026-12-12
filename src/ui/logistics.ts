import type { Messages } from '../i18n';
import { useCallback } from 'react';
import { carriersNeeded } from '../core/logistics';
import { useStore } from '../state/store';
import { useData } from './context';

/** Carrier count for a flow under the current belt/pipe choice; undefined without logistics data. */
export function useCarriers() {
  const logistics = useData().logistics;
  const belt = useStore((s) => s.plan.belt);
  const pipe = useStore((s) => s.plan.pipe);
  return useCallback(
    (perMin: number, isFluid: boolean) => logistics && carriersNeeded(logistics, { belt, pipe }, perMin, isFluid),
    [logistics, belt, pipe],
  );
}

/** "1 Band" but "1,5 Bänder". */
export const carrierUnit = (t: Messages, fluid: boolean, count: number) =>
  fluid ? (count === 1 ? t.pipe : t.pipes) : count === 1 ? t.belt : t.belts;
