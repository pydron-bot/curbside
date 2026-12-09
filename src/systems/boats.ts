/**
 * Boats under way off Low Key: one to each of the seaside plan's loops
 * (world/seaside.ts), puttering round it at its own pace, easing off for
 * the turns and stopping for anyone in the water ahead (a swimmer, a car
 * going down) rather than running them over. A loop with a way in to the
 * marina (seaside.ts `dock`) now and then sends its boat in to lie in the
 * slip a while, then back out and round again. A swimmer who gets in the
 * way is shoved off the hull (`Boats.shove`). Pure; no allocation per step.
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
/** Into the marina: going in at this, m/s; lying in the slip this long, s; a loop's boat goes in about once in this many laps. */
const DOCK_SPEED = 2.6;
const MOORED = [35, 80] as const;
const DOCK_LAPS = 2.5;
/** Backing out of the slip, m/s. */
const BACK_SPEED = 1.2;
/** The heading follows the way it's going this fast (1/s). */
const HEADING_RATE = 3;
/** Half the beam of a hull, m. */
export const HALF_BEAM = 1.3;

/** On its loop, running in to the marina, lying in a slip, leaving it. */
export type BoatMode = 'loop' | 'in' | 'moored' | 'out';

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
  mode: BoatMode;
  /** Distance along its loop's dock path (in or out), m. */
  d: number;
  /** In the slip: seconds left there. Under way: seconds before it may go in. */
  wait: number;
}

export class Boats {
  readonly list: Boat[] = [];
  private readonly at = { x: 0, z: 0, heading: 0 };
  private readonly seen = { x: 0, z: 0 };
  /** Slips a boat is in or headed for. */
  private readonly taken = new Set<number>();

  constructor(
    loops: readonly BoatLoop[],
    private readonly rand: () => number,
  ) {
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
        mode: 'loop',
        d: 0,
        wait: 0,
      };
      b.wait = this.lapTime(b) * DOCK_LAPS * (0.4 + rand() * 1.2);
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
    for (const b of this.list) {
      if (b.mode === 'moored') {
        b.speed = 0;
        b.turn += -b.turn * Math.min(1, dt * 3);
        b.wait -= dt;
        // Out when its time's up and nobody's swimming in its way.
        if (b.wait <= 0 && !this.blocked(b, inWater, -1)) {
          b.mode = 'out';
          b.wait = 0;
        }
        continue;
      }
      let want = b.cruise;
      if (b.mode === 'loop') {
        // Easing off for a bend ahead.
        poseAt(b.loop, b.s + b.way * BEND_LOOK, this.at);
        const bend = Math.abs(wrap(this.at.heading + (b.way > 0 ? 0 : Math.PI) - b.heading));
        if (bend > 0.35) want = Math.min(want, TURN_SPEED);
        b.wait -= dt;
      } else {
        const dock = b.loop.dock!;
        // Easing in to stop in the slip; backing out of it slowly.
        want = Math.min(want, DOCK_SPEED);
        if (b.mode === 'in') want = Math.min(want, 0.4 + Math.sqrt(2 * 0.6 * Math.max(0, dock.length - b.d)));
        else if (this.backing(b)) want = BACK_SPEED;
      }
      // Stopping for someone in the water ahead.
      if (this.blocked(b, inWater, this.backing(b) ? -1 : 1)) want = 0;
      b.speed = want > b.speed ? Math.min(want, b.speed + ACCEL * dt) : Math.max(want, b.speed - BRAKE * dt);
      const before = b.heading;
      if (b.mode === 'loop') {
        const s0 = b.s;
        b.s = mod(b.s + b.way * b.speed * dt, b.loop.length);
        this.place(b, dt);
        // Passing the way in to the marina: in, if it's time and the slip's free.
        const dock = b.loop.dock;
        if (dock && b.wait <= 0 && !this.taken.has(dock.slip) && passed(s0, b.s, dock.s, b.way, b.loop.length)) {
          this.taken.add(dock.slip);
          b.mode = 'in';
          b.d = 0;
          b.s = dock.s;
        }
      } else {
        const dock = b.loop.dock!;
        if (b.mode === 'in') {
          b.d = Math.min(dock.length, b.d + b.speed * dt);
          this.follow(b, dt);
          if (b.d >= dock.length - 0.05) {
            b.mode = 'moored';
            b.speed = 0;
            b.wait = MOORED[0] + this.rand() * (MOORED[1] - MOORED[0]);
          }
        } else {
          b.d = Math.max(0, b.d - b.speed * dt);
          this.follow(b, dt);
          if (b.d <= 0) {
            b.mode = 'loop';
            b.s = dock.s;
            this.taken.delete(dock.slip);
            b.wait = this.lapTime(b) * DOCK_LAPS * (0.6 + this.rand() * 0.8);
          }
        }
      }
      const turn = dt > 0 ? wrap(b.heading - before) / dt : 0;
      b.turn += (turn - b.turn) * Math.min(1, dt * 3);
    }
  }

  /** Seconds for a lap of its loop at cruise. */
  private lapTime(b: Boat): number {
    return b.loop.length / b.cruise;
  }

  /** Leaving the slip stern first (its last leg). */
  private backing(b: Boat): boolean {
    if (b.mode !== 'out') return false;
    const p = b.loop.dock!.path;
    const n = p.length / 2;
    const lx = p[(n - 1) * 2] - p[(n - 2) * 2], lz = p[(n - 1) * 2 + 1] - p[(n - 2) * 2 + 1];
    return b.d > b.loop.dock!.length - Math.hypot(lx, lz);
  }

  /** Someone in the water within WATCH_AHEAD of the bow (`dir` 1) or the stern (−1). */
  private blocked(b: Boat, inWater: (i: number, out: { x: number; z: number }) => boolean, dir: number): boolean {
    const o = this.seen;
    const fx = Math.sin(b.heading) * dir, fz = Math.cos(b.heading) * dir;
    for (let i = 0; inWater(i, o); i++) {
      const dx = o.x - b.x, dz = o.z - b.z;
      const ahead = dx * fx + dz * fz;
      if (ahead > 0 && ahead < WATCH_AHEAD + b.length / 2 && Math.abs(dx * fz - dz * fx) < WATCH_ACROSS) return true;
    }
    return false;
  }

  /** Placed `d` along its dock path, facing the way it goes (bow in while backing out). */
  private follow(b: Boat, dt: number): void {
    const p = b.loop.dock!.path;
    let left = b.d;
    let i = 2;
    for (; i < p.length - 2; i += 2) {
      const l = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
      if (left <= l) break;
      left -= l;
    }
    const ax = p[i - 2], az = p[i - 1], bx = p[i], bz = p[i + 1];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const t = Math.min(1, left / l);
    b.x = ax + (bx - ax) * t;
    b.z = az + (bz - az) * t;
    let h = Math.atan2(bx - ax, bz - az);
    if (b.mode === 'out' && !this.backing(b)) h += Math.PI;
    b.heading = turnTo(b.heading, h, dt);
  }

  private place(b: Boat, dt = -1): void {
    poseAt(b.loop, b.s, this.at);
    b.x = this.at.x;
    b.z = this.at.z;
    const h = b.way > 0 ? this.at.heading : wrap(this.at.heading + Math.PI);
    b.heading = dt < 0 ? h : turnTo(b.heading, h, dt);
  }

  /**
   * A swimmer at (x, z), radius `r`, pushed out of boat `b`'s hull (an
   * ellipse, its length by HALF_BEAM). Moves `at` and returns true if they
   * were in it.
   */
  static shove(b: Boat, at: { x: number; z: number }, r: number): boolean {
    const fx = Math.sin(b.heading), fz = Math.cos(b.heading);
    const dx = at.x - b.x, dz = at.z - b.z;
    const ax = b.length / 2 + r, ac = HALF_BEAM + r;
    const along = dx * fx + dz * fz, across = dx * fz - dz * fx;
    const e = Math.hypot(along / ax, across / ac);
    if (e >= 1) return false;
    // Out along the ellipse's own radius (from the middle; straight out sideways if dead centre).
    const k = e > 1e-4 ? 1 / e : 0;
    const na = e > 1e-4 ? along * k : 0, nc = e > 1e-4 ? across * k : ac;
    at.x = b.x + fx * na + fz * nc;
    at.z = b.z + fz * na - fx * nc;
    return true;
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

/** Going `way` from s0 to s1 round a loop of `length`, did it pass `at`? */
function passed(s0: number, s1: number, at: number, way: number, length: number): boolean {
  const run = mod((s1 - s0) * way, length);
  const to = mod((at - s0) * way, length);
  return run < length / 2 && to > 0 && to <= run;
}

function turnTo(from: number, to: number, dt: number): number {
  return wrap(from + wrap(to - from) * Math.min(1, dt * HEADING_RATE));
}

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
