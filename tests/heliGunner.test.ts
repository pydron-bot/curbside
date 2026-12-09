import { describe, expect, it } from 'vitest';
import {
  AIM_AGAIN,
  AIM_FIRST,
  BURST_MAX,
  BURST_MIN,
  GUN_RANGE,
  GUNNER_FROM,
  LOSE_AFTER,
  PAUSE_MIN,
  createGunner,
  resetGunner,
  stepGunner,
  type GunnerView,
} from '../src/systems/heliGunner';
import { HELI_FROM } from '../src/systems/helicopter';
import { random } from './helpers';

const DT = 1 / 60;

function view(x = 0, z = 0, vx = 0, vz = 0, clear = true): GunnerView {
  return { clear, hx: x - 6, hz: z - 8, x, z, vx, vz };
}

/**
 * A minute of a target driving (or walking) at `speed`, weaving, always in
 * the light: the share of rounds that hit a car's body (CAR_BODY's capsule)
 * or someone on foot (combat's ped hit radius).
 */
function hitRate(speed: number, inCar: boolean, seeds = 12): number {
  let rounds = 0;
  let hits = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const g = createGunner();
    const rand = random(seed);
    const v = view();
    let t = 0;
    for (let i = 0; i < 60 * 60; i++) {
      t += DT;
      const head = Math.sin(t * 0.6) * 1.2;
      const fx = Math.cos(head);
      const fz = Math.sin(head);
      v.vx = fx * speed;
      v.vz = fz * speed;
      v.x += v.vx * DT;
      v.z += v.vz * DT;
      v.hx = v.x - 6;
      v.hz = v.z - 8;
      if (stepGunner(g, v, DT, rand) !== 'round') continue;
      rounds++;
      const dx = g.shotX - v.x;
      const dz = g.shotZ - v.z;
      if (inCar) {
        const along = Math.max(-1.38, Math.min(1.38, dx * fx + dz * fz));
        if (Math.hypot(dx - fx * along, dz - fz * along) < 0.98) hits++;
      } else if (Math.hypot(dx, dz) < 0.45) hits++;
    }
  }
  return hits / rounds;
}

describe('helicopter door gunner', () => {
  it('only rides along at five stars, with the helicopter', () => {
    expect(GUNNER_FROM).toBe(5);
    expect(GUNNER_FROM).toBeGreaterThanOrEqual(HELI_FROM);
  });

  it('aims for a few seconds before the first burst (the warning), cued once', () => {
    const g = createGunner();
    const rand = random(1);
    const cues: string[] = [];
    let firstRound = -1;
    for (let t = 0; t < 10 && firstRound < 0; t += DT) {
      const cue = stepGunner(g, view(), DT, rand);
      if (cue !== 'none') cues.push(cue);
      if (cue === 'round') firstRound = t;
    }
    expect(cues[0]).toBe('aim');
    expect(cues.filter((c) => c === 'aim')).toHaveLength(1);
    expect(firstRound).toBeGreaterThanOrEqual(AIM_FIRST - 0.05);
    expect(firstRound).toBeLessThan(AIM_FIRST + 0.2);
  });

  it('fires short bursts with pauses between', () => {
    const g = createGunner();
    const rand = random(2);
    const bursts: number[] = [];
    const gaps: number[] = [];
    let last = -Infinity;
    for (let t = 0; t < 60; t += DT) {
      if (stepGunner(g, view(), DT, rand) !== 'round') continue;
      if (t - last > 0.5) {
        if (last > -Infinity) gaps.push(t - last);
        bursts.push(0);
      }
      bursts[bursts.length - 1]++;
      last = t;
    }
    expect(bursts.length).toBeGreaterThan(12);
    // The last burst may be cut off by the end of the minute.
    for (const n of bursts.slice(0, -1)) {
      expect(n).toBeGreaterThanOrEqual(BURST_MIN);
      expect(n).toBeLessThanOrEqual(BURST_MAX);
    }
    for (const gap of gaps) expect(gap).toBeGreaterThan(PAUSE_MIN);
  });

  it('holds fire without a clear shot, stops a burst short, and aims again after losing them', () => {
    const g = createGunner();
    const rand = random(3);
    for (let t = 0; t < 5; t += DT) stepGunner(g, view(0, 0, 0, 0, false), DT, rand);
    expect(g.phase).toBe('idle');
    // Into a burst, then the light's off them.
    while (g.phase !== 'burst') stepGunner(g, view(), DT, rand);
    stepGunner(g, view(0, 0, 0, 0, false), DT, rand);
    expect(g.phase).toBe('pause');
    let fired = false;
    for (let t = 0; t < LOSE_AFTER + 0.1; t += DT) if (stepGunner(g, view(0, 0, 0, 0, false), DT, rand) === 'round') fired = true;
    expect(fired).toBe(false);
    expect(g.phase).toBe('idle');
    // Back in the light: a shorter aim this time.
    expect(stepGunner(g, view(), DT, rand)).toBe('aim');
    expect(g.timer).toBe(AIM_AGAIN);
    resetGunner(g);
    expect(stepGunner(g, view(), DT, rand)).toBe('aim');
    expect(g.timer).toBe(AIM_FIRST);
  });

  it('holds fire out of range', () => {
    const g = createGunner();
    const rand = random(4);
    const v = view();
    v.hx = GUN_RANGE + 5;
    v.hz = 0;
    for (let t = 0; t < 10; t += DT) expect(stepGunner(g, v, DT, rand)).toBe('none');
  });

  it('warns: the aim fills 0 to 1 before the burst', () => {
    const g = createGunner();
    const rand = random(5);
    stepGunner(g, view(), DT, rand);
    for (let t = 0; t < AIM_FIRST / 2; t += DT) stepGunner(g, view(), DT, rand);
    expect(g.warn).toBeGreaterThan(0.4);
    expect(g.warn).toBeLessThan(0.6);
  });

  it('is deadly on someone standing still, beatable on the move, and worse against a fast car', () => {
    const still = hitRate(0, false);
    const running = hitRate(6, false);
    const slowCar = hitRate(5, true);
    const midCar = hitRate(15, true);
    const fastCar = hitRate(25, true);
    expect(still).toBeGreaterThan(0.3);
    expect(running).toBeLessThan(still / 3);
    expect(slowCar).toBeGreaterThan(0.6);
    expect(midCar).toBeLessThan(slowCar / 2);
    expect(fastCar).toBeLessThan(0.08);
    expect(fastCar).toBeGreaterThan(0);
  });
});
