/**
 * The graph map editor's logic (docs/systems/map-editor.md), with no DOM
 * and no three.js: what's selected, a new map, and every edit as a function
 * from one map file (world/mapFile.ts) to the next. Maps are immutable: an
 * edit copies only the section it changes, so the undo history
 * (game/editHistory.ts) keeps snapshots and an edit that changes nothing
 * returns the same object. Positions are written to the centimetre as the
 * file is, so what's exported reads back as the same bytes.
 * ui/graphEditor.ts draws and wires it; hit-testing is graphEditorPick.ts,
 * the checks and the CHANGES list graphEditorChecks.ts.
 */
import { emptyContent, type ContentFrenzy, type ContentPackage, type ContentPlace, type ContentRace, type ContentSpot, type MapContent, type PlaceRole } from '../world/mapContent';
import {
  DECK_RAMP_PER_M,
  MAP_FORMAT,
  MAP_LIMITS,
  MAP_MAX_EXTENT,
  MAP_VERSION,
  type MapArea,
  type MapBoat,
  type MapDeck,
  type MapEdge,
  type MapFile,
  type MapLot,
  type MapNode,
  type MapPad,
  type MapPier,
  type MapPlaces,
  type MapProp,
  type MapFountain,
  type MapSpot,
  type MapSurface,
  type Pt,
  type SurfaceKind,
} from '../world/mapFile';
import type { District } from '../world/districts';
import type { LotKind } from '../world/lowKey';
import type { RoadKind } from '../world/roadGraph';
import type { StreetPropKind } from '../world/streetProps';
import { FRENZY_DEFAULTS } from './modes/frenzyLimits';
import type { Point } from './mapView';

export type { Point };

/** Positions to the centimetre and angles to 1e-4 rad, as the file writes them. */
export const cm = (v: number): number => Math.round(v * 100) / 100;
export const rad = (v: number): number => Math.round(v * 1e4) / 1e4;
const pt = (p: Point): Pt => [cm(p.x), cm(p.z)];

// --- What can be selected ---

/** Lists of things with a position: the map's own, then the content's. */
export const MAP_ITEM_LISTS = ['lots', 'pads', 'piers', 'boats', 'slips', 'parking', 'props', 'fountains', 'sprinklers'] as const;
export const CONTENT_ITEM_LISTS = ['places', 'payphones', 'frenzies', 'packages'] as const;
export type MapItemList = (typeof MAP_ITEM_LISTS)[number];
export type ContentItemList = (typeof CONTENT_ITEM_LISTS)[number];
export type ItemList = MapItemList | ContentItemList;
export type Station = 'police' | 'fire' | 'hospital';
export type PlaceKey = 'spawn' | Station;
export type ShapeOf = 'surface' | 'area';

export type GraphSel =
  | { kind: 'node'; id: string }
  | { kind: 'edge'; id: string }
  /** A curve handle: the edge's i-th via point. */
  | { kind: 'via'; edge: string; i: number }
  | { kind: 'shape'; of: ShapeOf; id: string }
  | { kind: 'vertex'; of: ShapeOf; id: string; i: number }
  | { kind: 'item'; list: ItemList; i: number }
  | { kind: 'place'; which: PlaceKey }
  | { kind: 'race'; i: number }
  | { kind: 'racePoint'; race: number; i: number };

export function sameSel(a: GraphSel | null, b: GraphSel | null): boolean {
  return a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));
}

// --- Ids ---

/** `prefix` and the first number after every id of that shape in `taken`. */
export function freshId(prefix: string, taken: Iterable<string>): string {
  let n = 0;
  const re = new RegExp(`^${prefix.replace(/[.-]/g, '\\$&')}(\\d+)$`);
  const all = new Set<string>();
  for (const t of taken) {
    all.add(t);
    const m = re.exec(t);
    if (m) n = Math.max(n, Number(m[1]) + 1);
  }
  while (all.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/** A map id from a name: lower case, letters, digits and dashes (the file's id rule), not one of `taken`. */
export function mapIdFrom(name: string, taken: Iterable<string>): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'my-map';
  const all = new Set(taken);
  if (!all.has(base)) return base;
  for (let i = 2; ; i++) if (!all.has(`${base}-${i}`)) return `${base}-${i}`;
}

// --- A new map ---

export type NewMapStart = 'land' | 'island';

export interface NewMapSpec {
  id: string;
  name: string;
  /** East–west and north–south, m (each up to MAP_MAX_EXTENT). */
  width: number;
  depth: number;
  start: NewMapStart;
  seed?: number;
}

export const NEW_MAP_MIN = 200;

/**
 * A new map: all land (a rectangle the size asked), or an island in the
 * sea (a rounded outline a little inside it, with a sandy shore on its
 * south side); one street east–west through the middle with the spawn on
 * it, so it plays from the start.
 */
export function newMap(spec: NewMapSpec): MapFile {
  const w = Math.max(NEW_MAP_MIN, Math.min(MAP_MAX_EXTENT, Math.round(spec.width)));
  const d = Math.max(NEW_MAP_MIN, Math.min(MAP_MAX_EXTENT, Math.round(spec.depth)));
  const hw = w / 2;
  const hd = d / 2;
  const surfaces: MapSurface[] = [];
  let road = hw - 40;
  if (spec.start === 'land') {
    surfaces.push({ id: 'land', kind: 'land', poly: [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] });
  } else {
    // A rounded rectangle (superellipse) 85% of the size: water all round it.
    const rx = hw * 0.85;
    const rz = hd * 0.85;
    const poly: Pt[] = [];
    const n = 48;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      poly.push([cm(rx * Math.sign(c) * Math.abs(c) ** 0.5), cm(rz * Math.sign(s) * Math.abs(s) ** 0.5)]);
    }
    surfaces.push({ id: 'island', kind: 'land', poly });
    // The shore: the island's southern rim, as a band 18 m deep.
    const shore: Pt[] = [];
    for (let i = 4; i <= 20; i++) {
      const a = (i / n) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      shore.push([cm(rx * Math.sign(c) * Math.abs(c) ** 0.5), cm(rz * Math.sign(s) * Math.abs(s) ** 0.5)]);
    }
    for (let i = 20; i >= 4; i--) {
      const a = (i / n) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      shore.push([cm((rx - 18) * Math.sign(c) * Math.abs(c) ** 0.5), cm((rz - 18) * Math.sign(s) * Math.abs(s) ** 0.5)]);
    }
    surfaces.push({ id: 'beach', kind: 'sand', poly: shore });
    road = rx - 60;
  }
  road = Math.max(40, Math.round(road));
  return {
    format: MAP_FORMAT,
    version: MAP_VERSION,
    id: spec.id,
    name: spec.name.trim().slice(0, 40) || spec.id,
    author: '',
    seed: spec.seed ?? 1,
    surfaces,
    areas: [],
    roads: {
      nodes: [
        { id: 'n0', x: -road, z: 0 },
        { id: 'n1', x: road, z: 0 },
      ],
      edges: [{ id: 'e0', a: 'n0', b: 'n1', ...ROAD_PRESETS.street }],
    },
    lots: [],
    pads: [],
    piers: [],
    boats: [],
    slips: [],
    props: [],
    fountains: [],
    sprinklers: [],
    parking: [],
    places: { spawn: { x: 0, z: 0, heading: rad(Math.PI / 2) } },
    content: emptyContent(),
  };
}

// --- Meta ---

export function setMeta(map: MapFile, patch: { name?: string; author?: string; seed?: number; id?: string }): MapFile {
  const next = { ...map };
  if (patch.name !== undefined) next.name = patch.name.trim().slice(0, 40) || map.id;
  if (patch.author !== undefined) next.author = patch.author.slice(0, 60);
  if (patch.seed !== undefined && Number.isFinite(patch.seed)) next.seed = Math.floor(patch.seed);
  if (patch.id !== undefined && /^[A-Za-z0-9_.-]{1,40}$/.test(patch.id)) next.id = patch.id;
  return next.name === map.name && next.author === map.author && next.seed === map.seed && next.id === map.id ? map : next;
}

// --- Roads ---

/** What a new road of each style is (Low Key's and the test lake's). */
export const ROAD_PRESETS: Readonly<Record<RoadKind, Omit<MapEdge, 'id' | 'a' | 'b'>>> = {
  boulevard: { style: 'boulevard', width: 24, median: 4, lanes: [2, 2], major: true, speed: 17 },
  street: { style: 'street', width: 12, lanes: [1, 1], speed: 12 },
  lane: { style: 'lane', width: 9, lanes: [1, 1], speed: 12 },
  causeway: { style: 'causeway', width: 18, lanes: [1, 1], speed: 17 },
  // The country's (Northridge): a highway with gravel shoulders, gravel and dirt roads.
  highway: { style: 'highway', width: 14, lanes: [1, 1], major: true, speed: 22 },
  gravel: { style: 'gravel', width: 8.5, lanes: [1, 1], speed: 13 },
  dirt: { style: 'dirt', width: 6.5, lanes: [1, 1], speed: 10 },
};
export const ROAD_STYLES: readonly RoadKind[] = ['boulevard', 'street', 'lane', 'causeway', 'highway', 'gravel', 'dirt'];
/** Kerb to kerb, m: room for a lane each way at the least, a 4-lane boulevard at the most. */
export const ROAD_WIDTH_MIN = 5;
export const ROAD_WIDTH_MAX = 40;

const withRoads = (map: MapFile, nodes: MapNode[], edges: MapEdge[]): MapFile => ({ ...map, roads: { nodes, edges } });
export const nodeById = (map: MapFile, id: string): MapNode | undefined => map.roads.nodes.find((n) => n.id === id);
export const edgeById = (map: MapFile, id: string): MapEdge | undefined => map.roads.edges.find((e) => e.id === id);
/** The edges meeting at a node. */
export const edgesAt = (map: MapFile, id: string): MapEdge[] => map.roads.edges.filter((e) => e.a === id || e.b === id);

export function addNode(map: MapFile, p: Point): { map: MapFile; id: string } {
  const id = freshId('n', map.roads.nodes.map((n) => n.id));
  return { map: withRoads(map, [...map.roads.nodes, { id, x: cm(p.x), z: cm(p.z) }], map.roads.edges), id };
}

export function moveNode(map: MapFile, id: string, p: Point): MapFile {
  const [x, z] = pt(p);
  const n = nodeById(map, id);
  if (!n || (n.x === x && n.z === z)) return map;
  return withRoads(
    map,
    map.roads.nodes.map((q) => (q.id === id ? { ...q, x, z } : q)),
    map.roads.edges,
  );
}

export function setNode(map: MapFile, id: string, patch: { control?: MapNode['control'] | null; barrier?: boolean }): MapFile {
  const n = nodeById(map, id);
  if (!n) return map;
  const next: MapNode = { ...n };
  if (patch.control !== undefined) {
    if (patch.control) next.control = patch.control;
    else delete next.control;
  }
  if (patch.barrier !== undefined) {
    if (patch.barrier) next.barrier = true;
    else {
      delete next.barrier;
      // A crossing needs its barrier: opened up, the road just ends.
      delete next.link;
    }
  }
  if (next.control === n.control && next.barrier === n.barrier) return map;
  return withRoads(
    map,
    map.roads.nodes.map((q) => (q === n ? next : q)),
    map.roads.edges,
  );
}

/** A junction and every road into it. */
export function deleteNode(map: MapFile, id: string): MapFile {
  if (!nodeById(map, id)) return map;
  return withRoads(
    map,
    map.roads.nodes.filter((n) => n.id !== id),
    map.roads.edges.filter((e) => e.a !== id && e.b !== id),
  );
}

/** A road from a to b in a style's preset (or a copy of `like`); refused (with why) if it would be a loop or join two junctions already joined straight. */
export function addEdge(map: MapFile, a: string, b: string, style: RoadKind | MapEdge = 'street'): { map: MapFile; id: string } | { error: string } {
  if (a === b) return { error: 'A ROAD NEEDS TWO JUNCTIONS' };
  if (!nodeById(map, a) || !nodeById(map, b)) return { error: 'NO SUCH JUNCTION' };
  if (map.roads.edges.some((e) => !e.via?.length && ((e.a === a && e.b === b) || (e.a === b && e.b === a)))) return { error: 'THOSE TWO ARE JOINED ALREADY' };
  if (map.roads.edges.length >= MAP_LIMITS.edges) return { error: `${MAP_LIMITS.edges} ROADS IS THE MOST A MAP HOLDS` };
  const id = freshId('e', map.roads.edges.map((e) => e.id));
  const like = typeof style === 'string' ? ROAD_PRESETS[style] : style;
  const { id: _id, a: _a, b: _b, via: _via, deck: _deck, ...props } = like as MapEdge;
  // A copied one-way road keeps its direction along the new one.
  const e: MapEdge = { ...props, lanes: [...props.lanes] as [number, number], id, a, b };
  return { map: withRoads(map, map.roads.nodes, [...map.roads.edges, e]), id };
}

/** A road, and its junctions if nothing else meets there. */
export function deleteEdge(map: MapFile, id: string): MapFile {
  const e = edgeById(map, id);
  if (!e) return map;
  const edges = map.roads.edges.filter((x) => x !== e);
  const used = new Set(edges.flatMap((x) => [x.a, x.b]));
  const nodes = map.roads.nodes.filter((n) => (n.id !== e.a && n.id !== e.b) || used.has(n.id));
  return withRoads(map, nodes, edges);
}

export type EdgePatch = {
  style?: RoadKind;
  width?: number;
  median?: number | null;
  lanes?: [number, number];
  access?: MapEdge['access'] | null;
  major?: boolean;
  speed?: number | null;
  deck?: MapDeck | null;
};

export function setEdge(map: MapFile, id: string, patch: EdgePatch): MapFile {
  const e = edgeById(map, id);
  if (!e) return map;
  const next: MapEdge = { ...e };
  if (patch.style) next.style = patch.style;
  if (patch.width !== undefined) next.width = cm(Math.max(ROAD_WIDTH_MIN, Math.min(ROAD_WIDTH_MAX, patch.width)));
  // A median leaves a lane's width (3 m) each side.
  const median = Math.max(0, Math.min(next.width - 6, patch.median === undefined ? (e.median ?? 0) : (patch.median ?? 0)));
  if (median > 0) next.median = cm(median);
  else delete next.median;
  if (patch.lanes) next.lanes = [...patch.lanes];
  if (patch.access !== undefined) {
    if (patch.access) next.access = patch.access;
    else delete next.access;
  }
  if (patch.major !== undefined) {
    if (patch.major) next.major = true;
    else delete next.major;
  }
  if (patch.speed !== undefined) {
    if (patch.speed && patch.speed > 0) next.speed = cm(patch.speed);
    else delete next.speed;
  }
  if (patch.deck !== undefined) {
    if (patch.deck) next.deck = { height: cm(patch.deck.height), ramp: [cm(patch.deck.ramp[0]), cm(patch.deck.ramp[1])] };
    else delete next.deck;
  }
  if (JSON.stringify(next) === JSON.stringify(e)) return map;
  return withRoads(
    map,
    map.roads.nodes,
    map.roads.edges.map((x) => (x === e ? next : x)),
  );
}

/** A style's look and its preset's numbers (lanes keep their direction). */
export function setEdgeStyle(map: MapFile, id: string, style: RoadKind): MapFile {
  const e = edgeById(map, id);
  if (!e) return map;
  const p = ROAD_PRESETS[style];
  const n = p.lanes[0];
  const lanes: [number, number] = e.lanes[0] === e.lanes[1] ? [n, n] : e.lanes[1] === 0 ? [n, 0] : [0, n];
  return setEdge(map, id, { style, width: p.width, median: p.median ?? null, lanes, major: !!p.major, speed: p.speed ?? null });
}

export type OneWay = 'both' | 'ab' | 'ba';

export function oneWayOf(e: MapEdge): OneWay {
  return e.lanes[0] === e.lanes[1] ? 'both' : e.lanes[1] === 0 ? 'ab' : 'ba';
}

/** `n` lanes each way, or one way (a→b or b→a). */
export function setLanes(map: MapFile, id: string, n: number, way: OneWay): MapFile {
  const k = Math.max(1, Math.min(4, Math.round(n)));
  return setEdge(map, id, { lanes: way === 'both' ? [k, k] : way === 'ab' ? [k, 0] : [0, k] });
}

/** A deck at `height` with the default ramps (or none). */
export function setDeck(map: MapFile, id: string, height: number | null, ramp?: [number, number]): MapFile {
  if (height === null) return setEdge(map, id, { deck: null });
  const h = Math.max(1, Math.min(12, height));
  const r = ramp ?? [h * DECK_RAMP_PER_M, h * DECK_RAMP_PER_M];
  return setEdge(map, id, { deck: { height: h, ramp: r } });
}

/** The control points an edge's curve goes through: a, its via points, b. */
export function controlPoints(map: MapFile, e: MapEdge): Pt[] | null {
  const a = nodeById(map, e.a);
  const b = nodeById(map, e.b);
  if (!a || !b) return null;
  return [[a.x, a.z], ...(e.via ?? []), [b.x, b.z]];
}

/** The nearest point on segment a–b to p, and how far along (0..1). */
export function nearestOnSegment(ax: number, az: number, bx: number, bz: number, px: number, pz: number): { x: number; z: number; t: number; d: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  const x = ax + dx * t;
  const z = az + dz * t;
  return { x, z, t, d: Math.hypot(px - x, pz - z) };
}

/** Which straight piece of a polyline (closed or not) p is nearest: the index of its first point. */
export function nearestPiece(pts: readonly Pt[], p: Point, closed: boolean): number {
  let best = 0;
  let bestD = Infinity;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const d = nearestOnSegment(a[0], a[1], b[0], b[1], p.x, p.z).d;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** A curve handle where p is, between the control points it's nearest; its index. */
export function insertVia(map: MapFile, id: string, p: Point): { map: MapFile; i: number } {
  const e = edgeById(map, id);
  const ctrl = e && controlPoints(map, e);
  if (!e || !ctrl) return { map, i: -1 };
  const j = nearestPiece(ctrl, p, false);
  const via = [...(e.via ?? [])];
  via.splice(j, 0, pt(p));
  return { map: replaceEdge(map, e, { ...e, via }), i: j };
}

/** A curve handle at p, `j`-th among them (between control points j and j + 1). */
export function insertViaAt(map: MapFile, id: string, j: number, p: Point): MapFile {
  const e = edgeById(map, id);
  if (!e || j < 0 || j > (e.via?.length ?? 0)) return map;
  const via = [...(e.via ?? [])];
  via.splice(j, 0, pt(p));
  return replaceEdge(map, e, { ...e, via });
}

export function moveVia(map: MapFile, id: string, i: number, p: Point): MapFile {
  const e = edgeById(map, id);
  if (!e?.via || i < 0 || i >= e.via.length) return map;
  const q = pt(p);
  if (e.via[i][0] === q[0] && e.via[i][1] === q[1]) return map;
  return replaceEdge(map, e, { ...e, via: e.via.map((v, k) => (k === i ? q : v)) });
}

export function deleteVia(map: MapFile, id: string, i: number): MapFile {
  const e = edgeById(map, id);
  if (!e?.via || i < 0 || i >= e.via.length) return map;
  const via = e.via.filter((_, k) => k !== i);
  // A loop can't lose its last handle (it would read as a road from a junction to itself).
  if (e.a === e.b && via.length === 0) return map;
  const next: MapEdge = { ...e, via };
  if (!via.length) delete next.via;
  return replaceEdge(map, e, next);
}

/** Straighten a road: no curve handles. */
export function straighten(map: MapFile, id: string): MapFile {
  const e = edgeById(map, id);
  if (!e?.via || e.a === e.b) return map;
  const { via: _v, ...rest } = e;
  return replaceEdge(map, e, rest);
}

function replaceEdge(map: MapFile, e: MapEdge, next: MapEdge): MapFile {
  return withRoads(
    map,
    map.roads.nodes,
    map.roads.edges.map((x) => (x === e ? next : x)),
  );
}

/**
 * Put a junction on a road at `at` (a point on its curve): the road becomes
 * two, a→new (keeping its id) and new→b, the handles before and after
 * going with each half. A deck doesn't survive (its ramps were for the
 * whole span).
 */
export function splitEdge(map: MapFile, id: string, at: Point): { map: MapFile; node: string } | { error: string } {
  const e = edgeById(map, id);
  const ctrl = e && controlPoints(map, e);
  if (!e || !ctrl) return { error: 'NO SUCH ROAD' };
  if (map.roads.nodes.length >= MAP_LIMITS.nodes) return { error: `${MAP_LIMITS.nodes} JUNCTIONS IS THE MOST A MAP HOLDS` };
  const j = nearestPiece(ctrl, at, false);
  const added = addNode(map, at);
  const node = added.id;
  const via = e.via ?? [];
  const first: MapEdge = { ...e, b: node, via: via.slice(0, j) };
  const eid = freshId('e', map.roads.edges.map((x) => x.id));
  const second: MapEdge = { ...e, id: eid, a: node, via: via.slice(j) };
  for (const h of [first, second]) {
    if (!h.via?.length) delete h.via;
    delete h.deck;
  }
  const edges: MapEdge[] = [];
  for (const x of map.roads.edges) {
    if (x === e) edges.push(first, second);
    else edges.push(x);
  }
  return { map: withRoads(added.map, added.map.roads.nodes, edges), node };
}

/**
 * Merge a junction into another (dropping one on another while dragging):
 * its roads now end at `into`; a road between the two goes.
 */
export function mergeNodes(map: MapFile, from: string, into: string): MapFile {
  if (from === into || !nodeById(map, from) || !nodeById(map, into)) return map;
  const edges = map.roads.edges
    .filter((e) => !((e.a === from && e.b === into) || (e.a === into && e.b === from)) || !!e.via?.length)
    .map((e) => (e.a === from || e.b === from ? { ...e, a: e.a === from ? into : e.a, b: e.b === from ? into : e.b } : e))
    .filter((e) => e.a !== e.b || !!e.via?.length);
  return withRoads(
    map,
    map.roads.nodes.filter((n) => n.id !== from),
    edges,
  );
}

// --- Shapes: surfaces (land, sand, water) and named areas ---

export const SURFACE_KINDS: readonly SurfaceKind[] = ['land', 'sand', 'water'];

export function shapeList(map: MapFile, of: ShapeOf): ReadonlyArray<MapSurface | MapArea> {
  return of === 'surface' ? map.surfaces : map.areas;
}

export function shapeById(map: MapFile, of: ShapeOf, id: string): MapSurface | MapArea | undefined {
  return shapeList(map, of).find((s) => s.id === id);
}

function withShape(map: MapFile, of: ShapeOf, id: string, f: (s: MapSurface | MapArea) => MapSurface | MapArea | null): MapFile {
  if (of === 'surface') {
    const list: MapSurface[] = [];
    let changed = false;
    for (const s of map.surfaces) {
      if (s.id !== id) list.push(s);
      else {
        const r = f(s) as MapSurface | null;
        if (r !== s) changed = true;
        if (r) list.push(r);
      }
    }
    return changed ? { ...map, surfaces: list } : map;
  }
  const list: MapArea[] = [];
  let changed = false;
  for (const s of map.areas) {
    if (s.id !== id) list.push(s);
    else {
      const r = f(s) as MapArea | null;
      if (r !== s) changed = true;
      if (r) list.push(r);
    }
  }
  return changed ? { ...map, areas: list } : map;
}

export function addSurface(map: MapFile, kind: SurfaceKind, poly: readonly Point[]): { map: MapFile; id: string } | { error: string } {
  if (poly.length < 3) return { error: 'A SHAPE NEEDS 3 POINTS' };
  if (map.surfaces.length >= MAP_LIMITS.surfaces) return { error: `${MAP_LIMITS.surfaces} SHAPES IS THE MOST` };
  const id = freshId(kind, map.surfaces.map((s) => s.id));
  return { map: { ...map, surfaces: [...map.surfaces, { id, kind, poly: poly.map(pt) }] }, id };
}

export function addArea(map: MapFile, poly: readonly Point[], name?: string, style: District = 'residential'): { map: MapFile; id: string } | { error: string } {
  if (poly.length < 3) return { error: 'AN AREA NEEDS 3 POINTS' };
  if (map.areas.length >= MAP_LIMITS.areas) return { error: `${MAP_LIMITS.areas} AREAS IS THE MOST` };
  const id = freshId('area', map.areas.map((s) => s.id));
  return { map: { ...map, areas: [...map.areas, { id, name: (name ?? `AREA ${map.areas.length + 1}`).trim().slice(0, 30), style, poly: poly.map(pt) }] }, id };
}

export function moveVertex(map: MapFile, of: ShapeOf, id: string, i: number, p: Point): MapFile {
  const q = pt(p);
  return withShape(map, of, id, (s) => (i < 0 || i >= s.poly.length || (s.poly[i][0] === q[0] && s.poly[i][1] === q[1]) ? s : { ...s, poly: s.poly.map((v, k) => (k === i ? q : v)) }));
}

/** A new corner on the side nearest p; its index. */
export function insertVertex(map: MapFile, of: ShapeOf, id: string, p: Point): { map: MapFile; i: number } {
  const s = shapeById(map, of, id);
  if (!s || s.poly.length >= MAP_LIMITS.polyPoints) return { map, i: -1 };
  const j = nearestPiece(s.poly, p, true) + 1;
  const poly = [...s.poly];
  poly.splice(j, 0, pt(p));
  return { map: withShape(map, of, id, (x) => ({ ...x, poly })), i: j };
}

/** A new corner at p, the `j`-th (between corners j - 1 and j). */
export function insertVertexAt(map: MapFile, of: ShapeOf, id: string, j: number, p: Point): MapFile {
  const s = shapeById(map, of, id);
  if (!s || j < 0 || j > s.poly.length || s.poly.length >= MAP_LIMITS.polyPoints) return map;
  const poly = [...s.poly];
  poly.splice(j, 0, pt(p));
  return withShape(map, of, id, (x) => ({ ...x, poly }));
}

/** A corner (a shape keeps three). */
export function deleteVertex(map: MapFile, of: ShapeOf, id: string, i: number): MapFile {
  return withShape(map, of, id, (s) => (s.poly.length <= 3 || i < 0 || i >= s.poly.length ? s : { ...s, poly: s.poly.filter((_, k) => k !== i) }));
}

export function translateShape(map: MapFile, of: ShapeOf, id: string, dx: number, dz: number): MapFile {
  if (dx === 0 && dz === 0) return map;
  return withShape(map, of, id, (s) => ({ ...s, poly: s.poly.map(([x, z]): Pt => [cm(x + dx), cm(z + dz)]) }));
}

export function deleteShape(map: MapFile, of: ShapeOf, id: string): MapFile {
  return withShape(map, of, id, () => null);
}

export function setSurfaceKind(map: MapFile, id: string, kind: SurfaceKind): MapFile {
  return withShape(map, 'surface', id, (s) => ((s as MapSurface).kind === kind ? s : { ...(s as MapSurface), kind }));
}

export function setArea(map: MapFile, id: string, patch: { name?: string; style?: District }): MapFile {
  return withShape(map, 'area', id, (s) => {
    const a = s as MapArea;
    const name = patch.name !== undefined ? patch.name.trim().slice(0, 30) || a.name : a.name;
    const style = patch.style ?? a.style;
    return name === a.name && style === a.style ? a : { ...a, name, style };
  });
}

/** Paint a surface earlier (-1) or later (+1): later ones paint over earlier ones. */
export function reorderShape(map: MapFile, of: ShapeOf, id: string, dir: -1 | 1): MapFile {
  const list = [...shapeList(map, of)];
  const i = list.findIndex((s) => s.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return map;
  [list[i], list[j]] = [list[j], list[i]];
  return of === 'surface' ? { ...map, surfaces: list as MapSurface[] } : { ...map, areas: list as MapArea[] };
}

// --- Things with a position: lots, pads, piers, boats, slips, parking, props; the content's places, payphones, frenzies, packages ---

type XZ = { x: number; z: number };
const isContent = (list: ItemList): list is ContentItemList => (CONTENT_ITEM_LISTS as readonly string[]).includes(list);

export function itemsOf(map: MapFile, list: ItemList): readonly XZ[] {
  return isContent(list) ? map.content[list] : map[list];
}

export function itemAt(map: MapFile, list: ItemList, i: number): XZ | undefined {
  return itemsOf(map, list)[i];
}

function withItems(map: MapFile, list: ItemList, items: XZ[]): MapFile {
  if (isContent(list)) return { ...map, content: { ...map.content, [list]: items } as MapContent };
  return { ...map, [list]: items } as MapFile;
}

/** The angle a kind of item turns by (radians), if it turns. */
export function turnKey(list: ItemList): 'rot' | 'heading' | null {
  if (list === 'lots' || list === 'pads' || list === 'piers' || list === 'boats' || list === 'slips') return 'rot';
  if (list === 'parking' || list === 'props' || list === 'sprinklers') return 'heading';
  return null;
}

/** Can this item be dragged? (A place `at` another stands where that one does.) */
export function itemMovable(map: MapFile, list: ItemList, i: number): boolean {
  const it = itemAt(map, list, i);
  return !!it && !(list === 'places' && (it as ContentPlace).at !== undefined);
}

export function moveItem(map: MapFile, list: ItemList, i: number, p: Point): MapFile {
  const items = itemsOf(map, list);
  const it = items[i];
  if (!it || !itemMovable(map, list, i)) return map;
  const [x, z] = pt(p);
  if (it.x === x && it.z === z) return map;
  let next = withItems(
    map,
    list,
    items.map((q, k) => (k === i ? { ...q, x, z } : q)),
  );
  // A pier takes its boat slips with it.
  if (list === 'piers') {
    const id = (it as MapPier).id;
    const dx = x - it.x;
    const dz = z - it.z;
    next = { ...next, slips: next.slips.map((s) => (s.pier === id ? { ...s, x: cm(s.x + dx), z: cm(s.z + dz) } : s)) };
  }
  return next;
}

export function turnItem(map: MapFile, list: ItemList, i: number, delta: number): MapFile {
  const key = turnKey(list) ?? (list === 'places' ? 'heading' : null);
  const items = itemsOf(map, list);
  const it = items[i] as XZ & Record<string, unknown>;
  if (!key || !it || delta === 0) return map;
  const now = typeof it[key] === 'number' ? (it[key] as number) : 0;
  return withItems(
    map,
    list,
    items.map((q, k) => (k === i ? { ...q, [key]: rad(wrap(now + delta)) } : q)),
  );
}

/** An angle in (-π, π]. */
export const wrap = (a: number): number => {
  const t = Math.PI * 2;
  let r = a % t;
  if (r > Math.PI) r -= t;
  if (r <= -Math.PI) r += t;
  return r;
};

/** Change an item's fields (a lot's size, a frenzy's goal…); `null` clears an optional one. */
export function setItem(map: MapFile, list: ItemList, i: number, patch: Record<string, unknown>): MapFile {
  const items = itemsOf(map, list);
  const it = items[i];
  if (!it) return map;
  const next: Record<string, unknown> = { ...it };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete next[k];
    else next[k] = typeof v === 'number' && (k === 'x' || k === 'z' || k === 'w' || k === 'd' || k === 'h' || k === 'length' || k === 'width') ? cm(v) : v;
  }
  if (JSON.stringify(next) === JSON.stringify(it)) return map;
  return withItems(
    map,
    list,
    items.map((q, k) => (k === i ? (next as unknown as XZ) : q)),
  );
}

/** Who uses a payphone or a place (jobs, arcs, places `at` it): it can't go while they do. */
export function usersOf(map: MapFile, list: ItemList, i: number): string[] {
  const it = itemAt(map, list, i) as { id?: string } | undefined;
  const id = it?.id;
  if (!id) return [];
  const c = map.content;
  const out: string[] = [];
  if (list === 'payphones') {
    for (const a of c.arcs) if (a.phone === id) out.push(`the ${a.name} arc`);
    for (const j of c.jobs) if (!j.direct && j.phone === id) out.push(j.title);
  } else if (list === 'places') {
    for (const p of c.places) if (p.at === id) out.push(`place ${p.id}`);
    const names = (v: unknown): boolean => {
      if (Array.isArray(v)) return v.some(names);
      if (typeof v !== 'object' || v === null) return false;
      const o = v as Record<string, unknown>;
      return o.at === id || Object.values(o).some(names);
    };
    for (const j of c.jobs) if (names(j.steps)) out.push(j.title);
    if (c.contracts && (itemAt(map, list, i) as ContentPlace).role === 'yard') out.push('the tow contracts');
  }
  return out;
}

export function deleteItem(map: MapFile, list: ItemList, i: number): MapFile | { error: string } {
  const items = itemsOf(map, list);
  const it = items[i];
  if (!it) return map;
  const users = usersOf(map, list, i);
  if (users.length) return { error: `USED BY ${users.slice(0, 2).join(', ').toUpperCase()}${users.length > 2 ? ` +${users.length - 2}` : ''}` };
  let next = withItems(
    map,
    list,
    items.filter((_, k) => k !== i),
  );
  // A pier's slips go with it.
  if (list === 'piers') next = { ...next, slips: next.slips.filter((s) => s.pier !== (it as MapPier).id) };
  return next;
}

/** Something new to put on the map (PLACE). */
export type Placeable =
  | { what: 'lot'; kind: LotKind }
  | { what: 'pad' }
  | { what: 'pier' }
  | { what: 'boat' }
  | { what: 'parking' }
  | { what: 'prop'; kind: StreetPropKind }
  | { what: 'fountain' }
  | { what: 'sprinkler' }
  | { what: 'payphone' }
  | { what: 'frenzy' }
  | { what: 'package' }
  | { what: 'place'; role?: PlaceRole };

/** Each lot kind's size when placed (about Low Key's), m. */
export const LOT_SIZES: Readonly<Record<LotKind, { w: number; d: number; h: number; wall: number; roof: number; sign?: string }>> = {
  house: { w: 10, d: 11, h: 3.4, wall: 0, roof: 1 },
  trailer: { w: 5, d: 14, h: 2.8, wall: 9, roof: 0 },
  shop: { w: 14, d: 12, h: 4.6, wall: 1, roof: 0 },
  motel: { w: 34, d: 11, h: 6.6, wall: 5, roof: 4 },
  boathouse: { w: 22, d: 12, h: 5.5, wall: 9, roof: 3 },
  lighthouse: { w: 6, d: 6, h: 22, wall: 9, roof: 1 },
  police: { w: 16, d: 12, h: 5.2, wall: 9, roof: 6, sign: 'POLICE' },
  fire: { w: 13, d: 11, h: 4.5, wall: 5, roof: 2 },
  hospital: { w: 17, d: 12, h: 6.2, wall: 9, roof: 4, sign: 'HOSPITAL' },
  building: { w: 18, d: 16, h: 9, wall: 0, roof: 0 },
};
export const LOT_KINDS: readonly LotKind[] = ['house', 'shop', 'trailer', 'motel', 'boathouse', 'lighthouse', 'police', 'fire', 'hospital', 'building'];
/** The content's roles: one place of each. */
export const PLACE_ROLES: readonly PlaceRole[] = ['safehouse', 'yard', 'exports'];
const ROLE_PLACE: Readonly<Record<PlaceRole, Partial<ContentPlace> & { id: string }>> = {
  safehouse: { id: 'safehouse', snap: 'pavement' },
  yard: { id: 'yard', snap: 'kerb' },
  exports: { id: 'docks', heading: 0, bay: [3.6, 4.6] },
};

/**
 * Put something new at p, facing `heading`; the list and index it went in
 * (or why it can't). A role's place that's there already moves instead.
 */
export function place(map: MapFile, what: Placeable, p: Point, heading = 0): { map: MapFile; sel: GraphSel } | { error: string } {
  const [x, z] = pt(p);
  const h = rad(heading);
  const add = <T extends XZ>(list: ItemList, item: T, cap: number): { map: MapFile; sel: GraphSel } | { error: string } => {
    const items = itemsOf(map, list);
    if (items.length >= cap) return { error: `${cap} IS THE MOST` };
    return { map: withItems(map, list, [...items, item]), sel: { kind: 'item', list, i: items.length } };
  };
  const seed = rad(((x * 12.9898 + z * 78.233) % 1 + 1) % 1);
  switch (what.what) {
    case 'lot': {
      const s = LOT_SIZES[what.kind];
      const lot: MapLot = { id: freshId('L', map.lots.map((l) => l.id)), kind: what.kind, x, z, rot: h, w: s.w, d: s.d, h: s.h, wall: s.wall, roof: s.roof, seed };
      if (s.sign) lot.sign = s.sign;
      return add('lots', lot, MAP_LIMITS.lots);
    }
    case 'pad':
      return add('pads', { x, z, rot: h, w: 20, d: 14, bays: true } satisfies MapPad, MAP_LIMITS.pads);
    case 'pier':
      return add('piers', { id: freshId('pier', map.piers.map((q) => q.id)), x, z, rot: h, length: 20, width: 2.2, lamp: true } satisfies MapPier, MAP_LIMITS.pads);
    case 'boat':
      return add('boats', { x, z, rot: h, length: 7, paint: 0 } satisfies MapBoat, MAP_LIMITS.pads);
    case 'parking':
      return add('parking', { x, z, heading: h } satisfies MapSpot, MAP_LIMITS.pads);
    case 'prop':
      return add('props', { kind: what.kind, x, z, heading: h, scale: 1 } satisfies MapProp, MAP_LIMITS.props);
    case 'fountain':
      return add('fountains', { x, z } satisfies MapFountain, MAP_LIMITS.fountains);
    case 'sprinkler':
      return add('sprinklers', { x, z, heading: h } satisfies MapSpot, MAP_LIMITS.sprinklers);
    case 'payphone':
      return add('payphones', { id: freshId('phone-', contentIds(map)), x, z, snap: 'pavement' } satisfies ContentSpot, 32);
    case 'frenzy':
      return add('frenzies', { id: freshId('fz-', contentIds(map)), x, z, snap: 'pavement', goal: 'knockdown', ...FRENZY_DEFAULTS.knockdown } satisfies ContentFrenzy, 64);
    case 'package':
      return add('packages', { x, z } satisfies ContentPackage, 200);
    case 'place': {
      const role = what.role;
      if (role) {
        const i = map.content.places.findIndex((q) => q.role === role);
        if (i >= 0) {
          if (map.content.places[i].at !== undefined) return { error: `THE ${role.toUpperCase()} STANDS BY ANOTHER PLACE` };
          return { map: moveItem(map, 'places', i, p), sel: { kind: 'item', list: 'places', i } };
        }
        const base = ROLE_PLACE[role];
        const id = contentIds(map).includes(base.id) ? freshId(`${base.id}-`, contentIds(map)) : base.id;
        const placeE: ContentPlace = { ...base, id, x, z, role } as ContentPlace;
        if (placeE.heading !== undefined) placeE.heading = h;
        return add('places', placeE, 64);
      }
      return add('places', { id: freshId('place-', contentIds(map)), x, z } satisfies ContentPlace, 64);
    }
  }
}

/** Every id in the content (they share one namespace). */
export function contentIds(map: MapFile): string[] {
  const c = map.content;
  return [...c.places, ...c.payphones, ...c.frenzies, ...c.races, ...c.gangs, ...c.jobs].map((x) => x.id);
}

// --- The spawn and the stations ---

export function placeSpot(map: MapFile, which: PlaceKey): MapSpot | undefined {
  return map.places[which];
}

export function movePlace(map: MapFile, which: PlaceKey, p: Point): MapFile {
  const s = map.places[which];
  if (!s) return map;
  const [x, z] = pt(p);
  const dx = x - s.x;
  const dz = z - s.z;
  if (dx === 0 && dz === 0) return map;
  const shift = <T extends XZ>(q: T): T => ({ ...q, x: cm(q.x + dx), z: cm(q.z + dz) });
  const places: MapPlaces = { ...map.places };
  if (which === 'spawn') places.spawn = { ...s, x, z };
  else if (which === 'police' && map.places.police) places.police = { ...shift(map.places.police), bays: map.places.police.bays.map(shift) };
  else if (which === 'fire' && map.places.fire) {
    const f = map.places.fire;
    places.fire = { ...shift(f), bays: f.bays.map(shift), frontX: cm(f.frontX + dx), frontZ: cm(f.frontZ + dz) };
  } else if (which === 'hospital' && map.places.hospital) {
    const hsp = map.places.hospital;
    places.hospital = { ...shift(hsp), bays: hsp.bays.map(shift), bayX: cm(hsp.bayX + dx), bayZ: cm(hsp.bayZ + dz) };
  }
  return { ...map, places };
}

/** Turn the spawn, or a station with its bays round it. */
export function turnPlace(map: MapFile, which: PlaceKey, delta: number): MapFile {
  const s = map.places[which];
  if (!s || delta === 0) return map;
  const c = Math.cos(delta);
  const sn = Math.sin(delta);
  // Headings face (sin h, cos h): turning by delta turns (x, z) offsets by the same rotation.
  const rot = (x: number, z: number): [number, number] => {
    const ox = x - s.x;
    const oz = z - s.z;
    return [cm(s.x + ox * c + oz * sn), cm(s.z - ox * sn + oz * c)];
  };
  const spin = <T extends MapSpot>(q: T): T => {
    const [x, z] = rot(q.x, q.z);
    return { ...q, x, z, heading: rad(wrap(q.heading + delta)) };
  };
  const places: MapPlaces = { ...map.places };
  if (which === 'spawn') places.spawn = { ...s, heading: rad(wrap(s.heading + delta)) };
  else if (which === 'police' && map.places.police) places.police = { ...spin(map.places.police), bays: map.places.police.bays.map(spin) };
  else if (which === 'fire' && map.places.fire) {
    const f = map.places.fire;
    const [fx, fz] = rot(f.frontX, f.frontZ);
    places.fire = { ...spin(f), bays: f.bays.map(spin), frontX: fx, frontZ: fz };
  } else if (which === 'hospital' && map.places.hospital) {
    const hsp = map.places.hospital;
    const [bx, bz] = rot(hsp.bayX, hsp.bayZ);
    places.hospital = { ...spin(hsp), bays: hsp.bays.map(spin), bayX: bx, bayZ: bz };
  }
  return { ...map, places };
}

/** A station's place (its building is a lot of its kind). The spawn stays. */
export function deletePlace(map: MapFile, which: PlaceKey): MapFile {
  if (which === 'spawn' || !map.places[which]) return map;
  const places = { ...map.places };
  delete places[which];
  return { ...map, places };
}

// --- Races: checkpoint lists ---

export const RACE_MIN_POINTS = 3;
export const RACE_MAX_POINTS = 40;

export function addRace(map: MapFile, points: readonly Point[], name?: string): { map: MapFile; i: number } | { error: string } {
  if (points.length < RACE_MIN_POINTS) return { error: `A RACE NEEDS ${RACE_MIN_POINTS} POINTS (THE START AND 2 CHECKPOINTS)` };
  if (map.content.races.length >= 32) return { error: '32 RACES IS THE MOST' };
  const id = freshId('race-', contentIds(map));
  const race: ContentRace = { id, name: (name ?? `RACE ${map.content.races.length + 1}`).slice(0, 40), points: points.slice(0, RACE_MAX_POINTS).map(pt) };
  return { map: { ...map, content: { ...map.content, races: [...map.content.races, race] } }, i: map.content.races.length };
}

function withRace(map: MapFile, r: number, f: (race: ContentRace) => ContentRace | null): MapFile {
  const race = map.content.races[r];
  if (!race) return map;
  const next = f(race);
  if (next === race) return map;
  const races = map.content.races.flatMap((x, k) => (k !== r ? [x] : next ? [next] : []));
  return { ...map, content: { ...map.content, races } };
}

export function moveRacePoint(map: MapFile, r: number, i: number, p: Point): MapFile {
  const q = pt(p);
  return withRace(map, r, (race) => (i < 0 || i >= race.points.length || (race.points[i][0] === q[0] && race.points[i][1] === q[1]) ? race : { ...race, points: race.points.map((v, k) => (k === i ? q : v)) }));
}

/** A checkpoint on the leg nearest p (or after the finish, if p is past it); its index. */
export function insertRacePoint(map: MapFile, r: number, p: Point): { map: MapFile; i: number } {
  const race = map.content.races[r];
  if (!race || race.points.length >= RACE_MAX_POINTS) return { map, i: -1 };
  const pts = race.points;
  let j = nearestPiece(pts, p, false) + 1;
  // Nearer the finish than any leg's middle: a new finish.
  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  if (j === pts.length - 1 && nearestOnSegment(prev[0], prev[1], last[0], last[1], p.x, p.z).t >= 1) j = pts.length;
  const points = [...pts];
  points.splice(j, 0, pt(p));
  return { map: withRace(map, r, (x) => ({ ...x, points })), i: j };
}

/** A checkpoint at p, the `j`-th. */
export function insertRacePointAt(map: MapFile, r: number, j: number, p: Point): MapFile {
  return withRace(map, r, (race) => {
    if (j < 0 || j > race.points.length || race.points.length >= RACE_MAX_POINTS) return race;
    const points = [...race.points];
    points.splice(j, 0, pt(p));
    return { ...race, points };
  });
}

export function deleteRacePoint(map: MapFile, r: number, i: number): MapFile {
  return withRace(map, r, (race) => (race.points.length <= RACE_MIN_POINTS || i < 0 || i >= race.points.length ? race : { ...race, points: race.points.filter((_, k) => k !== i) }));
}

export function deleteRace(map: MapFile, r: number): MapFile {
  return withRace(map, r, () => null);
}

export function setRace(map: MapFile, r: number, patch: { name?: string; par?: number | null }): MapFile {
  return withRace(map, r, (race) => {
    const next = { ...race };
    if (patch.name !== undefined) next.name = patch.name.trim().slice(0, 40) || race.name;
    if (patch.par !== undefined) {
      if (patch.par && patch.par > 0) next.par = cm(patch.par);
      else delete next.par;
    }
    return JSON.stringify(next) === JSON.stringify(race) ? race : next;
  });
}

/** Run a race the other way round. */
export function reverseRace(map: MapFile, r: number): MapFile {
  return withRace(map, r, (race) => ({ ...race, points: [...race.points].reverse() }));
}

// --- Deleting the selection ---

/** Delete what's selected: the map after, or why not. */
export function deleteSelection(map: MapFile, sel: GraphSel): MapFile | { error: string } {
  switch (sel.kind) {
    case 'node':
      return deleteNode(map, sel.id);
    case 'edge':
      return deleteEdge(map, sel.id);
    case 'via':
      return deleteVia(map, sel.edge, sel.i);
    case 'shape':
      return deleteShape(map, sel.of, sel.id);
    case 'vertex': {
      const s = shapeById(map, sel.of, sel.id);
      if (s && s.poly.length <= 3) return { error: 'A SHAPE KEEPS 3 CORNERS: DELETE THE SHAPE' };
      return deleteVertex(map, sel.of, sel.id, sel.i);
    }
    case 'item':
      return deleteItem(map, sel.list, sel.i);
    case 'place':
      if (sel.which === 'spawn') return { error: 'THE MAP NEEDS ITS SPAWN: MOVE IT INSTEAD' };
      return deletePlace(map, sel.which);
    case 'race':
      return deleteRace(map, sel.i);
    case 'racePoint': {
      const race = map.content.races[sel.race];
      if (race && race.points.length <= RACE_MIN_POINTS) return { error: `A RACE KEEPS ${RACE_MIN_POINTS} POINTS: DELETE THE RACE` };
      return deleteRacePoint(map, sel.race, sel.i);
    }
  }
}

/** Is the selection still on the map (after an undo, say)? */
export function selectionExists(map: MapFile, sel: GraphSel): boolean {
  switch (sel.kind) {
    case 'node':
      return !!nodeById(map, sel.id);
    case 'edge':
      return !!edgeById(map, sel.id);
    case 'via':
      return (edgeById(map, sel.edge)?.via?.length ?? 0) > sel.i;
    case 'shape':
      return !!shapeById(map, sel.of, sel.id);
    case 'vertex':
      return (shapeById(map, sel.of, sel.id)?.poly.length ?? 0) > sel.i;
    case 'item':
      return itemsOf(map, sel.list).length > sel.i;
    case 'place':
      return !!map.places[sel.which];
    case 'race':
      return map.content.races.length > sel.i;
    case 'racePoint':
      return (map.content.races[sel.race]?.points.length ?? 0) > sel.i;
  }
}

/** Where the selection is (to centre the view on it). */
export function selectionPoint(map: MapFile, sel: GraphSel): Point | null {
  switch (sel.kind) {
    case 'node': {
      const n = nodeById(map, sel.id);
      return n ? { x: n.x, z: n.z } : null;
    }
    case 'edge': {
      const e = edgeById(map, sel.id);
      const c = e && controlPoints(map, e);
      if (!c) return null;
      const m = c[Math.floor(c.length / 2)];
      const m2 = c[Math.floor((c.length - 1) / 2)];
      return { x: (m[0] + m2[0]) / 2, z: (m[1] + m2[1]) / 2 };
    }
    case 'via': {
      const v = edgeById(map, sel.edge)?.via?.[sel.i];
      return v ? { x: v[0], z: v[1] } : null;
    }
    case 'shape': {
      const s = shapeById(map, sel.of, sel.id);
      if (!s) return null;
      let x = 0;
      let z = 0;
      for (const [px, pz] of s.poly) {
        x += px;
        z += pz;
      }
      return { x: x / s.poly.length, z: z / s.poly.length };
    }
    case 'vertex': {
      const v = shapeById(map, sel.of, sel.id)?.poly[sel.i];
      return v ? { x: v[0], z: v[1] } : null;
    }
    case 'item': {
      const it = itemAt(map, sel.list, sel.i);
      return it ? { x: it.x, z: it.z } : null;
    }
    case 'place': {
      const s = map.places[sel.which];
      return s ? { x: s.x, z: s.z } : null;
    }
    case 'race': {
      const p = map.content.races[sel.i]?.points[0];
      return p ? { x: p[0], z: p[1] } : null;
    }
    case 'racePoint': {
      const p = map.content.races[sel.race]?.points[sel.i];
      return p ? { x: p[0], z: p[1] } : null;
    }
  }
}

/** Move the selection to p (a drag's drop). */
export function moveSelection(map: MapFile, sel: GraphSel, p: Point): MapFile {
  switch (sel.kind) {
    case 'node':
      return moveNode(map, sel.id, p);
    case 'via':
      return moveVia(map, sel.edge, sel.i, p);
    case 'vertex':
      return moveVertex(map, sel.of, sel.id, sel.i, p);
    case 'item':
      return moveItem(map, sel.list, sel.i, p);
    case 'place':
      return movePlace(map, sel.which, p);
    case 'racePoint':
      return moveRacePoint(map, sel.race, sel.i, p);
    default:
      return map;
  }
}

/** Turn the selection by `delta` rad (R / Shift+R). */
export function turnSelection(map: MapFile, sel: GraphSel, delta: number): MapFile {
  if (sel.kind === 'item') return turnItem(map, sel.list, sel.i, delta);
  if (sel.kind === 'place') return turnPlace(map, sel.which, delta);
  return map;
}

export function canTurn(map: MapFile, sel: GraphSel | null): boolean {
  if (!sel) return false;
  if (sel.kind === 'place') return true;
  if (sel.kind !== 'item') return false;
  if (turnKey(sel.list)) return true;
  return sel.list === 'places' && (itemAt(map, 'places', sel.i) as ContentPlace | undefined)?.heading !== undefined;
}

// --- Fills: scatter props over a shape ---

/** A cheap hash to 0..1 (fills are the same for the same map and shape). */
function hash01(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function insidePoly(poly: readonly Pt[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Fill a shape with props of a kind, `spacing` m apart (jittered), kept
 * `clear(x, z)` (off the roads, out of the water and the lots: the caller
 * says); the map after and how many went in.
 */
export function fillProps(map: MapFile, poly: readonly Pt[], kind: StreetPropKind, spacing: number, clear: (x: number, z: number) => boolean): { map: MapFile; added: number } {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of poly) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const step = Math.max(2, spacing);
  const room = MAP_LIMITS.props - map.props.length;
  const added: MapProp[] = [];
  for (let gz = Math.floor(minZ / step); gz * step <= maxZ && added.length < room; gz++) {
    for (let gx = Math.floor(minX / step); gx * step <= maxX && added.length < room; gx++) {
      const x = (gx + 0.15 + hash01(gx, gz, map.seed) * 0.7) * step;
      const z = (gz + 0.15 + hash01(gz, gx, map.seed + 7) * 0.7) * step;
      if (!insidePoly(poly, x, z) || !clear(x, z)) continue;
      added.push({ kind, x: cm(x), z: cm(z), heading: rad(hash01(gx, gz, 3) * Math.PI * 2 - Math.PI), scale: rad(0.85 + hash01(gx, gz, 5) * 0.3) });
    }
  }
  return { map: added.length ? { ...map, props: [...map.props, ...added] } : map, added: added.length };
}

/** Take the props (of a kind, or all) out of a shape; how many went. */
export function clearProps(map: MapFile, poly: readonly Pt[], kind?: StreetPropKind): { map: MapFile; removed: number } {
  const props = map.props.filter((p) => (kind && p.kind !== kind) || !insidePoly(poly, p.x, p.z));
  const removed = map.props.length - props.length;
  return { map: removed ? { ...map, props } : map, removed };
}
