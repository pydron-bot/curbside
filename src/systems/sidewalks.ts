/**
 * Low Key's sidewalks as walks for the crowd (systems/crowd.ts): a polyline
 * down each side of every road (not the causeways), from junction to
 * junction. A walker follows one to its end, then picks another that ends
 * at the same junction and steps across to it (over the road, at the
 * junction, like a crossing). Pure; the grid city's walkers go round blocks.
 */
import type { RoadGraph } from '../world/roadGraph';

export interface Walk {
  /** Points along the sidewalk, from the junction at `a` to the one at `b`. */
  xs: Float32Array;
  zs: Float32Array;
  a: number;
  b: number;
}

export interface Walks {
  walks: Walk[];
  /** For each graph node, the walks with an end there (end 0 = their first point, 1 = their last). */
  ends: Array<Array<{ walk: number; end: 0 | 1 }>>;
}

/** A walker's place on the walks: which walk, the point it's making for, which way along. */
export interface WalkPlace {
  walk: number;
  i: number;
  dir: 1 | -1;
}

/** Spacing of the points along a walk, m. */
const STEP = 6;

/**
 * Walks down both sides of every road but the causeways, `inset` m out from
 * the road's edge (the sidewalk's middle), clear of the junction discs, less
 * any points `blocked` says no to (the sea, buildings).
 */
export function buildWalks(g: RoadGraph, inset: number, blocked: (x: number, z: number) => boolean = () => false): Walks {
  const walks: Walk[] = [];
  const ends: Walks['ends'] = g.nodes.map(() => []);
  const P = { x: 0, z: 0, tx: 0, tz: 1 };
  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    if (E.kind === 'causeway') continue;
    const s0 = Math.min(E.length / 2, g.nodes[E.a].radius + 1);
    const s1 = Math.max(E.length / 2, E.length - g.nodes[E.b].radius - 1);
    const n = Math.max(2, Math.ceil((s1 - s0) / STEP) + 1);
    for (const side of [1, -1]) {
      const xs: number[] = [];
      const zs: number[] = [];
      const off = (E.width / 2 + inset) * side;
      for (let k = 0; k < n; k++) {
        g.centre(e, s0 + ((s1 - s0) * k) / (n - 1), P);
        // + to the right of a→b: (−tz, tx).
        const x = P.x - P.tz * off;
        const z = P.z + P.tx * off;
        if (blocked(x, z)) continue;
        xs.push(x);
        zs.push(z);
      }
      if (xs.length < 2) continue;
      const w = walks.length;
      walks.push({ xs: Float32Array.from(xs), zs: Float32Array.from(zs), a: E.a, b: E.b });
      ends[E.a].push({ walk: w, end: 0 });
      ends[E.b].push({ walk: w, end: 1 });
    }
  }
  return { walks, ends };
}

/** The point a walker at `p` is making for. */
export function walkTarget(w: Walks, p: WalkPlace, out: { x: number; z: number }): { x: number; z: number } {
  const k = w.walks[p.walk];
  out.x = k.xs[p.i];
  out.z = k.zs[p.i];
  return out;
}

/**
 * Arrived at its point: on to the next, or at a walk's end, onto another
 * walk ending at the same junction (another way, mostly; back the way it
 * came only at a dead end). Returns true when it changes walks (a crossing).
 */
export function advanceWalk(w: Walks, p: WalkPlace, rand: () => number): boolean {
  const k = w.walks[p.walk];
  const next = p.i + p.dir;
  if (next >= 0 && next < k.xs.length) {
    p.i = next;
    return false;
  }
  const node = p.dir > 0 ? k.b : k.a;
  const here = w.ends[node];
  // Any walk at this junction but the one it's on (the same side, back again, only if there's nothing else).
  let pick = -1;
  let seen = 0;
  for (let j = 0; j < here.length; j++) {
    if (here[j].walk === p.walk) continue;
    seen++;
    if (rand() * seen < 1) pick = j;
  }
  if (pick < 0) {
    p.dir = p.dir > 0 ? -1 : 1;
    p.i = Math.max(0, Math.min(k.xs.length - 1, p.i + p.dir));
    return false;
  }
  const to = here[pick];
  p.walk = to.walk;
  p.dir = to.end === 0 ? 1 : -1;
  p.i = to.end === 0 ? 0 : w.walks[to.walk].xs.length - 1;
  return true;
}

/** The nearest walk point to (x, z) within `reach` m, as a place walking either way (rand picks), or null. */
export function nearestWalk(w: Walks, x: number, z: number, reach: number, rand: () => number, out: WalkPlace): WalkPlace | null {
  let best = reach * reach;
  let found = false;
  for (let j = 0; j < w.walks.length; j++) {
    const k = w.walks[j];
    for (let i = 0; i < k.xs.length; i++) {
      const dx = k.xs[i] - x;
      const dz = k.zs[i] - z;
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        out.walk = j;
        out.i = i;
        found = true;
      }
    }
  }
  if (!found) return null;
  out.dir = rand() < 0.5 ? 1 : -1;
  return out;
}

/** Walk `p` the way along its walk nearer `heading` (the game's: (sin h, cos h)). */
export function faceAlong(w: Walks, p: WalkPlace, heading: number): void {
  const k = w.walks[p.walk];
  const i0 = Math.max(0, p.i - 1);
  const i1 = Math.min(k.xs.length - 1, p.i + 1);
  const along = (k.xs[i1] - k.xs[i0]) * Math.sin(heading) + (k.zs[i1] - k.zs[i0]) * Math.cos(heading);
  p.dir = along >= 0 ? 1 : -1;
}

/**
 * A runner's way along the walks from (x, z) (a mugger, a shoplifter): the
 * nearest walk point within `reach`, going the way along that leads away
 * from (fromX, fromZ), and the one after if that's behind them (or under their feet). Into
 * `out`; null with no walk in reach.
 */
export function fleeWalk(w: Walks, x: number, z: number, fromX: number, fromZ: number, reach: number, out: WalkPlace): WalkPlace | null {
  if (!nearestWalk(w, x, z, reach, ZERO, out)) return null;
  faceAlong(w, out, Math.atan2(x - fromX, z - fromZ));
  const k = w.walks[out.walk];
  const j = out.i + out.dir;
  if (j >= 0 && j < k.xs.length && (k.xs[out.i] - x) * (k.xs[j] - k.xs[out.i]) + (k.zs[out.i] - z) * (k.zs[j] - k.zs[out.i]) <= 0) out.i = j;
  return out;
}

/** The point someone on `p` at (x, z) makes for, moved on (over the road at a walk's end too: advanceWalk) once within `reach`; into `to`. */
export function walkOnward(w: Walks, p: WalkPlace, x: number, z: number, reach: number, rand: () => number, to: { x: number; z: number }): { x: number; z: number } {
  walkTarget(w, p, to);
  const dx = to.x - x;
  const dz = to.z - z;
  if (dx * dx + dz * dz < reach * reach) {
    advanceWalk(w, p, rand);
    walkTarget(w, p, to);
  }
  return to;
}

const ZERO = (): number => 0;

/**
 * Where pigeons land on the island (systems/pigeons.ts usePigeonSpots): the
 * sidewalk point nearest (x, z) within `reach`, strung out along whichever
 * axis the sidewalk runs nearer. Never the sea: the walks keep off it.
 */
export function walkSpot(w: Walks, x: number, z: number, reach: number): { x: number; z: number; open: boolean; alongX: boolean } | null {
  let best = reach * reach;
  let walk = -1;
  let at = 0;
  for (let j = 0; j < w.walks.length; j++) {
    const k = w.walks[j];
    for (let i = 0; i < k.xs.length; i++) {
      const dx = k.xs[i] - x;
      const dz = k.zs[i] - z;
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        walk = j;
        at = i;
      }
    }
  }
  if (walk < 0) return null;
  const k = w.walks[walk];
  const i0 = at > 0 ? at - 1 : at;
  const i1 = at > 0 ? at : at + 1;
  const alongX = Math.abs(k.xs[i1] - k.xs[i0]) >= Math.abs(k.zs[i1] - k.zs[i0]);
  return { x: k.xs[at], z: k.zs[at], open: false, alongX };
}
