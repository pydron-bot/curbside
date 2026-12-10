/**
 * RACE CRASHER (V2-12): pull onto a street race's line and you're in it.
 * Pure rules, tested in tests/crashers.test.ts; game/scenes/streetRaces.ts
 * runs them.
 *
 * - **Joining**: driving the race's way along a leg of its route (on the
 *   road between two of its junctions, heading within JOIN_ANGLE of it), at
 *   JOIN_SPEED or more, with a racer still in it within JOIN_GAP, while at
 *   least JOIN_LEGS_LEFT junctions are still to come and nobody's won.
 * - **Racing**: through the finish line first and you've won. No rubber-banding: the racers drive exactly as they do
 *   without you (no slowing for you, no catching up).
 * - **The prize**: the racer furthest ahead of the rest when you cross the
 *   line (the race's leader, as it were) races on to the line, pulls up
 *   past it and its driver hands it over: gets out and walks off, the car
 *   left for you (no carjacking) and kept from the city's scenes for
 *   PRIZE_KEEP s or until you take it.
 */

/** At least this fast to join, m/s. */
export const JOIN_SPEED = 10;
/** A racer still in it within this, m. */
export const JOIN_GAP = 30;
/** Heading within this of the leg's way, rad. */
export const JOIN_ANGLE = (35 * Math.PI) / 180;
/** At least this many junctions still to come (no joining on the run-in). */
export const JOIN_LEGS_LEFT = 2;
/** The prize waits for the player this long, kept from the city, s. */
export const PRIZE_KEEP = 90;
/** Its driver gets out once it's stood this long, s. */
export const PRIZE_OUT = 0.6;
/** Held up this long short of the line, or not over it this long after the win, it pulls up where it is, s. */
export const PRIZE_STUCK = 2.5;
export const PRIZE_FINISH = 20;

export interface JoinCheck {
  /** Which leg of the route the player's car is on, the race's way (game/scenes/streetRaces.ts); -1 off it. */
  leg: number;
  /** Junctions on the route. */
  legs: number;
  /** The player's speed, m/s. */
  speed: number;
  /** The nearest racer still in it, m (Infinity: none). */
  gap: number;
  /** Someone's already won. */
  won: boolean;
}

/** Does the player join the race? */
export function joinsRace(c: JoinCheck): boolean {
  return !c.won && c.leg >= 0 && c.legs - c.leg >= JOIN_LEGS_LEFT && c.speed >= JOIN_SPEED && c.gap <= JOIN_GAP;
}
