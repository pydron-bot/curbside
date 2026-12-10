/**
 * Northridge's wildlife (docs/systems/wildlife.md): herds of deer and elk
 * grazing the meadows and the forest's edges, a moose on a quiet road, a
 * bear by the bins at dusk, raccoons at the bins by night, rabbits on the
 * verges, an owl on a fence post. Put down out of view round the player and
 * taken off once far behind and unseen, like the dogs. They wander and
 * graze, cross the roads now and then (mostly at dawn and dusk), freeze in
 * the headlights at night, and flee from cars, people and noise. A car (or
 * a punch, or a blast) knocks one over: it tumbles, lies stunned a moment,
 * gets up and bolts. Never killed, nothing left lying, and nothing here
 * concerns the police. Pure (no three.js); the wiring is
 * game/wildlifeLife.ts, the drawing render/wildlifeLook.ts.
 */
import type { Rect } from '../world/city';

export const ANIMAL_KINDS = ['deer', 'buck', 'elk', 'moose', 'bear', 'raccoon', 'rabbit', 'owl'] as const;
export type AnimalKind = (typeof ANIMAL_KINDS)[number];

/**
 * graze (head down) and look (head up) stand still; walk wanders the herd's
 * ground; cross walks over a road; freeze stands caught in headlights;
 * flee bolts away; down lies knocked over; rise gets back up; rear is a
 * bear up on its hind legs; perch and fly are the owl's.
 */
export type AnimalMode = 'graze' | 'look' | 'walk' | 'cross' | 'freeze' | 'flee' | 'down' | 'rise' | 'rear' | 'perch' | 'fly';

export interface Animal {
  kind: AnimalKind;
  x: number;
  z: number;
  /** Height above the ground (the owl on its post or in the air), m. */
  y: number;
  /** Facing (sin h, cos h), like everyone else. */
  heading: number;
  /** Ground speed now, m/s. */
  speed: number;
  mode: AnimalMode;
  /** Seconds left in this mode. */
  timer: number;
  /** Seconds before it starts what it was told (a staggered crossing or bolt). */
  wait: number;
  /** Where it's walking to (walk, cross). */
  goalX: number;
  goalZ: number;
  /** Fleeing (or knocked) away from here: a unit direction. */
  awayX: number;
  awayZ: number;
  /** Knocked over: sliding, m/s. */
  slideX: number;
  slideZ: number;
  /** 0 standing .. 1 on its side (the look rolls it by this), and which side (±1). */
  tumble: number;
  side: number;
  /** Gait phase, 0..1 a stride (the look swaps poses on it). */
  stride: number;
  /** Its eyes caught in headlights, 0..1 (the look shines them at night). */
  shine: number;
  /** Froze once for this car's approach (no freezing again until it's calm). */
  froze: boolean;
  /** On the carriageway (traffic stops for it), checked every ROAD_CHECK s. */
  onRoad: boolean;
  roadIn: number;
  /** Drawn size 0..1 (the owl dwindles away as it flies off). */
  scale: number;
  /** Its coat's shade, 0.9..1.1 (the look tints it). */
  shade: number;
  herd: Herd;
}

export interface Herd {
  kind: AnimalKind;
  /** The middle of its ground (it wanders round here), m. */
  x: number;
  z: number;
  animals: Animal[];
  /** Crossing a road (each member to its own goal on the far side). */
  crossing: boolean;
  /** Seconds to the next thought about crossing. */
  thinkIn: number;
}

/** Something that can spook (or, a car, knock over) an animal this step. */
export interface WildThreat {
  x: number;
  z: number;
  vx: number;
  vz: number;
  car: boolean;
  player: boolean;
  /** A car: half its length and half its width, m. */
  reach: number;
  half: number;
  /** Whoever it is (a vehicle): handed back to the hooks on a hit. */
  ref: unknown;
}

/** The nearest road to a point (WildWorld.road). */
export interface RoadNear {
  /** The closest point on its centreline. */
  x: number;
  z: number;
  /** Unit, from the centreline toward the point asked about. */
  nx: number;
  nz: number;
  /** Half its width, m; distance of the point from the centreline, m. */
  half: number;
  dist: number;
  /** Gravel or dirt (a moose's kind of road). */
  quiet: boolean;
}

/** What a spot is, for who lives there. */
export const HABITAT = { none: 0, forest: 1, woods: 2, meadow: 3, lawn: 4, yard: 5, road: 6, town: 7 } as const;
export type Habitat = (typeof HABITAT)[keyof typeof HABITAT];

export interface WildWorld {
  /** What the camera sees: animals come and go only outside it. */
  view: Rect;
  /** The centre of the action (the player or the camera). */
  x: number;
  z: number;
  /** Hour of the day, 0..24, and how dark it is, 0..1. */
  hour: number;
  night: number;
  threats: readonly WildThreat[];
  /** Is there something solid within `r` of (x, z) (a trunk, a wall, the mountains' foot)? */
  blocked(x: number, z: number, r: number): boolean;
  habitat(x: number, z: number): Habitat;
  /** The nearest road within `reach` m into `out`; false with none. */
  road(x: number, z: number, reach: number, out: RoadNear): boolean;
}

/** Where the bins and the perches are (the map's props), x, z pairs. */
export interface WildSpots {
  bins: Float32Array;
  perches: Float32Array;
}

export interface WildHooks {
  /** Knocked over by a car (`by` is the threat that hit it), a punch or a blast (null). `impact`: closing speed, m/s. */
  hit(a: Animal, impact: number, by: WildThreat | null, byPlayer: boolean): void;
  /** A herd bolted (one call per scare). */
  flee(a: Animal): void;
}

// --- Kinds ----------------------------------------------------------------

export interface KindSpec {
  /** Herd size range. */
  group: readonly [number, number];
  /** Body radius (traffic's halfwidth, hits, walls), m. */
  radius: number;
  walk: number;
  trot: number;
  run: number;
  /** A moving car within this spooks it, m (approaching; less going away). */
  carReach: number;
  /** The player on foot walking / running within this, m (anyone else running: 60% of it). */
  walkReach: number;
  runReach: number;
  /** One stride, m (the look's gait). */
  stride: number;
  /** Lies knocked down this long, s. */
  down: readonly [number, number];
  /** Wanders this far round its herd's middle, m. */
  roam: number;
  /** Share of a car's speed it takes off on a hit (a moose is nearly a wall). */
  mass: number;
}

export const KINDS: Readonly<Record<AnimalKind, KindSpec>> = {
  deer: { group: [2, 5], radius: 0.45, walk: 0.9, trot: 2.6, run: 8, carReach: 20, walkReach: 15, runReach: 22, stride: 1.4, down: [2.5, 4], roam: 9, mass: 0.12 },
  buck: { group: [1, 1], radius: 0.5, walk: 0.9, trot: 2.6, run: 8.5, carReach: 22, walkReach: 17, runReach: 24, stride: 1.5, down: [2.5, 4], roam: 9, mass: 0.14 },
  elk: { group: [3, 6], radius: 0.65, walk: 1, trot: 2.4, run: 7.5, carReach: 24, walkReach: 20, runReach: 28, stride: 1.9, down: [3, 4.5], roam: 15, mass: 0.28 },
  moose: { group: [1, 1], radius: 0.8, walk: 0.8, trot: 1.6, run: 5.5, carReach: 7, walkReach: 9, runReach: 13, stride: 2.2, down: [3, 5], roam: 10, mass: 0.45 },
  bear: { group: [1, 1], radius: 0.6, walk: 0.9, trot: 2, run: 7, carReach: 16, walkReach: 14, runReach: 18, stride: 1.6, down: [3, 4.5], roam: 8, mass: 0.25 },
  raccoon: { group: [1, 2], radius: 0.25, walk: 0.7, trot: 1.6, run: 4.2, carReach: 10, walkReach: 7, runReach: 11, stride: 0.45, down: [2, 3], roam: 5, mass: 0.02 },
  rabbit: { group: [1, 3], radius: 0.18, walk: 0.5, trot: 1.6, run: 6, carReach: 9, walkReach: 6, runReach: 10, stride: 0.55, down: [1.5, 2.5], roam: 5, mass: 0.01 },
  owl: { group: [1, 1], radius: 0.2, walk: 0, trot: 0, run: 6, carReach: 14, walkReach: 9, runReach: 13, stride: 1, down: [1.5, 2], roam: 0, mass: 0.01 },
};

// --- Tunables -------------------------------------------------------------
/** Herds are put down this far from the action, m (and out of view)... */
export const SPAWN_RING = [68, 112] as const;
/** ...and taken off past this far once out of view, m. */
export const WILD_DROP = 145;
/** At most this many animals, and herds, about at once. */
export const MAX_ANIMALS = 22;
export const MAX_HERDS = 7;
/** A new herd is looked for this often, s. */
const SPAWN_EVERY = 0.6;
/** Spots tried per look. */
const SPAWN_TRIES = 6;
/** A car faster than this touching an animal knocks it over, m/s; slower ones spook it. */
export const CAR_KNOCK = 3;
/** Moving cars below this don't spook anything, m/s. */
const CAR_MOVING = 2;
/** Running, m/s (a runner spooks from further). */
const RUNNING = 3.2;
/** At night a car's lights catch an animal this far ahead, within this cone (cos), m. */
export const LIGHTS_REACH = 32;
const LIGHTS_CONE = 0.94;
/** Caught in them this near (in view ahead of a driving camera), it freezes this long, s, then bolts. */
export const FREEZE_NEAR = 24;
export const FREEZE_TIME = [0.7, 1.4] as const;
/** Fleeing this long, s. */
const FLEE_TIME = [4, 6.5] as const;
/** Grazing (head down) and looking up, s. */
const GRAZE_TIME = [3, 8] as const;
const LOOK_TIME = [1, 3] as const;
/** A herd thinks about crossing a road within this every THINK s (more often at dawn and dusk). */
const CROSS_NEAR = 24;
const THINK = [5, 9] as const;
/** Goes this far past the far edge, m. */
const CROSS_BEYOND = 7;
/** Each member sets off this long after the one before, s. */
const CROSS_STAGGER = 0.9;
/** Tumbling over / getting up, s. */
const TUMBLE_TIME = 0.28;
const RISE_TIME = 0.55;
/** A knocked animal slides at this share of the car's speed (at most SLIDE_MAX), slowing at SLIDE_DRAG m/s². */
const SLIDE_SHARE = 0.5;
const SLIDE_MAX = 8;
const SLIDE_DRAG = 9;
/** The on-the-road check runs this often, s. */
const ROAD_CHECK = 0.3;
/** A bear surprised by the player on foot this close stands up first, m; for this long, s. */
const REAR_NEAR = 14;
const REAR_TIME = 1.3;
/** The owl perches this high (a post), m; flies off up to FLY_HIGH, dwindling after FLY_TIME s. */
export const PERCH_Y = 1.25;
const FLY_HIGH = 7;
const FLY_TIME = 3.5;
/** Turning, rad/s: walking, fleeing. */
const TURN = 2.5;
const TURN_FLEE = 7;
/** Bins draw raccoons (and the bear) within this, m; an owl wants a perch within this, m. */
const BIN_NEAR = 35;
const PERCH_NEAR = 40;

/** Dawn and dusk (0..1): deer move and cross most then. */
export function twilight(hour: number): number {
  const d = (c: number) => Math.max(0, 1 - Math.abs(hour - c) / 1.6);
  return Math.max(d(6.5), d(19.5));
}

/** How likely each kind is put down at this hour (relative weights; 0: not about). */
export function kindWeight(kind: AnimalKind, hour: number): number {
  const tw = twilight(hour);
  const night = hour >= 21 || hour < 5;
  const day = hour >= 8 && hour < 18;
  switch (kind) {
    case 'deer':
      return 1 + 1.6 * tw - (night ? 0.4 : 0);
    case 'buck':
      return 0; // in a deer herd now and then
    case 'elk':
      return night ? 0.15 : day ? 0.9 : 0.7;
    case 'moose':
      return 0.14;
    case 'bear':
      return night ? 0.2 : tw > 0 ? 0.3 : 0.03;
    case 'raccoon':
      return night ? 1.1 : tw > 0.3 && hour > 12 ? 0.3 : 0;
    case 'rabbit':
      return night ? 0.15 : 0.8 + 0.5 * tw;
    case 'owl':
      return night ? 0.7 : 0;
  }
}

/** Does this spot suit a kind (and its neighbours: bins, perches, quiet roads)? */
export function suits(kind: AnimalKind, h: Habitat, nearBin: boolean, nearQuietRoad: boolean, night: boolean): boolean {
  if (h === HABITAT.none || h === HABITAT.road) return false;
  switch (kind) {
    case 'deer':
    case 'buck':
      return h === HABITAT.meadow || h === HABITAT.woods || h === HABITAT.forest || h === HABITAT.lawn;
    case 'elk':
      return h === HABITAT.meadow;
    case 'moose':
      return nearQuietRoad && (h === HABITAT.woods || h === HABITAT.forest || h === HABITAT.meadow);
    case 'bear':
      return (h === HABITAT.forest || h === HABITAT.woods) && (nearBin || !night);
    case 'raccoon':
      return nearBin && h !== HABITAT.town ? true : nearBin && night;
    case 'rabbit':
      return h === HABITAT.meadow || h === HABITAT.lawn;
    case 'owl':
      return h !== HABITAT.town;
  }
}

/**
 * Where a crossing goes: from the animal's side of a road to a point
 * `beyond` m past its far edge, straight across. `road` is the nearest
 * road to the animal (its normal pointing toward the animal).
 */
export function crossingGoal(road: RoadNear, beyond: number, out: { x: number; z: number }): { x: number; z: number } {
  const far = road.half + beyond;
  out.x = road.x - road.nx * far;
  out.z = road.z - road.nz * far;
  return out;
}

/** Is (ax, az) in the beams of a car at (x, z) moving (vx, vz)? (Ahead, near and inside the cone.) */
export function inHeadlights(x: number, z: number, vx: number, vz: number, ax: number, az: number, reach = LIGHTS_REACH): boolean {
  const dx = ax - x;
  const dz = az - z;
  const d2 = dx * dx + dz * dz;
  if (d2 > reach * reach || d2 < 0.01) return false;
  const sp = Math.hypot(vx, vz);
  if (sp < 0.5) return false;
  return (dx * vx + dz * vz) / (Math.sqrt(d2) * sp) > LIGHTS_CONE;
}

/**
 * Does a car (centre x, z now, moving vx, vz; half length `reach`, half
 * width `half`) touch a circle at (ax, az) of radius `r` over the last
 * `dt` s? Swept back along its path, so a fast car on a long frame can't
 * jump over a deer.
 */
export function carTouches(x: number, z: number, vx: number, vz: number, reach: number, half: number, dt: number, ax: number, az: number, r: number): boolean {
  const sp = Math.hypot(vx, vz);
  if (sp < 1e-3) return false;
  const fx = vx / sp;
  const fz = vz / sp;
  const dx = ax - x;
  const dz = az - z;
  const along = dx * fx + dz * fz;
  const across = dx * -fz + dz * fx;
  if (across > half + r || across < -half - r) return false;
  return along < reach + r && along > -reach - r - sp * dt;
}

/** A herd's size for a kind, from the random stream. */
export function herdSize(kind: AnimalKind, u: number): number {
  const [lo, hi] = KINDS[kind].group;
  return lo + Math.min(hi - lo, Math.floor(u * (hi - lo + 1)));
}

function newAnimal(herd: Herd): Animal {
  return {
    kind: herd.kind,
    x: 0,
    z: 0,
    y: 0,
    heading: 0,
    speed: 0,
    mode: 'graze',
    timer: 0,
    wait: 0,
    goalX: 0,
    goalZ: 0,
    awayX: 0,
    awayZ: 1,
    slideX: 0,
    slideZ: 0,
    tumble: 0,
    side: 1,
    stride: 0,
    shine: 0,
    froze: false,
    onRoad: false,
    roadIn: 0,
    scale: 1,
    shade: 1,
    herd,
  };
}

const TAU = Math.PI * 2;

/** The shortest turn from heading a to b, radians. */
function turnTo(a: number, b: number, max: number): number {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + (d > max ? max : d < -max ? -max : d);
}

/** Headings tried round a wall, in order (radians off the wanted one). */
const DETOURS = [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3] as const;

export class Wildlife {
  readonly herds: Herd[] = [];
  private spawnIn = 0;
  private readonly road: RoadNear = { x: 0, z: 0, nx: 0, nz: 0, half: 0, dist: 0, quiet: false };
  private readonly goal = { x: 0, z: 0 };
  private readonly sparesHerd: Herd[] = [];
  private readonly sparesAnimal: Animal[] = [];
  /** Puts animals down only while true (the title's camera and a run; off for tests that place their own). */
  spawning = true;

  constructor(
    private readonly rand: () => number,
    private readonly hooks: WildHooks,
    private readonly spots: WildSpots = { bins: new Float32Array(0), perches: new Float32Array(0) },
  ) {}

  /** Every animal, for drawing and traffic: fills `out` (cleared first). */
  collect(out: Animal[]): Animal[] {
    out.length = 0;
    for (const h of this.herds) for (const a of h.animals) out.push(a);
    return out;
  }

  get count(): number {
    let n = 0;
    for (const h of this.herds) n += h.animals.length;
    return n;
  }

  /** A herd of `kind` round (x, z) now (debug, tests, the smoke test's screenshots); `n` overrides its size. */
  put(kind: AnimalKind, x: number, z: number, n?: number, heading = this.rand() * TAU): Herd {
    const herd = this.sparesHerd.pop() ?? { kind, x: 0, z: 0, animals: [], crossing: false, thinkIn: 0 };
    herd.kind = kind;
    herd.x = x;
    herd.z = z;
    herd.crossing = false;
    herd.thinkIn = this.between(THINK);
    herd.animals.length = 0;
    const size = n ?? herdSize(kind, this.rand());
    const spec = KINDS[kind];
    for (let i = 0; i < size; i++) {
      const a = Object.assign(this.sparesAnimal.pop() ?? newAnimal(herd), newAnimal(herd));
      // A deer herd of three or more has a buck now and then.
      a.kind = kind === 'deer' && i === 0 && size >= 3 && this.rand() < 0.4 ? 'buck' : kind;
      const r = i === 0 ? 0 : spec.roam * 0.35 * Math.sqrt(this.rand());
      const t = this.rand() * TAU;
      a.x = x + Math.sin(t) * r;
      a.z = z + Math.cos(t) * r;
      a.heading = heading + (this.rand() - 0.5) * 1.2;
      a.mode = kind === 'owl' ? 'perch' : this.rand() < 0.6 ? 'graze' : 'look';
      a.timer = this.between(kind === 'owl' ? [60, 120] : GRAZE_TIME);
      a.y = kind === 'owl' ? PERCH_Y : 0;
      a.stride = this.rand();
      a.shade = 0.9 + this.rand() * 0.2;
      a.roadIn = 0;
      herd.animals.push(a);
    }
    this.herds.push(herd);
    return herd;
  }

  /** Drop everything (a fresh run, a new map). */
  clear(): void {
    for (let i = this.herds.length - 1; i >= 0; i--) this.remove(i);
  }

  /** A shot, a horn, a blast or a crash at (x, z): everything within `reach` bolts (the owl flies). */
  startle(x: number, z: number, reach: number): void {
    const r2 = reach * reach;
    for (const h of this.herds) {
      for (const a of h.animals) {
        if ((a.x - x) ** 2 + (a.z - z) ** 2 < r2) {
          this.spook(h, x, z);
          break;
        }
      }
    }
  }

  /** A punch or a blast at (x, z) knocks over whatever's within `radius` (and startles the rest). How many went over. */
  knock(x: number, z: number, radius: number, byPlayer: boolean): number {
    let n = 0;
    for (const h of this.herds) {
      for (const a of h.animals) {
        if (a.mode === 'down' || a.mode === 'rise' || a.y > 0.5) continue;
        const dx = a.x - x;
        const dz = a.z - z;
        const d = Math.hypot(dx, dz);
        if (d > radius + KINDS[a.kind].radius) continue;
        const k = d > 0.01 ? 1 / d : 0;
        this.fell(a, dx * k * 3, dz * k * 3, null, byPlayer, 4);
        n++;
      }
    }
    if (n) this.startle(x, z, radius * 3 + 10);
    return n;
  }

  /** Traffic sees each animal on the carriageway as something in the road (laneDriver stops for it). */
  obstacles(add: (x: number, z: number, halfWidth: number) => void): void {
    for (const h of this.herds) for (const a of h.animals) if (a.onRoad && a.y < 0.5) add(a.x, a.z, KINDS[a.kind].radius + 0.3);
  }

  step(dt: number, w: WildWorld): void {
    if (!(dt > 0)) return;
    // Far behind and unseen: gone. Out of its hours and unseen: gone too.
    for (let i = this.herds.length - 1; i >= 0; i--) {
      const h = this.herds[i];
      let keep = false;
      let gone = true;
      for (const a of h.animals) {
        if (a.scale > 0) gone = false;
        const far = Math.hypot(a.x - w.x, a.z - w.z) > WILD_DROP;
        if (!far && kindWeight(h.kind === 'buck' ? 'deer' : h.kind, w.hour) > 0) keep = true;
        if (inView(w.view, a.x, a.z, 3)) keep = true;
      }
      if (!keep || gone) this.remove(i);
    }
    if (this.spawning && (this.spawnIn -= dt) <= 0) {
      this.spawnIn = SPAWN_EVERY;
      this.populate(w);
    }
    for (const h of this.herds) this.think(h, dt, w);
    for (const h of this.herds) for (const a of h.animals) this.stepAnimal(a, dt, w);
  }

  // --- Coming and going -----------------------------------------------------

  private populate(w: WildWorld): void {
    if (this.herds.length >= MAX_HERDS || this.count >= MAX_ANIMALS) return;
    // Pick a kind by the hour's weights (and the caps: one elk herd, one moose, one bear, one owl).
    let total = 0;
    for (const k of ANIMAL_KINDS) total += this.allowed(k) ? kindWeight(k, w.hour) : 0;
    if (total <= 0) return;
    let u = this.rand() * total;
    let kind: AnimalKind = 'deer';
    for (const k of ANIMAL_KINDS) {
      const wt = this.allowed(k) ? kindWeight(k, w.hour) : 0;
      if (wt <= 0) continue;
      kind = k;
      if ((u -= wt) <= 0) break;
    }
    const night = w.night > 0.5;
    for (let t = 0; t < SPAWN_TRIES; t++) {
      const a = this.rand() * TAU;
      const d = SPAWN_RING[0] + this.rand() * (SPAWN_RING[1] - SPAWN_RING[0]);
      let x = w.x + Math.sin(a) * d;
      let z = w.z + Math.cos(a) * d;
      // Bins and perches pull their animals onto them.
      if (kind === 'raccoon' || (kind === 'bear' && night)) {
        const b = nearestPair(this.spots.bins, x, z, BIN_NEAR * 1.5);
        if (b < 0) continue;
        const r = 3 + this.rand() * 5;
        const ba = this.rand() * TAU;
        x = this.spots.bins[b] + Math.sin(ba) * r;
        z = this.spots.bins[b + 1] + Math.cos(ba) * r;
      } else if (kind === 'owl') {
        const p = nearestPair(this.spots.perches, x, z, PERCH_NEAR);
        if (p < 0) continue;
        x = this.spots.perches[p];
        z = this.spots.perches[p + 1];
      }
      if (inView(w.view, x, z, 8) || Math.hypot(x - w.x, z - w.z) > WILD_DROP - 10) continue;
      const h = w.habitat(x, z);
      const nearBin = nearestPair(this.spots.bins, x, z, BIN_NEAR) >= 0;
      const quiet = kind === 'moose' && w.road(x, z, 22, this.road) && this.road.quiet;
      if (!suits(kind, h, nearBin, quiet, night)) continue;
      if (kind !== 'owl' && w.blocked(x, z, KINDS[kind].radius + 0.3)) continue;
      const herd = this.put(kind, x, z);
      // Members put down inside a trunk or a wall step out of it (or don't come).
      for (let i = herd.animals.length - 1; i > 0; i--) {
        const m = herd.animals[i];
        if (w.blocked(m.x, m.z, KINDS[kind].radius)) {
          m.x = x;
          m.z = z;
        }
      }
      if (this.count > MAX_ANIMALS) this.remove(this.herds.length - 1);
      return;
    }
  }

  private allowed(k: AnimalKind): boolean {
    if (k === 'elk' || k === 'moose' || k === 'bear' || k === 'owl') for (const h of this.herds) if (h.kind === k) return false;
    return true;
  }

  private remove(i: number): void {
    const h = this.herds[i];
    for (const a of h.animals) this.sparesAnimal.push(a);
    h.animals.length = 0;
    this.herds.splice(i, 1);
    this.sparesHerd.push(h);
  }

  // --- Herds ------------------------------------------------------------------

  /** A herd now and then crosses the nearest road (most at dawn and dusk; a moose likes a quiet road). */
  private think(h: Herd, dt: number, w: WildWorld): void {
    if ((h.thinkIn -= dt) > 0) return;
    h.thinkIn = this.between(THINK) * (1 - 0.5 * twilight(w.hour));
    const lead = h.animals[0];
    if (!lead || h.kind === 'owl' || h.kind === 'rabbit') return;
    if (h.crossing) {
      // Done once nobody's still on the way.
      let on = false;
      for (const a of h.animals) if (a.mode === 'cross') on = true;
      if (!on) h.crossing = false;
      return;
    }
    for (const a of h.animals) if (a.mode !== 'graze' && a.mode !== 'look' && a.mode !== 'walk') return;
    if (!w.road(lead.x, lead.z, CROSS_NEAR, this.road) || w.habitat(lead.x, lead.z) === HABITAT.town) return;
    const chance = h.kind === 'moose' ? 0.45 : h.kind === 'deer' ? 0.14 + 0.4 * twilight(w.hour) : 0.1;
    if (this.rand() > chance) return;
    h.crossing = true;
    const r = this.road;
    crossingGoal(r, CROSS_BEYOND, this.goal);
    h.x = this.goal.x;
    h.z = this.goal.z;
    // Along the road a little for each, in single file.
    const tx = -r.nz;
    const tz = r.nx;
    for (let i = 0; i < h.animals.length; i++) {
      const a = h.animals[i];
      const off = (this.rand() - 0.5) * 4;
      a.mode = 'cross';
      a.goalX = this.goal.x + tx * off - r.nx * this.rand() * 3;
      a.goalZ = this.goal.z + tz * off - r.nz * this.rand() * 3;
      a.wait = i * CROSS_STAGGER + this.rand() * 0.4;
      a.timer = 40;
    }
  }

  /**
   * Something scared the herd at (x, z): everyone bolts (a beat apart), away
   * from it. A car moving (vx, vz): off its line to the side each is on, not
   * on ahead down the road in front of it.
   */
  private spook(h: Herd, x: number, z: number, vx = 0, vz = 0): void {
    let first: Animal | null = null;
    const sp = Math.hypot(vx, vz);
    for (const a of h.animals) {
      if (a.mode === 'down' || a.mode === 'rise' || a.mode === 'flee' || a.mode === 'fly' || a.mode === 'rear') continue;
      if (sp > 0.5) {
        const fx = vx / sp;
        const fz = vz / sp;
        const side = (a.x - x) * -fz + (a.z - z) * fx >= 0 ? 1 : -1;
        // Toward the side, a little ahead: a point behind and across from it to run from.
        this.bolt(a, a.x + fz * side * 0.85 - fx * 0.5, a.z - fx * side * 0.85 - fz * 0.5);
      } else this.bolt(a, x, z);
      a.wait = this.rand() * 0.35;
      first ??= a;
    }
    h.crossing = false;
    if (first) this.hooks.flee(first);
  }

  private bolt(a: Animal, x: number, z: number): void {
    const dx = a.x - x;
    const dz = a.z - z;
    const d = Math.hypot(dx, dz);
    // A little spread each, so a herd fans out.
    const spread = (this.rand() - 0.5) * 0.7;
    const ax = d > 0.01 ? dx / d : Math.sin(a.heading);
    const az = d > 0.01 ? dz / d : Math.cos(a.heading);
    const c = Math.cos(spread);
    const s = Math.sin(spread);
    a.awayX = ax * c - az * s;
    a.awayZ = ax * s + az * c;
    a.wait = 0;
    if (a.kind === 'owl') {
      a.mode = 'fly';
      a.timer = FLY_TIME;
      return;
    }
    a.mode = 'flee';
    a.timer = this.between(FLEE_TIME);
  }

  // --- One animal -------------------------------------------------------------

  private stepAnimal(a: Animal, dt: number, w: WildWorld): void {
    const spec = KINDS[a.kind];
    // Its eyes shine while a car's lights are on it (at night), fading after.
    a.shine = Math.max(0, a.shine - dt * 2.5);
    if ((a.roadIn -= dt) <= 0) {
      a.roadIn = ROAD_CHECK * (0.8 + 0.4 * this.rand());
      a.onRoad = a.kind !== 'owl' && w.road(a.x, a.z, 14, this.road) && this.road.dist < this.road.half + spec.radius;
    }
    if (a.mode !== 'down' && a.mode !== 'rise') this.watch(a, spec, w, dt);
    // A beat before it sets off (a staggered crossing, a herd bolting one after another).
    if (a.wait > 0) {
      a.wait -= dt;
      a.speed = 0;
      return;
    }
    a.timer -= dt;
    const h = a.herd;
    switch (a.mode) {
      case 'graze':
      case 'look':
        a.speed = 0;
        if (a.timer <= 0) {
          const u = this.rand();
          if (a.mode === 'graze' && u < 0.45) {
            a.mode = 'look';
            a.timer = this.between(LOOK_TIME);
          } else if (u < 0.75 && spec.walk > 0) {
            // A few steps somewhere else on the herd's ground.
            const t = this.rand() * TAU;
            const r = spec.roam * Math.sqrt(this.rand());
            a.goalX = h.x + Math.sin(t) * r;
            a.goalZ = h.z + Math.cos(t) * r;
            a.mode = 'walk';
            a.timer = 12;
          } else {
            a.mode = 'graze';
            a.timer = this.between(GRAZE_TIME);
          }
        }
        break;
      case 'walk':
      case 'cross': {
        const dx = a.goalX - a.x;
        const dz = a.goalZ - a.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.6 || a.timer <= 0) {
          a.mode = 'graze';
          a.timer = this.between(GRAZE_TIME);
          a.speed = 0;
          break;
        }
        a.heading = turnTo(a.heading, Math.atan2(dx, dz), TURN * dt);
        // A moose takes its time over the road; deer trot across.
        this.move(a, a.mode === 'cross' ? spec.trot : spec.walk, dt, w);
        break;
      }
      case 'freeze':
        a.speed = 0;
        a.shine = 1;
        if (a.timer <= 0) this.bolt(a, a.x - a.awayX, a.z - a.awayZ);
        break;
      case 'rear':
        a.speed = 0;
        if (a.timer <= 0) {
          a.mode = 'flee';
          a.timer = this.between(FLEE_TIME);
        }
        break;
      case 'flee':
        a.heading = turnTo(a.heading, Math.atan2(a.awayX, a.awayZ), TURN_FLEE * dt);
        this.move(a, spec.run, dt, w);
        if (a.timer <= 0) this.calm(a);
        break;
      case 'down': {
        a.tumble = Math.min(1, a.tumble + dt / TUMBLE_TIME);
        const sp = Math.hypot(a.slideX, a.slideZ);
        if (sp > 0.01) {
          const nx = a.x + a.slideX * dt;
          const nz = a.z + a.slideZ * dt;
          if (!w.blocked(nx, nz, spec.radius)) {
            a.x = nx;
            a.z = nz;
          } else {
            a.slideX = a.slideZ = 0;
          }
          const k = Math.max(0, sp - SLIDE_DRAG * dt) / sp;
          a.slideX *= k;
          a.slideZ *= k;
        }
        a.speed = 0;
        if (a.timer <= 0) {
          a.mode = 'rise';
          a.timer = RISE_TIME;
        }
        break;
      }
      case 'rise':
        a.tumble = Math.max(0, a.timer / RISE_TIME);
        a.speed = 0;
        if (a.timer <= 0) {
          a.tumble = 0;
          // Off into the trees, away from what hit it.
          a.mode = 'flee';
          a.timer = this.between(FLEE_TIME) * 1.3;
          a.heading = Math.atan2(a.awayX, a.awayZ);
        }
        break;
      case 'perch':
        a.speed = 0;
        a.y = PERCH_Y;
        if (a.timer <= 0) {
          a.mode = 'perch';
          a.timer = this.between([60, 120]);
          a.heading += (this.rand() - 0.5) * 1.5;
        }
        break;
      case 'fly': {
        // Silent wings: up and away, dwindling out of sight.
        a.heading = turnTo(a.heading, Math.atan2(a.awayX, a.awayZ), TURN_FLEE * dt);
        a.speed = spec.run;
        a.x += Math.sin(a.heading) * a.speed * dt;
        a.z += Math.cos(a.heading) * a.speed * dt;
        a.y = Math.min(FLY_HIGH, a.y + dt * 2.2);
        a.stride = (a.stride + dt * 2.2) % 1;
        if (a.timer <= 0) a.scale = Math.max(0, a.scale - dt / 0.8);
        break;
      }
    }
  }

  /** Back to grazing where it ended up: the herd's ground moves there. */
  private calm(a: Animal): void {
    a.mode = 'look';
    a.timer = this.between(LOOK_TIME);
    a.speed = 0;
    a.froze = false;
    const h = a.herd;
    if (h.animals[0] === a) {
      h.x = a.x;
      h.z = a.z;
    }
  }

  /** What it sees: cars (and their lights at night), people coming, a car hitting it. */
  private watch(a: Animal, spec: KindSpec, w: WildWorld, dt: number): void {
    const h = a.herd;
    const fleeing = a.mode === 'flee' || a.mode === 'fly' || a.mode === 'freeze' || a.mode === 'rear';
    for (let i = 0; i < w.threats.length; i++) {
      const t = w.threats[i];
      const dx = a.x - t.x;
      const dz = a.z - t.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 50 * 50) continue;
      const d = Math.sqrt(d2);
      if (t.car) {
        const sp = Math.hypot(t.vx, t.vz);
        // Run down.
        if (sp > CAR_KNOCK && a.y < 0.5 && carTouches(t.x, t.z, t.vx, t.vz, t.reach, t.half, dt, a.x, a.z, spec.radius)) {
          const k = Math.min(SLIDE_MAX, sp * SLIDE_SHARE) / sp;
          this.fell(a, t.vx * k, t.vz * k, t, t.player, sp);
          this.spook(h, t.x, t.z, t.vx, t.vz);
          return;
        }
        if (sp < CAR_MOVING) continue;
        const coming = dx * t.vx + dz * t.vz > 0;
        const lit = w.night > 0.4 && coming && inHeadlights(t.x, t.z, t.vx, t.vz, a.x, a.z);
        // Brightest near; dimmer toward the beams' reach.
        if (lit) a.shine = Math.max(a.shine, Math.min(1, 1.5 - (1.2 * d) / LIGHTS_REACH));
        if (fleeing) continue;
        // Night: caught in the beams near the road, it freezes a beat, then bolts.
        if (lit && !a.froze && a.kind !== 'owl' && a.kind !== 'bear' && d < FREEZE_NEAR && (a.onRoad || d < 14)) {
          a.froze = true;
          a.mode = 'freeze';
          a.timer = this.between(FREEZE_TIME);
          a.speed = 0;
          a.wait = 0;
          // It will bolt off the road, away from the car's line.
          const sx = -t.vz / sp;
          const sz = t.vx / sp;
          const side = dx * sx + dz * sz >= 0 ? 1 : -1;
          a.awayX = (sx * side + t.vx / sp) * 0.7071;
          a.awayZ = (sz * side + t.vz / sp) * 0.7071;
          continue;
        }
        // A moose on the road stands its ground: traffic waits for it.
        if (a.kind === 'moose' && a.onRoad) continue;
        if (d < spec.carReach * (coming ? 1 : 0.55)) {
          this.spook(h, t.x, t.z, t.vx, t.vz);
          return;
        }
      } else if (!fleeing) {
        const sp = Math.hypot(t.vx, t.vz);
        const reach = t.player ? (sp > RUNNING ? spec.runReach : spec.walkReach) : sp > RUNNING ? spec.runReach * 0.6 : 0;
        if (d >= reach) continue;
        if (a.kind === 'bear' && t.player && d < REAR_NEAR) {
          // Up on its hind legs for a look, then off.
          for (const m of h.animals) {
            this.bolt(m, t.x, t.z);
            m.mode = 'rear';
            m.timer = REAR_TIME;
          }
          this.hooks.flee(a);
          return;
        }
        this.spook(h, t.x, t.z);
        return;
      }
    }
  }

  /** Knocked over: tumbling, sliding (vx, vz), then lying stunned; it'll get up and bolt away from it. */
  private fell(a: Animal, vx: number, vz: number, by: WildThreat | null, byPlayer: boolean, impact: number): void {
    a.mode = 'down';
    a.timer = this.between(KINDS[a.kind].down);
    a.wait = 0;
    a.slideX = vx;
    a.slideZ = vz;
    const sp = Math.hypot(vx, vz);
    if (sp > 0.01) {
      a.awayX = vx / sp;
      a.awayZ = vz / sp;
    }
    // Over away from the blow: the push along its own +x rolls its back that way (a negative roll).
    const side = Math.sin(a.heading) * -a.awayZ + Math.cos(a.heading) * a.awayX;
    a.side = side >= 0 ? -1 : 1;
    // Once up it bolts off the car's line, to the side it's on, rather than on down the road.
    if (by && sp > 0.01) {
      const fx = vx / sp;
      const fz = vz / sp;
      const across = (a.x - by.x) * -fz + (a.z - by.z) * fx >= 0 ? 1 : -1;
      a.awayX = -fz * across * 0.8 + fx * 0.6;
      a.awayZ = fx * across * 0.8 + fz * 0.6;
    }
    a.speed = 0;
    a.y = 0;
    a.froze = true;
    this.hooks.hit(a, impact, by, byPlayer);
  }

  /** Move at `speed` along its heading, steering round trunks and walls (stays put if boxed in). */
  private move(a: Animal, speed: number, dt: number, w: WildWorld): void {
    const r = KINDS[a.kind].radius;
    const step = speed * dt;
    // Look a body ahead, not just this step's sliver, so it turns before the trunk.
    const look = Math.max(step, r + 0.6);
    for (let i = 0; i < DETOURS.length; i++) {
      const h = a.heading + DETOURS[i];
      const sx = Math.sin(h);
      const sz = Math.cos(h);
      if (w.blocked(a.x + sx * look, a.z + sz * look, r)) continue;
      a.heading = i === 0 ? h : turnTo(a.heading, h, Math.max(TURN_FLEE * dt, 0.25));
      a.x += Math.sin(a.heading) * step;
      a.z += Math.cos(a.heading) * step;
      a.speed = speed;
      a.stride = (a.stride + step / KINDS[a.kind].stride) % 1;
      return;
    }
    a.speed = 0;
  }

  private between([lo, hi]: readonly [number, number]): number {
    return lo + this.rand() * (hi - lo);
  }
}

/** Is (x, z) within `margin` of the view? */
export function inView(v: Rect, x: number, z: number, margin: number): boolean {
  return x > v.minX - margin && x < v.maxX + margin && z > v.minZ - margin && z < v.maxZ + margin;
}

/** Index (into an x, z pair array) of the nearest pair within `reach`, or −1. */
export function nearestPair(xz: Float32Array, x: number, z: number, reach: number): number {
  let best = reach * reach;
  let at = -1;
  for (let i = 0; i < xz.length; i += 2) {
    const d = (xz[i] - x) ** 2 + (xz[i + 1] - z) ** 2;
    if (d < best) {
      best = d;
      at = i;
    }
  }
  return at;
}
