/**
 * AI drivers. Each follows lane waypoints from intersection to intersection,
 * steering with pure pursuit and producing the same VehicleControls a player
 * would, so AI cars use the exact same physics. Pure pursuit has no notion of
 * walls, so a driver that stops closing on its waypoint backs out and turns,
 * and one shoved far off its lane picks a fresh route from where it is.
 *
 * Drivers react to the player too: one hit hard may panic (drive flat out,
 * honking, through corners and gaps it would normally wait for), fly into a
 * road rage (the game hands it a pursuit controller) or bail out; anyone
 * held up by the player leans on the horn; and a siren coming up behind
 * makes them pull over to the kerb and slow. Given the traffic lights, they
 * stop at the line on red (and on amber when there's room to), queue behind
 * each other without the gridlock breaker pushing through, and go on green;
 * panicking or urgent drivers run them.
 */
import { CAR_BODY, forwardSpeed, wrapAngle, type VehicleControls, type VehicleState } from '../entities/vehicle';
import { BLOCK_SIZE, ROAD_WIDTH } from '../world/city';
import {
  DIR_VEC,
  LANE_OFFSET,
  MAX_NODE,
  canLeave,
  chooseTurn,
  dirHeading,
  entryPoint,
  exitPoint,
  lanePoint,
  nodeValid,
  roadExists,
  reverse,
  turnLeft,
  turnRight,
  type Dir,
} from '../world/roads';
import type { SignalView } from '../world/signals';
import { len2 } from '../core/len';
import { LEVEL_GAP } from '../world/roadGraph';
import { TRAITS, reactDelay, type DriverTrait } from './driverTraits';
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
 * Another map's roads (Low Key's graph, systems/laneDriver.ts): set once at
 * boot, it spawns, drives and reroutes every driver in place of the grid.
 */
export interface LaneHooks {
  /** A driver and where to put its car, on a road near (x, z) (going `heading`'s way, if given); null if none suits. */
  spawn(x: number, z: number, rand: () => number, heading?: number): { driver: AiDriver; x: number; z: number; heading: number } | null;
  drive(ai: AiDriver, car: VehicleState, obstacles: Obstacle[], rand: () => number, dt: number): VehicleControls;
  reroute(ai: AiDriver, car: VehicleState, rand: () => number): void;
  /** Take the turns that lead toward (x, z) from now on (a pursuit following the roads); `y`: the floor it's on (a deck's). */
  aimAt(ai: AiDriver, x: number, z: number, y?: number): void;
  /** Take a wrong turn at the coming junction (anything but toward (x, z)); the lane it'll be on after it, or −1 if it's already mid-turn. */
  misroute(ai: AiDriver, x: number, z: number, rand: () => number): number;
}

let laneHooks: LaneHooks | null = null;

/** On a road graph, steer `ai`'s turns toward (x, z) (on floor `y`: a deck's) and return true; false on the grid (the caller routes itself). */
export function aimLanes(ai: AiDriver, x: number, z: number, y?: number): boolean {
  if (!laneHooks) return false;
  laneHooks.aimAt(ai, x, z, y);
  return true;
}

/** On a road graph, a wrong turn at `ai`'s coming junction (systems/smoke.ts): the lane after it, −1 if mid-turn, NaN on the grid. */
export function misrouteLanes(ai: AiDriver, x: number, z: number, rand: () => number): number {
  return laneHooks ? laneHooks.misroute(ai, x, z, rand) : NaN;
}

/** On a road graph: spawns go on the lane nearest a point itself, not the grid's 64 m lattice. */
export function onLanes(): boolean {
  return laneHooks !== null;
}

/** Drive on another map's roads from now on (boot only). */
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
const WAYPOINT_RADIUS = 4;
/** Must close this much on the waypoint to count as progress, m. */
const PROGRESS_STEP = 0.5;
/** No progress for this long while trying to move = stuck. */
export const STUCK_SECONDS = 1.5;
const REVERSE_SECONDS = 1;
const REVERSE_THROTTLE = -0.7;
/** Further than this from the lane line (shoved by a crash or blast): re-route. */
export const REROUTE_DISTANCE = 20;
/** This far past the waypoint it was approaching: re-route rather than U-turn. */
const OVERSHOOT_DISTANCE = 12;
/** On approach, steer for a point this far ahead along the lane line, m. */
const LOOKAHEAD = 10;
/** Stuck this long, or backed out this often, without real progress: give up. */
const HOPELESS_SECONDS = 10;
const HOPELESS_ATTEMPTS = 6;
/** Panicking drivers go this much over their cruise speed... */
const PANIC_SPEED = 2;
/** ...and leave half the usual gap. */
const PANIC_GAP = 0.45;
export const PANIC_SECONDS = 10;
export const RAGE_SECONDS = 12;
/** Held up by the player this long: honk, s. */
export const HONK_AFTER = 1.5;
/** Pulling over: this far toward the kerb from the lane centre, m, and no faster than this, m/s. */
const YIELD_SHIFT = 3;
const YIELD_SPEED = 3;
/** A siren behind within this distance (same way) makes drivers pull over, m. */
export const YIELD_RANGE = 40;
/** Stop with the nose this far short of the approach waypoint, m (the stop line is ~2 m before it). */
const STOP_SHORT = 2.8;
/** Braking for a light: the gentle deceleration a driver brakes with, m/s² (the one it judges an amber by is its trait's: 7 for most). */
const SIGNAL_EASE = 4;
/** Queued behind a red within this distance of the line, the wait doesn't count toward pushing through, m. */
const SIGNAL_QUEUE = 70;
/** Overtaking: this far left of our lane line (into the oncoming lane), for at least this long. */
const OVERTAKE_SHIFT = 2 * LANE_OFFSET;
const OVERTAKE_SECONDS = 1.6;
/** A left-turner starts looking for oncoming traffic this close to the entry, m. */
const GIVE_WAY_LOOK = 30;
/** Oncoming traffic further up the road than this is no concern, m. */
const GIVE_WAY_RANGE = 60;
/** Slower than this, an oncoming vehicle is waiting (queued, or turning left itself) and doesn't hold us up, m/s. */
const GIVE_WAY_MOVING = 1.2;
/** Anything moving in the first this-many metres of the road we turn into holds us up, m. */
const EXIT_ARM = 14;
/** Following: the braking a driver keeps in hand for the car ahead stopping, m/s², and the gap it stops at. */
const FOLLOW_DECEL = 5;
const FOLLOW_STOP = 2.6;
/** A left-turner stopped at the line waits this long after it may go before looking, s. */
const LINE_BEAT = 1.2;
/** Margin on top of our own clearing time, s. */
const GIVE_WAY_MARGIN = 1;
/** Someone on their phone wanders across the lane at this rate, rad/s. */
const WANDER_RATE = 0.7;
/** A speeder passes only with this much road before the junction, m... */
const PASS_ROOM = 35;
/** ...a car going under this share of the speed it wants... */
const PASS_SLOWER = 0.6;
/** ...and the oncoming lane empty this far ahead, m. */
const PASS_CLEAR = 60;
/** Stopped behind a car that hasn't moved off at a green this close to the junction: a dawdler (honked), m. */
const DAWDLE_NEAR = 22;
/** Held under this share of its pace behind a slower car: slowed (the impatient honk). */
const SLOWED_SHARE = 0.75;
/** Behind a car facing our way the gridlock breaker is this many times slower: a queue moves on, a wreck or a car left in the lane never does. */
const QUEUE_PATIENCE = 8;
/** A driver's reaction moving off from a stop, s: this plus up to REACT_SPREAD more, their own (from their cruise speed: no draw). */
export const REACT_MIN = 0.25;
export const REACT_SPREAD = 0.9;
/** ...after standing still at least this long, s. */
export const REACT_HELD = 1.5;

/**
 * Place a new AI car on a random lane. Returns null if the pick was off-map.
 * `t` is how far (0..1) along the segment leading to (ix, iz) to start.
 */
export function spawnAi(
  ix: number,
  iz: number,
  dir: Dir,
  t: number,
  rand: () => number,
): { driver: AiDriver; x: number; z: number; heading: number } | null {
  // On a road graph: a road near where the grid's lane would have been.
  if (laneHooks) return laneHooks.spawn(ix * BLOCK_SIZE, iz * BLOCK_SIZE, rand);
  const v = DIR_VEC[dir];
  // The segment must exist: both its ends are on the map.
  if (!nodeValid(ix - v.x, iz - v.z) || !canLeave(ix - v.x, iz - v.z, dir)) return null;
  const along = -BLOCK_SIZE * (1 - t) - 12 * t; // stay out of both intersections
  const p = lanePoint(ix, iz, dir, Math.min(-12, along));
  return {
    driver: createDriver(ix, iz, dir, rand),
    x: p.x,
    z: p.z,
    heading: dirHeading(dir),
  };
}

/** spawnAiAt keeps this far from a junction's middle, m (as spawnAi does). */
const AT_JUNCTION = 12;

/**
 * A driver and its car's place on the road nearest (x, z), going as near
 * `heading`'s way as the road allows (a station's vehicle pulling out):
 * the lane on that side of the road, kept off the junctions. Null when
 * the road there is off the map or closed.
 */
export function spawnAiAt(x: number, z: number, heading: number, rand: () => number): { driver: AiDriver; x: number; z: number; heading: number } | null {
  if (laneHooks) return laneHooks.spawn(x, z, rand, heading);
  // The grid: the road line nearest, then the way along it nearer `heading`.
  const kx = Math.round(x / BLOCK_SIZE);
  const kz = Math.round(z / BLOCK_SIZE);
  const alongX = Math.abs(z - kz * BLOCK_SIZE) <= Math.abs(x - kx * BLOCK_SIZE);
  const dir: Dir = alongX ? (Math.sin(heading) >= 0 ? 1 : 3) : Math.cos(heading) >= 0 ? 2 : 0;
  const v = DIR_VEC[dir];
  const at = alongX ? x : z;
  // The junction ahead, and how far short of it the car starts.
  const next = v.x + v.z > 0 ? Math.floor(at / BLOCK_SIZE) + 1 : Math.ceil(at / BLOCK_SIZE) - 1;
  const ix = alongX ? next : kx;
  const iz = alongX ? kz : next;
  const short = Math.min(BLOCK_SIZE - AT_JUNCTION, Math.max(AT_JUNCTION, Math.abs(next * BLOCK_SIZE - at)));
  return spawnAi(ix, iz, dir, (BLOCK_SIZE - short) / (BLOCK_SIZE - AT_JUNCTION), rand);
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

/** Reused output of driveAi (consume it before the next call). */
const controls: VehicleControls = { throttle: 0, steer: 0, handbrake: false };
const waypoint = { x: 0, z: 0 };
const aim = { x: 0, z: 0 };
/** Heading error to the aim point the last steerToward() chased, rad. */
let aimDiff = 0;

/** The point the driver is heading for: the entry to (ix, iz), or the exit when turning. */
function currentWaypoint(ai: AiDriver): { x: number; z: number } {
  return ai.phase === 'approach' ? entryPoint(ai.ix, ai.iz, ai.dir, waypoint) : exitPoint(ai.ix, ai.iz, ai.next, waypoint);
}

/**
 * Advance the driver's route and return controls for this step. The returned
 * object is reused: pass it to stepVehicle before calling again. `traits`:
 * drive the way its trait says (ordinary traffic, through heat.drive); a
 * scene's, a chase's or the police's road drives plainly. Panic, rage and
 * an urgent call override the trait anyway.
 */
export function driveAi(
  ai: AiDriver,
  car: VehicleState,
  obstacles: Obstacle[],
  rand: () => number,
  dt: number,
  signals?: SignalView | null,
  traits = false,
): VehicleControls {
  if (laneHooks) return laneHooks.drive(ai, car, obstacles, rand, dt);
  ai.hornCooldown = Math.max(0, ai.hornCooldown - dt);
  ai.yielding = Math.max(0, ai.yielding - dt);
  // Rage is timed by whoever is running the chase; panic wears off here.
  if (ai.mood === 'panic' && (ai.moodTimer -= dt) <= 0) ai.mood = 'calm';
  if (ai.startled > 0) {
    // Air-horned: stamp on the brake (swerving if they jerked the wheel), sit stalled, then a honk back.
    if ((ai.startled -= dt) <= 0) honk(ai, 0.5, 2);
    return speedTo(0, forwardSpeed(car), ai.swerve);
  }
  const panic = ai.mood === 'panic';
  const own = traits && ai.mood === 'calm' && !ai.urgent;
  const tune = TRAITS[own ? ai.trait : 'normal'];
  if (ai.phase === 'approach' && offRoute(ai, car)) rerouteAi(ai, car, rand);
  // The turn was planned a block back; the road rules may have changed since (the map
  // editor's VIEW IN 3D paving a street over): never on into a road that's now shut.
  if (!canLeave(ai.ix, ai.iz, ai.next)) ai.next = chooseTurn(ai.ix, ai.iz, ai.dir, rand);
  let target = currentWaypoint(ai);
  // Traffic lights (the light facing us as we approach): how far our nose is from the stop line.
  let light = signals && ai.phase === 'approach' && !panic && !ai.urgent ? signals.at(ai.ix, ai.iz, ai.dir) : null;
  if (light === 'green' || light === null) ai.runLight = false;
  // Committed to an amber it turned red on: over the line it goes (the all-red has it covered).
  else if (light === 'red' && ai.runLight && own) light = 'amber';
  const toLine = light && light !== 'green' ? len2(target.x - car.x, target.z - car.z) - STOP_SHORT - Math.max(1.7, (car.body ?? CAR_BODY).reach) : 0;
  // Held at a red short of the line: never on into the junction, however close the waypoint.
  const heldAtRed = light === 'red' && toLine > -0.5;
  // Turning left across oncoming traffic: wait at the entry for a gap (calm drivers only).
  const toEntry = len2(target.x - car.x, target.z - car.z);
  const leftTurn = ai.phase === 'approach' && ai.next === turnLeft(ai.dir) && !ai.turnCommitted && !panic && !ai.urgent;
  // Stopped at the line as the light goes green: the oncoming queue starts at the same
  // moment and is still standing, so look again after a beat (a stopped car isn't counted).
  if (leftTurn && !heldAtRed && light !== 'amber' && toEntry < STOP_SHORT + 6 && forwardSpeed(car) < 0.5) ai.lineBeat += dt;
  else if (!leftTurn || heldAtRed) ai.lineBeat = 0;
  // Turning right: the opposite left-turner (or cross traffic) already heading into our road goes first.
  const rightTurn = ai.phase === 'approach' && ai.next === turnRight(ai.dir) && !ai.turnCommitted && !panic && !ai.urgent;
  const givingWay =
    (leftTurn && toEntry < GIVE_WAY_LOOK && ((ai.lineBeat > 0 && ai.lineBeat < LINE_BEAT) || oncomingInWay(ai, car, obstacles))) ||
    (rightTurn && toEntry < GIVE_WAY_LOOK && exitTaken(ai, car, obstacles));
  // Moving off within a car's length of the line with the way clear: committed to the turn.
  if ((leftTurn || rightTurn) && !givingWay && (light === null || light === 'green') && toEntry < STOP_SHORT + 6 && forwardSpeed(car) > 0.3) ai.turnCommitted = true;
  if (len2(target.x - car.x, target.z - car.z) < WAYPOINT_RADIUS && !heldAtRed && !givingWay) {
    ai.progress = ai.bestProgress = Infinity;
    ai.stuck = ai.stalled = ai.attempts = 0;
    if (ai.phase === 'approach') {
      ai.phase = 'turning';
      ai.runLight = false;
    } else {
      // Through the intersection: now heading for the next one.
      ai.dir = ai.next;
      const v = DIR_VEC[ai.dir];
      ai.ix += v.x;
      ai.iz += v.z;
      ai.next = chooseTurn(ai.ix, ai.iz, ai.dir, rand);
      ai.phase = 'approach';
      ai.turnCommitted = false;
      ai.lineBeat = 0;
    }
    target = currentWaypoint(ai);
  }
  const distToWaypoint = len2(target.x - car.x, target.z - car.z);

  // Pull over (hug the kerb), or pull out into the oncoming lane to pass.
  // Not into road works at the kerb, though: there they slow down in the lane.
  // Someone on their phone wanders either side of the line.
  ai.shift =
    ai.phase === 'approach' && (ai.yielding > 0 || ai.overtaking > 0)
      ? ai.overtaking > 0
        ? -OVERTAKE_SHIFT
        : signals?.kerbWorks?.(ai.ix, ai.iz, ai.dir)
          ? 0
          : YIELD_SHIFT
      : tune.drift > 0 && ai.phase === 'approach'
        ? tune.drift * Math.sin((ai.wander += dt * WANDER_RATE))
        : 0;
  const steer = steerToward(ai, car, target);
  const diff = aimDiff;
  ai.fromX = car.x;
  ai.fromZ = car.z;
  ai.room = Infinity;

  if (ai.reversing > 0) {
    ai.reversing -= dt;
    return reverseOut(ai, steer);
  }

  // Slow for turns (and while about to make one); panic only slows for the sharpest.
  const turning = ai.next !== ai.dir;
  let wantSpeed = panic ? ai.cruise * PANIC_SPEED : ai.cruise * tune.cruise;
  const turnSpeed = ai.turnSpeed * tune.turn;
  if (panic) {
    if (Math.abs(diff) > 0.9) wantSpeed = Math.min(wantSpeed, turnSpeed * 1.8);
  } else {
    // In a hurry, brake later and harder into the corner.
    const brakeIn = ai.urgent ? 0.7 : 0.3;
    if (ai.phase === 'turning' && turning) wantSpeed = turnSpeed;
    else if (ai.phase === 'approach' && turning && distToWaypoint < 22 + turnSpeed) wantSpeed = turnSpeed + distToWaypoint * brakeIn;
    if (Math.abs(diff) > 0.6) wantSpeed = Math.min(wantSpeed, turnSpeed);
  }
  if (ai.yielding > 0 && ai.phase === 'approach') wantSpeed = Math.min(wantSpeed, YIELD_SPEED);
  if (panic && ai.hornCooldown <= 0) honk(ai, 0.2 + rand() * 0.25, 0.8 + rand());

  // Stop at the line on red, and on amber if there's room to stop (by the driver's own reckoning).
  let queued = false;
  if (light && light !== 'green' && ai.phase === 'approach') {
    const vNow = Math.max(0, forwardSpeed(car));
    const stopping = light === 'red' || toLine >= (vNow * vNow) / (2 * tune.amber);
    if (stopping && toLine > -0.5) {
      // A braking profile gentler than the one the amber decision assumes, so
      // a driver who has decided to stop stays able to; the last bit, a stop.
      const d = Math.max(0, toLine);
      wantSpeed = d < 0.4 ? 0 : Math.min(wantSpeed, Math.sqrt(2 * SIGNAL_EASE * tune.ease * d), d * 1.2);
      queued = toLine < SIGNAL_QUEUE;
      ai.room = d;
    } else if (light === 'amber' && own && toLine > -0.5) ai.runLight = true;
  }

  // Giving way: wait at the stop line, as at a red, so a light changing meanwhile finds us behind it.
  if (givingWay) {
    const d = Math.max(0, distToWaypoint - STOP_SHORT - Math.max(1.7, (car.body ?? CAR_BODY).reach));
    wantSpeed = d < 0.4 ? 0 : Math.min(wantSpeed, Math.sqrt(2 * SIGNAL_EASE * d), d * 1.2);
    queued = true;
    ai.room = Math.min(ai.room, d);
  }

  // Brake for anything in our path (in a hurry: pass it if the other lane is clear).
  const vF = forwardSpeed(car);
  if (ai.overtaking > 0) {
    ai.overtaking -= dt;
    if (ai.phase !== 'approach') ai.overtaking = 0;
  }
  if (ai.pushThrough > 0) {
    ai.pushThrough -= dt;
  } else {
    const hurry = panic || ai.urgent;
    const safe = 3 + Math.max(0, vF) * (hurry ? PANIC_GAP : 0.9 * tune.gap);
    let gap = clearDistance(car, obstacles, ai.overtaking > 0 ? -OVERTAKE_SHIFT : 0);
    // Read before a second clearDistance() (the passing lane) overwrites it.
    const playerAhead = blockerIsPlayer;
    const ahead = blockerOwner;
    // Behind a car facing our way (a queue, perhaps for a left-turner giving way): not a jam.
    const inQueue = ahead !== null && Math.cos(ahead.heading - car.heading) > 0.9;
    const aheadSpeed = ahead ? len2(ahead.vx, ahead.vz) : 0;
    // A speeder passes a slow car mid-block, never a queue at a light or anything near the junction.
    const passes =
      ai.urgent ||
      (tune.overtakes && inQueue && !queued && !givingWay && (light === null || light === 'green') && distToWaypoint > PASS_ROOM && aheadSpeed < wantSpeed * PASS_SLOWER);
    // Someone on foot in the road (over a crossing, a straggler, a dog): wait for them, never push through.
    const pedAhead = ahead === null && !playerAhead && gap < Infinity;
    if (passes && ai.overtaking <= 0 && ai.phase === 'approach' && gap < safe * 1.8 && !playerAhead) {
      const passing = clearDistance(car, obstacles, -OVERTAKE_SHIFT);
      if (passing > safe * 1.8 && (ai.urgent || (passing === Infinity && oncomingClearOf(car, obstacles, PASS_CLEAR)))) {
        ai.overtaking = OVERTAKE_SECONDS;
        gap = passing;
      }
    }
    // Close behind someone at a green near the line who hasn't moved off (not a jam mid-block): a honk.
    if (own && inQueue && !queued && aheadSpeed < 0.5 && distToWaypoint < DAWDLE_NEAR && gap < safe + 3) ai.dawdle += dt;
    else ai.dawdle = 0;
    if (ai.dawdle > tune.honkDawdler && ai.hornCooldown <= 0) honk(ai, 0.3 + rand() * 0.4, 3 + rand() * 3);
    if (gap < safe) {
      ai.slowed = 0;
      wantSpeed = 0;
      // Waiting behind cars at a red light isn't a jam, nor (for a while) in a queue.
      if (!queued && !pedAhead) ai.waited += inQueue ? dt / QUEUE_PATIENCE : dt;
      ai.blockedByPlayer = playerAhead ? ai.blockedByPlayer + dt : 0;
      if (ai.blockedByPlayer > tune.honkPlayer && ai.hornCooldown <= 0) honk(ai, 0.5 + rand() * 0.5, 2 + rand());
      if (ai.waited > 4) {
        // Gridlock breaker: ignore blockers briefly (physics still prevents overlap).
        ai.pushThrough = 1.5;
        ai.waited = 0;
      }
    } else {
      ai.waited = 0;
      ai.blockedByPlayer = 0;
      // Never faster than we could stop from short of it (gap ~2.3 is touching, for two cars).
      const free = wantSpeed;
      wantSpeed = Math.min(wantSpeed, Math.max(0, (gap - safe) * 0.8 + 2), Math.sqrt(2 * FOLLOW_DECEL * Math.max(0, gap - FOLLOW_STOP)));
      ai.room = Math.min(ai.room, Math.max(0, gap - FOLLOW_STOP));
      // Held well under its pace behind a slower car on the move: the impatient lean on the horn.
      if (own && inQueue && !queued && aheadSpeed > 1 && wantSpeed < free * SLOWED_SHARE) ai.slowed += dt;
      else ai.slowed = 0;
      if (ai.slowed > tune.honkSlow && ai.hornCooldown <= 0) honk(ai, 0.3 + rand() * 0.5, 3 + rand() * 2);
    }
  }

  // Stopped, then free to go: a beat first for some (late off the line; the car behind may honk).
  // Panic, an urgent call or a scene's road ends the beat at once.
  if (!own) ai.react = 0;
  if (ai.react > 0) {
    ai.react -= dt;
    wantSpeed = 0;
    ai.room = 0;
  } else if (wantSpeed < 0.5) {
    if (vF < 0.5) ai.halted = true;
  } else if (ai.halted) {
    ai.halted = false;
    if (own && tune.react[1] > 0 && ai.phase === 'approach') {
      ai.react = reactDelay(ai.trait, rand());
      wantSpeed = 0;
      ai.room = 0;
    }
  }

  // Everyone else (whose trait has no beat of its own above), after a real stop: a short
  // reaction of their own, so a queue pulls away from a green in a ripple. Giving way,
  // they're watching for the gap and go the moment it comes: no beat after that.
  if (givingWay || vF >= 0.3) ai.held = 0;
  else if (wantSpeed <= 0.5) ai.held += dt;
  if (!panic && !ai.urgent && tune.react[1] === 0 && ai.pushThrough <= 0 && vF < 0.3 && wantSpeed > 0.5) {
    if (ai.goBeat < 0) ai.goBeat = ai.held > REACT_HELD ? REACT_MIN + ((ai.cruise * 7919.17) % 1) * REACT_SPREAD : 0;
    if (ai.goBeat > 0) {
      ai.goBeat = Math.max(0, ai.goBeat - dt);
      wantSpeed = 0;
    }
  } else ai.goBeat = -1;

  trackProgress(ai, distToWaypoint, wantSpeed, dt);

  ai.wantSpeed = wantSpeed;
  return speedTo(wantSpeed, vF, steer);
}

/**
 * Between an off-screen driver's ticks (systems/simLod.ts): carry on with
 * the last decision, still steering for the lane every step and braking
 * within the room it had (so it stops at the line, or behind the car it
 * was following, as if it were thinking). Null once it reaches its
 * waypoint: time to decide where next, now.
 */
export function holdAi(ai: AiDriver, car: VehicleState): VehicleControls | null {
  const target = currentWaypoint(ai);
  if (len2(target.x - car.x, target.z - car.z) < WAYPOINT_RADIUS) return null;
  const steer = steerToward(ai, car, target);
  if (ai.reversing > 0) return reverseOut(ai, steer);
  let wantSpeed = ai.wantSpeed;
  if (ai.room < Infinity) {
    const d = ai.room - len2(car.x - ai.fromX, car.z - ai.fromZ);
    wantSpeed = d < 0.4 ? 0 : Math.min(wantSpeed, Math.sqrt(2 * SIGNAL_EASE * d), d * 1.2);
  }
  return speedTo(wantSpeed, forwardSpeed(car), steer);
}

/**
 * Pure pursuit. On approach, chase a point a little ahead on the lane line
 * (shifted ai.shift to the right) rather than the far waypoint, so a car
 * knocked sideways merges back onto the road instead of cutting across the
 * pavement into a building corner. Sets aimDiff.
 */
function steerToward(ai: AiDriver, car: VehicleState, target: { x: number; z: number }): number {
  let ax = target.x;
  let az = target.z;
  if (ai.phase === 'approach') {
    const v = DIR_VEC[ai.dir];
    const along = (car.x - target.x) * v.x + (car.z - target.z) * v.z;
    const ahead = Math.min(0, along + LOOKAHEAD);
    // Right of travel is (-v.z, v.x) (rightOf() without its allocation).
    ax = target.x + v.x * ahead - v.z * ai.shift;
    az = target.z + v.z * ahead + v.x * ai.shift;
  }
  aimDiff = wrapAngle(Math.atan2(ax - car.x, az - car.z) - car.heading);
  return Math.max(-1, Math.min(1, -aimDiff * 2.5));
}

/**
 * Back out with opposite lock: steering flips in reverse, so this swings
 * the nose toward the waypoint. Already lined up (nose in a corner)?
 * Swing a different way each time so the next try takes another line.
 */
function reverseOut(ai: AiDriver, steer: number): VehicleControls {
  controls.throttle = REVERSE_THROTTLE;
  controls.steer = Math.abs(steer) > 0.3 ? -steer : ai.attempts % 2 ? 0.8 : -0.8;
  controls.handbrake = false;
  return controls;
}

/** Throttle toward `wantSpeed` from `vF`, with `steer`. */
function speedTo(wantSpeed: number, vF: number, steer: number): VehicleControls {
  let throttle = Math.max(-1, Math.min(1, (wantSpeed - vF) * 0.4));
  // Our physics reverses on brake at a standstill; AI never wants that.
  if (vF < 0.6 && throttle < 0) throttle = 0;
  controls.throttle = throttle;
  controls.steer = steer;
  controls.handbrake = false;
  return controls;
}

/**
 * Wanting to move but not closing on the waypoint (nose in a wall, wedged on
 * a kerb) for STUCK_SECONDS starts a reverse. Standing still on purpose
 * (queueing behind a car) doesn't count.
 */
function trackProgress(ai: AiDriver, dist: number, wantSpeed: number, dt: number) {
  if (wantSpeed < 1) {
    ai.stuck = 0;
    return;
  }
  if (Number.isNaN(ai.progress)) {
    ai.progress = dist; // fresh baseline after backing out
    return;
  }
  if (dist < ai.progress - PROGRESS_STEP) {
    ai.progress = dist;
    ai.stuck = 0;
    if (ai.attempts === 0 || dist < ai.bestProgress - PROGRESS_STEP * 4) {
      // Genuinely further along than before the trouble started.
      ai.stalled = 0;
      ai.attempts = 0;
      ai.bestProgress = dist;
    }
    return;
  }
  ai.stuck += dt;
  ai.stalled += dt;
  if (ai.stuck > STUCK_SECONDS) {
    ai.stuck = 0;
    ai.reversing = REVERSE_SECONDS;
    ai.attempts++;
    ai.progress = NaN;
  }
}

/**
 * Must this driver think every step wherever it is (systems/simLod.ts)?
 * One worked up about the player (panic, rage), in a hurry (a call, the
 * police), pulling over for a siren, or held up by the player.
 */
export function fullRateDriver(ai: AiDriver): boolean {
  // A graph driver has no holdAi decision to carry on with between ticks.
  if (laneHooks) return true;
  return ai.mood !== 'calm' || ai.urgent || ai.yielding > 0 || ai.blockedByPlayer > 0 || ai.startled > 0;
}

/** Within this of the junction it's heading into, a driver off screen thinks at least at 15 Hz, m (systems/simLod.ts). */
export const JUNCTION_WATCH = 25;

/**
 * At or close to a junction (crossing it, or within JUNCTION_WATCH of its
 * entry): lights, give-way and cross traffic change within a slow tick,
 * so an off-screen driver here thinks no slower than 15 Hz.
 */
export function nearJunction(ai: AiDriver, car: VehicleState): boolean {
  if (ai.phase === 'turning') return true;
  const e = entryPoint(ai.ix, ai.iz, ai.dir, waypoint);
  return Math.abs(e.x - car.x) < JUNCTION_WATCH && Math.abs(e.z - car.z) < JUNCTION_WATCH;
}

/** Wedged somewhere it can't drive out of: better recycled (when nobody's looking). */
export function isHopeless(ai: AiDriver): boolean {
  return ai.stalled > HOPELESS_SECONDS || ai.attempts >= HOPELESS_ATTEMPTS;
}

/** Is an approaching car far from its lane line, or well past its waypoint? */
function offRoute(ai: AiDriver, car: VehicleState): boolean {
  const e = entryPoint(ai.ix, ai.iz, ai.dir, aim);
  const v = DIR_VEC[ai.dir];
  const rx = car.x - e.x;
  const rz = car.z - e.z;
  const along = rx * v.x + rz * v.z;
  const lateral = Math.abs(rx * v.z - rz * v.x);
  return lateral > REROUTE_DISTANCE || along > OVERSHOOT_DISTANCE;
}

/**
 * Pick a fresh route from where the car is now: the nearest road line, in the
 * direction the car is roughly facing, toward the next intersection ahead.
 */
export function rerouteAi(ai: AiDriver, car: VehicleState, rand: () => number): void {
  if (laneHooks) {
    laneHooks.reroute(ai, car, rand);
    return;
  }
  const clampNode = (n: number) => Math.max(-MAX_NODE, Math.min(MAX_NODE, n));
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  // Closer to a north-south road (x on a multiple of BLOCK_SIZE) or an east-west one?
  const offX = Math.abs(car.x - Math.round(car.x / BLOCK_SIZE) * BLOCK_SIZE);
  const offZ = Math.abs(car.z - Math.round(car.z / BLOCK_SIZE) * BLOCK_SIZE);
  let dir: Dir = offX < offZ ? (fz < 0 ? 0 : 2) : fx > 0 ? 1 : 3;
  // Either way along the road the rules allow; on a closed road (knocked
  // through the barriers), whichever way gets off it.
  for (let attempt = 0; attempt < 4; attempt++) {
    const leave = attempt < 2 ? canLeave : roadExists;
    const v = DIR_VEC[dir];
    // The road line we'll drive along...
    const ix0 = v.x === 0 ? clampNode(Math.round(car.x / BLOCK_SIZE)) : 0;
    const iz0 = v.z === 0 ? clampNode(Math.round(car.z / BLOCK_SIZE)) : 0;
    // ...and the first intersection on it whose entry point is still ahead.
    const pos = v.x !== 0 ? car.x : car.z;
    const sign = v.x !== 0 ? v.x : v.z;
    let n = sign > 0 ? Math.ceil(pos / BLOCK_SIZE) : Math.floor(pos / BLOCK_SIZE);
    const e = (k: number) => entryPoint(v.x !== 0 ? k : ix0, v.z !== 0 ? k : iz0, dir);
    const ahead = (k: number) => {
      const p = e(k);
      return (p.x - car.x) * v.x + (p.z - car.z) * v.z > 2;
    };
    if (!ahead(n)) n += sign;
    const ix = v.x !== 0 ? n : ix0;
    const iz = v.z !== 0 ? n : iz0;
    if (Math.abs(ix) <= MAX_NODE && Math.abs(iz) <= MAX_NODE && leave(ix - v.x, iz - v.z, dir)) {
      ai.ix = ix;
      ai.iz = iz;
      ai.dir = dir;
      ai.next = chooseTurn(ix, iz, dir, rand);
      ai.phase = 'approach';
      ai.progress = Infinity;
      ai.bestProgress = Infinity;
      ai.stuck = 0;
      return;
    }
    dir = reverse(dir); // off the edge of the map that way: turn round
  }
}

/**
 * Would turning left at (ai.ix, ai.iz) now cut across a vehicle coming the
 * other way? Anything on the oncoming approach or in the junction moving
 * toward or through it that arrives before we could clear the crossing
 * (longer for a long vehicle). Stopped ones don't count: a queue at a red,
 * or the opposite left-turner waiting too (so the two never wait on each
 * other).
 */
function oncomingInWay(ai: AiDriver, car: VehicleState, obstacles: Obstacle[]): boolean {
  const v = DIR_VEC[ai.dir];
  const cx = ai.ix * BLOCK_SIZE;
  const cz = ai.iz * BLOCK_SIZE;
  const half = ROAD_WIDTH / 2;
  const clearTime = (2 * (car.body ?? CAR_BODY).reach + ROAD_WIDTH) / ai.turnSpeed + GIVE_WAY_MARGIN;
  for (const o of obstacles) {
    const other = o.owner;
    if (!other || other === car || offLevel(o, car)) continue;
    const rx = o.x - cx;
    const rz = o.z - cz;
    // Up the road ahead of us (the oncoming side), or in the junction.
    const along = rx * v.x + rz * v.z;
    if (along < -half || along > GIVE_WAY_RANGE) continue;
    const lateral = rx * v.z - rz * v.x; // + to our left
    if (along > half && (lateral < -1 || lateral > half + 1)) continue; // a road beyond, or the far pavement
    // The start of the road we're turning into (its lane on the near side): the opposite
    // right-turner pulls into the same lane, just ahead of us.
    const exitArm = along >= 0 && lateral > half + 1 && lateral < half + EXIT_ARM;
    if (along <= half && Math.abs(lateral) > half + 1 && !exitArm) continue; // off the junction box
    const closing = -(other.vx * v.x + other.vz * v.z);
    const moving = len2(other.vx, other.vz) > GIVE_WAY_MOVING;
    if (!moving) continue;
    if (along <= half) return true; // already in the junction, going through
    if (closing > 0 && (along - half) / closing < clearTime) return true;
  }
  return false;
}

/**
 * Is somebody already moving into the road we're about to turn right into:
 * in the junction or the first metres of that road, going its way? (The
 * opposite left-turner who went first, or cross traffic finishing.)
 */
function exitTaken(ai: AiDriver, car: VehicleState, obstacles: Obstacle[]): boolean {
  const e = DIR_VEC[ai.next];
  const exitHeading = dirHeading(ai.next);
  const cx = ai.ix * BLOCK_SIZE;
  const cz = ai.iz * BLOCK_SIZE;
  const half = ROAD_WIDTH / 2;
  for (const o of obstacles) {
    const other = o.owner;
    if (!other || other === car || offLevel(o, car)) continue;
    const rx = o.x - cx;
    const rz = o.z - cz;
    const along = rx * e.x + rz * e.z;
    const across = rx * e.z - rz * e.x;
    // (A car's middle can be a couple of metres outside the box with its nose in it.)
    if (along < -half - 2 || along > half + EXIT_ARM || Math.abs(across) > half + 3) continue;
    if (other.vx * e.x + other.vz * e.z > GIVE_WAY_MOVING) return true;
    // Still swinging round toward our road (a left-turner early in its turn).
    const toward = wrapAngle(exitHeading - other.heading);
    if (along <= half && len2(other.vx, other.vz) > GIVE_WAY_MOVING && Math.abs(toward) < 1.8 && other.yawRate * toward > 0.15) return true;
  }
  return false;
}

/** Whether the nearest obstacle the last clearDistance() found was the player, and whose it was. */
let blockerIsPlayer = false;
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
  blockerIsPlayer = false;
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
      blockerIsPlayer = o.player === true;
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

function honk(ai: AiDriver, duration: number, cooldown: number): void {
  ai.honk = duration;
  ai.hornCooldown = cooldown;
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
