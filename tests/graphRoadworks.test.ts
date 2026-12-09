import { describe, expect, it } from 'vitest';
import { WORKS_EDGE, placeGraphRoadworks } from '../src/world/roadworks';
import { RoadGraph, laneEdge, type RoadHit } from '../src/world/roadGraph';
import type { Placer } from '../src/world/kerbs';
import { mulberry32 } from '../src/world/random';

// Road works on a map's roads: at the kerb of City-sized streets, outside the lane.
describe('road works on a graph map', () => {
  // A long two-way 16 m street (one lane each way), a narrow 10 m lane and a main road.
  const g = new RoadGraph(
    [{ x: 0, z: 0 }, { x: 0, z: 2000 }, { x: 100, z: 0 }, { x: 100, z: 2000 }, { x: 200, z: 0 }, { x: 200, z: 2000 }],
    [
      { a: 0, b: 1, kind: 'street', width: 16, lanes: 1 },
      { a: 2, b: 3, kind: 'street', width: 10, lanes: 1 },
      { a: 4, b: 5, kind: 'street', width: 16, lanes: 1, major: true },
    ],
  );
  const put: Array<{ kind: string; x: number; z: number }> = [];
  const placer: Placer = { clear: () => true, clearRoad: () => true, put: (kind, x, z) => put.push({ kind, x, z }), claim: () => {} };
  const sites = placeGraphRoadworks(g, mulberry32(4), placer);

  it('go on the wide minor street only, a few per km, apart', () => {
    expect(sites.length).toBeGreaterThanOrEqual(2);
    for (const s of sites) expect(laneEdge(s.lane!)).toBe(0);
    expect(put.every((p) => Math.abs(p.x) < 8.1)).toBe(true);
  });

  it('keep their barrels outside the lane, on the kerb side', () => {
    const hit: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
    const barrels = put.filter((p) => p.kind === 'traffic_barrel');
    expect(barrels.length).toBeGreaterThan(0);
    for (const b of barrels) expect(Math.abs(g.nearest(b.x, b.z, 20, hit)!.lateral)).toBeCloseTo(WORKS_EDGE, 1);
  });
});
