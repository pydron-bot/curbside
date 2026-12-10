import { describe, expect, it } from 'vitest';
import { TRAITS, TRAIT_SHARES, reactDelay, rollTrait, type DriverTrait } from '../src/systems/driverTraits';
import { createDriver, reactToHit } from '../src/systems/traffic';
import { random } from './helpers';


describe('driver traits: the roll', () => {
  it('rolls each trait in its share', () => {
    const counts: Record<string, number> = {};
    const n = 20000;
    const rand = random(11);
    for (let i = 0; i < n; i++) {
      const t = rollTrait(rand());
      counts[t] = (counts[t] ?? 0) + 1;
    }
    for (const [t, share] of TRAIT_SHARES) expect(counts[t] / n, t).toBeCloseTo(share, 1);
    expect(TRAIT_SHARES.reduce((a, [, s]) => a + s, 0)).toBeCloseTo(1, 6);
  });

  it('a fresh driver is ordinary; the beat is in range', () => {
    expect(createDriver(random(1)).trait).toBe('normal');
    expect(reactDelay('normal', 0.9)).toBe(0);
    expect(reactDelay('cautious', 0)).toBe(1.5);
    expect(reactDelay('distracted', 0.999)).toBeLessThan(3);
  });
});

describe('driver traits: hit by the player', () => {
  it('a hothead mostly rages; a Sunday driver or someone on their phone hardly ever', () => {
    const share = (trait: DriverTrait) => {
      const rand = random(21);
      let rage = 0;
      const n = 4000;
      for (let i = 0; i < n; i++) {
        const ai = createDriver(rand);
        ai.trait = trait;
        if (reactToHit(ai, rand) === 'rage') rage++;
      }
      return rage / n;
    };
    expect(share('hothead')).toBeGreaterThan(0.6);
    expect(share('normal')).toBeCloseTo(TRAITS.normal.hit[1], 1);
    expect(share('cautious')).toBeLessThan(0.1);
    expect(share('distracted')).toBeLessThan(0.15);
  });

  it('the ordinary odds are unchanged (55% panic, 25% rage, 20% bail)', () => {
    expect(TRAITS.normal.hit).toEqual([0.55, 0.25]);
  });
});
