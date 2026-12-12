import { expect, it } from 'vitest';
import { layoutGraph } from '../src/worker/layout';

it('lays out nodes left to right with edge routes', async () => {
  const size = { width: 100, height: 40 };
  const out = await layoutGraph({
    nodes: [{ id: 'a', ...size }, { id: 'b', ...size }, { id: 'c', ...size }],
    edges: [
      { id: 'ab', source: 'a', target: 'b', label: { width: 60, height: 16 } },
      { id: 'bc', source: 'b', target: 'c' },
    ],
  });
  expect(out.nodes.a.x).toBeLessThan(out.nodes.b.x);
  expect(out.nodes.b.x).toBeLessThan(out.nodes.c.x);
  expect(out.edges.ab.points.length).toBeGreaterThanOrEqual(2);
  // The label sits between the two layers.
  const label = out.edges.ab.label!;
  expect(label.x).toBeGreaterThanOrEqual(out.nodes.a.x + size.width);
  expect(label.x + 60).toBeLessThanOrEqual(out.nodes.b.x);
  expect(out.edges.bc.label).toBeUndefined();
});
