import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { generateLowKey } from '../src/world/lowKey';
import { MAP_MAX_EXTENT, parseMapFile, serializeMapFile } from '../src/world/mapFile';
import { islandFromMap, mapFromIsland } from '../src/world/mapIsland';
import { emptyContent } from '../src/world/mapContent';
import { LOW_KEY_MAP, TEST_LAKE_MAP } from '../src/world/shippedMaps';
import { WORLDS } from '../src/world/mapChoice';
import { shippedMap } from '../src/world/shippedMaps';
import { buildIslandWorld } from '../src/world/islandWorld';
import { landAt, sandDistance } from '../src/world/islandField';
import { areaNameAt, districtAt } from '../src/world/districts';

// Low Key's file is the generator's island written out, with its content. CURBSIDE_WRITE_MAPS=1 npx vitest run tests/mapFiles.test.ts
// writes it again (until the map editor edits it, the generator and the file must agree).
const FILE = new URL('../src/world/maps/lowkey.json', import.meta.url);
const generated = generateLowKey(1337);
// Its content (the safehouse, payphones, races, jobs) is authored in the file, not generated: a rewrite keeps it.
const content = parseMapFile(readFileSync(FILE, 'utf8')).map?.content ?? emptyContent();
const exported = serializeMapFile({ ...mapFromIsland(generated, { id: 'lowkey', name: 'Low Key' }), content });
if (process.env.CURBSIDE_WRITE_MAPS) writeFileSync(FILE, exported);
const committed = readFileSync(FILE, 'utf8');

describe('Low Key map file', () => {
  test('is the generator island, written canonically', () => {
    expect(committed).toBe(exported);
    const read = parseMapFile(committed);
    expect(read.problems).toEqual([]);
    expect(serializeMapFile(read.map!)).toBe(committed);
  });

  test('the shipped map reads without problems', () => {
    expect(LOW_KEY_MAP.id).toBe('lowkey');
    expect(LOW_KEY_MAP.roads.edges.length).toBe(generated.graph.edges.length);
  });

  test('loads as the island the generator makes (to the file rounding)', () => {
    const island = islandFromMap(LOW_KEY_MAP);
    for (const k of ['lots', 'pads', 'piers', 'boats', 'slips', 'props', 'parked', 'obstacles', 'roadEnds'] as const) expect(island[k].length, k).toBe(generated[k].length);
    expect(island.lamps.length).toBe(generated.lamps.length);
    for (let i = 0; i < island.lamps.length; i++) expect(Math.abs(island.lamps[i] - generated.lamps[i])).toBeLessThan(0.02);
    expect(island.graph.nodes.length).toBe(generated.graph.nodes.length);
    island.graph.edges.forEach((e, i) => {
      const g = generated.graph.edges[i];
      expect([e.a, e.b, e.kind, e.lanes, e.width, e.oneway, e.access, e.major]).toEqual([g.a, g.b, g.kind, g.lanes, g.width, g.oneway, g.access, g.major]);
      expect(Math.abs(e.length - g.length)).toBeLessThan(0.05);
    });
    island.graph.nodes.forEach((n, i) => {
      const g = generated.graph.nodes[i];
      expect([n.signal, n.stop, n.barrier]).toEqual([g.signal, g.stop, g.barrier]);
    });
    // The boulevard is the main road; the causeways' far ends are barred.
    expect(island.graph.edges.filter((e) => e.major).length).toBe(island.graph.edges.filter((e) => e.kind === 'boulevard').length);
    expect(island.graph.nodes.filter((n) => n.barrier).length).toBe(2);
    island.lots.forEach((l, i) => {
      const g = generated.lots[i];
      expect([l.kind, l.sign, l.wall, l.roof]).toEqual([g.kind, g.sign, g.wall, g.roof]);
      expect(Math.hypot(l.x - g.x, l.z - g.z)).toBeLessThan(0.01);
    });
    expect(island.coast.length).toBe(generated.coast.length);
    expect(island.beach.length).toBe(generated.beach.length);
    for (const k of ['minX', 'minZ', 'maxX', 'maxZ'] as const) expect(Math.abs(island.bounds[k] - generated.bounds[k])).toBeLessThan(0.01);
    expect(island.police && island.fire && island.hospital).toBeTruthy();
    expect(island.hospital!.bays!.length).toBe(generated.hospital!.bays!.length);
  });
});

// The hand-laid test town (tools/maps/testlake.py writes it; CURBSIDE_WRITE_MAPS=1 puts it in canonical form).
const LAKE_FILE = new URL('../src/world/maps/testlake.json', import.meta.url);
if (process.env.CURBSIDE_WRITE_MAPS) writeFileSync(LAKE_FILE, serializeMapFile(parseMapFile(readFileSync(LAKE_FILE, 'utf8')).map!));

describe('the other shipped maps', () => {
  test('every graph world has a shipped map file that reads cleanly and canonically', () => {
    for (const w of WORLDS.filter((w) => w.kind === 'graph')) {
      const m = shippedMap(w.id);
      expect(m?.id, w.id).toBe(w.id);
      const text = readFileSync(new URL(`../src/world/maps/${w.id}.json`, import.meta.url), 'utf8');
      const read = parseMapFile(text);
      expect(read.problems, w.id).toEqual([]);
      expect(serializeMapFile(read.map!), w.id).toBe(text);
    }
  });

  test('the test town builds as a world', () => {
    const world = buildIslandWorld(TEST_LAKE_MAP);
    expect(world.island.graph.edges.length).toBe(TEST_LAKE_MAP.roads.edges.length);
    expect(world.island.lots.length).toBe(TEST_LAKE_MAP.lots.length);
    expect(world.parked.length).toBeGreaterThan(0);
  });

  test('its lake is water inside the land, with sand round it', () => {
    const world = buildIslandWorld(TEST_LAKE_MAP);
    expect(landAt(world.field, 75, 75)).toBe(false);
    expect(world.water.wet(75, 75)).toBe(true);
    expect(world.water.wet(-100, -100)).toBe(false);
    expect(landAt(world.field, 75 + 48 + 4, 75)).toBe(true);
    expect(sandDistance(world.field, 75 + 48 + 4, 75)).toBeGreaterThan(0);
    expect(sandDistance(world.field, -100, -100)).toBeLessThan(0);
  });

  test('its areas name where you are; outside them all, the nearest', () => {
    buildIslandWorld(TEST_LAKE_MAP);
    expect(areaNameAt(75, 75)).toBe('LAKESIDE');
    expect(districtAt(75, 75)).toBe('arts');
    expect(areaNameAt(-100, 0)).toBe('MAIN STREET');
    expect(areaNameAt(-100, -150)).toBe('NORTHSIDE');
    expect(areaNameAt(-100, 5000)).toBe('SOUTHSIDE');
  });
});

describe('reading map files', () => {
  const base = () => JSON.parse(committed) as Record<string, unknown> & { roads: { nodes: unknown[]; edges: Array<Record<string, unknown>> }; places: Record<string, unknown>; lots: Array<Record<string, unknown>> };

  test('surfaces are land, sand or water; areas need a name and a district style', () => {
    const m = base();
    m.surfaces = [{ id: 'a', kind: 'water', poly: [[0, 0], [1, 0], [0, 1]] }, { id: 'b', kind: 'lava', poly: [[0, 0], [1, 0], [0, 1]] }];
    m.areas = [
      { id: 'x', name: 'DOCKS', style: 'industrial', poly: [[0, 0], [1, 0], [0, 1]] },
      { id: 'y', name: '', style: 'industrial', poly: [[0, 0], [1, 0], [0, 1]] },
      { id: 'z', name: 'MOON', style: 'space', poly: [[0, 0], [1, 0], [0, 1]] },
    ];
    const r = parseMapFile(m);
    expect(r.map!.surfaces.map((s) => s.kind)).toEqual(['water']);
    expect(r.map!.areas.map((a) => a.name)).toEqual(['DOCKS']);
    expect(r.problems.join('\n')).toMatch(/surfaces\[1\]: unknown kind lava/);
    expect(r.problems.join('\n')).toMatch(/areas\[2\]: unknown style space/);
  });

  test('what isn\'t a map reads as null, with a reason', () => {
    expect(parseMapFile('not json {').map).toBeNull();
    expect(parseMapFile({ format: 'something-else' }).map).toBeNull();
    expect(parseMapFile({ ...base(), version: 99 }).problems[0]).toMatch(/version 99/);
    expect(parseMapFile({ ...base(), id: '../evil' }).map).toBeNull();
    const noSpawn = base();
    delete noSpawn.places.spawn;
    expect(parseMapFile(noSpawn).map).toBeNull();
  });

  test('bad entries are dropped and reported, the rest kept', () => {
    const m = base();
    m.roads.edges[0].a = 'nowhere';
    m.roads.edges[1].lanes = [2, 1];
    m.lots[0].kind = 'castle';
    m.lots[1].id = m.lots[2].id;
    const read = parseMapFile(m);
    expect(read.map).not.toBeNull();
    expect(read.map!.roads.edges.length).toBe(LOW_KEY_MAP.roads.edges.length - 2);
    expect(read.map!.lots.length).toBe(LOW_KEY_MAP.lots.length - 2);
    expect(read.problems.length).toBe(4);
  });

  test('a map over the size cap is refused', () => {
    const m = base();
    (m.roads.nodes[0] as { x: number }).x = -MAP_MAX_EXTENT * 2;
    const read = parseMapFile(m);
    expect(read.map).toBeNull();
    expect(read.problems.at(-1)).toMatch(/over 2000/);
  });

  test('names and signs are only text, trimmed', () => {
    const m = base();
    m.name = '  <b>Island</b>  ';
    const read = parseMapFile(m);
    expect(read.map!.name).toBe('<b>Island</b>');
  });
});
