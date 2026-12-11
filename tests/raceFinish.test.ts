import { describe, expect, it } from 'vitest';
import { buildIslandWorld } from '../src/world/islandWorld';
import { lowKeyMap } from '../src/world/shippedMaps';
import { finishLine, overLine } from '../src/game/scenes/streetRaces';

describe("Low Key's street races finish at a line", () => {
  const { island } = buildIslandWorld(lowKeyMap());
  const g = island.graph;

  it('puts the line across the middle of a long enough road, 280–520 m on, the leader\'s way', () => {
    let found = 0;
    for (const [x, z, h] of [[0, 0, 0], [0, 0, Math.PI / 2], [-200, 20, Math.PI / 2], [200, -20, -Math.PI / 2]] as const) {
      const f = finishLine(g, x, z, h);
      if (!f) continue;
      found++;
      const d = Math.hypot(f.x - x, f.z - z);
      expect(d).toBeGreaterThanOrEqual(280);
      expect(d).toBeLessThanOrEqual(520);
      expect(((f.x - x) * Math.sin(h) + (f.z - z) * Math.cos(h)) / d).toBeGreaterThan(0);
      expect(Math.hypot(f.tx, f.tz)).toBeCloseTo(1, 3);
      // On a road, not at a junction.
      const hit = g.nearest(f.x, f.z, 5, { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 });
      expect(hit?.node).toBe(-1);
    }
    expect(found).toBeGreaterThanOrEqual(2);
  });

  it('is over only on the line, within the road', () => {
    const f = { x: 10, z: 0, tx: 0, tz: 1, half: 6 };
    expect(overLine(f, 10, 0)).toBe(true);
    expect(overLine(f, 14, 1.5)).toBe(true);
    expect(overLine(f, 10, 4)).toBe(false);
    expect(overLine(f, 10, -4)).toBe(false);
    expect(overLine(f, 17, 0)).toBe(false);
  });
});
