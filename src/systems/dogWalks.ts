/**
 * The rules behind dog walkers and the runaway dog (game/scenes/dogWalkers.ts):
 * how many walk a dog where and when (the suburbs and the parks, mornings
 * and evenings), where the dog trots on its lead, the cap shared with the
 * strays, and the runaway's legs once it slips its lead. The dogs
 * themselves step in systems/dogs.ts (DogPack, the 'led' mode). Pure, no
 * three.js, tested in tests/cityEvents.test.ts.
 */
import type { District } from '../world/districts';
import { len2 } from '../core/len';

/** Dogs on leads at once, at most. */
export const WALK_MAX = 3;
/** Dogs of any kind at once (strays up to 4, walked up to WALK_MAX): the strays make room. */
export const DOGS_TOTAL = 6;
/** Walkers are borrowed this far from the player, out of view, m; let go past WALK_DROP (out of view). */
export const WALK_RING = [25, 90] as const;
export const WALK_DROP = 110;
/** How often a new walker is looked for, s. */
export const WALK_CLOCK = { every: [6, 14] as const, cap: WALK_MAX, first: 8 };
/** How often a dog slips its lead (one at a time), on screen this far from the player, m. */
export const BOLT_CLOCK = { every: [80, 160] as const, cap: 1, first: 70, range: 45 };
export const BOLT_RING = [8, 45] as const;

/** The dog trots this far to the side of its owner and a little ahead, m; the lead's this long. */
const HEEL_SIDE = 0.75;
const HEEL_AHEAD = 0.45;
export const LEAD_LENGTH = 1.8;
/** It catches up at this when it's fallen behind, m/s. */
export const HEEL_CATCH_UP = 3.2;

/** Slipped: it bolts this long, s, at BOLT_SPEED (faster than its owner's 5 m/s run), in legs of BOLT_LEG m. */
export const BOLT_TIME = [15, 30] as const;
export const BOLT_SPEED = 6.2;
export const BOLT_LEG = [12, 24] as const;
/** Loose (after the bolt): it sniffs about, a short trot now and then, m. */
export const LOOSE_WANDER = 3;
/** The player catches it on foot within this, m; it follows them at up to FOLLOW_SPEED, a step behind. */
export const CATCH = 1.5;
export const FOLLOW_SPEED = 6.5;
/** Not in its first seconds (it slipped at the player's feet: nothing to catch yet), s. */
export const CATCH_AFTER = 2;
/** The owner gets it back within this of the dog (or of the player with it), m. */
export const REUNITE = 1.6;
export const HANDOVER = 2.6;
/** The owner gives up after this long, and the dog's a stray, s. */
export const RUNAWAY_MAX = 80;
/** Bringing it back pays this, $ (a small thank-you: cash, no CRED). */
export const DOG_REWARD = 25;

const AREA: Readonly<Record<District, number>> = { residential: 1, oldtown: 0.6, arts: 0.4, downtown: 0.35, industrial: 0.25 };

/** How busy the walkers are at `hour`: a morning and an evening walk, a little at midday, next to none at night (0..1). */
export function walkHour(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 7 && h < 9.5) return 1;
  if (h >= 17 && h < 20) return 1;
  if (h >= 6 && h < 7) return 0.6;
  if (h >= 9.5 && h < 17) return 0.4;
  if (h >= 20 && h < 22.5) return 0.35;
  return 0.05;
}

/** Walkers wanted round the player in `district` at `hour` (a park block close by counts as the suburbs). */
export function walkersWanted(district: District, hour: number, park: boolean): number {
  const area = park ? 1 : AREA[district];
  return Math.min(WALK_MAX, Math.round(WALK_MAX * area * walkHour(hour)));
}

/** Strays wanted, given `want` by their own rule and `walked` dogs out: the total stays within DOGS_TOTAL. */
export function straysWanted(want: number, walked: number): number {
  return Math.max(0, Math.min(want, DOGS_TOTAL - walked));
}

/**
 * Where a dog on its lead trots: beside its owner at (x, z) facing
 * `heading`, on `side` (+1 right, -1 left), a little ahead. Into `out`.
 */
export function heelSpot(x: number, z: number, heading: number, side: number, out: { x: number; z: number }): { x: number; z: number } {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  // Right of heading h is (-cos h, sin h).
  out.x = x + fx * HEEL_AHEAD - fz * HEEL_SIDE * side;
  out.z = z + fz * HEEL_AHEAD + fx * HEEL_SIDE * side;
  return out;
}

/** How fast a led dog goes to a spot `dist` m off when its owner walks at `pace`: their pace, quicker to catch up. */
export function heelSpeed(dist: number, pace: number): number {
  if (dist < 0.25) return 0;
  return dist > 0.8 ? Math.max(pace, HEEL_CATCH_UP) : Math.max(pace, dist * 2);
}

/**
 * The next leg of a bolt from (x, z): BOLT_LEG m on, turned up to 60° off
 * the way it was going (ux, uz), across roads and all. `r1`, `r2` in 0..1.
 * Into `out` (the end point, and the new way as ux, uz).
 */
export function boltLeg(
  x: number,
  z: number,
  ux: number,
  uz: number,
  r1: number,
  r2: number,
  out: { x: number; z: number; ux: number; uz: number },
): { x: number; z: number; ux: number; uz: number } {
  const turn = (r1 * 2 - 1) * (Math.PI / 3);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  let nx = ux * c - uz * s;
  let nz = ux * s + uz * c;
  const n = len2(nx, nz) || 1;
  nx /= n;
  nz /= n;
  const leg = BOLT_LEG[0] + r2 * (BOLT_LEG[1] - BOLT_LEG[0]);
  out.x = x + nx * leg;
  out.z = z + nz * leg;
  out.ux = nx;
  out.uz = nz;
  return out;
}

export type RunawayPhase = 'bolt' | 'loose' | 'follow' | 'home' | 'lost';

export interface RunawayState {
  phase: RunawayPhase;
  /** Seconds since it slipped. */
  age: number;
  /** Seconds of bolting left. */
  bolt: number;
  /** Home because the player brought it back. */
  byPlayer: boolean;
}

/** What a runaway sees this step. */
export interface RunawaySense {
  /** The player on foot (alive, in play) is this far from the dog, m (Infinity: in a car, or not playing). */
  playerToDog: number;
  /** The owner is this far from the dog, and from the player, m (Infinity: the owner's gone or down). */
  ownerToDog: number;
  ownerToPlayer: number;
}

/**
 * One step of a runaway: bolting until its time's up (or caught), then
 * loose; the player within CATCH of it on foot takes it (it follows them),
 * and getting into a car lets it go loose again; the owner reaching it
 * once it's loose, or the player bringing it within HANDOVER of them, ends
 * it ('home', `byPlayer` set for the latter); past RUNAWAY_MAX the owner
 * gives up ('lost'). Returns the phase.
 */
export function stepRunaway(r: RunawayState, dt: number, s: RunawaySense): RunawayPhase {
  if (r.phase === 'home' || r.phase === 'lost') return r.phase;
  r.age += dt;
  if (r.phase === 'follow') {
    if (s.ownerToPlayer <= HANDOVER && s.playerToDog <= HANDOVER * 2) {
      r.byPlayer = true;
      return (r.phase = 'home');
    }
    // In a car (or gone): it's loose again where it stands.
    if (!Number.isFinite(s.playerToDog)) r.phase = 'loose';
  } else if (s.playerToDog <= CATCH && r.age >= CATCH_AFTER) r.phase = 'follow';
  // A bolting dog can't be grabbed by its owner (it slips at their feet); once it's slowed down, it can.
  else if (r.phase === 'loose' && s.ownerToDog <= REUNITE) return (r.phase = 'home');
  else if (r.phase === 'bolt' && (r.bolt -= dt) <= 0) r.phase = 'loose';
  if (r.age > RUNAWAY_MAX && r.phase !== 'follow') r.phase = 'lost';
  return r.phase;
}
