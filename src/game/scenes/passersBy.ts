/**
 * Shared by the passer-by scenes (chats.ts, jaywalkers.ts, walkers.ts,
 * reactions.ts; rules in systems/passersBy.ts): who's free to stop for
 * something, and putting them back on their way afterwards, round the
 * block the way they were going rather than back to the nearest corner.
 */
import { ARREST_STOP, activeWalks, blockAt, cornerPoint, type PedAgent } from '../../systems/crowd';
import { faceAlong, walkTarget } from '../../systems/sidewalks';
import { walkOn, type WalkOn } from '../../systems/passersBy';
import type { CrowdPed } from '../population';
import type { SceneCtx } from '../cityLife';
import { handBack, letGo } from './people';

/** Where someone was walking: their block, the corner ahead, which way round. */
export interface Route {
  bx: number;
  bz: number;
  corner: number;
  clockwise: boolean;
}

/** A fresh route record (once per pooled slot). */
export function route(): Route {
  return { bx: 0, bz: 0, corner: 0, clockwise: true };
}

/** An ordinary passer-by walking about, free to stop for something (not a jogger: they don't stop; not someone out on a crossing). */
export function passer(c: CrowdPed): boolean {
  const a = c.agent;
  return a.street === true && !a.scene && a.role === 'civilian' && a.mode === 'walk' && a.burning <= 0 && !a.injured && a.stagger <= 0 && a.cower <= 0 && !a.jog && !a.crossing;
}

export function saveRoute(a: PedAgent, out: Route): Route {
  out.bx = a.bx;
  out.bz = a.bz;
  out.corner = a.corner;
  out.clockwise = a.clockwise;
  return out;
}

/** Hand `c` back to walk on where they were going (`r`), or as they are if they're down or running. */
export function walkOff(life: SceneCtx, c: CrowdPed, r: Route | null): void {
  const a = c.agent;
  a.march = false;
  // Hit and squaring up to the player: let go as they are (handBack would calm them down).
  if (a.mode === 'fight' || a.mode === 'shoot') return letGo(life, c);
  handBack(life, c);
  if (!r || a.scene || a.mode !== 'walk') return;
  a.bx = r.bx;
  a.bz = r.bz;
  a.corner = r.corner;
  a.clockwise = r.clockwise;
}

const nw = { x: 0, z: 0 };
const se = { x: 0, z: 0 };
const on: WalkOn = { corner: 0, clockwise: true };

/** Hand `c` back on the loop of the block they're beside now (over the road), carrying on along (dirX, dirZ). */
export function rejoin(life: SceneCtx, c: CrowdPed, dirX: number, dirZ: number): void {
  const a = c.agent;
  a.march = false;
  if (a.mode === 'fight' || a.mode === 'shoot') return letGo(life, c);
  handBack(life, c);
  if (a.scene || a.mode !== 'walk') return;
  // On the island: on along the sidewalk they're on now (handBack found it), the same way.
  const walks = activeWalks();
  if (walks) {
    if (a.walk) faceAlong(walks, a.walk, Math.atan2(dirX, dirZ));
    return;
  }
  const { bx, bz } = blockAt(a.s.x, a.s.z);
  cornerPoint(bx, bz, 0, nw);
  cornerPoint(bx, bz, 2, se);
  walkOn(a.s.x, a.s.z, dirX, dirZ, nw.x, nw.z, se.x, se.z, on);
  a.bx = bx;
  a.bz = bz;
  a.corner = on.corner;
  a.clockwise = on.clockwise;
}

/** The way `a` is walking round their block (toward the corner ahead; on the island, along their sidewalk), unit, into `out`. */
export function heading(a: PedAgent, out: { x: number; z: number }): { x: number; z: number } {
  const walks = activeWalks();
  // On the island: toward the sidewalk point they're making for.
  if (walks && a.walk) walkTarget(walks, a.walk, out);
  else cornerPoint(a.bx, a.bz, a.corner, out);
  const dx = out.x - a.s.x;
  const dz = out.z - a.s.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 1;
  out.x = dx / d;
  out.z = dz / d;
  return out;
}

/** Within this of their spot, someone walked there stands still, m. */
const THERE = 0.15;

/**
 * Walk `c` to stand at (x, z) itself: a goal walked to stops ARREST_STOP
 * short, so the goal is put that far beyond the spot (along their way
 * in), and once there they're held where they stand. True when there.
 */
export function standAt(life: SceneCtx, c: CrowdPed, x: number, z: number): boolean {
  const s = c.agent.s;
  const dx = x - s.x;
  const dz = z - s.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < THERE) {
    life.walkTo(c, s.x, s.z);
    return true;
  }
  life.walkTo(c, x + (dx / d) * ARREST_STOP, z + (dz / d) * ARREST_STOP);
  return false;
}
