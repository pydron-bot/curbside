/**
 * Roadblocks on Low Key's curved roads: the road the player is speeding
 * along, followed straight on through the junctions, 120-170 m ahead and out
 * of view; cars across it. Never on a road linked to another map (the
 * bridge, game/crossing.ts): it stays clear. The grid's version is police.ts
 * roadblockSpot. Pure.
 */
import type { Rect } from '../world/city';
import { laneBack, laneEdge, laneOf, type Pose, type RoadGraph, type RoadHit } from '../world/roadGraph';
import type { RoadblockSpot } from './police';

const HIT: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
const POSE: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
const OUTS: number[] = [];
/** Clear of the junctions at either end, m. */
const CLEAR = 10;

export function graphRoadblockSpot(g: RoadGraph, px: number, pz: number, vx: number, vz: number, view: Rect): RoadblockSpot | null {
  const sp = Math.hypot(vx, vz);
  if (sp < 10) return null;
  const h = g.nearest(px, pz, 6, HIT);
  if (!h || h.node >= 0 || h.dist > g.edges[h.edge].width / 2 + 1) return null;
  g.centre(h.edge, h.s, POSE);
  const along = (vx * POSE.tx + vz * POSE.tz) / sp;
  // Clearly driving along it, not across.
  if (Math.abs(along) < 0.8) return null;
  let lane = laneOf(h.edge, along > 0 ? 0 : 1);
  // Distance along the lane (lanes run b→a on the way back).
  let s = laneBack(lane) === 0 ? h.s : g.laneLength(lane) - h.s;
  for (const ahead of [140, 170, 120]) {
    const spot = findAhead(g, lane, s, ahead, view);
    if (spot) return spot;
  }
  return null;

  function findAhead(g: RoadGraph, l: number, at: number, ahead: number, view: Rect): RoadblockSpot | null {
    let left = ahead;
    for (let hops = 0; hops < 8; hops++) {
      const room = g.laneLength(l) - at;
      if (left <= room) {
        const s1 = at + left;
        if (s1 < g.laneStart(l) + CLEAR || s1 > g.laneEnd(l) - CLEAR) return null;
        return across(g, l, s1, view);
      }
      left -= room;
      // Straight on through the junction, or nowhere (a turn: the player picks).
      g.lanesFrom(g.laneTo(l), OUTS);
      let next = -1;
      for (let i = 0; i < OUTS.length; i++) if (g.turnKind(l, OUTS[i]) === 'straight') next = OUTS[i];
      if (next < 0) return null;
      l = next;
      at = 0;
    }
    return null;
  }
}

/** Cars across lane `l`'s road at `s` along it, staggered; null if it's in view or the road's a bridge to another map. */
function across(g: RoadGraph, l: number, s: number, view: Rect): RoadblockSpot | null {
  const e = laneEdge(l);
  if (g.nodes[g.edges[e].a].linked || g.nodes[g.edges[e].b].linked) return null;
  const back = laneBack(l) === 1;
  g.centre(e, back ? g.edges[e].length - s : s, POSE);
  const dirX = back ? -POSE.tx : POSE.tx;
  const dirZ = back ? -POSE.tz : POSE.tz;
  const x = POSE.x;
  const z = POSE.z;
  if (x > view.minX - 12 && x < view.maxX + 12 && z > view.minZ - 12 && z < view.maxZ + 12) return null;
  // Across: the road's normal (heading is the nose along (sin h, cos h)).
  const nx = dirZ;
  const nz = -dirX;
  const crossing = Math.atan2(nx, nz);
  const cars = [-2.6, 2.6, 6.4].map((off, i) => ({
    x: x + nx * off + dirX * i * 2.5,
    z: z + nz * off + dirZ * i * 2.5,
    heading: crossing + (i % 2 ? 0.25 : -0.25),
  }));
  return { dirX, dirZ, cars };
}
