import { ASSEMBLY_LINE_PREFIX, type AssemblyLine, type AssemblyStep, type Machine, type Recipe } from '../core/model';
import { toRecipe, toRecipeIO } from './normalize';
import { v1AssemblyLineSchema, type V1AssemblyLine } from './schemaV1';

/** Localized name lookup: (section, id, fallback). */
type Name = (section: string, id: string, fallback?: string | null) => string;

export interface AssemblyLineProduction {
  recipes: Recipe[];
  machines: Machine[];
  fluids: string[];
  tagNames: [string, string][];
  power: [string, number][];
  lines: Map<string, AssemblyLine>;
  /** Research that unlocks a robot recipe. */
  unlockedBy: [string, string][];
}

/** Line type of exports without `types` (all robots then ran on the large line). */
const DEFAULT_TYPE = '_base_al';
const MINUTE_MS = 60000;

export const assemblyLineTag = (typeId: string) => `${ASSEMBLY_LINE_PREFIX}${typeId}`;
/** Machine variants of a line type: robots left metal, or fully painted (needs paint). */
export const metalLineId = (typeId: string) => `${assemblyLineTag(typeId)}#metal`;
export const paintedLineId = (typeId: string) => `${assemblyLineTag(typeId)}#paint`;

/**
 * Robots from assembly_line.json become recipes: torso and parts (+ paint on the painted variant) → robot,
 * at the rate of one line. A line type without buildings in this game version (Update 5: the small line) is
 * skipped, so its bots stay without a producer.
 */
export function assemblyLineProduction(raw: unknown, lang: string, name: Name, stackSize: (itemId: string) => number | undefined): AssemblyLineProduction {
  const out: AssemblyLineProduction = { recipes: [], machines: [], fluids: [], tagNames: [], power: [], lines: new Map(), unlockedBy: [] };
  if (raw === undefined) return out;
  const parsed = v1AssemblyLineSchema.safeParse(raw);
  if (!parsed.success) {
    console.warn('assembly_line.json ignored:', parsed.error.issues[0]?.message);
    return out;
  }
  const file: V1AssemblyLine = parsed.data;
  const typeTitle = (id: string) =>
    name('assemblyLineTypes', id, file.types?.find((t) => t.identifier === id)?.title ?? (lang === 'de' ? 'Fertigungslinie' : 'Assembly Line'));
  const endSlots = (typeId: string) =>
    file.machines.find((m) => m.role === 'endConsumer' && (m.assemblyLineType ?? DEFAULT_TYPE) === typeId)?.endConsumerSlotCount ?? undefined;
  const producerGameId = (typeId: string) =>
    file.machines.find((m) => m.role === 'producer' && (m.assemblyLineType ?? DEFAULT_TYPE) === typeId)?.identifier ?? '_base_al_producer_i';

  const types = new Set<string>();
  for (const o of file.objects) {
    const typeId = o.assemblyLineType ?? DEFAULT_TYPE;
    const perLine = o.derived.singleStartObjectsPerMinute;
    if (o.derived.lineHasMachines === false || !perLine || perLine <= 0) continue;
    const tag = assemblyLineTag(typeId);
    if (!types.has(typeId)) {
      types.add(typeId);
      const title = typeTitle(typeId);
      out.tagNames.push([tag, title]);
      const gameId = producerGameId(typeId);
      // Painted first: a tag's default machine is its last, and metal needs no paint.
      for (const [id, suffix] of [
        [paintedLineId(typeId), lang === 'de' ? 'lackiert' : 'painted'],
        [metalLineId(typeId), lang === 'de' ? 'Metall' : 'metal'],
      ] as const) {
        out.machines.push({ id, gameId, name: `${title} (${suffix})`, tags: [tag], speed: 1 });
        // Power comes from the recipe's energy per robot, not from a constant draw per line.
        out.power.push([id, 0]);
      }
    }

    const id = `${ASSEMBLY_LINE_PREFIX}${o.identifier}`;
    const paint = o.derived.fullPaint.map((p) => toRecipeIO(p.element, p.liters));
    out.fluids.push(...o.derived.fluidInputs.map((f) => f.element), ...paint.map((p) => p.itemId));
    const recipe = toRecipe(
      id,
      name('assemblyLineObjects', o.identifier, o.name),
      MINUTE_MS / perLine,
      [...o.derived.inputs.map((i) => toRecipeIO(i.item, i.amount)), ...o.derived.fluidInputs.map((f) => toRecipeIO(f.element, f.liters))],
      [toRecipeIO(o.sellItem, 1)],
      [tag],
    );
    if (paint.length) recipe.machineInputs = { [paintedLineId(typeId)]: paint };
    const energyKJ = o.derived.totalPowerKJ ?? 0;
    if (energyKJ > 0) recipe.energyKJ = energyKJ;
    out.recipes.push(recipe);
    if (o.researchedBy) out.unlockedBy.push([id, o.researchedBy]);

    const slots = endSlots(typeId);
    const stack = stackSize(o.sellItem);
    out.lines.set(id, {
      recipeId: id,
      objectId: o.identifier,
      itemId: o.sellItem,
      ...(o.starterItem && { starterItemId: o.starterItem }),
      typeName: typeTitle(typeId),
      perLine,
      ...(o.derived.maxObjectsPerMinute && { railMax: o.derived.maxObjectsPerMinute }),
      steps: orderedSteps(o, name),
      energyKJ,
      startKJ: o.derived.startPowerKJ ?? 0,
      painterKJ: o.derived.painterPowerKJ ?? 0,
      fullPaint: paint.map((p) => ({ itemId: p.itemId, liters: p.amount })),
      ...(slots && stack && { endCapacity: slots * stack }),
    });
  }
  out.fluids = [...new Set(out.fluids)];
  return out;
}

/**
 * Producer order for one line: stages one after another, each action followed by the actions that
 * hang under it (weld after attach). The game accepts the attach actions of a stage in any order.
 */
function orderedSteps(o: V1AssemblyLine['objects'][number], name: Name): AssemblyStep[] {
  const steps: AssemblyStep[] = [];
  for (const stage of o.stages) {
    const children = new Map<string, typeof stage.actions>();
    for (const a of stage.actions) if (a.parentAction) children.set(a.parentAction, [...(children.get(a.parentAction) ?? []), a]);
    const visit = (a: (typeof stage.actions)[number]) => {
      const p = a.producerAction;
      if (p) {
        steps.push({
          id: p.identifier,
          name: name('assemblyLineActions', p.identifier, p.name ?? a.identifier),
          kJ: p.powerKJ ?? 0,
          items: [...p.items.map((i) => ({ itemId: i.item, amount: i.amount })), ...p.fluids.map((f) => ({ itemId: f.element, amount: f.liters }))],
          ...(a.parentAction && { parent: a.parentAction }),
        });
      }
      for (const c of children.get(a.identifier) ?? []) visit(c);
    };
    for (const a of stage.actions) if (!a.parentAction || !stage.actions.some((x) => x.identifier === a.parentAction)) visit(a);
  }
  return steps;
}
