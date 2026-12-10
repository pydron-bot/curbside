import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createVehicleState, stepVehicle, VEHICLE_SPECS } from '../src/entities/vehicle';
import { driveLanes, newRoute, routeFrom } from '../src/systems/laneDriver';
import { createDriver } from '../src/systems/traffic';
import { GraphSignals } from '../src/world/graphSignals';
import { parseMapFile, serializeMapFile } from '../src/world/mapFile';
import { islandFromMap, mapFromIsland } from '../src/world/mapIsland';
import { mulberry32 } from '../src/world/random';
import { RoadGraph, laneEdge, type EdgeSpec } from '../src/world/roadGraph';
import { testLakeMap } from '../src/world/shippedMaps';

const DT = 1 / 60;

/** A 100 m square, nodes 0 (0,0), 1 (100,0), 2 (100,100), 3 (0,100); edge 0 is 0→1, then round. */
function square(first: Partial<EdgeSpec>): RoadGraph {
  return new RoadGraph(
    [{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 100 }, { x: 0, z: 100 }],
    [
      { a: 0, b: 1, kind: 'street', width: 12, ...first },
      { a: 1, b: 2, kind: 'street', width: 12 },
      { a: 2, b: 3, kind: 'street', width: 12 },
      { a: 3, b: 0, kind: 'street', width: 12 },
    ],
  );
}

describe('one-way and closed roads on the graph', () => {
  it('a one-way road is driven one way only, its lanes spread kerb to kerb', () => {
    const g = square({ oneway: 1, lanes: 2 });
    expect(g.drivable(0)).toBe(true);
    expect(g.drivable(1)).toBe(false);
    expect(g.lanesFrom(0)).toContain(0);
    expect(g.lanesFrom(1)).not.toContain(1);
    // Two lanes over 12 m: the left one 3 m left of the middle, the right one 3 m right.
    expect(g.laneOffset(0, 0)).toBeCloseTo(-3);
    expect(g.laneOffset(0, 1)).toBeCloseTo(3);
    // Straight there one way; the long way round back.
    expect(g.distancesTo(1)[0]).toBeCloseTo(g.edges[0].length, 3);
    expect(g.distancesTo(0)[1]).toBeCloseTo(g.edges[1].length + g.edges[2].length + g.edges[3].length, 3);
    // b→a one way the other way round.
    const back = square({ oneway: -1 });
    expect([back.drivable(0), back.drivable(1)]).toEqual([false, true]);
  });

  it('a closed road is driven neither way, and routes go round it', () => {
    const g = square({ access: 'closed' });
    expect([g.drivable(0), g.drivable(1)]).toEqual([false, false]);
    expect(g.lanesFrom(0).map(laneEdge)).toEqual([3]);
    expect(g.distancesTo(1)[0]).toBeCloseTo(g.edges[1].length + g.edges[2].length + g.edges[3].length, 3);
    const ped = square({ access: 'pedestrian' });
    expect(ped.lanesFrom(1).map(laneEdge)).toEqual([1]);
    // A car put on a pedestrian street isn't given a lane on it.
    expect(routeFrom(ped, 50, 0, Math.PI / 2, () => 0.5, newRoute())).toBe(false);
    // On a one-way street facing the wrong way it's turned to the way the road goes.
    const r = newRoute();
    expect(routeFrom(square({ oneway: 1 }), 50, 0, -Math.PI / 2, () => 0.5, r)).toBe(true);
    expect(r.lane).toBe(0);
  });
});

describe('stop junctions', () => {
  /** A T: a main road east–west through node 0, a side street up from the south. */
  const tee = (stop: boolean) =>
    new RoadGraph(
      [{ x: 0, z: 0, stop }, { x: -150, z: 0 }, { x: 150, z: 0 }, { x: 0, z: 150 }],
      [
        { a: 1, b: 0, kind: 'street', width: 12, major: true },
        { a: 0, b: 2, kind: 'street', width: 12, major: true },
        { a: 3, b: 0, kind: 'street', width: 12 },
      ],
    );

  /** Drive up the side street toward the T: the slowest it went before the junction, and whether it got through. */
  function approach(g: RoadGraph): { slowest: number; through: boolean } {
    const rand = mulberry32(3);
    const ai = createDriver(0, 0, 0, rand);
    ai.lanes = newRoute();
    routeFrom(g, 3, 90, Math.PI, rand, ai.lanes);
    const sim = createVehicleState(3, 90, Math.PI);
    const disc = g.nodes[0].radius;
    let slowest = Infinity;
    let through = false;
    for (let t = 0; t < 25; t += DT) {
      stepVehicle(sim, driveLanes(g, null, ai, sim, [], rand, DT), VEHICLE_SPECS.sedan, DT);
      if (t > 2 && sim.z > disc) slowest = Math.min(slowest, Math.hypot(sim.vx, sim.vz));
      if (Math.abs(sim.x) > disc + 10) through = true;
    }
    return { slowest, through };
  }

  it('a car off the minor road comes to a full stop at the line, then goes', () => {
    const r = approach(tee(true));
    expect(r.slowest).toBeLessThan(0.5);
    expect(r.through).toBe(true);
  });

  it('without the stop signs it rolls through an empty junction', () => {
    expect(approach(tee(false)).slowest).toBeGreaterThan(1.5);
  });
});

describe('the test town', () => {
  const island = islandFromMap(testLakeMap());
  const g = island.graph;
  const id = (name: string) => testLakeMap().roads.edges.findIndex((e) => e.id === name);

  it('has a one-way pair, stop junctions on Main Street, a closed and a pedestrian street', () => {
    expect(g.edges.filter((e) => e.oneway === 1).length).toBeGreaterThan(0);
    expect(g.edges.filter((e) => e.oneway === -1).length).toBeGreaterThan(0);
    expect(g.nodes.filter((n) => n.stop).length).toBe(2);
    expect(g.edges[id('main-w')].major).toBe(true);
    expect(g.edges[id('mid-s')].access).toBe('closed');
    expect(g.edges[id('plaza-walk')].access).toBe('pedestrian');
  });

  it('traffic can get from every junction to every other, and never the wrong way', () => {
    const live = g.nodes.map((_, n) => n).filter((n) => g.lanesFrom(n).length > 0);
    expect(live.length).toBeGreaterThan(8);
    for (const to of live) {
      const d = g.distancesTo(to);
      for (const from of live) expect(d[from], `${from} → ${to}`).toBeLessThan(Infinity);
    }
    for (let n = 0; n < g.nodes.length; n++) for (const lane of g.lanesFrom(n)) expect(g.drivable(lane)).toBe(true);
    // A few minutes' driving round town: only ever on lanes traffic may take.
    const signals = new GraphSignals(g);
    for (const seed of [1, 2]) {
      const rand = mulberry32(seed);
      const ai = createDriver(0, 0, 0, rand);
      ai.lanes = newRoute();
      routeFrom(g, island.spawn.x, island.spawn.z, island.spawn.heading, rand, ai.lanes);
      const sim = createVehicleState(island.spawn.x, island.spawn.z, island.spawn.heading);
      const seen = new Set<number>();
      for (let t = 0; t < 180; t += DT) {
        signals.step(DT);
        stepVehicle(sim, driveLanes(g, signals, ai, sim, [], rand, DT), VEHICLE_SPECS.sedan, DT);
        expect(g.drivable(ai.lanes.lane), `seed ${seed} at ${t.toFixed(1)} s`).toBe(true);
        seen.add(laneEdge(ai.lanes.lane));
      }
      expect(seen.size, `seed ${seed}`).toBeGreaterThan(3);
    }
  });

  it('bars both ends of the closed street, kerb to kerb, and gives it no light', () => {
    const e = id('mid-s');
    const E = g.edges[e];
    const near = (x: number, z: number) => island.roadEnds.filter((r) => Math.hypot(r.x - x, r.z - z) < g.nodes[E.a].radius + 12);
    expect(near(g.nodes[E.a].x, g.nodes[E.a].z).length).toBe(1);
    expect(near(g.nodes[E.b].x, g.nodes[E.b].z).length).toBe(1);
    for (const r of island.roadEnds.filter((r) => g.nearest(r.x, r.z, 2, { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 })?.edge === e)) {
      // Solid across the road, and each faces the drivers coming in from its junction.
      expect(island.obstacles.some((o) => o.obb && Math.hypot(o.obb.cx - r.x, o.obb.cz - r.z) < 0.01 && o.obb.hx >= E.width / 2)).toBe(true);
    }
    // The pedestrian street meets the town at one junction (its other end a dead end): one barrier.
    const p = g.edges[id('plaza-walk')];
    expect(island.roadEnds.filter((r) => Math.hypot(r.x - g.nodes[p.a].x, r.z - g.nodes[p.a].z) < 20).length).toBe(1);
    // The lights at Main Street: three arms in, none from the closed one.
    const signals = new GraphSignals(g);
    const hub = g.nodes.findIndex((n) => n.signal);
    const arriving = g.nodes[hub].edges.map((k) => (g.edges[k].b === hub ? k * 2 : k * 2 + 1));
    expect(arriving.filter((l) => signals.signalled(l)).length).toBe(3);
    expect(signals.signalled(E.a === hub ? e * 2 + 1 : e * 2)).toBe(false);
  });

  it('writes back out as the same roads', () => {
    const again = parseMapFile(serializeMapFile(mapFromIsland(island, { id: 'testlake', name: 'Test Lake' })));
    expect(again.problems).toEqual([]);
    const strip = (m: ReturnType<typeof testLakeMap>) => m.roads.edges.map((e) => [e.lanes, e.access, e.major]);
    expect(strip(again.map!)).toEqual(strip(testLakeMap()));
    expect(again.map!.roads.nodes.map((n) => [n.control, n.barrier])).toEqual(testLakeMap().roads.nodes.map((n) => [n.control, n.barrier]));
  });
});

describe('reading the road fields of a map file', () => {
  const base = () => JSON.parse(readFileSync(new URL('../src/world/maps/lowkey.json', import.meta.url), 'utf8'));

  it('one-way lanes, access, main roads, stop signs and barriers are read, and written back only when set', () => {
    const m = base();
    m.roads.nodes[0].control = 'stop';
    m.roads.nodes[1].control = 'roundabout';
    m.roads.edges[0].lanes = [2, 0];
    m.roads.edges[1].lanes = [0, 1];
    m.roads.edges[2].access = 'pedestrian';
    m.roads.edges[3].access = 'closed';
    m.roads.edges[4].major = true;
    m.roads.edges[5].access = 'open';
    const r = parseMapFile(m);
    const E = r.map!.roads.edges;
    expect(r.map!.roads.nodes[0].control).toBe('stop');
    expect(r.map!.roads.nodes[1].control).toBeUndefined();
    expect(r.problems).toEqual(['roads.nodes[1]: unknown control roundabout (left without)']);
    expect([E[0].lanes, E[1].lanes, E[2].access, E[3].access, E[4].major, E[5].access]).toEqual([[2, 0], [0, 1], 'pedestrian', 'closed', true, undefined]);
    const text = serializeMapFile(r.map!);
    expect(text).toContain('"control":"stop"');
    expect(text).toContain('"lanes":[0,1]');
    expect(text).not.toContain('"access":"open"');
    expect(serializeMapFile(parseMapFile(text).map!)).toBe(text);
    // On the island: a one-way road b→a, the stop junction.
    const g = islandFromMap(r.map!).graph;
    expect([g.edges[0].oneway, g.edges[0].lanes, g.edges[1].oneway]).toEqual([1, 2, -1]);
    expect(g.nodes[0].stop).toBe(true);
  });

  it('drops roads with lanes it can\'t make sense of, or an unknown access', () => {
    const m = base();
    m.roads.edges[0].lanes = [2, 1];
    m.roads.edges[1].lanes = [0, 0];
    m.roads.edges[2].lanes = [5, 0];
    m.roads.edges[3].access = 'boats';
    const r = parseMapFile(m);
    expect(r.map!.roads.edges.length).toBe(m.roads.edges.length - 4);
    expect(r.problems.filter((p) => /lanes must be/.test(p)).length).toBe(3);
    expect(r.problems.some((p) => /unknown access boats/.test(p))).toBe(true);
  });

  it('keeps a one-way road to a dead end, but says so', () => {
    const m = base();
    const causeway = m.roads.edges.findIndex((e: { style: string }) => e.style === 'causeway');
    m.roads.edges[causeway].lanes = [1, 0];
    const r = parseMapFile(m);
    expect(r.map!.roads.edges.length).toBe(m.roads.edges.length);
    expect(r.problems.length).toBe(1);
    expect(r.problems[0]).toMatch(/one-way road to a dead end/);
  });
});
