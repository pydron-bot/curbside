/**
 * The radar's waypoint line on Low Key's curved roads: onto the nearest
 * road, the shortest way round the road graph, then in to the target.
 * Pure; writes into a reused array like radarRoute.ts's grid version.
 */
import type { RoadGraph, RoadHit } from '../world/roadGraph';

const FROM: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
const TO: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
/** How far off a road the ends may be and still be routed, m. */
const REACH = 80;

/**
 * Write the route from (px, pz) to (tx, tz) into `out` as x0, z0, x1, z1, …
 * and return the number of points. Off the roads it's a straight line.
 */
export function graphRoute(g: RoadGraph, px: number, pz: number, tx: number, tz: number, out: number[]): number {
  let n = put(out, 0, px, pz);
  const from = g.nearest(px, pz, REACH, FROM);
  const to = from && g.nearest(tx, tz, REACH, TO);
  if (!from || !to) return put(out, n, tx, tz);
  const es = from.edge;
  const et = to.edge;
  const st = to.s;
  if (es === et) {
    n = along(g, es, from.s, st, out, n);
    return put(out, n, tx, tz);
  }
  const Et = g.edges[et];
  dA = g.distancesTo(Et.a);
  dB = g.distancesTo(Et.b);
  goalS = st;
  goalLen = Et.length;
  // Off the start edge by whichever end is nearer the goal.
  const Es = g.edges[es];
  const viaA = from.s + cost(Es.a) <= Es.length - from.s + cost(Es.b);
  let at = viaA ? Es.a : Es.b;
  n = along(g, es, from.s, viaA ? 0 : Es.length, out, n);
  for (let guard = 0; guard < g.nodes.length; guard++) {
    // At an end of the target's edge and it's quickest from here: along it to the target.
    if (at === Et.a && st <= cost(at) + 1e-6) return put(out, along(g, et, 0, st, out, n), tx, tz);
    if (at === Et.b && Et.length - st <= cost(at) + 1e-6) return put(out, along(g, et, Et.length, st, out, n), tx, tz);
    let best = -1;
    let bd = Infinity;
    for (const e of g.nodes[at].edges) {
      const E = g.edges[e];
      const d = E.length + cost(E.a === at ? E.b : E.a);
      if (d < bd) ((bd = d), (best = e));
    }
    if (best < 0 || bd === Infinity) break;
    const E = g.edges[best];
    const fromA = E.a === at;
    n = along(g, best, fromA ? 0 : E.length, fromA ? E.length : 0, out, n);
    at = fromA ? E.b : E.a;
  }
  return put(out, n, tx, tz);
}

// The goal's distances for cost(): module state, so a route per frame allocates nothing.
let dA: Float32Array = new Float32Array(0);
let dB: Float32Array = dA;
let goalS = 0;
let goalLen = 0;
/** Road distance from `node` to the target point (via either end of its edge). */
function cost(node: number): number {
  return Math.min(dA[node] + goalS, dB[node] + goalLen - goalS);
}

/** Append the centreline of `edge` from s0 to s1 (either way), its samples and both ends. */
function along(g: RoadGraph, edge: number, s0: number, s1: number, out: number[], n: number): number {
  const E = g.edges[edge];
  const cum = E.cum;
  at(E, s0);
  n = put(out, n, PT[0], PT[1]);
  if (s1 >= s0) {
    for (let i = 0; i < cum.length; i++) if (cum[i] > s0 && cum[i] < s1) n = put(out, n, E.xs[i], E.zs[i]);
  } else {
    for (let i = cum.length - 1; i >= 0; i--) if (cum[i] < s0 && cum[i] > s1) n = put(out, n, E.xs[i], E.zs[i]);
  }
  at(E, s1);
  return put(out, n, PT[0], PT[1]);
}

const PT = [0, 0];
/** The centreline point `s` along the edge (between its samples), into PT. */
function at(E: { xs: Float32Array; zs: Float32Array; cum: Float32Array }, s: number): void {
  const cum = E.cum;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < s) i++;
  const span = cum[i] - cum[i - 1] || 1;
  const u = Math.max(0, Math.min(1, (s - cum[i - 1]) / span));
  PT[0] = E.xs[i - 1] + (E.xs[i] - E.xs[i - 1]) * u;
  PT[1] = E.zs[i - 1] + (E.zs[i] - E.zs[i - 1]) * u;
}

/** Append point n (unless it repeats the last one); returns the new count. */
function put(out: number[], n: number, x: number, z: number): number {
  if (n > 0 && Math.abs(out[2 * n - 2] - x) < 0.5 && Math.abs(out[2 * n - 1] - z) < 0.5) return n;
  out[2 * n] = x;
  out[2 * n + 1] = z;
  return n + 1;
}
