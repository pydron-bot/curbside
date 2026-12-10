/**
 * Shared by the passer-by scenes (chats.ts, jaywalkers.ts, walkers.ts,
 * reactions.ts; rules in systems/passersBy.ts): who's free to stop for
 * something, and putting them back on their way afterwards.
 */
import { ARREST_STOP, activeWalks, type PedAgent } from '../../systems/crowd';
import { faceAlong, walkTarget } from '../../systems/sidewalks';
import type { CrowdPed } from '../population';
import type { SceneCtx } from '../cityLife';
import { handBack, letGo } from './people';

/** An ordinary passer-by walking about, free to stop for something (not a jogger: they don't stop; not someone out on a crossing). */
export function passer(c: CrowdPed): boolean {
  const a = c.agent;
  return a.street === true && !a.scene && a.role === 'civilian' && a.mode === 'walk' && a.burning <= 0 && !a.injured && a.stagger <= 0 && a.cower <= 0 && !a.jog && !a.crossing;
}

/** Hand `c` back to walk on (the sidewalk nearest, the way they face), or as they are if they're down or running. */
export function walkOff(life: SceneCtx, c: CrowdPed): void {
  const a = c.agent;
  a.march = false;
  // Hit and squaring up to the player: let go as they are (handBack would calm them down).
  if (a.mode === 'fight' || a.mode === 'shoot') return letGo(life, c);
  handBack(life, c);
}

/** Hand `c` back on the sidewalk they're beside now (over the road), carrying on along (dirX, dirZ). */
export function rejoin(life: SceneCtx, c: CrowdPed, dirX: number, dirZ: number): void {
  const a = c.agent;
  a.march = false;
  if (a.mode === 'fight' || a.mode === 'shoot') return letGo(life, c);
  handBack(life, c);
  if (a.scene || a.mode !== 'walk') return;
  // On along the sidewalk they're on now (handBack found it), the same way.
  if (a.walk) faceAlong(activeWalks(), a.walk, Math.atan2(dirX, dirZ));
}

/** The way `a` is walking along their sidewalk (toward the point they're making for), unit, into `out`; their facing when they have none. */
export function heading(a: PedAgent, out: { x: number; z: number }): { x: number; z: number } {
  if (!a.walk) {
    out.x = Math.sin(a.s.heading);
    out.z = Math.cos(a.s.heading);
    return out;
  }
  walkTarget(activeWalks(), a.walk, out);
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
