import { describe, expect, it } from 'vitest';
import { VEHICLE_BODIES, VEHICLE_SPECS, createVehicleState, stepVehicle, type VehicleState } from '../src/entities/vehicle';
import { driveLanes, laneHooks, newRoute, routeFrom } from '../src/systems/laneDriver';
import { createDriver, type Obstacle } from '../src/systems/traffic';
import { GraphSignals } from '../src/world/graphSignals';
import { generateLowKey } from '../src/world/lowKey';
import { mulberry32 } from '../src/world/random';
import { RoadGraph, type RoadHit } from '../src/world/roadGraph';

const DT = 1 / 60;
const P = { x: 0, z: 0, tx: 0, tz: 1 };
const hit = (): RoadHit => ({ edge: 0, s: 0, lateral: 0, dist: 0, node: -1 });

/** A signalled crossroads at the origin, arms 100 m. */
function cross(): RoadGraph {
  return new RoadGraph(
    [{ x: 0, z: 0, signal: true }, { x: 0, z: -100 }, { x: 100, z: 0 }, { x: 0, z: 100 }, { x: -100, z: 0 }],
    [
      { a: 0, b: 1, kind: 'street', width: 12 },
      { a: 0, b: 2, kind: 'street', width: 12 },
      { a: 0, b: 3, kind: 'street', width: 12 },
      { a: 0, b: 4, kind: 'street', width: 12 },
    ],
  );
}

function carOn(g: RoadGraph, x: number, z: number, heading: number, seed = 1) {
  const rand = mulberry32(seed);
  const ai = createDriver(0, 0, 0, rand);
  ai.lanes = newRoute();
  routeFrom(g, x, z, heading, rand, ai.lanes);
  const sim = createVehicleState(x, z, heading);
  return { ai, sim, rand };
}

describe('lane drivers on Low Key', () => {
  const island = generateLowKey(1337);
  const g = island.graph;
  const signals = new GraphSignals(g);

  it('keep to the road through bends and junctions for two minutes, and get somewhere', () => {
    for (const seed of [1, 2, 3]) {
      const { ai, sim, rand } = carOn(g, island.spawn.x, island.spawn.z, island.spawn.heading, seed);
      const h = hit();
      let worst = 0;
      for (let t = 0; t < 120; t += DT) {
        signals.step(DT);
        const c = driveLanes(g, signals, ai, sim, [], rand, DT);
        stepVehicle(sim, c, VEHICLE_SPECS.sedan, DT);
        const near = g.nearest(sim.x, sim.z, 40, h);
        expect(near, `seed ${seed} at ${t.toFixed(1)} s`).not.toBeNull();
        if (near!.node < 0) worst = Math.max(worst, near!.dist - g.edges[near!.edge].width / 2);
      }
      // Never more than a wheel over the kerb.
      expect(worst, `seed ${seed}`).toBeLessThan(1);
      expect(ai.lanes!.odo, `seed ${seed}`).toBeGreaterThan(600);
      expect(ai.attempts).toBe(0);
    }
  });

  it('make for a goal when given one (a pursuit following the roads)', () => {
    const hooks = laneHooks(g, signals);
    const { ai, sim, rand } = carOn(g, island.spawn.x, island.spawn.z, island.spawn.heading, 4);
    // The far east end of the island.
    const goal = g.nodes.reduce((b, n, i) => (n.x > g.nodes[b].x && n.edges.length > 1 ? i : b), 0);
    const G = g.nodes[goal];
    let closest = Infinity;
    for (let t = 0; t < 150 && closest > G.radius + 6; t += DT) {
      hooks.aimAt(ai, G.x, G.z);
      signals.step(DT);
      stepVehicle(sim, driveLanes(g, signals, ai, sim, [], rand, DT), VEHICLE_SPECS.sedan, DT);
      closest = Math.min(closest, Math.hypot(sim.x - G.x, sim.z - G.z));
    }
    expect(closest).toBeLessThan(G.radius + 6);
  });

  it('make for a point on a road by turning into that road, not just its nearest junction', () => {
    const hooks = laneHooks(g, signals);
    const h = hit();
    // The middles of long roads a way off.
    const far = g.edges
      .map((E, i) => ({ E, i }))
      .filter(({ E }) => E.length > 70 && Math.hypot(g.nodes[E.a].x - island.spawn.x, g.nodes[E.a].z - island.spawn.z) > 150)
      .map(({ i }) => i);
    expect(far.length).toBeGreaterThan(2);
    for (const [seed, e] of [[1, far[0]], [2, far[Math.floor(far.length / 2)]], [3, far[far.length - 1]]]) {
      const mid = g.edges[e].length / 2;
      g.centre(e, mid, P);
      const gx = P.x, gz = P.z;
      const { ai, sim, rand } = carOn(g, island.spawn.x, island.spawn.z, island.spawn.heading, seed);
      // Passing the point on that road (either lane) counts.
      let reached = false;
      for (let t = 0; t < 120 && !reached; t += DT) {
        hooks.aimAt(ai, gx, gz);
        signals.step(DT);
        stepVehicle(sim, driveLanes(g, signals, ai, sim, [], rand, DT), VEHICLE_SPECS.sedan, DT);
        const on = g.nearest(sim.x, sim.z, 20, h);
        reached = on !== null && on.node < 0 && on.edge === e && Math.abs(on.s - mid) < 10;
      }
      expect(reached, `seed ${seed}, edge ${e}`).toBe(true);
    }
  });

  it('turn round at a causeway\'s barrier and drive back, staying on the road (a car and a fire truck)', () => {
    const causeways = g.edges.map((E, e) => (E.kind === 'causeway' ? e : -1)).filter((e) => e >= 0);
    expect(causeways.length).toBeGreaterThan(0);
    const h = hit();
    for (const e of causeways) {
      const E = g.edges[e];
      // The lane toward the dead end (the end whose node has no disc).
      const lane = g.nodes[E.b].radius === 0 ? e * 2 : e * 2 + 1;
      for (const kind of ['sedan', 'firetruck'] as const) {
        const s0 = g.laneEnd(lane) - 50;
        g.lanePose(lane, s0, g.laneOffset(e), P);
        const { ai, sim, rand } = carOn(g, P.x, P.z, Math.atan2(P.tx, P.tz));
        sim.body = VEHICLE_BODIES[kind];
        expect(ai.lanes!.deadEnd).toBe(true);
        let worst = 0;
        let nearest = Infinity;
        for (let t = 0; t < 70; t += DT) {
          const c = driveLanes(g, null, ai, sim, [], rand, DT);
          stepVehicle(sim, c, VEHICLE_SPECS[kind], DT);
          const near = g.nearest(sim.x, sim.z, 40, h)!;
          if (near.node < 0) worst = Math.max(worst, near.dist - g.edges[near.edge].width / 2 + sim.body.halfWidth);
          if (near.edge === e) nearest = Math.min(nearest, g.nodes[E.b].radius === 0 ? E.length - near.s : near.s);
        }
        // Up to the barrier (its face 1.5 m from the end) without touching it, round, and well back toward the island.
        expect(nearest - sim.body.reach, `${kind} on edge ${e}`).toBeGreaterThan(1.5);
        expect(nearest - sim.body.reach, `${kind} on edge ${e}`).toBeLessThan(6);
        expect(worst, `${kind} on edge ${e}`).toBeLessThan(0.5);
        expect(ai.lanes!.deadEnd, `${kind} on edge ${e}`).toBe(false);
        expect(ai.lanes!.about).toBe(0);
        const back = g.nearest(sim.x, sim.z, 40, h)!;
        const fromEnd = back.edge === e ? (g.nodes[E.b].radius === 0 ? E.length - back.s : back.s) : Infinity;
        expect(fromEnd, `${kind} on edge ${e}`).toBeGreaterThan(80);
      }
    }
  });

  it('spawn on a lane, facing along it', () => {
    const hooks = laneHooks(g, signals);
    const rand = mulberry32(5);
    let placed = 0;
    for (let i = 0; i < 40; i++) {
      const p = hooks.spawn(-300 + i * 15, 0, rand);
      if (!p) continue;
      placed++;
      expect(g.onRoad(p.x, p.z)).toBe(true);
      expect(p.driver.lanes).toBeTruthy();
    }
    expect(placed).toBeGreaterThan(20);
  });
});

describe('lane drivers at a junction', () => {
  it('stop at a red and go on the green', () => {
    const g = cross();
    const signals = new GraphSignals(g);
    // Coming in from the south (heading north, −z).
    const { ai, sim, rand } = carOn(g, 3, 80, Math.PI);
    const lane = ai.lanes!.lane;
    // Wind the clock to just after this lane's green ends.
    while (signals.light(lane) !== 'red') signals.step(0.1);
    let minZ = Infinity;
    for (let t = 0; t < 12 && signals.light(lane) === 'red'; t += DT) {
      signals.step(DT);
      stepVehicle(sim, driveLanes(g, signals, ai, sim, [], rand, DT), VEHICLE_SPECS.sedan, DT);
      minZ = Math.min(minZ, sim.z);
    }
    // Waited outside the junction (its disc is 8 m round the middle).
    expect(minZ).toBeGreaterThan(8);
    expect(Math.abs(sim.vz)).toBeLessThan(0.5);
    while (signals.light(lane) !== 'green') signals.step(0.1);
    for (let t = 0; t < 8; t += DT) {
      signals.step(DT);
      stepVehicle(sim, driveLanes(g, signals, ai, sim, [], rand, DT), VEHICLE_SPECS.sedan, DT);
    }
    expect(Math.hypot(sim.x, sim.z)).toBeGreaterThan(15);
    expect(ai.lanes!.lane).not.toBe(lane);
  });

  it('queue behind a stopped car, then pull out round it when the way is clear and back in', () => {
    const g = cross();
    const { ai, sim, rand } = carOn(g, 3, 95, Math.PI);
    const stopped: VehicleState = createVehicleState(3, 60, Math.PI);
    const obstacles: Obstacle[] = [{ x: stopped.x, z: stopped.z, halfWidth: 1, owner: stopped }];
    for (let t = 0; t < 5; t += DT) stepVehicle(sim, driveLanes(g, null, ai, sim, obstacles, rand, DT), VEHICLE_SPECS.sedan, DT);
    expect(sim.z).toBeGreaterThan(stopped.z + 4);
    expect(sim.z).toBeLessThan(stopped.z + 12);
    let closest = Infinity;
    let minX = Infinity;
    let backIn = NaN;
    for (let t = 0; t < 14 && Number.isNaN(backIn); t += DT) {
      obstacles[1] = { x: sim.x, z: sim.z, halfWidth: 1, owner: sim };
      stepVehicle(sim, driveLanes(g, null, ai, sim, obstacles, rand, DT), VEHICLE_SPECS.sedan, DT);
      closest = Math.min(closest, Math.hypot(sim.x - stopped.x, sim.z - stopped.z));
      minX = Math.min(minX, sim.x);
      if (sim.z < 30) backIn = sim.x;
    }
    // Past it, out in the oncoming lane on the way (left of travel: −x going north), and back in its own before the junction.
    expect(minX).toBeLessThan(0);
    expect(closest).toBeGreaterThan(2.2);
    expect(backIn).toBeGreaterThan(1.5);
  });

  it('stay behind a stopped car while something is coming the other way', () => {
    const g = cross();
    const { ai, sim, rand } = carOn(g, 3, 95, Math.PI);
    const stopped: VehicleState = createVehicleState(3, 60, Math.PI);
    const oncoming: VehicleState = createVehicleState(-3, 40, 0);
    const obstacles: Obstacle[] = [
      { x: stopped.x, z: stopped.z, halfWidth: 1, owner: stopped },
      { x: oncoming.x, z: oncoming.z, halfWidth: 1, owner: oncoming },
    ];
    for (let t = 0; t < 10; t += DT) stepVehicle(sim, driveLanes(g, null, ai, sim, obstacles, rand, DT), VEHICLE_SPECS.sedan, DT);
    expect(sim.z).toBeGreaterThan(stopped.z + 4);
    expect(sim.x).toBeGreaterThan(1.5);
  });

  it('change lanes round a slow car on a road with two lanes each way', () => {
    // A T at the far end (a dead end has no overtaking: everyone's turning round there).
    const g = new RoadGraph(
      [{ x: 0, z: 0 }, { x: 0, z: -300 }, { x: 100, z: -300 }, { x: -100, z: -300 }],
      [
        { a: 0, b: 1, kind: 'boulevard', width: 24, median: 4, lanes: 2 },
        { a: 1, b: 2, kind: 'street', width: 12 },
        { a: 1, b: 3, kind: 'street', width: 12 },
      ],
    );
    // Heading north (−z) on a→b: the right of travel is +x; lane 0 by the median, lane 1 by the kerb.
    const { ai, sim, rand } = carOn(g, 6, -20, Math.PI);
    ai.lanes!.k = 0;
    const slow: VehicleState = createVehicleState(g.laneOffset(0, 0), -60, Math.PI);
    slow.vz = -2;
    const obstacles: Obstacle[] = [{ x: slow.x, z: slow.z, halfWidth: 1, owner: slow }];
    const k0 = ai.lanes!.k;
    for (let t = 0; t < 12; t += DT) {
      slow.z += slow.vz * DT;
      obstacles[0].z = slow.z;
      stepVehicle(sim, driveLanes(g, null, ai, sim, obstacles, rand, DT), VEHICLE_SPECS.sedan, DT);
    }
    expect(ai.lanes!.k).not.toBe(k0);
    expect(sim.z).toBeLessThan(slow.z - 5);
  });

  it('pull over toward the kerb and slow for a siren', () => {
    const g = cross();
    const { ai, sim, rand } = carOn(g, 3, 95, Math.PI);
    const laneX = () => sim.x;
    for (let t = 0; t < 2; t += DT) stepVehicle(sim, driveLanes(g, null, ai, sim, [], rand, DT), VEHICLE_SPECS.sedan, DT);
    const before = laneX();
    for (let t = 0; t < 3; t += DT) {
      ai.yielding = 1;
      stepVehicle(sim, driveLanes(g, null, ai, sim, [], rand, DT), VEHICLE_SPECS.sedan, DT);
    }
    expect(Math.abs(sim.vz)).toBeLessThan(3.5);
    // Toward the kerb (the right of travel, +x going north here), still on the road.
    expect(laneX()).toBeGreaterThan(before + 1);
    expect(laneX()).toBeLessThan(6 - 0.8);
  });
});

describe('lane drivers and people crossing', () => {
  /** The cross() fixture without lights: a plain crossroads. */
  const plain = () =>
    new RoadGraph(
      [{ x: 0, z: 0 }, { x: 0, z: -100 }, { x: 100, z: 0 }, { x: 0, z: 100 }, { x: -100, z: 0 }],
      [0, 1, 2, 3].map((k) => ({ a: 0, b: k + 1, kind: 'street' as const, width: 12 })),
    );

  it('stop behind the crossing while someone is on it, ours or the one ahead, then go on', () => {
    for (const z of [10, -10]) {
      const g = plain();
      // Coming up from the south, going straight on; someone on the south arm's crossing (z 10) or the north's (−10).
      const { ai, sim, rand } = carOn(g, 3, 70, Math.PI);
      ai.lanes!.next = 0 * 2; // node 0 → node 1: north
      const person: Obstacle = { x: -1, z, halfWidth: 0.4 };
      let minZ = Infinity;
      for (let t = 0; t < 12; t += DT) {
        stepVehicle(sim, driveLanes(g, null, ai, sim, [person], rand, DT), VEHICLE_SPECS.sedan, DT);
        minZ = Math.min(minZ, sim.z);
      }
      // Waited behind the stop line (the junction disc is 8 m, the crossing 8.4–11.6 m out, the line 12.2 m).
      expect(minZ, `person at z ${z}`).toBeGreaterThan(12.2 + 2);
      expect(Math.abs(sim.vz)).toBeLessThan(0.5);
      for (let t = 0; t < 8; t += DT) stepVehicle(sim, driveLanes(g, null, ai, sim, [], rand, DT), VEHICLE_SPECS.sedan, DT);
      expect(sim.z, `person at z ${z}`).toBeLessThan(-15);
    }
  });

  it('pull away from a green after a beat of their own, not all at once', () => {
    const g = cross();
    const signals = new GraphSignals(g);
    const { ai, sim, rand } = carOn(g, 3, 40, Math.PI);
    const lane = ai.lanes!.lane;
    while (signals.light(lane) !== 'red') signals.step(0.1);
    for (let t = 0; t < 8 && signals.light(lane) === 'red'; t += DT) {
      signals.step(DT);
      stepVehicle(sim, driveLanes(g, signals, ai, sim, [], rand, DT), VEHICLE_SPECS.sedan, DT);
    }
    while (signals.light(lane) !== 'green') {
      signals.step(DT);
      stepVehicle(sim, driveLanes(g, signals, ai, sim, [], rand, DT), VEHICLE_SPECS.sedan, DT);
    }
    let still = 0;
    for (let t = 0; t < 3 && Math.hypot(sim.vx, sim.vz) < 0.3; t += DT) {
      signals.step(DT);
      stepVehicle(sim, driveLanes(g, signals, ai, sim, [], rand, DT), VEHICLE_SPECS.sedan, DT);
      still += DT;
    }
    expect(still).toBeGreaterThan(0.2);
    expect(still).toBeLessThan(1.5);
  });
});

describe('graph signals', () => {
  it('give opposite arms the same light, the crossing arms another, never both green', () => {
    const g = cross();
    const signals = new GraphSignals(g);
    // Lanes arriving at the middle (node 0) run b → a: back = 1.
    const [fromN, fromE, fromS, fromW] = [0, 1, 2, 3].map((e) => e * 2 + 1);
    for (let t = 0; t < 60; t += 0.25) {
      signals.step(0.25);
      expect(signals.light(fromN)).toBe(signals.light(fromS));
      expect(signals.light(fromE)).toBe(signals.light(fromW));
      expect(signals.light(fromN) === 'green' && signals.light(fromE) === 'green').toBe(false);
    }
    // The far ends of the arms have no lights.
    expect(signals.light(0)).toBeNull();
  });
});
