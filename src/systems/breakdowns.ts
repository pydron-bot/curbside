/**
 * The rules behind a breakdown (game/scenes/breakdowns.ts): where it stops,
 * how hard its bonnet steams as it goes, what its driver's doing while
 * they wait, and when the tow's called. Pure: tested in tests/roadRage.test.ts.
 */

/** Dead in the lane where it is, or limped in against the parked cars. */
export type BreakdownStyle = 'dead' | 'kerb';

/** Half stop dead, half limp to the kerb. */
export function breakdownStyle(r: number): BreakdownStyle {
  return r < 0.5 ? 'dead' : 'kerb';
}

/** Steam puffs a second from the bonnet `age` s after it stopped: a gush, easing off, gone after STEAM_FOR. */
export const STEAM_FOR = 70;
export function steamRate(age: number): number {
  if (age < 0 || age >= STEAM_FOR) return 0;
  if (age < 8) return 12;
  return Math.max(2, 12 - (age - 8) * 0.3) * (1 - Math.max(0, age - 50) / (STEAM_FOR - 50));
}

/** What the driver's doing: peering under the bonnet, waving the traffic round, or kicking a tyre. */
export type BreakdownBeat = 'bonnet' | 'wave' | 'kick';

/** One round of it, s. */
const ROUND = 9;
/** A tyre-kicker kicks this far into the wait, for this long, s. */
export const KICK_AT = 12;
export const KICK_FOR = 2;

/** What the driver does `t` s into the wait (`kicks`: one who kicks a tyre, once). */
export function driverBeat(t: number, kicks: boolean): BreakdownBeat {
  if (kicks && t >= KICK_AT && t < KICK_AT + KICK_FOR) return 'kick';
  const u = t % ROUND;
  return u >= 4 && u < 7 ? 'wave' : 'bonnet';
}

/** The tow's asked for this long after the driver's out, s. */
export const TOW_AFTER = [16, 28] as const;
