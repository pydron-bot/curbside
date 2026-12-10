import { describe, expect, it } from 'vitest';
import { MOUNTAIN_REACH, mapExtent, parseMapFile, serializeMapFile } from '../src/world/mapFile';
import { graphFromMap, liveLink } from '../src/world/mapIsland';
import { crossingRoads } from '../src/game/crossing';
import { testLakeMap } from '../src/world/shippedMaps';
import { bakeIslandField, ruralAt, RURAL, ruralCode } from '../src/world/islandField';

const lake = () => JSON.parse(serializeMapFile(testLakeMap()));
const square = (x0: number, z0: number, x1: number, z1: number) => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

describe('the country in a map file', () => {
  it('reads the rural grounds, reliefs and road styles', () => {
    const raw = lake();
    raw.surfaces.push({ id: 'w1', kind: 'woods', poly: square(0, 0, 40, 40) }, { id: 'g1', kind: 'gorge', poly: square(50, 0, 60, 40) });
    raw.roads.edges[0].style = 'gravel';
    const r = parseMapFile(raw);
    expect(r.problems).toEqual([]);
    expect(r.map!.surfaces.map((s) => s.kind)).toContain('woods');
    expect(r.map!.roads.edges[0].style).toBe('gravel');
  });

  it("doesn't count a mountain in the extent, and drops one that reaches too far", () => {
    const raw = lake();
    const before = mapExtent(parseMapFile(raw).map!);
    raw.surfaces.push({ id: 'm1', kind: 'mountain', poly: square(before.maxX, before.minZ, before.maxX + 300, before.maxZ) });
    raw.surfaces.push({ id: 'm2', kind: 'mountain', poly: square(before.maxX, before.minZ, before.maxX + MOUNTAIN_REACH + 50, before.maxZ) });
    const r = parseMapFile(raw);
    expect(mapExtent(r.map!)).toEqual(before);
    expect(r.map!.surfaces.map((s) => s.id)).toContain('m1');
    expect(r.map!.surfaces.map((s) => s.id)).not.toContain('m2');
    expect(r.problems.join()).toMatch(/m2.*mountain/);
  });

  it('makes a link to a world this build lacks a closed dead end, not a crossing', () => {
    expect(liveLink('city')).toBe(true);
    expect(liveLink('summit')).toBe(false);
    expect(liveLink(undefined)).toBe(false);
    const map = testLakeMap();
    const raw = lake();
    const end = raw.roads.nodes.findIndex((n: { id: string }) => raw.roads.edges.filter((e: { a: string; b: string }) => e.a === n.id || e.b === n.id).length === 1);
    expect(end).toBeGreaterThanOrEqual(0);
    raw.roads.nodes[end].barrier = true;
    raw.roads.nodes[end].link = 'summit';
    const m = parseMapFile(raw).map!;
    expect(m.roads.nodes[end].link).toBe('summit');
    const g = graphFromMap(m);
    expect(g.nodes[end].linked).toBe(false);
    expect(crossingRoads(m, g)).toEqual([]);
    expect(map.id).toBe('testlake');
  });

  it("bakes the country's ground into the field", () => {
    const shapes = [
      { kind: 'land' as const, poly: Float32Array.from(square(0, 0, 100, 100).flat()) },
      { kind: 'meadow' as const, poly: Float32Array.from(square(0, 0, 50, 100).flat()) },
      { kind: 'mountain' as const, poly: Float32Array.from(square(80, 0, 100, 100).flat()) },
    ];
    const f = bakeIslandField(shapes, { minX: 0, minZ: 0, maxX: 100, maxZ: 100 }, 4);
    expect(f.urban).toBeNull();
    expect(ruralAt(f, 20, 50)).toBe(RURAL.meadow);
    expect(ruralAt(f, 65, 50)).toBe(RURAL.forest);
    expect(ruralAt(f, 90, 50)).toBe(RURAL.mountain);
    expect(ruralAt(f, -10, 50)).toBe(-1);
    expect(ruralCode('dirt')).toBe(RURAL.dirt);
    expect(ruralCode('gorge')).toBe(RURAL.gorge);
  });
});
