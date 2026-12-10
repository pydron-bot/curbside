/**
 * How far through the game a save is: one completion figure over the story,
 * the activities and the collectibles, for the PROGRESS page. Pure,
 * unit-tested. The story's share is the main story's (KEEP IT LOUD); the
 * Night Shift side story is shown on its own and isn't weighted. A part
 * the map doesn't have (no races, no export bay) is left out and the rest
 * share its weight. Every map saves apart (worldSaveKey), so what's done
 * on one map counts toward that map's completion only.
 */
import type { MapFile } from '../world/mapFile';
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
  /** The map runs taxi fares and the Chaos Run (roadParts; default true). */
  taxi?: boolean;
  chaosRun?: boolean;
}

/**
 * The parts any map with roads has, not its content: taxi fares (a taxi
 * in traffic on a road anyone drives) and the Chaos Run (its car starts in
 * a lane on the ground). The grid city (no map file) has both.
 */
export function roadParts(map: Pick<MapFile, 'roads'> | null): { taxi: boolean; chaosRun: boolean } {
  if (!map) return { taxi: true, chaosRun: true };
  const open = map.roads.edges.filter((e) => !e.access);
  return { taxi: open.length > 0, chaosRun: open.some((e) => !e.deck) };
}

/** The parts that count toward a map's 100%, in COMPLETION_WEIGHTS' order (PROGRESS's breakdown). */
export function countedParts(t: CompletionTotals): Array<keyof typeof COMPLETION_WEIGHTS> {
  return (Object.keys(COMPLETION_WEIGHTS) as Array<keyof typeof COMPLETION_WEIGHTS>).filter((k) => hasPart(t, k));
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
  for (const k of countedParts(t)) {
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

/** PROGRESS's names for the parts. */
export const PART_NAMES: Readonly<Record<keyof typeof COMPLETION_WEIGHTS, string>> = {
  missions: 'Main story',
  frenzies: 'Frenzies',
  packages: 'Hidden packages',
  races: 'Race medals',
  exports: 'Export list',
  taxi: `Taxi fares (${TAXI_GOAL})`,
  chaosRun: 'Chaos Run medal',
};

/** What counts toward this map's 100%: each part, its share of it (0..1) and how far it is (0..1). */
export function completionBreakdown(s: SaveData, t: CompletionTotals): Array<{ part: keyof typeof COMPLETION_WEIGHTS; share: number; done: number }> {
  const parts = completionParts(s, t);
  const counted = countedParts(t);
  const of = counted.reduce((sum, k) => sum + COMPLETION_WEIGHTS[k], 0);
  return counted.map((k) => ({ part: k, share: COMPLETION_WEIGHTS[k] / of, done: parts[k] }));
}
