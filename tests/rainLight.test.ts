import { describe, expect, it } from 'vitest';
import { RAIN_SHADOW_KEEP, RAIN_SUN_CUT, rainShadow, rainSun } from '../src/render/sceneLighting';

describe('overcast in rain', () => {
  it('dims the sun and softens shadows as the rain sets in, and no further', () => {
    expect(rainSun(0)).toBe(1);
    expect(rainShadow(0)).toBe(1);
    expect(rainSun(1)).toBeCloseTo(1 - RAIN_SUN_CUT, 9);
    expect(rainShadow(1)).toBeCloseTo(RAIN_SHADOW_KEEP, 9);
    expect(rainSun(2)).toBe(rainSun(1));
    expect(rainSun(-1)).toBe(1);
    for (let r = 0; r < 1; r += 0.1) {
      expect(rainSun(r + 0.1)).toBeLessThan(rainSun(r));
      expect(rainShadow(r + 0.1)).toBeLessThan(rainShadow(r));
    }
  });
});
