import { lowKeyIsland } from '../src/world/shippedMaps';
import { afterEach, describe, expect, it } from 'vitest';
import { RoadGraph, laneEdge, laneOf } from '../src/world/roadGraph';
import { KERB_CAR, KERB_VAN, inLane, kerbAhead, kerbOffset, kerbPose, lotDoors, midBlock, nearestDoor, newKerb, pickKerb, useKerbs } from '../src/world/kerbside';
import { buildIslandWorld } from '../src/world/islandWorld';
import { SIDEWALK_W } from '../src/world/lowKey';
import { areaLookup } from '../src/world/areas';
import { graphTurfBorders, isGang } from '../src/systems/turfWar';
import { sameLane } from '../src/systems/trafficScenes';
import { createDriver } from '../src/systems/traffic';
import { newRoute } from '../src/systems/laneDriver';

/** A street running east from (0, 0) to (200, 0), a junction at each end, a causeway on past it. */
function street(): RoadGraph {
  return new RoadGraph(
    [
      { x: 0, z: 0 },
      { x: 200, z: 0 },
      { x: 0, z: -100 },
      { x: 200, z: 100 },
      { x: 400, z: 0 },
    ],
    [
      { a: 0, b: 1, kind: 'street', width: 12 },
      { a: 0, b: 2, kind: 'street', width: 12 },
      { a: 1, b: 3, kind: 'boulevard', width: 24, median: 4, lanes: 2 },
      { a: 1, b: 4, kind: 'causeway', width: 12 },
    ],
  );
}

const island = lowKeyIsland();

afterEach(() => useKerbs(null));

describe('kerbside places on a road graph', () => {
  it('measures across from the lane\'s right kerb', () => {
    const g = street();
    const k = newKerb();
    // a→b runs east (+x): its right is +z.
    kerbPose(g, laneOf(0, 0), 100, 0, k);
    expect(k.x).toBeCloseTo(100);
    expect(k.z).toBeCloseTo(6);
    expect(Math.sin(k.heading)).toBeCloseTo(1);
    kerbPose(g, laneOf(0, 0), 100, KERB_CAR, k);
    expect(k.z).toBeCloseTo(6 + KERB_CAR);
    // b→a runs west: its kerb is the north one, its distance from b.
    kerbPose(g, laneOf(0, 1), 50, SIDEWALK_W / 2, k);
    expect(k.x).toBeCloseTo(150);
    expect(k.z).toBeCloseTo(-6 - SIDEWALK_W / 2);
    expect(Math.sin(k.heading)).toBeCloseTo(-1);
    expect(kerbOffset(g, laneOf(2, 0))).toBe(12);
  });

  it('puts a car in a lane across, the boulevard\'s two included', () => {
    const g = street();
    const k = newKerb();
    inLane(g, laneOf(0, 0), 100, 0, k);
    expect(k.z).toBeCloseTo(3);
    // A street has one lane each way: k past it is the outer one.
    inLane(g, laneOf(0, 0), 100, 1, k);
    expect(k.z).toBeCloseTo(3);
    const lane = laneOf(2, 0);
    const inner = inLane(g, lane, 50, 0, newKerb());
    const outer = inLane(g, lane, 50, 1, newKerb());
    const c = { x: 0, z: 0, tx: 0, tz: 1 };
    g.centre(laneEdge(lane), 50, c);
    expect(Math.hypot(inner.x - c.x, inner.z - c.z)).toBeCloseTo(g.laneOffset(2, 0));
    expect(Math.hypot(outer.x - c.x, outer.z - c.z)).toBeCloseTo(g.laneOffset(2, 1));
  });

  it('keeps mid-block, and off the causeways', () => {
    const g = street();
    const lane = laneOf(0, 0);
    const start = g.laneStart(lane);
    const end = g.laneEnd(lane);
    expect(midBlock(g, lane, start + 20, 20)).toBe(true);
    expect(midBlock(g, lane, start + 19, 20)).toBe(false);
    expect(midBlock(g, lane, end - 21, 20)).toBe(true);
    expect(midBlock(g, lane, end - 19, 20)).toBe(false);
    expect(midBlock(g, laneOf(3, 0), 100, 5)).toBe(false);
  });

  it('finds the kerb ahead of a driver, not in a turn or by a junction', () => {
    const g = street();
    const r = newRoute();
    r.lane = laneOf(0, 0);
    r.s = 60;
    const k = kerbAhead(g, r, 14, 20, KERB_VAN, newKerb());
    expect(k).not.toBeNull();
    expect(k!.x).toBeCloseTo(74);
    expect(k!.z).toBeCloseTo(6 + KERB_VAN);
    r.s = 160;
    expect(kerbAhead(g, r, 14, 20, KERB_VAN, newKerb())).toBeNull();
    r.s = 60;
    r.turning = true;
    expect(kerbAhead(g, r, 14, 20, KERB_VAN, newKerb())).toBeNull();
    expect(kerbAhead(g, null, 14, 20, KERB_VAN, newKerb())).toBeNull();
  });

  it('picks the kerb the score likes best, in the ring, never on a causeway', () => {
    const g = street();
    const out = newKerb();
    const k = pickKerb(g, 100, 30, 10, 60, 15, 0, (c) => Math.hypot(c.x - 100, c.z - 30), out);
    expect(k).toBe(out);
    // The nearest kerb to (100, 30) within the ring: the south one of the street, about 24 m off.
    expect(k!.z).toBeCloseTo(6);
    expect(Math.abs(k!.x - 100)).toBeLessThan(5);
    // Refused everywhere: none.
    expect(pickKerb(g, 100, 30, 10, 60, 15, 0, () => -1, out)).toBeNull();
    // Out past the causeway's middle: nothing within reach but the causeway.
    expect(pickKerb(g, 330, 0, 0, 40, 5, 0, () => 1, out)).toBeNull();
  });

  it('finds the island\'s kerbs on land, by its roads, away from the junctions', () => {
    const g = island.graph;
    const out = newKerb();
    for (const [x, z] of [
      [island.spawn.x, island.spawn.z],
      [island.spawn.x + 150, island.spawn.z],
      [island.spawn.x - 200, island.spawn.z],
    ]) {
      const k = pickKerb(g, x, z, 20, 120, 18, KERB_CAR, (c) => Math.hypot(c.x - x, c.z - z), out);
      expect(k).not.toBeNull();
      expect(g.onRoad(k!.x, k!.z)).toBe(true);
      expect(midBlock(g, k!.lane, k!.s, 18)).toBe(true);
    }
  });

  it('puts a door outside the front of every building but the lighthouse, and finds the nearest', () => {
    const doors = lotDoors(island.lots);
    expect(doors.length).toBe(island.lots.filter((l) => l.kind !== 'lighthouse').length);
    const shop = island.lots.find((l) => l.kind === 'shop')!;
    const d = doors.find((o) => Math.hypot(o.x - shop.x, o.z - shop.z) < shop.d)!;
    expect(d.shop).toBe(true);
    // In front: toward its road.
    expect(Math.hypot(d.x - shop.x, d.z - shop.z)).toBeCloseTo(shop.d / 2 + 0.6);
    expect(nearestDoor(d.x, d.z, 5)).toBeNull();
    useKerbs({ graph: island.graph, doors });
    expect(nearestDoor(d.x + 1, d.z, 5)).toBe(d);
    expect(nearestDoor(d.x + 1, d.z, 0.5)).toBeNull();
  });
});

describe('drivers on a road graph', () => {
  it('share a lane only on the same lane, neither turning; the grid by its segment', () => {
    const r = () => 0.5;
    const a = createDriver(1, 2, 0, r);
    const b = createDriver(1, 2, 0, r);
    expect(sameLane(a, b)).toBe(true);
    b.dir = 1;
    expect(sameLane(a, b)).toBe(false);
    a.lanes = newRoute();
    b.lanes = newRoute();
    a.lanes.lane = b.lanes.lane = 6;
    expect(sameLane(a, b)).toBe(true);
    b.lanes.turning = true;
    expect(sameLane(a, b)).toBe(false);
    b.lanes.turning = false;
    b.lanes.lane = 7;
    expect(sameLane(a, b)).toBe(false);
    b.lanes = null;
    expect(sameLane(a, b)).toBe(false);
  });
});

describe("Low Key's turf borders", () => {
  it('lie on the pavements where a gang\'s area meets a rival\'s', () => {
    const at = areaLookup(island.areas, island.bounds);
    const area = (x: number, z: number) => island.areas[at(x, z)].style;
    const borders = graphTurfBorders(island.graph, area, SIDEWALK_W / 2);
    expect(borders.length).toBeGreaterThan(0);
    expect(island.areas.find((a) => a.style === 'arts')?.name).toBe('SUNSET BEACH');
    for (const b of borders) {
      expect(isGang(b.home) || isGang(b.away)).toBe(true);
      expect(b.home.id).not.toBe(b.away.id);
      // On the pavement: off the road, but the road's a step or two toward `out`.
      expect(island.graph.onRoad(b.x, b.z)).toBe(false);
      expect(island.graph.onRoad(b.x + b.outX * (SIDEWALK_W / 2 + 1), b.z + b.outZ * (SIDEWALK_W / 2 + 1))).toBe(true);
      // Each crew's area a few metres either way along it.
      expect(area(b.x - b.alongX * 3, b.z - b.alongZ * 3)).toBe(b.home.turf);
      expect(area(b.x + b.alongX * 3, b.z + b.alongZ * 3)).toBe(b.away.turf);
    }
  });
});

describe("Low Key's bus stops", () => {
  const world = buildIslandWorld();
  const g = world.island.graph;
  const stops = world.dressing.street.busStops;

  it('stand a shelter on the pavement every so often, the bus bay in the kerb lane', () => {
    expect(stops.length).toBeGreaterThanOrEqual(5);
    for (const s of stops) {
      expect(s.lane).toBeDefined();
      expect(world.water.wet(s.x, s.z)).toBe(false);
      // The shelter and its riders on the pavement, the bus on the road beside them.
      expect(g.onRoad(s.x, s.z)).toBe(false);
      expect(g.onRoad(s.waitX, s.waitZ)).toBe(false);
      expect(g.onRoad(s.stopX, s.stopZ)).toBe(true);
      expect(Math.hypot(s.x - s.stopX, s.z - s.stopZ)).toBeLessThan(5);
      // Facing the road: the bay is in front of it.
      expect((s.stopX - s.x) * Math.sin(s.heading) + (s.stopZ - s.z) * Math.cos(s.heading)).toBeGreaterThan(3);
      for (const o of stops) if (o !== s) expect(Math.hypot(o.x - s.x, o.z - s.z)).toBeGreaterThan(100);
      // A shelter among the street props, its walls among the solids.
      expect(world.island.props.some((p) => p.kind === 'bus_shelter' && p.x === s.x && p.z === s.z)).toBe(true);
    }
    expect(world.dressing.street.solids.filter((r) => r.obb && Math.abs(r.obb.hx - 1.72) < 1e-6).length).toBe(stops.length);
  });
});
