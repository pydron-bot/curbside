import { theCity } from './cityWorld';
import { describe, expect, it } from 'vitest';
import { firehouseRect, inShop, placeFireStation, placeSprayShops, placeStation, shopRect, stationBays } from '../src/world/landmarks';
import { WORLD_BOUNDS } from '../src/world/worldBounds';

const city = theCity();

describe('landmarks', () => {
  const shops = placeSprayShops(city);

  it('puts four Pay ’n’ Spray bays in different places, one per quarter of the city', () => {
    expect(shops).toHaveLength(4);
    const quarters = new Set(shops.map((s) => `${Math.sign(s.x)},${Math.sign(s.z)}`));
    expect(quarters.size).toBe(4);
    for (const s of shops) {
      expect(s.x).toBeGreaterThan(WORLD_BOUNDS.minX);
      expect(s.x).toBeLessThan(WORLD_BOUNDS.maxX);
      expect(s.z).toBeGreaterThan(WORLD_BOUNDS.minZ);
      expect(s.z).toBeLessThan(WORLD_BOUNDS.maxZ);
    }
  });

  it('bays are clear of buildings and trees, and open onto the road', () => {
    for (const s of shops) {
      const r = shopRect(s);
      expect(city.obstacles.some((o) => o.minX < r.maxX && o.maxX > r.minX && o.minZ < r.maxZ && o.maxZ > r.minZ)).toBe(false);
      // Back out the way you came in: 12 m behind the bay's mouth is road (no obstacle on the way).
      const bx = s.x - Math.sin(s.heading) * (s.halfLength + 8);
      const bz = s.z - Math.cos(s.heading) * (s.halfLength + 8);
      expect(city.obstacles.some((o) => bx > o.minX && bx < o.maxX && bz > o.minZ && bz < o.maxZ)).toBe(false);
    }
  });

  it('knows what is inside a bay', () => {
    const s = shops[0];
    expect(inShop(s, s.x, s.z)).toBe(true);
    expect(inShop(s, s.x + Math.sin(s.heading) * (s.halfLength - 0.5), s.z + Math.cos(s.heading) * (s.halfLength - 0.5))).toBe(true);
    expect(inShop(s, s.x + 20, s.z + 20)).toBe(false);
  });

  it('puts the police station on open pavement', () => {
    const st = placeStation(city);
    expect(city.obstacles.some((o) => st.x > o.minX - 0.5 && st.x < o.maxX + 0.5 && st.z > o.minZ - 0.5 && st.z < o.maxZ + 0.5)).toBe(false);
    expect(Math.hypot(st.x, st.z)).toBeLessThan(300);
  });

  it('puts the fire station on a clear lot, its door on the pavement and its apron in front', () => {
    const fs = placeFireStation(city)!;
    expect(fs).not.toBeNull();
    const r = firehouseRect(fs);
    // The firehouse is the only solid on its lot (its walls, exactly), its apron open.
    const hits = city.obstacles.filter((o) => o.minX < r.maxX && o.maxX > r.minX && o.minZ < r.maxZ && o.maxZ > r.minZ);
    expect(hits.map((o) => [o.minX, o.minZ, o.maxX, o.maxZ])).toEqual([[r.minX, r.minZ, r.maxX, r.maxZ]]);
    // The door's on the road side of the building, the engines between the two.
    const fx = Math.sin(fs.heading);
    const fz = Math.cos(fs.heading);
    expect((fs.x - fs.frontX) * fx + (fs.z - fs.frontZ) * fz).toBeGreaterThan(0);
    expect(fs.bays).toHaveLength(2);
    for (const b of fs.bays!) {
      const along = (b.x - fs.frontX) * fx + (b.z - fs.frontZ) * fz;
      expect(along).toBeGreaterThan(0);
      expect(along).toBeLessThan((fs.x - fs.frontX) * fx + (fs.z - fs.frontZ) * fz);
    }
    // Clear of the police station and the spray shops.
    const st = placeStation(city);
    expect(Math.hypot(st.x - fs.x, st.z - fs.z)).toBeGreaterThan(20);
    for (const s of shops) expect(Math.hypot(s.x - fs.x, s.z - fs.z)).toBeGreaterThan(12);
  });

  it('keeps a cruiser in each police bay and an engine in each firehouse bay', () => {
    const bays = stationBays(placeStation(city), placeFireStation(city));
    expect(bays.filter((b) => b.archetype === 'police')).toHaveLength(4);
    expect(bays.filter((b) => b.archetype === 'firetruck')).toHaveLength(2);
    for (const b of bays) expect(city.obstacles.some((o) => b.x > o.minX && b.x < o.maxX && b.z > o.minZ && b.z < o.maxZ)).toBe(false);
    expect(stationBays(null, null)).toEqual([]);
  });
});
