import '@xyflow/react/dist/style.css';
import {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Panel,
  Position,
  ReactFlow,
  getBezierPath,
  useNodesInitialized,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { memo, useEffect, useMemo, useState } from 'react';
import { buildFlowGraph, type FlowNode } from '../core/graph';
import { HAND_TAG, type GameData, type Item } from '../core/model';
import type { SolveResult } from '../core/solver';
import { useT, type Messages } from '../i18n';
import { useUi } from '../state/ui';
import { getSolverClient } from '../worker/client';
import type { LayoutInput, Point } from '../worker/layout';
import { ItemIcon } from './components/ItemIcon';
import { itemOf } from './context';
import { useFormat } from './format';
import { PngExportButton } from './export/PngExportButton';
import { useCarriers } from './logistics';

export interface GraphViewProps {
  data: GameData;
  result: SolveResult;
}

type ItemKind = 'import' | 'target' | 'surplus';
type RecipeNode = Node<{ title: string; item: Item; machine: string }, 'recipe'>;
type ItemNode = Node<{ kind: ItemKind; item: Item; caption: string; rate: string }, 'item'>;
type FlowEdgeType = Edge<{ label: string; kind: 'item' | 'fluid' | 'target'; points: Point[]; labelAt?: Point }, 'flow'>;

const RECIPE_SIZE = { width: 236, height: 60 };
const ITEM_SIZE = { width: 196, height: 48 };
const LABEL_HEIGHT = 18;
// Rough width of 11px Inter text; ELK only needs it to reserve space.
const labelWidth = (text: string) => Math.ceil(text.length * 6.4 + 14);

const hidden = '!h-1 !w-1 !min-w-0 !border-0 !bg-transparent';

const RecipeCard = memo(function RecipeCard({ data }: NodeProps<RecipeNode>) {
  return (
    <div
      title={`${data.title}\n${data.machine}`}
      className="flex h-full cursor-pointer items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 shadow-sm hover:border-zinc-500"
    >
      <Handle type="target" position={Position.Left} isConnectable={false} className={hidden} />
      <ItemIcon item={data.item} size="md" />
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-zinc-100">{data.title}</div>
        <div className="truncate text-xs text-zinc-400">{data.machine}</div>
      </div>
      <Handle type="source" position={Position.Right} isConnectable={false} className={hidden} />
    </div>
  );
});

const ITEM_STYLES: Record<ItemKind, string> = {
  import: 'border-sky-800/80 bg-sky-950/60',
  target: 'border-accent bg-amber-950/50',
  surplus: 'border-dashed border-zinc-600 bg-zinc-900/60',
};

const ItemCard = memo(function ItemCard({ data }: NodeProps<ItemNode>) {
  return (
    <div
      title={`${data.caption}: ${data.item.name} ${data.rate}`}
      className={`flex h-full cursor-pointer items-center gap-2 rounded-full border px-3 hover:brightness-125 ${ITEM_STYLES[data.kind]}`}
    >
      {data.kind !== 'import' && <Handle type="target" position={Position.Left} isConnectable={false} className={hidden} />}
      <ItemIcon item={data.item} />
      <div className="min-w-0 leading-tight">
        <div className="truncate text-[10px] uppercase tracking-wide text-zinc-400">{data.caption}</div>
        <div className="truncate text-xs text-zinc-100">
          {data.item.name} <span className="text-zinc-400">{data.rate}</span>
        </div>
      </div>
      {data.kind === 'import' && <Handle type="source" position={Position.Right} isConnectable={false} className={hidden} />}
    </div>
  );
});

const EDGE_COLORS = { item: '#71717a', fluid: '#38bdf8', target: '#f59e0b' };

const FlowEdgeView = memo(function FlowEdgeView(props: EdgeProps<FlowEdgeType>) {
  const { data, markerEnd } = props;
  const pts = data?.points ?? [];
  let path: string;
  let label: Point;
  if (pts.length >= 2) {
    path = `M${pts.map((p) => `${p.x},${p.y}`).join('L')}`;
    label = data?.labelAt ?? pts[Math.floor(pts.length / 2)];
  } else {
    const [p, x, y] = getBezierPath(props);
    path = p;
    label = { x, y };
  }
  const color = EDGE_COLORS[data?.kind ?? 'item'];
  return (
    <>
      <BaseEdge path={path} markerEnd={markerEnd} style={{ stroke: color, strokeWidth: 1.5 }} />
      <EdgeLabelRenderer>
        <div
          className="pointer-events-none absolute rounded bg-zinc-950/90 px-1.5 text-[11px] leading-[18px] whitespace-nowrap text-zinc-300"
          style={{ transform: `translate(${label.x}px, ${label.y}px)`, border: `1px solid ${color}55` }}
        >
          {data?.label}
        </div>
      </EdgeLabelRenderer>
    </>
  );
});

const nodeTypes = { recipe: RecipeCard, item: ItemCard };
const edgeTypes = { flow: FlowEdgeView };

type Carriers = ReturnType<typeof useCarriers>;

/** Builds React Flow nodes and edges (without positions) and the matching ELK input. */
function toView(
  data: GameData,
  result: SolveResult,
  t: Messages,
  rate: (n: number) => string,
  mult: (n: number) => string,
  carriers: Carriers,
) {
  const graph = buildFlowGraph(data, result);
  const missing = new Set(result.warnings.flatMap((w) => (w.kind === 'imported-intermediate' ? [w.itemId] : [])));
  const caption = (n: Extract<FlowNode, { itemId: string }>) => {
    if (n.kind === 'target') return t.graphTarget;
    if (n.kind === 'surplus') return t.graphSurplus;
    if (data.items.get(n.itemId)?.isRaw) return t.sourceRaw;
    return missing.has(n.itemId) ? t.sourceMissing : t.sourceInput;
  };

  const kinds = new Map(graph.nodes.map((n) => [n.id, n.kind]));
  const nodes: (RecipeNode | ItemNode)[] = graph.nodes.map((n) => {
    if (n.kind === 'recipe') {
      const recipe = data.recipes.get(n.recipeId);
      const machine = data.machines.get(n.machineId);
      const isHand = machine?.tags.includes(HAND_TAG);
      return {
        id: n.id,
        type: 'recipe',
        position: { x: 0, y: 0 },
        ...RECIPE_SIZE,
        data: {
          title: recipe?.name ?? n.recipeId,
          item: itemOf(data, recipe?.outputs[0]?.itemId ?? n.recipeId),
          machine: `${mult(n.machines)} × ${isHand ? t.handCrafting : (machine?.name ?? n.machineId)}`,
        },
      };
    }
    return {
      id: n.id,
      type: 'item',
      position: { x: 0, y: 0 },
      ...ITEM_SIZE,
      data: { kind: n.kind, item: itemOf(data, n.itemId), caption: caption(n), rate: `${rate(n.perMin)}${t.perMinute}` },
    };
  });

  const edges: FlowEdgeType[] = graph.edges.map((e) => {
    const item = itemOf(data, e.itemId);
    const kind = kinds.get(e.target) === 'target' ? 'target' : item.isFluid ? 'fluid' : 'item';
    const c = carriers(e.perMin, item.isFluid);
    const via = c ? ` · ${mult(c.count)} × ${c.carrier.name}` : '';
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      type: 'flow',
      markerEnd: { type: MarkerType.ArrowClosed, color: EDGE_COLORS[kind], width: 14, height: 14 },
      data: { label: `${item.name} ${rate(e.perMin)}${t.perMinute}${via}`, kind, points: [] },
    };
  });

  const layoutInput: LayoutInput = {
    nodes: nodes.map((n) => ({ id: n.id, width: n.width!, height: n.height! })),
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      label: { width: labelWidth(e.data!.label), height: LABEL_HEIGHT },
    })),
  };
  return { nodes, edges, layoutInput };
}

/** Fits the viewport whenever a new layout is shown. */
function FitOnChange({ token }: { token: unknown }) {
  const { fitView } = useReactFlow();
  const ready = useNodesInitialized();
  useEffect(() => {
    if (ready) void fitView({ padding: 0.08, duration: 200, minZoom: 0.55 });
  }, [token, ready, fitView]);
  return null;
}

/** Production graph: recipe runs and item flows, laid out by ELK in the worker. */
export function GraphView({ data, result }: GraphViewProps) {
  const t = useT();
  const f = useFormat();
  const carriers = useCarriers();
  const view = useMemo(() => {
    const compact = new Intl.NumberFormat(f.lang === 'de' ? 'de-DE' : 'en-US', {
      notation: 'compact',
      maximumFractionDigits: 1,
    });
    const rate = (n: number) => (n >= 10000 ? compact.format(n) : f.num(n));
    const mult = (n: number) => f.num(n);
    return toView(data, result, t, rate, mult, carriers);
  }, [data, result, t, f, carriers]);

  const [shown, setShown] = useState<{ nodes: (RecipeNode | ItemNode)[]; edges: FlowEdgeType[] }>();
  const [error, setError] = useState<string>();
  // The PNG export needs every node in the DOM, not only the visible ones.
  const [renderAll, setRenderAll] = useState(false);
  const openItem = useUi((s) => s.openItem);

  useEffect(() => {
    let current = true;
    getSolverClient()
      .layout(view.layoutInput)
      .then((out) => {
        if (!current) return;
        setError(undefined);
        setShown({
          nodes: view.nodes.map((n) => ({ ...n, position: out.nodes[n.id] ?? n.position })),
          edges: view.edges.map((e) => {
            const route = out.edges[e.id];
            return route ? { ...e, data: { ...e.data!, points: route.points, labelAt: route.label } } : e;
          }),
        });
      })
      .catch((e: unknown) => current && setError(String(e)));
    return () => {
      current = false;
    };
  }, [view]);

  if (error) return <p className="p-4 text-sm text-red-400">{error}</p>;
  if (!shown) return <p className="p-4 text-sm text-zinc-500">{t.solving}</p>;

  return (
    <ReactFlow
      nodes={shown.nodes}
      edges={shown.edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      forceColorMode="dark"
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      onlyRenderVisibleElements={!renderAll}
      onNodeClick={(_, node) => openItem(node.data.item.id)}
      minZoom={0.05}
      maxZoom={2}
      fitView
      fitViewOptions={{ minZoom: 0.55 }}
      className="!bg-zinc-950"
    >
      <Background color="#27272a" gap={24} />
      <Controls showInteractive={false} />
      <FitOnChange token={shown} />
      <Panel position="top-right">
        <PngExportButton onRenderAll={setRenderAll} />
      </Panel>
    </ReactFlow>
  );
}
