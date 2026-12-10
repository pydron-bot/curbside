/**
 * The title's map picks (world/mapChoice.ts): a pick goes straight into a
 * run over the reload (the play-on-load mark), and OBSERVE's line names
 * what it watches on each map.
 */
import { describe, expect, test } from 'vitest';
import { PLAY_ON_LOAD_KEY, markPlayOnLoad, takePlayOnLoad, watchLine, worldEntry } from '../src/world/mapChoice';
import { stillToCome } from '../src/game/opening';
import { defaultSave } from '../src/game/progressSave';

function memoryStore() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe('straight into a run after a map pick', () => {
  test('the next load of the picked map plays, once', () => {
    const s = memoryStore();
    markPlayOnLoad('lowkey', s, 1000);
    expect(takePlayOnLoad('lowkey', s, 3000)).toBe(true);
    expect(s.m.has(PLAY_ON_LOAD_KEY)).toBe(false);
    // A reload after that lands on the title.
    expect(takePlayOnLoad('lowkey', s, 4000)).toBe(false);
  });

  test("another map's mark, a stale one or a garbled one is cleared and means the title", () => {
    const s = memoryStore();
    markPlayOnLoad('northridge', s, 0);
    expect(takePlayOnLoad('city', s, 10)).toBe(false);
    expect(s.m.size).toBe(0);
    markPlayOnLoad('custom:mine', s, 0);
    expect(takePlayOnLoad('custom:mine', s, 61_000)).toBe(false);
    s.setItem(PLAY_ON_LOAD_KEY, '{nope');
    expect(takePlayOnLoad('city', s, 0)).toBe(false);
    expect(s.m.size).toBe(0);
  });

  test('no storage, or storage that throws: the title, no error', () => {
    expect(() => markPlayOnLoad('lowkey', null)).not.toThrow();
    expect(takePlayOnLoad('lowkey', null)).toBe(false);
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {},
    };
    expect(() => markPlayOnLoad('lowkey', broken)).not.toThrow();
    expect(takePlayOnLoad('lowkey', broken)).toBe(false);
  });
});

describe("OBSERVE's line fits the map", () => {
  test('the city, the island, the valley', () => {
    expect(watchLine(worldEntry('city')!)).toBe('Watch the city');
    expect(watchLine(worldEntry('lowkey')!)).toBe('Watch the island');
    expect(watchLine(worldEntry('northridge')!)).toBe('Watch the valley');
    expect(watchLine({ place: 'your map' })).toBe('Watch your map');
  });

  test("PROGRESS's STILL TO COME names the map's place", () => {
    expect(stillToCome(defaultSave(), 'the valley')!.rows.map((r) => r.label)).toEqual(['Observe: watch the valley, no player']);
  });
});
