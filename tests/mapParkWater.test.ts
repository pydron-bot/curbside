import { describe, expect, test } from 'vitest';
import { generateCity, lotBytes } from '../src/world/city';
import { dressCity } from '../src/world/dressing';
import { placePickups } from '../src/world/pickups';
import { placeCityRamps } from '../src/world/ramps';
import { NO_EDITS } from '../src/world/mapEdits';
import { buildCity } from '../src/world/civic';
import { SPRINKLER_CYCLE, mapParkWater, planParkWater, sprinklerHeading } from '../src/world/parkWater';
import { parseMapFile, serializeMapFile, type MapFile } from '../src/world/mapFile';
import { cityMap } from '../src/world/shippedMaps';
import { islandFromMap } from '../src/world/mapIsland';
import { bakeIslandField } from '../src/world/islandField';
import { groundBoxes, groundKindAt, nearGround, urbanZones } from '../src/world/cityLots';
import { islandVerges, perchNear } from '../src/world/islandSpots';
import { newMap, place } from '../src/game/graphEditor';
import { checkMap } from '../src/game/graphEditorChecks';
import { insidePoly, type GroundShape } from '../src/world/lowKey';

const sq = (x0: number, z0: number, x1: number, z1: number): [number, number][] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

describe("the City's park water, from its file", () => {
  const map = cityMap();
  const water = mapParkWater(map);

  test("is the grid City's: a fountain in the middle of every open plaza, the same sprinklers", () => {
    const grid = buildCity(1337, NO_EDITS);
    const was = planParkWater(grid, dressCity(grid, placePickups(1337, NO_EDITS), placeCityRamps(1337, NO_EDITS)).solids);
    expect(was.fountains.length).toBeGreaterThan(5);
    expect(water.fountains.map(({ x, z }) => ({ x, z }))).toEqual(was.fountains);
    expect(water.fountains.map((f) => map.surfaces[f.surface].kind)).toEqual(was.fountains.map(() => 'plaza'));
    expect(map.surfaces.filter((s) => s.kind === 'plaza').length).toBe(water.fountains.length);
    expect(water.sprinklers.length).toBe(was.sprinklers.length);
    water.sprinklers.forEach((s, i) => {
      const w = was.sprinklers[i];
      expect(s.x).toBeCloseTo(w.x, 1);
      expect(s.z).toBeCloseTo(w.z, 1);
      expect(Math.cos(s.facing)).toBeCloseTo(Math.cos(w.facing), 3);
      expect(Math.sin(s.facing)).toBeCloseTo(Math.sin(w.facing), 3);
      expect(s.phase).toBeGreaterThanOrEqual(0);
      expect(s.phase).toBeLessThan(SPRINKLER_CYCLE);
    });
    // The cycles are seeded, and not all in step.
    expect(new Set(water.sprinklers.map((s) => Math.round(s.phase))).size).toBeGreaterThan(water.sprinklers.length / 2);
    expect(mapParkWater(cityMap())).toEqual(water);
  });

  test("keeps the grid's ground seeds: a park's court where the grid's trees kept clear of it", () => {
    const grid = generateCity(1337);
    const bytes = lotBytes(grid);
    const zones = urbanZones(islandFromMap(map).shapes, map.seed);
    map.surfaces.forEach((s, i) => {
      if (s.kind !== 'park') return;
      const [x0, z0] = s.poly[0];
      const k = grid.blocks.findIndex((q) => q.interior.minX === x0 && q.interior.minZ === z0);
      expect(grid.blocks[k].kind, s.id).toBe('park');
      expect(s.seed, s.id).toBeCloseTo(bytes[k] / 255, 8);
      expect(zones[i].seed, s.id).toBe(s.seed);
    });
  });

  test('draws each basin round its fountain', () => {
    const zones = urbanZones(islandFromMap(map).shapes, map.seed, water.fountains);
    for (const f of water.fountains) {
      const z = zones[f.surface];
      expect(z.fountain).not.toBeNull();
      expect(z.cx + z.fountain![0]).toBeCloseTo(f.x);
      expect(z.cz + z.fountain![1]).toBeCloseTo(f.z);
    }
    expect(zones.filter((z) => z.fountain).length).toBe(water.fountains.length);
  });
});

describe('park water in a map file', () => {
  const base = (): MapFile => newMap({ id: 'fountains', name: 'Fountains', width: 400, depth: 400, start: 'land' });
  const plazaMap = (): MapFile => {
    const m = base();
    return {
      ...m,
      surfaces: [...m.surfaces, { id: 'plaza', kind: 'plaza', poly: sq(20, 20, 60, 60), seed: 0.25 }, { id: 'park', kind: 'park', poly: sq(-60, 20, -20, 60) }],
      fountains: [{ x: 40, z: 40 }, { x: 45, z: 45 }, { x: -40, z: 40 }],
      sprinklers: [{ x: -30, z: 40, heading: Math.PI / 2 }],
    };
  };

  test('reads, writes and reads back the same; a map without any writes no lists', () => {
    const m = plazaMap();
    const text = serializeMapFile(m);
    const read = parseMapFile(text);
    expect(read.problems).toEqual([]);
    expect(read.map!.fountains).toEqual(m.fountains);
    expect(read.map!.sprinklers).toEqual([{ x: -30, z: 40, heading: 1.5708 }]);
    expect(read.map!.surfaces.find((s) => s.id === 'plaza')!.seed).toBe(0.25);
    expect(serializeMapFile(read.map!)).toBe(text);
    const plain = serializeMapFile(base());
    expect(plain).not.toContain('"fountains":');
    expect(plain).not.toContain('"sprinklers":');
    expect(parseMapFile(plain).map!.fountains).toEqual([]);
  });

  test('drops bad entries with a reason, never throws', () => {
    const raw = JSON.parse(serializeMapFile(plazaMap()));
    raw.fountains.push({ x: 'one' }, 7);
    raw.sprinklers.push({ x: 1, z: 2 });
    raw.surfaces[1].seed = 3;
    const read = parseMapFile(raw);
    expect(read.map!.fountains.length).toBe(3);
    expect(read.map!.sprinklers.length).toBe(1);
    expect(read.map!.surfaces[1].seed).toBeUndefined();
    expect(read.problems.length).toBe(4);
    expect(parseMapFile({ ...raw, fountains: 'lots' }).problems).toContain('fountains: not a list');
  });

  test('a fountain stands in a plaza, one to a plaza; a sprinkler anywhere, facing its heading', () => {
    const m = plazaMap();
    const w = mapParkWater(m);
    expect(w.fountains).toEqual([{ x: 40, z: 40, surface: m.surfaces.findIndex((s) => s.id === 'plaza') }]);
    expect(w.sprinklers.length).toBe(1);
    expect(Math.cos(w.sprinklers[0].facing)).toBeCloseTo(1);
    for (const f of [0, Math.PI, 1, -2.5]) {
      const h = sprinklerHeading(f);
      expect(Math.sin(h)).toBeCloseTo(Math.cos(f));
      expect(Math.cos(h)).toBeCloseTo(Math.sin(f));
    }
    // CHECKS says which fountains are left out.
    const left = checkMap(m).filter((c) => c.text.startsWith('fountain'));
    expect(left.map((c) => c.sel)).toEqual([
      { kind: 'item', list: 'fountains', i: 1 },
      { kind: 'item', list: 'fountains', i: 2 },
    ]);
  });

  test('the editor puts fountains and sprinklers down', () => {
    const r = place(base(), { what: 'fountain' }, { x: 10, z: 12 });
    expect('map' in r && r.map.fountains).toEqual([{ x: 10, z: 12 }]);
    const s = place(base(), { what: 'sprinkler' }, { x: 3, z: 4 }, 1);
    expect('map' in s && s.map.sprinklers).toEqual([{ x: 3, z: 4, heading: 1 }]);
  });
});

describe("a map city's open grounds", () => {
  const shapes: GroundShape[] = [
    { kind: 'paved', poly: new Float32Array([-100, -100, 100, -100, 100, 100, -100, 100]) },
    { kind: 'park', poly: new Float32Array([-21, -21, 21, -21, 21, 21, -21, 21]) },
  ];
  // Cells 2 m from −100: their middles land on the park's odd edges.
  const field = bakeIslandField(shapes, { minX: -100, minZ: -100, maxX: 100, maxZ: 100 });

  test('a rectangle takes every cell its edge runs through: no strip of yard along a side', () => {
    for (const [x, z] of [
      [20.5, 0],
      [-20.5, 0],
      [0, 20.5],
      [0, -20.5],
      [20.5, 20.5],
    ]) {
      expect(groundKindAt(field, shapes, x, z), `${x}, ${z}`).toBe('park');
    }
    expect(groundKindAt(field, shapes, 0, 22.5)).toBe('paved');
    expect(groundKindAt(field, shapes, 500, 0)).toBeNull();
  });

  test('pigeons land on them, in from the edges; dog walkers are by a park', () => {
    const island = { pads: [], piers: [], shapes } as never;
    const at = perchNear(island, 30, 0, 40)!;
    expect(at.open).toBe(true);
    expect(at.x).toBe(17);
    expect(at.z).toBe(0);
    const parks = groundBoxes(shapes, 'park');
    expect(nearGround(parks, 30, 0, 12)).toBe(true);
    expect(nearGround(parks, 40, 0, 12)).toBe(false);
  });
});

describe("the City's buskers", () => {
  test('have pitches just inside its parks and plazas (it has no boulevard or beach)', () => {
    const island = islandFromMap(cityMap());
    const open = island.shapes.filter((s) => s.kind === 'park' || s.kind === 'plaza');
    const free = () => true;
    expect(islandVerges(island, 2.2, 15, free).length).toBe(0);
    const spots = islandVerges(island, 2.2, 15, free, true);
    expect(spots.length).toBeGreaterThan(open.length * 2);
    const inOne = (x: number, z: number) => open.some((s) => insidePoly(s.poly, x, z));
    expect(spots.every((v) => inOne(v.x, v.z))).toBe(true);
  });
});
