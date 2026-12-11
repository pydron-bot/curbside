import { describe, expect, it } from 'vitest';
import { buildWalks } from '../src/systems/sidewalks';
import type { Kerb } from '../src/systems/incidents';
import type { Crossing } from '../src/systems/passersBy';
import { inRect } from '../src/world/islandExtras';
import { graphKerb } from '../src/world/kerbside';
import { graphCrossing, islandCarts, islandShopSpots, islandVerges, perchNear } from '../src/world/islandSpots';
import { buildIslandWorld } from '../src/world/islandWorld';
import { lowKeyMap } from '../src/world/shippedMaps';
import { insidePoly, polyDistance, SIDEWALK_W } from '../src/world/lowKey';
import type { RoadHit } from '../src/world/roadGraph';
import { inFrontOf } from '../src/world/shopSpots';

describe("Low Key's places for the pavement scenes", () => {
  const world = buildIslandWorld(lowKeyMap());
  const { island, water } = world;
  const g = island.graph;
  const hit: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  const kerb: Kerb = { x: 0, z: 0, laneX: 0, laneZ: 0, heading: 0 };
  const inBuilding = (x: number, z: number) => island.obstacles.some((o) => inRect(o, x, z, 0));
  const spots = islandShopSpots(island, () => 'downtown');

  it('give the boulevard shops a door each, on their front, facing the road', () => {
    expect(spots.length).toBeGreaterThan(20);
    for (const s of spots) {
      expect(water.wet(s.x, s.z)).toBe(false);
      expect(inBuilding(s.x, s.z)).toBe(false);
      expect(g.onRoad(s.x, s.z)).toBe(false);
      // A wall right behind it.
      expect(inBuilding(s.x - s.outX * 1.5, s.z - s.outZ * 1.5)).toBe(true);
      // Out front, across the car park, is the road.
      const h = g.nearest(s.x + s.outX * (s.apron! + 1), s.z + s.outZ * (s.apron! + 1), 30, hit)!;
      expect(h.node >= 0 || h.dist < g.edges[h.edge].width / 2 + SIDEWALK_W).toBe(true);
      // Walkers on the sidewalk in front count as in front of it.
      expect(inFrontOf(s, s.x + s.outX * (s.apron! - 1.5), s.z + s.outZ * (s.apron! - 1.5), 16)).toBe(true);
    }
    expect(spots.some((s) => s.late)).toBe(true);
    expect(spots.some((s) => !s.late)).toBe(true);
  });

  it('find the kerb in front of a door: on the pavement, the lane beside it pulled in, the kerb on its right', () => {
    for (const s of spots) {
      graphKerb(g, s.x, s.z, s.outX, s.outZ, kerb);
      expect(g.onRoad(kerb.x, kerb.z)).toBe(false);
      expect(g.onRoad(kerb.laneX, kerb.laneZ)).toBe(true);
      expect(Math.hypot(kerb.x - kerb.laneX, kerb.z - kerb.laneZ)).toBeCloseTo(2.7, 1);
      // Right of the lane's heading (-cos h, sin h) points at the kerb.
      const rx = -Math.cos(kerb.heading), rz = Math.sin(kerb.heading);
      expect((kerb.x - kerb.laneX) * rx + (kerb.z - kerb.laneZ) * rz).toBeGreaterThan(2.5);
      // Out in front of the door (short of a corner's junction), across the car park.
      const dx = kerb.x - s.x, dz = kerb.z - s.z;
      expect(dx * s.outX + dz * s.outZ).toBeGreaterThan(s.apron! - 2);
      expect(Math.hypot(dx, dz)).toBeLessThan(s.apron! + 10.1);
    }
  });

  it('take a jaywalker straight over a street to the walking line opposite, over the boulevard by its median', () => {
    const walks = buildWalks(g, SIDEWALK_W / 2);
    const out: Crossing = { x: 0, z: 0, nx: 0, nz: 0 };
    const width0 = (e: number) => g.edges[e].width;
    let streets = 0;
    let boulevard = 0;
    for (const k of walks.walks) {
      for (let i = 0; i < k.xs.length; i++) {
        const x = k.xs[i], z = k.zs[i];
        const h = g.nearest(x, z, 30, hit)!;
        const kind = g.edges[h.edge].kind;
        if (!graphCrossing(g, x, z, SIDEWALK_W / 2, 12, out)) continue;
        if (kind === 'boulevard') {
          boulevard++;
          // A stop on the median, halfway over.
          expect(out.refuge).toBe(true);
          expect(Math.hypot(out.mx! - x, out.mz! - z)).toBeCloseTo((width0(h.edge) + SIDEWALK_W) / 2, 0);
        } else expect(out.refuge).toBe(false);
        streets++;
        const width = g.edges[h.edge].width;
        expect(Math.hypot(out.x - x, out.z - z)).toBeCloseTo(width + SIDEWALK_W, 0);
        expect(Math.hypot(out.nx, out.nz)).toBeCloseTo(1, 5);
        // Over the road and out the other side.
        expect(g.onRoad(x + out.nx * (SIDEWALK_W / 2 + 1), z + out.nz * (SIDEWALK_W / 2 + 1))).toBe(true);
        expect(g.onRoad(out.x, out.z)).toBe(false);
      }
    }
    expect(streets).toBeGreaterThan(100);
    expect(boulevard).toBeGreaterThan(10);
  });

  it('pitch buskers on open ground behind the sidewalk, facing it', () => {
    const verges = islandVerges(island, 2.2, 15, (x, z) => !water.wet(x, z) && !island.obstacles.some((o) => inRect(o, x, z, 1.5)));
    expect(verges.length).toBeGreaterThan(10);
    expect(verges.some((v) => v.beach)).toBe(true);
    for (const v of verges) {
      expect(water.wet(v.x, v.z)).toBe(false);
      expect(g.onRoad(v.x, v.z)).toBe(false);
      // Their watchers stand on the sidewalk in front, the road beyond.
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      expect(g.onRoad(v.x + fx * 2.6, v.z + fz * 2.6)).toBe(false);
      expect(g.onRoad(v.x + fx * (2.2 + SIDEWALK_W + 1), v.z + fz * (2.2 + SIDEWALK_W + 1))).toBe(true);
    }
  });

  it('put a few food carts by the beach and on the boulevard, serving the sidewalk', () => {
    const carts = islandCarts(island, (x, z) => !water.wet(x, z) && !island.obstacles.some((o) => inRect(o, x, z, 1.5)));
    expect(carts.vendors.length).toBeGreaterThanOrEqual(4);
    expect(carts.props.length).toBe(carts.vendors.length);
    expect(carts.solids.length).toBe(carts.vendors.length);
    expect(carts.vendors.filter((v) => insidePoly(island.beach, v.x, v.z) || polyDistance(island.beach, v.x, v.z) < 8).length).toBeGreaterThan(0);
    for (const v of carts.vendors) {
      for (const [x, z] of [[v.x, v.z], [v.serveX, v.serveZ], [v.vendorX, v.vendorZ]]) {
        expect(water.wet(x, z)).toBe(false);
        expect(g.onRoad(x, z)).toBe(false);
      }
      // The queue runs along the sidewalk, off the road.
      for (let i = 1; i < 6; i++) expect(g.onRoad(v.serveX + v.queueX * i * 0.9, v.serveZ + v.queueZ * i * 0.9)).toBe(false);
    }
    // The island world puts them out, and the vendors' scene finds them.
    expect(world.dressing.street.vendors.length).toBe(carts.vendors.length);
  });
});

describe("Low Key's pigeon perches", () => {
  const world = buildIslandWorld(lowKeyMap());
  const { island, water } = world;

  it('perches flocks inside a car park, or on a wide pier\'s deck, never in the water', () => {
    let pads = 0, piers = 0;
    for (const p of island.pads) {
      const at = perchNear(island, p.x + 50, p.z - 30, 200)!;
      expect(at).not.toBeNull();
      if (at.open) pads++;
      expect(water.wet(at.x, at.z) && !water.deck(at.x, at.z)).toBe(false);
    }
    for (const p of island.piers) {
      if (p.width < 3) continue;
      const at = perchNear(island, p.x + Math.sin(p.rot) * p.length * 0.6, p.z + Math.cos(p.rot) * p.length * 0.6, 5)!;
      expect(at.open).toBe(false);
      expect(water.deck(at.x, at.z)).toBe(true);
      piers++;
    }
    expect(pads).toBeGreaterThan(0);
    expect(piers).toBeGreaterThan(0);
    // Out of reach of all of them: none.
    expect(perchNear(island, 5000, 5000, 40)).toBeNull();
  });
});

