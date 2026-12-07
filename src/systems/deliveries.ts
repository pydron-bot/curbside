/**
 * The rules behind the delivery rush (W3-C; game/scenes/deliveries.ts):
 * when the moped riders are out (lunch and dinner), how they ride, and the
 * player's own delivery once they've taken a moped off one: the time it's
 * given, the food's condition as the moped takes knocks, and the tip
 * (taxi-style: distance and time to spare, times the condition). Pure, no
 * three.js, tested in tests/cityEvents.test.ts.
 */

/** Riders out near the player at once, at most; how often one comes in a rush, s. */
export const DELIVERY_CLOCK = { every: [14, 32] as const, cap: 3, first: 20 };
/** The rider's livery (the scooter's tint): delivery orange. */
export const DELIVERY_PAINT = '#f2731d';
/** Riding: cruise and turning speed, m/s (traffic cruises at 12, turns at 6); urgent: runs ambers and reds, overtakes. */
export const RIDER_CRUISE = 16;
export const RIDER_TURN = 8;
/** At the door this long (handing over or picking up), s; a leg given up after LEG_MAX s; this many legs, then off as traffic. */
export const DROP_STOP = [2.5, 4.5] as const;
export const LEG_MAX = 70;
export const LEGS = [2, 4] as const;
/** The next stop is picked this far from the player, m (riders zip past them). */
export const STOP_RING = [50, 170] as const;

/** The player's delivery runs this far (straight line), m. */
export const TRIP_RANGE = [180, 420] as const;
/** Delivered: the moped stopped within this of the door (below DROP_SPEED), or on foot within DROP_FOOT with the moped close by, m. */
export const DROP_RANGE = 8;
export const DROP_SPEED = 3;
export const DROP_FOOT = 3;
export const MOPED_NEAR = 30;
/** Away from the moped longer than this (or further than MOPED_LOST), the order's cancelled, s / m. */
export const ABANDON = 25;
export const MOPED_LOST = 80;
/** Late, the customer waits this much longer for a token tip, then cancels, s. */
export const LATE_GRACE = 30;
/** The tip: base plus per metre × (1 + time to spare), × the food's condition; late: LATE_TIP × condition; ruined: nothing. */
export const TIP_BASE = 15;
export const TIP_PER_M = 0.12;
export const LATE_TIP = 5;
/** Below this condition the food's ruined (nothing to hand over that's worth a tip). */
export const RUINED = 0.25;
/** A crash this hard (closing m/s) knocks the food about; thrown off the moped costs THROWN. */
const BUMP_FROM = 3;
const BUMP_PER = 0.035;
const BUMP_MAX = 0.45;
export const THROWN = 0.5;

/**
 * How much of a meal rush `hour` is (0..1): lunch 12:00–14:00 and dinner
 * 18:00–21:30 in full, easing in and out over half an hour either side.
 */
export function mealRush(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  return Math.max(ramp(h, 11.5, 12, 14, 14.5), ramp(h, 17.5, 18, 21.5, 22));
}

function ramp(h: number, a: number, b: number, c: number, d: number): number {
  if (h <= a || h >= d) return 0;
  if (h < b) return (h - a) / (b - a);
  if (h <= c) return 1;
  return (d - h) / (d - c);
}

/** Seconds given for a delivery of `dist` m (a moped's pace, a little to spare). */
export function deliveryTime(dist: number): number {
  return Math.round(12 + dist / 9);
}

/** The food's condition after a crash at `impact` m/s closing (unchanged below BUMP_FROM). */
export function bump(condition: number, impact: number): number {
  if (impact < BUMP_FROM) return condition;
  return Math.max(0, condition - Math.min(BUMP_MAX, (impact - BUMP_FROM) * BUMP_PER + 0.05));
}

/** The tip for `dist` m with `timeLeft` of `total` s (negative: late) and the food in `condition` (0..1). */
export function deliveryTip(dist: number, timeLeft: number, total: number, condition: number): number {
  if (condition < RUINED) return 0;
  if (timeLeft < 0) return Math.round(LATE_TIP * condition);
  const spare = total > 0 ? Math.max(0, Math.min(1, timeLeft / total)) : 0;
  return Math.round((TIP_BASE + TIP_PER_M * dist * (1 + spare)) * condition);
}

export type DeliveryEnd = 'delivered' | 'cancelled' | 'lost';

/** The player's delivery: where to, the clock and the food. */
export interface DeliveryJob {
  x: number;
  z: number;
  dist: number;
  total: number;
  /** Seconds left (negative: late). */
  left: number;
  condition: number;
  /** Seconds away from the moped. */
  away: number;
}

/** What the job sees this step. */
export interface DeliverySense {
  /** The player is riding the moped. */
  riding: boolean;
  /** The player (riding or on foot) is this far from the door, m, at this speed, m/s. */
  toDoor: number;
  speed: number;
  /** The moped is this far from the player, m; it's wrecked. */
  toMoped: number;
  wrecked: boolean;
}

/**
 * One step of the player's delivery: the clock runs; at the door (riding,
 * stopped; or on foot with the moped close by) it's delivered; too late,
 * the moped wrecked or left too long and it's cancelled or lost. Null
 * while it's still on.
 */
export function stepDelivery(j: DeliveryJob, dt: number, s: DeliverySense): DeliveryEnd | null {
  j.left -= dt;
  if (s.wrecked) return 'lost';
  const atDoor = s.riding ? s.toDoor <= DROP_RANGE && s.speed < DROP_SPEED : s.toDoor <= DROP_FOOT && s.toMoped <= MOPED_NEAR;
  if (atDoor) return 'delivered';
  if (j.left < -LATE_GRACE) return 'cancelled';
  j.away = s.riding ? 0 : j.away + dt;
  if (j.away > ABANDON || s.toMoped > MOPED_LOST) return 'lost';
  return null;
}
