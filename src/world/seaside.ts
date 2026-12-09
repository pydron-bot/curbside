/**
 * Where Low Key's seaside life goes (pure data, planned once at boot): spots
 * for people fishing off the piers, spots by the beach umbrellas for people
 * out on the sand (and how far out they wade), and loops offshore for boats
 * under way, each with a way in to an empty marina slip if one's in reach.
 * The scene (game/scenes/seaside.ts) and the boats
 * (systems/boats.ts) use them.
 */
import type { LowKeyIsland } from './lowKey';
import type { IslandWater } from './islandWater';

export interface SeaSpot {
  x: number;
  z: number;
  /** Facing (sin, cos), rad. */
  heading: number;
  /** Under a pier lamp (anglers stay on into the night there). */
  lit?: boolean;
}

/** A place on the beach: two standing spots by an umbrella, and where one wades out to. */
export interface BeachSpot {
  /** Where they stand, side by side in front of the umbrella. */
  a: SeaSpot;
  b: SeaSpot;
  /** In the shallows straight out (WADE_OUT past the waterline). */
  wade: SeaSpot;
}

/** A closed loop on the water for a boat: points every LOOP_STEP m, the way it goes. */
export interface BoatLoop {
  /** x, z pairs; the last joins back to the first. */
  pts: Float32Array;
  /** Its length, m. */
  length: number;
  /** Its middle (for picking loops spread apart). */
  cx: number;
  cz: number;
  /** Its way in to the marina, if it has one. */
  dock?: Dock;
}

/** A loop's way in to an empty slip (lowKey.ts `slips`): off the loop at `s`, along `path` to lie in the slip. */
export interface Dock {
  /** The slip (index in the island's `slips`). */
  slip: number;
  /** Where it leaves the loop, m along it. */
  s: number;
  /** x, z pairs: the loop point, out past the pier's end, just past it, in the slip. */
  path: Float32Array;
  length: number;
  /** Lying in the slip, bow in. */
  heading: number;
}

export interface SeasidePlan {
  anglers: SeaSpot[];
  beach: BeachSpot[];
  loops: BoatLoop[];
}

/** Anglers along a fishing pier's rails this far apart, from this share of the way out, m. */
const ANGLER_GAP = 7;
const ANGLER_FROM = 0.3;
/** A fishing pier: at least this long (the beach's two; the north shore's short ones get one at the end), m. */
const FISHING_PIER = 32;
/** An angler this near a pier lamp is lit by it, m. */
const LAMP_REACH = 9;
/** Standing in from the rail, m. */
const RAIL_IN = 0.45;
/** Wading out this far past the waterline, m (short of the deep, CAR_DEPTH). */
const WADE_OUT = 4;
/** Boat loops: their straights this far offshore and this long each way from the middle, the turns this wide, m. */
const LOOP_OFF = [22, 30] as const;
const LOOP_HALF = [75, 55, 38] as const;
const LOOP_TURN = 10;
/** Points along a loop this far apart, m. */
export const LOOP_STEP = 2;
/** Every point of a loop this far out from anywhere to climb out (coast, causeway, pier), m. */
const LOOP_CLEAR = 10;
/** ...and this far from a moored boat's middle, past its half length, m. */
const BOAT_CLEAR = 6;
/** Loops' middles at least this far apart, m; at most this many. */
const LOOP_APART = 170;
const MAX_LOOPS = 5;
/** Candidate loops along the coast this far apart, m. */
const COAST_STEP = 40;
/** Into a slip: straight up its own line beside the pier, this far out from it (lowKey.ts), from this far out past the pier's end; m. */
const SLIP_OUT = 3.4;
const PAST_ENDS = [5, 16] as const;
/** A loop leaves for the marina at most this far from the way in, m. */
const DOCK_REACH = 160;
/** Clear of piers and moored boats by this either side of the way in (a hull's half beam and a bit), m. */
const DOCK_BEAM = 1.6;

export function planSeaside(island: LowKeyIsland, water: IslandWater): SeasidePlan {
  const loops = boatLoops(island, water);
  dockLoops(loops, island, water);
  return { anglers: anglerSpots(island, water), beach: beachSpots(island, water), loops };
}

/** Each loop's way in to the nearest empty slip it can reach on open water, if any. */
function dockLoops(loops: BoatLoop[], island: LowKeyIsland, water: IslandWater): void {
  const ins = island.slips.map((slip) => {
    const p = island.piers[slip.pier];
    const fx = Math.sin(p.rot), fz = Math.cos(p.rot);
    const rx = Math.cos(p.rot), rz = -Math.sin(p.rot);
    const at = (along: number) => [p.x + fx * along + rx * SLIP_OUT * slip.side, p.z + fz * along + rz * SLIP_OUT * slip.side];
    const path = [...at(p.length + PAST_ENDS[1]), ...at(p.length + PAST_ENDS[0]), slip.x, slip.z];
    return lineClear(path, island, water) ? path : null;
  });
  for (const loop of loops) {
    let best: Dock | null = null;
    let near = DOCK_REACH;
    ins.forEach((path, slip) => {
      if (!path) return;
      const p = loop.pts;
      let bi = 0, bd = Infinity;
      for (let i = 0; i < p.length; i += 2) {
        const d = Math.hypot(p[i] - path[0], p[i + 1] - path[1]);
        if (d < bd) (bd = d), (bi = i);
      }
      if (bd > near) return;
      const full = [p[bi], p[bi + 1], ...path];
      if (!lineClear(full.slice(0, 4), island, water)) return;
      let length = 0;
      for (let i = 2; i < full.length; i += 2) length += Math.hypot(full[i] - full[i - 2], full[i + 1] - full[i - 1]);
      near = bd;
      best = { slip, s: (bi / p.length) * loop.length, path: Float32Array.from(full), length, heading: island.slips[slip].rot };
    });
    if (best) loop.dock = best;
  }
}

/** The polyline `pts` (x, z pairs) on water all along, DOCK_BEAM clear of pier decks and moored boats either side. */
function lineClear(pts: number[], island: LowKeyIsland, water: IslandWater): boolean {
  for (let i = 2; i < pts.length; i += 2) {
    const ax = pts[i - 2], az = pts[i - 1], bx = pts[i], bz = pts[i + 1];
    const l = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / l, uz = (bz - az) / l;
    for (let d = 0; d <= l; d += 1) {
      const x = ax + ux * d, z = az + uz * d;
      if (!water.wet(x, z)) return false;
      for (const k of [-1, 0, 1]) if (water.deck(x + uz * k * DOCK_BEAM, z - ux * k * DOCK_BEAM)) return false;
      for (const m of island.boats) {
        const mx = Math.sin(m.rot), mz = Math.cos(m.rot);
        const along = (x - m.x) * mx + (z - m.z) * mz, across = (x - m.x) * mz - (z - m.z) * mx;
        if (Math.abs(along) < m.length / 2 + 1 && Math.abs(across) < 1.3 + DOCK_BEAM) return false;
      }
    }
  }
  return true;
}

function anglerSpots(island: LowKeyIsland, water: IslandWater): SeaSpot[] {
  const out: SeaSpot[] = [];
  const lamps = island.props.filter((p) => p.kind === 'pier_lamp');
  const clear = (x: number, z: number) => water.deck(x, z) && lamps.every((l) => Math.hypot(l.x - x, l.z - z) > 1.2);
  const lit = (x: number, z: number) => lamps.some((l) => Math.hypot(l.x - x, l.z - z) < LAMP_REACH);
  island.piers.forEach((p, i) => {
    const fx = Math.sin(p.rot), fz = Math.cos(p.rot);
    // Right of the way out: (cos, −sin).
    const rx = Math.cos(p.rot), rz = -Math.sin(p.rot);
    const rail = p.width / 2 - RAIL_IN;
    if (p.length >= FISHING_PIER && p.width >= 3) {
      let side = 1;
      for (let d = p.length * ANGLER_FROM; d < p.length - 2; d += ANGLER_GAP) {
        const x = p.x + fx * d + rx * rail * side, z = p.z + fz * d + rz * rail * side;
        if (clear(x, z)) out.push({ x, z, heading: p.rot + (side * Math.PI) / 2, lit: lit(x, z) });
        side = -side;
      }
    }
    // The end, looking out (every other short pier: they're narrow).
    if (p.length >= FISHING_PIER || i % 2 === 0) {
      const d = p.length - 1.2;
      const x = p.x + fx * d + rx * 0.4, z = p.z + fz * d + rz * 0.4;
      if (clear(x, z)) out.push({ x, z, heading: p.rot, lit: lit(x, z) });
    }
  });
  return out;
}

function beachSpots(island: LowKeyIsland, water: IslandWater): BeachSpot[] {
  const out: BeachSpot[] = [];
  for (const u of island.props) {
    if (u.kind !== 'beach_umbrella') continue;
    // Seaward: straight down the slope of the shore distance (the umbrella's own heading is jittered).
    const sea = seaward(water, u.x, u.z);
    const fx = Math.sin(sea), fz = Math.cos(sea);
    const ax = u.x + fx * 1.9, az = u.z + fz * 1.9;
    // Side by side across the way to the sea, half turned to each other.
    const rx = Math.cos(sea), rz = -Math.sin(sea);
    const a = { x: ax + rx * 0.6, z: az + rz * 0.6, heading: sea - 0.6 };
    const b = { x: ax - rx * 0.6, z: az - rz * 0.6, heading: sea + 0.6 };
    if (water.wet(a.x, a.z) || water.wet(b.x, b.z)) continue;
    // Out to sea until WADE_OUT past the waterline (not past a pier or the deep).
    let wade: SeaSpot | null = null;
    for (let d = 2; d < 80; d += 1) {
      const x = u.x + fx * d, z = u.z + fz * d;
      if (water.deck(x, z)) break;
      if (water.shore(x, z) <= -WADE_OUT) {
        if (!water.deep(x, z)) wade = { x, z, heading: sea };
        break;
      }
    }
    if (wade) out.push({ a, b, wade });
  }
  return out;
}

/** The way down to the sea from (x, z): against the shore distance's slope. */
export function seaward(water: IslandWater, x: number, z: number): number {
  const e = 2;
  const gx = water.shore(x + e, z) - water.shore(x - e, z);
  const gz = water.shore(x, z + e) - water.shore(x, z - e);
  return Math.atan2(-gx, -gz);
}

function boatLoops(island: LowKeyIsland, water: IslandWater): BoatLoop[] {
  const coast = island.coast;
  const n = coast.length / 2;
  const candidates: BoatLoop[] = [];
  let walked = COAST_STEP;
  for (let i = 0; i < n; i++) {
    const x0 = coast[i * 2], z0 = coast[i * 2 + 1];
    const j = (i + 1) % n;
    walked += Math.hypot(coast[j * 2] - x0, coast[j * 2 + 1] - z0);
    if (walked < COAST_STEP) continue;
    walked = 0;
    const sea = seaward(water, x0, z0);
    for (const off of LOOP_OFF) {
      for (const half of LOOP_HALF) {
        const loop = stadium(x0 + Math.sin(sea) * off, z0 + Math.cos(sea) * off, sea, half);
        if (loopClear(loop, island, water)) {
          candidates.push(loop);
          break;
        }
      }
    }
  }
  // The longest first, spread apart.
  candidates.sort((a, b) => b.length - a.length);
  const out: BoatLoop[] = [];
  for (const c of candidates) {
    if (out.length >= MAX_LOOPS) break;
    if (out.every((o) => Math.hypot(o.cx - c.cx, o.cz - c.cz) >= LOOP_APART)) out.push(c);
  }
  return out;
}

/**
 * A racetrack loop centred at (cx, cz): straights LOOP_TURN either side of
 * a line across `sea` (so along the shore), `half` each way, joined by
 * half circles; anticlockwise seen from above.
 */
function stadium(cx: number, cz: number, sea: number, half: number): BoatLoop {
  // Along the shore (tx, tz), out to sea (nx, nz).
  const nx = Math.sin(sea), nz = Math.cos(sea);
  const tx = -nz, tz = nx;
  const pts: number[] = [];
  const r = LOOP_TURN;
  const push = (u: number, v: number) => pts.push(cx + tx * u + nx * v, cz + tz * u + nz * v);
  for (let u = -half; u < half; u += LOOP_STEP) push(u, -r);
  const arc = Math.ceil((Math.PI * r) / LOOP_STEP);
  for (let k = 0; k < arc; k++) {
    const a = -Math.PI / 2 + (Math.PI * k) / arc;
    push(half + Math.cos(a) * r, Math.sin(a) * r);
  }
  for (let u = half; u > -half; u -= LOOP_STEP) push(u, r);
  for (let k = 0; k < arc; k++) {
    const a = Math.PI / 2 + (Math.PI * k) / arc;
    push(-half + Math.cos(a) * r, Math.sin(a) * r);
  }
  const f = Float32Array.from(pts);
  let length = 0;
  for (let i = 0; i < f.length; i += 2) {
    const j = (i + 2) % f.length;
    length += Math.hypot(f[j] - f[i], f[j + 1] - f[i + 1]);
  }
  return { pts: f, length, cx, cz };
}

function loopClear(loop: BoatLoop, island: LowKeyIsland, water: IslandWater): boolean {
  const p = loop.pts;
  for (let i = 0; i < p.length; i += 2) {
    const x = p[i], z = p[i + 1];
    if (!water.deep(x, z) || water.offshore(x, z) < LOOP_CLEAR) return false;
    for (const b of island.boats) if (Math.hypot(b.x - x, b.z - z) < b.length / 2 + BOAT_CLEAR) return false;
  }
  return true;
}
