/**
 * People and traffic at a busy signalled junction, many times over: cars
 * on every approach, a crowd walking the four corners around it and
 * crossing. Peds wait at the kerb for their light or a gap, cars brake for
 * anyone in the road, so nobody should be run over; people should still get
 * across, and (bar the bold few, who cross against the light once fed up)
 * only step off on their own green.
 */
import { describe, expect, it } from 'vitest';
import { createVehicleState, stepVehicle, VEHICLE_SPECS, type VehicleState } from '../src/entities/vehicle';
import { pedObstacleWidth, spawnPed, stepCrowdPed, type PedAgent } from '../src/systems/crowd';
import { collideVehicles } from '../src/systems/physics';
import { driveAi, spawnAi, vehicleObstacles, type AiDriver, type Obstacle } from '../src/systems/traffic';
import { core } from '../src/world/city';
import { turnLeft, turnRight, type Dir } from '../src/world/roads';
import { SIGNAL_CYCLE, eastWest, greenLeft, signalAt, type Signal, type SignalView } from '../src/world/signals';
import { random } from './helpers';

const DT = 1 / 30;

/** The real cycle at every junction. */
class Lights implements SignalView {
  time: number;
  constructor(t0: number) {
    this.time = t0;
  }
  at(_ix: number, _iz: number, dir: Dir): Signal {
    return signalAt(eastWest(dir), this.time);
  }
  greenLeft(_ix: number, _iz: number, dir: Dir): number {
    return greenLeft(eastWest(dir), this.time);
  }
}

interface Car {
  car: VehicleState;
  ai: AiDriver;
  rand: () => number;
  dir: Dir;
}

function newCar(seed: number, dir: Dir, t: number): Car | null {
  const r = random(seed);
  const s = spawnAi(0, 0, dir, t, r);
  if (!s) return null;
  const pick = r();
  s.driver.next = pick < 0.3 ? turnLeft(dir) : pick < 0.7 ? dir : turnRight(dir);
  return { car: createVehicleState(s.x, s.z, s.heading), ai: s.driver, rand: r, dir };
}

interface Report {
  struck: string[];
  crossings: number;
  /** Non-bold peds who stepped off a signalled kerb while their light wasn't green. */
  againstLight: number;
  carsThrough: number;
}

function soak(seed: number, secs = 90): Report {
  const rand = random(seed);
  const lights = new Lights(rand() * SIGNAL_CYCLE);
  const cars: Car[] = [];
  let carSeed = seed * 1000;
  for (const dir of [0, 1, 2, 3] as Dir[]) {
    for (let k = 0; k < 3; k++) {
      const c = newCar(carSeed++, dir, 0.75 - k * 0.25);
      if (c) cars.push(c);
    }
  }
  // Peds on the four blocks around junction (0, 0), spread round their sides.
  const peds: PedAgent[] = [];
  const blocks = [
    [core(7), core(7)],
    [core(8), core(7)],
    [core(7), core(8)],
    [core(8), core(8)],
  ];
  for (let i = 0; i < 24; i++) {
    const [bx, bz] = blocks[i % 4];
    peds.push(spawnPed(bx, bz, Math.floor(rand() * 4), rand(), rand));
  }
  const obstacles: Obstacle[] = [];
  const struck: string[] = [];
  let crossings = 0;
  let againstLight = 0;
  let carsThrough = 0;
  const wasKerb = peds.map(() => 0);
  for (let t = 0; t < secs; t += DT) {
    lights.time += DT;
    obstacles.length = 0;
    for (const c of cars) vehicleObstacles(c.car, false, (x, z, halfWidth, player, owner) => obstacles.push({ x, z, halfWidth, player, owner }));
    for (const p of peds) obstacles.push({ x: p.s.x, z: p.s.z, halfWidth: pedObstacleWidth(p) });
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      stepVehicle(c.car, driveAi(c.ai, c.car, obstacles, c.rand, DT, lights), VEHICLE_SPECS.sedan, DT);
      // Gone through and away: a fresh car on a random approach keeps the junction busy.
      if (Math.hypot(c.car.x, c.car.z) > 70 && (c.ai.ix !== 0 || c.ai.iz !== 0)) {
        // Mid-block, clear of other cars and of anyone in the road (in the game they appear off screen).
        const fresh = newCar(carSeed++, Math.floor(rand() * 4) as Dir, 0.5);
        const clear =
          fresh &&
          cars.every((o) => Math.hypot(o.car.x - fresh.car.x, o.car.z - fresh.car.z) > 9) &&
          peds.every((p) => Math.hypot(p.s.x - fresh.car.x, p.s.z - fresh.car.z) > 9);
        if (fresh && clear) {
          cars[i] = fresh;
          carsThrough++;
        }
      }
    }
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) collideVehicles(cars[i].car, cars[j].car);
    const vs = cars.map((c) => c.car);
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      const kerb = p.kerb ?? 0;
      const e = stepCrowdPed(p, vs, rand, DT, undefined, lights);
      if (e?.kind === 'struck') {
        const v = e.car;
        struck.push(`seed ${seed} t ${t.toFixed(1)}: ped ${i} at (${p.s.x.toFixed(1)}, ${p.s.z.toFixed(1)}) by a car at ${Math.hypot(v.vx, v.vz).toFixed(1)} m/s`);
      }
      // Stepped off the kerb this step: whose light was it?
      if (wasKerb[i] && !p.kerb && p.crossing) {
        crossings++;
        const parallel: Dir = kerb === 1 ? 1 : 0;
        if (lights.at(0, 0, parallel) !== 'green' && Math.abs(p.s.x) < 20 && Math.abs(p.s.z) < 20 && !bold(p)) againstLight++;
      }
      wasKerb[i] = p.kerb ?? 0;
    }
  }
  return { struck, crossings, againstLight, carsThrough };
}

/** Matches crowd.ts's boldness trait (the hash of their pace). */
function bold(p: PedAgent): boolean {
  const v = p.pace * 9137.31;
  return v - Math.floor(v) > 0.8;
}

describe('people crossing at a busy signalled junction', () => {
  it('nobody is run over, people get across, and only the bold cross against the light', () => {
    const all: Report = { struck: [], crossings: 0, againstLight: 0, carsThrough: 0 };
    for (let seed = 1; seed <= 12; seed++) {
      const r = soak(seed);
      all.struck.push(...r.struck);
      all.crossings += r.crossings;
      all.againstLight += r.againstLight;
      all.carsThrough += r.carsThrough;
    }
    if (process.env.CROSSING_REPORT) process.stderr.write(`${all.crossings} crossings, ${all.againstLight} against the light, ${all.carsThrough} cars through, ${all.struck.length} struck\n${all.struck.slice(0, 20).join('\n')}\n`);
    expect(all.struck).toEqual([]);
    expect(all.againstLight).toBe(0);
    expect(all.crossings).toBeGreaterThan(100);
    expect(all.carsThrough).toBeGreaterThan(100);
  }, 60000);
});
