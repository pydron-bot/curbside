import { theCity } from './cityWorld';
import { describe, expect, it } from 'vitest';
import { LOD_FAR, LOD_NEAR, SimLod, newSimClock } from '../src/systems/simLod';
import { fullRateDriver, spawnAiAt } from '../src/systems/traffic';
import { fullRatePed, spawnPed, stepCrowdPed } from '../src/systems/crowd';
import { random } from './helpers';

const DT = 1 / 60;
/** Everything off screen: the view is far away. */
const NOWHERE = { minX: 1e6, minZ: 1e6, maxX: 1e6 + 1, maxZ: 1e6 + 1 };

describe('off-screen traffic', () => {
  theCity();

  it('a driver on the roads thinks every step (its lane route has no decision to hold between ticks)', () => {
    const rand = random(6);
    const { driver } = spawnAiAt(4, -100, Math.PI, rand)!;
    expect(fullRateDriver(driver)).toBe(true);
    const lod = new SimLod();
    const clock = newSimClock();
    for (const tier of [LOD_NEAR, LOD_FAR] as const) {
      lod.begin(0, 0, NOWHERE);
      expect(lod.due(clock, tier, DT, fullRateDriver(driver))).toBe(DT);
    }
  });
});

describe('off-screen walkers', () => {
  it('cover the same ground on 15 Hz and 5 Hz ticks as every step', () => {
    for (const tier of [LOD_NEAR, LOD_FAR] as const) {
      const a = spawnPed(4, 4, 0, 0.2, random(9));
      const b = spawnPed(4, 4, 0, 0.2, random(9));
      const ra = random(11);
      const rb = random(11);
      const lod = new SimLod();
      const clock = newSimClock();
      let maxGap = 0;
      for (let i = 0; i < 60 * 30; i++) {
        lod.begin(0, 0, NOWHERE);
        stepCrowdPed(a, [], ra, DT);
        const dt = lod.due(clock, tier, DT, fullRatePed(b));
        if (dt > 0) stepCrowdPed(b, [], rb, dt);
        // Compared on b's ticks (between them b stands where it last was).
        if (dt > 0) maxGap = Math.max(maxGap, Math.hypot(a.s.x - b.s.x, a.s.z - b.s.z));
      }
      // Same corners, same pace: never more than a stride or two apart.
      expect(maxGap).toBeLessThan(1);
    }
  });

  it('officers, fighters, shooters, the hurt and other systems\' people always think every step', () => {
    const p = spawnPed(0, 0, 0, 0.5, random(1));
    p.street = true;
    expect(fullRatePed(p)).toBe(false);
    expect(fullRatePed({ ...p, street: false, scene: true })).toBe(false);
    expect(fullRatePed({ ...p, street: false })).toBe(true); // a gang member, a story character
    expect(fullRatePed({ ...p, role: 'cop' })).toBe(true);
    expect(fullRatePed({ ...p, mode: 'fight' })).toBe(true);
    expect(fullRatePed({ ...p, mode: 'shoot' })).toBe(true);
    expect(fullRatePed({ ...p, stagger: 0.2 })).toBe(true);
    expect(fullRatePed({ ...p, burning: 2 })).toBe(true);
  });
});
