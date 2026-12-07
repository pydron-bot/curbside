/**
 * The rules behind NPC road rage (game/scenes/roadRage.ts): who starts one,
 * how it goes (words, blows, or a chase), how close the one in a temper
 * sits on the other's bumper, and when a chase is given up. Pure: tested in
 * tests/roadRage.test.ts.
 */
import { rageWeight, type DriverTrait } from './driverTraits';

/** Words by the cars; words then fists; or the one in front flees and gets chased. */
export type RageOutcome = 'argue' | 'blows' | 'chase';

/** Chase, then blows, shares by the trait of the one who starts it (the rest just argue). */
const OUTCOMES: Readonly<Record<DriverTrait, readonly [number, number]>> = {
  hothead: [0.35, 0.3],
  speeder: [0.4, 0.15],
  normal: [0.15, 0.15],
  cautious: [0, 0.05],
  distracted: [0.1, 0.1],
};

/** How a row started by a driver of `trait` goes, from a roll `r` in [0, 1). */
export function rageOutcome(trait: DriverTrait, r: number): RageOutcome {
  const [chase, blows] = OUTCOMES[trait];
  return r < chase ? 'chase' : r < chase + blows ? 'blows' : 'argue';
}

/**
 * How good a pick `trait` is to start one (0: never): hotheads first, then
 * speeders; on screen counts triple, so the player sees it. `r` in [0, 1)
 * breaks ties.
 */
export function rageScore(trait: DriverTrait, inView: boolean, r: number): number {
  return rageWeight(trait) * (inView ? 3 : 1) * (0.5 + r);
}

/** The one in a temper sits this close on the other's bumper (nose to tail), m. */
export const TAIL_GAP = 2.5;
/** ...closing on it no faster than this over its speed, m/s. */
const TAIL_CLOSE = 5;

/** The speed that holds TAIL_GAP behind a car `gap` m ahead going `ahead` m/s (never backwards). */
export function tailWant(gap: number, ahead: number): number {
  return Math.max(0, Math.min(ahead + TAIL_CLOSE, ahead + (gap - TAIL_GAP) * 1.2));
}

/** A chase lasts this long at most, s; it's given up once the other's this far ahead, m. */
export const CHASE_FOR = [14, 22] as const;
export const CHASE_LOSE = 80;

/** Give the chase up: out of time, or left behind. */
export function chaseOver(age: number, limit: number, gap: number): boolean {
  return age > limit || gap > CHASE_LOSE;
}
