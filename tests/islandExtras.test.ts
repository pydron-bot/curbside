import { lowKeyIsland } from '../src/world/shippedMaps';
import { describe, expect, it } from 'vitest';
import { bakeIslandField } from '../src/world/islandField';
import { placeIslandExtras } from '../src/world/islandExtras';
import { islandWater } from '../src/world/islandWater';
import { SIGN_RESPRAY } from '../src/world/lowKey';
import { inShop } from '../src/world/landmarks';

describe("Low Key's pickups, ramps and respray", () => {
  const island = lowKeyIsland();
  const field = bakeIslandField(island.coast, island.beach, island.bounds);
  const water = islandWater(island, field);
  const x = placeIslandExtras(island, (a, b) => water.wet(a, b));

  it('scatters crates on dry ground, apart, with starters by the spawn', () => {
    expect(x.pickups.length).toBeGreaterThan(20);
    for (const p of x.pickups) expect(water.wet(p.x, p.z)).toBe(false);
    const near = x.pickups.filter((p) => Math.hypot(p.x - island.spawn.x, p.z - island.spawn.z) < 40);
    expect(near.map((p) => p.kind)).toContain('pistol');
  });

  it('puts ramps on straight stretches of road (whichever way they run), well apart, and one off a pier', () => {
    const road = x.ramps.filter((r) => r.id !== 'pier-ramp');
    expect(road.filter((r) => r.kind === 'ramp').length).toBeGreaterThanOrEqual(4);
    for (const r of road) {
      expect(island.graph.onRoad(r.x, r.z)).toBe(true);
      // Its run-up and landing are road too.
      for (const d of [-18, 18]) expect(island.graph.onRoad(r.x + Math.sin(r.heading) * d, r.z + Math.cos(r.heading) * d)).toBe(true);
    }
    const pier = x.ramps.find((r) => r.id === 'pier-ramp')!;
    expect(pier).toBeDefined();
    // Over the lip and off the end: the sea.
    expect(water.wet(pier.x + Math.sin(pier.heading) * 10, pier.z + Math.cos(pier.heading) * 10)).toBe(true);
    // Each ramp is drawn as a landmark prop.
    expect(x.props.filter((p) => p.kind === 'ramp' || p.kind === 'kicker' || p.kind === 'pier_ramp').length).toBe(x.ramps.length);
    expect(x.props.filter((p) => p.kind === 'pier_ramp')).toHaveLength(1);
  });

  it('builds one respray booth on a shop car park, its walls solid, the parking spots there cleared', () => {
    expect(x.sprayShops.length).toBe(1);
    const s = x.sprayShops[0];
    expect(water.wet(s.x, s.z)).toBe(false);
    expect(x.props.some((p) => p.kind === 'spray_booth')).toBe(true);
    expect(x.solids.length).toBe(3);
    expect(x.parked.length).toBeLessThan(island.parked.length + 1);
    for (const p of x.parked) expect(inShop(s, p.x, p.z)).toBe(false);
    expect(island.lots.some((l) => l.sign === SIGN_RESPRAY)).toBe(true);
    // The bay's middle and its way in are clear of the walls.
    const inObb = (w: (typeof x.solids)[number], px: number, pz: number) => {
      const b = w.obb!;
      const dx = px - b.cx, dz = pz - b.cz, sn = Math.sin(b.rot), c = Math.cos(b.rot);
      return Math.abs(dx * c - dz * sn) <= b.hx && Math.abs(dx * sn + dz * c) <= b.hz;
    };
    for (const k of [0, -4, -7]) {
      const px = s.x + Math.sin(s.heading) * k, pz = s.z + Math.cos(s.heading) * k;
      for (const w of x.solids) expect(inObb(w, px, pz), `at ${k} m`).toBe(false);
    }
    // And the back wall is behind it.
    const bx = s.x + Math.sin(s.heading) * 4.4, bz = s.z + Math.cos(s.heading) * 4.4;
    expect(x.solids.some((w) => inObb(w, bx, bz))).toBe(true);
  });
});

describe('the starter crates', () => {
  it('are on the spawn side of the road', () => {
    const island = lowKeyIsland();
    const field = bakeIslandField(island.coast, island.beach, island.bounds);
    const water = islandWater(island, field);
    const x = placeIslandExtras(island, (a, b) => water.wet(a, b));
    const g = island.graph;
    const h = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
    const side = Math.sign(g.nearest(island.spawn.x, island.spawn.z, 30, h)!.lateral);
    const starters = x.pickups.slice(-3);
    expect(starters.map((p) => p.kind)).toEqual(['pistol', 'grenade', 'armour']);
    for (const p of starters) expect(Math.sign(g.nearest(p.x, p.z, 30, h)!.lateral)).toBe(side);
  });
});
