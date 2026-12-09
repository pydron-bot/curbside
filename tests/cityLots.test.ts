import { describe, expect, test } from 'vitest';
import { cityBuildings, lotRect, sideOf, urbanZones } from '../src/world/cityLots';
import { islandFromMap } from '../src/world/mapIsland';
import { CITY_MAP } from '../src/world/shippedMaps';
import type { Lot } from '../src/world/lowKey';

describe('a map city', () => {
  const island = islandFromMap(CITY_MAP);
  const buildings = cityBuildings(island);

  test('a quarter-turned lot swaps its frontage and depth, and faces its turn', () => {
    const lot = { x: 10, z: 20, w: 8, d: 4, rot: Math.PI / 2 } as Lot;
    expect(lotRect(lot)).toEqual({ minX: 8, minZ: 16, maxX: 12, maxZ: 24 });
    expect(lotRect({ ...lot, rot: 0 })).toEqual({ minX: 6, minZ: 18, maxX: 14, maxZ: 22 });
    expect([0, Math.PI / 2, Math.PI, -Math.PI / 2].map(sideOf)).toEqual([2, 1, 0, 3]);
  });

  test('every styled lot is a building; the station and hospital face the way their lots turn', () => {
    expect(buildings.length).toBe(island.lots.filter((l) => l.style).length);
    expect(buildings.length).toBeGreaterThan(1000);
    for (const civic of ['police', 'hospital'] as const) {
      const lot = island.lots.find((l) => l.kind === civic)!;
      const b = buildings.find((b) => b.civic === civic)!;
      expect(b.front, civic).toBe(sideOf(lot.rot));
    }
  });

  test('most buildings front a street, and inner ones mostly don\'t on every side', () => {
    const fronting = buildings.filter((b) => b.street).length;
    expect(fronting / buildings.length).toBeGreaterThan(0.9);
    const allFour = buildings.filter((b) => b.street === 15).length;
    expect(allFour / buildings.length).toBeLessThan(0.1);
  });

  test('city grounds are zones; land is not', () => {
    const zones = urbanZones(island.shapes, island.seed);
    const kinds = new Set(zones.map((z) => z.kind));
    expect(kinds.has(0)).toBe(true);
    expect(zones.filter((z) => z.kind > 0).every((z) => z.rect)).toBe(true);
  });
});
