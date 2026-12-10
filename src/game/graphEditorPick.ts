/**
 * The graph map editor's geometry (docs/systems/map-editor.md): edge curves
 * as the game builds them (roadGraph.ts sampleCurve), what ground a point
 * is on, a spatial index of the roads for distance questions, footprints,
 * and hit-testing: what's under the pointer, top first. Pure.
 */
import type { MapEdge, MapFile, Pt, SurfaceKind } from '../world/mapFile';
import { sampleCurve } from '../world/roadGraph';
import { controlPoints, insidePoly, nearestOnSegment, nodeById, shapeById, type GraphSel, type ItemList, type PlaceKey, type ShapeOf } from './graphEditor';
import type { Point } from './mapView';

/** A pick reaches this far from what it's on, px. */
export const HIT_PX = 9;
/** Props (as dots) draw and pick from this zoom in, px per m. */
export const PROPS_FROM_SCALE = 1.2;
/** Curves are sampled this often for drawing and picking, m (as the road graph does). */
export const CURVE_STEP = 2;

/** Each edge's centreline samples [x0, z0, x1, z1, …], kept while the edge and its junctions don't change. */
export class CurveCache {
  private readonly cache = new WeakMap<MapEdge, { key: string; pts: number[] }>();

  get(map: MapFile, e: MapEdge): number[] {
    const ctrl = controlPoints(map, e);
    if (!ctrl) return [];
    const key = `${ctrl[0][0]},${ctrl[0][1]},${ctrl[ctrl.length - 1][0]},${ctrl[ctrl.length - 1][1]}`;
    const hit = this.cache.get(e);
    if (hit && hit.key === key) return hit.pts;
    const pts = sampleCurve(
      ctrl.map(([x, z]) => ({ x, z })),
      CURVE_STEP,
    );
    this.cache.set(e, { key, pts });
    return pts;
  }
}

/** What's at (x, z): the last shape painted over it, or the sea. */
export function groundAt(map: MapFile, x: number, z: number): SurfaceKind | 'sea' {
  for (let i = map.surfaces.length - 1; i >= 0; i--) {
    const s = map.surfaces[i];
    if (insidePoly(s.poly, x, z)) return s.kind;
  }
  return 'sea';
}

export const isWet = (g: SurfaceKind | 'sea'): boolean => g === 'water' || g === 'sea';

/** A road's segments in a grid, for "how far is the nearest road" (the checks, fills). */
export class RoadIndex {
  private readonly cells = new Map<number, number[]>();
  /** Per segment: edge index, x0, z0, x1, z1. */
  private readonly segs: number[] = [];
  private static readonly CELL = 32;

  constructor(
    readonly map: MapFile,
    curves: CurveCache,
    /** Which edges count (the drivable ones for content, every one for fills). */
    keep: (e: MapEdge) => boolean = () => true,
  ) {
    map.roads.edges.forEach((e, ei) => {
      if (!keep(e)) return;
      const p = curves.get(map, e);
      for (let i = 0; i + 3 < p.length; i += 2) {
        const s = this.segs.length / 5;
        this.segs.push(ei, p[i], p[i + 1], p[i + 2], p[i + 3]);
        const C = RoadIndex.CELL;
        const pad = e.width / 2;
        for (let cx = Math.floor((Math.min(p[i], p[i + 2]) - pad) / C); cx <= Math.floor((Math.max(p[i], p[i + 2]) + pad) / C); cx++) {
          for (let cz = Math.floor((Math.min(p[i + 1], p[i + 3]) - pad) / C); cz <= Math.floor((Math.max(p[i + 1], p[i + 3]) + pad) / C); cz++) {
            const k = key(cx, cz);
            let l = this.cells.get(k);
            if (!l) this.cells.set(k, (l = []));
            l.push(s);
          }
        }
      }
    });
  }

  /** The nearest centreline within `max` m: its edge index, the point, how far; null if none. */
  nearest(x: number, z: number, max: number): { edge: number; x: number; z: number; d: number } | null {
    const C = RoadIndex.CELL;
    let best: { edge: number; x: number; z: number; d: number } | null = null;
    const seen = new Set<number>();
    for (let cx = Math.floor((x - max) / C); cx <= Math.floor((x + max) / C); cx++) {
      for (let cz = Math.floor((z - max) / C); cz <= Math.floor((z + max) / C); cz++) {
        for (const s of this.cells.get(key(cx, cz)) ?? []) {
          if (seen.has(s)) continue;
          seen.add(s);
          const o = s * 5;
          const q = nearestOnSegment(this.segs[o + 1], this.segs[o + 2], this.segs[o + 3], this.segs[o + 4], x, z);
          if (q.d <= max && (!best || q.d < best.d)) best = { edge: this.segs[o], x: q.x, z: q.z, d: q.d };
        }
      }
    }
    return best;
  }

  /** On a road's surface (within its half width, plus `pad`)? */
  onRoad(x: number, z: number, pad = 0): boolean {
    const n = this.nearest(x, z, 24 + pad);
    return !!n && n.d <= this.map.roads.edges[n.edge].width / 2 + pad;
  }
}

const key = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);

/** A rectangle's corners: centred on (x, z), `w` across and `d` along its facing (sin rot, cos rot). */
export function rectCorners(x: number, z: number, rot: number, w: number, d: number): Pt[] {
  const fx = Math.sin(rot);
  const fz = Math.cos(rot);
  // Across: the facing turned a quarter (right of it).
  const rx = fz;
  const rz = -fx;
  const out: Pt[] = [];
  for (const [a, b] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    out.push([x + (rx * w * a) / 2 + (fx * d * b) / 2, z + (rz * w * a) / 2 + (fz * d * b) / 2]);
  }
  return out;
}

/** Is p inside a rectangle (as rectCorners), grown by `pad`? */
export function inRect(x: number, z: number, rot: number, w: number, d: number, p: Point, pad = 0): boolean {
  const ox = p.x - x;
  const oz = p.z - z;
  const along = ox * Math.sin(rot) + oz * Math.cos(rot);
  const across = ox * Math.cos(rot) - oz * Math.sin(rot);
  return Math.abs(across) <= w / 2 + pad && Math.abs(along) <= d / 2 + pad;
}

/** A pier's deck: from where it leaves the shore, out along its heading. */
export const pierRect = (p: { x: number; z: number; rot: number; length: number; width: number }) => ({
  x: p.x + (Math.sin(p.rot) * p.length) / 2,
  z: p.z + (Math.cos(p.rot) * p.length) / 2,
  rot: p.rot,
  w: p.width,
  d: p.length,
});

/** Distance from p to a polyline's nearest piece. */
function polyDist(pts: ArrayLike<number>, p: Point): number {
  let best = Infinity;
  for (let i = 0; i + 3 < pts.length; i += 2) best = Math.min(best, nearestOnSegment(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], p.x, p.z).d);
  return best;
}

/** The handles a selection shows (an edge's curve handles, a shape's corners, a race's points), as picks. */
export function handlesOf(map: MapFile, sel: GraphSel | null): Array<{ sel: GraphSel; x: number; z: number }> {
  if (!sel) return [];
  const out: Array<{ sel: GraphSel; x: number; z: number }> = [];
  const edgeId = sel.kind === 'edge' ? sel.id : sel.kind === 'via' ? sel.edge : null;
  if (edgeId) {
    const e = map.roads.edges.find((x) => x.id === edgeId);
    e?.via?.forEach(([x, z], i) => out.push({ sel: { kind: 'via', edge: edgeId, i }, x, z }));
  }
  if (sel.kind === 'shape' || sel.kind === 'vertex') {
    shapeById(map, sel.of, sel.id)?.poly.forEach(([x, z], i) => out.push({ sel: { kind: 'vertex', of: sel.of, id: sel.id, i }, x, z }));
  }
  return out;
}

/**
 * Everything under p, top first: the selection's handles, race points, the
 * content's points, the spawn and stations, junctions, small things
 * (parking, props, boats, slips, park water), roads, footprints (lots, pads, piers),
 * then shapes (the last painted first) and areas (by their outline).
 */
export function picksAt(map: MapFile, p: Point, scale: number, sel: GraphSel | null, curves: CurveCache): GraphSel[] {
  const reach = HIT_PX / scale;
  const out: GraphSel[] = [];
  const near = (x: number, z: number, r = reach) => Math.hypot(x - p.x, z - p.z) <= r;
  for (const h of handlesOf(map, sel)) if (near(h.x, h.z)) out.push(h.sel);
  const c = map.content;
  c.races.forEach((r, ri) => r.points.forEach(([x, z], i) => near(x, z) && out.push({ kind: 'racePoint', race: ri, i })));
  for (const list of ['payphones', 'frenzies', 'places', 'packages'] as const) {
    c[list].forEach((it, i) => {
      if (list === 'places' && (it as { at?: string }).at !== undefined) return;
      if (near(it.x, it.z)) out.push({ kind: 'item', list, i });
    });
  }
  for (const which of ['spawn', 'police', 'fire', 'hospital'] as PlaceKey[]) {
    const s = map.places[which];
    if (s && near(s.x, s.z, reach * 1.2)) out.push({ kind: 'place', which });
  }
  for (const n of map.roads.nodes) if (near(n.x, n.z)) out.push({ kind: 'node', id: n.id });
  const small = (list: ItemList, items: ReadonlyArray<{ x: number; z: number }>, r: number) =>
    items.forEach((it, i) => {
      if (near(it.x, it.z, Math.max(reach, r))) out.push({ kind: 'item', list, i });
    });
  small('parking', map.parking, 2.4);
  small('slips', map.slips, 2);
  small('fountains', map.fountains, 4.4);
  small('sprinklers', map.sprinklers, 1);
  map.boats.forEach((b, i) => inRect(b.x, b.z, b.rot, b.length * 0.4, b.length, p, reach) && out.push({ kind: 'item', list: 'boats', i }));
  if (scale >= PROPS_FROM_SCALE) small('props', map.props, 0.8);
  // Roads: within the half width (or the reach, on a thin one at a far zoom).
  const roads: Array<{ id: string; d: number }> = [];
  for (const e of map.roads.edges) {
    const d = polyDist(curves.get(map, e), p);
    if (d <= Math.max(e.width / 2, reach)) roads.push({ id: e.id, d });
  }
  roads.sort((a, b) => a.d - b.d);
  for (const r of roads) out.push({ kind: 'edge', id: r.id });
  map.lots.forEach((l, i) => inRect(l.x, l.z, l.rot, l.w, l.d, p) && out.push({ kind: 'item', list: 'lots', i }));
  map.piers.forEach((q, i) => {
    const r = pierRect(q);
    if (inRect(r.x, r.z, r.rot, r.w, r.d, p, reach / 2)) out.push({ kind: 'item', list: 'piers', i });
  });
  map.pads.forEach((q, i) => inRect(q.x, q.z, q.rot, q.w, q.d, p) && out.push({ kind: 'item', list: 'pads', i }));
  for (let i = map.surfaces.length - 1; i >= 0; i--) {
    const s = map.surfaces[i];
    if (insidePoly(s.poly, p.x, p.z)) out.push({ kind: 'shape', of: 'surface', id: s.id });
  }
  for (const a of map.areas) {
    const ring = [...a.poly.flat(), a.poly[0][0], a.poly[0][1]];
    if (polyDist(ring, p) <= reach) out.push({ kind: 'shape', of: 'area', id: a.id });
  }
  return out;
}

/** The next pick in a stack after `current` (clicking again in one place steps through what's there). */
export function nextPick(stack: readonly GraphSel[], current: GraphSel | null): GraphSel | null {
  if (!stack.length) return null;
  const i = current ? stack.findIndex((s) => JSON.stringify(s) === JSON.stringify(current)) : -1;
  return stack[(i + 1) % stack.length];
}

/** The nearest point on a road to p within `max` m: the road and the point (for putting a junction on it). */
export function roadPointAt(map: MapFile, p: Point, max: number, curves: CurveCache): { edge: string; x: number; z: number } | null {
  let best: { edge: string; x: number; z: number; d: number } | null = null;
  for (const e of map.roads.edges) {
    const pts = curves.get(map, e);
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const q = nearestOnSegment(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], p.x, p.z);
      if (q.d <= Math.max(max, e.width / 2) && (!best || q.d < best.d)) best = { edge: e.id, x: q.x, z: q.z, d: q.d };
    }
  }
  return best && { edge: best.edge, x: best.x, z: best.z };
}

/** The junction within `max` m of p (not `except`), nearest first. */
export function nodeNear(map: MapFile, p: Point, max: number, except?: string): string | null {
  let best: string | null = null;
  let bestD = max;
  for (const n of map.roads.nodes) {
    if (n.id === except) continue;
    const d = Math.hypot(n.x - p.x, n.z - p.z);
    if (d <= bestD) {
      bestD = d;
      best = n.id;
    }
  }
  return best;
}

/** Where the selection's shape's outline sits (for an area: its label). */
export function shapeCentre(map: MapFile, of: ShapeOf, id: string): Point | null {
  const s = shapeById(map, of, id);
  if (!s) return null;
  let x = 0;
  let z = 0;
  for (const [px, pz] of s.poly) {
    x += px;
    z += pz;
  }
  return { x: x / s.poly.length, z: z / s.poly.length };
}

/** A node's position, if it's there. */
export function nodePoint(map: MapFile, id: string): Point | null {
  const n = nodeById(map, id);
  return n ? { x: n.x, z: n.z } : null;
}

/** A "+" handle: dragging it adds a curve handle, a corner or a checkpoint there (the `j`-th). */
export interface Ghost {
  x: number;
  z: number;
  what: 'via' | 'vertex' | 'racePoint';
  j: number;
}

/** The "+" handles a selection shows: one on each piece of an edge's curve, each side of a shape, each leg of a race. */
export function ghostsOf(map: MapFile, sel: GraphSel | null, curves: CurveCache): Ghost[] {
  if (!sel) return [];
  const out: Ghost[] = [];
  const edgeId = sel.kind === 'edge' ? sel.id : sel.kind === 'via' ? sel.edge : null;
  const e = edgeId ? map.roads.edges.find((x) => x.id === edgeId) : undefined;
  const ctrl = e && controlPoints(map, e);
  if (e && ctrl) {
    const pts = curves.get(map, e);
    for (let j = 0; j + 1 < ctrl.length; j++) {
      const mx = (ctrl[j][0] + ctrl[j + 1][0]) / 2;
      const mz = (ctrl[j][1] + ctrl[j + 1][1]) / 2;
      // On the curve itself, nearest the piece's middle.
      let best = { x: mx, z: mz, d: Infinity };
      for (let i = 0; i + 1 < pts.length; i += 2) {
        const d = Math.hypot(pts[i] - mx, pts[i + 1] - mz);
        if (d < best.d) best = { x: pts[i], z: pts[i + 1], d };
      }
      out.push({ x: best.x, z: best.z, what: 'via', j });
    }
  }
  if (sel.kind === 'shape' || sel.kind === 'vertex') {
    const poly = shapeById(map, sel.of, sel.id)?.poly ?? [];
    for (let j = 0; j < poly.length; j++) {
      const a = poly[j];
      const b = poly[(j + 1) % poly.length];
      out.push({ x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, what: 'vertex', j: j + 1 });
    }
  }
  const race = sel.kind === 'race' ? sel.i : sel.kind === 'racePoint' ? sel.race : -1;
  const pts = map.content.races[race]?.points ?? [];
  for (let j = 0; j + 1 < pts.length; j++) out.push({ x: (pts[j][0] + pts[j + 1][0]) / 2, z: (pts[j][1] + pts[j + 1][1]) / 2, what: 'racePoint', j: j + 1 });
  return out;
}

/** The "+" handle under p, if any. */
export function ghostAt(ghosts: readonly Ghost[], p: Point, scale: number): Ghost | null {
  const reach = HIT_PX / scale;
  let best: Ghost | null = null;
  let bestD = reach;
  for (const g of ghosts) {
    const d = Math.hypot(g.x - p.x, g.z - p.z);
    if (d <= bestD) {
      bestD = d;
      best = g;
    }
  }
  return best;
}
