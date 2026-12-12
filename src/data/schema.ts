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

export type RecipesFile = z.infer<typeof recipesFileSchema>;
export type MachinesFile = z.infer<typeof machinesFileSchema>;
export type TagsFile = z.infer<typeof tagsFileSchema>;
export type IndexFile = z.infer<typeof indexFileSchema>;
