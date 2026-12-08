import { describe, expect, it } from 'vitest';
import { generateLowKey } from '../src/world/lowKey';
import { graphRoute } from '../src/ui/graphRoute';

describe('the radar route on Low Key', () => {
  const island = generateLowKey(1337);
  const g = island.graph;
  const out: number[] = [];
  const p = { x: 0, z: 0, tx: 0, tz: 1 };

  it('follows the roads from one end of the island to the other', () => {
    // From the spawn to the far end of the longest edge.
    let far = 0;
    for (let e = 0; e < g.edges.length; e++) if (g.edges[e].kind !== 'causeway') far = e;
    g.centre(far, g.edges[far].length / 2, p);
    const s = island.spawn;
    const n = graphRoute(g, s.x, s.z, p.x, p.z, out);
    expect(n).toBeGreaterThan(4);
    expect(out[0]).toBe(s.x);
    expect(out[2 * n - 2]).toBeCloseTo(p.x);
    // Every point but the ends is on a road, and no hop jumps far.
    for (let i = 1; i < n - 1; i++) expect(g.onRoad(out[2 * i], out[2 * i + 1]), `point ${i}`).toBe(true);
    for (let i = 1; i < n; i++) expect(Math.hypot(out[2 * i] - out[2 * i - 2], out[2 * i + 1] - out[2 * i - 1])).toBeLessThan(60);
  });

  it('is no longer than a few times the straight line', () => {
    const s = island.spawn;
    for (let e = 0; e < g.edges.length; e += 3) {
      g.centre(e, g.edges[e].length / 3, p);
      const n = graphRoute(g, s.x, s.z, p.x, p.z, out);
      let len = 0;
      for (let i = 1; i < n; i++) len += Math.hypot(out[2 * i] - out[2 * i - 2], out[2 * i + 1] - out[2 * i - 1]);
      expect(len, `edge ${e}`).toBeLessThan(Math.hypot(p.x - s.x, p.z - s.z) * 3 + 60);
    }
  });

  it('is a straight line off the roads', () => {
    const b = island.bounds;
    expect(graphRoute(g, b.minX, b.minZ, b.maxX, b.maxZ, out)).toBe(2);
  });
});
