import { describe, expect, it } from 'vitest';
import { packsPerMinPerServer, researchNeed } from '../src/core/research';
import { v1FixtureData } from './loadFixture';

describe('research calculator', () => {
  const data = v1FixtureData('de');
  const projects = data.research ?? [];

  it('reads research projects with time per pack and cost', () => {
    expect(projects.length).toBeGreaterThan(100);
    expect(new Set(projects.map((p) => p.secondsPerPack)).size).toBeGreaterThan(3);
    for (const p of projects) expect(p.cost.length).toBeGreaterThan(0);
    // German names come from the localization.
    expect(projects.some((p) => /[äöüÄÖÜ]|Forschung/.test(p.name))).toBe(true);
  });

  it('converts between servers and packs per minute', () => {
    const p = { id: 'x', name: 'X', secondsPerPack: 30, cost: [{ itemId: 'a', amount: 60 }, { itemId: 'b', amount: 60 }] };
    expect(packsPerMinPerServer(p)).toBe(2);
    expect(researchNeed(p, { servers: 5 })).toEqual({ servers: 5, packsPerMin: 10, minutes: 6 });
    expect(researchNeed(p, { packsPerMin: 3 })).toEqual({ servers: 1.5, packsPerMin: 3, minutes: 20 });
    expect(researchNeed(p, { servers: 0 }).minutes).toBe(Infinity);
  });
});
