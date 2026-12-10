/**
 * Places for the TEST menu (game/testTools.ts): where a teleport lands (the
 * nearest road or pavement point to a spot picked on the map; with a car, a
 * lane, facing along it, clear of the junction), where a spawned car goes
 * (beside the player, on the road when one is close) and the quick-teleport
 * landmarks. Pure: the caller says what's blocked (`Free`).
 */
import type { City } from '../world/city';
import type { District } from '../world/districts';
import { kerbGraph } from '../world/kerbside';
import { SIDEWALK_W } from '../world/lowKey';
import { laneOf, type Pose, type RoadGraph, type RoadHit } from '../world/roadGraph';
import { activeWalks } from '../systems/crowd';
import type { Walks } from '../systems/sidewalks';

export interface Spot {
  x: number;
  z: number;
  /** Vehicle heading (nose along (sin h, cos h)); on foot, the way to face. */
  heading: number;
}

/** Is a circle of radius `r` at (x, z) clear of walls, props and cars? */
export type Free = (x: number, z: number, r: number) => boolean;

/** A person's clearance, m. */
export const FOOT_R = 0.6;
/** A car's clearance (a sedan's body circles and a little), m. */
export const CAR_R = 2.6;
/** Is (x, z) on a road or a pavement (anywhere a person can stand in the street)? */
export function walkable(x: number, z: number): boolean {
  const g = kerbGraph();
  const h = g.nearest(x, z, 60, HIT);
  return h !== null && h.dist <= (h.node >= 0 ? g.nodes[h.node].radius : g.edges[h.edge].width / 2) + SIDEWALK_W;
}

/** Is (x, z) on the carriageway (between the kerbs)? */
export function onRoad(x: number, z: number): boolean {
  return kerbGraph().onRoad(x, z);
}

/** Rings searched round a blocked spot: radii (m) and points per ring. */
const FOOT_RINGS = [1.2, 2.4, 3.6, 5, 7, 9, 12];
const RING_POINTS = 12;

/**
 * On foot: the nearest road or pavement point to (x, z), clear for a person.
 * Off the street (a building, a park) it steps out to the nearest
 * sidewalk. Null if nothing near is clear.
 */
export function snapOnFoot(x: number, z: number, free: Free, out: Spot = { x: 0, z: 0, heading: 0 }): Spot | null {
  let px = x;
  let pz = z;
  if (!walkable(px, pz)) {
    const w = nearestWalk(activeWalks(), px, pz, 400);
    if (!w) return null;
    px = w.x;
    pz = w.z;
  }
  out.heading = Math.PI;
  if (free(px, pz, FOOT_R)) {
    out.x = px;
    out.z = pz;
    return out;
  }
  for (const r of FOOT_RINGS) {
    for (let i = 0; i < RING_POINTS; i++) {
      const a = (i / RING_POINTS) * Math.PI * 2;
      const tx = px + Math.sin(a) * r;
      const tz = pz + Math.cos(a) * r;
      if (!walkable(tx, tz) || !free(tx, tz, FOOT_R)) continue;
      out.x = tx;
      out.z = tz;
      return out;
    }
  }
  return null;
}

/**
 * The point on the sidewalks' lines nearest (x, z) within `reach`. Between
 * two as near (the middle of a city block), as the grid City chose: the
 * one along a north–south street, the further east (or south).
 */
function nearestWalk(w: Walks, x: number, z: number, reach: number): { x: number; z: number } | null {
  let best = reach * reach;
  let bestNS = false;
  let out: { x: number; z: number } | null = null;
  for (const k of w.walks) {
    for (let i = 0; i + 1 < k.xs.length; i++) {
      const ax = k.xs[i], az = k.zs[i];
      const dx = k.xs[i + 1] - ax, dz = k.zs[i + 1] - az;
      const l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      const qx = ax + dx * t, qz = az + dz * t;
      const d = (qx - x) ** 2 + (qz - z) ** 2;
      const ns = Math.abs(dz) > Math.abs(dx);
      // A tie: the north–south street, then the one further east (or south): the grid's rounding.
      const tie = d < best + 0.01 && ((ns && !bestNS) || (ns === bestNS && out !== null && (ns ? qx > out.x + 0.01 : qz > out.z + 0.01)));
      if (d < best - 0.01 || tie) {
        best = d;
        bestNS = ns;
        out = { x: qx, z: qz };
      }
    }
  }
  return out;
}

/** Along a lane: tried in this order from the wanted spot, m. */
const LANE_STEPS = [0, 6, -6, 12, -12, 18, -18, 24, -24, 32, -32, 40, -40];

/**
 * With a car: the nearest lane to (x, z), facing the way that lane's traffic
 * goes, out of the junction boxes, clear for a car. Blocked, it tries along
 * the lane, then the other lane. Null if the road there is jammed.
 */
export function snapToLane(x: number, z: number, free: Free, out: Spot = { x: 0, z: 0, heading: 0 }): Spot | null {
  return graphLane(kerbGraph(), x, z, free, out);
}

/**
 * A car spawned beside the player at (x, z): on a lane of the nearest road
 * when there's a clear spot within `max` m (and no closer than `min`, so
 * it's not on top of them), else on the pavement round them facing
 * `heading`. The nearest such spot wins. Null if nowhere is clear.
 */
export function spawnBeside(x: number, z: number, heading: number, free: Free, min = 4.5, max = 16, out: Spot = { x: 0, z: 0, heading: 0 }): Spot | null {
  const p: Spot = { x: 0, z: 0, heading: 0 };
  const g = kerbGraph();
  let best = Infinity;
  const consider = (tx: number, tz: number, h: number) => {
    const d = Math.hypot(tx - x, tz - z);
    if (d < min || d > max || d >= best || !free(tx, tz, CAR_R)) return;
    best = d;
    out.x = tx;
    out.z = tz;
    out.heading = h;
  };
  const hit = g.nearest(x, z, max + 10, HIT);
  if (hit) {
    // Both lanes of the nearest road (out of the junction discs).
    const e = hit.node >= 0 ? g.nodes[hit.node].edges[0] : hit.edge;
    for (const back of [0, 1] as const) {
      const lane = laneOf(e, back);
      const s0 = back === 0 ? hit.s : g.edges[e].length - hit.s;
      for (let step = -max; step <= max; step += 3) if (lanePoint2(g, lane, s0 + step, p)) consider(p.x, p.z, p.heading);
    }
  }
  if (best < Infinity) return out;
  // No lane close by (a park, a plaza): anywhere on the street round them.
  for (let r = min; r <= max; r += 2) {
    for (let i = 0; i < RING_POINTS; i++) {
      const a = heading + Math.PI / 2 + (i / RING_POINTS) * Math.PI * 2;
      const tx = x + Math.sin(a) * r;
      const tz = z + Math.cos(a) * r;
      if (walkable(tx, tz)) consider(tx, tz, heading);
    }
    if (best < Infinity) return out;
  }
  return null;
}

/** The middle of a district's buildings (a landmark for the quick teleports; snap it before use). */
export function districtCentre(city: City, district: District): { x: number; z: number } {
  let x = 0;
  let z = 0;
  let n = 0;
  for (const b of city.buildings) {
    if (b.district !== district) continue;
    x += (b.minX + b.maxX) / 2;
    z += (b.minZ + b.maxZ) / 2;
    n++;
  }
  return n ? { x: x / n, z: z / n } : { x: 0, z: 0 };
}

const HIT: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
const POSE: Pose = { x: 0, z: 0, tx: 0, tz: 1 };

/** The point `s` m along `lane` in its first lane, facing its way; false if it's not drivable there or within 4 m of a junction's disc. */
function lanePoint2(g: RoadGraph, lane: number, s: number, out: Spot): boolean {
  if (!g.drivable(lane) || s < g.laneStart(lane) + 4 || s > g.laneEnd(lane) - 4) return false;
  const p = g.lanePose(lane, s, g.laneOffset(lane >> 1), POSE);
  out.x = p.x;
  out.z = p.z;
  out.heading = Math.atan2(p.tx, p.tz);
  return true;
}

/** snapToLane: the nearest road's lane on the near side, along it, then the other. */
function graphLane(g: RoadGraph, x: number, z: number, free: Free, out: Spot): Spot | null {
  const hit = g.nearest(x, z, 400, HIT);
  if (!hit) return null;
  const e = hit.node >= 0 ? g.nodes[hit.node].edges[0] : hit.edge;
  // The lane on the right of a→b is lane 0 (traffic keeps right).
  const near: 0 | 1 = hit.node >= 0 || hit.lateral >= 0 ? 0 : 1;
  const sA = hit.node >= 0 ? (g.edges[e].a === hit.node ? 0 : g.edges[e].length) : hit.s;
  for (const back of [near, near === 0 ? 1 : 0] as const) {
    const lane = laneOf(e, back);
    const s0 = back === 0 ? sA : g.edges[e].length - sA;
    const lo = g.laneStart(lane) + 4;
    const hi = g.laneEnd(lane) - 4;
    const s = Math.max(lo, Math.min(hi, s0));
    for (const step of LANE_STEPS) if (lanePoint2(g, lane, s + step, out) && free(out.x, out.z, CAR_R)) return out;
  }
  return null;
}
