/**
 * Collision response for moving bodies. Cars are circles along their length
 * (three for a standard car, five for a bus, two small ones for a bike: see
 * VEHICLE_BODIES); peds are one circle. Static obstacles come from a
 * StaticGrid. Each function returns the impact speed (m/s along the contact
 * normal) so damage/sound can hook in; 0 means no hit. The hot paths here
 * run for every car/ped pair every step, so they reuse scratch objects
 * instead of allocating.
 */
import type { PedState } from '../entities/pedestrian';
import { CAR_BODY, type CarBody, type VehicleState } from '../entities/vehicle';
import type { StaticGrid } from '../world/collision';
import { len2 } from '../core/len';

/** The standard car's circles (most cars); long vehicles and bikes carry their own (VehicleState.body). */
export const CAR_CIRCLE_RADIUS = CAR_BODY.radius;
/** Circle centres along the standard car's forward axis, m. */
export const CAR_CIRCLE_OFFSETS = CAR_BODY.offsets;
export const PED_RADIUS = 0.35;

const WALL_RESTITUTION = 0.25;
/**
 * Wall friction scrubs the speed *along* the wall, growing with the square
 * of how hard the car hit it: a glancing touch keeps nearly all its pace
 * and slides along, a head-on hit (|vn| ≥ WALL_HARD) loses this share of it.
 */
const WALL_SCRUB = 0.45;
const WALL_HARD = 10;
/** Nose into the wall at less than this (sin of the angle, ~40°): swing it along the wall. */
const GLANCE_MAX = 0.64;
/** Yaw kick per radian of glancing angle, rad/s: the car turns parallel rather than grinding. */
const GLANCE_ALIGN = 7;
const CAR_RESTITUTION = 0.35;
/**
 * Car-on-car hits turn the cars too: an impulse off a car's middle gives it
 * this share of a rigid body's yaw kick (the tyres soak up the rest), at most
 * MAX_TWIST rad/s. A sideways shove behind REAR_SHARE of a car's reach (its
 * rear quarter: a PIT) also knocks its tyres loose (VehicleState.spin) in
 * proportion to the sideways speed it was given, full at SPIN_FULL_DV m/s,
 * none under SPIN_MIN_DV (a nudge in a queue); shoves in a row add up. Only a shove mostly across
 * the car counts (SIDE_SHARE of it sideways: an offset rear-end is a shunt,
 * not a PIT), and only on a car rolling forward, in full from SPIN_FULL_SPEED
 * (a car stood at the lights gets shoved, not spun round).
 */
const TWIST = 0.5;
const MAX_TWIST = 6;
const REAR_SHARE = 0.35;
export const SPIN_FULL_DV = 2.4;
export const SPIN_MIN_DV = 1.2;
const SIDE_SHARE = 0.85;
const SPIN_MIN_SPEED = 4;
export const SPIN_FULL_SPEED = 9;
/** Cars this high above the road (ramps, jumps) pass over other cars, m. */
export const CLEARANCE = 1.1;

export interface Point {
  x: number;
  z: number;
}

/**
 * Where two cars touched, plus what damage needs: the contact normal (from b
 * toward a) and how much of the closing speed each car brought (pre-impulse,
 * m/s along the normal; the rammer brings most of it). `spinA` / `spinB`:
 * how loose this hit knocked each car's tyres (0..1, 0 if it didn't: a PIT
 * shows as the victim's spin).
 */
export interface CarContact extends Point {
  nx: number;
  nz: number;
  closingA: number;
  closingB: number;
  spinA?: number;
  spinB?: number;
}

const scratchA: Point[] = [];
const scratchB: Point[] = [];
const scratchPos: Point = { x: 0, z: 0 };
/**
 * Points dropped when an array is cut back to a shorter body (a bus's five
 * circles, then a sedan's three): reused when one grows again, so steady
 * play allocates nothing.
 */
const sparePoints: Point[] = [];

/** A vehicle's collision shape (the standard car's unless it carries its own). */
export function bodyOf(s: VehicleState): CarBody {
  return s.body ?? CAR_BODY;
}

/**
 * The car's collision-circle centres (bodyOf(s).radius each). Pass `out` to
 * reuse storage (it's resized to the body's circle count); without it a
 * fresh array is returned.
 */
export function carCircles(s: VehicleState, out: Point[] = []): Point[] {
  const offsets = bodyOf(s).offsets;
  const n = offsets.length;
  while (out.length > n) sparePoints.push(out.pop()!);
  while (out.length < n) out.push(sparePoints.pop() ?? { x: 0, z: 0 });
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  for (let i = 0; i < n; i++) {
    out[i].x = s.x + fx * offsets[i];
    out[i].z = s.z + fz * offsets[i];
  }
  return out;
}

/** Distance from (x, z) to the surface of the vehicle's body (0 inside), m. */
export function bodyDistance(s: VehicleState, x: number, z: number): number {
  const body = bodyOf(s);
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  let best = Infinity;
  for (const o of body.offsets) {
    const d = len2(s.x + fx * o - x, s.z + fz * o - z);
    if (d < best) best = d;
  }
  return Math.max(0, best - body.radius);
}

/**
 * Half-width of the thinnest static obstacle (a bollard), m. A step that
 * moves a body more than SWEEP_SHARE of this plus its radius is resolved in
 * substeps, so a fast bike can't land past a post's middle and be pushed out
 * of its far side. Slower moves (every car short of ~50 m/s) cost nothing extra.
 */
const THIN_HALF = 0.14;
const SWEEP_SHARE = 0.75;
/** A longer move in one step is a respawn or teleport, not travel: no sweep. */
const SWEEP_MAX = 4;

/**
 * Push a car out of walls and bounce it. If `contact` is given and the car
 * hit something, it receives the point of impact (on the wall surface).
 * With `from` (where it was at the start of the step) a fast move is swept
 * in substeps, so it can't skip through a thin post.
 *
 * Only the part of the velocity into the wall is stopped (and bounced); the
 * part along it is scrubbed in proportion to how hard the hit was, and a
 * glancing nose-in swings the car parallel, so a glance slides along the
 * wall instead of sticking.
 */
export function collideVehicleStatic(s: VehicleState, grid: StaticGrid, contact?: Point, from?: Point): number {
  if (from) {
    const dx = s.x - from.x;
    const dz = s.z - from.z;
    const travel = len2(dx, dz);
    const span = SWEEP_SHARE * (THIN_HALF + bodyOf(s).radius);
    if (travel > span && travel < SWEEP_MAX) {
      // Re-run the move in short hops, each from where the last was pushed to:
      // a hit stops the car at the near face, and sliding along a wall keeps its pace.
      const n = Math.ceil(travel / span);
      const hx = dx / n;
      const hz = dz / n;
      s.x = from.x;
      s.z = from.z;
      let impact = 0;
      for (let i = 0; i < n; i++) {
        s.x += hx;
        s.z += hz;
        impact = resolveStatic(s, grid, contact, impact);
      }
      return impact;
    }
  }
  return resolveStatic(s, grid, contact, 0);
}

/** One end-of-move resolve; returns the larger of `impact` and this hit's. */
function resolveStatic(s: VehicleState, grid: StaticGrid, contact: Point | undefined, impact: number): number {
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  const pos = scratchPos;
  const { offsets, radius } = bodyOf(s);
  for (let i = 0; i < offsets.length; i++) {
    const offset = offsets[i];
    pos.x = s.x + fx * offset;
    pos.z = s.z + fz * offset;
    const c = grid.resolveCircle(pos, radius);
    if (!c) continue;
    // Shift the whole car by however far this circle was pushed.
    s.x = pos.x - fx * offset;
    s.z = pos.z - fz * offset;
    const vn = s.vx * c.nx + s.vz * c.nz;
    if (vn < 0) {
      const hard = Math.min(1, -vn / WALL_HARD);
      const keep = 1 - WALL_SCRUB * hard * hard;
      const tx = (s.vx - vn * c.nx) * keep;
      const tz = (s.vz - vn * c.nz) * keep;
      s.vx = tx - WALL_RESTITUTION * vn * c.nx;
      s.vz = tz - WALL_RESTITUTION * vn * c.nz;
      // Nose-in at a shallow angle: turn along the wall (toward the side the
      // normal points to; +yaw swings the nose toward the car's left).
      const noseIn = -(fx * c.nx + fz * c.nz);
      if (noseIn > 0 && noseIn < GLANCE_MAX) {
        const left = Math.cos(s.heading) * c.nx - Math.sin(s.heading) * c.nz;
        s.yawRate = s.yawRate * (1 - 0.5 * hard) + Math.sign(left) * Math.asin(noseIn) * GLANCE_ALIGN;
      } else {
        s.yawRate *= 1 - 0.4 * hard;
      }
      if (-vn > impact) {
        impact = -vn;
        if (contact) {
          contact.x = pos.x - c.nx * radius;
          contact.z = pos.z - c.nz * radius;
        }
      }
    }
  }
  return impact;
}

/** Cheap reject for collideVehicles: false if the two bodies can't be touching. */
export function bodiesMayTouch(a: VehicleState, b: VehicleState): boolean {
  const reach = bodyOf(a).reach + bodyOf(b).reach;
  if (Math.abs(a.x - b.x) > reach || Math.abs(a.z - b.z) > reach) return false;
  // Heights over the ground: a car on a deck (floor) is over the ones under it.
  return Math.abs(a.y + (a.floor ?? 0) - b.y - (b.floor ?? 0)) <= CLEARANCE;
}

/**
 * Separate two overlapping cars and exchange momentum, the heavier car
 * (`massA`, `massB`: relative masses) moving less. If `contact` is given
 * and they hit, it receives where they touched, the normal and each car's
 * share of the closing speed. Cars more than CLEARANCE apart in height
 * (one flying over the other) don't touch.
 */
export function collideVehicles(a: VehicleState, b: VehicleState, contact?: Point | CarContact, massA = 1, massB = 1): number {
  if (!bodiesMayTouch(a, b)) return 0;
  const bodyA = bodyOf(a);
  const bodyB = bodyOf(b);

  let impact = 0;
  const touch = bodyA.radius + bodyB.radius;
  const ca = carCircles(a, scratchA);
  const cb = carCircles(b, scratchB);
  const ia = 1 / massA;
  const ib = 1 / massB;
  const shareA = ia / (ia + ib);
  const shareB = 1 - shareA;
  for (const p of ca) {
    for (const q of cb) {
      let dx = p.x - q.x;
      let dz = p.z - q.z;
      const d = len2(dx, dz);
      const overlap = touch - d;
      if (overlap <= 0) continue;
      if (d > 1e-6) {
        dx /= d;
        dz /= d;
      } else {
        dx = 1;
        dz = 0;
      }
      // Separate (the lighter car gives way more), then exchange momentum along the normal.
      a.x += dx * overlap * shareA;
      a.z += dz * overlap * shareA;
      b.x -= dx * overlap * shareB;
      b.z -= dz * overlap * shareB;
      const closingA = -(a.vx * dx + a.vz * dz);
      const closingB = b.vx * dx + b.vz * dz;
      const vrel = -(closingA + closingB);
      const cx = (p.x + q.x) / 2;
      const cz = (p.z + q.z) / 2;
      let spinA = 0;
      let spinB = 0;
      if (vrel < 0) {
        const j = (-(1 + CAR_RESTITUTION) * vrel) / (ia + ib);
        a.vx += j * ia * dx;
        a.vz += j * ia * dz;
        b.vx -= j * ib * dx;
        b.vz -= j * ib * dz;
        // Contact friction steadies a car that's gripping; one already knocked loose keeps its spin.
        if (a.spin === 0) a.yawRate *= 0.7;
        if (b.spin === 0) b.yawRate *= 0.7;
        spinA = twist(a, bodyA, cx, cz, j * ia * dx, j * ia * dz);
        spinB = twist(b, bodyB, cx, cz, -j * ib * dx, -j * ib * dz);
        impact = Math.max(impact, -vrel);
      }
      if (contact) {
        contact.x = cx;
        contact.z = cz;
        if ('nx' in contact) {
          contact.nx = dx;
          contact.nz = dz;
          contact.closingA = closingA;
          contact.closingB = closingB;
          contact.spinA = spinA;
          contact.spinB = spinB;
        }
      }
      return impact; // one contact pair per step is enough to separate
    }
  }
  return impact;
}

/**
 * Turn car `s` for a velocity change (dvx, dvz) it took at (cx, cz): the
 * moment of the shove about its middle (a rod as long as its body), and a
 * sideways shove on its rear quarter knocks the tyres loose. Returns the
 * spin it was given (0 if none).
 */
function twist(s: VehicleState, body: CarBody, cx: number, cz: number, dvx: number, dvz: number): number {
  const rx = cx - s.x;
  const rz = cz - s.z;
  // A +yaw step moves a point at r along (r.z, -r.x) (the nose swings left).
  const k2 = (body.reach * body.reach) / 3;
  const kick = (TWIST * (dvx * rz - dvz * rx)) / k2;
  s.yawRate = Math.max(-MAX_TWIST, Math.min(MAX_TWIST, s.yawRate + kick));
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  if (rx * fx + rz * fz > -REAR_SHARE * body.reach) return 0;
  const side = Math.abs(dvx * fz - dvz * fx);
  if (side < SPIN_MIN_DV || side < SIDE_SHARE * len2(dvx, dvz)) return 0;
  const rolling = (s.vx * fx + s.vz * fz - SPIN_MIN_SPEED) / (SPIN_FULL_SPEED - SPIN_MIN_SPEED);
  if (rolling <= 0) return 0;
  // A PIT is a push held on the quarter, not one tap: each shove adds to the spin.
  s.spin = Math.max(s.spin, Math.min(1, s.spin + side / SPIN_FULL_DV, rolling));
  return s.spin;
}

export function collidePedStatic(p: PedState, grid: StaticGrid): number {
  const c = grid.resolveCircle(p, PED_RADIUS);
  if (!c) return 0;
  return removeInward(p, c.nx, c.nz);
}

/** Peds can't walk through cars; the car isn't affected (it's far heavier). */
export function collidePedVehicle(p: PedState, v: VehicleState): number {
  const body = bodyOf(v);
  const reach = body.reach + PED_RADIUS;
  if (Math.abs(p.x - v.x) > reach || Math.abs(p.z - v.z) > reach) return 0;
  let impact = 0;
  for (const q of carCircles(v, scratchA)) {
    let dx = p.x - q.x;
    let dz = p.z - q.z;
    const d = len2(dx, dz);
    const overlap = body.radius + PED_RADIUS - d;
    if (overlap <= 0) continue;
    if (d > 1e-6) {
      dx /= d;
      dz /= d;
    } else {
      dx = 1;
      dz = 0;
    }
    p.x += dx * overlap;
    p.z += dz * overlap;
    impact = Math.max(impact, removeInward(p, dx, dz));
  }
  return impact;
}

function removeInward(p: { vx: number; vz: number }, nx: number, nz: number): number {
  const vn = p.vx * nx + p.vz * nz;
  if (vn >= 0) return 0;
  p.vx -= vn * nx;
  p.vz -= vn * nz;
  return -vn;
}
