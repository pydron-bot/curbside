import { describe, expect, it } from 'vitest';
import { buildIslandWorld } from '../src/world/islandWorld';
import { lowKeyMap } from '../src/world/shippedMaps';
import { buildWalks } from '../src/systems/sidewalks';
import { offRoad } from '../src/game/scenes/gathering';
import { crowdSpot } from '../src/world/streetSpots';
import { SIDEWALK_W } from '../src/world/lowKey';

describe("A ring of onlookers on Low Key's 3 m sidewalks", () => {
  const { island } = buildIslandWorld(lowKeyMap());
  const g = island.graph;
  const walks = buildWalks(g, SIDEWALK_W / 2);

  it('stays off the road, lining the kerb on its own side, facing the middle', () => {
    const spot = { x: 0, z: 0, heading: 0 };
    let rings = 0;
    let pulled = 0;
    for (const k of walks.walks) {
      for (let i = 0; i < k.xs.length; i += 25) {
        const x = k.xs[i], z = k.zs[i];
        if (g.onRoad(x, z)) continue;
        rings++;
        for (let n = 0; n < 7; n++) {
          crowdSpot(x, z, 3.2, n, spot);
          const was = g.onRoad(spot.x, spot.z);
          offRoad(g, x, z, spot);
          if (was) pulled++;
          expect(g.onRoad(spot.x, spot.z)).toBe(false);
          expect(Math.abs(Math.atan2(Math.sin(spot.heading - Math.atan2(x - spot.x, z - spot.z)), 1))).toBeLessThan(1e-6);
          // Not flung across the road: still near the ring.
          expect(Math.hypot(spot.x - x, spot.z - z)).toBeLessThan(4.5);
        }
      }
    }
    expect(rings).toBeGreaterThan(20);
    expect(pulled).toBeGreaterThan(10);
  });
});
