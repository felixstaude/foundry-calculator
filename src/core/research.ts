import type { ResearchProject } from './model';

export interface ResearchNeed {
  /** Research servers needed (fractional). */
  servers: number;
  /** Packs per minute of each type. */
  packsPerMin: number;
  /** Minutes to finish the research once with that many servers. */
  minutes: number;
}

/** One server uses one pack of each type every `secondsPerPack` seconds. */
export const packsPerMinPerServer = (p: ResearchProject) => 60 / p.secondsPerPack;

/** Servers and pack use for a given server count or a given pack rate (per pack type). */
export function researchNeed(p: ResearchProject, input: { servers: number } | { packsPerMin: number }): ResearchNeed {
  const perServer = packsPerMinPerServer(p);
  const servers = 'servers' in input ? input.servers : input.packsPerMin / perServer;
  const packsPerMin = servers * perServer;
  const amount = Math.max(0, ...p.cost.map((c) => c.amount));
  return { servers, packsPerMin, minutes: packsPerMin > 0 ? amount / packsPerMin : Infinity };
}
