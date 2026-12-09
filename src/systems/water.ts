/**
 * Cars in the sea and people swimming (Low Key). A car whose middle runs off
 * into deep water (past the shallows: `wet` here is the world's `deep`) slows hard, its driver bails out, it settles and sinks over
 * SINK_SECONDS and is gone. Someone in the water swims: slow, low in it
 * (SWIM_DEPTH: only the head and shoulders over the surface), back to shore.
 * Pure: the world says where it's wet; main.ts wires the rest.
 */
import type { PedSpec } from '../entities/pedestrian';

/** Swimming: slower than walking, sluggish to start and turn. */
export const SWIM: PedSpec = { walkSpeed: 2, runSpeed: 3.2, accel: 5, turnRate: 6 };
/** A swimmer's body sits this far down: the sea's surface (y = 0) hides the rest, m. */
export const SWIM_DEPTH = 1.2;
/** Wading in, the body goes down this much per metre past the waterline, to SWIM_DEPTH, m/m. */
const WADE_SLOPE = 0.5;
/**
 * Wading: in the water up to here past the shoreline, m (waist-deep), you're still on your feet, slowed
 * (WADE), and can aim, shoot and punch; further out you swim.
 */
export const WADE_OUT = 2;
export const WADE: PedSpec = { walkSpeed: 1.8, runSpeed: 3.8, accel: 12, turnRate: 10 };

/** Swimming at (x, z) on floor `floor` (up on a bridge you're dry), not just wading. `wet` and `shore` as for standHeight. */
export function swimsAt(w: { wet(x: number, z: number, y?: number): boolean; shore(x: number, z: number): number }, x: number, z: number, floor = 0): boolean {
  return w.wet(x, z, floor) && w.shore(x, z) < -WADE_OUT;
}

/**
 * Where someone's feet are drawn at (x, z) on Low Key, m: up on a bridge or
 * an overpass (`floor`, world/decks.ts), up on a pier's deck, down in the
 * sea (deeper the further out, to SWIM_DEPTH), else 0. `wet` and `deck`
 * are the world's (world/islandWater.ts), `shore` its signed distance to
 * the coast (negative at sea).
 */
export function standHeight(
  w: { wet(x: number, z: number): boolean; deck(x: number, z: number): boolean; shore(x: number, z: number): number },
  deckTop: number,
  x: number,
  z: number,
  floor = 0,
): number {
  if (floor > 0) return floor;
  if (w.deck(x, z)) return deckTop;
  if (!w.wet(x, z)) return 0;
  return -Math.min(SWIM_DEPTH, Math.max(0.15, -w.shore(x, z) * WADE_SLOPE));
}

/** A car's time from hitting the water to gone, s. */
export const SINK_SECONDS = 5;
/** How deep it's drawn by then, m (well under the surface). */
export const SINK_DEPTH = 2.4;
/** The driver gets out this long after the car hits the water, s. */
export const BAIL_AFTER = 0.6;
/** Water slows a car this much per second (velocity × e^−k·dt). */
const WATER_DRAG = 2.2;

export interface SinkSim {
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  yawRate: number;
  airborne: boolean;
  /** The floor it's on (a deck's height; 0 or left out on the ground). */
  floor?: number;
}

export interface Wet {
  /** `y`: the floor the car's on (a bridge's deck is dry over the water). */
  wet(x: number, z: number, y?: number): boolean;
}

export interface SinkHooks<V> {
  /** It just hit the water. */
  splash(v: V): void;
  /** Its driver should get out (fires once, BAIL_AFTER in). */
  bail(v: V): void;
  /** It's sunk: take it off the map. */
  gone(v: V): void;
}

export class Sinking<V extends { sim: SinkSim }> {
  private readonly time = new Map<V, number>();

  constructor(private readonly water: Wet) {}

  /** Has `v` gone in (sinking, out of play)? */
  sinking(v: V): boolean {
    return this.time.has(v);
  }

  /** How far down to draw `v`, m (0 when afloat on land). */
  depth(v: V): number {
    const t = this.time.get(v);
    if (t === undefined) return 0;
    const k = Math.min(1, t / SINK_SECONDS);
    // Bobs at the surface a moment, then goes down faster.
    return SINK_DEPTH * k * k;
  }

  step(vehicles: readonly V[], dt: number, hooks: SinkHooks<V>): void {
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const s = v.sim;
      let t = this.time.get(v);
      // Back on dry land: recycled into traffic somewhere else (the pool reuses cars).
      if (t !== undefined && !this.water.wet(s.x, s.z, s.floor)) {
        this.time.delete(v);
        t = undefined;
      }
      if (t === undefined) {
        // Still flying over it (a jump off a pier) or on land.
        if (s.airborne || s.y > 0.05 || !this.water.wet(s.x, s.z, s.floor)) continue;
        t = 0;
        hooks.splash(v);
      }
      const before = t;
      t += dt;
      this.time.set(v, t);
      const drag = Math.exp(-WATER_DRAG * dt);
      s.vx *= drag;
      s.vz *= drag;
      s.yawRate *= drag;
      if (before < BAIL_AFTER && t >= BAIL_AFTER) hooks.bail(v);
      if (t >= SINK_SECONDS) {
        this.time.delete(v);
        hooks.gone(v);
      }
    }
  }

  /** Forget a car that left the world some other way (recycled, a fresh run). */
  forget(v: V): void {
    this.time.delete(v);
  }

  reset(): void {
    this.time.clear();
  }
}
