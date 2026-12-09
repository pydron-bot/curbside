/**
 * Kerbside places on a road graph (Low Key): where a van pulls in, a car
 * limps in against the kerb, a film crew ropes off the parking strip, a
 * cortege lines up. The grid city's scenes find theirs with
 * streetSpots.ts roadPoint (a segment, metres before its junction, metres
 * off the centreline); on the graph a place is a lane and a distance
 * along it, and offsets across are measured from that lane's right kerb
 * (+ onto the pavement, − into the road), so the same numbers fit a 12 m
 * street and the 24 m boulevard. Never on a causeway (no kerb, no
 * pavement: the sea), nor on a road traffic doesn't drive (closed, on
 * foot, the wrong way up a one-way street).
 *
 * `useKerbs` (main.ts, at boot) hands the scenes the island's graph and
 * its doors; on the grid it's null and they keep to their own ways. Pure;
 * the per-step queries allocate nothing.
 */
import { laneEdge, laneOf, type Pose, type RoadGraph, type RoadHit } from './roadGraph';
import { len2 } from '../core/len';

/** A place by a lane's right kerb: the lane, how far along it (m from its start node), and the point and heading there. */
export interface KerbSpot {
  lane: number;
  s: number;
  x: number;
  z: number;
  /** The lane's way (nose along (sin h, cos h)); the kerb is on its right. */
  heading: number;
}

/** The kerb in front of a door and the lane beside it (incidents.ts kerbOf: the grid's; graphKerb: a road graph's). */
export interface Kerb {
  /** On the pavement at the kerb's edge, straight out from the door, m. */
  x: number;
  z: number;
  /** In the near lane, pulled in to the kerb (where a car stops for it). */
  laneX: number;
  laneZ: number;
  /** That lane's way of travel (the kerb on its right, traffic keeping right). */
  heading: number;
}

/** A building's front door (a shop's, a house's), just outside it; facing out, toward its road. */
export interface Door {
  x: number;
  z: number;
  heading: number;
  shop: boolean;
}

/** The island's roads and doors, for the scenes (null on the grid). */
export interface Kerbs {
  graph: RoadGraph;
  doors: readonly Door[];
}

let kerbs: Kerbs | null = null;

/** Scenes find their kerbs on this graph from now on (boot only; null: the grid's). */
export function useKerbs(k: Kerbs | null): void {
  kerbs = k;
}

/** The graph the scenes' kerbs are on, or null on the grid. */
export function kerbGraph(): RoadGraph | null {
  return kerbs ? kerbs.graph : null;
}

export const newKerb = (): KerbSpot => ({ lane: 0, s: 0, x: 0, z: 0, heading: 0 });

/** A car's middle stands this far in from the kerb when pulled in against it, m (half a car and a hand's width). */
export const KERB_CAR = -1.3;
/** A van pulling in (the ice cream van, the cash van, a bus) stops with its middle this far in from the kerb, m (the grid's BUS_PULL_IN). */
export const KERB_VAN = -2.4;
/** A door is this far out from its wall, m. */
const DOOR_OUT = 0.6;

const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
const K: KerbSpot = newKerb();
const HIT: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };

/** On the pavement at the kerb's edge: this far out from the road's edge, m (as the city's kerbOf). */
const KERB_OUT = 0.7;
/** A car pulled in to the kerb (graphKerb) stands this far in from the road's edge, m. */
const PULL_IN = 2;


/** The kerb's offset from the centreline on `lane`'s road, to the right of travel, m. */
export function kerbOffset(g: RoadGraph, lane: number): number {
  return g.edges[laneEdge(lane)].width / 2;
}

/** The point `s` m along `lane`, `fromKerb` m out from its right kerb (+ onto the pavement, − into the road), into `out`. */
export function kerbPose(g: RoadGraph, lane: number, s: number, fromKerb: number, out: KerbSpot): KerbSpot {
  g.lanePose(lane, s, kerbOffset(g, lane) + fromKerb, P);
  out.lane = lane;
  out.s = s;
  out.x = P.x;
  out.z = P.z;
  out.heading = Math.atan2(P.tx, P.tz);
  return out;
}

/** The middle of lane `k` across (0 nearest the middle of the road; clamped to the lanes it has), `s` m along `lane`, into `out`. */
export function inLane(g: RoadGraph, lane: number, s: number, k: number, out: KerbSpot): KerbSpot {
  const e = laneEdge(lane);
  return kerbPose(g, lane, s, g.laneOffset(e, Math.min(k, g.edges[e].lanes - 1)) - kerbOffset(g, lane), out);
}

/** Is `s` m along `lane` at least `clear` m from both its junctions (and not on a causeway, or a lane nobody drives)? */
export function midBlock(g: RoadGraph, lane: number, s: number, clear: number): boolean {
  if (g.edges[laneEdge(lane)].kind === 'causeway' || g.edges[laneEdge(lane)].deck || !g.drivable(lane)) return false;
  return s >= g.laneStart(lane) + clear && s <= g.laneEnd(lane) - clear;
}

/**
 * For a driver on the graph (its route: systems/laneDriver.ts LaneRoute),
 * the kerb `ahead` m on along the lane it's in, `fromKerb` m out from it;
 * null while it's turning, or if that's within `clear` m of a junction.
 */
export function kerbAhead(
  g: RoadGraph,
  route: { lane: number; s: number; turning: boolean } | null | undefined,
  ahead: number,
  clear: number,
  fromKerb: number,
  out: KerbSpot,
): KerbSpot | null {
  if (!route || route.turning) return null;
  const s = route.s + ahead;
  if (!midBlock(g, route.lane, s, clear)) return null;
  return kerbPose(g, route.lane, s, fromKerb, out);
}

/**
 * The kerbside spot `lo`..`hi` m from (x, z) that `score` rates lowest
 * (negative: refused), among one every `step` m down the right kerb of
 * every lane but the causeways', `clear` m from the junctions and
 * `fromKerb` m out from the kerb. Null if none will do. For a scene's start
 * (it walks every road), not every step.
 */
export function pickKerb(
  g: RoadGraph,
  x: number,
  z: number,
  lo: number,
  hi: number,
  clear: number,
  fromKerb: number,
  score: (k: KerbSpot) => number,
  out: KerbSpot,
  step = 8,
): KerbSpot | null {
  let best = Infinity;
  let found = false;
  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    if (E.kind === 'causeway' || E.deck) continue;
    // Nowhere along this road can come within `hi` (no further from its start than its length and width): skip it.
    if (len2(E.xs[0] - x, E.zs[0] - z) > hi + E.length + E.width) continue;
    for (const back of [0, 1] as const) {
      const lane = laneOf(e, back);
      // Only where traffic drives: not the wrong way up a one-way road, a closed road or a pedestrian street.
      if (!g.drivable(lane)) continue;
      const end = g.laneEnd(lane) - clear;
      for (let s = g.laneStart(lane) + clear; s <= end; s += step) {
        kerbPose(g, lane, s, fromKerb, K);
        const d = len2(K.x - x, K.z - z);
        if (d < lo || d > hi) continue;
        const sc = score(K);
        if (sc < 0 || sc >= best) continue;
        best = sc;
        found = true;
        copyKerb(K, out);
      }
    }
  }
  return found ? out : null;
}

export function copyKerb(from: KerbSpot, to: KerbSpot): KerbSpot {
  to.lane = from.lane;
  to.s = from.s;
  to.x = from.x;
  to.z = from.z;
  to.heading = from.heading;
  return to;
}

/** The front doors of buildings (footprint centre, front facing (sin rot, cos rot), depth `d`): a step outside the middle of the front wall. */
export function lotDoors(lots: ReadonlyArray<{ kind: string; x: number; z: number; rot: number; d: number }>): Door[] {
  const out: Door[] = [];
  for (const l of lots) {
    if (l.kind === 'lighthouse') continue;
    const out1 = l.d / 2 + DOOR_OUT;
    out.push({ x: l.x + Math.sin(l.rot) * out1, z: l.z + Math.cos(l.rot) * out1, heading: l.rot, shop: l.kind === 'shop' || l.kind === 'motel' });
  }
  return out;
}

/** The door nearest (x, z) within `reach` m (a shop's only, with `shop`), or null. On the grid (no kerbs set) always null. */
export function nearestDoor(x: number, z: number, reach: number, shop = false): Door | null {
  if (!kerbs) return null;
  let best: Door | null = null;
  let bd = reach;
  for (const d of kerbs.doors) {
    if (shop && !d.shop) continue;
    const dist = len2(d.x - x, d.z - z);
    if (dist < bd) {
      bd = dist;
      best = d;
    }
  }
  return best;
}

/** Fill `out` from the road `e` at P (centre and tangent), on `side` (+1 right of a→b), the way the kerbside lane runs. */
function kerbAt(g: RoadGraph, e: number, side: number, out: Kerb): Kerb {
  const half = g.edges[e].width / 2;
  // Right of a→b is (−tz, tx).
  const nx = -P.tz * side;
  const nz = P.tx * side;
  out.x = P.x + nx * (half + KERB_OUT);
  out.z = P.z + nz * (half + KERB_OUT);
  out.laneX = P.x + nx * (half - PULL_IN);
  out.laneZ = P.z + nz * (half - PULL_IN);
  // Traffic keeps right: on the right of a→b it runs a→b (on a one-way road, the way it goes, either kerb).
  const ab = g.edges[e].oneway !== 0 ? g.edges[e].oneway > 0 : side > 0;
  out.heading = ab ? Math.atan2(P.tx, P.tz) : Math.atan2(-P.tx, -P.tz);
  return out;
}

/**
 * The kerb straight out from a shop door at (x, z) facing (outX, outZ), on
 * the first road that way (within 40 m), into `out`; incidents.ts kerbOf on
 * a road graph. No road that way: a step out from the door.
 */
export function graphKerb(g: RoadGraph, x: number, z: number, outX: number, outZ: number, out: Kerb): Kerb {
  for (let k = 0; k <= 40; k += 1.5) {
    const hit = g.nearest(x + outX * k, z + outZ * k, 24, HIT);
    if (!hit || (hit.node < 0 && hit.dist > g.edges[hit.edge].width / 2)) continue;
    // No stopping on a closed road or a pedestrian street: look on past it.
    if (g.edges[hit.edge].access !== 'open') continue;
    // The road's point level with the door, on the door's side.
    const e = hit.edge;
    const at = g.nearest(x, z, k + 30, HIT);
    const E = g.edges[e];
    // Clear of the junctions (a corner shop's kerb is short of the corner).
    const s = Math.max(g.nodes[E.a].radius + 2, Math.min(E.length - g.nodes[E.b].radius - 2, at && at.edge === e ? at.s : hit.s));
    g.centre(e, s, P);
    const side = (x - P.x) * -P.tz + (z - P.z) * P.tx >= 0 ? 1 : -1;
    return kerbAt(g, e, side, out);
  }
  out.x = out.laneX = x + outX * 3;
  out.z = out.laneZ = z + outZ * 3;
  out.heading = Math.atan2(-outZ, outX);
  return out;
}
