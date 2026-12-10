/**
 * Who's behind the wheel: every traffic driver rolls a trait when it joins
 * the street (game/population.ts), and the lane driver (systems/laneDriver.ts)
 * reads its tuning when asked to (ordinary traffic through heat.drive; a
 * scene's, a chase's, the police's or anyone urgent, panicking or raging
 * drives as a normal driver). Most are ordinary; the rest are speeders,
 * Sunday drivers, hotheads and people on their phones. Pure: tested in
 * tests/driverTraits.test.ts.
 */

export type DriverTrait = 'normal' | 'speeder' | 'cautious' | 'hothead' | 'distracted';

/** What share of traffic drives each way (sums to 1). */
export const TRAIT_SHARES: ReadonlyArray<readonly [DriverTrait, number]> = [
  ['normal', 0.55],
  ['speeder', 0.12],
  ['cautious', 0.12],
  ['hothead', 0.1],
  ['distracted', 0.11],
];

export interface TraitTune {
  /** × the driver's cruise speed. */
  cruise: number;
  /** × its corner speed. */
  turn: number;
  /** × the following gap it keeps (its time headway). */
  gap: number;
  /** The braking it judges an amber by, m/s²: lower runs more of them, higher stops for more. */
  amber: number;
  /** × the braking it eases to a light with (lower: starts braking earlier). */
  ease: number;
  /** A beat before pulling off once free to go after a stop (green, the car ahead gone), s. */
  react: readonly [number, number];
  /** Held up by the player this long: a honk, s. */
  honkPlayer: number;
  /** Stuck at a green behind someone who hasn't moved off: a honk after this long, s. */
  honkDawdler: number;
  /** Held well under its pace behind a slower car this long: a honk, s. */
  honkSlow: number;
  /** Wanders this far either side of the lane line, m. */
  drift: number;
  /** Passes slow traffic mid-block through the oncoming lane when it's clear. */
  overtakes: boolean;
  /** Hit hard by the player: the share that panic, then rage (the rest bail out). */
  hit: readonly [number, number];
}

export const TRAITS: Readonly<Record<DriverTrait, TraitTune>> = {
  normal: { cruise: 1, turn: 1, gap: 1, amber: 7, ease: 1, react: [0, 0], honkPlayer: 1.5, honkDawdler: 2.5, honkSlow: 12, drift: 0, overtakes: false, hit: [0.55, 0.25] },
  // Runs ambers it could stop for (still over the line well inside the 2 s amber), sits close, passes.
  speeder: { cruise: 1.25, turn: 1.15, gap: 0.6, amber: 4.5, ease: 1.3, react: [0, 0], honkPlayer: 1, honkDawdler: 1.2, honkSlow: 4, drift: 0, overtakes: true, hit: [0.45, 0.4] },
  // A Sunday driver: slow, brakes early, never honks, takes its time off the line.
  cautious: { cruise: 0.7, turn: 0.75, gap: 1.5, amber: 10, ease: 0.7, react: [1.5, 2.5], honkPlayer: 4, honkDawdler: Infinity, honkSlow: Infinity, drift: 0, overtakes: false, hit: [0.55, 0.05] },
  // Tailgates, leans on the horn at anyone in the way, and comes after you if you hit it.
  hothead: { cruise: 1.1, turn: 1.05, gap: 0.55, amber: 6, ease: 1.2, react: [0, 0], honkPlayer: 0.5, honkDawdler: 0.7, honkSlow: 2, drift: 0, overtakes: false, hit: [0.2, 0.7] },
  // On their phone: wanders in the lane and is late away (the accidents scene's favourite rammer).
  distracted: { cruise: 0.95, turn: 0.9, gap: 1, amber: 7, ease: 1, react: [1, 3], honkPlayer: 2.5, honkDawdler: Infinity, honkSlow: Infinity, drift: 0.45, overtakes: false, hit: [0.5, 0.1] },
};

/** The trait for a roll `r` in [0, 1). */
export function rollTrait(r: number): DriverTrait {
  let acc = 0;
  for (const [t, share] of TRAIT_SHARES) {
    acc += share;
    if (r < acc) return t;
  }
  return 'normal';
}

/** A beat before pulling off for `trait`, from a roll `r` in [0, 1), s (0 for most). */
export function reactDelay(trait: DriverTrait, r: number): number {
  const [lo, hi] = TRAITS[trait].react;
  return lo + r * (hi - lo);
}

/** Who'd start a row on the road: a hothead first, then a speeder; anyone else only now and then (scenes/roadRage.ts). */
export function rageWeight(trait: DriverTrait): number {
  return trait === 'hothead' ? 1 : trait === 'speeder' ? 0.6 : trait === 'normal' ? 0.12 : 0;
}
