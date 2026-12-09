/**
 * Low Key's sidewalks as walks for the crowd (systems/crowd.ts): a polyline
 * down each side of every road (not the causeways), from junction to
 * junction. A walker follows one to its end, then at the junction's corner
 * goes on round it onto the next road, or over one of the two roads that
 * meet there on its crossing (world/crosswalks.ts), never through the
 * middle (`linkCorners`, `chooseAtEnd`). Pure; the grid city's walkers go
 * round blocks.
 */
import type { RoadGraph } from '../world/roadGraph';
import type { Crosswalks } from '../world/crosswalks';

export interface Walk {
  /** Points along the sidewalk, from the junction at `a` to the one at `b`. */
  xs: Float32Array;
  zs: Float32Array;
  a: number;
  b: number;
  /** The road it runs beside, and which side of it (+1: the right of a→b). */
  edge: number;
  side: 1 | -1;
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
  /** Crossing a road (world/crosswalks.ts) before going on to `i`: the crossing, or -1/undefined; the side (±1) they start from; 1 once over to the median. */
  cross?: number;
  from?: number;
  leg?: number;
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
    if (E.kind === 'causeway' || E.deck) continue;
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
      walks.push({ xs: Float32Array.from(xs), zs: Float32Array.from(zs), a: E.a, b: E.b, edge: e, side: side as 1 | -1 });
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

/**
 * How the walks meet at the junctions' corners. A corner is the pavement
 * between two neighbouring arms of a junction (by angle round it); its two
 * walk ends are the near sidewalks of those arms. From a walk's end a
 * walker can go on round the corner, or over either arm on its crossing to
 * the next corner along. Per walk end (walk * 2 + end): the other end at
 * its corner, and for each crossing (0 its own arm, 1 the corner's other
 * arm) the crossing, the side it starts from, and the two ends at the
 * corner it lands on ([far arm, the crossed arm's other side]); -1 for none.
 * Where going straight between a corner's two ends would cut over the road,
 * both walks are carried on round it first (`roundCorner`: this changes `w`).
 */
export interface CornerLinks {
  round: Int32Array;
  cross: Int32Array;
  from: Int8Array;
  land: Int32Array;
}

/** A walk's end this much further than the disc from its junction is still at its corner, m. */
const CORNER_REACH = 12;

export function linkCorners(w: Walks, g: RoadGraph, xw: Crosswalks): CornerLinks {
  const ends = w.walks.length * 2;
  const L: CornerLinks = {
    round: new Int32Array(ends).fill(-1),
    cross: new Int32Array(ends * 2).fill(-1),
    from: new Int8Array(ends * 2),
    land: new Int32Array(ends * 4).fill(-1),
  };
  const P = { x: 0, z: 0, tx: 0, tz: 1 };
  for (let n = 0; n < g.nodes.length; n++) {
    const N = g.nodes[n];
    const m = N.edges.length;
    if (m === 0) continue;
    // Arms in order of angle round the junction (+90° from an arm, (−dz, dx), turns toward the next).
    const sorted = N.edges
      .map((e) => {
        const E = g.edges[e];
        const d = Math.min(N.radius + 1, E.length / 2);
        g.centre(e, E.a === n ? d : E.length - d, P);
        return { e, angle: Math.atan2(P.z - N.z, P.x - N.x) };
      })
      .sort((p, q) => p.angle - q.angle);
    const arms = sorted.map((a) => a.e);
    // corner[c * 2]: the end on arm c's +90° side; corner[c * 2 + 1]: on arm c+1's −90° side.
    const corner = new Int32Array(m * 2).fill(-1);
    const rel = (walk: Walk, end: number) => (end === 0 ? walk.side : -walk.side);
    for (const { walk, end } of w.ends[n]) {
      const k = w.walks[walk];
      const arm = arms.indexOf(k.edge);
      if (arm < 0 || k.a === k.b) continue;
      // A walk cut short (the sea, a building over it) doesn't reach the corner: it turns back instead.
      const i = end === 0 ? 0 : k.xs.length - 1;
      if (Math.hypot(k.xs[i] - N.x, k.zs[i] - N.z) > N.radius + CORNER_REACH) continue;
      if (rel(k, end) > 0) corner[arm * 2] = walk * 2 + end;
      else corner[((arm - 1 + m) % m) * 2 + 1] = walk * 2 + end;
    }
    if (m > 1) for (let c = 0; c < m; c++) roundCorner(w, g, n, corner[c * 2], corner[c * 2 + 1], sorted[c], sorted[(c + 1) % m]);
    const crossingOn = (e: number) => xw.atLaneEnd[g.edges[e].b === n ? e * 2 : e * 2 + 1];
    // Which side of edge e (its +1: right of a→b) a corner is on, given it's on the arm's +90° (1) or −90° (−1) side.
    const sideOf = (e: number, r: number) => (g.edges[e].a === n ? r : -r);
    for (let c = 0; c < m; c++) {
      const prev = (c - 1 + m) % m;
      const next = (c + 1) % m;
      for (let slot = 0; slot < 2; slot++) {
        const id = corner[c * 2 + slot];
        if (id < 0) continue;
        L.round[id] = corner[c * 2 + 1 - slot];
        const own = arms[slot === 0 ? c : next];
        const other = arms[slot === 0 ? next : c];
        // Over its own arm: to the corner on that arm's other side.
        const x0 = crossingOn(own);
        if (x0 >= 0) {
          L.cross[id * 2] = x0;
          L.from[id * 2] = sideOf(own, slot === 0 ? 1 : -1);
          L.land[id * 4] = slot === 0 ? corner[prev * 2] : corner[next * 2 + 1];
          L.land[id * 4 + 1] = slot === 0 ? corner[prev * 2 + 1] : corner[next * 2];
        }
        // Over the corner's other arm (straight on): to the corner past it.
        const x1 = crossingOn(other);
        if (x1 >= 0) {
          L.cross[id * 2 + 1] = x1;
          L.from[id * 2 + 1] = sideOf(other, slot === 0 ? -1 : 1);
          L.land[id * 4 + 2] = slot === 0 ? corner[next * 2 + 1] : corner[prev * 2];
          L.land[id * 4 + 3] = slot === 0 ? corner[next * 2] : corner[prev * 2 + 1];
        }
      }
    }
  }
  return L;
}

/**
 * Where the straight line between a corner's two walk ends would cut in over
 * the road (the open side of a T on a bending street), both walks are carried
 * on to a point on the pavement round the corner, so walkers go round it.
 */
function roundCorner(w: Walks, g: RoadGraph, n: number, e0: number, e1: number, a0: { e: number; angle: number }, a1: { e: number; angle: number }): void {
  if (e0 < 0 || e1 < 0) return;
  const N = g.nodes[n];
  const k0 = w.walks[e0 >> 1];
  const k1 = w.walks[e1 >> 1];
  const i0 = e0 & 1 ? k0.xs.length - 1 : 0;
  const i1 = e1 & 1 ? k1.xs.length - 1 : 0;
  const x0 = k0.xs[i0], z0 = k0.zs[i0], x1 = k1.xs[i1], z1 = k1.zs[i1];
  const hw0 = g.edges[a0.e].width / 2;
  const hw1 = g.edges[a1.e].width / 2;
  let worst = Infinity;
  for (let t = 0.05; t < 1; t += 0.05) worst = Math.min(worst, Math.hypot(x0 + (x1 - x0) * t - N.x, z0 + (z1 - z0) * t - N.z));
  if (worst > Math.min(hw0, hw1) + 1) return;
  // On the bisector between the two arms, as far out as the pavement's middle.
  let span = a1.angle - a0.angle;
  if (span <= 0) span += Math.PI * 2;
  const mid = a0.angle + span / 2;
  const out = Math.min(N.radius + 6, ((hw0 + hw1) / 2 + SIDEWALK_MID) / Math.max(0.2, Math.sin(span / 2)));
  const vx = N.x + Math.cos(mid) * out;
  const vz = N.z + Math.sin(mid) * out;
  extend(k0, e0 & 1, vx, vz);
  extend(k1, e1 & 1, vx, vz);
}

/** The middle of a sidewalk, out from the kerb, m (buildWalks' inset as main.ts gives it). */
const SIDEWALK_MID = 1.5;

/** Add a point at a walk's start (end 0) or end (1). */
function extend(k: Walk, end: number, x: number, z: number): void {
  const n = k.xs.length;
  const xs = new Float32Array(n + 1);
  const zs = new Float32Array(n + 1);
  xs.set(k.xs, end === 0 ? 1 : 0);
  zs.set(k.zs, end === 0 ? 1 : 0);
  xs[end === 0 ? 0 : n] = x;
  zs[end === 0 ? 0 : n] = z;
  k.xs = xs;
  k.zs = zs;
}

/** How often each way on from a corner is taken: round it; over the other arm to the far road or down the crossed one; back over its own arm. */
const W_ROUND = 1.1;
const W_ON = [1, 0.35];
const W_BACK = [0.45, 0.25];

/** On to the walk's next point; false at its end (chooseAtEnd's turn). */
export function nextPoint(w: Walks, p: WalkPlace): boolean {
  const next = p.i + p.dir;
  if (next < 0 || next >= w.walks[p.walk].xs.length) return false;
  p.i = next;
  return true;
}

/** chooseAtEnd's weighted pick (one at a time; nothing allocated). */
let total = 0;
let pick = -1;
let via = -1;
function offer(end: number, cross: number, weight: number, rand: () => number): void {
  if (end < 0) return;
  total += weight;
  if (rand() * total < weight) {
    pick = end;
    via = cross;
  }
}

/**
 * At the end of its walk: round the corner onto the next walk, or over a
 * road (`p.cross`, `p.from`, `p.leg` set; `p` already on the walk it goes on
 * along once over). Returns the crossing, or -1. Back the way it came only
 * when there's nowhere else. Allocates nothing.
 */
export function chooseAtEnd(w: Walks, L: CornerLinks, p: WalkPlace, rand: () => number): number {
  const id = p.walk * 2 + (p.dir > 0 ? 1 : 0);
  total = 0;
  pick = -1;
  via = -1;
  offer(L.round[id], -1, W_ROUND, rand);
  for (let k = 0; k < 2; k++) {
    if (L.cross[id * 2 + k] < 0) continue;
    const wts = k === 1 ? W_ON : W_BACK;
    offer(L.land[id * 4 + k * 2], k, wts[0], rand);
    offer(L.land[id * 4 + k * 2 + 1], k, wts[1], rand);
  }
  p.cross = -1;
  if (pick < 0) {
    const k = w.walks[p.walk];
    p.dir = p.dir > 0 ? -1 : 1;
    p.i = Math.max(0, Math.min(k.xs.length - 1, p.i + p.dir));
    return -1;
  }
  const walk = pick >> 1;
  const end = pick & 1;
  p.walk = walk;
  p.dir = end === 0 ? 1 : -1;
  p.i = end === 0 ? 0 : w.walks[walk].xs.length - 1;
  if (via < 0) return -1;
  p.cross = L.cross[id * 2 + via];
  p.from = L.from[id * 2 + via];
  p.leg = 0;
  return p.cross;
}

const HALF = (): number => 0.5;

/** Off a crossing they gave up on: onto the nearest walk, heading away from junction `node`. */
export function walkAway(w: Walks, p: WalkPlace, x: number, z: number, node: number): void {
  p.cross = -1;
  if (!nearestWalk(w, x, z, 40, HALF, p)) return;
  const k = w.walks[p.walk];
  p.dir = k.a === node ? 1 : k.b === node ? -1 : p.dir;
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
