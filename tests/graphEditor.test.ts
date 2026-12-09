import { afterEach, describe, expect, test } from 'vitest';
import {
  addArea,
  addEdge,
  addNode,
  addRace,
  addSurface,
  deleteEdge,
  deleteItem,
  deleteNode,
  deleteSelection,
  deleteVertex,
  edgeById,
  fillProps,
  insertVia,
  mapIdFrom,
  mergeNodes,
  moveNode,
  moveSelection,
  newMap,
  oneWayOf,
  place,
  reverseRace,
  setDeck,
  setEdge,
  setEdgeStyle,
  setLanes,
  splitEdge,
  straighten,
  translateShape,
  usersOf,
  type GraphSel,
} from '../src/game/graphEditor';
import { CurveCache, ghostAt, ghostsOf, groundAt, nextPick, picksAt } from '../src/game/graphEditorPick';
import { checkMap, mapChanges, revertChange, roundTrips } from '../src/game/graphEditorChecks';
import { History } from '../src/game/editHistory';
import { customMapId, customMapName, customWorldId, listCustomMaps, readCustomMapText, removeCustomMap, writeCustomMapText } from '../src/world/customMaps';
import { worldEntry, worldSaveKey } from '../src/world/mapChoice';
import { mapForWorld } from '../src/world/worldMap';
import { parseMapFile, serializeMapFile, type MapFile } from '../src/world/mapFile';
import { islandFromMap } from '../src/world/mapIsland';
import { buildIslandWorld } from '../src/world/islandWorld';
import { LOW_KEY_MAP, TEST_LAKE_MAP } from '../src/world/shippedMaps';

const ok = <T extends object>(r: T | { error: string }): T => {
  if ('error' in r) throw new Error(r.error);
  return r;
};

/** Reads cleanly, and writes the same bytes again. */
function canonical(map: MapFile): void {
  const text = serializeMapFile(map);
  const read = parseMapFile(text);
  expect(read.problems).toEqual([]);
  expect(serializeMapFile(read.map!)).toBe(text);
}

/** A square of roads (n0..n3, e0..e3) on a 600 m land map. */
function square(): MapFile {
  let m = newMap({ id: 'sq', name: 'Square', width: 600, depth: 600, start: 'land' });
  m = { ...m, roads: { nodes: [], edges: [] } };
  const ids: string[] = [];
  for (const [x, z] of [[-100, -100], [100, -100], [100, 100], [-100, 100]]) {
    const r = addNode(m, { x, z });
    m = r.map;
    ids.push(r.id);
  }
  for (let i = 0; i < 4; i++) m = ok(addEdge(m, ids[i], ids[(i + 1) % 4])).map;
  return { ...m, places: { spawn: { x: -100, z: 0, heading: 0 } } };
}

describe('a new map', () => {
  test('land or an island, playable from the start', () => {
    for (const start of ['land', 'island'] as const) {
      const m = newMap({ id: 'n', name: ' New ', width: 50, depth: 9000, start });
      canonical(m);
      expect(m.name).toBe('New');
      expect(m.roads.edges.length).toBe(1);
      const island = islandFromMap(m);
      expect(island.bounds.maxX - island.bounds.minX).toBeGreaterThanOrEqual(200);
      expect(checkMap(m).filter((c) => c.level === 'error')).toEqual([]);
      expect(groundAt(m, 0, 0)).toBe('land');
    }
    const isl = newMap({ id: 'n', name: 'N', width: 600, depth: 600, start: 'island' });
    expect(groundAt(isl, 299, 299)).toBe('sea');
    expect(groundAt(isl, 0, 240)).toBe('sand');
  });

  test('ids from names avoid ones taken', () => {
    expect(mapIdFrom('Loop Town!', [])).toBe('loop-town');
    expect(mapIdFrom('Loop Town', ['loop-town'])).toBe('loop-town-2');
    expect(mapIdFrom('???', [])).toBe('my-map');
  });
});

describe('roads', () => {
  test('add refuses loops and doubles; delete drops lone junctions', () => {
    const m = square();
    expect(addEdge(m, 'n0', 'n0')).toHaveProperty('error');
    expect(addEdge(m, 'n0', 'n1')).toHaveProperty('error');
    const d = deleteEdge(m, 'e0');
    expect(d.roads.nodes.length).toBe(4);
    const d2 = deleteEdge(deleteEdge(d, 'e1'), 'e3');
    expect(d2.roads.nodes.map((n) => n.id).sort()).toEqual(['n2', 'n3']);
    expect(deleteNode(m, 'n0').roads.edges.map((e) => e.id)).toEqual(['e1', 'e2']);
  });

  test('split, merge and curve handles', () => {
    let m = square();
    const s = ok(splitEdge(m, 'e0', { x: 0, z: -100 }));
    m = s.map;
    expect(m.roads.edges.length).toBe(5);
    expect(edgeById(m, 'e0')!.b).toBe(s.node);
    m = mergeNodes(m, s.node, 'n1');
    expect(m.roads.nodes.length).toBe(4);
    expect(m.roads.edges.some((e) => e.a === e.b)).toBe(false);
    const bent = insertVia(m, 'e1', { x: 130, z: 0 });
    expect(edgeById(bent.map, 'e1')!.via).toEqual([[130, 0]]);
    expect(straighten(bent.map, 'e1')).toEqual(m);
    canonical(bent.map);
  });

  test('styles, lanes, medians and decks', () => {
    let m = setEdgeStyle(square(), 'e0', 'boulevard');
    const e = edgeById(m, 'e0')!;
    expect([e.width, e.median, e.major]).toEqual([24, 4, true]);
    m = setEdge(m, 'e0', { width: 8 });
    expect(edgeById(m, 'e0')!.median).toBe(2);
    m = setLanes(m, 'e1', 2, 'ba');
    expect(oneWayOf(edgeById(m, 'e1')!)).toBe('ba');
    m = setDeck(m, 'e2', 6);
    expect(edgeById(m, 'e2')!.deck!.height).toBe(6);
    expect(setEdge(m, 'e2', {})).toBe(m);
    canonical(m);
    expect(buildIslandWorld(m).island.graph.edges.length).toBe(4);
  });
});

describe('shapes, items, places and races', () => {
  test('shapes need three corners and keep them', () => {
    let m = square();
    expect(addSurface(m, 'water', [{ x: 0, z: 0 }, { x: 1, z: 1 }])).toHaveProperty('error');
    const w = ok(addSurface(m, 'water', [{ x: -40, z: -40 }, { x: 40, z: -40 }, { x: 40, z: 40 }, { x: -40, z: 40 }]));
    m = w.map;
    expect(groundAt(m, 0, 0)).toBe('water');
    m = translateShape(m, 'surface', w.id, 10, 0);
    expect(groundAt(m, -35, 0)).toBe('land');
    m = deleteVertex(m, 'surface', w.id, 0);
    m = deleteVertex(m, 'surface', w.id, 0);
    expect(m.surfaces.find((s) => s.id === w.id)!.poly.length).toBe(3);
    m = ok(addArea(m, [{ x: -200, z: -200 }, { x: 200, z: -200 }, { x: 0, z: 200 }], 'Downtown')).map;
    canonical(m);
  });

  test('placing things; a used payphone stays', () => {
    let m = square();
    const ph = ok(place(m, { what: 'payphone' }, { x: -110, z: 0 }));
    m = ph.map;
    const lot = ok(place(m, { what: 'lot', kind: 'shop' }, { x: 0, z: 0 }, Math.PI / 2));
    m = lot.map;
    expect(m.lots[0].sign).toBeUndefined();
    const safe = ok(place(m, { what: 'place', role: 'safehouse' }, { x: 0, z: -110 }));
    m = safe.map;
    // A role's place moves rather than doubling.
    m = ok(place(m, { what: 'place', role: 'safehouse' }, { x: 0, z: 110 })).map;
    expect(m.content.places.filter((p) => p.role === 'safehouse').map((p) => p.z)).toEqual([110]);
    canonical(m);
    // Low Key's jobs use its payphones.
    const used = LOW_KEY_MAP.content.payphones.findIndex((_, i) => usersOf(LOW_KEY_MAP, 'payphones', i).length > 0);
    expect(used).toBeGreaterThanOrEqual(0);
    expect(deleteItem(LOW_KEY_MAP, 'payphones', used)).toHaveProperty('error');
    expect(deleteSelection(m, ph.sel)).not.toHaveProperty('error');
  });

  test('moving a selection; races', () => {
    let m = square();
    m = moveSelection(m, { kind: 'node', id: 'n0' }, { x: -120, z: -90 });
    expect(m.roads.nodes[0]).toMatchObject({ x: -120, z: -90 });
    m = moveNode(m, 'n0', { x: -100.004, z: -100 });
    expect(m.roads.nodes[0].x).toBe(-100);
    expect(addRace(m, [{ x: 0, z: 0 }])).toHaveProperty('error');
    const r = ok(addRace(m, [{ x: -100, z: 0 }, { x: 0, z: 100 }, { x: 100, z: 0 }], 'Round'));
    m = reverseRace(r.map, r.i);
    expect(m.content.races[r.i].points[0]).toEqual([100, 0]);
    canonical(m);
  });

  test('fills keep clear of roads', () => {
    const m = square();
    const poly: Array<[number, number]> = [[-150, -150], [150, -150], [150, 150], [-150, 150]];
    const f = fillProps(m, poly, 'palmetto', 20, (x, z) => Math.abs(Math.abs(x) - 100) > 10 && Math.abs(Math.abs(z) - 100) > 10);
    expect(f.added).toBeGreaterThan(20);
    expect(f.map.props.every((p) => Math.abs(Math.abs(p.x) - 100) > 10)).toBe(true);
  });
});

describe('picking', () => {
  const curves = new CurveCache();
  test('a junction over its road; clicking again goes down the stack', () => {
    const m = square();
    const stack = picksAt(m, { x: -100, z: -100 }, 1, null, curves);
    expect(stack[0]).toEqual({ kind: 'node', id: 'n0' });
    expect(stack.some((s) => s.kind === 'edge')).toBe(true);
    expect(nextPick(stack, stack[0])).toEqual(stack[1]);
    expect(picksAt(m, { x: 0, z: -101 }, 1, null, curves)[0]).toEqual({ kind: 'edge', id: 'e0' });
  });

  test('a road shows a "+" on its middle', () => {
    const m = square();
    const sel: GraphSel = { kind: 'edge', id: 'e0' };
    const g = ghostsOf(m, sel, curves);
    expect(g.length).toBe(1);
    expect(ghostAt(g, { x: 1, z: -100 }, 1)).toMatchObject({ what: 'via', j: 0 });
  });
});

describe('checks', () => {
  const texts = (m: MapFile) => checkMap(m).map((c) => c.text);

  test('the shipped maps pass', () => {
    expect(checkMap(LOW_KEY_MAP)).toEqual([]);
    expect(checkMap(TEST_LAKE_MAP)).toEqual([]);
    expect(checkMap(square())).toEqual([]);
  });

  test('no roads, cut-off and lone junctions', () => {
    const m = square();
    expect(texts({ ...m, roads: { nodes: [], edges: [] } })[0]).toMatch(/no roads/);
    let cut = addNode(m, { x: 200, z: 200 });
    const lone = cut.id;
    expect(texts(cut.map).join()).toMatch(`junction ${lone} has no roads`);
    cut = addNode(cut.map, { x: 250, z: 250 });
    const two = ok(addEdge(cut.map, lone, cut.id)).map;
    expect(texts(two).join()).toMatch(/cut off/);
  });

  test('a one-way trap, a crossing, a road into the water', () => {
    const m = square();
    // Round the square either way is fine; a one-way spur out is a trap.
    expect(checkMap(setLanes(m, 'e0', 1, 'ab'))).toEqual([]);
    // (A one-way into a dead end the file itself refuses; this one leads on to a two-way street.)
    const s1 = addNode(m, { x: -100, z: -200 });
    const s2 = addNode(s1.map, { x: -100, z: -280 });
    const trap = ok(addEdge(ok(addEdge(s2.map, 'n0', s1.id)).map, s1.id, s2.id)).map;
    expect(texts(setLanes(trap, 'e4', 1, 'ab')).join()).toMatch(/get back out past junction n\d \(and 1 more\)/);
    let x = addNode(m, { x: 0, z: -200 });
    const a = x.id;
    x = addNode(x.map, { x: 0, z: 200 });
    expect(texts(ok(addEdge(x.map, a, x.id)).map).join()).toMatch(/cross with no junction/);
    const wet = ok(addSurface(m, 'water', [{ x: 80, z: -30 }, { x: 140, z: -30 }, { x: 140, z: 30 }, { x: 80, z: 30 }])).map;
    expect(texts(wet).join()).toMatch(/road e1 runs into the water/);
    expect(checkMap(setDeck(wet, 'e1', 6))).toEqual([]);
    expect(checkMap(setEdgeStyle(wet, 'e1', 'causeway'))).toEqual([]);
  });

  test('content far from a road, a lot on one', () => {
    const m = square();
    expect(texts(ok(place(m, { what: 'payphone' }, { x: 0, z: 0 })).map).join()).toMatch(/over 40 m from a road/);
    expect(texts(ok(place(m, { what: 'lot', kind: 'house' }, { x: 0, z: -100 })).map).join()).toMatch(/stands on a road/);
  });
});

describe('changes', () => {
  test('listed and put back one at a time', () => {
    const base = square();
    let now = moveNode(base, 'n0', { x: -120, z: -100 });
    now = insertVia(now, 'e1', { x: 130, z: 0 }).map;
    now = deleteEdge(now, 'e2');
    now = ok(place(now, { what: 'prop', kind: 'palmetto' }, { x: 0, z: 0 })).map;
    const list = mapChanges(base, now);
    expect(list.map((c) => c.text)).toEqual(['JUNCTION n0 MOVED', 'ROAD e1 BENT', 'ROAD e2 REMOVED', 'PROPS: 1 ADDED']);
    let back = now;
    for (const c of list) back = revertChange(base, back, c.key);
    expect(serializeMapFile(back)).toBe(serializeMapFile(base));
    expect(mapChanges(base, mergeNodes(base, 'n0', 'n1')).map((c) => c.text)).toContain('ROAD e3 REJOINED');
  });

  test('history undoes and redoes snapshots', () => {
    const h = new History(square());
    const first = h.current;
    expect(h.apply(first)).toBe(false);
    h.apply(moveNode(first, 'n0', { x: 0, z: 0 }));
    expect(h.canUndo).toBe(true);
    h.undo();
    expect(h.current).toBe(first);
    h.redo();
    expect(h.current.roads.nodes[0].x).toBe(0);
  });

  test('the shipped maps round-trip', () => {
    expect(roundTrips(serializeMapFile(LOW_KEY_MAP))).toBe(true);
    expect(roundTrips(serializeMapFile(TEST_LAKE_MAP).replace('\n', '\n\n'))).toBe(false);
  });
});

describe('maps kept on this device', () => {
  const fake = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
      key: (i: number) => [...m.keys()][i] ?? null,
      get length() {
        return m.size;
      },
    };
  };
  const g = globalThis as { localStorage?: unknown };
  afterEach(() => {
    delete g.localStorage;
  });

  test('kept, listed, named and removed', () => {
    const s = fake();
    expect(customWorldId('loop')).toBe('custom:loop');
    expect(customMapId('custom:loop')).toBe('loop');
    expect(customMapId('lowkey')).toBeNull();
    const m = newMap({ id: 'loop', name: 'Loop "Town"', width: 400, depth: 400, start: 'land' });
    expect(writeCustomMapText('loop', serializeMapFile(m), s)).toBe(true);
    s.setItem('curbside.save', '{}');
    expect(listCustomMaps(s)).toEqual(['loop']);
    expect(customMapName('loop', s)).toBe('Loop "Town"');
    removeCustomMap('loop', s);
    expect(readCustomMapText('loop', s)).toBeNull();
    expect(writeCustomMapText('x', 'y', null)).toBe(false);
  });

  test('a kept map is a world with its own save', () => {
    const s = fake();
    g.localStorage = s;
    expect(worldEntry('custom:loop')).toBeNull();
    const m = newMap({ id: 'loop', name: 'Loop Town', width: 400, depth: 400, start: 'land' });
    writeCustomMapText('loop', serializeMapFile(m), s);
    expect(worldEntry('custom:loop')).toMatchObject({ name: 'LOOP TOWN', kind: 'graph', custom: true });
    expect(worldSaveKey('custom:loop')).toBe('curbside.save.custom:loop');
    expect(serializeMapFile(mapForWorld('custom:loop')!)).toBe(serializeMapFile(m));
    expect(mapForWorld('lowkey')).toBe(LOW_KEY_MAP);
    expect(mapForWorld('city')?.id).toBe('city');
  });
});
