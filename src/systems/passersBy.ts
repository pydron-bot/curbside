/**
 * The rules behind the passers-by (game/scenes/chats.ts, jaywalkers.ts,
 * walkers.ts, reactions.ts): who stops to chat, where a pair stands face to
 * face, who jogs and who walks along on their phone by the hour and the
 * rain, where someone crossing mid-block steps out and comes back onto the
 * loop on the far side, when a car is coming at them, a near miss, a hard
 * stop, and where someone stands to photograph a flash car. Pure, no
 * three.js, tested in tests/passersBy.test.ts. Allocation-free: results go
 * into `out` records.
 */
import type { VehicleArchetype } from '../entities/vehicle';
import type { Temper } from './crowd';
import { len2 } from '../core/len';

// --- Joggers and phones ----------------------------------------------------------------

/** A jogger's pace, a share of the NPC run speed (5.2 m/s): 3.2–3.8 m/s. */
export const JOG_PACE = [0.62, 0.73] as const;
/** Someone on their phone dawdles at this share of the walk speed (2.2 m/s): ~0.75 m/s. */
export const PHONE_PACE = 0.34;
/** Share of walkers on their phone, day or night. */
export const PHONE_SHARE = 0.12;
/** Share of walkers out jogging at the morning and evening peaks (dry), and the rest of the day. */
export const JOG_PEAK = 0.16;
export const JOG_BASE = 0.03;
/** Rain this hard keeps all but a few joggers in (1: none). */
const JOG_RAIN_CUT = 0.85;

/** Share of new walkers who jog at `hour` (0–24) in `rain` (0..1): a morning and an evening peak, none in the small hours. */
export function jogShare(hour: number, rain: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h < 5 || h >= 22.5) return 0;
  const peak = (centre: number, width: number) => Math.exp(-(((h - centre) / width) ** 2));
  const share = JOG_BASE + JOG_PEAK * Math.max(peak(7.5, 1.3), peak(18.5, 1.5));
  return share * (1 - JOG_RAIN_CUT * clamp01(rain));
}

/** Roll a jogger's pace (a share of the run speed). */
export function jogPace(rand: () => number): number {
  return JOG_PACE[0] + rand() * (JOG_PACE[1] - JOG_PACE[0]);
}

// --- Stopping to chat ----------------------------------------------------------------

/** Two walkers this close and coming at each other may stop and chat, m. */
export const CHAT_REACH = 3.2;
/** A pair stands this far apart, face to face; a third this far out to the side, m. */
export const CHAT_GAP = 1.2;
const CHAT_THIRD = 0.95;

/**
 * Are two walkers meeting (a at (ax, az) moving (avx, avz), b likewise):
 * close, closing, and walking roughly at each other (not one overtaking
 * the other)?
 */
export function meets(ax: number, az: number, avx: number, avz: number, bx: number, bz: number, bvx: number, bvz: number): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  if (Math.abs(dx) > CHAT_REACH || Math.abs(dz) > CHAT_REACH) return false;
  if (dx * dx + dz * dz > CHAT_REACH * CHAT_REACH) return false;
  const sa = len2(avx, avz);
  const sb = len2(bvx, bvz);
  if (sa < 0.3 || sb < 0.3) return false;
  // Opposite ways, and closing.
  if ((avx * bvx + avz * bvz) / (sa * sb) > -0.5) return false;
  return (bvx - avx) * dx + (bvz - avz) * dz < 0;
}

/** A place to stand and the way to face (vehicle convention: toward (sin, cos)). */
export interface Spot {
  x: number;
  z: number;
  heading: number;
}

/**
 * Where the `i`th of a little group stands round (mx, mz), the pair along
 * unit (ux, uz): 0 and 1 face to face `gap` apart, 2 out to the side
 * facing the pair's middle.
 */
export function chatSpot(mx: number, mz: number, ux: number, uz: number, i: number, gap: number, out: Spot): Spot {
  const h = gap / 2;
  if (i === 0) {
    out.x = mx - ux * h;
    out.z = mz - uz * h;
  } else if (i === 1) {
    out.x = mx + ux * h;
    out.z = mz + uz * h;
  } else {
    // Across the pair's line, a step back from it (so the three make a little ring).
    out.x = mx - uz * CHAT_THIRD;
    out.z = mz + ux * CHAT_THIRD;
  }
  // The pair face each other; the third faces the pair's middle.
  out.heading = i === 0 ? Math.atan2(ux, uz) : i === 1 ? Math.atan2(-ux, -uz) : Math.atan2(mx - out.x, mz - out.z);
  return out;
}

// --- Arguments ------------------------------------------------------------------------

/** How an argument goes: how long, and whether (and when) it comes to blows. */
export interface ArguePlan {
  seconds: number;
  /** Comes to blows (Fights) this many seconds in; 0: it doesn't. */
  blows: number;
}

/** Share of arguments that come to blows. */
export const ARGUE_BLOWS = 0.25;

/** Roll an argument: 9–15 s of words; one in four comes to blows after 5–8 s (sooner with a fighter in it). */
export function planArgument(rand: () => number, fighter: boolean, out: ArguePlan): ArguePlan {
  out.seconds = 9 + rand() * 6;
  out.blows = rand() < (fighter ? ARGUE_BLOWS * 1.6 : ARGUE_BLOWS) ? 5 + rand() * 3 : 0;
  return out;
}

// --- Jaywalking ------------------------------------------------------------------------

/** Where someone crossing mid-block heads (the far pavement's walking line) and which way is out into the road. */
export interface Crossing {
  x: number;
  z: number;
  /** Unit, out from the block into the road. */
  nx: number;
  nz: number;
  /** A median to stop on halfway (Low Key's boulevard): its middle on the way over. */
  refuge?: boolean;
  mx?: number;
  mz?: number;
}

/** Mid-block: at least this far from either corner of the edge, m. */
export const JAYWALK_CORNER = 12;
/** On the walking line: no further from it than this, m. */
const JAYWALK_LINE = 1.5;

/** Low Key's jaywalks (world/islandSpots.ts graphCrossing: over a street mid-block), in place of the blocks' loops; null on the grid. */
let crossings: ((x: number, z: number, out: Crossing) => boolean) | null = null;
export function useCrossings(fn: ((x: number, z: number, out: Crossing) => boolean) | null): void {
  crossings = fn;
}
/** The island's jaywalk from (x, z) into `out` (false: not mid-block on a street), or null on the grid. */
export function islandCrossing(x: number, z: number, out: Crossing): boolean | null {
  return crossings ? crossings(x, z, out) : null;
}

/**
 * Someone at (x, z) on the walking loop of a block whose loop runs from
 * corner (nwX, nwZ) to (seX, seZ), `inset` m in from the road's centreline:
 * the point straight across the road on the next block's loop, into `out`.
 * False (out untouched) within JAYWALK_CORNER of a corner (that's a
 * crossing), or off the walking line.
 */
export function jaywalkTarget(x: number, z: number, nwX: number, nwZ: number, seX: number, seZ: number, inset: number, out: Crossing): boolean {
  // Nearest edge: 0 north (z = nwZ), 1 east (x = seX), 2 south, 3 west.
  const gN = Math.abs(z - nwZ);
  const gE = Math.abs(seX - x);
  const gS = Math.abs(seZ - z);
  const gW = Math.abs(x - nwX);
  let nx = 0;
  let nz = -1;
  let along = Math.min(x - nwX, seX - x);
  let best = gN;
  if (gE < best) {
    best = gE;
    nx = 1;
    nz = 0;
    along = Math.min(z - nwZ, seZ - z);
  }
  if (gS < best) {
    best = gS;
    nx = 0;
    nz = 1;
    along = Math.min(x - nwX, seX - x);
  }
  if (gW < best) {
    best = gW;
    nx = -1;
    nz = 0;
    along = Math.min(z - nwZ, seZ - z);
  }
  // Off the walking line (out in a pedestrian street), or near a corner.
  if (best > JAYWALK_LINE || along < JAYWALK_CORNER) return false;
  out.nx = nx;
  out.nz = nz;
  out.x = x + nx * 2 * inset;
  out.z = z + nz * 2 * inset;
  return true;
}

/** The corner to walk to and the way round, back on a block's loop. */
export interface WalkOn {
  corner: number;
  clockwise: boolean;
}

/**
 * Back on the loop of a block (corners as crowd.ts walks them: 0 NW, 1 NE,
 * 2 SE, 3 SW) at (x, z), carrying on along (dirX, dirZ): the corner ahead on
 * the edge they're on, and whether that's clockwise.
 */
export function walkOn(x: number, z: number, dirX: number, dirZ: number, nwX: number, nwZ: number, seX: number, seZ: number, out: WalkOn): WalkOn {
  const gaps0 = Math.abs(z - nwZ);
  const gaps1 = Math.abs(seX - x);
  const gaps2 = Math.abs(seZ - z);
  const gaps3 = Math.abs(x - nwX);
  let edge = 0;
  let best = gaps0;
  if (gaps1 < best) (best = gaps1), (edge = 1);
  if (gaps2 < best) (best = gaps2), (edge = 2);
  if (gaps3 < best) edge = 3;
  // Clockwise along each edge: N +x, E +z, S -x, W -z.
  const cw = edge === 0 ? dirX : edge === 1 ? dirZ : edge === 2 ? -dirX : -dirZ;
  out.clockwise = cw >= 0;
  out.corner = out.clockwise ? (edge + 1) & 3 : edge;
  return out;
}

/** A car this far ahead or nearer, coming at someone in the road, is a threat, m... */
export const THREAT_RANGE = 22;
/** ...moving at least this fast, m/s. */
const THREAT_SPEED = 2;
/** Passing this fast... m/s */
export const NEAR_MISS_SPEED = 6;
/** ...with this little between its side and them is a near miss, m. */
export const NEAR_MISS_GAP = 1.5;

/**
 * A car at (cx, cz) moving (cvx, cvz), `halfWidth` m each side of its
 * line: seconds until it's level with someone at (px, pz) in its path,
 * or Infinity (not coming at them, or crawling). Someone crossing along
 * (nx, nz) with `span` m still to go counts it in their path anywhere on
 * that stretch, so they see the far lane from the kerb.
 */
export function threatIn(px: number, pz: number, cx: number, cz: number, cvx: number, cvz: number, halfWidth: number, nx = 0, nz = 0, span = 0): number {
  const rx = px - cx;
  const rz = pz - cz;
  const lim = THREAT_RANGE + span;
  if (Math.abs(rx) > lim || Math.abs(rz) > lim) return Infinity;
  const sp = len2(cvx, cvz);
  if (sp < THREAT_SPEED) return Infinity;
  const along = (rx * cvx + rz * cvz) / sp;
  if (along <= 0 || along > THREAT_RANGE) return Infinity;
  const lateral = Math.abs(rx * cvz - rz * cvx) / sp;
  if (lateral < halfWidth + 1) return along / sp;
  const ahead = -(rx * nx + rz * nz);
  return span > 0 && ahead > -halfWidth - 1 && ahead < span + halfWidth + 1 ? along / sp : Infinity;
}

/**
 * A car at (cx, cz) moving (cvx, cvz), its body `reach` m from middle to
 * nose and `halfWidth` m to its side, passing someone at (px, pz) fast with
 * under NEAR_MISS_GAP to spare (but not touching them).
 */
export function nearMiss(px: number, pz: number, cx: number, cz: number, cvx: number, cvz: number, reach: number, halfWidth: number): boolean {
  const rx = px - cx;
  const rz = pz - cz;
  const lim = reach + halfWidth + NEAR_MISS_GAP;
  if (Math.abs(rx) > lim || Math.abs(rz) > lim) return false;
  const sp = len2(cvx, cvz);
  if (sp < NEAR_MISS_SPEED) return false;
  const along = (rx * cvx + rz * cvz) / sp;
  if (Math.abs(along) > reach) return false;
  const lateral = Math.abs(rx * cvz - rz * cvx) / sp;
  return lateral > halfWidth + 0.3 && lateral < halfWidth + NEAR_MISS_GAP;
}

/** A car seen coming at `seen` m/s that's now down to `now` m/s within `dist` m of them stamped on the brakes. */
export function hardStop(seen: number, now: number, dist: number): boolean {
  return seen > NEAR_MISS_SPEED && now < 1.5 && dist < 8;
}

// --- Reacting to the player -------------------------------------------------------------

/** Who shakes a fist at the car they leapt clear of (the rest just carry on): most, and anyone with a temper. */
export function shakesFist(rand: () => number, temper: Temper): boolean {
  return rand() < (temper === 'calm' ? 0.6 : 0.95);
}

/** Bumped into by the player: 'shove' back, 'shout' (OI!), or let it go. A temper shoves; the calm mostly shout. */
export function bumpReaction(rand: () => number, temper: Temper, hard: boolean): 'shove' | 'shout' | 'none' {
  const r = rand();
  if (temper !== 'calm') return r < 0.75 ? 'shove' : 'shout';
  if (hard) return r < 0.3 ? 'shove' : r < 0.9 ? 'shout' : 'none';
  return r < 0.1 ? 'shove' : r < 0.6 ? 'shout' : 'none';
}

/** Cars people stop to photograph. */
export function flashCar(a: VehicleArchetype): boolean {
  return a === 'sports' || a === 'limo' || a === 'muscle';
}

/** Photographers stand this far from a car's middle, m (a little more for its length). */
export const PHOTO_DIST = 2.6;

/** Where someone at (px, pz) stands to photograph a car at (cx, cz): `dist` m out from it on their side, facing it. */
export function photoSpot(cx: number, cz: number, px: number, pz: number, dist: number, out: Spot): Spot {
  let dx = px - cx;
  let dz = pz - cz;
  const d = len2(dx, dz);
  if (d < 1e-3) {
    dx = 1;
    dz = 0;
  } else {
    dx /= d;
    dz /= d;
  }
  out.x = cx + dx * dist;
  out.z = cz + dz * dist;
  out.heading = Math.atan2(-dx, -dz);
  return out;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
