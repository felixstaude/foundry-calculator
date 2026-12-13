import { z } from 'zod';

const ioSchema = z.object({
  identifier: z.string(),
  amount: z.number(),
  type: z.string().optional(),
  chance: z.number().optional(),
});

export const recipesFileSchema = z.object({
  recipes: z.array(
    z.object({
      identifier: z.string(),
      name: z.string().optional(),
      timeMs: z.number(),
      inputs: z.array(ioSchema).default([]),
      outputs: z.array(ioSchema).default([]),
      tags: z.array(z.string()).default([]),
    }),
  ),
});

export const machinesFileSchema = z.object({
  machines: z.record(
    z.string(),
    z.object({
      name: z.string(),
      craftingTags: z.array(z.string()).default([]),
      craftingSpeedMultiplier: z.number().default(1),
      identifier: z.string().optional(),
    }),
  ),
});

export const tagsFileSchema = z.object({
  tags: z.array(z.object({ identifier: z.string(), name: z.string().optional() })),
});

export const indexFileSchema = z.object({
  latest: z.string(),
  versions: z.array(
    z.object({
      version: z.string(),
      title: z.string().optional(),
      description: z.string().optional(),
      publishedAt: z.string().optional(),
    }),
  ),
});

/** Optional per-version file with belt/pipe throughput, miner output and power. See docs/logistics-format.md. */
export const logisticsFileSchema = z.object({
  belts: z.array(z.object({ id: z.string(), name: z.string(), itemsPerMinute: z.number().positive() })).default([]),
  pipes: z.array(z.object({ id: z.string(), name: z.string(), litersPerMinute: z.number().positive() })).default([]),
  miners: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        outputs: z.array(z.object({ itemId: z.string(), perMinute: z.number().positive() })),
        /** Base output at research level 0. Default: "pumpjack" for ids containing "pumpjack", else "mining". */
        research: z.enum(['mining', 'pumpjack']).optional(),
      }),
    )
    .default([]),
  /** kW per machine or miner id. */
  power: z.record(z.string(), z.number()).default({}),
});

export type RecipesFile = z.infer<typeof recipesFileSchema>;
export type MachinesFile = z.infer<typeof machinesFileSchema>;
export type TagsFile = z.infer<typeof tagsFileSchema>;
export type IndexFile = z.infer<typeof indexFileSchema>;
export type LogisticsFile = z.infer<typeof logisticsFileSchema>;
