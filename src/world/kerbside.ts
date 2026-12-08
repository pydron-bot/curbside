/**
 * Kerbside places on a road graph (Low Key): where a van pulls in, a car
 * limps in against the kerb, a film crew ropes off the parking strip, a
 * cortege lines up. The grid city's scenes find theirs with
 * streetSpots.ts roadPoint (a segment, metres before its junction, metres
 * off the centreline); on the graph a place is a lane and a distance
 * along it, and offsets across are measured from that lane's right kerb
 * (+ onto the pavement, − into the road), so the same numbers fit a 12 m
 * street and the 24 m boulevard. Never on a causeway (no kerb, no
 * pavement: the sea).
 *
 * `useKerbs` (main.ts, at boot) hands the scenes the island's graph and
 * its doors; on the grid it's null and they keep to their own ways. Pure;
 * the per-step queries allocate nothing.
 */
import { laneEdge, laneOf, type Pose, type RoadGraph } from './roadGraph';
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

/** Is `s` m along `lane` at least `clear` m from both its junctions (and not on a causeway)? */
export function midBlock(g: RoadGraph, lane: number, s: number, clear: number): boolean {
  if (g.edges[laneEdge(lane)].kind === 'causeway') return false;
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
    if (E.kind === 'causeway') continue;
    // Nowhere along this road can come within `hi` (no further from its start than its length and width): skip it.
    if (len2(E.xs[0] - x, E.zs[0] - z) > hi + E.length + E.width) continue;
    for (const back of [0, 1] as const) {
      const lane = laneOf(e, back);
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
