import { describe, expect, it } from 'vitest';
import { SHARK_WATERS, Shark, type SharkHooks } from '../src/systems/shark';

function hooks() {
  const log: string[] = [];
  const h: SharkHooks = {
    circling: () => log.push('circling'),
    charge: () => log.push('charge'),
    bite: () => log.push('bite'),
  };
  return { log, h };
}
const rand = () => 0.3;

describe('the shark', () => {
  it('leaves swimmers near the shore alone', () => {
    const s = new Shark();
    const { log, h } = hooks();
    for (let t = 0; t < 60; t += 0.05) s.step({ x: 0, z: 0 }, 20, 0.05, rand, h);
    expect(log).toEqual([]);
    expect(s.state).toBe('away');
  });

  it('circles, charges and bites a swimmer who stays out', () => {
    const s = new Shark();
    const { log, h } = hooks();
    let t = 0;
    for (; t < 30 && !log.includes('bite'); t += 0.05) s.step({ x: 100, z: 0 }, SHARK_WATERS + 5, 0.05, rand, h);
    expect(log).toEqual(['circling', 'charge', 'bite']);
    // Time to swim back once it shows up.
    expect(t).toBeGreaterThan(5);
    expect(t).toBeLessThan(15);
  });

  it('comes sooner the further out you are', () => {
    const when = (offshore: number) => {
      const s = new Shark();
      const { log, h } = hooks();
      let t = 0;
      for (; t < 30 && !log.includes('bite'); t += 0.05) s.step({ x: 0, z: 0 }, offshore, 0.05, rand, h);
      return t;
    };
    expect(when(SHARK_WATERS + 40)).toBeLessThan(when(SHARK_WATERS + 2));
  });

  it('swims off when the swimmer heads back in', () => {
    const s = new Shark();
    const { log, h } = hooks();
    for (let t = 0; t < 3; t += 0.05) s.step({ x: 0, z: 0 }, SHARK_WATERS + 5, 0.05, rand, h);
    expect(s.state).toBe('circling');
    for (let t = 0; t < 10; t += 0.05) s.step({ x: 0, z: 0 }, 10, 0.05, rand, h);
    expect(log).toEqual(['circling']);
    expect(s.state).toBe('away');
    expect(s.show).toBe(0);
  });

  it('gives up on a swimmer who climbs out (or drowns, or drives off)', () => {
    const s = new Shark();
    const { log, h } = hooks();
    for (let t = 0; t < 3; t += 0.05) s.step({ x: 0, z: 0 }, SHARK_WATERS + 5, 0.05, rand, h);
    for (let t = 0; t < 10; t += 0.05) s.step(null, 0, 0.05, rand, h);
    expect(log).toEqual(['circling']);
    expect(s.state).toBe('away');
  });
});
