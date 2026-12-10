/**
 * The rules behind W3-C's street scenes (game/scenes/: the QUIET PLEASE
 * march, roadworks with temporary lights, bin day and its lorry, the
 * parcel vans of the delivery rush) and the bin lorry's tipper (Borrowed
 * Blues): when each may start, the paths they walk and drive, the
 * temporary lights' cycle, cones knocked flying, rubbish on the road, and
 * parcels left on doorsteps. Pure, no three.js, tested in
 * tests/streetScenes.test.ts; nothing here allocates per step.
 */
import { len2 } from '../core/len';
import type { District } from '../world/districts';
import type { GroundGrip } from '../world/looseGround';
import { laneEdge, type Pose, type RoadGraph } from '../world/roadGraph';
import { inHours, type IncidentClock } from './incidents';

// --- A path down the road --------------------------------------------------------

/**
 * A walked (or driven) line down a road: lane centres joined straight on
 * through the junctions, sampled every PATH_STEP m. `at(d, side)` is the
 * point `d` m along it, `side` m to the right of the way it goes.
 */
export const PATH_STEP = 1;

export class RoadPath {
  readonly xs: Float32Array;
  readonly zs: Float32Array;
  /** Distance along the path of each point, m. */
  readonly cum: Float32Array;
  /** How many points are in use. */
  n = 0;
  /** The lanes it runs down, in order, and where each one's drivable stretch starts and ends along the path, m. */
  readonly lanes: number[] = [];
  readonly laneFrom: number[] = [];
  readonly laneTo: number[] = [];

  constructor(readonly capacity = 400) {
    this.xs = new Float32Array(capacity);
    this.zs = new Float32Array(capacity);
    this.cum = new Float32Array(capacity);
  }

  get length(): number {
    return this.n > 0 ? this.cum[this.n - 1] : 0;
  }

  clear(): void {
    this.n = 0;
    this.lanes.length = 0;
    this.laneFrom.length = 0;
    this.laneTo.length = 0;
  }

  /** Add a point (skipped if it's on top of the last). */
  push(x: number, z: number): void {
    if (this.n >= this.capacity) return;
    if (this.n > 0) {
      const d = len2(x - this.xs[this.n - 1], z - this.zs[this.n - 1]);
      if (d < 0.05) return;
      this.cum[this.n] = this.cum[this.n - 1] + d;
    } else this.cum[0] = 0;
    this.xs[this.n] = x;
    this.zs[this.n] = z;
    this.n++;
  }

  /** The point `d` m along (clamped to the ends), `side` m to its right, into `out` (tx, tz: the way it goes). */
  at(d: number, side: number, out: Pose): Pose {
    const n = this.n;
    if (n < 2) {
      out.x = n ? this.xs[0] : 0;
      out.z = n ? this.zs[0] : 0;
      out.tx = 0;
      out.tz = 1;
      return out;
    }
    const L = this.cum[n - 1];
    const t = Math.max(0, Math.min(L, d));
    // Points are about PATH_STEP apart: start near the right one and walk.
    let i = Math.min(n - 2, Math.max(0, Math.floor(t / PATH_STEP)));
    while (i > 0 && this.cum[i] > t) i--;
    while (i < n - 2 && this.cum[i + 1] < t) i++;
    const seg = this.cum[i + 1] - this.cum[i] || 1;
    const k = (t - this.cum[i]) / seg;
    const dx = this.xs[i + 1] - this.xs[i];
    const dz = this.zs[i + 1] - this.zs[i];
    const l = len2(dx, dz) || 1;
    out.tx = dx / l;
    out.tz = dz / l;
    // Right of travel is (−tz, tx).
    out.x = this.xs[i] + dx * k - out.tz * side;
    out.z = this.zs[i] + dz * k + out.tx * side;
    // Past the end: straight on (an escort pulling away).
    if (d > L) {
      out.x += out.tx * (d - L);
      out.z += out.tz * (d - L);
    }
    return out;
  }

  /** How far along the path the point nearest (x, z) is, m, looking within `within` m of `hint`. */
  project(x: number, z: number, hint: number, within = 20): number {
    const n = this.n;
    if (n < 2) return 0;
    let best = hint;
    let bestD = Infinity;
    for (let i = 0; i < n - 1; i++) {
      if (this.cum[i + 1] < hint - within || this.cum[i] > hint + within) continue;
      const ax = this.xs[i];
      const az = this.zs[i];
      const dx = this.xs[i + 1] - ax;
      const dz = this.zs[i + 1] - az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const ex = ax + dx * t - x;
      const ez = az + dz * t - z;
      const dd = ex * ex + ez * ez;
      if (dd < bestD) {
        bestD = dd;
        best = this.cum[i] + t * (this.cum[i + 1] - this.cum[i]);
      }
    }
    return best;
  }

  /** Is `d` m along within `clear` m of a junction (between one lane's drivable end and the next's start)? */
  inJunction(d: number, clear = 0): boolean {
    for (let i = 0; i < this.lanes.length; i++) if (d >= this.laneFrom[i] + clear && d <= this.laneTo[i] - clear) return false;
    return true;
  }

  /** The lane the path runs down at `d` m along (the last before it, in a junction). */
  laneAt(d: number): number {
    let lane = this.lanes[0] ?? -1;
    for (let i = 0; i < this.lanes.length; i++) if (d >= this.laneFrom[i]) lane = this.lanes[i];
    return lane;
  }
}

const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
const OUT: number[] = [];

/** The lane straight on out of the far end of `lane` (its road's way, two-way, one lane each way, open), or -1. */
export function straightOn(g: RoadGraph, lane: number): number {
  const node = g.laneTo(lane);
  if (g.nodes[node].barrier) return -1;
  for (const next of g.lanesFrom(node, OUT)) {
    if (laneEdge(next) === laneEdge(lane)) continue;
    if (!plainStreet(g, next)) continue;
    if (g.turnKind(lane, next) === 'straight') return next;
  }
  return -1;
}

/** A street a scene can take a lane of: two-way, one lane each way, no median, open, on the ground. */
export function plainStreet(g: RoadGraph, lane: number): boolean {
  const E = g.edges[laneEdge(lane)];
  return E.oneway === 0 && E.lanes === 1 && E.median <= 0.1 && E.access === 'open' && !E.deck && E.kind !== 'causeway';
}

/**
 * Lay `path` down `lane`'s centre (`side` m right of it) from `from` m
 * along it, straight on through up to `blocks` - 1 junctions: how many
 * blocks it got (0: `lane` won't do).
 */
export function laneRun(g: RoadGraph, lane: number, from: number, blocks: number, side: number, path: RoadPath): number {
  path.clear();
  if (!plainStreet(g, lane)) return 0;
  let got = 0;
  let l = lane;
  let s = Math.max(g.laneStart(lane), from);
  while (l >= 0 && got < blocks) {
    const off = g.laneOffset(laneEdge(l)) + side;
    const end = g.laneEnd(l);
    // Straight across the junction from the last lane's end to this one's start.
    path.push(g.lanePose(l, s, off, P).x, P.z);
    path.lanes.push(l);
    path.laneFrom.push(path.length);
    for (s += PATH_STEP; s < end; s += PATH_STEP) path.push(g.lanePose(l, s, off, P).x, P.z);
    path.push(g.lanePose(l, end, off, P).x, P.z);
    path.laneTo.push(path.length);
    got++;
    if (got >= blocks) break;
    l = straightOn(g, l);
    if (l >= 0) s = g.laneStart(l);
  }
  return got;
}

// --- The QUIET PLEASE march ------------------------------------------------------------

/** By day, in Glass Heights and Cobble Row (V2_PLAN W3-C). */
export const MARCH_HOURS = [10, 17] as const;
export const MARCH_DISTRICTS: readonly District[] = ['downtown', 'oldtown'];
export const MARCH_CLOCK: IncidentClock = { every: [220, 380], cap: 1, first: 70, range: 150 };
/** Marchers: as many as the scenes' people cap leaves, in this range; abreast in rows this far apart, m. */
export const MARCH_SIZE = [9, 12] as const;
export const MARCH_COLS = 3;
export const MARCH_ROW = 1.5;
/** Across the lane: the middle of the three this far right of the lane's centre (kerbside, clear of the centreline), m; this far apart. */
export const MARCH_SIDE = 0.15;
export const MARCH_SPACING = 1.15;
/** Walking pace, m/s; the escort keeps this far ahead of the front row, m. */
export const MARCH_PACE = 1.15;
export const ESCORT_AHEAD = 9;
/** The counter-protest: traders on the corner at the far end. */
export const TRADERS = [3, 5] as const;
/** At the far end they face off this long, then everyone goes home, s; the whole thing gives up after this, s. */
export const FACE_OFF = 14;
export const MARCH_MAX = 260;
/** A car coming at them this fast scatters those in its way within this far ahead and this wide, m/s, m. */
export const SCATTER_SPEED = 5;
export const SCATTER_AHEAD = 11;
export const SCATTER_WIDE = 2.6;
/** Scattered this long, then back in line (if enough are left), s. */
export const SCATTER_SECONDS = 3.5;
/** Fewer than this left on their feet in line and it breaks up. */
export const MARCH_MIN = 4;
/** Knocked down by the player in one march: DISPERSED. */
export const DISPERSE_KNOCKS = 2;
/** The chant every this long, s; a jeer at the player's air horn within its reach plus this, m. */
export const CHANT_EVERY = 3.6;
export const JEER_EXTRA = 6;

export function marchTime(hour: number, district: District): boolean {
  return inHours(hour, MARCH_HOURS) && MARCH_DISTRICTS.includes(district);
}

/** Marcher `i`'s place in the block: rows back from the front (0 the front row), and across from the lane's centre, m (+ right). */
export function marchSlot(i: number, out: { back: number; side: number }): { back: number; side: number } {
  const row = Math.floor(i / MARCH_COLS);
  const col = i % MARCH_COLS;
  out.back = row * MARCH_ROW;
  out.side = MARCH_SIDE + (col - (MARCH_COLS - 1) / 2) * MARCH_SPACING;
  return out;
}

/**
 * Is someone at (px, pz) in the way of a car at (cx, cz) moving (vx, vz)?
 * Fast enough, ahead within SCATTER_AHEAD and within SCATTER_WIDE of its line.
 */
export function inCarsWay(cx: number, cz: number, vx: number, vz: number, px: number, pz: number): boolean {
  const v = len2(vx, vz);
  if (v < SCATTER_SPEED) return false;
  const ux = vx / v;
  const uz = vz / v;
  const rx = px - cx;
  const rz = pz - cz;
  const along = rx * ux + rz * uz;
  if (along < -1 || along > SCATTER_AHEAD) return false;
  return Math.abs(rx * uz - rz * ux) < SCATTER_WIDE;
}

// --- Roadworks --------------------------------------------------------------------------

/** By day (the odd crew works on into the evening). */
export const WORKS_HOURS = [7, 20] as const;
export const WORKS_CLOCK: IncidentClock = { every: [200, 320], cap: 1, first: 45, range: 140 };
/** The closed stretch: starts this far into the lane, this long (taper, digging, end cones), m. */
export const WORKS_FROM = 12;
export const WORKS_LENGTH = 14;
/** Each way's stop line: before the works on the closed side; well past them on the other, so a car coming through is never met head-on, m. */
export const STOP_BEFORE = 3;
export const STOP_PAST = 16;
/** Green this long each way, s; the all-red after it waits for the last one through, at most this long, s. */
export const WORKS_GREEN = [9, 7] as const;
export const WORKS_CLEAR_MIN = 2.5;
export const WORKS_CLEAR_MAX = 14;
/** The site stays this long, s (then it's packed up once out of view). */
export const WORKS_FOR = [150, 240] as const;
/** Now and then the front of the closed side's queue jumps the red when the other side's turn comes. */
export const JUMP_SHARE = 0.3;
/** Cones and barrels knocked by the player in this long: DIVERSION, s, n. */
export const DIVERSION_WINDOW = 3;
export const DIVERSION_KNOCKS = 4;

export type ShuttlePhase = 'closedGo' | 'clearA' | 'openGo' | 'clearB';

/**
 * Temporary lights at a lane closure: the closed side ("closed": its cars
 * go round the works in the other lane) and the open side take turns, an
 * all-red between to let the last through. Each all-red lasts at least
 * WORKS_CLEAR_MIN and until `clear` says nobody's left in the stretch
 * (at most WORKS_CLEAR_MAX).
 */
export class ShuttleLights {
  phase: ShuttlePhase = 'openGo';
  /** Seconds into this phase. */
  t = 0;
  /** Phase changes so far (tests, labels). */
  changes = 0;

  /** May the closed side / the open side go? */
  go(closed: boolean): boolean {
    return closed ? this.phase === 'closedGo' : this.phase === 'openGo';
  }

  /** Seconds left of this phase's green (0 when it's not green). */
  left(): number {
    if (this.phase === 'closedGo') return Math.max(0, WORKS_GREEN[0] - this.t);
    if (this.phase === 'openGo') return Math.max(0, WORKS_GREEN[1] - this.t);
    return 0;
  }

  /** On a step; `clear`: nobody's in the stretch going the way that just had green. Returns true when the phase changed. */
  step(dt: number, clear: boolean): boolean {
    this.t += dt;
    switch (this.phase) {
      case 'closedGo':
        if (this.t >= WORKS_GREEN[0]) return this.next('clearA');
        return false;
      case 'openGo':
        if (this.t >= WORKS_GREEN[1]) return this.next('clearB');
        return false;
      case 'clearA':
        if (this.t >= WORKS_CLEAR_MAX || (this.t >= WORKS_CLEAR_MIN && clear)) return this.next('openGo');
        return false;
      case 'clearB':
        if (this.t >= WORKS_CLEAR_MAX || (this.t >= WORKS_CLEAR_MIN && clear)) return this.next('closedGo');
        return false;
    }
  }

  private next(p: ShuttlePhase): true {
    this.phase = p;
    this.t = 0;
    this.changes++;
    return true;
  }
}

/** A cone (or a barrel) at a site: where it stands, and once knocked, flying and then lying where it fell. */
export interface Cone {
  /** Where it stands. */
  x0: number;
  z0: number;
  x: number;
  z: number;
  /** Height off the road, m; up-speed, m/s. */
  y: number;
  vy: number;
  vx: number;
  vz: number;
  yaw: number;
  spin: number;
  /** 0 standing, 1 on its side. */
  tip: number;
  knocked: boolean;
  /** A barrel (heavier, with a lamp): the look draws the right model. */
  barrel: boolean;
}

const GRAVITY = 9.8;
/** Knocked by anything this fast within this of it, m/s, m. */
export const KNOCK_SPEED = 2.5;
export const KNOCK_REACH = 1.3;

/** The cones and barrels of a site, knocked flying by cars. */
export class ConeField {
  readonly cones: Cone[] = [];
  n = 0;

  constructor(capacity = 24) {
    for (let i = 0; i < capacity; i++) this.cones.push({ x0: 0, z0: 0, x: 0, z: 0, y: 0, vy: 0, vx: 0, vz: 0, yaw: 0, spin: 0, tip: 0, knocked: false, barrel: false });
  }

  clear(): void {
    this.n = 0;
  }

  add(x: number, z: number, yaw: number, barrel = false): void {
    if (this.n >= this.cones.length) return;
    const c = this.cones[this.n++];
    c.x0 = c.x = x;
    c.z0 = c.z = z;
    c.y = c.vy = c.vx = c.vz = c.spin = c.tip = 0;
    c.yaw = yaw;
    c.knocked = false;
    c.barrel = barrel;
  }

  /**
   * Something at (x, z) of radius `r` moving (vx, vz): any standing cone
   * it reaches goes flying. Returns how many it knocked.
   */
  hit(x: number, z: number, r: number, vx: number, vz: number, rand: () => number): number {
    const v = len2(vx, vz);
    if (v < KNOCK_SPEED) return 0;
    let n = 0;
    for (let i = 0; i < this.n; i++) {
      const c = this.cones[i];
      if (c.knocked || Math.abs(c.x - x) > r + KNOCK_REACH || Math.abs(c.z - z) > r + KNOCK_REACH) continue;
      if (len2(c.x - x, c.z - z) > r + (c.barrel ? 0.5 : 0.3)) continue;
      c.knocked = true;
      // Off ahead of the car and a little to the side, up in the air, spinning; a barrel less far.
      const k = (c.barrel ? 0.55 : 0.85) * (0.7 + 0.3 * rand());
      const side = (rand() - 0.5) * 0.6 * v;
      c.vx = vx * k - (vz / v) * side;
      c.vz = vz * k + (vx / v) * side;
      c.vy = Math.min(7, 1.5 + v * 0.3) * (c.barrel ? 0.6 : 1);
      c.spin = (rand() - 0.5) * 14;
      n++;
    }
    return n;
  }

  /** Fly and settle (on its side, where it lands). */
  step(dt: number): void {
    for (let i = 0; i < this.n; i++) {
      const c = this.cones[i];
      if (!c.knocked) continue;
      if (c.y > 0 || c.vy > 0) {
        c.vy -= GRAVITY * dt;
        c.y = Math.max(0, c.y + c.vy * dt);
        c.tip = Math.min(1, c.tip + dt * 2.5);
        if (c.y === 0) c.vy = 0;
      }
      // Sliding to a stop along the road.
      const drag = Math.max(0, 1 - dt * (c.y > 0 ? 0.4 : 3.5));
      c.vx *= drag;
      c.vz *= drag;
      c.spin *= drag;
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      c.yaw += c.spin * dt;
      if (c.y === 0) c.tip = Math.min(1, c.tip + dt * 4);
    }
  }

  knockedCount(): number {
    let k = 0;
    for (let i = 0; i < this.n; i++) if (this.cones[i].knocked) k++;
    return k;
  }
}

// --- Bin day --------------------------------------------------------------------------

/** Early: the lorry's round. Maple Flats and Cobble Row (the houses). */
export const BIN_HOURS = [6, 11] as const;
export const BIN_DISTRICTS: readonly District[] = ['residential', 'oldtown'];
export const BIN_CLOCK: IncidentClock = { every: [160, 280], cap: 1, first: 35, range: 140 };
/** Bins out along the kerb about this far apart, m; the lorry stops for each pair this long at least, s. */
export const BIN_GAP = [7, 10] as const;
export const BIN_STOP = [5, 8] as const;
/** The lorry creeps between stops at this pace, m/s. */
export const LORRY_CREEP = 4;

export function binTime(hour: number, district: District): boolean {
  return inHours(hour, BIN_HOURS) && BIN_DISTRICTS.includes(district);
}

/**
 * Where the bins stand along a path down the road: one every BIN_GAP m,
 * from `from` m on, kept `clear` m out of the junctions; along-path
 * distances into `out` (how many).
 */
export function binSpots(path: RoadPath, from: number, clear: number, rand: () => number, out: number[], max = 12): number {
  out.length = 0;
  let d = from;
  while (d < path.length - clear && out.length < max) {
    if (!path.inJunction(d, -clear)) out.push(d);
    d += BIN_GAP[0] + rand() * (BIN_GAP[1] - BIN_GAP[0]);
  }
  return out.length;
}

/** Two bins this close share a stop, m (further apart, across a junction: a stop each). */
export const BIN_PAIR = BIN_GAP[1] + 1;

/**
 * The lorry's stops: one for each two bins close together (it pulls up
 * between them), one for a bin on its own; along-path distances into
 * `out`, and each bin's stop (index into `out`) into `stopOf`.
 */
export function lorryStops(bins: readonly number[], out: number[], stopOf: number[]): number {
  out.length = 0;
  stopOf.length = 0;
  for (let i = 0; i < bins.length; i++) {
    const pair = i + 1 < bins.length && bins[i + 1] - bins[i] <= BIN_PAIR;
    stopOf.push(out.length);
    if (pair) {
      stopOf.push(out.length);
      out.push((bins[i] + bins[i + 1]) / 2);
      i++;
    } else out.push(bins[i]);
  }
  return out.length;
}

// --- The tipper (Borrowed Blues) ------------------------------------------------------

/** Rubbish tipped across the road: this wide, this long it lies, this many at once; a tip at most every this long, s. */
export const SLICK_RADIUS = 3.4;
export const SLICK_LIFE = 70;
export const SLICKS = 4;
export const TIP_EVERY = 3;
/** On it, the tyres get this much of the tarmac's grip. */
export const RUBBISH: GroundGrip = { grip: 0.32, top: 0.75 };
/** A car hitting a pile this fast slews round on it (FLY-TIPPING, for a driver of the city's), m/s. */
export const KICK_SPEED = 6;

export interface Slick {
  x: number;
  z: number;
  heading: number;
  age: number;
  /** A seed for the look's scatter of bags and litter. */
  seed: number;
  live: boolean;
  /** Someone's slewed on it already (one FLY-TIPPING per pile). */
  paid: boolean;
}

/** The rubbish the player has tipped on the road. */
export class Slicks {
  readonly list: Slick[] = [];
  /** Tipped so far. */
  count = 0;

  constructor() {
    for (let i = 0; i < SLICKS; i++) this.list.push({ x: 0, z: 0, heading: 0, age: 0, seed: 0, live: false, paid: false });
  }

  /** A pile at (x, z) (the oldest goes when there are SLICKS). */
  drop(x: number, z: number, heading: number): Slick {
    let s = this.list[0];
    for (const q of this.list) {
      if (!q.live) {
        s = q;
        break;
      }
      if (q.age > s.age) s = q;
    }
    s.x = x;
    s.z = z;
    s.heading = heading;
    s.age = 0;
    s.seed = ++this.count;
    s.live = true;
    s.paid = false;
    return s;
  }

  step(dt: number): void {
    for (const s of this.list) if (s.live && (s.age += dt) >= SLICK_LIFE) s.live = false;
  }

  /** The pile under (x, z), or null. */
  at(x: number, z: number): Slick | null {
    for (const s of this.list) if (s.live && Math.abs(s.x - x) < SLICK_RADIUS && Math.abs(s.z - z) < SLICK_RADIUS && len2(s.x - x, s.z - z) < SLICK_RADIUS) return s;
    return null;
  }

  /** The grip under (x, z): RUBBISH on a pile, else null (the ground's own). */
  gripAt(x: number, z: number): GroundGrip | null {
    return this.at(x, z) ? RUBBISH : null;
  }

  clear(): void {
    for (const s of this.list) s.live = false;
  }
}

// --- The delivery rush's parcel vans -------------------------------------------------

export const PARCEL_CLOCK: IncidentClock = { every: [35, 75], cap: 2, first: 20, range: 130 };
/** The vans' day: busiest late morning and late afternoon. */
export function parcelRush(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h < 8 || h >= 20) return 0;
  const peak = (c: number) => Math.max(0, 1 - Math.abs(h - c) / 2.2);
  return Math.min(1, 0.35 + Math.max(peak(11.5), peak(17)));
}
/** Doors the courier runs to at a stop; stops on a round. */
export const PARCEL_DOORS = [1, 3] as const;
export const PARCEL_STOPS = [2, 3] as const;
/** A parcel lies on a doorstep (or the pavement) this long, s; taken on foot within this, m; worth this, $. */
export const PARCEL_LIFE = 90;
export const PARCEL_PICK = 1.2;
export const PARCEL_VALUE = [10, 35] as const;

export interface Parcel {
  x: number;
  z: number;
  heading: number;
  age: number;
  live: boolean;
  /** Left on the pavement by the van, waiting to be run to a door (not on a doorstep yet). */
  stacked: boolean;
}

/** Parcels left lying about: on doorsteps, and stacked on the pavement beside a van. */
export class Parcels {
  readonly list: Parcel[] = [];

  constructor(capacity = 14) {
    for (let i = 0; i < capacity; i++) this.list.push({ x: 0, z: 0, heading: 0, age: 0, live: false, stacked: false });
  }

  /** Put one down (the oldest goes if they're all down). */
  drop(x: number, z: number, heading: number, stacked = false): Parcel {
    let p = this.list[0];
    for (const q of this.list) {
      if (!q.live) {
        p = q;
        break;
      }
      if (q.age > p.age) p = q;
    }
    p.x = x;
    p.z = z;
    p.heading = heading;
    p.age = 0;
    p.live = true;
    p.stacked = stacked;
    return p;
  }

  step(dt: number): void {
    for (const p of this.list) if (p.live && (p.age += dt) >= PARCEL_LIFE) p.live = false;
  }

  /** The parcel within PARCEL_PICK of (x, z), or null. */
  near(x: number, z: number, reach = PARCEL_PICK): Parcel | null {
    for (const p of this.list) if (p.live && Math.abs(p.x - x) < reach && Math.abs(p.z - z) < reach && len2(p.x - x, p.z - z) < reach) return p;
    return null;
  }

  clear(): void {
    for (const p of this.list) p.live = false;
  }
}

/** What a nicked parcel's worth, $ (by a 0..1 roll). */
export function parcelValue(roll: number): number {
  return Math.round(PARCEL_VALUE[0] + roll * (PARCEL_VALUE[1] - PARCEL_VALUE[0]));
}
