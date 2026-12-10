/**
 * CHECKPOINT RACES: courses through the map's roads, authored as checkpoint
 * lists in its content (game/content.ts; the City's are on its crossings,
 * world (ix·64, iz·64)). Drive into the chequered start in a car, 3-2-1, then
 * through each checkpoint in turn; medals are against a developer time
 * computed from the course (straights at speed, a cost per corner) and
 * scaled for the car. Pure logic, unit-tested.
 */
import type { Medal } from '../progressSave';
import { len2 } from '../../core/len';
import { content } from '../content';

export interface RaceDef {
  id: string;
  name: string;
  /** The start, then the checkpoints, world (x, z); the last is the finish. */
  points: ReadonlyArray<readonly [number, number]>;
  /** Where the car lines up: in the lane just short of the start, facing the first leg. */
  start: { x: number; z: number; heading: number };
  /** The way each point's line faces (the road's there, the way the race goes). */
  headings: readonly number[];
  /** Each leg's length by road, m (points[i] to points[i + 1]). */
  legs: readonly number[];
  /** The sports car's developer time, s (else worked out from the course). */
  par?: number;
}

/** The map's races (its content). */
export const RACES: readonly RaceDef[] = content().races;

/** Pass a checkpoint within this distance of the crossing's centre, m. */
export const CHECKPOINT_RADIUS = 10;
/** Start: stop in the chequered box (this close to the start), m. */
export const START_RADIUS = 7;
export const RACE_COUNTDOWN = 3;
/** Medal times as multiples of the developer time. */
export const MEDAL_FACTORS: Readonly<Record<Medal, number>> = { gold: 1.05, silver: 1.2, bronze: 1.4 };
export const MEDAL_PAY: Readonly<Record<Medal, number>> = { gold: 800, silver: 400, bronze: 200 };
/** Slower than this × the developer time and the race is lost. */
export const GIVE_UP_FACTOR = 2.5;
/** Developer pace: straights at this speed (m/s), plus a cost per corner (s) and the launch. */
const DEV_SPEED = 36;
const DEV_CORNER = 1.2;
const DEV_LAUNCH = 2;

/** A turn of more than this at a checkpoint is a corner, rad. */
const CORNER = 0.3;

/** Course length, m. */
export function courseLength(r: RaceDef): number {
  let d = 0;
  for (const l of r.legs) d += l;
  return d;
}

/** Corners on the course (a change of direction at a checkpoint). */
export function courseCorners(r: RaceDef): number {
  let n = 0;
  for (let i = 1; i < r.points.length - 1; i++) {
    const a = legHeading(r.points[i - 1], r.points[i]);
    const b = legHeading(r.points[i], r.points[i + 1]);
    if (Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) > CORNER) n++;
  }
  return n;
}

/** The car the developer pace above is for: the sports car's top speed (m/s) and cornering grip. */
const PACE_TOP = 42;
const PACE_GRIP = 26;

/**
 * How much longer a course takes in a car than in the sports car (1 for
 * it), so gold is in reach in any car: fitted to a clean bot's times in all
 * nineteen (tests/raceDevTime.test.ts, corners at a speed set by the car's
 * grip), top speed counting for more than grip (acceleration hardly
 * mattered). A sedan ×1.22, a bus ×1.81.
 */
export function carPace(spec: { maxSpeed: number; latAccel: number }): number {
  return (PACE_TOP / spec.maxSpeed) ** 0.56 * (PACE_GRIP / spec.latAccel) ** 0.3;
}

/** The developer time for a course in a car of `pace` (carPace), s (one decimal). */
export function devTime(r: RaceDef, pace = 1): number {
  const par = r.par ?? DEV_LAUNCH + courseLength(r) / DEV_SPEED + courseCorners(r) * DEV_CORNER;
  return Math.round(par * pace * 10) / 10;
}

export function raceMedal(time: number, dev: number): Medal | null {
  if (time <= dev * MEDAL_FACTORS.gold) return 'gold';
  if (time <= dev * MEDAL_FACTORS.silver) return 'silver';
  if (time <= dev * MEDAL_FACTORS.bronze) return 'bronze';
  return null;
}

/** The heading from point a toward point b (vehicle convention). */
export function legHeading(a: readonly [number, number], b: readonly [number, number]): number {
  return Math.atan2(b[0] - a[0], b[1] - a[1]);
}

export type RacePhase = 'countdown' | 'live' | 'finished' | 'failed';

/** One attempt at a course. Checkpoints are points[1..]; the last one is the finish. */
export class RaceRun {
  phase: RacePhase = 'countdown';
  countdown = RACE_COUNTDOWN;
  time = 0;
  /** Index into def.points of the checkpoint to reach next. */
  next = 1;
  dev: number;

  /** `pace`: the car's carPace (its dev time is the sports car's times this). */
  constructor(
    readonly def: RaceDef,
    pace = 1,
  ) {
    this.dev = devTime(def, pace);
  }

  /**
   * The player is now in a car of `pace`: the dev time is the fastest car's
   * of the run, so a bus on the line swapped for a sports car isn't a free gold.
   */
  takeCar(pace: number): void {
    const d = devTime(this.def, pace);
    if (d < this.dev) this.dev = d;
  }

  get checkpoints(): number {
    return this.def.points.length - 1;
  }

  /** Checkpoints passed so far. */
  get passed(): number {
    return this.next - 1;
  }

  /**
   * Advance with the car at (x, z). Returns 'checkpoint' or 'finish' on a
   * pass this step, 'timeout' when it's hopeless, else null.
   */
  step(dt: number, x: number, z: number): 'checkpoint' | 'finish' | 'timeout' | null {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) this.phase = 'live';
      return null;
    }
    if (this.phase !== 'live') return null;
    this.time += dt;
    const n = this.def.points[this.next];
    if (len2(x - n[0], z - n[1]) < CHECKPOINT_RADIUS) {
      this.next++;
      if (this.next >= this.def.points.length) {
        this.phase = 'finished';
        return 'finish';
      }
      return 'checkpoint';
    }
    if (this.time > this.dev * GIVE_UP_FACTOR) {
      this.phase = 'failed';
      return 'timeout';
    }
    return null;
  }

  fail(): void {
    if (this.phase === 'countdown' || this.phase === 'live') this.phase = 'failed';
  }
}

/** Race time as "1:02.3". */
export function formatRaceTime(t: number): string {
  const tenths = Math.max(0, Math.floor(t * 10));
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${tenths % 10}`;
}
