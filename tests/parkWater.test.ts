import { describe, expect, it } from 'vitest';
import { SPRINKLER_CYCLE, SPRINKLER_ON, sprinklerAngle, sprinklerOn } from '../src/world/parkWater';

describe('park water', () => {
  it('runs sprinklers part of each cycle and sweeps them about their facing', () => {
    const s = { x: 0, z: 0, facing: 0.4, phase: 12 };
    let on = 0;
    for (let t = 0; t < SPRINKLER_CYCLE; t += 0.5) if (sprinklerOn(s.phase, t)) on += 0.5;
    expect(on).toBeCloseTo(SPRINKLER_ON, 0);
    for (let t = 0; t < 20; t += 0.3) expect(Math.abs(sprinklerAngle(s, t) - s.facing)).toBeLessThanOrEqual(1.14);
  });
});
