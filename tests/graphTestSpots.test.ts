import { afterAll, describe, expect, it } from 'vitest';
import { snapOnFoot, snapToLane, spawnBeside, walkable } from '../src/game/testSpots';
import { useWalks } from '../src/systems/crowd';
import { buildWalks } from '../src/systems/sidewalks';
import { useKerbs } from '../src/world/kerbside';
import { SIDEWALK_W } from '../src/world/lowKey';
import { RoadGraph, type RoadHit } from '../src/world/roadGraph';

// The TEST menu's teleports on a map's roads: onto its sidewalks and lanes, not the grid's.
describe('test teleports on a graph map', () => {
  // A diagonal 12 m street far from the grid's lines.
  const g = new RoadGraph([{ x: 1000, z: 1000 }, { x: 1200, z: 1200 }], [{ a: 0, b: 1, kind: 'street', width: 12 }]);
  useKerbs({ graph: g, doors: [] });
  useWalks(buildWalks(g, SIDEWALK_W / 2));
  afterAll(() => {
    useKerbs(null);
    useWalks(null);
  });
  const free = () => true;
  const hit: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };

  it('on foot, a spot off the street steps out to its sidewalk', () => {
    expect(walkable(1100, 1100)).toBe(true);
    expect(walkable(1130, 1070)).toBe(false);
    const s = snapOnFoot(1130, 1070, free)!;
    expect(walkable(s.x, s.z)).toBe(true);
    expect(Math.abs(g.nearest(s.x, s.z, 20, hit)!.lateral)).toBeGreaterThan(5);
  });

  it('with a car, onto the near lane facing its way', () => {
    const s = snapToLane(1110, 1090, free)!;
    const h = g.nearest(s.x, s.z, 20, hit)!;
    expect(Math.abs(Math.abs(h.lateral) - 3)).toBeLessThan(0.1);
    // Keeping right: 3 m to its left (right of h is (−cos h, sin h)) is the road's middle.
    const mid = g.nearest(s.x + Math.cos(s.heading) * 3, s.z - Math.sin(s.heading) * 3, 20, hit)!;
    expect(Math.abs(mid.lateral)).toBeLessThan(0.1);
    const b = spawnBeside(1100, 1100, 0, free)!;
    expect(g.onRoad(b.x, b.z)).toBe(true);
  });
});
