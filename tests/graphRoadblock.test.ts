import { cityMap, lowKeyIsland, lowKeyMap } from '../src/world/shippedMaps';
import { graphFromMap } from '../src/world/mapIsland';
import { describe, expect, it } from 'vitest';
import { graphRoadblockSpot } from '../src/systems/graphRoadblock';

describe('roadblocks on Low Key', () => {
  const island = lowKeyIsland();
  const g = island.graph;
  const p = { x: 0, z: 0, tx: 0, tz: 1 };
  const nowhere = { minX: 1e6, maxX: 1e6 + 1, minZ: 1e6, maxZ: 1e6 + 1 };

  it('blocks the road ahead, across it, on the road', () => {
    let found = 0;
    for (let e = 0; e < g.edges.length; e++) {
      g.centre(e, g.edges[e].length / 2, p);
      for (const sign of [1, -1]) {
        const spot = graphRoadblockSpot(g, p.x, p.z, p.tx * 25 * sign, p.tz * 25 * sign, nowhere);
        if (!spot) continue;
        found++;
        // Ahead of the player.
        const c = spot.cars[0];
        expect((c.x - p.x) * p.tx * sign + (c.z - p.z) * p.tz * sign).toBeGreaterThan(60);
        // The middle of the line is on a road.
        const m = spot.cars[0], n = spot.cars[1];
        expect(g.onRoad((m.x + n.x) / 2, (m.z + n.z) / 2)).toBe(true);
        // Across: each car's nose is at right angles (give or take the stagger) to the way the player's going.
        for (const car of spot.cars) expect(Math.abs(Math.sin(car.heading) * spot.dirX + Math.cos(car.heading) * spot.dirZ)).toBeLessThan(0.3);
      }
    }
    expect(found).toBeGreaterThan(4);
  });

  it('not when slow, or going across the road, or in view', () => {
    g.centre(0, g.edges[0].length / 2, p);
    expect(graphRoadblockSpot(g, p.x, p.z, p.tx * 5, p.tz * 5, nowhere)).toBeNull();
    expect(graphRoadblockSpot(g, p.x, p.z, p.tz * 25, -p.tx * 25, nowhere)).toBeNull();
    const everywhere = { minX: -1e6, maxX: 1e6, minZ: -1e6, maxZ: 1e6 };
    expect(graphRoadblockSpot(g, p.x, p.z, p.tx * 25, p.tz * 25, everywhere)).toBeNull();
  });

  it('never on a bridge to the other map, driving out along it or toward it', () => {
    const nowhere = { minX: 1e6, maxX: 1e6 + 1, minZ: 1e6, maxZ: 1e6 + 1 };
    for (const map of [lowKeyMap(), cityMap()]) {
      const g = graphFromMap(map);
      const linked = (e: number) => g.nodes[g.edges[e].a].linked || g.nodes[g.edges[e].b].linked;
      const bridges = g.edges.map((_, e) => e).filter(linked);
      // Low Key's two causeways (to the City, to Northridge), the City's one bridge.
      expect(bridges.length).toBe(map.id === 'lowkey' ? 2 : 1);
      const p = { x: 0, z: 0, tx: 0, tz: 1 };
      const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
      let tried = 0;
      // Every road near the bridge, every 10 m, both ways at speed.
      for (let e = 0; e < g.edges.length; e++) {
        for (let s = 5; s < g.edges[e].length - 5; s += 10) {
          g.centre(e, s, p);
          for (const sign of [1, -1]) {
            const spot = graphRoadblockSpot(g, p.x, p.z, p.tx * 30 * sign, p.tz * 30 * sign, nowhere);
            if (!spot) continue;
            tried++;
            for (const c of spot.cars) {
              const h = g.nearest(c.x, c.z, 12, hit);
              if (h && h.node < 0) expect(linked(h.edge)).toBe(false);
            }
          }
        }
      }
      expect(tried).toBeGreaterThan(20);
    }
  });
});
