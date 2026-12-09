import { describe, expect, it } from 'vitest';
import { laneHooks } from '../src/systems/laneDriver';
import { onLanes, useLanes } from '../src/systems/traffic';
import { policeSpawnPoint } from '../src/systems/police';
import { GraphSignals } from '../src/world/graphSignals';
import { RoadGraph } from '../src/world/roadGraph';
import { mulberry32 } from '../src/world/random';

// On a road graph, spawns take the lane nearest the sampled point itself, not the
// grid's 64 m lattice clamped to ±512 m: a town far out on a 2 km map gets police too.
describe('spawns on a graph map', () => {
  // A loop of streets round (850, 650), well past the grid's ±512 m.
  const cx = 850, cz = 650, r = 120;
  const g = new RoadGraph(
    [
      { x: cx - r, z: cz - r },
      { x: cx + r, z: cz - r },
      { x: cx + r, z: cz + r },
      { x: cx - r, z: cz + r },
    ],
    [0, 1, 2, 3].map((i) => ({ a: i, b: (i + 1) % 4, kind: 'street' as const, width: 12, lanes: 1, speed: 12 })),
  );
  useLanes(laneHooks(g, new GraphSignals(g)));

  it('are on its lanes, out of view, in range', () => {
    expect(onLanes()).toBe(true);
    const rand = mulberry32(5);
    const px = cx - r, pz = cz;
    const view = { minX: px - 30, minZ: pz - 20, maxX: px + 30, maxZ: pz + 20 };
    let got = 0;
    for (let i = 0; i < 20; i++) {
      const s = policeSpawnPoint(px, pz, 0, 0, view, rand, () => false);
      if (!s) continue;
      got++;
      expect(g.onRoad(s.x, s.z)).toBe(true);
      expect(Math.hypot(s.x - px, s.z - pz)).toBeGreaterThan(60);
    }
    expect(got).toBeGreaterThan(10);
  });
});
