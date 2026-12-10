import { theCity } from './cityWorld';
import { describe, expect, it } from 'vitest';
import { createVehicleState } from '../src/entities/vehicle';
import { cower, hurtPed, knockDown, scare, stepCrowdPed } from '../src/systems/crowd';
import { collidePedStatic } from '../src/systems/physics';
import { StaticGrid } from '../src/world/collision';
import { random, pedOnBlock } from './helpers';

const DT = 1 / 60;

describe('crowd', () => {
  theCity();

  it('walks the sidewalks and crosses streets over time', () => {
    const rand = random(5);
    const grid = new StaticGrid(theCity().obstacles);
    const p = pedOnBlock(8, 8, 0, 0.5, rand);
    const blocks = new Set<string>();
    let stuckFrames = 0;
    for (let i = 0; i < 60 * 600; i++) {
      const before = { x: p.s.x, z: p.s.z };
      stepCrowdPed(p, [], rand, DT);
      collidePedStatic(p.s, grid);
      // Standing still on purpose (a pause, at the kerb) isn't stuck.
      if (Math.hypot(p.s.x - before.x, p.s.z - before.z) < 1e-4 && !p.pause && !p.kerb) stuckFrames++;
      blocks.add(`${Math.floor(p.s.x / 64)},${Math.floor(p.s.z / 64)}`);
    }
    expect(blocks.size).toBeGreaterThan(2);
    expect(stuckFrames).toBeLessThan(60 * 12);
  });

  it('dodges a speeding car and gets knocked down if hit', () => {
    const rand = random(1);
    const p = pedOnBlock(8, 8, 0, 0.5, rand);
    const car = createVehicleState(p.s.x, p.s.z + 12); // facing -Z, straight at the ped
    car.vz = -15;
    stepCrowdPed(p, [car], rand, DT);
    expect(p.mode).toBe('flee');

    const q = pedOnBlock(8, 8, 0, 0.5, rand);
    const hitter = createVehicleState(q.s.x, q.s.z + 2);
    hitter.vz = -12;
    stepCrowdPed(q, [hitter], rand, DT);
    expect(q.mode).toBe('down');
    for (let i = 0; i < 60 * 3.2; i++) stepCrowdPed(q, [], rand, DT);
    expect(q.mode).toBe('flee'); // got up and ran
  });

  it('reports which car knocked them down, not just any car nearby', () => {
    const rand = random(3);
    const q = pedOnBlock(8, 8, 0, 0.5, rand);
    // A parked car right beside them (the player's, say) and another that runs them over.
    const parked = createVehicleState(q.s.x + 3.4, q.s.z);
    const hitter = createVehicleState(q.s.x, q.s.z + 2);
    hitter.vz = -18;
    const e = stepCrowdPed(q, [parked, hitter], rand, DT);
    expect(q.mode).toBe('down');
    expect(e).toEqual({ kind: 'struck', car: hitter });
    // Lying there afterwards isn't a fresh hit.
    expect(stepCrowdPed(q, [parked], rand, DT)).toBeNull();
  });

  it('scare sends a ped running away from the source', () => {
    const rand = random(2);
    const p = pedOnBlock(8, 8, 0, 0.5, rand);
    const x0 = p.s.x;
    scare(p, x0 - 1, p.s.z);
    for (let i = 0; i < 60; i++) stepCrowdPed(p, [], rand, DT);
    expect(p.s.x).toBeGreaterThan(x0 + 2);
  });
});

describe('fighting back', () => {
  const DT2 = 1 / 60;
  const on = (x: number, z: number) => ({ x, z, inCar: false, alive: true });

  it('a provoked fighter closes in and throws punches', async () => {
    const { provoke } = await import('../src/systems/crowd');
    const rand = random(9);
    const p = pedOnBlock(8, 8, 0, 0.5, rand);
    p.temper = 'fighter';
    const target = on(p.s.x + 8, p.s.z);
    provoke(p, target.x, target.z);
    let punches = 0;
    for (let i = 0; i < 60 * 5; i++) if (stepCrowdPed(p, [], rand, DT2, target)?.kind === 'punch') punches++;
    expect(Math.hypot(p.s.x - target.x, p.s.z - target.z)).toBeLessThan(1.5);
    expect(punches).toBeGreaterThanOrEqual(2);
  });

  it('an armed ped keeps distance and shoots toward the target', async () => {
    const { provoke } = await import('../src/systems/crowd');
    const rand = random(10);
    const p = pedOnBlock(8, 8, 0, 0.5, rand);
    p.temper = 'armed';
    const target = on(p.s.x + 3, p.s.z);
    provoke(p, target.x, target.z);
    const shots = [];
    for (let i = 0; i < 60 * 4; i++) {
      const e = stepCrowdPed(p, [], rand, DT2, target);
      if (e?.kind === 'shoot') shots.push(e);
    }
    expect(shots.length).toBeGreaterThanOrEqual(2);
    expect(shots[0].dirX).toBeGreaterThan(0.9); // aimed at the target (+X)
    expect(Math.hypot(p.s.x - target.x, p.s.z - target.z)).toBeGreaterThan(5); // backed off
  });

  it('calm peds just run, and hostiles give up when you are far away', async () => {
    const { provoke } = await import('../src/systems/crowd');
    const rand = random(11);
    const calm = pedOnBlock(8, 8, 0, 0.5, rand);
    calm.temper = 'calm';
    provoke(calm, calm.s.x - 1, calm.s.z);
    expect(calm.mode).toBe('flee');

    const angry = pedOnBlock(8, 8, 0, 0.5, rand);
    angry.temper = 'fighter';
    provoke(angry, angry.s.x, angry.s.z);
    stepCrowdPed(angry, [], rand, DT2, on(angry.s.x + 100, angry.s.z));
    expect(angry.mode).toBe('walk');
  });

  it('someone knocked down while provoked turns hostile on getting up', async () => {
    const { provoke, knockDown } = await import('../src/systems/crowd');
    const rand = random(12);
    const p = pedOnBlock(8, 8, 0, 0.5, rand);
    p.temper = 'fighter';
    knockDown(p, p.s.x - 1, p.s.z);
    provoke(p, p.s.x - 1, p.s.z);
    const target = on(p.s.x - 2, p.s.z);
    for (let i = 0; i < 60 * 3; i++) stepCrowdPed(p, [], rand, DT2, target);
    expect(p.mode).toBe('fight');
  });
});

describe('cowering', () => {
  theCity();

  it('cowers in place when scared stiff, then runs; a car coming or a hit snaps them out of it', () => {
    const rand = random(2);
    const p = pedOnBlock(8, 8, 0, 0.5, rand);
    const at = { x: p.s.x, z: p.s.z };
    cower(p, at.x + 3, at.z, 2);
    expect(p.cower).toBe(2);
    for (let i = 0; i < 60; i++) stepCrowdPed(p, [], rand, DT);
    expect(Math.hypot(p.s.x - at.x, p.s.z - at.z)).toBeLessThan(0.05);
    for (let i = 0; i < 120; i++) stepCrowdPed(p, [], rand, DT);
    expect(p.cower).toBe(0);
    expect(p.mode).toBe('flee');
    expect(p.s.x).toBeLessThan(at.x - 1); // ran away from the shot

    const q = pedOnBlock(8, 8, 0, 0.5, rand);
    cower(q, q.s.x + 3, q.s.z, 2);
    const car = createVehicleState(q.s.x, q.s.z + 12);
    car.vz = -15;
    stepCrowdPed(q, [car], rand, DT);
    expect(q.cower).toBe(0);

    const r = pedOnBlock(8, 8, 0, 0.5, rand);
    cower(r, r.s.x + 3, r.s.z, 2);
    hurtPed(r, 10, r.s.x + 1, r.s.z);
    expect(r.cower).toBe(0);
    const cop = pedOnBlock(8, 8, 0, 0.5, rand);
    cop.role = 'cop';
    cower(cop, cop.s.x + 3, cop.s.z, 2);
    expect(cop.cower).toBe(0);
  });

  it('knocked down, they face what hit them (so they fall on their back away from it)', () => {
    const p = pedOnBlock(8, 8, 0, 0.5, random(3));
    knockDown(p, p.s.x + 2, p.s.z, 3);
    expect(Math.sin(p.s.heading)).toBeCloseTo(1, 5); // facing +X, toward the hit
    expect(p.s.vx).toBeLessThan(0); // sliding away from it
    // Hit again where they lie: they slide, but don't spin round on the ground.
    knockDown(p, p.s.x, p.s.z + 2, 3);
    expect(Math.sin(p.s.heading)).toBeCloseTo(1, 5);
    expect(p.s.vz).toBeLessThan(0);
  });
});

describe('the injured', () => {
  it('stay down (the get-up clip never starts) until let go, then get up as usual', () => {
    const rand = random(5);
    const p = pedOnBlock(3, 3, 0, 0.5, rand);
    expect(hurtPed(p, 200, p.s.x + 1, p.s.z)).toBe('ko');
    p.injured = true;
    for (let t = 0; t < 60; t += 1 / 30) {
      stepCrowdPed(p, [], rand, 1 / 30);
      expect(p.mode).toBe('down');
      expect(p.timer).toBeGreaterThan(2);
    }
    p.injured = false;
    for (let t = 0; t < 5; t += 1 / 30) stepCrowdPed(p, [], rand, 1 / 30);
    expect(p.mode).not.toBe('down');
  });
});

describe('an officer running someone down', () => {
  it('goes round a building in the way rather than into its wall for good', () => {
    // A long wall square across the way, the goal behind it.
    const grid = new StaticGrid([{ minX: -15, maxX: 4, minZ: 10, maxZ: 12 }]);
    const p = pedOnBlock(0, 0, 0, 0, random(2));
    p.s.x = -2;
    p.s.z = 0;
    p.role = 'cop';
    p.mode = 'arrest';
    p.timer = 5;
    p.goalX = -5;
    p.goalZ = 30;
    const target = { x: -5, z: 30, inCar: false, alive: true };
    for (let i = 0; i < 60 * 20; i++) {
      p.timer = 5;
      stepCrowdPed(p, [], random(3), 1 / 60, target);
      collidePedStatic(p.s, grid);
    }
    expect(Math.hypot(p.s.x + 5, p.s.z - 30)).toBeLessThan(2);
  });
});
