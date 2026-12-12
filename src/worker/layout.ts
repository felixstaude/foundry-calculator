import ELK from 'elkjs/lib/elk.bundled.js';
import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api';

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface LayoutInput {
  nodes: ({ id: string } & Size)[];
  /** A label size reserves room for the edge label between layers. */
  edges: { id: string; source: string; target: string; label?: Size }[];
}

export interface LayoutOutput {
  /** Top-left corner per node. */
  nodes: Record<string, Point>;
  /** Route from source to target, and the label's top-left corner. */
  edges: Record<string, { points: Point[]; label?: Point }>;
}

const OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.layered.spacing.nodeNodeBetweenLayers': '60',
  'elk.spacing.nodeNode': '24',
  'elk.spacing.edgeEdge': '10',
  'elk.spacing.edgeLabel': '4',
  'elk.edgeLabels.placement': 'CENTER',
  'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
};

let elk: InstanceType<typeof ELK> | undefined;

/**
 * Inside a web worker, the bundled ELK replaces self.onmessage with its own dispatcher the first
 * time it is constructed, which would swallow the solver's requests. Keep the existing handler.
 */
function createElk() {
  const scope = globalThis as { onmessage?: unknown };
  const handler = scope.onmessage;
  const instance = new ELK();
  scope.onmessage = handler;
  return instance;
}

export async function layoutGraph(input: LayoutInput): Promise<LayoutOutput> {
  elk ??= createElk();
  const graph: ElkNode = {
    id: 'root',
    layoutOptions: OPTIONS,
    children: input.nodes.map((n) => ({ id: n.id, width: n.width, height: n.height })),
    edges: input.edges.map(
      (e): ElkExtendedEdge => ({
        id: e.id,
        sources: [e.source],
        targets: [e.target],
        // ELK skips labels with empty text, so give it a placeholder; only the size matters.
        labels: e.label ? [{ id: `${e.id}#label`, text: '_', ...e.label }] : undefined,
      }),
    ),
  };
  const out = await elk.layout(graph);

  const nodes: LayoutOutput['nodes'] = {};
  for (const n of out.children ?? []) nodes[n.id] = { x: n.x ?? 0, y: n.y ?? 0 };
  const edges: LayoutOutput['edges'] = {};
  for (const e of (out.edges ?? []) as ElkExtendedEdge[]) {
    const points = (e.sections ?? []).flatMap((s) => [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]);
    const l = e.labels?.[0];
    edges[e.id] = { points, label: l ? { x: l.x ?? 0, y: l.y ?? 0 } : undefined };
  }
  return { nodes, edges };
}
