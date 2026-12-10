import { describe, expect, test } from 'vitest';
import { cityBuildings, lotRect, sideOf, urbanZones } from '../src/world/cityLots';
import { islandFromMap } from '../src/world/mapIsland';
import { cityMap } from '../src/world/shippedMaps';
import type { Lot } from '../src/world/lowKey';
import { buildIslandWorld } from '../src/world/islandWorld';
import { mapContent } from '../src/game/content';

describe('a map city', () => {
  const island = islandFromMap(cityMap());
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

  test('the City as a world: its content\'s shelters, landmarks and road works stand on its streets', () => {
    const world = buildIslandWorld(cityMap());
    const play = mapContent(cityMap());
    const stops = world.dressing.street.busStops;
    for (const sh of play.shelters) expect(stops.some((s) => Math.hypot(s.x - sh.x, s.z - sh.z) < 6), `shelter ${sh.id}`).toBe(true);
    expect(stops.length).toBeGreaterThan(30);
    const kinds = world.dressing.landmarks.props.map((p) => p.kind);
    expect(kinds.filter((k) => k === 'payphone').length).toBe(play.payphones.length);
    expect(kinds.filter((k) => k === 'start_gantry').length).toBe(play.races.length);
    expect(kinds).toContain('safehouse_door');
    expect(kinds).toContain('export_bay');
    expect(world.dressing.street.roadworks.length).toBeGreaterThan(10);
  });
});
