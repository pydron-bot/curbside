import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { generateLowKey } from '../src/world/lowKey';
import { MAP_MAX_EXTENT, parseMapFile, serializeMapFile } from '../src/world/mapFile';
import { islandFromMap, mapFromIsland } from '../src/world/mapIsland';
import { emptyContent } from '../src/world/mapContent';
import { lowKeyMap, testLakeMap } from '../src/world/shippedMaps';
import { WORLDS, titleWorlds } from '../src/world/mapChoice';
import { shippedMap } from '../src/world/shippedMaps';
import { buildIslandWorld } from '../src/world/islandWorld';
import { landAt, sandDistance } from '../src/world/islandField';
import { areaNameAt, districtAt } from '../src/world/districts';

// Low Key's file is the source: the generator wrote it once (0.58.0) and the map editor edits it now
// (docs/systems/map-editor.md). EXPORT it from the editor to commit a change.
const FILE = new URL('../src/world/maps/lowkey.json', import.meta.url);
const committed = readFileSync(FILE, 'utf8');

describe('Low Key map file', () => {
  test('reads without problems and is written canonically', () => {
    const read = parseMapFile(committed);
    expect(read.problems).toEqual([]);
    expect(serializeMapFile(read.map!)).toBe(committed);
    expect(lowKeyMap().id).toBe('lowkey');
  });

  test('is the island: the boulevard the main road, the causeways barred, the stations', () => {
    const island = islandFromMap(lowKeyMap());
    expect(island.graph.edges.filter((e) => e.major).length).toBe(island.graph.edges.filter((e) => e.kind === 'boulevard').length);
    expect(island.graph.nodes.filter((n) => n.barrier).length).toBe(2);
    expect(island.police && island.fire && island.hospital).toBeTruthy();
    expect(island.hospital!.bays!.length).toBeGreaterThan(0);
    expect(island.lots.length).toBe(lowKeyMap().lots.length);
  });
});

describe('a generated island as a map file', () => {
  const generated = generateLowKey(1337);
  const text = serializeMapFile({ ...mapFromIsland(generated, { id: 'gen', name: 'Generated' }), content: emptyContent() });
  const read = parseMapFile(text);

  test('reads back cleanly, as the island the generator made (to the file rounding)', () => {
    expect(read.problems).toEqual([]);
    expect(serializeMapFile(read.map!)).toBe(text);
    const island = islandFromMap(read.map!);
    for (const k of ['lots', 'pads', 'piers', 'boats', 'slips', 'props', 'parked', 'obstacles', 'roadEnds'] as const) expect(island[k].length, k).toBe(generated[k].length);
    expect(island.lamps.length).toBe(generated.lamps.length);
    for (let i = 0; i < island.lamps.length; i++) expect(Math.abs(island.lamps[i] - generated.lamps[i])).toBeLessThan(0.02);
    island.graph.edges.forEach((e, i) => {
      const g = generated.graph.edges[i];
      expect([e.a, e.b, e.kind, e.lanes, e.width, e.oneway, e.access, e.major]).toEqual([g.a, g.b, g.kind, g.lanes, g.width, g.oneway, g.access, g.major]);
      expect(Math.abs(e.length - g.length)).toBeLessThan(0.05);
    });
    island.lots.forEach((l, i) => {
      const g = generated.lots[i];
      expect([l.kind, l.sign, l.wall, l.roof]).toEqual([g.kind, g.sign, g.wall, g.roof]);
      expect(Math.hypot(l.x - g.x, l.z - g.z)).toBeLessThan(0.01);
    });
    for (const k of ['minX', 'minZ', 'maxX', 'maxZ'] as const) expect(Math.abs(island.bounds[k] - generated.bounds[k])).toBeLessThan(0.01);
  });
});

// The hand-laid test town (tools/maps/testlake.py writes it; CURBSIDE_WRITE_MAPS=1 puts it in canonical form).
const LAKE_FILE = new URL('../src/world/maps/testlake.json', import.meta.url);
if (process.env.CURBSIDE_WRITE_MAPS) writeFileSync(LAKE_FILE, serializeMapFile(parseMapFile(readFileSync(LAKE_FILE, 'utf8')).map!));
// Northridge (tools/maps/northridge.py writes it), the same way.
const NORTHRIDGE_FILE = new URL('../src/world/maps/northridge.json', import.meta.url);
if (process.env.CURBSIDE_WRITE_MAPS) writeFileSync(NORTHRIDGE_FILE, serializeMapFile(parseMapFile(readFileSync(NORTHRIDGE_FILE, 'utf8')).map!));

describe('the other shipped maps', () => {
  test('the title screen offers the other two of the City, Low Key and Northridge, never a test map', () => {
    expect(titleWorlds('city').map((w) => w.id)).toEqual(['lowkey', 'northridge']);
    expect(titleWorlds('lowkey').map((w) => w.id)).toEqual(['city', 'northridge']);
    expect(titleWorlds('northridge').map((w) => [w.id, w.icon])).toEqual([
      ['city', 'map'],
      ['lowkey', 'sun'],
    ]);
    expect(titleWorlds('testlake').map((w) => w.id)).toEqual(['city', 'lowkey', 'northridge']);
  });

  test('every world has a shipped map file that reads cleanly and canonically', () => {
    for (const w of WORLDS) {
      const id = w.id;
      const m = shippedMap(id);
      expect(m?.id, w.id).toBe(id);
      const text = readFileSync(new URL(`../src/world/maps/${id}.json`, import.meta.url), 'utf8');
      const read = parseMapFile(text);
      expect(read.problems, w.id).toEqual([]);
      expect(serializeMapFile(read.map!), w.id).toBe(text);
    }
  });

  test('the test town builds as a world', () => {
    const world = buildIslandWorld(testLakeMap());
    expect(world.island.graph.edges.length).toBe(testLakeMap().roads.edges.length);
    expect(world.island.lots.length).toBe(testLakeMap().lots.length);
    expect(world.parked.length).toBeGreaterThan(0);
  });

  test('its lake is water inside the land, with sand round it', () => {
    const world = buildIslandWorld(testLakeMap());
    expect(landAt(world.field, 75, 75)).toBe(false);
    expect(world.water.wet(75, 75)).toBe(true);
    expect(world.water.wet(-100, -100)).toBe(false);
    expect(landAt(world.field, 75 + 48 + 4, 75)).toBe(true);
    expect(sandDistance(world.field, 75 + 48 + 4, 75)).toBeGreaterThan(0);
    expect(sandDistance(world.field, -100, -100)).toBeLessThan(0);
  });

  test('its areas name where you are; outside them all, the nearest', () => {
    buildIslandWorld(testLakeMap());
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

  test('city lots: a building needs a district style; styled lots need no wall or roof; sprays read', () => {
    const m = base();
    m.lots = [
      { id: 'a', kind: 'building', x: 0, z: 0, rot: 0, w: 10, d: 12, h: 20, style: 'downtown', seed: 0.5 },
      { id: 'b', kind: 'building', x: 30, z: 0, rot: 0, w: 10, d: 12, h: 20, seed: 0.5 },
      { id: 'c', kind: 'shop', x: 60, z: 0, rot: 0, w: 10, d: 12, h: 6, style: 'moon', seed: 0.5 },
      { id: 'd', kind: 'house', x: 90, z: 0, rot: 0, w: 0, d: 12, h: 6, wall: 0, roof: 0, seed: 0.5 },
    ];
    m.surfaces = [{ id: 'p', kind: 'park', poly: [[0, 0], [10, 0], [10, 10], [0, 10]] }];
    m.places = { ...m.places, sprays: [{ x: 5, z: 6, heading: 0 }] };
    const r = parseMapFile(m);
    expect(r.map!.lots.map((l) => l.id)).toEqual(['a']);
    expect(r.map!.lots[0].style).toBe('downtown');
    expect(r.map!.surfaces[0].kind).toBe('park');
    expect(r.map!.places.sprays).toEqual([{ x: 5, z: 6, heading: 0 }]);
    const text = serializeMapFile(r.map!);
    expect(serializeMapFile(parseMapFile(text).map!)).toBe(text);
    expect(r.problems.join('\n')).toMatch(/lots\[1\]/);
    expect(r.problems.join('\n')).toMatch(/lots\[2\]/);
    expect(r.problems.join('\n')).toMatch(/lots\[3\]/);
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
    expect(read.map!.roads.edges.length).toBe(lowKeyMap().roads.edges.length - 2);
    expect(read.map!.lots.length).toBe(lowKeyMap().lots.length - 2);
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
