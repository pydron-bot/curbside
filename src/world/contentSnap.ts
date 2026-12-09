/**
 * Putting a content file's points on a road graph at load (world/mapContent.ts
 * snap hints; game/content.ts calls it): `kerb` a car pulled in against the
 * nearest kerb, facing the way traffic goes on that side; `lane` the middle
 * of the near lane; `pavement` the middle of the pavement on that side,
 * facing off the street (as the City's safehouse door does).
 * Race checkpoints go on the nearest road's centreline, the start in the
 * lane before the first checkpoint, and a leg's length is measured along
 * the roads. Each keeps clear of the junction discs where the road allows,
 * and kerbs and pavements are never on a causeway or a deck (no kerb, the sea).
 *
 * The grid City has no snapper: its content is written in place. Pure.
 */
import type { Snap } from '../systems/missions';
import { SIDEWALK_W } from './lowKey';
import type { GraphEdge, Pose, RoadGraph } from './roadGraph';
import { len2 } from '../core/len';

export interface SnappedPoint {
  x: number;
  z: number;
  /** The way a car there faces (the traffic on that side's); off the street for a pavement (a door's way in). */
  heading: number;
}

/** What game/content.ts needs from a map's roads. */
export interface ContentSnap {
  point(hint: Snap, x: number, z: number): SnappedPoint;
  /** A race checkpoint: on the nearest drivable road's centreline, with its direction there (either way along it). */
  road(x: number, z: number): { x: number; z: number; tx: number; tz: number };
  /** Where a race lines up: in the lane `back` m short of p, facing on toward q. */
  start(p: readonly [number, number], q: readonly [number, number], back: number): SnappedPoint;
  /** How far it is from a to b by road, m (as the crow flies where the roads don't join). */
  distance(a: readonly [number, number], b: readonly [number, number]): number;
}

/** A car's middle stands this far in from the kerb (world/kerbside.ts KERB_CAR). */
const KERB_IN = 1.3;
/** Kept this far past a junction's disc along the road, m (where the road is long enough). */
const CLEAR = 3;
/** Points further than this from any road aren't moved, m. */
const REACH = 60;

interface Hit {
  edge: number;
  s: number;
  /** + to the right of a→b. */
  lateral: number;
  d2: number;
}

const kerbed = (E: GraphEdge) => E.kind !== 'causeway' && !E.deck && E.access !== 'pedestrian';

/** The nearest point on an edge passing `ok`, or null. */
function nearestOn(g: RoadGraph, x: number, z: number, ok: (E: GraphEdge) => boolean): Hit | null {
  let best: Hit | null = null;
  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    if (!ok(E)) continue;
    for (let i = 0; i + 1 < E.xs.length; i++) {
      const ax = E.xs[i];
      const az = E.zs[i];
      const dx = E.xs[i + 1] - ax;
      const dz = E.zs[i + 1] - az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const px = ax + dx * t - x;
      const pz = az + dz * t - z;
      const d2 = px * px + pz * pz;
      if (best && d2 >= best.d2) continue;
      const segL = Math.sqrt(l2);
      best = { edge: e, s: E.cum[i] + t * segL, lateral: ((x - ax) * -dz + (z - az) * dx) / segL, d2 };
    }
  }
  return best && best.d2 <= REACH * REACH ? best : null;
}

/** `s` kept clear of the edge's junction discs, if it's long enough. */
function clearOf(g: RoadGraph, edge: number, s: number): number {
  const E = g.edges[edge];
  const lo = g.nodes[E.a].radius + CLEAR;
  const hi = E.length - g.nodes[E.b].radius - CLEAR;
  return lo < hi ? Math.max(lo, Math.min(hi, s)) : s;
}

export function graphSnap(g: RoadGraph): ContentSnap {
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  /** The point `across` m right of a→b at `s` along `edge`, facing a→b (side +1) or b→a. */
  const at = (edge: number, s: number, across: number, side: number): SnappedPoint => {
    g.centre(edge, s, P);
    return { x: P.x - P.tz * across, z: P.z + P.tx * across, heading: Math.atan2(P.tx * side, P.tz * side) };
  };
  const drivable = (E: GraphEdge) => E.access === 'open' && !E.deck;
  return {
    point(hint, x, z) {
      const h = nearestOn(g, x, z, kerbed);
      if (!h) return { x, z, heading: 0 };
      const E = g.edges[h.edge];
      const side = h.lateral < 0 ? -1 : 1;
      const s = clearOf(g, h.edge, h.s);
      if (hint === 'pavement') {
        const q = at(h.edge, s, side * (E.width / 2 + SIDEWALK_W / 2), side);
        q.heading = Math.atan2(-P.tz * side, P.tx * side);
        return q;
      }
      if (hint === 'kerb') return at(h.edge, s, side * (E.width / 2 - KERB_IN), side);
      // The lane on that side: nearest the middle (both ways), or across the one-way road's.
      const k = E.oneway === 0 ? side * g.laneOffset(h.edge, 0) : Math.max(-E.width / 2, Math.min(E.width / 2, h.lateral));
      return at(h.edge, s, k, E.oneway === 0 ? side : E.oneway);
    },
    road(x, z) {
      const h = nearestOn(g, x, z, drivable);
      if (!h) return { x, z, tx: 0, tz: 0 };
      g.centre(h.edge, h.s, P);
      return { x: P.x, z: P.z, tx: P.tx, tz: P.tz };
    },
    start(p, q, back) {
      const h = nearestOn(g, p[0], p[1], drivable);
      if (!h) return { x: p[0], z: p[1], heading: Math.atan2(q[0] - p[0], q[1] - p[1]) };
      // At a junction: the road out of it toward q, not whichever passes nearest.
      const n = g.nearestNode(p[0], p[1]);
      const N = g.nodes[n];
      if (len2(N.x - p[0], N.z - p[1]) <= N.radius) {
        // The grid's start: `back` m short of the crossing on the road coming into it straight from behind.
        const ql = len2(q[0] - N.x, q[1] - N.z) || 1;
        let best = -0.7;
        let into = -1;
        for (const e of N.edges) {
          const E = g.edges[e];
          if (!drivable(E)) continue;
          g.centre(e, E.a === n ? Math.min(E.length, N.radius) : Math.max(0, E.length - N.radius), P);
          const dot = -((P.x - N.x) * (q[0] - N.x) + (P.z - N.z) * (q[1] - N.z)) / ((len2(P.x - N.x, P.z - N.z) || 1) * ql);
          if (dot > best) ((best = dot), (into = e));
        }
        if (into >= 0) {
          const E = g.edges[into];
          const dir = E.b === n ? 1 : -1;
          const lane = E.oneway === 0 ? dir * g.laneOffset(into, 0) : 0;
          return at(into, E.b === n ? Math.max(0, E.length - back) : Math.min(E.length, back), lane, dir);
        }
      }
      g.centre(h.edge, h.s, P);
      const dir = P.tx * (q[0] - P.x) + P.tz * (q[1] - P.z) >= 0 ? 1 : -1;
      const E = g.edges[h.edge];
      const lane = E.oneway === 0 ? dir * g.laneOffset(h.edge, 0) : 0;
      return at(h.edge, Math.max(0, Math.min(E.length, h.s - dir * back)), lane, dir);
    },
    distance(a, b) {
      const crow = len2(b[0] - a[0], b[1] - a[1]);
      const ha = nearestOn(g, a[0], a[1], drivable);
      const hb = nearestOn(g, b[0], b[1], drivable);
      if (!ha || !hb) return crow;
      if (ha.edge === hb.edge) return Math.max(crow, Math.abs(ha.s - hb.s));
      const A = g.edges[ha.edge];
      const B = g.edges[hb.edge];
      let best = Infinity;
      for (const [na, da] of [[A.a, ha.s], [A.b, A.length - ha.s]] as const) {
        for (const [nb, db] of [[B.a, hb.s], [B.b, B.length - hb.s]] as const) {
          const d = da + g.distancesTo(nb)[na] + db;
          if (d < best) best = d;
        }
      }
      return Number.isFinite(best) ? Math.max(crow, best) : crow;
    },
  };
}
