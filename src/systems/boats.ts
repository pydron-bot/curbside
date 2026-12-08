/**
 * Boats under way off Low Key: one to each of the seaside plan's loops
 * (world/seaside.ts), puttering round it at its own pace, easing off for
 * the turns and stopping for anyone in the water ahead (a swimmer, a car
 * going down) rather than running them over. They're scenery: nothing
 * collides with them. Pure; no allocation per step.
 */
import type { BoatLoop } from '../world/seaside';

/** Cruising speeds, m/s (a skiff trolling to one opening up). */
const CRUISE = [3.2, 6.5] as const;
/** Round the turns at most this fast, m/s. */
const TURN_SPEED = 3;
/** Speeding up and slowing down, m/s². */
const ACCEL = 0.8;
const BRAKE = 2.2;
/** Something in the water within this ahead (and this across) stops it, m. */
const WATCH_AHEAD = 14;
const WATCH_ACROSS = 4;
/** Looking this far ahead along the loop for a bend, m. */
const BEND_LOOK = 10;

export interface Boat {
  loop: BoatLoop;
  /** Distance along the loop, m. */
  s: number;
  /** +1 the way the points run, −1 the other. */
  way: number;
  cruise: number;
  speed: number;
  x: number;
  z: number;
  heading: number;
  /** How hard it's turning, rad/s (the hull leans into it). */
  turn: number;
  /** Hull length, m (the model is drawn at this). */
  length: number;
}

export class Boats {
  readonly list: Boat[] = [];
  private readonly at = { x: 0, z: 0, heading: 0 };
  private readonly seen = { x: 0, z: 0 };

  constructor(loops: readonly BoatLoop[], rand: () => number) {
    for (const loop of loops) {
      const b: Boat = {
        loop,
        s: rand() * loop.length,
        way: rand() < 0.5 ? 1 : -1,
        cruise: CRUISE[0] + rand() * (CRUISE[1] - CRUISE[0]),
        speed: 0,
        x: 0,
        z: 0,
        heading: 0,
        turn: 0,
        length: 6 + rand() * 2.5,
      };
      b.speed = b.cruise;
      this.place(b);
      this.list.push(b);
    }
  }

  /**
   * One step. `inWater(i, out)` lists what's in the water that a boat
   * stops for (writes the i-th into `out`, false past the last).
   */
  step(dt: number, inWater: (i: number, out: { x: number; z: number }) => boolean): void {
    const o = this.seen;
    for (const b of this.list) {
      let want = b.cruise;
      // Easing off for a bend ahead.
      poseAt(b.loop, b.s + b.way * BEND_LOOK, this.at);
      const bend = Math.abs(wrap(this.at.heading + (b.way > 0 ? 0 : Math.PI) - b.heading));
      if (bend > 0.35) want = Math.min(want, TURN_SPEED);
      // Stopping for someone in the water ahead.
      const fx = Math.sin(b.heading), fz = Math.cos(b.heading);
      for (let i = 0; inWater(i, o); i++) {
        const dx = o.x - b.x, dz = o.z - b.z;
        const ahead = dx * fx + dz * fz;
        if (ahead > 0 && ahead < WATCH_AHEAD + b.length / 2 && Math.abs(dx * fz - dz * fx) < WATCH_ACROSS) want = 0;
      }
      b.speed = want > b.speed ? Math.min(want, b.speed + ACCEL * dt) : Math.max(want, b.speed - BRAKE * dt);
      const before = b.heading;
      b.s = mod(b.s + b.way * b.speed * dt, b.loop.length);
      this.place(b);
      const turn = dt > 0 ? wrap(b.heading - before) / dt : 0;
      b.turn += (turn - b.turn) * Math.min(1, dt * 3);
    }
  }

  private place(b: Boat): void {
    poseAt(b.loop, b.s, this.at);
    b.x = this.at.x;
    b.z = this.at.z;
    b.heading = b.way > 0 ? this.at.heading : wrap(this.at.heading + Math.PI);
  }
}

/** The point `s` m along `loop` (wrapping) and the heading the points run there. */
export function poseAt(loop: BoatLoop, s: number, out: { x: number; z: number; heading: number }): { x: number; z: number; heading: number } {
  const p = loop.pts;
  const n = p.length / 2;
  // Points are near enough evenly spaced: index by length share, then walk to the segment.
  const u = (mod(s, loop.length) / loop.length) * n;
  const i = Math.floor(u) % n;
  const j = (i + 1) % n;
  const t = u - Math.floor(u);
  const ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
  out.x = ax + (bx - ax) * t;
  out.z = az + (bz - az) * t;
  out.heading = Math.atan2(bx - ax, bz - az);
  return out;
}

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
