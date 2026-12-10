import { afterEach, describe, expect, test, vi } from 'vitest';
import { newMap } from '../src/game/graphEditor';
import { COMPLETION_WEIGHTS as W, TAXI_GOAL, completion, completionBreakdown, countedParts, roadParts, type CompletionTotals } from '../src/game/progressStats';
import { defaultSave } from '../src/game/progressSave';
import { freeMapId, hasOpenRoad, keptMap, keptMeta, planImport, problemLines, renamed, sizeText, sortKept, withId, type ImportContext } from '../src/ui/myMapsModel';
import { parseMapFile, serializeMapFile, type MapFile } from '../src/world/mapFile';
import { worldSaveKey } from '../src/world/mapChoice';
import { cityMap, lowKeyMap, testLakeMap } from '../src/world/shippedMaps';

const town = (id = 'my-town', name = 'My Town'): MapFile => newMap({ id, name, width: 800, depth: 600, start: 'land', seed: 7 });
const text = (m: MapFile) => serializeMapFile(m);

describe('MY MAPS: the list', () => {
  test("a kept map's line: name, size, roads, author", () => {
    const m = { ...town(), author: 'Ann' };
    const line = keptMap(m.id, text(m));
    expect(line).toMatchObject({ id: 'my-town', name: 'My Town', author: 'Ann', readable: true, playable: true, copyOf: null });
    expect(line.width).toBeGreaterThan(0);
    expect(keptMeta(line)).toMatch(/^\d+ × \d+ m · \d+ roads? · by Ann$/);
    expect(keptMeta({ ...line, author: '  ' })).not.toContain('by');
  });

  test("a kept map that doesn't read says why, and doesn't play", () => {
    const line = keptMap('junk', '{"format":"curbside-map"');
    expect(line).toMatchObject({ name: 'junk', readable: false, playable: false, why: 'not JSON' });
    expect(keptMeta(line)).toBe("DOESN'T READ · not JSON");
  });

  test('a map with only closed roads reads but has nothing to drive', () => {
    const m = town();
    const closed = { ...m, roads: { ...m.roads, edges: m.roads.edges.map((e) => ({ ...e, access: 'closed' as const })) } };
    expect(hasOpenRoad(closed)).toBe(false);
    expect(keptMap(closed.id, text(closed))).toMatchObject({ readable: true, playable: false, why: 'no open road to drive' });
  });

  test('the shipped copy is marked, sizes read small, the played map comes first', () => {
    expect(keptMap('lowkey', text(lowKeyMap()), 'LOW KEY').copyOf).toBe('LOW KEY');
    expect(sizeText(500)).toBe('1 KB');
    expect(sizeText(150 * 1024)).toBe('150 KB');
    expect(sizeText(1.5 * 1024 * 1024)).toBe('1.5 MB');
    const a = keptMap('a', text(town('a', 'Zed')));
    const b = keptMap('b', text(town('b', 'alpha')));
    const c = keptMap('c', text(town('c', 'Beta')));
    expect(sortKept([a, b, c], null).map((m) => m.id)).toEqual(['b', 'c', 'a']);
    expect(sortKept([a, b, c], 'a').map((m) => m.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('MY MAPS: import', () => {
  const ctx = (kept: Record<string, string>, saved: string[] = []): ImportContext => ({
    keptText: (id) => kept[id] ?? null,
    kept: Object.keys(kept),
    shipped: { city: 'THE CITY', lowkey: 'LOW KEY' },
    saved,
    keptName: (id) => parseMapFile(kept[id]).map?.name ?? id,
  });

  test('a new id is kept under it; the same map again is nothing to do', () => {
    const m = town();
    expect(planImport(m, text(m), ctx({}))).toEqual({ kind: 'new', id: 'my-town' });
    expect(planImport(m, text(m), ctx({ 'my-town': text(m) }))).toEqual({ kind: 'same', id: 'my-town' });
  });

  test('a taken id: replace the kept one, or keep both under a free id', () => {
    const old = town('my-town', 'Old Town');
    const m = town();
    const p = planImport(m, text(m), ctx({ 'my-town': text(old), 'my-town-2': text(town('my-town-2')) }, ['my-town-3']));
    // -2 is kept and -3 has a deleted map's progress: KEEP BOTH takes neither.
    expect(p).toEqual({ kind: 'clash', id: 'my-town', by: 'kept', name: 'Old Town', keepBothId: 'my-town-4' });
    const both = parseMapFile(withId(m, 'my-town-4'));
    expect(both.map?.id).toBe('my-town-4');
    expect(both.map?.name).toBe('My Town');
  });

  test("a shipped map's id: as the player's copy of it, or keep both", () => {
    const lk = lowKeyMap();
    expect(planImport(lk, text(lk), ctx({}))).toEqual({ kind: 'clash', id: 'lowkey', by: 'shipped', name: 'LOW KEY', keepBothId: 'lowkey-2' });
    // Already kept as the player's copy: that's the clash.
    expect(planImport(lk, text(lk), ctx({ lowkey: text({ ...lk, name: 'Edited' }) }))).toMatchObject({ by: 'kept', name: 'Edited' });
  });

  test('free ids stay within 40 characters', () => {
    const long = 'x'.repeat(40);
    expect(freeMapId(long, [long])).toBe(`${'x'.repeat(38)}-2`);
    expect(freeMapId('a', [])).toBe('a');
  });

  test("the reader's reasons, summed up for a small screen", () => {
    const lines = problemLines([
      'props[1]: unknown kind fountain',
      'props[7]: unknown kind fountain',
      'props[9]: unknown kind fountain',
      'roads.edges[2]: a and b must be node ids',
      'content.jobs[0]: unknown step kind fly',
    ]);
    expect(lines).toEqual(['props: unknown kind fountain ×3', 'roads.edges: a and b must be node ids', 'content.jobs: unknown step kind fly']);
    const many = Array.from({ length: 10 }, (_, i) => `props[${i}]: reason ${i}`);
    const short = problemLines(many, 4);
    expect(short).toHaveLength(4);
    expect(short[3]).toBe('…and 7 more');
  });

  test("a broken file's reasons come from the reader", () => {
    expect(parseMapFile('not json').problems).toEqual(['not JSON']);
    const m = JSON.parse(text(town()));
    m.props = [{ kind: 'flying_saucer', x: 0, z: 0 }, ...(m.props as unknown[])];
    const r = parseMapFile(JSON.stringify(m));
    expect(r.map).not.toBeNull();
    expect(problemLines(r.problems)[0]).toMatch(/^props: /);
  });
});

describe('MY MAPS: rename', () => {
  test('a new name, the same id; an empty or long name is refused', () => {
    const t = text(town());
    const r = renamed(t, '  Neon Bay ');
    expect('text' in r && parseMapFile(r.text).map).toMatchObject({ id: 'my-town', name: 'Neon Bay' });
    expect(renamed(t, '   ')).toEqual({ error: 'NAME IT FIRST' });
    expect('error' in renamed(t, 'x'.repeat(41))).toBe(true);
    expect(renamed('nope', 'A')).toEqual({ error: "THE MAP DOESN'T READ" });
  });
});

describe('completion per map', () => {
  const content = (map: MapFile): CompletionTotals => ({
    missions: map.content.jobs.filter((j) => (j.arc ?? 'main') === 'main').map((j) => j.id),
    frenzies: map.content.frenzies.length,
    packages: map.content.packages.length,
    races: map.content.races.map((r) => r.id),
    exportOrders: map.content.places.some((p) => p.role === 'exports') ? 8 : 0,
    ...roadParts(map),
  });

  test('taxi fares and the Chaos Run count on every shipped map with roads, and on a player map', () => {
    for (const m of [cityMap(), lowKeyMap(), testLakeMap(), town()]) {
      expect(roadParts(m), m.id).toEqual({ taxi: true, chaosRun: true });
      expect(countedParts(content(m)), m.id).toEqual(expect.arrayContaining(['taxi', 'chaosRun']));
    }
    // The grid city (no map file) has both too.
    expect(roadParts(null)).toEqual({ taxi: true, chaosRun: true });
  });

  test("a map with nothing to drive doesn't count them", () => {
    const m = town();
    const closed = { ...m, roads: { ...m.roads, edges: m.roads.edges.map((e) => ({ ...e, access: 'pedestrian' as const })) } };
    expect(roadParts(closed)).toEqual({ taxi: false, chaosRun: false });
    expect(countedParts(content(closed))).toEqual([]);
  });

  test("Low Key's fares and Chaos Run medal move Low Key's completion", () => {
    const t = content(lowKeyMap());
    const s = defaultSave();
    expect(completion(s, t)).toBe(0);
    s.stats.fares = TAXI_GOAL;
    s.medals.chaosRun = 'gold';
    const of = countedParts(t).reduce((sum, k) => sum + W[k], 0);
    expect(completion(s, t)).toBeCloseTo((W.taxi + W.chaosRun) / of, 6);
    const rows = completionBreakdown(s, t);
    expect(rows.find((r) => r.part === 'taxi')).toMatchObject({ done: 1 });
    expect(rows.reduce((sum, r) => sum + r.share, 0)).toBeCloseTo(1, 6);
    // A player map with no content: the two make its whole 100%.
    expect(completion(s, content(town()))).toBeCloseTo(1, 6);
  });

  test('each map keeps its own save', () => {
    const keys = ['city', 'lowkey', 'testlake', 'custom:my-town', 'custom:lowkey'].map(worldSaveKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(worldSaveKey('city')).toBe('curbside.save');
    expect(worldSaveKey('custom:my-town')).toBe('curbside.save.custom:my-town');
  });
});

describe('completion per map: the saves', () => {
  const env = process.env.CURBSIDE_WORLD;
  afterEach(() => {
    if (env === undefined) delete process.env.CURBSIDE_WORLD;
    else process.env.CURBSIDE_WORLD = env;
    vi.resetModules();
  });

  const store = new Map<string, string>();
  const fake = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  const on = async (world: string) => {
    process.env.CURBSIDE_WORLD = world;
    vi.resetModules();
    return import('../src/game/progressSave');
  };

  test('fares and a Chaos Run medal on Low Key are never the City’s', async () => {
    const lk = await on('lowkey');
    expect(lk.SAVE_KEY).toBe('curbside.save.lowkey');
    const s = lk.loadSave(fake);
    s.stats.fares = 7;
    s.medals.chaosRun = 'silver';
    expect(lk.storeSave(s, fake)).toBe(true);
    const city = await on('city');
    expect(city.SAVE_KEY).toBe('curbside.save');
    const c = city.loadSave(fake);
    expect(c.stats.fares).toBe(0);
    expect(c.medals.chaosRun).toBeUndefined();
    const back = (await on('lowkey')).loadSave(fake);
    expect(back.stats.fares).toBe(7);
    expect(back.medals.chaosRun).toBe('silver');
  });
});
