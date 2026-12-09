/**
 * How far through the game a save is: one completion figure over the story,
 * the activities and the collectibles, for the PROGRESS page. Pure,
 * unit-tested. The story's share is the main story's (KEEP IT LOUD); the
 * Night Shift side story is shown on its own and isn't weighted. A part
 * the map doesn't have (no races, no export bay) is left out and the rest
 * share its weight.
 */
import type { Medal, SaveData } from './progressSave';

/** Each part's share of 100% (missions: the main story's jobs). */
export const COMPLETION_WEIGHTS = {
  missions: 0.3,
  frenzies: 0.15,
  packages: 0.15,
  races: 0.15,
  exports: 0.1,
  taxi: 0.1,
  chaosRun: 0.05,
} as const;

/** Fares that count as having done the taxi job. */
export const TAXI_GOAL = 10;
/** A medal's worth toward completing a race or the Chaos Run. */
export const MEDAL_WORTH: Readonly<Record<Medal, number>> = { bronze: 1 / 3, silver: 2 / 3, gold: 1 };

export interface CompletionTotals {
  /** The main story's job ids (a save's other ids, the Night Shift's, don't count). */
  missions: readonly string[];
  frenzies: number;
  packages: number;
  /** Race ids. */
  races: readonly string[];
  /** Orders on an export list (0: the map has no export bay). */
  exportOrders: number;
  /** The map has taxi fares and the Chaos Run (the grid city's; default true). */
  taxi?: boolean;
  chaosRun?: boolean;
}

/** Does the map have part `k` (totals of none, or a mode it doesn't run)? */
function hasPart(t: CompletionTotals, k: keyof typeof COMPLETION_WEIGHTS): boolean {
  switch (k) {
    case 'missions':
      return t.missions.length > 0;
    case 'frenzies':
      return t.frenzies > 0;
    case 'packages':
      return t.packages > 0;
    case 'races':
      return t.races.length > 0;
    case 'exports':
      return t.exportOrders > 0;
    case 'taxi':
      return t.taxi !== false;
    case 'chaosRun':
      return t.chaosRun !== false;
  }
}

/** Each part's progress, 0..1. */
export function completionParts(s: SaveData, t: CompletionTotals): Record<keyof typeof COMPLETION_WEIGHTS, number> {
  const frac = (n: number, of: number) => (of > 0 ? Math.min(1, n / of) : 0);
  const medal = (id: string) => {
    const m = s.medals[id];
    return m ? MEDAL_WORTH[m] : 0;
  };
  return {
    missions: frac(passedOf(s, t.missions), t.missions.length),
    frenzies: frac(s.frenzies.length, t.frenzies),
    packages: frac(s.packages.length, t.packages),
    races: t.races.length ? t.races.reduce((sum, id) => sum + medal(id), 0) / t.races.length : 0,
    exports: s.exports.lists > 0 ? 1 : frac(s.exports.done.length, t.exportOrders),
    taxi: frac(s.stats.fares, TAXI_GOAL),
    chaosRun: medal('chaosRun'),
  };
}

/** Overall completion, 0..1. */
export function completion(s: SaveData, t: CompletionTotals): number {
  const parts = completionParts(s, t);
  let sum = 0;
  let of = 0;
  for (const k of Object.keys(COMPLETION_WEIGHTS) as Array<keyof typeof COMPLETION_WEIGHTS>) {
    if (!hasPart(t, k)) continue;
    sum += COMPLETION_WEIGHTS[k] * parts[k];
    of += COMPLETION_WEIGHTS[k];
  }
  return of > 0 ? Math.min(1, sum / of) : 0;
}

/** How many of `ids` (an arc's jobs) the save has passed. */
export function passedOf(s: SaveData, ids: readonly string[]): number {
  let n = 0;
  for (const id of ids) if (s.missions.includes(id)) n++;
  return n;
}
