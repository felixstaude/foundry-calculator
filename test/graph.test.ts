import { describe, expect, it } from 'vitest';
import { buildFlowGraph, type FlowGraph } from '../src/core/graph';
import type { SolveResult } from '../src/core/solver';
import { fixtureData } from './loadFixture';
import { miniData, solve } from './helpers';

/** Per item: outflow of every supplier and inflow of every consumer match the solution. */
function expectConserved(g: FlowGraph) {
  const out = new Map<string, number>();
  const into = new Map<string, number>();
  for (const e of g.edges) {
    const k = (n: string) => `${n}|${e.itemId}`;
    out.set(k(e.source), (out.get(k(e.source)) ?? 0) + e.perMin);
    into.set(k(e.target), (into.get(k(e.target)) ?? 0) + e.perMin);
  }
  for (const n of g.nodes) {
    if (n.kind === 'import') expect(out.get(`${n.id}|${n.itemId}`), n.id).toBeCloseTo(n.perMin, 6);
    if (n.kind === 'target' || n.kind === 'surplus') expect(into.get(`${n.id}|${n.itemId}`), n.id).toBeCloseTo(n.perMin, 6);
  }
  return { out, into };
}

describe('buildFlowGraph', () => {
  const chain = miniData([
    { id: 'plate', timeMs: 3000, inputs: [['ore', 1]], outputs: [['plate', 1], ['slag', 0.5]], tags: ['smelter'] },
    { id: 'gear', timeMs: 6000, inputs: [['plate', 2]], outputs: [['gear', 1]], tags: ['assembler'] },
    { id: 'seed', timeMs: 6000, inputs: [['seed', 1]], outputs: [['seed', 3]], tags: ['smelter'] },
  ]);

  it('builds nodes and edges for a simple chain', async () => {
    const r = await solve(chain, { targets: [{ itemId: 'gear', rate: 30 }, { itemId: 'plate', rate: 10 }] });
    const g = buildFlowGraph(chain, r);
    const kinds = g.nodes.map((n) => n.id).sort();
    expect(kinds).toEqual(['import:ore', 'recipe:gear', 'recipe:plate', 'surplus:slag', 'target:gear', 'target:plate']);
    const edge = (s: string, t: string) => g.edges.find((e) => e.source === s && e.target === t)?.perMin;
    expect(edge('import:ore', 'recipe:plate')).toBeCloseTo(70);
    expect(edge('recipe:plate', 'recipe:gear')).toBeCloseTo(60);
    expect(edge('recipe:plate', 'target:plate')).toBeCloseTo(10);
    expect(edge('recipe:plate', 'surplus:slag')).toBeCloseTo(35);
    expect(edge('recipe:gear', 'target:gear')).toBeCloseTo(30);
    expectConserved(g);
  });

  it('splits supply proportionally across demand', () => {
    // 30 plates made + 10 imported feed 20 into gears and 20 into the target.
    const result: SolveResult = {
      status: 'optimal',
      warnings: [],
      runs: [
        { recipeId: 'plate', machineId: 'smelter@1', craftsPerMin: 30, machines: 1.5, inputs: [{ itemId: 'ore', perMin: 30 }], outputs: [{ itemId: 'plate', perMin: 30 }] },
        { recipeId: 'gear', machineId: 'assembler@2', craftsPerMin: 10, machines: 1, inputs: [{ itemId: 'plate', perMin: 20 }], outputs: [{ itemId: 'gear', perMin: 10 }] },
      ],
      items: [
        { itemId: 'ore', produced: 0, consumed: 30, imported: 30, surplus: 0, target: 0 },
        { itemId: 'plate', produced: 30, consumed: 20, imported: 10, surplus: 0, target: 20 },
        { itemId: 'gear', produced: 10, consumed: 0, imported: 0, surplus: 0, target: 10 },
      ],
    };
    const g = buildFlowGraph(chain, result);
    const plates = Object.fromEntries(g.edges.filter((e) => e.itemId === 'plate').map((e) => [`${e.source}>${e.target}`, e.perMin]));
    expect(plates).toEqual({
      'recipe:plate>recipe:gear': 15,
      'recipe:plate>target:plate': 15,
      'import:plate>recipe:gear': 5,
      'import:plate>target:plate': 5,
    });
    expectConserved(g);
  });

  it('nets self-consuming runs without self-loops', async () => {
    const r = await solve(chain, { targets: [{ itemId: 'seed', rate: 20 }] });
    const g = buildFlowGraph(chain, r);
    expect(g.nodes.some((n) => n.id === 'recipe:seed')).toBe(true);
    expect(g.edges.every((e) => e.source !== e.target)).toBe(true);
    expectConserved(g);
  });

  it('conserves every item on a large game plan', async () => {
    const data = fixtureData();
    const targets = ['_base_admin_bot_i', '_base_energy_cell', '_base_cpu', '_base_xf_steel_beams'].map((itemId) => ({
      itemId,
      rate: 7,
    }));
    const r = await solve(data, { targets });
    const g = buildFlowGraph(data, r);
    const { out, into } = expectConserved(g);
    // Recipe runs send out their net output and receive their net input, per item.
    for (const run of r.runs) {
      const id = `recipe:${run.recipeId}`;
      const net = new Map<string, number>();
      for (const f of run.outputs) net.set(f.itemId, (net.get(f.itemId) ?? 0) + f.perMin);
      for (const f of run.inputs) net.set(f.itemId, (net.get(f.itemId) ?? 0) - f.perMin);
      for (const [item, v] of net) {
        if (Math.abs(v) < 1e-9) continue;
        const actual = v > 0 ? out.get(`${id}|${item}`) : into.get(`${id}|${item}`);
        expect(actual, `${id} ${item}`).toBeCloseTo(Math.abs(v), 6);
      }
    }
    expect(new Set(g.edges.map((e) => e.id)).size).toBe(g.edges.length);
    expect(new Set(g.nodes.map((n) => n.id)).size).toBe(g.nodes.length);
  });
});
