/**
 * AI drivers: the state each carries and what the game asks of it. They
 * drive the map's lanes (systems/laneDriver.ts, installed per world with
 * useLanes), producing the same VehicleControls a player would, so AI cars
 * use the exact same physics; a driver that stops making progress backs
 * out, and one shoved off its lane picks a fresh route from where it is.
 *
 * Drivers react to the player too: one hit hard may panic (drive flat out,
 * honking, through corners and gaps it would normally wait for), fly into a
 * road rage (the game hands it a pursuit controller) or bail out; anyone
 * held up by the player leans on the horn; and a siren coming up behind
 * makes them pull over to the kerb and slow. They stop at the line on red,
 * queue behind each other and go on green; panicking or urgent drivers run
 * the lights. */
import { CAR_BODY, wrapAngle, type VehicleControls, type VehicleState } from '../entities/vehicle';
import { LANE_OFFSET, chooseTurn, type Dir } from '../world/roads';
import { LEVEL_GAP } from '../world/roadGraph';
import { TRAITS, type DriverTrait } from './driverTraits';
import type { LaneRoute } from './laneDriver';

export interface AiDriver {
  /** Intersection being driven toward. */
  ix: number;
  iz: number;
  dir: Dir;
  /** Direction to take at (ix, iz). */
  next: Dir;
  phase: 'approach' | 'turning';
  /** Seconds spent blocked; long waits make the driver push through. */
  waited: number;
  pushThrough: number;
  cruise: number;
  /** Speed it takes corners at, m/s (police corner harder than traffic). */
  turnSpeed: number;
  /** Closest the car has got to the current waypoint, m. */
  progress: number;
  /** Seconds trying to move without getting closer to the waypoint. */
  stuck: number;
  /** Seconds left backing out after getting stuck. */
  reversing: number;
  /** Seconds since the driver last made real progress (for recycling hopeless cars). */
  stalled: number;
  /** Times it has backed out since last making real progress. */
  attempts: number;
  /** Closest it got to the waypoint before the current trouble, m. */
  bestProgress: number;
  /** How they feel about the player: 'panic' drives flat out honking, 'rage' is chasing them. */
  mood: Mood;
  /** Seconds left in that mood. */
  moodTimer: number;
  /** Seconds left pulled over for a siren. */
  yielding: number;
  /** Seconds left braking (stalled once stopped) after an air horn in the face, steering `swerve` meanwhile. */
  startled: number;
  swerve: number;
  /** Seconds held up by the player (on foot or in a car) in its lane. */
  blockedByPlayer: number;
  hornCooldown: number;
  /** Set when the driver honks this step (its length, s); the caller sounds it and clears it. */
  honk: number;
  /** In a hurry (police on a call): leaves half the gap and overtakes whatever's in the way. */
  urgent: boolean;
  /** Seconds left in the oncoming lane, overtaking. */
  overtaking: number;
  /** Pulled away from the line into a left turn: no second thoughts (a hesitant turner gets rear-ended). */
  turnCommitted: boolean;
  /** Seconds stopped at the line, free to go (green, or no lights), waiting to turn left. */
  lineBeat: number;
  /** Seconds left before moving off from a stop (their reaction: a queue pulls away in a ripple); -1 when not waiting on it. */
  goBeat: number;
  /** Seconds stood still, held (a red, the car ahead): only a real stop gets a reaction beat, not a creep up the queue. */
  held: number;
  /**
   * The last decision, for holdAi between an off-screen driver's ticks
   * (systems/simLod.ts): the speed it wanted, its sideways shift from the
   * lane line (pulled over, overtaking), and the room it had to stop in
   * (a red, a give-way, the car ahead), m, measured from (fromX, fromZ).
   */
  wantSpeed: number;
  shift: number;
  room: number;
  fromX: number;
  fromZ: number;
  /** How this one drives when it's ordinary traffic (systems/driverTraits.ts; rolled by Population). */
  trait: DriverTrait;
  /** Seconds left of the beat before pulling off (a Sunday driver, someone on their phone). */
  react: number;
  /** Stopped, waiting to go (the beat starts when it may). */
  halted: boolean;
  /** Seconds stuck at a green behind someone who hasn't moved off; held under pace behind a slower car. */
  dawdle: number;
  slowed: number;
  /** Phase of its wander in the lane, rad. */
  wander: number;
  /** Decided to run the amber: carries on over the line if it turns red first (the all-red covers it). */
  runLight: boolean;
  /** On a road graph (Low Key): the lane route it follows instead of the grid (systems/laneDriver.ts). */
  lanes?: LaneRoute | null;
}

/**
 * The map's roads (systems/laneDriver.ts on its road graph): set once at
 * boot, they spawn, drive and reroute every driver.
 */
export interface LaneHooks {
  /** A driver and where to put its car, on a road near (x, z), going as near `heading`'s way as it allows; null if none suits. */
  spawn(x: number, z: number, rand: () => number, heading: number): { driver: AiDriver; x: number; z: number; heading: number } | null;
  drive(ai: AiDriver, car: VehicleState, obstacles: Obstacle[], rand: () => number, dt: number): VehicleControls;
  reroute(ai: AiDriver, car: VehicleState, rand: () => number): void;
  /** Take the turns that lead toward (x, z) from now on (a pursuit following the roads); `y`: the floor it's on (a deck's). */
  aimAt(ai: AiDriver, x: number, z: number, y?: number): void;
  /** Take a wrong turn at the coming junction (anything but toward (x, z)); the lane it'll be on after it, or −1 if it's already mid-turn. */
  misroute(ai: AiDriver, x: number, z: number, rand: () => number): number;
}

let laneHooks: LaneHooks | null = null;

/** Steer `ai`'s turns toward (x, z) (on floor `y`: a deck's) from now on. */
export function aimLanes(ai: AiDriver, x: number, z: number, y?: number): void {
  laneHooks!.aimAt(ai, x, z, y);
}

/** A wrong turn at `ai`'s coming junction (systems/smoke.ts): the lane after it, −1 if mid-turn. */
export function misrouteLanes(ai: AiDriver, x: number, z: number, rand: () => number): number {
  return laneHooks!.misroute(ai, x, z, rand);
}

/** Drive on this map's roads (boot only). */
export function useLanes(hooks: LaneHooks): void {
  laneHooks = hooks;
}

export type Mood = 'calm' | 'panic' | 'rage';

export interface Obstacle {
  x: number;
  z: number;
  /** Half-width used for the "is it in my lane" test. */
  halfWidth: number;
  /** It's the player (or their car): being held up by it gets a honk. */
  player?: boolean;
  /** The vehicle this point is part of (a long one is several points): never in its own way. */
  owner?: VehicleState | null;
  /** The floor it's on (a deck's height; 0 or left out on the ground): another level's isn't in the way. */
  floor?: number;
}

/** Is obstacle `o` on another level from `car` (over or under it on a deck)? */
export function offLevel(o: Obstacle, car: VehicleState): boolean {
  const d = (o.floor ?? 0) - (car.floor ?? 0);
  return d > LEVEL_GAP || d < -LEVEL_GAP;
}

/** Bodies reaching further than this from their middle show other drivers a point per collision circle, m. */
const LONG_REACH = CAR_BODY.reach + 0.3;

/**
 * The points other drivers see a vehicle as (`add` gets each): its middle
 * for a car, one per collision circle along a long body (a bus, a fire
 * truck, a limo), so whoever queues behind one stops at its tail rather
 * than its middle, and one crossing ahead is in the way along its length.
 */
export function vehicleObstacles(
  s: VehicleState,
  isPlayer: boolean,
  add: (x: number, z: number, halfWidth: number, isPlayer: boolean, owner: VehicleState) => void,
): void {
  const body = s.body ?? CAR_BODY;
  if (body.reach <= LONG_REACH) {
    add(s.x, s.z, 1, isPlayer, s);
    return;
  }
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  for (const o of body.offsets) add(s.x + fx * o, s.z + fz * o, body.halfWidth, isPlayer, s);
}

export const CRUISE_SPEED = 12;
export const TURN_SPEED = 6;
/** No progress for this long while trying to move = stuck. */
export const STUCK_SECONDS = 1.5;
/** Further than this from the lane line (shoved by a crash or blast): re-route. */
export const REROUTE_DISTANCE = 20;
/** Stuck this long, or backed out this often, without real progress: give up. */
const HOPELESS_SECONDS = 10;
const HOPELESS_ATTEMPTS = 6;
export const PANIC_SECONDS = 10;
export const RAGE_SECONDS = 12;
/** Held up by the player this long: honk, s. */
export const HONK_AFTER = 1.5;
/** A siren behind within this distance (same way) makes drivers pull over, m. */
export const YIELD_RANGE = 40;
/** A driver's reaction moving off from a stop, s: this plus up to REACT_SPREAD more, their own (from their cruise speed: no draw). */
export const REACT_MIN = 0.25;
export const REACT_SPREAD = 0.9;
/** ...after standing still at least this long, s. */
export const REACT_HELD = 1.5;

/**
 * A driver and its car's place on the road nearest (x, z), going as near
 * `heading`'s way as the road allows (a station's vehicle pulling out),
 * kept off the junctions. Null when no road near there suits.
 */
export function spawnAiAt(x: number, z: number, heading: number, rand: () => number): { driver: AiDriver; x: number; z: number; heading: number } | null {
  return laneHooks!.spawn(x, z, rand, heading);
}

/** A fresh driver heading for intersection (ix, iz) in `dir` (place the car yourself). */
export function createDriver(ix: number, iz: number, dir: Dir, rand: () => number): AiDriver {
  return {
    ix,
    iz,
    dir,
    next: chooseTurn(ix, iz, dir, rand),
    phase: 'approach',
    waited: 0,
    pushThrough: 0,
    cruise: CRUISE_SPEED * (0.85 + rand() * 0.3),
    turnSpeed: TURN_SPEED,
    progress: Infinity,
    stuck: 0,
    reversing: 0,
    stalled: 0,
    attempts: 0,
    bestProgress: Infinity,
    mood: 'calm',
    moodTimer: 0,
    yielding: 0,
    startled: 0,
    swerve: 0,
    blockedByPlayer: 0,
    hornCooldown: 0,
    honk: 0,
    urgent: false,
    overtaking: 0,
    turnCommitted: false,
    lineBeat: 0,
    goBeat: -1,
    held: 0,
    wantSpeed: 0,
    shift: 0,
    room: Infinity,
    fromX: 0,
    fromZ: 0,
    trait: 'normal',
    react: 0,
    halted: false,
    dawdle: 0,
    slowed: 0,
    wander: 0,
    runLight: false,
  };
}

/** A driver for a car put down anywhere (a mission target at a kerb): routed from where it stands. */
export function driverFor(car: VehicleState, rand: () => number): AiDriver {
  const ai = createDriver(0, 0, 0, rand);
  rerouteAi(ai, car, rand);
  return ai;
}

/**
 * Advance the driver along its lanes (systems/laneDriver.ts) and return
 * controls for this step. The returned object is reused: pass it to
 * stepVehicle before calling again.
 */
export function driveAi(ai: AiDriver, car: VehicleState, obstacles: Obstacle[], rand: () => number, dt: number): VehicleControls {
  return laneHooks!.drive(ai, car, obstacles, rand, dt);
}

/** Wedged somewhere it can't drive out of: better recycled (when nobody's looking). */
export function isHopeless(ai: AiDriver): boolean {
  return ai.stalled > HOPELESS_SECONDS || ai.attempts >= HOPELESS_ATTEMPTS;
}

/** Pick a fresh route from where the car is now: the nearest lane, the way the car is roughly facing. */
export function rerouteAi(ai: AiDriver, car: VehicleState, rand: () => number): void {
  laneHooks!.reroute(ai, car, rand);
}

/** Whose the nearest obstacle the last clearDistance() found was. */
let blockerOwner: VehicleState | null = null;

/**
 * Distance to the nearest obstacle ahead within our lane width, or Infinity.
 * `shift` checks a parallel line that far to our right instead (negative:
 * left, e.g. the oncoming lane when overtaking).
 */
export function clearDistance(car: VehicleState, obstacles: Obstacle[], shift = 0): number {
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  // A long vehicle's nose is further out than a car's: it keeps its distance from there.
  const longer = Math.max(0, (car.body ?? CAR_BODY).reach - CAR_BODY.reach);
  let best = Infinity;
  blockerOwner = null;
  for (const o of obstacles) {
    if (o.owner === car || offLevel(o, car)) continue;
    const rx = o.x - car.x;
    const rz = o.z - car.z;
    const along = rx * fx + rz * fz;
    if (along <= 0.5 || along > 30 + longer) continue;
    // Signed offset to our right (heading north, right is +x).
    const lateral = Math.abs(rz * fx - rx * fz - shift);
    const gap = along - 2.4 - longer;
    if (lateral < 1.1 + o.halfWidth && gap < best) {
      best = gap;
      blockerOwner = o.owner ?? null;
    }
  }
  return best;
}

/** The vehicle the last clearDistance() stopped for (null: someone on foot, or nothing). */
export function lastBlocker(): VehicleState | null {
  return blockerOwner;
}

/**
 * Is a strip `shift` m to the right of `car` (negative: left) empty from
 * `back` m behind to `ahead` m ahead? Anything there counts.
 */
export function stripClear(car: VehicleState, obstacles: Obstacle[], shift: number, back: number, ahead: number): boolean {
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  for (const o of obstacles) {
    if (o.owner === car || offLevel(o, car)) continue;
    const rx = o.x - car.x;
    const rz = o.z - car.z;
    const along = rx * fx + rz * fz;
    if (along < -back || along > ahead) continue;
    if (Math.abs(rz * fx - rx * fz - shift) < 1.1 + o.halfWidth) return false;
  }
  return true;
}

/**
 * Is the oncoming lane beside `car` empty of vehicles for `range` m ahead
 * (and a few metres back)? Moving or not, anything there counts (a
 * speeder only pulls out onto an empty stretch).
 */
export function oncomingClearOf(car: VehicleState, obstacles: Obstacle[], range: number): boolean {
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  for (const o of obstacles) {
    if (o.owner === car || offLevel(o, car)) continue;
    const rx = o.x - car.x;
    const rz = o.z - car.z;
    const along = rx * fx + rz * fz;
    if (along < -6 || along > range) continue;
    // Signed offset to our right: the oncoming lane is two lanes' offset to the left.
    const right = rz * fx - rx * fz;
    if (right < -2 * LANE_OFFSET - 3 || right > -1.6) continue;
    return false;
  }
  return true;
}

export type HitReaction = 'panic' | 'rage' | 'bail';

/**
 * The player just hit this driver hard: by its trait (an ordinary one 55%
 * panic for PANIC_SECONDS, 25% road rage for RAGE_SECONDS, the caller
 * handing the car a pursuit controller, 20% stop and bail out, the caller
 * ejecting them; a hothead mostly rages, a Sunday driver or someone on
 * their phone mostly panics or bails). Sets the mood; returns which.
 */
export function reactToHit(ai: AiDriver, rand: () => number): HitReaction {
  const r = rand();
  const [panic, rage] = TRAITS[ai.trait].hit;
  if (r < panic) {
    ai.mood = 'panic';
    ai.moodTimer = PANIC_SECONDS;
    ai.hornCooldown = 0;
    return 'panic';
  }
  if (r < panic + rage) {
    ai.mood = 'rage';
    ai.moodTimer = RAGE_SECONDS;
    return 'rage';
  }
  return 'bail';
}

/** Scared off by gunfire or a chase nearby: drive away fast (doesn't shorten a longer panic). */
export function scareDriver(ai: AiDriver, seconds: number): void {
  if (ai.mood === 'rage') return;
  ai.mood = 'panic';
  ai.moodTimer = Math.max(ai.moodTimer, seconds);
}

/**
 * An air horn in a driver's face: brake hard for `seconds` (stalled once
 * stopped), steering `swerve` (-1..1) as they do. Not one chasing the
 * player (rage), and not a longer startle cut short.
 */
export function startleDriver(ai: AiDriver, seconds: number, swerve: number): void {
  if (ai.mood === 'rage') return;
  ai.startled = Math.max(ai.startled, seconds);
  ai.swerve = swerve;
}

/**
 * Should a driver in `car` pull over for a siren in `siren`? Yes if it's
 * coming up behind in the same direction within YIELD_RANGE, or heading
 * straight at us close ahead.
 */
export function shouldYield(car: VehicleState, siren: VehicleState): boolean {
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  const rx = siren.x - car.x;
  const rz = siren.z - car.z;
  const along = rx * fx + rz * fz;
  const lateral = Math.abs(rx * fz - rz * fx);
  if (lateral > 7) return false;
  const turn = Math.abs(wrapAngle(siren.heading - car.heading));
  if (along < -2 && along > -YIELD_RANGE) return turn < 0.8;
  return along > 2 && along < 30 && turn > 2.3;
}
