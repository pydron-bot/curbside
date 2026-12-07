/**
 * The rules behind the shoplifter (game/scenes/shoplifters.ts): when a
 * shop gets done over (by day, when the shops are open), how the security
 * guard chases on foot (in bursts, slower than the thief, shouting between
 * them) and when he gives up, the goods dropped when the thief goes down,
 * and how often handing them back is worth a HAVE-A-GO HERO. Pure, no
 * three.js, tested in tests/cityEvents.test.ts.
 */

/** How often one comes, at most one at a time, its door within `range` of the player. */
export const SHOPLIFT_CLOCK = { every: [100, 200] as const, cap: 1, first: 75, range: 50 };
/** The shop door is this far from the player (on screen, close enough to give chase), m. */
export const SHOP_RING = [10, 50] as const;
/** The thief gets away once this far from the player (after a head start), or after THIEF_RUN, m / s. */
export const THIEF_ESCAPE = 65;
export const THIEF_RUN = 32;
/** The guard is out of the door this long after the thief, s. */
export const GUARD_DELAY = 0.8;
/** The guard chases this long before giving up (random in the range), s. */
export const GUARD_CHASE = [9, 14] as const;
/** He sprints this long of every GUARD_CYCLE, then walks, shouting and pointing, for the rest, s. */
export const GUARD_SPRINT = 2.4;
export const GUARD_CYCLE = 4;
/** Dropped goods lie this long, s; walked over within GOODS_PICK_UP, m. */
export const GOODS_SECONDS = 45;
export const GOODS_PICK_UP = 1.2;
/** Handing them back pays this, $ (cash, not CRED, as a bag does). */
export const GOODS_REWARD = 40;
/** The HAVE-A-GO HERO award (score and stamp) at most this often from shoplifters, s; the cash comes every time. */
export const HERO_GAP = 90;

/**
 * How likely a shoplifter is at `hour` when the clock comes round: the
 * shops' hours (9 to 19 full, 7 to 9 and 19 to 21 half), next to nothing
 * once they're shut.
 */
export function shopliftChance(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 9 && h < 19) return 1;
  if (h >= 7 && h < 21) return 0.5;
  return 0.05;
}

/** Is the guard sprinting `t` s into his chase (else walking, shouting after them)? */
export function guardSprints(t: number): boolean {
  return t % GUARD_CYCLE < GUARD_SPRINT;
}

/** Does handing goods back at `now` earn the award, the last one at `last` (sim time)? */
export function heroDue(now: number, last: number): boolean {
  return now - last >= HERO_GAP;
}
