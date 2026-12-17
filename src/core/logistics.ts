import type { Carrier, ItemId, Logistics, Miner } from './model';
import type { Plan } from './plan';

type Selection = Pick<Plan, 'belt' | 'pipe' | 'minerByItem' | 'research'>;

/** The chosen tier, or the fastest when nothing (or an unknown id) is chosen. Lists are sorted slowest first. */
const pick = (list: Carrier[], id: string | undefined) => list.find((c) => c.id === id) ?? list.at(-1);

export const selectedBelt = (l: Logistics, plan: Selection) => pick(l.belts, plan.belt);
export const selectedPipe = (l: Logistics, plan: Selection) => pick(l.pipes, plan.pipe);

/** Belts for solids, pipes for fluids. Fractional, so the UI can show exact and rounded-up counts. */
export function carriersNeeded(
  l: Logistics,
  plan: Selection,
  perMin: number,
  isFluid: boolean,
): { count: number; carrier: Carrier } | undefined {
  const carrier = isFluid ? selectedPipe(l, plan) : selectedBelt(l, plan);
  return carrier && { count: perMin / carrier.perMin, carrier };
}

const outputOf = (miner: Miner, itemId: ItemId) => miner.outputs.find((o) => o.itemId === itemId)?.perMin ?? 0;

/**
 * Output multiplier from endless research. Only Pumpjack Efficiency raises output per minute (+10 % per level).
 * Mining Efficiency only makes extra items free of vein depletion; the game text says it "does not increase the output per minute".
 */
export const researchBonus = (miner: Miner, research: Selection['research']) =>
  miner.research === 'pumpjack' ? 1 + 0.1 * Math.max(0, research?.pumpjack ?? 0) : 1;

/** Miners that output an item, fastest first. */
export function minersOf(l: Logistics, itemId: ItemId): Miner[] {
  return l.miners.filter((m) => outputOf(m, itemId) > 0).sort((a, b) => outputOf(b, itemId) - outputOf(a, itemId));
}

export interface MinerCount {
  miner: Miner;
  count: number;
}

/** Miners needed for a rate of a raw item, using the chosen miner or the fastest one. */
export function minersFor(
  l: Logistics,
  plan: Selection,
  itemId: ItemId,
  perMin: number,
  lock?: { buildings: ReadonlySet<string> },
): MinerCount | undefined {
  // Following the game: only miners it can build (all of them when none is unlocked yet, so a count still shows).
  const all = minersOf(l, itemId);
  const unlocked = lock ? all.filter((m) => !lock.buildings.has(m.id)) : all;
  const options = unlocked.length ? unlocked : all;
  const miner = options.find((m) => m.id === plan.minerByItem?.[itemId]) ?? options[0];
  return miner && { miner, count: perMin / (outputOf(miner, itemId) * researchBonus(miner, plan.research)) };
}

/**
 * Fluid that core mining needs for mining these raw item rates with the chosen miners. Mining Efficiency
 * divides it by (1 + 0.1 × level): the miners get more ore out of the same fracked vein.
 */
export function coreMiningDemand(
  l: Logistics,
  plan: Selection,
  mined: Iterable<[ItemId, number]>,
  lock?: { buildings: ReadonlySet<string> },
): Map<ItemId, number> {
  const out = new Map<ItemId, number>();
  const efficiency = 1 + 0.1 * Math.max(0, plan.research?.mining ?? 0);
  for (const [itemId, perMin] of mined) {
    if (!(perMin > 0)) continue;
    const m = minersFor(l, plan, itemId, perMin, lock);
    const fluid = m?.miner.coreMiningFluid?.find((c) => c.itemId === itemId);
    if (!m || !fluid) continue;
    out.set(fluid.element, (out.get(fluid.element) ?? 0) + (m.count * fluid.perMin) / efficiency);
  }
  return out;
}
