import { z } from 'zod';

/** Schemas for the v1 export (foundry-recipe-data/v1). Only the fields the calculator reads. */

const itemAmount = z.object({ item: z.string(), amount: z.number() });
const fluidAmount = z.object({ element: z.string(), liters: z.number() });
const named = z.object({ identifier: z.string(), name: z.string().nullish() });

export const v1RecipesSchema = z.object({
  recipes: z.array(
    named.extend({
      timeMs: z.number().positive(),
      tags: z.array(z.string()).default([]),
      inputs: z.array(itemAmount).default([]),
      outputs: z.array(itemAmount.extend({ chance: z.number().default(1) })).default([]),
      fluidInputs: z.array(fluidAmount).default([]),
      fluidOutputs: z.array(fluidAmount).default([]),
      hiddenInCharacterCrafting: z.boolean().default(false),
      derived: z
        .object({
          unlockedBy: z
            .object({ research: z.array(z.string()).default([]), explorationUnlocks: z.array(z.string()).default([]) })
            .optional(),
          producers: z
            .array(z.object({ machine: z.string(), kind: z.string(), speedMultiplier: z.number() }))
            .default([]),
        })
        .optional(),
    }),
  ),
});

export const v1ItemsSchema = z.object({
  items: z.array(
    named.extend({
      stackSize: z.number().nullish(),
      fuel: z
        .object({ fuelValueKJ: z.number().positive(), residualItem: z.string().nullish(), residualCount: z.number().nullish() })
        .nullish()
        .catch(null),
    }),
  ),
});
export const v1ElementsSchema = z.object({ elements: z.array(named) });
export const v1TagsSchema = z.object({ tags: z.array(named) });

export const v1MachinesSchema = z.object({
  machines: z.array(
    named.extend({
      power: z.object({ consumptionKW: z.number().nullish() }).nullish(),
      crafting: z
        .object({
          speedMultiplier: z.number().positive(),
          tags: z.array(z.string()).default([]),
          derived: z.object({ recipes: z.array(z.string()).default([]) }).optional(),
        })
        .nullish(),
    }),
  ),
});

export const v1ResearchSchema = z.object({
  research: z
    .array(
      named.extend({
        secondsPerScienceItem: z.number().positive().nullish(),
        cost: z.array(z.object({ item: z.string(), amount: z.number() })).nullish(),
      }),
    )
    .default([]),
  explorationUnlocks: z.array(z.object({ identifier: z.string(), title: z.string().nullish() })).default([]),
});

const entry = z.object({ name: z.string().nullish(), title: z.string().nullish() });
export const v1LocalizationSchema = z.object({
  strings: z.record(z.string(), z.record(z.string(), entry)),
});

export type V1Localization = z.infer<typeof v1LocalizationSchema>;
export type V1Recipes = z.infer<typeof v1RecipesSchema>;

/** assembly_line.json. Older exports (before 0.6.0.29665) have no `types`, `assemblyLineType` or `lineHasMachines`. */
export const v1AssemblyLineSchema = z.object({
  types: z
    .array(z.object({ identifier: z.string(), title: z.string().nullish(), machines: z.array(z.string()).default([]) }))
    .optional(),
  machines: z
    .array(
      z.object({
        identifier: z.string(),
        role: z.string().nullish(),
        assemblyLineType: z.string().nullish(),
        endConsumerSlotCount: z.number().nullish(),
      }),
    )
    .default([]),
  objects: z.array(
    named.extend({
      starterItem: z.string().nullish(),
      sellItem: z.string(),
      researchedBy: z.string().nullish(),
      assemblyLineType: z.string().nullish(),
      stages: z
        .array(
          z.object({
            identifier: z.string(),
            actions: z
              .array(
                z.object({
                  identifier: z.string(),
                  type: z.string().nullish(),
                  parentAction: z.string().nullish(),
                  producerAction: z
                    .object({
                      identifier: z.string(),
                      name: z.string().nullish(),
                      powerKJ: z.number().nullish(),
                      items: z.array(itemAmount).default([]),
                      fluids: z.array(fluidAmount).default([]),
                    })
                    .nullish(),
                }),
              )
              .default([]),
          }),
        )
        .default([]),
      derived: z.object({
        inputs: z.array(itemAmount).default([]),
        fluidInputs: z.array(fluidAmount).default([]),
        totalPowerKJ: z.number().nullish(),
        startPowerKJ: z.number().nullish(),
        painterPowerKJ: z.number().nullish(),
        fullPaint: z.array(fluidAmount).default([]),
        maxObjectsPerMinute: z.number().nullish(),
        singleStartObjectsPerMinute: z.number().nullish(),
        lineHasMachines: z.boolean().optional(),
      }),
    }),
  ),
});

export type V1AssemblyLine = z.infer<typeof v1AssemblyLineSchema>;
