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
      gameVersion: z.string().optional(),
      channel: z.string().optional(),
      title: z.string().optional(),
      description: z.string().optional(),
      publishedAt: z.string().optional(),
    }),
  ),
});

const flowPerMinute = z.object({ element: z.string(), litersPerMinute: z.number().positive() });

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
        /** Building class, e.g. "DroneMiner", "PipeIntake" (liquid intake), "Pumpjack". */
        type: z.string().optional(),
        /** Base output at research level 0. Default: "pumpjack" for ids containing "pumpjack", else "mining". */
        research: z.enum(['mining', 'pumpjack']).optional(),
        /** Core mining: fracking liquid per miner and minute, per mined item. */
        details: z
          .object({
            coreMiningFluid: z
              .array(z.object({ item: z.string(), element: z.string(), litersPerMinute: z.number().positive() }))
              .default([]),
          })
          .partial()
          .nullish()
          .catch(undefined),
      }),
    )
    .default([]),
  /** kW per machine or miner id. */
  power: z.record(z.string(), z.number()).default({}),
  /** Blast furnace modes are recipes per minute at speed 1; tower count sets speed and hot air use. */
  blastFurnace: z
    .object({
      furnaces: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          hotAir: z.object({ element: z.string() }),
          configurations: z.array(
            z.object({ towers: z.number(), speed: z.number().positive(), hotAirLitersPerMinute: z.number().nonnegative() }),
          ),
          powerKW: z.number().nullish(),
        }),
      ),
      modes: z.array(
        z.object({
          identifier: z.string(),
          name: z.string(),
          inputsPerMinute: z.array(z.object({ item: z.string(), perMinute: z.number().positive() })).default([]),
          fluidOutputsPerMinute: z.array(z.object({ element: z.string(), litersPerMinute: z.number().positive() })).default([]),
        }),
      ),
    })
    .optional(),
  /** Air intakes and hot air stoves: fluids per minute at speed 1; module count sets speed. */
  resourceConverters: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        inputsPerMinute: z.array(z.object({ element: z.string(), litersPerMinute: z.number().positive() })).default([]),
        outputsPerMinute: z.array(z.object({ element: z.string(), litersPerMinute: z.number().positive() })).default([]),
        configurations: z.array(z.object({ modules: z.number(), speed: z.number().positive() })).default([]),
        powerKW: z.number().nullish(),
      }),
    )
    .default([]),
  /** Fuel boilers: water in, steam out, burning solid fuel at fuelKW. */
  boilers: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        input: flowPerMinute,
        output: flowPerMinute,
        fuelKW: z.number().positive(),
      }),
    )
    .default([]),
  /** Miners whose rate is not confirmed in game yet, e.g. endless miners (rate without power cores). */
  pendingMiners: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        item: z.string(),
        perMinuteAtSpeed1: z.number().positive(),
      }),
    )
    .default([])
    .catch([]),
  /** Fracking towers pump fracking liquid into ore veins for core mining; towers set the capacity. */
  frackingTowers: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        inputElements: z.array(z.string()).default([]),
        configurations: z.array(
          z.object({ towers: z.number(), litersPerMinute: z.number().positive(), powerKW: z.number().nullish() }),
        ),
      }),
    )
    .default([])
    .catch([]),
  /** Power sources. outputKW per building; input/residual fluids per minute; efficiency for fuel burners. */
  generators: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        type: z.string(),
        outputKW: z.number().nullish(),
        efficiency: z.number().nullish(),
        lockedItem: z.string().nullish(),
        input: flowPerMinute.nullish(),
        residual: flowPerMinute.nullish(),
        output: flowPerMinute.nullish(),
      }),
    )
    .default([]),
  /** Batteries (optional, newer exports): stored energy per building. */
  batteries: z
    .array(z.object({ id: z.string(), name: z.string(), capacityKJ: z.number().positive() }))
    .default([])
    .catch([]),
  /** Day/night cycle for solar (optional, newer exports): seconds of sunlight and of night per game day. */
  solarCycle: z
    .object({
      daySec: z.number().positive(),
      nightSec: z.number().positive(),
      /** Output curve per panel: [seconds since sunrise, kW], linear in between. */
      panels: z
        .array(z.object({ id: z.string(), profile: z.array(z.tuple([z.number(), z.number()])).min(2) }))
        .default([])
        .catch([]),
    })
    .nullish()
    .catch(undefined),
});

export type RecipesFile = z.infer<typeof recipesFileSchema>;
export type MachinesFile = z.infer<typeof machinesFileSchema>;
export type TagsFile = z.infer<typeof tagsFileSchema>;
export type IndexFile = z.infer<typeof indexFileSchema>;
export type LogisticsFile = z.infer<typeof logisticsFileSchema>;
