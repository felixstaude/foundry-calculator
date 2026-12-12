import type { GameData, ItemId, MachineId, RecipeId } from './model';
import type { SolveResult } from './solver';

/** One recipe run, or an item entering (import) or leaving (target, surplus) the factory. */
export type FlowNode =
  | { id: string; kind: 'recipe'; recipeId: RecipeId; machineId: MachineId; machines: number; craftsPerMin: number }
  | { id: string; kind: 'import' | 'target' | 'surplus'; itemId: ItemId; perMin: number };

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  itemId: ItemId;
  perMin: number;
}

export interface FlowGraph {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

interface Share {
  node: string;
  perMin: number;
}

const EPS = 1e-9;

export const recipeNodeId = (recipeId: RecipeId) => `recipe:${recipeId}`;
const itemNodeId = (kind: 'import' | 'target' | 'surplus', itemId: ItemId) => `${kind}:${itemId}`;

/**
 * Builds the flow graph of a solution. Each item's supply (producing runs + import) is split across
 * its demand (consuming runs + target + surplus) in proportion to the amounts, so every supplier
 * sends the same item mix to every consumer. A run that consumes its own output (seeds, biomass)
 * only contributes its net amount, which avoids self-loops.
 */
export function buildFlowGraph(_data: GameData, result: SolveResult): FlowGraph {
  const nodes: FlowNode[] = [];
  const supply = new Map<ItemId, Share[]>();
  const demand = new Map<ItemId, Share[]>();
  const push = (map: Map<ItemId, Share[]>, itemId: ItemId, node: string, perMin: number) => {
    if (perMin <= EPS) return;
    const list = map.get(itemId);
    if (list) list.push({ node, perMin });
    else map.set(itemId, [{ node, perMin }]);
  };

  for (const run of result.runs) {
    const id = recipeNodeId(run.recipeId);
    const { recipeId, machineId, machines, craftsPerMin } = run;
    nodes.push({ id, kind: 'recipe', recipeId, machineId, machines, craftsPerMin });
    const net = new Map<ItemId, number>();
    for (const f of run.outputs) net.set(f.itemId, (net.get(f.itemId) ?? 0) + f.perMin);
    for (const f of run.inputs) net.set(f.itemId, (net.get(f.itemId) ?? 0) - f.perMin);
    for (const [itemId, v] of net) {
      if (v > 0) push(supply, itemId, id, v);
      else push(demand, itemId, id, -v);
    }
  }

  for (const b of result.items) {
    for (const kind of ['import', 'target', 'surplus'] as const) {
      const perMin = b[kind === 'import' ? 'imported' : kind];
      if (perMin <= EPS) continue;
      const id = itemNodeId(kind, b.itemId);
      nodes.push({ id, kind, itemId: b.itemId, perMin });
      push(kind === 'import' ? supply : demand, b.itemId, id, perMin);
    }
  }

  const edges: FlowEdge[] = [];
  for (const [itemId, sources] of supply) {
    const sinks = demand.get(itemId) ?? [];
    const total = sources.reduce((s, x) => s + x.perMin, 0);
    for (const src of sources) {
      for (const dst of sinks) {
        const perMin = (src.perMin * dst.perMin) / total;
        if (perMin <= EPS) continue;
        edges.push({ id: `${src.node}>${dst.node}>${itemId}`, source: src.node, target: dst.node, itemId, perMin });
      }
    }
  }
  return { nodes, edges };
}
