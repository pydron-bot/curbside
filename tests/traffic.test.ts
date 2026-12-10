import { citySignals, theCity } from './cityWorld';
import { describe, expect, it } from 'vitest';
import { SEDAN, createVehicleState, speed, stepVehicle, type VehicleState } from '../src/entities/vehicle';
import { collideVehicleStatic, collideVehicles } from '../src/systems/physics';
import { clearDistance, driveAi, isHopeless, reactToHit, rerouteAi, scareDriver, shouldYield, spawnAiAt } from '../src/systems/traffic';
import { StaticGrid } from '../src/world/collision';
import { random } from './helpers';

const DT = 1 / 60;
/** Heading north (-z), vehicle convention. */
const NORTH = Math.PI;
/** The City's lights run with the sim (main.ts steps them each frame). */
const lights = citySignals();

describe('AI driving', () => {
  const city = theCity();
  const grid = new StaticGrid(city.obstacles);

  /** A car in the City's lane nearest (x, z), going `heading`'s way. */
  function makeCar(x: number, z: number, heading: number, seed: number) {
    const rand = random(seed);
    const s = spawnAiAt(x, z, heading, rand)!;
    const car: VehicleState = { ...createVehicleState(), x: s.x, z: s.z, heading: s.heading, vx: 0, vz: 0, yawRate: 0 };
    return { car, ai: s.driver, rand };
  }

  it('drives a long route through the city without hitting buildings', () => {
    const { car, ai, rand } = makeCar(4, -30, NORTH, 7);
    let hits = 0;
    let lanes = 0;
    let last = ai.lanes!.lane;
    for (let i = 0; i < 60 * 90; i++, lights.step(DT)) {
      stepVehicle(car, driveAi(ai, car, [], rand, DT), SEDAN, DT);
      if (collideVehicleStatic(car, grid) > 1) hits++;
      if (ai.lanes!.lane !== last) lanes++;
      last = ai.lanes!.lane;
    }
    expect(hits).toBe(0);
    expect(lanes).toBeGreaterThan(8);
  });

  it('stays in its lane on a straight', () => {
    // Northbound on the road at x = 0, mid-block: its lane is at x = +4.
    const { car, ai, rand } = makeCar(4, -70, NORTH, 1);
    for (let i = 0; i < 60 * 3; i++, lights.step(DT)) stepVehicle(car, driveAi(ai, car, [], rand, DT), SEDAN, DT);
    expect(car.z).toBeLessThan(-80);
    expect(car.x).toBeGreaterThan(2.5);
    expect(car.x).toBeLessThan(5.5);
  });

  it('stops behind a stationary obstacle', () => {
    const { car, ai, rand } = makeCar(4, -140, NORTH, 2);
    const blocker = { x: 4, z: car.z - 20, halfWidth: 1 };
    for (let i = 0; i < 60 * 8; i++, lights.step(DT)) stepVehicle(car, driveAi(ai, car, [blocker], rand, DT), SEDAN, DT);
    expect(speed(car)).toBeLessThan(0.5);
    const gap = clearDistance(car, [blocker]);
    expect(gap).toBeGreaterThan(0.5);
    expect(gap).toBeLessThan(6);
  });

  it('a queue of AI cars does not pile into each other', () => {
    // Lined up on the same lane, 10 m apart.
    const cars = [0, 1, 2, 3].map((k) => makeCar(4, -100 + k * 10, NORTH, 10 + k));
    let maxImpact = 0;
    for (let i = 0; i < 60 * 20; i++, lights.step(DT)) {
      for (const c of cars) {
        const obs = cars.filter((o) => o !== c).map((o) => ({ x: o.car.x, z: o.car.z, halfWidth: 1 }));
        stepVehicle(c.car, driveAi(c.ai, c.car, obs, c.rand, DT), SEDAN, DT);
        collideVehicleStatic(c.car, grid);
      }
      for (let a = 0; a < cars.length; a++)
        for (let b = a + 1; b < cars.length; b++) maxImpact = Math.max(maxImpact, collideVehicles(cars[a].car, cars[b].car));
    }
    expect(maxImpact).toBeLessThan(3);
  });
});

describe('AI getting unstuck', () => {
  const city = theCity();
  const grid = new StaticGrid(city.obstacles);
  const nearObstacle = (x: number, z: number) =>
    city.obstacles.some((o) => x > o.minX - 1.5 && x < o.maxX + 1.5 && z > o.minZ - 1.5 && z < o.maxZ + 1.5);

  /** Drive for `seconds`; returns how far it got along its route, m. */
  function drive(car: VehicleState, ai: NonNullable<ReturnType<typeof spawnAiAt>>['driver'], rand: () => number, seconds: number) {
    const from = ai.lanes!.odo;
    for (let i = 0; i < 60 * seconds; i++, lights.step(DT)) {
      stepVehicle(car, driveAi(ai, car, [], rand, DT), SEDAN, DT);
      collideVehicleStatic(car, grid);
    }
    return ai.lanes!.odo - from;
  }

  it('backs out of a wall it has driven into', () => {
    const rand = random(4);
    // A wreck-sized wall across the lane ahead (not in the obstacle list, so no braking).
    const wall = new StaticGrid([{ minX: 0, minZ: -100, maxX: 8, maxZ: -98 }]);
    const s = spawnAiAt(4, -90, NORTH, rand)!; // heading north (-Z) on x = +4, mid-block
    const car: VehicleState = { ...createVehicleState(), x: s.x, z: -90, heading: s.heading, vx: 0, vz: 0, yawRate: 0 };
    let reversed = false;
    for (let i = 0; i < 60 * 4; i++, lights.step(DT)) {
      const c = driveAi(s.driver, car, [], rand, DT);
      if (c.throttle < 0) reversed = true;
      stepVehicle(car, c, SEDAN, DT);
      collideVehicleStatic(car, wall);
    }
    expect(reversed).toBe(true);
  });

  it('cars knocked off the road find their way back (Monte Carlo over the city)', () => {
    const rand = random(7);
    let trials = 0;
    let stuck = 0;
    for (let n = 0; n < 4000 && trials < 200; n++) {
      const s = spawnAiAt((rand() * 12 - 6) * 64, (rand() * 12 - 6) * 64, rand() * Math.PI * 2, rand);
      if (!s) continue;
      // Shoved up to 12 m off the lane, facing anywhere.
      const x = s.x + (rand() * 2 - 1) * 12;
      const z = s.z + (rand() * 2 - 1) * 12;
      if (nearObstacle(x, z)) continue;
      const car: VehicleState = { ...createVehicleState(), x, z, heading: rand() * Math.PI * 2, vx: 0, vz: 0, yawRate: 0 };
      trials++;
      if (drive(car, s.driver, rand, 40) < 40) stuck++;
    }
    expect(trials).toBe(200);
    // Before unsticking/merging, about 1% never got anywhere; allow a stray alley.
    expect(stuck).toBeLessThanOrEqual(1);
  });

  it('re-routes from where it is when shoved far off its lane', () => {
    const rand = random(8);
    const s = spawnAiAt(4, -100, NORTH, rand)!; // northbound on x = +4
    // Blasted onto the east-west road at z = -64, pointing east.
    const car: VehicleState = { ...createVehicleState(), x: 40, z: -64 + 4, heading: Math.PI / 2, vx: 0, vz: 0, yawRate: 0 };
    rerouteAi(s.driver, car, rand);
    const ahead = { x: 0, z: 0 };
    for (let i = 0; i < 60 * 3; i++, lights.step(DT)) stepVehicle(car, driveAi(s.driver, car, [], rand, DT), SEDAN, DT);
    Object.assign(ahead, { x: car.x, z: car.z });
    // On along the road it was on, east, in its lane.
    expect(ahead.x).toBeGreaterThan(48);
    expect(Math.abs(ahead.z - (-64 + 4))).toBeLessThan(2);
    expect(drive(car, s.driver, rand, 20)).toBeGreaterThan(40);
  });

  it('flags a car wedged for good as hopeless, but not one queueing in traffic', () => {
    const rand = random(10);
    const s = spawnAiAt(4, -95, NORTH, rand)!;
    const box = new StaticGrid([
      { minX: -2, minZ: -99, maxX: 10, maxZ: -97.6 },
      { minX: -2, minZ: -92.4, maxX: 10, maxZ: -91 },
      { minX: -2, minZ: -99, maxX: 0, maxZ: -91 },
      { minX: 8, minZ: -99, maxX: 10, maxZ: -91 },
    ]);
    const car: VehicleState = { ...createVehicleState(), x: 4, z: -95, heading: s.heading, vx: 0, vz: 0, yawRate: 0 };
    for (let i = 0; i < 60 * 20; i++, lights.step(DT)) {
      stepVehicle(car, driveAi(s.driver, car, [], rand, DT), SEDAN, DT);
      collideVehicleStatic(car, box);
    }
    expect(isHopeless(s.driver)).toBe(true);

    const q = spawnAiAt(4, -150, NORTH, rand)!;
    const queued: VehicleState = { ...createVehicleState(), x: q.x, z: q.z, heading: q.heading, vx: 0, vz: 0, yawRate: 0 };
    const blocker = { x: 4, z: q.z - 20, halfWidth: 1 };
    for (let i = 0; i < 60 * 20; i++, lights.step(DT)) {
      stepVehicle(queued, driveAi(q.driver, queued, [blocker], rand, DT), SEDAN, DT);
      collideVehicleStatic(queued, grid);
    }
    expect(isHopeless(q.driver)).toBe(false);
  });
});

describe('traffic reactions', () => {
  function onRoad(seed = 1) {
    const rand = random(seed);
    const s = spawnAiAt(4, -70, NORTH, rand)!;
    const car: VehicleState = { ...createVehicleState(), x: s.x, z: s.z, heading: s.heading, vx: 0, vz: 0, yawRate: 0 };
    return { car, ai: s.driver, rand };
  }

  it('honks at the player blocking its lane, but not at a car queueing ahead', () => {
    for (const player of [true, false]) {
      const { car, ai, rand } = onRoad(3);
      const fx = Math.sin(car.heading);
      const fz = Math.cos(car.heading);
      const blocker = { x: car.x + fx * 6, z: car.z + fz * 6, halfWidth: 0.4, player };
      let honks = 0;
      for (let i = 0; i < 60 * 5; i++, lights.step(DT)) {
        stepVehicle(car, driveAi(ai, car, [blocker], rand, DT), SEDAN, DT);
        if (ai.honk > 0) {
          honks++;
          ai.honk = 0;
        }
      }
      expect(honks > 0).toBe(player);
    }
  });

  it('panicking drivers go much faster than cruising ones', () => {
    const calm = onRoad(4);
    const scared = onRoad(4);
    scareDriver(scared.ai, 10);
    let top = [0, 0];
    for (let i = 0; i < 60 * 5; i++, lights.step(DT)) {
      stepVehicle(calm.car, driveAi(calm.ai, calm.car, [], calm.rand, DT), SEDAN, DT);
      stepVehicle(scared.car, driveAi(scared.ai, scared.car, [], scared.rand, DT), SEDAN, DT);
      top = [Math.max(top[0], speed(calm.car)), Math.max(top[1], speed(scared.car))];
    }
    expect(top[1]).toBeGreaterThan(top[0] + 2.5);
    expect(scared.ai.mood).toBe('panic');
  });

  it('pulls over to the kerb and slows for a siren coming up behind', () => {
    const { car, ai, rand } = onRoad(5);
    for (let i = 0; i < 60 * 1.5; i++, lights.step(DT)) stepVehicle(car, driveAi(ai, car, [], rand, DT), SEDAN, DT);
    const fx = Math.sin(car.heading);
    const fz = Math.cos(car.heading);
    const siren = { ...createVehicleState(), x: car.x - fx * 20, z: car.z - fz * 20, heading: car.heading, vx: 0, vz: 0, yawRate: 0 };
    expect(shouldYield(car, siren)).toBe(true);
    // Head-on, close: yes. Behind but on a crossing road: no.
    expect(shouldYield(car, { ...siren, x: car.x + fx * 20, z: car.z + fz * 20, heading: car.heading + Math.PI })).toBe(true);
    expect(shouldYield(car, { ...siren, heading: car.heading + Math.PI / 2 })).toBe(false);
    const laneX = car.x;
    for (let i = 0; i < 60 * 2.5; i++, lights.step(DT)) {
      ai.yielding = 1;
      stepVehicle(car, driveAi(ai, car, [], rand, DT), SEDAN, DT);
    }
    expect(speed(car)).toBeLessThan(4);
    // Heading north (-Z), the kerb side is +X.
    expect(car.x - laneX).toBeGreaterThan(0.8);
  });

  it('reacts to a hard hit: panic, rage or bail, about 55/25/20', () => {
    const rand = random(8);
    const tally = { panic: 0, rage: 0, bail: 0 };
    for (let i = 0; i < 1000; i++) tally[reactToHit(onRoad(1).ai, rand)]++;
    expect(tally.panic).toBeGreaterThan(500);
    expect(tally.panic).toBeLessThan(600);
    expect(tally.rage).toBeGreaterThan(200);
    expect(tally.rage).toBeLessThan(300);
    expect(tally.bail).toBeGreaterThan(150);
    expect(tally.bail).toBeLessThan(250);
  });
});
