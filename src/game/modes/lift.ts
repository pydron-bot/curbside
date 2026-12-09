/**
 * A LIFT (docs/systems/npc-actions.md *A lift*): driving about, now and
 * then someone fond of the player waves them down. Stop beside them and
 * they get in; drive them home (or to work) before they give up on you
 * and they pay a tip and like you more. Bail-outs as a taxi's: the police
 * on you (2★) or the car knocked about. Pure rules, unit-tested;
 * liftMode.ts does the rest.
 */
import type { Mood } from '../islanderMemory';
import { len2 } from '../../core/len';
import { BAIL_STARS, PICKUP_HOLD, PICKUP_RANGE, PICKUP_SPEED } from './taxi';

/** Trips run this far (straight line), m: nearer they'd walk, further they'd get the bus. */
export const LIFT_TRIP = [150, 900] as const;
/** Someone asks this long after the last ask (or getting in a car), s. */
export const LIFT_EVERY = [70, 150] as const;
export const LIFT_FIRST = 40;
/** Nobody stops in this long and they give up waving, s. */
export const ASK_PATIENCE = 25;
/** Drop-off: this close to their door, m, below this speed, m/s. */
export const LIFT_DROP = 22;
export const LIFT_DROP_SPEED = 3;
/** They get out if the car loses this share of its health on the way. */
export const LIFT_BAIL_DAMAGE = 0.35;
/** Attitude on getting them there, and on the trip going wrong. */
export const LIFT_FOND = 10;
export const LIFT_SOUR = -6;

/** Who asks for a lift: fans mostly, the fond sometimes. */
export function asksForLift(mood: Mood | null): number {
  return mood === 'fan' ? 0.8 : mood === 'warm' ? 0.3 : 0;
}

/** Seconds before they give up on the player and ask to get out. */
export function liftTime(dist: number): number {
  return Math.round(40 + dist / 7);
}

/** Their tip for `dist` m: $20–60, in fives. */
export function liftTip(dist: number): number {
  return Math.min(60, 5 * Math.round((20 + dist * 0.05) / 5));
}

export type LiftPhase = 'idle' | 'asked' | 'trip';
export type LiftOutcome = 'arrived' | 'bailed' | 'late' | 'left';

export interface LiftInput {
  /** The player is driving a car a lift can be given in, free to (free roam, nothing else on). */
  able: boolean;
  x: number;
  z: number;
  speed: number;
  /** The car's health, 0..1. */
  health: number;
  stars: number;
  /** Where the one asking stands (asked), or null if they're gone. */
  asker: { x: number; z: number } | null;
}

/**
 * idle → (time to ask) asked → (stopped beside them) trip → arrived or
 * not → idle. The glue picks who asks and where to; this keeps the rules.
 */
export class LiftDuty {
  phase: LiftPhase = 'idle';
  askIn = LIFT_FIRST;
  waited = 0;
  held = 0;
  readonly dest = { x: 0, z: 0 };
  dist = 0;
  timeLeft = 0;
  healthAtPickup = 1;

  constructor(private readonly rand: () => number) {}

  /** One step: 'wantAsk' (find someone: asked()), 'board' (they're in: startTrip()), 'lapsed', an outcome, or null. */
  step(dt: number, i: LiftInput): 'wantAsk' | 'board' | 'lapsed' | LiftOutcome | null {
    switch (this.phase) {
      case 'idle':
        if (!i.able || i.stars > 0) return null;
        if ((this.askIn -= dt) > 0) return null;
        this.askIn = 3; // nobody about: try again shortly
        return 'wantAsk';
      case 'asked': {
        if (!i.able || i.stars > 0 || !i.asker || (this.waited += dt) > ASK_PATIENCE) return this.idle('lapsed');
        const near = len2(i.x - i.asker.x, i.z - i.asker.z) < PICKUP_RANGE && i.speed < PICKUP_SPEED;
        this.held = near ? this.held + dt : 0;
        return this.held >= PICKUP_HOLD ? 'board' : null;
      }
      case 'trip':
        if (!i.able) return this.idle('left');
        if (this.healthAtPickup - i.health > LIFT_BAIL_DAMAGE || i.stars >= BAIL_STARS) return this.idle('bailed');
        if ((this.timeLeft -= dt) <= 0) return this.idle('late');
        if (len2(i.x - this.dest.x, i.z - this.dest.z) < LIFT_DROP && i.speed < LIFT_DROP_SPEED) return this.idle('arrived');
        return null;
    }
  }

  asked(): void {
    this.phase = 'asked';
    this.waited = 0;
    this.held = 0;
  }

  /** They're in: to (x, z), `dist` m away. */
  startTrip(x: number, z: number, dist: number, health: number): void {
    this.phase = 'trip';
    this.dest.x = x;
    this.dest.z = z;
    this.dist = dist;
    this.timeLeft = liftTime(dist);
    this.healthAtPickup = health;
  }

  private idle<T extends 'lapsed' | LiftOutcome>(why: T): T {
    this.phase = 'idle';
    this.askIn = LIFT_EVERY[0] + this.rand() * (LIFT_EVERY[1] - LIFT_EVERY[0]);
    return why;
  }
}
