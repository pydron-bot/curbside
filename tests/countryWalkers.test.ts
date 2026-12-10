import { describe, expect, it } from 'vitest';
import { RoadGraph } from '../src/world/roadGraph';
import { buildWalks } from '../src/systems/sidewalks';
import { COUNTRY_WALKERS, walkerShare } from '../src/systems/countryWalkers';
import { Barks, TOWN_TALK } from '../src/game/barks';
import { BARK_LINES } from '../src/game/barkLines';
import type { Islander } from '../src/game/islanders';

/** A town street (x 0..300) running on as a dirt road (x 300..1200). */
function road(): RoadGraph {
  return new RoadGraph(
    [{ x: 0, z: 0 }, { x: 300, z: 0 }, { x: 1200, z: 0 }],
    [
      { a: 0, b: 1, kind: 'street', width: 12 },
      { a: 1, b: 2, kind: 'dirt', width: 6 },
    ],
  );
}

describe('walkers by road (countryWalkers)', () => {
  it('keeps a town street full and thins a country road', () => {
    const g = road();
    const at = walkerShare(buildWalks(g, 1.5), g)!;
    expect(at(100, 6)).toBeCloseTo(1, 5);
    expect(at(900, 4)).toBeCloseTo(COUNTRY_WALKERS, 5);
    // In between it eases, and off every road it's the country's.
    const mid = at(330, 4);
    expect(mid).toBeGreaterThan(COUNTRY_WALKERS);
    expect(mid).toBeLessThan(1);
    expect(at(900, 500)).toBeCloseTo(COUNTRY_WALKERS, 5);
  });

  it('leaves a map with no country roads alone', () => {
    const g = new RoadGraph([{ x: 0, z: 0 }, { x: 300, z: 0 }], [{ a: 0, b: 1, kind: 'street', width: 12 }]);
    expect(walkerShare(buildWalks(g, 1.5), g)).toBeNull();
  });
});

describe('no town talk in the country (Barks.country)', () => {
  const person = { first: 'Ann', title: 'Retired', job: -1, role: 'local', temper: 'grumpy' } as unknown as Islander;

  it('never picks a crosswalk, kids, city or island line out in the country', () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const barks = new Barks(BARK_LINES, [person], rand);
    barks.country = (x) => x > 500;
    for (let k = 0; k < 400; k++) {
      barks.bubbles.length = 0;
      (barks as unknown as { lastAt: Float64Array }).lastAt[0] = -Infinity;
      (barks as unknown as { lastAny: number }).lastAny = -Infinity;
      const b = barks.say(0, 'speeding', 13, true, 900, 0);
      if (b) expect(TOWN_TALK.test(b.text)).toBe(false);
    }
    // In town they're still said.
    const heard = new Set<string>();
    for (let k = 0; k < 400; k++) {
      barks.bubbles.length = 0;
      (barks as unknown as { lastAt: Float64Array }).lastAt[0] = -Infinity;
      (barks as unknown as { lastAny: number }).lastAny = -Infinity;
      const b = barks.say(0, 'speeding', 13, true, 100, 0);
      if (b) heard.add(b.text);
    }
    expect([...heard].some((t) => TOWN_TALK.test(t))).toBe(true);
  });

  it('flags the lines the owner named', () => {
    for (const t of ['That was a crosswalk!', 'Hey! Kids live here!', 'This is a residential island!', 'Slow down, this is the city!']) expect(TOWN_TALK.test(t)).toBe(true);
    expect(TOWN_TALK.test('Learn to drive!')).toBe(false);
  });
});
