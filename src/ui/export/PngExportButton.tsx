import { getNodesBounds, getViewportForBounds, useReactFlow } from '@xyflow/react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { download } from './download';

const PADDING = 40;
/** Browsers fail on very large canvases; huge graphs are scaled down to this edge length. */
const MAX_EDGE = 8000;

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

/**
 * Renders the whole graph (not just the visible part) to a PNG, as documented by React Flow:
 * fit the node bounds into an image-sized viewport and snapshot `.react-flow__viewport` with html-to-image.
 */
export function PngExportButton({ onRenderAll }: { onRenderAll(all: boolean): void }) {
  const t = useT();
  const { getNodes } = useReactFlow();
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');

  const run = async () => {
    setState('busy');
    onRenderAll(true);
    try {
      const { toPng } = await import('html-to-image');
      await nextFrame();
      const viewport = document.querySelector<HTMLElement>('.react-flow__viewport');
      if (!viewport) throw new Error('no viewport');
      const bounds = getNodesBounds(getNodes());
      const zoom = Math.min(1, MAX_EDGE / (Math.max(bounds.width, bounds.height) + 2 * PADDING));
      const width = Math.ceil(bounds.width * zoom + 2 * PADDING);
      const height = Math.ceil(bounds.height * zoom + 2 * PADDING);
      const vp = getViewportForBounds(bounds, width, height, zoom, zoom, `${PADDING}px`);
      const url = await toPng(viewport, {
        backgroundColor: '#09090b',
        width,
        height,
        pixelRatio: 1,
        style: { width: `${width}px`, height: `${height}px`, transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})` },
      });
      download('foundry-graph.png', url);
      setState('idle');
    } catch {
      setState('failed');
    } finally {
      onRenderAll(false);
    }
  };

  return (
    <button
      type="button"
      title={t.exportPngTitle}
      aria-label={t.exportPngTitle}
      disabled={state === 'busy'}
      className="rounded border border-zinc-700 bg-zinc-900/90 px-2 py-1 text-xs text-zinc-300 shadow hover:bg-zinc-800 disabled:opacity-60"
      onClick={run}
    >
      {state === 'failed' ? t.exportFailed : `⤓ ${t.exportPng}`}
    </button>
  );
}
