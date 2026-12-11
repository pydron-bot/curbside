import { describe, expect, it } from 'vitest';
import { districtAt } from '../src/world/districts';
import { inRect } from '../src/world/islandExtras';
import { islandShopSpots } from '../src/world/islandSpots';
import { buildIslandWorld } from '../src/world/islandWorld';
import { lowKeyMap } from '../src/world/shippedMaps';
import { SpotGrid, inFrontOf, shopSpots, useShopSpots, type ShopSpot } from '../src/world/shopSpots';

describe('shop spots', () => {
  // A map's shop doors (Low Key's: world/islandSpots.ts), as the scenes get them.
  const world = buildIslandWorld(lowKeyMap());
  useShopSpots(islandShopSpots(world.island, districtAt));
  const spots = shopSpots();

  it('one at each shop door, outside its building', () => {
    expect(spots.length).toBeGreaterThan(10);
    for (const s of spots) expect(world.city.obstacles.some((o) => o.obb && inRect(o, s.x, s.z, 0))).toBe(false);
  });
  it('the grid finds the nearest spot that suits, same as a scan', () => {
    const grid = new SpotGrid(spots);
    for (const [x, z] of [
      [0, 0],
      [200, -150],
      [-300, 260],
      [480, 480],
    ]) {
      const ok = (i: number) => spots[i].neon || i % 2 === 0;
      const got = grid.nearest(x, z, 60, ok);
      let want = -1;
      let best = 60 * 60;
      spots.forEach((s, i) => {
        const d = (s.x - x) ** 2 + (s.z - z) ** 2;
        if (d < best && ok(i)) {
          best = d;
          want = i;
        }
      });
      expect(got).toBe(want);
    }
    expect(grid.nearest(5000, 5000, 30, () => true)).toBe(-1);
  });

  it('in front of: along its pavement, not round the corner or inside', () => {
    // A shopfront on a pavement (no car park in front).
    const s: ShopSpot = { x: 10, z: 20, outX: 0, outZ: -1, alongX: 1, alongZ: 0, half: 2, neon: false, district: 'downtown' };
    expect(inFrontOf(s, s.x + s.outX * 2 + s.alongX * 8, s.z + s.outZ * 2 + s.alongZ * 8, 12)).toBe(true);
    expect(inFrontOf(s, s.x + s.alongX * 14, s.z + s.alongZ * 14, 12)).toBe(false);
    expect(inFrontOf(s, s.x - s.outX * 3, s.z - s.outZ * 3, 12)).toBe(false);
    expect(inFrontOf(s, s.x + s.outX * 9, s.z + s.outZ * 9, 12)).toBe(false);
  });

  it("hand back the map's doors while they're in use, with their car parks in front", () => {
    const door: ShopSpot = { x: 0, z: 0, outX: 0, outZ: 1, alongX: 1, alongZ: 0, half: 1.6, neon: true, late: true, apron: 16, district: 'downtown' };
    useShopSpots([door]);
    try {
      expect(shopSpots()).toEqual([door]);
      // Across the car park to the sidewalk is in front of it; past the road isn't.
      expect(inFrontOf(door, 1, 14, 12)).toBe(true);
      expect(inFrontOf(door, 1, 17, 12)).toBe(false);
    } finally {
      useShopSpots(null);
    }
    expect(shopSpots()).toEqual([]);
  });
});
