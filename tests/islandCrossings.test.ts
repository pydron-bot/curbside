/**
 * Low Key's people's crossings (world/crosswalks.ts, systems/sidewalks.ts
 * linkCorners / chooseAtEnd, crowd.ts atCrossing): where they are, which
 * light people go on, that a walk's end only ever leads round the corner or
 * over one arm (never through the junction), and a soak of people and lane
 * drivers round a busy signalled crossroads and a plain one.
 */
import { lowKeyIsland } from '../src/world/shippedMaps';
import { describe, expect, it } from 'vitest';
import { createVehicleState, stepVehicle, VEHICLE_SPECS, type VehicleState } from '../src/entities/vehicle';
import { pedObstacleWidth, spawnPed, stepCrowdPed, useWalks, type PedAgent } from '../src/systems/crowd';
import { laneHooks } from '../src/systems/laneDriver';
import { collideVehicles } from '../src/systems/physics';
import { buildWalks, chooseAtEnd, linkCorners, nearestWalk, walkTarget, type WalkPlace, type Walks } from '../src/systems/sidewalks';
import { vehicleObstacles, type AiDriver, type Obstacle } from '../src/systems/traffic';
import { buildCrosswalks, crossingClear, crossingPoint, stopLineBack, type Crosswalks } from '../src/world/crosswalks';
import { GraphSignals } from '../src/world/graphSignals';
import { bakeIslandField } from '../src/world/islandField';
import { islandWater } from '../src/world/islandWater';
import { SIDEWALK_W } from '../src/world/lowKey';
import { mulberry32 } from '../src/world/random';
import { RoadGraph, type RoadHit } from '../src/world/roadGraph';

const hit = (): RoadHit => ({ edge: 0, s: 0, lateral: 0, dist: 0, node: -1 });

/** A crossroads at the origin, arms `arm` m: streets, or a boulevard (24 m, a 4 m median) east-west. */
function crossroads(signal: boolean, boulevard = false, arm = 90): RoadGraph {
  const ew = boulevard ? ({ kind: 'boulevard', width: 24, median: 4, lanes: 2 } as const) : ({ kind: 'street', width: 12 } as const);
  return new RoadGraph(
    [{ x: 0, z: 0, signal }, { x: 0, z: -arm }, { x: arm, z: 0 }, { x: 0, z: arm }, { x: -arm, z: 0 }],
    [
      { a: 0, b: 1, kind: 'street', width: 12 },
      { a: 0, b: 2, ...ew },
      { a: 0, b: 3, kind: 'street', width: 12 },
      { a: 0, b: 4, ...ew },
    ],
  );
}

/** Is (x, z) in a junction disc, or out on a road's carriageway? */
function inRoad(g: RoadGraph, x: number, z: number): string | null {
  const h = g.nearest(x, z, 30, hit());
  if (!h) return null;
  if (h.node >= 0 && Math.hypot(x - g.nodes[h.node].x, z - g.nodes[h.node].z) < g.nodes[h.node].radius - 0.5) return 'disc';
  if (h.node < 0 && h.dist < g.edges[h.edge].width / 2 - 0.3) return 'road';
  return null;
}

describe("Low Key's crossings", () => {
  const island = lowKeyIsland();
  const g = island.graph;
  const water = islandWater(island, bakeIslandField(island.coast, island.beach, island.bounds));
  const walks = buildWalks(g, SIDEWALK_W / 2, (x, z) => water.wet(x, z));
  const xw = buildCrosswalks(g);
  const links = linkCorners(walks, g, xw);

  it('go over every arm of the junctions, just outside the disc, the stop line behind', () => {
    let junctionArms = 0;
    for (let n = 0; n < g.nodes.length; n++) if (g.nodes[n].edges.length >= 3) junctionArms += g.nodes[n].edges.filter((e) => g.edges[e].kind !== 'causeway').length;
    // All but the arms too short for one at each end.
    expect(xw.list.length).toBeGreaterThan(junctionArms - 4);
    const at = { x: 0, z: 0 };
    for (const c of xw.list) {
      const N = g.nodes[c.node];
      const d = Math.hypot(c.x - N.x, c.z - N.z);
      expect(d).toBeGreaterThan(N.radius + 1);
      expect(d).toBeLessThan(N.radius + 3);
      expect(stopLineBack(g, c.lane)).toBeGreaterThan(3.6);
      // Its kerbs are on the pavement, either side of the road.
      for (const side of [1, -1]) {
        crossingPoint(c, side, 0, false, at);
        expect(inRoad(g, at.x, at.z)).toBeNull();
      }
    }
  });

  it('put one crossing at a bend, and one at the busier end of an arm too short for two', () => {
    let bends = 0;
    for (let n = 0; n < g.nodes.length; n++) {
      if (g.nodes[n].edges.length !== 2) continue;
      bends++;
      expect(xw.list.filter((c) => c.node === n).length).toBe(1);
    }
    expect(bends).toBeGreaterThan(0);
    for (let e = 0; e < g.edges.length; e++) {
      const E = g.edges[e];
      const clear = E.length - g.nodes[E.a].radius - g.nodes[E.b].radius;
      if (E.kind === 'causeway' || clear >= 20) continue;
      const ends = xw.list.filter((c) => c.edge === e).length;
      expect(ends).toBeLessThanOrEqual(1);
      if (clear >= 10 && g.nodes[E.a].edges.length >= 3 && g.nodes[E.b].edges.length >= 3) expect(ends).toBe(1);
    }
  });

  it('send a walk end round its corner or over one arm, never through the junction', () => {
    const rand = mulberry32(3);
    const at = { x: 0, z: 0 };
    const kerb = { x: 0, z: 0 };
    const far = { x: 0, z: 0 };
    let crossed = 0;
    let round = 0;
    for (let k = 0; k < walks.walks.length; k++) {
      for (const dir of [1, -1] as const) {
        for (let n = 0; n < 6; n++) {
          const p: WalkPlace = { walk: k, i: dir > 0 ? walks.walks[k].xs.length - 1 : 0, dir };
          walkTarget(walks, p, at);
          const x0 = at.x, z0 = at.z;
          const node = dir > 0 ? walks.walks[k].b : walks.walks[k].a;
          const x = chooseAtEnd(walks, links, p, rand);
          walkTarget(walks, p, at);
          if (x < 0) {
            round++;
            // Along the pavement, round the corner: never in toward the junction's middle.
            const N = g.nodes[node];
            const kerb = Math.min(...N.edges.map((e) => g.edges[e].width / 2)) + 0.5;
            for (let t = 0.1; t < 1; t += 0.1) expect(Math.hypot(x0 + (at.x - x0) * t - N.x, z0 + (at.z - z0) * t - N.z)).toBeGreaterThan(kerb);
            continue;
          }
          crossed++;
          const c = xw.list[x];
          crossingPoint(c, p.from!, 0, false, kerb);
          crossingPoint(c, -p.from!, 0, false, far);
          // Starting on the side they're on, landing by the walk they go on along.
          expect(Math.hypot(kerb.x - x0, kerb.z - z0)).toBeLessThan(Math.hypot(far.x - x0, far.z - z0));
          expect(Math.hypot(far.x - at.x, far.z - at.z)).toBeLessThan(Math.hypot(kerb.x - at.x, kerb.z - at.z));
          // ...on round the pavement from there, not back through the junction.
          const N = g.nodes[c.node];
          const kerbLine = Math.min(...N.edges.map((e) => g.edges[e].width / 2)) + 0.5;
          for (let t = 0.1; t < 1; t += 0.1) expect(Math.hypot(far.x + (at.x - far.x) * t - N.x, far.z + (at.z - far.z) * t - N.z)).toBeGreaterThan(kerbLine);
          for (let t = 0; t <= 1; t += 0.1) expect(inRoad(g, kerb.x + (far.x - kerb.x) * t, kerb.z + (far.z - kerb.z) * t)).not.toBe('disc');
        }
      }
    }
    expect(crossed).toBeGreaterThan(100);
    expect(round).toBeGreaterThan(50);
  });

  it('let people over on the green of the traffic alongside them, never their own arm’s', () => {
    const s = new GraphSignals(g);
    const signalled = xw.list.filter((c) => s.signalled(c.lane));
    expect(signalled.length).toBeGreaterThan(20);
    let walking = 0;
    for (let t = 0; t < 62; t += 0.25) {
      s.step(0.25);
      for (const c of signalled) {
        const left = s.walkLeft(c.lane);
        if (left > 0) {
          walking++;
          expect(s.light(c.lane)).toBe('red');
          // The arm across has the green.
          const N = g.nodes[c.node];
          const across = N.edges.map((e) => xw.list.find((o) => o.node === c.node && o.edge === e)!).find((o) => o && Math.abs(o.ax * c.ax + o.az * c.az) < 0.5)!;
          expect(s.light(across.lane)).toBe('green');
        }
      }
    }
    expect(walking).toBeGreaterThan(100);
    expect(s.walkLeft(xw.list.find((c) => !s.signalled(c.lane))!.lane)).toBe(-1);
  });

  it('see a car on the crossing or coming at it, and only on the half asked about', () => {
    const cg = crossroads(false, true);
    const c = buildCrosswalks(cg).list.find((o) => o.edge === 1)!; // the boulevard's east arm, a +x
    // Westbound traffic (toward the junction) on the north half (z < 0 is a→b's left... take it from the crossing).
    const lat = (side: number) => ({ x: c.x + c.ax * side * 8, z: c.z + c.az * side * 8 });
    const coming = (side: number, along: number, speed: number) => {
      const p = lat(side);
      return { x: p.x + c.ox * along, z: p.z + c.oz * along, vx: -c.ox * speed, vz: -c.oz * speed };
    };
    expect(crossingClear(c, [], 0, 4.5)).toBe(true);
    expect(crossingClear(c, [coming(1, 1, 0)], 0, 4.5)).toBe(false);
    expect(crossingClear(c, [coming(1, 30, 10)], 0, 4.5)).toBe(false);
    expect(crossingClear(c, [coming(1, 30, 3)], 0, 4.5)).toBe(true);
    // Going away doesn't count.
    expect(crossingClear(c, [{ ...coming(1, 10, 0), vx: c.ox * 10, vz: c.oz * 10 }], 0, 4.5)).toBe(true);
    // A half of the boulevard: only its own carriageway.
    expect(crossingClear(c, [coming(1, 1, 0)], -1, 4.5)).toBe(true);
    expect(crossingClear(c, [coming(1, 1, 0)], 1, 4.5)).toBe(false);
  });

  it("read a car's indicator: one turning in over the crossing is coming, unless it's stopped to give way", () => {
    const cg = crossroads(false, true);
    const c = buildCrosswalks(cg).list.find((o) => o.edge === 1)!;
    // Coming up the junction's cross arm, not yet in the junction, heading for the crossing at 9 m/s.
    const x = c.x - c.ox * (c.radius + 4) + c.ax * (c.radius + 14), z = c.z - c.oz * (c.radius + 4) + c.az * (c.radius + 14);
    const d = Math.hypot(c.x - x, c.z - z);
    const car = (speed: number, edge: number) => ({ x, z, vx: ((c.x - x) / d) * speed, vz: ((c.z - z) / d) * speed, signalEdge: edge, signalNode: c.node });
    expect(crossingClear(c, [car(9, -1)], 0, 4.5)).toBe(true);
    expect(crossingClear(c, [car(9, c.edge)], 0, 4.5)).toBe(false);
    expect(crossingClear(c, [car(0.5, c.edge)], 0, 4.5)).toBe(true);
  });
});

interface Car {
  car: VehicleState;
  ai: AiDriver;
  rand: () => number;
}

interface Report {
  struck: string[];
  crossings: number;
  againstLight: number;
  carsThrough: number;
  /** Ped-seconds stood still inside the junction disc, and out on the carriageway away from a crossing. */
  discSeconds: number;
  offLine: number;
  /** Longest wait at a kerb, s. */
  longestWait: number;
}

/** Matches crowd.ts's boldness trait (the hash of their pace). */
function bold(p: PedAgent): boolean {
  const v = p.pace * 9137.31;
  return v - Math.floor(v) > 0.8;
}

const DT = 1 / 30;

function soak(g: RoadGraph, signals: GraphSignals | null, seed: number, secs = 90): Report {
  const rand = mulberry32(seed);
  const walks: Walks = buildWalks(g, SIDEWALK_W / 2);
  const xw: Crosswalks = buildCrosswalks(g);
  useWalks(walks, { crosswalks: xw, links: linkCorners(walks, g, xw), signals });
  const hooks = laneHooks(g, signals);
  if (signals) signals.time = rand() * 31;
  const arms = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ];
  const newCar = (s: number): Car | null => {
    const r = mulberry32(s);
    const [ax, az] = arms[Math.floor(r() * 4)];
    const d = 45 + r() * 25;
    // Heading in toward the junction.
    const made = hooks.spawn(ax * d, az * d, r, Math.atan2(-ax, -az));
    if (!made) return null;
    return { car: createVehicleState(made.x, made.z, made.heading), ai: made.driver, rand: r };
  };
  const cars: Car[] = [];
  let carSeed = seed * 1000;
  for (let k = 0; k < 10; k++) {
    const c = newCar(carSeed++);
    if (c && cars.every((o) => Math.hypot(o.car.x - c.car.x, o.car.z - c.car.z) > 9)) cars.push(c);
  }
  const peds: PedAgent[] = [];
  for (let i = 0; i < 24; i++) {
    const a = rand() * Math.PI * 2;
    const r = 18 + rand() * 20;
    const p = spawnPed(0, 0, 0, 0.5, rand);
    const at = nearestWalk(walks, Math.cos(a) * r, Math.sin(a) * r, 30, rand, { walk: 0, i: 0, dir: 1 })!;
    p.walk = at;
    p.s.x = walks.walks[at.walk].xs[at.i];
    p.s.z = walks.walks[at.walk].zs[at.i];
    // Toward the junction, mostly.
    const k = walks.walks[at.walk];
    p.walk.dir = k.a === 0 ? -1 : 1;
    peds.push(p);
  }
  const obstacles: Obstacle[] = [];
  const rep: Report = { struck: [], crossings: 0, againstLight: 0, carsThrough: 0, discSeconds: 0, offLine: 0, longestWait: 0 };
  const wasKerb = peds.map(() => 0);
  const N = g.nodes[0];
  for (let t = 0; t < secs; t += DT) {
    signals?.step(DT);
    obstacles.length = 0;
    for (const c of cars) vehicleObstacles(c.car, false, (x, z, halfWidth, player, owner) => obstacles.push({ x, z, halfWidth, player, owner }));
    for (const p of peds) obstacles.push({ x: p.s.x, z: p.s.z, halfWidth: pedObstacleWidth(p) });
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      stepVehicle(c.car, hooks.drive(c.ai, c.car, obstacles, c.rand, DT), VEHICLE_SPECS.sedan, DT);
      const out = Math.hypot(c.car.x, c.car.z) > 60 && c.car.vx * c.car.x + c.car.vz * c.car.z > 0;
      if (out || c.ai.stalled > 20) {
        const fresh = newCar(carSeed++);
        const clear =
          fresh &&
          cars.every((o) => o === c || Math.hypot(o.car.x - fresh.car.x, o.car.z - fresh.car.z) > 9) &&
          peds.every((p) => Math.hypot(p.s.x - fresh.car.x, p.s.z - fresh.car.z) > 9);
        if (fresh && clear) {
          cars[i] = fresh;
          if (out) rep.carsThrough++;
        }
      }
    }
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) collideVehicles(cars[i].car, cars[j].car);
    const vs = cars.map((c) => c.car);
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      const e = stepCrowdPed(p, vs, rand, DT, undefined, null);
      if (e?.kind === 'struck') {
        const v = e.car;
        rep.struck.push(`seed ${seed} t ${t.toFixed(1)}: ped ${i} at (${p.s.x.toFixed(1)}, ${p.s.z.toFixed(1)}) by a car at ${Math.hypot(v.vx, v.vz).toFixed(1)} m/s`);
      }
      if (p.mode === 'walk' && Math.hypot(p.s.x - N.x, p.s.z - N.z) < N.radius - 0.5) rep.discSeconds += DT;
      // (Not round the fixture's dead ends, where the walks turn back over the road's end.)
      if (p.mode === 'walk' && !p.crossing && !p.kerb && Math.hypot(p.s.x, p.s.z) < 70) {
        const h = g.nearest(p.s.x, p.s.z, 30, hit());
        if (h && h.node < 0 && h.dist < g.edges[h.edge].width / 2 - 1) {
          rep.offLine += DT;
        }
      }
      if (p.kerb) rep.longestWait = Math.max(rep.longestWait, p.kerbWait ?? 0);
      if (wasKerb[i] && !p.kerb && p.crossing) {
        rep.crossings++;
        const c = xw.list[p.walk!.cross!];
        if (signals && signals.walkLeft(c.lane) <= 0 && !bold(p)) rep.againstLight++;
      }
      wasKerb[i] = p.kerb ?? 0;
    }
  }
  useWalks(null);
  return rep;
}

describe('people and lane drivers at an island junction', () => {
  for (const [name, signal, boulevard] of [
    ['a signalled crossroads', true, false],
    ['a signalled boulevard crossroads (over the median in two goes)', true, true],
    ['a plain crossroads', false, false],
  ] as const) {
    it(`${name}: nobody is run over, nobody waits in the junction, people and cars get through`, () => {
      const all: Report = { struck: [], crossings: 0, againstLight: 0, carsThrough: 0, discSeconds: 0, offLine: 0, longestWait: 0 };
      for (let seed = 1; seed <= +(process.env.SEEDS ?? 6); seed++) {
        const g = crossroads(signal, boulevard);
        const r = soak(g, signal ? new GraphSignals(g) : null, seed);
        all.struck.push(...r.struck);
        all.crossings += r.crossings;
        all.againstLight += r.againstLight;
        all.carsThrough += r.carsThrough;
        all.discSeconds += r.discSeconds;
        all.offLine += r.offLine;
        all.longestWait = Math.max(all.longestWait, r.longestWait);
      }
      if (process.env.CROSSING_REPORT) process.stderr.write(`${name}: ${JSON.stringify({ ...all, struck: all.struck.length })}\n${all.struck.slice(0, 10).join('\n')}\n`);
      expect(all.struck).toEqual([]);
      expect(all.againstLight).toBe(0);
      expect(all.discSeconds).toBe(0);
      expect(all.offLine).toBeLessThan(1);
      expect(all.crossings).toBeGreaterThan(40);
      expect(all.carsThrough).toBeGreaterThan(40);
    }, 60000);
  }
});
