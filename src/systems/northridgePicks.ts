/**
 * The owner's picks' behaviour on Northridge (docs/systems/northridge.md
 * *The picks*), the parts that are pure: the drive-in's film, when the
 * plough runs, the hunting season and Bigfoot's sighting. main.ts wires
 * them (game/northridgeScenes.ts runs the plough and the hunters,
 * render/northridgeLook.ts draws the film, the plough's beacons and
 * Bigfoot). No three.js.
 */
import { SUNSET } from '../render/timeOfDay';

// --- The drive-in ---

/** The film shows from dusk till the small hours. */
export function filmShowing(hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return h >= SUNSET - 0.3 || h < 2.5;
}

/** A shot's look: one of these colours (linear), held for a few seconds. */
const SHOTS: ReadonlyArray<readonly [number, number, number]> = [
  [0.55, 0.65, 0.9],
  [0.9, 0.7, 0.45],
  [0.4, 0.75, 0.5],
  [0.85, 0.45, 0.4],
  [0.7, 0.7, 0.75],
  [0.3, 0.4, 0.8],
];

const hash = (n: number): number => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * The screen's light `t` s into the evening: the shot's colour into `out`
 * and its brightness (0..1.2), cutting to a new shot every 2.5 to 7 s, with
 * the projector's flicker and now and then a dark cut.
 */
export function filmFrame(t: number, out: { r: number; g: number; b: number }): number {
  // Shots of 2.5..7 s: walk whole 7 s slots, each split once at a hashed point.
  const slot = Math.floor(t / 7);
  const cut = 2.5 + hash(slot) * 2;
  const shot = slot * 2 + (t - slot * 7 < cut ? 0 : 1);
  const c = SHOTS[Math.floor(hash(shot + 0.5) * SHOTS.length)];
  out.r = c[0];
  out.g = c[1];
  out.b = c[2];
  const into = t - slot * 7 - (shot % 2 ? cut : 0);
  // A dark beat at a fade now and then; otherwise a gentle flicker.
  const fade = hash(shot + 0.25) < 0.15 ? Math.min(1, into / 0.6) : 1;
  return fade * (0.95 + 0.05 * Math.sin(t * 47) + 0.2 * hash(shot + 0.75));
}

// --- The water-bomber ---

/** The share of Northridge's flyovers that are the water-bomber (render/flyovers.ts bombers). */
export const WATER_BOMBERS = 0.4;

// --- The snowplough ---

/** The plough runs while it snows and after, until the snow on the ground is nearly gone. */
export function ploughWanted(snow: number, cover: number): boolean {
  return snow > 0.2 || cover > 0.15;
}

// --- The hunting season ---

/** The season: the first OPEN_DAYS of every SEASON_DAYS game days (the first day of a run is in season). */
export const SEASON_DAYS = 5;
export const OPEN_DAYS = 3;

/** Are the hunters out (in season, by day)? */
export function huntersOut(day: number, hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return ((day % SEASON_DAYS) + SEASON_DAYS) % SEASON_DAYS < OPEN_DAYS && h >= 6.5 && h < 17.5;
}

/** Counts game days from the clock's hour (a new day each time it wraps past midnight). */
export class DayCount {
  day = 0;
  private last = -1;

  step(hour: number): number {
    if (this.last >= 0 && hour < this.last - 12) this.day++;
    this.last = hour;
    return this.day;
  }
}

// --- Bigfoot ---

/** The dusk it may be seen in, hours. */
export const BIGFOOT_FROM = SUNSET - 0.8;
export const BIGFOOT_TO = SUNSET + 0.9;
/** The chance a dusk has a sighting at all. */
export const BIGFOOT_CHANCE = 0.35;
/** It stands looking back this long, s, then walks into the trees this long, s, at this pace, m/s. */
const WATCH = 4;
const WALK = 9;
const PACE = 1.3;
/** Closer than this it turns and goes at once, m. */
const SPOOK = 9;
/** Get within this of it while it's there: SIGHTING, m. */
export const SIGHTING_RANGE = 14;

export type BigfootPhase = 'away' | 'watch' | 'walk';

/** Where it steps out: a spot at the forest's edge near (x, z), and the heading back into the trees (null: none here). */
export type EdgeFinder = (x: number, z: number, out: { x: number; z: number; heading: number }) => boolean;

/**
 * One rare sighting a dusk at most: at a forest edge near the player (out
 * where they'd see it), it stands looking back over its shoulder, then
 * walks off into the trees and is gone. Getting close while it's there pays
 * SIGHTING (once).
 */
export class Bigfoot {
  phase: BigfootPhase = 'away';
  x = 0;
  z = 0;
  heading = 0;
  /** Its stride, 0..1 (the pose swaps half way). */
  stride = 0;
  private t = 0;
  private seen = false;
  /** The day whose dusk was rolled for, and when in it (sim hour) it's due; -1: none tonight. */
  private rolled = -1;
  private due = -1;
  private readonly spot = { x: 0, z: 0, heading: 0 };

  constructor(private readonly rand: () => number) {}

  /** Per sim step: returns true the moment the player earns SIGHTING. */
  step(dt: number, day: number, hour: number, px: number, pz: number, edge: EdgeFinder, outside: boolean): boolean {
    if (this.phase === 'away') {
      const h = ((hour % 24) + 24) % 24;
      if (h < BIGFOOT_FROM || h > BIGFOOT_TO) return false;
      if (this.rolled !== day) {
        this.rolled = day;
        this.due = this.rand() < BIGFOOT_CHANCE ? BIGFOOT_FROM + this.rand() * (BIGFOOT_TO - BIGFOOT_FROM - 0.4) : -1;
      }
      if (this.due < 0 || h < this.due || !outside) return false;
      if (!edge(px, pz, this.spot)) return false;
      this.show(this.spot.x, this.spot.z, this.spot.heading, px, pz);
      this.due = -1;
      return false;
    }
    this.t += dt;
    const d = Math.hypot(px - this.x, pz - this.z);
    if (this.phase === 'watch') {
      // Looking back at whoever's there.
      if (this.t > WATCH || d < SPOOK) {
        this.phase = 'walk';
        this.t = 0;
      }
    } else {
      this.x += Math.sin(this.heading) * PACE * dt;
      this.z += Math.cos(this.heading) * PACE * dt;
      this.stride = (this.stride + dt * 0.9) % 1;
      if (this.t > WALK) this.phase = 'away';
    }
    if (!this.seen && this.phase !== 'away' && d < SIGHTING_RANGE) {
      this.seen = true;
      return true;
    }
    return false;
  }

  /** Put it at (x, z) looking toward (px, pz), to walk off along `heading` (the TEST menu, the dusk roll). */
  show(x: number, z: number, heading: number, px: number, pz: number): void {
    this.phase = 'watch';
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.look = Math.atan2(px - x, pz - z);
    this.t = 0;
    this.seen = false;
  }

  /** While it watches: which way it's looking (at the player as it appeared). */
  look = 0;

  reset(): void {
    this.phase = 'away';
    this.rolled = -1;
    this.due = -1;
  }
}

/**
 * A forest edge for Bigfoot near (px, pz): `tries` spots 13–19 m off in
 * view (`inView`), clear ground under it (`open`) with trees behind it
 * (`trees`, 4–9 m further out); heading out, away from the player.
 */
export function forestEdge(
  px: number,
  pz: number,
  rand: () => number,
  open: (x: number, z: number) => boolean,
  trees: (x: number, z: number) => boolean,
  inView: (x: number, z: number) => boolean,
  out: { x: number; z: number; heading: number },
  tries = 24,
): boolean {
  for (let i = 0; i < tries; i++) {
    const a = rand() * Math.PI * 2;
    const r = 13 + rand() * 6;
    const dx = Math.sin(a), dz = Math.cos(a);
    const x = px + dx * r, z = pz + dz * r;
    if (!inView(x, z) || !open(x, z)) continue;
    if (!trees(x + dx * 5, z + dz * 5) && !trees(x + dx * 8, z + dz * 8)) continue;
    out.x = x;
    out.z = z;
    out.heading = a;
    return true;
  }
  return false;
}
