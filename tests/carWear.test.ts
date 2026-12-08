import { describe, expect, it } from 'vitest';
import { carWear } from '../src/render/vehicleBatch';

describe('car wear', () => {
  const rolls = Array.from({ length: 1000 }, (_v, i) => (i + 0.5) / 1000);

  it('mostly a little grimy, some dirty, a tenth rusting beaters', () => {
    const w = rolls.map((r) => carWear('sedan', r));
    expect(w.every((x) => x >= 0 && x <= 1)).toBe(true);
    expect(w.filter((x) => x < 0.4).length / w.length).toBeCloseTo(0.7, 1);
    expect(w.filter((x) => x >= 0.75).length / w.length).toBeCloseTo(0.1, 1);
  });

  it('keeps the services and the limo clean (no rust: wear under 0.55)', () => {
    for (const a of ['police', 'police_suv', 'swat', 'ambulance', 'firetruck', 'cop_bike', 'limo'] as const) {
      expect(Math.max(...rolls.map((r) => carWear(a, r)))).toBeLessThan(0.55);
    }
  });
});
