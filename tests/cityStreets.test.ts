import { afterAll, describe, expect, it } from 'vitest';
import { RoadGraph, type EdgeSpec } from '../src/world/roadGraph';
import { armOf, junctionArms, roundPoint, walkFrom } from '../src/world/junctionShape';
import { crosswalkS, stopLineBack } from '../src/world/crosswalks';
import { laneLegend, ribbonStations } from '../src/render/island/islandPaving';
import { carParkRects, pavedCells } from '../src/world/cityLots';
import { bakeIslandField } from '../src/world/islandField';
import { PARK_OFFSET, carParkBays, spotLane, type RoadSpot } from '../src/world/streetSpots';
import type { City } from '../src/world/city';
import { parseMapFile, serializeMapFile } from '../src/world/mapFile';
import { SHIPPED_IDS, cityMap, shippedMap } from '../src/world/shippedMaps';
import { islandFromMap } from '../src/world/mapIsland';
import { mapCarts } from '../src/world/islandSpots';
import { snapOnFoot } from '../src/game/testSpots';
import { useWalks } from '../src/systems/crowd';
import { buildWalks } from '../src/systems/sidewalks';
import { useKerbs } from '../src/world/kerbside';
import { SIDEWALK_W } from '../src/world/lowKey';

/** A plus of 16 m streets round a node at the origin, 64 m arms (the grid City's), as city streets. */
function plus(): RoadGraph {
  const nodes = [{ x: 0, z: 0 }, { x: 64, z: 0 }, { x: 0, z: 64 }, { x: -64, z: 0 }, { x: 0, z: -64 }];
  const edges: EdgeSpec[] = [1, 2, 3, 4].map((b) => ({ a: 0, b, kind: 'street', width: 16 }));
  const g = new RoadGraph(nodes, edges);
  g.cityStreets = true;
  return g;
}

describe('city streets (the grid City on the road graph)', () => {
  const g = plus();

  it('a junction is a box with round kerb corners where its kerbs meet', () => {
    const arms = junctionArms(g)[0]!;
    expect(arms).toHaveLength(4);
    for (const a of arms) {
      expect(a.reach).toBeCloseTo(8);
      expect(a.right!.along).toBeCloseTo(8);
      // The round starts 2.6 m on along each kerb (the grid's corner).
      expect(walkFrom(a, 'right')).toBeCloseTo(10.6);
      const mid = roundPoint(a.right!, 0.5, { x: 0, z: 0 });
      // Its middle is 2.6 m in from the corner's centre: the kerb bulges toward the junction.
      expect(Math.hypot(mid.x, mid.z)).toBeCloseTo(Math.hypot(10.6, 10.6) - 2.6, 3);
    }
    // A T's flat side has no corner: its sidewalk runs straight through.
    const t = new RoadGraph([{ x: 0, z: 0 }, { x: 64, z: 0 }, { x: -64, z: 0 }, { x: 0, z: 64 }], [1, 2, 3].map((b) => ({ a: 0, b, kind: 'street', width: 16 })));
    t.cityStreets = true;
    const through = armOf(t, 0, 0)!;
    expect([through.left, through.right].filter((c) => c === null)).toHaveLength(1);
    expect(walkFrom(through, through.left ? 'right' : 'left')).toBe(0);
  });

  it('crossings and stop lines sit where the grid painted them: the stripes 8.8–11.3 m out, the line at 11.9', () => {
    const E = g.edges[0];
    expect(crosswalkS(g, 0, E.a)).toBeCloseTo(10.05);
    expect(g.nodes[0].radius + stopLineBack(g, 1)).toBeCloseTo(11.9);
    // The island keeps its own: 2 m past the disc.
    const island = new RoadGraph(g.nodes.map((n) => ({ x: n.x, z: n.z })), [1, 2, 3, 4].map((b) => ({ a: 0, b, kind: 'street', width: 16 })));
    expect(crosswalkS(island, 0, 0)).toBeCloseTo(island.nodes[0].radius + 2);
  });

  it('lane arrows only point where the lane can go', () => {
    // A T: from the stem only left and right; along the top, straight or the one turn there is.
    const t = new RoadGraph([{ x: 0, z: 0 }, { x: 128, z: 0 }, { x: -128, z: 0 }, { x: 0, z: 128 }], [1, 2, 3].map((b) => ({ a: 0, b, kind: 'street', width: 16 })));
    t.cityStreets = true;
    // Arrow kinds: 0 straight, 1 left, 2 right, 3 straight+left, 4 straight+right, 5 none.
    expect([0, 1, 3, 5]).toContain(laneLegend(t, 0, 0, 8) % 6); // from the east, heading west: on, or left down the stem
    expect([0, 2, 4, 5]).toContain(laneLegend(t, 1, 0, 8) % 6); // from the west: on, or right
    expect([1, 2, 5]).toContain(laneLegend(t, 2, 0, 8) % 6); // up the stem: left or right
    // No room before the middle of a short road: none.
    const short = new RoadGraph([{ x: 0, z: 0 }, { x: 40, z: 0 }, { x: 0, z: 40 }], [{ a: 0, b: 1, kind: 'street', width: 16 }, { a: 0, b: 2, kind: 'street', width: 16 }]);
    expect(laneLegend(short, 0, 0, 8)).toBe(5);
  });

  it('a straight road is two rows of vertices; a bend keeps its samples', () => {
    expect(ribbonStations(g, 0, 8, 56)).toEqual([8, 56]);
    const bend = new RoadGraph([{ x: 0, z: 0 }, { x: 100, z: 100 }], [{ a: 0, b: 1, kind: 'street', width: 12, via: [{ x: 100, z: 0 }] }]);
    expect(ribbonStations(bend, 0, 0, bend.edges[0].length).length).toBeGreaterThan(20);
  });
});

describe('The City’s map file', () => {
  const map = cityMap();

  it('every shipped map reads under its own id', () => {
    for (const id of SHIPPED_IDS) expect(shippedMap(id)!.id).toBe(id);
  });

  it('keeps café umbrellas’ and vending machines’ colours, and roof boxes, through a write and a read', () => {
    expect(map.props.filter((p) => p.kind === 'cafe_table').every((p) => p.tint === '#b8322e')).toBe(true);
    expect(map.props.some((p) => p.kind === 'vending_machine' && p.tint)).toBe(true);
    expect(map.lots.filter((l) => l.box && l.box.length === 5).length).toBeGreaterThan(500);
    const again = parseMapFile(serializeMapFile(map)).map!;
    expect(again.props.map((p) => p.tint ?? '')).toEqual(map.props.map((p) => p.tint ?? ''));
    expect(again.lots.map((l) => l.box)).toEqual(map.lots.map((l) => l.box));
    // A city lot's numbers are kept whole (its plan is keyed on its exact corners).
    expect(again.lots.map((l) => l.x)).toEqual(map.lots.map((l) => l.x));
  });

  it('its food carts are the vendors’ spots, served from the pavement', () => {
    const island = islandFromMap(map);
    const { vendors, solids } = mapCarts(island);
    expect(vendors.length).toBeGreaterThan(100);
    expect(solids).toHaveLength(vendors.length);
    for (const v of vendors.slice(0, 20)) expect(Math.hypot(v.serveX - v.x, v.serveZ - v.z)).toBeGreaterThan(0.8);
  });

  it('its car parks have bays, none under a building', () => {
    const island = islandFromMap(map);
    const carParks = carParkRects(island.shapes);
    expect(carParks).toHaveLength(7);
    const city = { seed: 1, blocks: [], buildings: [], trees: [], obstacles: [{ minX: -60, minZ: 20, maxX: -40, maxZ: 40 }], carParks } as unknown as City;
    const bays = carParkBays(city);
    expect(bays.length).toBeGreaterThan(400);
    expect(bays.some((b) => b.x > -61.5 && b.x < -38.5 && b.z > 17 && b.z < 43)).toBe(false);
  });

  it('the cells the paving covers whole are on its roads and pavements', () => {
    const island = islandFromMap(map);
    const field = bakeIslandField(island.shapes, island.bounds);
    const paved = pavedCells(field, island.graph);
    let n = 0;
    for (let i = 0; i < paved.length; i++) {
      if (!paved[i]) continue;
      n++;
      const x = field.minX + ((i % field.cols) + 0.5) * field.cell;
      const z = field.minZ + (Math.floor(i / field.cols) + 0.5) * field.cell;
      // Within a road's width and its pavements of a grid line (the City's roads are every 64 m).
      const off = (v: number) => Math.abs(v - Math.round(v / 64) * 64);
      expect(Math.min(off(x), off(z))).toBeLessThan(11);
    }
    expect(n).toBeGreaterThan(paved.length / 5);
  });
});

describe('TEST teleports on the City', () => {
  const g = plus();
  useKerbs({ graph: g, doors: [] });
  useWalks(buildWalks(g, SIDEWALK_W / 2));
  afterAll(() => {
    useKerbs(null);
    useWalks(null);
  });

  it('a spot mid-block lands on the nearest pavement; between two as near, the north–south street’s, as the grid did', () => {
    const s = snapOnFoot(32, 32, () => true)!;
    expect(s.x).toBeCloseTo(9.5);
    expect(s.z).toBeCloseTo(32);
    const t = snapOnFoot(-30, 12, () => true)!;
    expect(t.x).toBeCloseTo(-30);
    expect(t.z).toBeCloseTo(9.5);
  });
});

describe('a parking spot on a map’s roads', () => {
  it('gives the lane beside it from where the car stands (no grid junction to measure from)', () => {
    // Heading north (−z) on the east side of a road along x = 0: the kerb is east, the middle west.
    const s: RoadSpot = { x: PARK_OFFSET, z: 20, heading: Math.PI, ix: NaN, iz: NaN, dir: 0, along: 30 };
    const p = spotLane(s, 5.6);
    expect(p.x).toBeCloseTo(5.6);
    expect(p.z).toBeCloseTo(20);
  });
});
