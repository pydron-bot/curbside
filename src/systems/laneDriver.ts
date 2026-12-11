/**
 * AI drivers on a road graph (Low Key's curved roads): the city's drivers'
 * habits on lanes of any shape. A route (`LaneRoute`, carried on the
 * driver as `ai.lanes`) is the lane being driven and how far along it, then
 * the curve through the next junction into the lane after. Each step the
 * car's place is projected onto the route (so a shove or a skid doesn't
 * lose it) and it steers by pure pursuit for a point ahead along it, at the
 * speed the road allows: slower into bends and turns, stopping at red
 * lights and giving way at plain junctions, holding back behind the car
 * ahead. Wanting to move and not getting anywhere backs it out; shoved far
 * off the road it picks up the nearest lane. The same VehicleControls a
 * player would make, so it drives with the same physics.
 *
 * Ordinary traffic drives the way its driver is (systems/driverTraits.ts:
 * pace, gap, ambers, braking, a late start, honks, a wander, overtaking);
 * scenes, chases and the police drive as a normal driver.
 *
 * Pure (no three.js). `laneHooks` plugs it into systems/traffic.ts, so
 * everything that drives, spawns or reroutes a driver there (Population's
 * traffic, police placement, scenes) uses the graph on this map.
 */
import { CAR_BODY, forwardSpeed, wrapAngle, type VehicleControls, type VehicleState } from '../entities/vehicle';
import { laneBack, laneEdge, type Pose, type RoadGraph, type RoadHit } from '../world/roadGraph';
import type { GraphSignals, Light } from '../world/graphSignals';
import { crossingBusy, crossingNearBack, stopLineBack } from '../world/crosswalks';
import { len2 } from '../core/len';
import { TRAITS, reactDelay } from './driverTraits';
import { REACT_HELD, REACT_MIN, REACT_SPREAD, TURN_SPEED, clearDistance, createDriver, lastBlocker, offLevel, stripClear, type AiDriver, type LaneHooks, type Obstacle } from './traffic';

export interface LaneRoute {
  /** The lane being driven, and the one taken at its end. */
  lane: number;
  next: number;
  /** Through the junction between them (u along the turn curve) rather than on `lane` (s along it). */
  turning: boolean;
  s: number;
  u: number;
  /** The turn curve's length, m (measured when the turn starts). */
  turnLen: number;
  /** Which lane across the road it keeps to (0 nearest the middle). */
  k: number;
  /** Metres made along the route: progress, for spotting a stuck car. */
  odo: number;
  /** The road ends here (a causeway's barrier): it stops short and turns round. */
  deadEnd: boolean;
  /** Turning round at a dead end: 1 pulling forward, −1 backing up, 0 not; the way it's swinging (+1: heading growing); seconds into this leg. */
  about: number;
  aboutSide: number;
  aboutT: number;
  /** The node it's making for (a pursuit), or −1 to wander. */
  goal: number;
  /** Or the point it's making for, on this edge (−1: none) this far along it a→b, m. */
  goalEdge: number;
  goalS: number;
  /**
   * Overtaking on a one-lane road: how far over into the oncoming lane
   * (0..1, eased), where it's heading (0 or 1), and the odometer reading it
   * can pull back in at.
   */
  pass: number;
  passWant: number;
  passUntil: number;
  /** Seconds before it'll change lanes again (two-lane roads). */
  changeIn: number;
  /** The lane it last came to a full stop at a stop sign on (−1: none), so it then goes. */
  stopped: number;
  /** Passing a slow car on the move at its own pace (a speeder), not crawling round something stopped. */
  passFast: boolean;
  /** Last aimAt(x, z, y) inputs cached on this route (graph is static, so identical targets skip nearest()). */
  aimX?: number;
  aimZ?: number;
  aimY?: number;
  /** Cached turn curve length for (turnFrom → turnTo) so routeAhead doesn't sample the Bézier twice a step. */
  turnFrom?: number;
  turnTo?: number;
  turnCache?: number;
}

/** Steer for a point this far ahead along the route, m (more at speed). */
/** Pulled over for a siren: this far toward the kerb, m, and this slow, m/s. */
const YIELD_SHIFT = 2;
const YIELD_SPEED = 3;
const LOOKAHEAD = 7;
const LOOKAHEAD_PER_MS = 0.45;
/** Braking it plans with for corners and lights, m/s². */
const PLAN_DECEL = 3.5;
/** Sideways grip it takes bends at, m/s². */
const BEND_GRIP = 3.2;
/** Look this far ahead for a bend, m. */
const BEND_LOOK = 14;
/** The car's nose stops this far short of the end of the lane at a barrier (it stands 1 m back, 0.5 m thick), m. */
const END_CLEAR = 2.6;
/** The car's middle stops this far behind a stop line (world/crosswalks.ts: behind the people's crossing where there is one), m. */
const STOP_BEHIND_LINE = 2.6;
/**
 * Turning round at a dead end, in legs at a crawl on full lock: forward
 * until the nose nears the road's edge or the barrier, back until the tail
 * nears the other edge, until it faces back down the road. A leg ends after
 * ABOUT_LEG s, or once it stops moving (it hit something).
 */
const ABOUT_SPEED = 2.2;
const ABOUT_LEG = 4;
const ABOUT_EDGE = 1.2;
const ABOUT_DONE = 0.4;
/** Queued at a dead end this long behind someone: turn round where it stands, s. */
const ABOUT_QUEUED = 1.5;
/** Following: braking kept in hand for the car ahead, and the gap it stops at, m. */
const FOLLOW_DECEL = 5;
const FOLLOW_STOP = 2.6;
/** Look for people on the crossings from this far before the stop line, m. */
const PEOPLE_LOOK = 30;
/** Giving way: someone inside the junction, or coming along the main road within this, holds us. */
const GIVE_WAY_RANGE = 26;
const GIVE_WAY_MOVING = 1.5;
/** Waiting at a give-way this long, they nose out anyway, s. */
const GIVE_WAY_PATIENCE = 5;
/** At a stop sign: this slow (m/s) within this far of the line (m) is a full stop. */
const STOPPED = 0.4;
const STOP_SIGN_NEAR = 2.5;
/** Further than this off the route line: pick up the nearest lane instead, m. */
const LOST_DISTANCE = 14;
const STUCK_SECONDS = 1.5;
const REVERSE_SECONDS = 1;
const PANIC_SPEED = 3;
/** Someone on their phone wanders across the lane at this rate, rad/s. */
const WANDER_RATE = 0.7;
/** Sat still at a green this close to the junction, the car ahead is a dawdler (a honk), m. */
const DAWDLE_NEAR = 22;
/** Held under this share of its pace behind a slower car: slowed (the impatient honk). */
const SLOWED_SHARE = 0.75;
/** Stopping for a light this far off or nearer it's queued: none of the impatient honks, m. */
const SIGNAL_QUEUE = 70;
/**
 * A speeder passes a car on the move mid-block on a one-lane road: one
 * going under FAST_SLOWER of its pace within FAST_GAP m, with the road to
 * get FAST_PAST m beyond it and FAST_ROOM m more before the junction (and
 * never with under FAST_MIN m left), the oncoming lane empty FAST_CLEAR m.
 */
const FAST_SLOWER = 0.6;
const FAST_GAP = 18;
const FAST_PAST = 3;
const FAST_ROOM = 8;
const FAST_MIN = 35;
const FAST_CLEAR = 60;
/**
 * Lane changes (two lanes each way): stuck behind something going under
 * this share of its pace, within CHANGE_GAP m, it moves over if the other
 * lane is clear CHANGE_BACK m behind to the gap + CHANGE_AHEAD ahead, at
 * most every CHANGE_EVERY s, not within CHANGE_END m of either junction
 * (the crossings are there).
 */
const CHANGE_SLOWER = 0.6;
const CHANGE_GAP = 16;
const CHANGE_BACK = 9;
const CHANGE_AHEAD = 12;
const CHANGE_EVERY = 6;
const CHANGE_END = 22;
/**
 * Overtaking on a one-lane road: stopped PASS_WAIT s behind a vehicle that
 * isn't moving (a breakdown, a wreck, a double-parked van), not at a light
 * or a crossing, with PASS_ROOM m of road left past it, it pulls out when
 * the oncoming lane is clear PASS_CLEAR m ahead, eases over in PASS_EASE s,
 * passes PASS_PAST m beyond it and pulls back in; something coming the other
 * way within PASS_ABORT m sends it back.
 */
const PASS_WAIT = 2.5;
const PASS_ROOM = 14;
const PASS_CLEAR = 45;
const PASS_EASE = 1.1;
const PASS_PAST = 9;
const PASS_ABORT = 16;
const PASS_SPEED = 6;
/** Behind something standing still mid-block on a one-lane road, it stops this much further back: room to pull out, m. */
const PASS_BACKOFF = 3.5;

const controls: VehicleControls = { throttle: 0, steer: 0, handbrake: false };
const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
const Q: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
const HIT: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
/** A point aimed at within this of a road makes for that road, m; it's re-aimed once it moves this far along it, m. */
const AIM_REACH = 40;
const AIM_SLACK = 4;
/** Routing toward a goal draws nothing. */
const NO_RAND = (): number => 0.5;

export function newRoute(): LaneRoute {
  return { lane: 0, next: 0, turning: false, s: 0, u: 0, turnLen: 0, k: 0, odo: 0, deadEnd: false, about: 0, aboutSide: 1, aboutT: 0, goal: -1, goalEdge: -1, goalS: 0, pass: 0, passWant: 0, passUntil: 0, changeIn: 0, stopped: -1, passFast: false };
}

/** Lane `k`'s offset on `lane`'s road, clamped to the lanes it has; `shift` more toward the kerb, staying on the road. */
function offsetOf(g: RoadGraph, lane: number, k: number, shift = 0): number {
  const e = laneEdge(lane);
  const o = g.laneOffset(e, Math.min(k, g.edges[e].lanes - 1));
  return shift > 0 ? Math.max(o, Math.min(o + shift, g.edges[e].width / 2 - 1.2)) : o;
}

/** The side of its edge a lane drives on: +1 the right of a→b. */
const right = (lane: number): number => (laneBack(lane) === 0 ? 1 : -1);

/** Pick the lane after `r.lane` (toward the goal if it has one); at a dead end, flag it. */
/** Indicating this far before the end of the lane, m (and through the turn). */
const SIGNAL_AHEAD = 30;

/** The indicator for the turn coming up (VehicleState.signal and the road and junction it's turning at). */
export function indicate(g: RoadGraph, r: LaneRoute, car: VehicleState): void {
  const soon = r.turning || g.laneEnd(r.lane) - r.s < SIGNAL_AHEAD;
  const kind = soon && !r.deadEnd ? g.turnKind(r.lane, r.next) : 'straight';
  car.signal = kind === 'left' ? -1 : kind === 'right' ? 1 : 0;
  car.signalEdge = car.signal !== 0 ? laneEdge(r.next) : -1;
  car.signalNode = car.signal !== 0 ? g.laneTo(r.lane) : -1;
}

function chooseNext(g: RoadGraph, r: LaneRoute, rand: () => number): void {
  r.next =
    r.goalEdge >= 0 ? g.stepTowardPoint(r.lane, r.goalEdge, r.goalS) : r.goal >= 0 ? g.stepToward(r.lane, r.goal) : g.chooseNext(r.lane, rand);
  r.deadEnd = laneEdge(r.next) === laneEdge(r.lane);
}

/**
 * Put `r` on the road nearest (x, z) at height `y` (a deck's, or the
 * ground's), going the way that's closest to `heading` (nose along
 * (sin h, cos h)). False if no road within `reach` m.
 */
export function routeFrom(g: RoadGraph, x: number, z: number, heading: number, rand: () => number, r: LaneRoute, reach = 40, y = 0): boolean {
  const hit = g.nearest(x, z, reach, HIT, y);
  if (!hit) return false;
  const hx = Math.sin(heading);
  const hz = Math.cos(heading);
  if (hit.node >= 0) {
    // In a junction: the lane out of it that points most our way.
    const outs = g.lanesFrom(hit.node);
    if (outs.length === 0) return false;
    let best = outs[0];
    let bd = -Infinity;
    for (const lane of outs) {
      g.lanePose(lane, g.laneStart(lane), 0, P);
      const d = P.tx * hx + P.tz * hz;
      if (d > bd) ((bd = d), (best = lane));
    }
    r.lane = best;
    r.s = g.laneStart(best);
  } else {
    g.centre(hit.edge, hit.s, P);
    let back = P.tx * hx + P.tz * hz >= 0 ? 0 : 1;
    // The way the road goes, if it's one-way; none on a closed or pedestrian road.
    if (!g.drivable(hit.edge * 2 + back)) back ^= 1;
    if (!g.drivable(hit.edge * 2 + back)) return false;
    r.lane = hit.edge * 2 + back;
    const s = back === 0 ? hit.s : g.edges[hit.edge].length - hit.s;
    r.s = Math.min(Math.max(s, g.laneStart(r.lane)), g.laneEnd(r.lane));
  }
  r.turning = false;
  r.u = 0;
  r.about = 0;
  r.pass = r.passWant = 0;
  r.stopped = -1;
  r.aimX = NaN;
  r.k = rand() < 0.5 ? 0 : 1;
  chooseNext(g, r, rand);
  return true;
}

/** Length of the turn curve from `from` into `to`, m (cached on the route). */
function cachedTurnLength(g: RoadGraph, r: LaneRoute): number {
  if (r.turnFrom === r.lane && r.turnTo === r.next && r.turnCache !== undefined) return r.turnCache;
  const len = turnLength(g, r.lane, r.next);
  r.turnFrom = r.lane;
  r.turnTo = r.next;
  r.turnCache = len;
  return len;
}

/** Length of the turn curve from `from` into `to`, m. */
function turnLength(g: RoadGraph, from: number, to: number): number {
  let len = 0;
  g.turnPose(from, to, 0, Q);
  let px = Q.x;
  let pz = Q.z;
  for (let i = 1; i <= 8; i++) {
    g.turnPose(from, to, i / 8, Q);
    len += len2(Q.x - px, Q.z - pz);
    px = Q.x;
    pz = Q.z;
  }
  return Math.max(1, len);
}

/**
 * Bring the route up to where the car is: project it onto the lane (or the
 * turn), moving on to the turn at the lane's end and to the next lane at
 * the turn's end. Returns how far the car is from the route line, m.
 */
export function trackRoute(g: RoadGraph, r: LaneRoute, x: number, z: number, rand: () => number): number {
  for (let pass = 0; pass < 3; pass++) {
    if (!r.turning) {
      const end = g.laneEnd(r.lane);
      g.lanePose(r.lane, r.s, offsetOf(g, r.lane, r.k), P);
      const ds = (x - P.x) * P.tx + (z - P.z) * P.tz;
      const s = Math.min(end, Math.max(r.s - 2, r.s + ds));
      if (s > r.s) r.odo += s - r.s;
      r.s = s;
      if (r.s >= end - 0.05 && !r.deadEnd) {
        r.turning = true;
        r.u = 0;
        r.turnLen = cachedTurnLength(g, r);
        continue;
      }
      g.lanePose(r.lane, r.s, offsetOf(g, r.lane, r.k), P);
      return len2(x - P.x, z - P.z);
    }
    g.turnPose(r.lane, r.next, r.u, P);
    const du = ((x - P.x) * P.tx + (z - P.z) * P.tz) / r.turnLen;
    const u = Math.min(1, Math.max(r.u, r.u + du));
    r.odo += (u - r.u) * r.turnLen;
    r.u = u;
    if (r.u >= 0.999) {
      r.lane = r.next;
      r.s = g.laneStart(r.lane);
      r.turning = false;
      chooseNext(g, r, rand);
      continue;
    }
    g.turnPose(r.lane, r.next, r.u, P);
    return len2(x - P.x, z - P.z);
  }
  return 0;
}

/** The point `ahead` m on along the route from where it stands, into `out`. */
export function routeAhead(g: RoadGraph, r: LaneRoute, ahead: number, out: Pose, shift = 0): Pose {
  if (!r.turning) {
    const end = g.laneEnd(r.lane);
    if (r.s + ahead <= end || r.deadEnd) return g.lanePose(r.lane, Math.min(end, r.s + ahead), offsetOf(g, r.lane, r.k, shift), out);
    const into = r.s + ahead - end;
    const len = cachedTurnLength(g, r);
    if (into < len) return g.turnPose(r.lane, r.next, into / len, out);
    const s = Math.min(g.laneEnd(r.next), g.laneStart(r.next) + into - len);
    return g.lanePose(r.next, s, offsetOf(g, r.next, r.k, shift), out);
  }
  const into = r.u * r.turnLen + ahead;
  if (into < r.turnLen) return g.turnPose(r.lane, r.next, into / r.turnLen, out);
  const s = Math.min(g.laneEnd(r.next), g.laneStart(r.next) + into - r.turnLen);
  return g.lanePose(r.next, s, offsetOf(g, r.next, r.k, shift), out);
}

/** The speed for the turn from `from` into `to`: straight on near cruising, corners at TURN_SPEED (× `corner`: the driver's). */
function turnSpeed(g: RoadGraph, from: number, to: number, cruise: number, corner: number): number {
  const kind = g.turnKind(from, to);
  return kind === 'straight' ? cruise * 0.85 : kind === 'uturn' ? 3 : TURN_SPEED * corner;
}

/** Fastest it can take the bend in the next BEND_LOOK m, m/s. */
function bendSpeed(g: RoadGraph, r: LaneRoute, x: number, z: number, heading: number): number {
  routeAhead(g, r, BEND_LOOK, Q);
  const toward = Math.atan2(Q.x - x, Q.z - z);
  const turn = Math.abs(wrapAngle(toward - heading)) * 2;
  const curvature = turn / BEND_LOOK;
  return curvature < 1e-3 ? Infinity : Math.sqrt(BEND_GRIP / curvature);
}

/**
 * At a plain junction (no lights): is anyone in it, or coming along a
 * bigger road toward it? (Our own road's traffic behind us doesn't count.)
 */
function mustGiveWay(g: RoadGraph, r: LaneRoute, car: VehicleState, obstacles: Obstacle[]): boolean {
  const node = g.laneTo(r.lane);
  const N = g.nodes[node];
  if (N.edges.length < 3) return false;
  const mine = g.edges[laneEdge(r.lane)];
  const major = mine.major;
  for (const o of obstacles) {
    const other = o.owner;
    if (!other || other === car || offLevel(o, car)) continue;
    const d = len2(o.x - N.x, o.z - N.z);
    if (d < N.radius) {
      // In the junction and moving through it (a stopped car in it is a wreck or a queue: go round).
      if (len2(other.vx, other.vz) > GIVE_WAY_MOVING) return true;
      continue;
    }
    if (major || d > GIVE_WAY_RANGE) continue;
    // Coming toward the junction, at speed, and not on our tail.
    const v = len2(other.vx, other.vz);
    if (v < GIVE_WAY_MOVING) continue;
    const closing = ((N.x - o.x) * other.vx + (N.z - o.z) * other.vz) / (d * v);
    if (closing < 0.7) continue;
    const behind = (o.x - car.x) * Math.sin(car.heading) + (o.z - car.z) * Math.cos(car.heading) < 0;
    if (behind && Math.cos(other.heading - car.heading) > 0.7) continue;
    return true;
  }
  return false;
}

function speedTo(want: number, vF: number, steer: number): VehicleControls {
  let throttle = Math.max(-1, Math.min(1, (want - vF) * 0.4));
  // Braking at a standstill reverses in our physics: AI never wants that.
  if (vF < 0.6 && throttle < 0) throttle = 0;
  controls.throttle = throttle;
  controls.steer = steer;
  controls.handbrake = false;
  return controls;
}

/** How far the car's body reaches ahead of (and behind) its middle, m. */
const reachOf = (car: VehicleState): number => car.body?.reach ?? CAR_BODY.reach;

/** Start turning round where it stands, swinging toward the middle of the road (the far lane has the room). */
function startAbout(g: RoadGraph, r: LaneRoute, car: VehicleState): void {
  const hit = g.nearest(car.x, car.z, LOST_DISTANCE, HIT, car.floor);
  if (!hit || hit.node >= 0) return;
  g.centre(hit.edge, hit.s, P);
  const toMiddle = wrapAngle(Math.atan2(P.x - car.x, P.z - car.z) - car.heading);
  r.about = 1;
  r.aboutSide = toMiddle >= 0 ? 1 : -1;
  r.aboutT = 0;
}

/** Is (x, z) near the edge of the road `edge` or past its end at `end` (0: its a end, else its b end)? */
function tight(g: RoadGraph, edge: number, atB: boolean, x: number, z: number, y = 0): boolean {
  const hit = g.nearest(x, z, LOST_DISTANCE, HIT, y);
  if (!hit) return true;
  if (hit.node >= 0 || hit.edge !== edge) return false;
  const E = g.edges[edge];
  return Math.abs(hit.lateral) > E.width / 2 - ABOUT_EDGE || (atB ? hit.s > E.length - END_CLEAR : hit.s < END_CLEAR);
}

/** A step of turning round: the controls, or null once it faces back down the road (back on the lane the other way). */
function turnAround(g: RoadGraph, r: LaneRoute, car: VehicleState, vF: number, rand: () => number, dt: number): VehicleControls | null {
  const edge = laneEdge(r.lane);
  const atB = laneBack(r.lane) === 0;
  const hit = g.nearest(car.x, car.z, LOST_DISTANCE, HIT, car.floor);
  if (!hit) {
    r.about = 0;
    return null;
  }
  // The way back: along the road away from its dead end.
  g.centre(hit.edge, hit.s, P);
  const back = Math.atan2(atB ? -P.tx : P.tx, atB ? -P.tz : P.tz);
  if (Math.abs(wrapAngle(back - car.heading)) < ABOUT_DONE) {
    routeFrom(g, car.x, car.z, car.heading, rand, r, 40, car.floor);
    return null;
  }
  r.aboutT += dt;
  const fx = Math.sin(car.heading) * reachOf(car);
  const fz = Math.cos(car.heading) * reachOf(car);
  const forward = r.about > 0;
  const lead = forward ? tight(g, edge, atB, car.x + fx, car.z + fz, car.floor) : tight(g, edge, atB, car.x - fx, car.z - fz, car.floor);
  if (r.aboutT > 0.5 && (lead || r.aboutT > ABOUT_LEG || (r.aboutT > 1.2 && Math.abs(vF) < 0.15))) {
    r.about = -r.about;
    r.aboutT = 0;
  }
  // Full lock the way it's swinging (the other lock backing up), at a crawl.
  if (r.about > 0) return speedTo(ABOUT_SPEED, vF, -r.aboutSide);
  controls.throttle = vF > -ABOUT_SPEED ? -0.6 : 0;
  controls.steer = r.aboutSide;
  controls.handbrake = false;
  return controls;
}

function honk(ai: AiDriver, duration: number, cooldown: number): void {
  ai.honk = duration;
  ai.hornCooldown = cooldown;
}

/**
 * One step of a lane driver: the controls (reused: use them before the next
 * call). `traits`: drive the way its driver is (ordinary traffic), unless
 * panicking, raging or urgent.
 */
export function driveLanes(
  g: RoadGraph,
  signals: GraphSignals | null,
  ai: AiDriver,
  car: VehicleState,
  obstacles: Obstacle[],
  rand: () => number,
  dt: number,
  traits = false,
): VehicleControls {
  let r = ai.lanes;
  if (!r) {
    r = ai.lanes = newRoute();
    if (!routeFrom(g, car.x, car.z, car.heading, rand, r, 40, car.floor)) {
      ai.stalled += dt;
      return speedTo(0, forwardSpeed(car), 0);
    }
  }
  ai.hornCooldown -= dt;
  if (ai.moodTimer > 0) {
    ai.moodTimer -= dt;
    if (ai.moodTimer <= 0) ai.mood = 'calm';
  }
  const own = traits && ai.mood === 'calm' && !ai.urgent;
  const tune = TRAITS[own ? ai.trait : 'normal'];
  const vF = forwardSpeed(car);
  const off = trackRoute(g, r, car.x, car.z, rand);
  if (off > LOST_DISTANCE) routeFrom(g, car.x, car.z, car.heading, rand, r, 40, car.floor);
  indicate(g, r, car);
  // Into the junction: a light it ran is behind it.
  if (r.turning) ai.runLight = false;

  // Steer for a point ahead along the route (over toward the kerb while a siren gets by,
  // out into the oncoming lane while overtaking).
  ai.yielding = Math.max(0, ai.yielding - dt);
  const yielding = ai.yielding > 0;
  r.changeIn = Math.max(0, r.changeIn - dt);
  if (r.pass !== r.passWant) r.pass = r.passWant > r.pass ? Math.min(1, r.pass + dt / PASS_EASE) : Math.max(0, r.pass - dt / PASS_EASE);
  // Overtaking is only ever on a lane (a turn or a changed road ends it).
  if (r.turning || g.edges[laneEdge(r.lane)].lanes !== 1 || g.edges[laneEdge(r.lane)].oneway !== 0) r.pass = r.passWant = 0;
  const passShift = r.pass > 0 ? -2 * offsetOf(g, r.lane, 0) * r.pass : 0;
  routeAhead(g, r, LOOKAHEAD + Math.max(0, vF) * LOOKAHEAD_PER_MS, Q, yielding && !signals?.kerbWorks(r.lane) ? YIELD_SHIFT : 0);
  if (passShift !== 0) {
    Q.x += -Q.tz * passShift;
    Q.z += Q.tx * passShift;
  } else if (tune.drift > 0 && !r.turning && !yielding) {
    // Someone on their phone wanders either side of the line.
    const d = tune.drift * Math.sin((ai.wander += dt * WANDER_RATE));
    Q.x += -Q.tz * d;
    Q.z += Q.tx * d;
  }
  const aim = wrapAngle(Math.atan2(Q.x - car.x, Q.z - car.z) - car.heading);
  const steer = Math.max(-1, Math.min(1, -aim * 2.5));

  // Backing out after getting stuck.
  if (ai.reversing > 0) {
    ai.reversing -= dt;
    controls.throttle = -0.7;
    controls.steer = Math.abs(steer) > 0.3 ? -steer : ai.attempts % 2 ? 0.8 : -0.8;
    controls.handbrake = false;
    return controls;
  }
  if (ai.startled > 0) {
    // Air-horned: stamp on the brake (swerving if they jerked the wheel), sit stalled, then a honk back.
    if ((ai.startled -= dt) <= 0) honk(ai, 0.5, 2);
    return speedTo(0, vF, Math.max(-1, Math.min(1, steer + ai.swerve)));
  }

  // Stopped at a dead end (at the barrier, or queued behind someone there): turn round.
  if (r.deadEnd && !r.turning && r.about === 0 && Math.abs(vF) < 0.5) {
    const toEnd = g.laneEnd(r.lane) - r.s;
    if (toEnd - reachOf(car) < END_CLEAR + 1 || (ai.held > ABOUT_QUEUED && toEnd < 80)) startAbout(g, r, car);
  }
  if (r.about !== 0) {
    const c = turnAround(g, r, car, vF, rand, dt);
    if (c) {
      ai.stalled += dt;
      ai.wantSpeed = ABOUT_SPEED;
      return c;
    }
  }

  const panic = ai.mood === 'panic';
  let givingWay = false;
  /** Stopping for a light not far off (or giving way): a queue, not a dawdler or a slowcoach. */
  let queued = false;
  let light: Light | null = null;
  const cruise = ai.cruise * tune.cruise;
  let want = cruise + (panic ? PANIC_SPEED : 0);
  want = Math.min(want, bendSpeed(g, r, car.x, car.z, car.heading) * tune.turn);
  if (yielding) want = Math.min(want, YIELD_SPEED);
  if (panic && ai.hornCooldown <= 0) honk(ai, 0.2 + rand() * 0.25, 0.8 + rand());

  if (!r.turning) {
    const toEnd = g.laneEnd(r.lane) - r.s;
    if (r.deadEnd) {
      // A barrier ahead: stop with the nose short of it, then turn round (below).
      want = Math.min(want, Math.sqrt(2 * PLAN_DECEL * Math.max(0, toEnd - reachOf(car) - END_CLEAR)));
    } else {
      want = Math.min(want, Math.sqrt(turnSpeed(g, r.lane, r.next, cruise, tune.turn) ** 2 + 2 * PLAN_DECEL * toEnd));
      light = panic || ai.urgent ? null : signals?.light(r.lane) ?? null;
      if (light === null || light === 'green') ai.runLight = false;
      // Committed to an amber it turned red on: over the line it goes (the all-red has it covered).
      else if (light === 'red' && ai.runLight && own) light = 'amber';
      const stopIn = toEnd - stopLineBack(g, r.lane) - STOP_BEHIND_LINE;
      if (light === 'red' || (light === 'amber' && vF * vF <= 2 * tune.amber * stopIn)) {
        // Stop at the line (on an amber only if there's room to, by the driver's own reckoning), braking the driver's way.
        if (stopIn > -1.5) {
          want = Math.min(want, Math.sqrt(2 * PLAN_DECEL * tune.ease * Math.max(0, stopIn)));
          queued = stopIn < SIGNAL_QUEUE;
        }
      } else if (light === 'amber' && own && stopIn > -1.5) ai.runLight = true;
      else if (light === null && !panic && !ai.urgent && stopIn < 10 && stopIn > -1.5) {
        if (g.nodes[g.laneTo(r.lane)].stop && !g.edges[laneEdge(r.lane)].major && r.stopped !== r.lane) {
          // Stop signs off a minor road: up to the line and a full stop, then give way as at any junction.
          want = Math.min(want, Math.sqrt(2 * PLAN_DECEL * Math.max(0, stopIn)));
          if (vF < STOPPED && stopIn < STOP_SIGN_NEAR) r.stopped = r.lane;
          givingWay = true;
        } else if (mustGiveWay(g, r, car, obstacles) && ai.waited < GIVE_WAY_PATIENCE) {
          // A plain junction: wait at the line while it's busy (not forever).
          want = Math.min(want, Math.sqrt(2 * PLAN_DECEL * Math.max(0, stopIn)));
          if (vF < 0.5) ai.waited += dt;
          givingWay = true;
        } else if (stopIn < 0) ai.waited = 0;
      }
    }
  }

  // People on a crossing: ours, before the junction, or the one we'll leave it by.
  // Wait at the line for either (a turner waits in the junction if they step
  // out after it's in), whatever the light says.
  if (!panic && !r.deadEnd) {
    if (!r.turning) {
      const stopIn = g.laneEnd(r.lane) - r.s - stopLineBack(g, r.lane) - STOP_BEHIND_LINE;
      if (stopIn > -1 && stopIn < PEOPLE_LOOK) {
        const node = g.laneTo(r.lane);
        if (crossingBusy(g, laneEdge(r.lane), node, right(r.lane), obstacles) || crossingBusy(g, laneEdge(r.next), node, right(r.next), obstacles)) {
          want = Math.min(want, Math.sqrt(2 * FOLLOW_DECEL * Math.max(0, stopIn)));
        }
      }
    } else {
      const toCrossing = (1 - r.u) * r.turnLen + crossingNearBack(g, laneEdge(r.next), g.laneFrom(r.next)) - STOP_BEHIND_LINE;
      if (toCrossing > -1 && crossingBusy(g, laneEdge(r.next), g.laneFrom(r.next), right(r.next), obstacles)) {
        want = Math.min(want, Math.sqrt(2 * FOLLOW_DECEL * Math.max(0, toCrossing)));
      }
    }
  }

  // The car ahead (or the player, or someone on foot). Overtaking: whatever's
  // in the lane it's heading for, and straight ahead too (the one it's getting
  // round, while it's still in front), let close in.
  if (givingWay) queued = true;
  const lightHeld = want;
  let gap = clearDistance(car, obstacles, 0);
  const blocker = lastBlocker();
  const single = !r.turning && g.edges[laneEdge(r.lane)].lanes === 1 && g.edges[laneEdge(r.lane)].oneway === 0;
  // Behind something standing still mid-block: further back, room to pull out round it.
  const roomy = single && blocker !== null && len2(blocker.vx, blocker.vz) < 0.5 && g.laneEnd(r.lane) - r.s - gap > PASS_ROOM + PASS_PAST;
  const safe = FOLLOW_STOP * (panic ? 0.5 : 1) + (roomy && r.pass === 0 ? PASS_BACKOFF : 0);
  // A speeder passes a slowcoach mid-block (never a queue at a light, nor near the junction).
  const fast = tune.overtakes && !queued && (light === null || light === 'green') && want >= cruise * 0.9;
  if (!r.turning && !r.deadEnd && !yielding && r.about === 0) gap = overtake(g, r, ai, car, obstacles, gap, blocker, lightHeld, vF, fast);
  if (r.pass === 0 && r.passWant === 0) r.passFast = false;
  if (r.pass > 0) {
    const across = -2 * offsetOf(g, r.lane, 0);
    const lane = clearDistance(car, obstacles, r.passWant === 1 ? across * (1 - r.pass) : -across * r.pass);
    const straight = clearDistance(car, obstacles, 0);
    gap = Math.min(lane, straight + safe - 0.6);
    // Slow while swinging out, then on past (a speeder going by a slowcoach at its own pace).
    if (!r.passFast) want = Math.min(want, Math.max(1.5 + (PASS_SPEED - 1.5) * r.pass, Math.min(vF, PASS_SPEED)));
  }
  if (gap < Infinity) {
    // The braking kept in hand for the car ahead is the driver's: a tailgater sits closer at speed.
    want = Math.min(want, Math.sqrt(((2 * FOLLOW_DECEL) / tune.gap) * Math.max(0, gap - safe)));
    if (gap < safe + 1 && isPlayerAhead(car, obstacles)) {
      ai.blockedByPlayer += dt;
      if (ai.blockedByPlayer > tune.honkPlayer && ai.hornCooldown <= 0) honk(ai, 0.5 + rand() * 0.5, 2 + rand());
    } else ai.blockedByPlayer = 0;
  } else ai.blockedByPlayer = 0;

  // Impatience (ordinary traffic): close behind someone sat still near the
  // junction at a green (a dawdler: not one waiting its turn at a stop sign or
  // a give-way), or held well under its pace behind a slower car on the move.
  // Not in a queue at a light, nor out passing.
  if (own && blocker !== null && !queued && r.pass === 0 && !r.turning && Math.cos(blocker.heading - car.heading) > 0.9) {
    const aheadSpeed = len2(blocker.vx, blocker.vz);
    if (aheadSpeed < 0.5 && light === 'green' && gap < safe + 3 && g.laneEnd(r.lane) - r.s < DAWDLE_NEAR) ai.dawdle += dt;
    else ai.dawdle = 0;
    if (aheadSpeed > 1 && gap >= safe && want < lightHeld * SLOWED_SHARE) ai.slowed += dt;
    else ai.slowed = 0;
    if (ai.hornCooldown <= 0) {
      if (ai.dawdle > tune.honkDawdler) honk(ai, 0.3 + rand() * 0.4, 3 + rand() * 3);
      else if (ai.slowed > tune.honkSlow) honk(ai, 0.3 + rand() * 0.5, 3 + rand() * 2);
    }
  } else ai.dawdle = ai.slowed = 0;

  // Stopped, then free to go: a beat first for some (a Sunday driver, someone
  // on their phone: late off the line, and the car behind may honk). Panic, an
  // urgent call or a scene's road ends it at once.
  if (!own) ai.react = 0;
  if (ai.react > 0) {
    ai.react -= dt;
    want = 0;
  } else if (want < 0.5) {
    if (vF < 0.5) ai.halted = true;
  } else if (ai.halted) {
    ai.halted = false;
    if (own && tune.react[1] > 0 && !r.turning) {
      ai.react = reactDelay(ai.trait, rand());
      want = 0;
    }
  }

  // Everyone else, after a real stop (a red, the car ahead, people over the
  // road): a short reaction of their own, so a queue pulls away from a green
  // in a ripple. Giving way they go the moment the gap comes.
  if (givingWay || vF >= 0.3) ai.held = 0;
  else if (want <= 0.5) ai.held += dt;
  if (!panic && !ai.urgent && tune.react[1] === 0 && vF < 0.3 && want > 0.5) {
    if (ai.goBeat < 0) ai.goBeat = ai.held > REACT_HELD ? REACT_MIN + ((ai.cruise * 7919.17) % 1) * REACT_SPREAD : 0;
    if (ai.goBeat > 0) {
      ai.goBeat = Math.max(0, ai.goBeat - dt);
      want = 0;
    }
  } else ai.goBeat = -1;

  // Wanting to move and not getting anywhere: back out and try again.
  if (want > 1 && vF < 0.4 && gap > safe + 1) {
    ai.stuck += dt;
    ai.stalled += dt;
    if (ai.stuck > STUCK_SECONDS) {
      ai.stuck = 0;
      ai.reversing = REVERSE_SECONDS;
      ai.attempts++;
    }
  } else if (vF > 1) {
    ai.stuck = 0;
    if (r.odo - ai.bestProgress > 4) {
      ai.bestProgress = r.odo;
      ai.stalled = 0;
      ai.attempts = 0;
    }
  }

  ai.wantSpeed = want;
  return speedTo(want, vF, steer);
}

/**
 * Getting round what's in the way: a lane change on a road with two lanes
 * each way, or out into the oncoming lane past something stopped on a
 * one-lane road, and back in. Returns the gap to follow (the new lane's).
 */
function overtake(
  g: RoadGraph,
  r: LaneRoute,
  ai: AiDriver,
  car: VehicleState,
  obstacles: Obstacle[],
  gap: number,
  blocker: VehicleState | null,
  free: number,
  vF: number,
  fast: boolean,
): number {
  const E = g.edges[laneEdge(r.lane)];
  const toEnd = g.laneEnd(r.lane) - r.s;
  const off = offsetOf(g, r.lane, r.k);
  if (E.lanes >= 2) {
    if (r.changeIn > 0 || gap > CHANGE_GAP || !blocker || toEnd < CHANGE_END || r.s - g.laneStart(r.lane) < CHANGE_END) return gap;
    if (len2(blocker.vx, blocker.vz) > ai.cruise * CHANGE_SLOWER || free < ai.cruise * CHANGE_SLOWER) return gap;
    const k = r.k === 0 ? 1 : 0;
    const shift = offsetOf(g, r.lane, k) - off;
    if (!stripClear(car, obstacles, shift, CHANGE_BACK, gap + CHANGE_AHEAD)) return gap;
    r.k = k;
    r.changeIn = CHANGE_EVERY;
    return clearDistance(car, obstacles, shift);
  }
  // No oncoming lane to pull out into: a median, or a one-way road.
  if (E.median > 0.1 || E.oneway !== 0) return gap;
  const across = -2 * offsetOf(g, r.lane, 0);
  if (r.passWant === 1) {
    // Out there: back in once past it, or at once if something's coming.
    // (Strips are relative to the car, which is r.pass of the way across.)
    const coming = !stripClear(car, obstacles, across * (1 - r.pass), 0, PASS_ABORT);
    if (coming || (r.odo >= r.passUntil && stripClear(car, obstacles, -across * r.pass, 3, 6))) r.passWant = 0;
    return gap;
  }
  if (r.pass > 0) return gap;
  if (fast && blocker && gap < FAST_GAP && passFast(r, car, obstacles, gap, blocker, free, toEnd, across)) return clearDistance(car, obstacles, across);
  // Stopped behind something standing still (not a queue at a light or a crossing), room to get by.
  if (!blocker || ai.held < PASS_WAIT || vF > 0.5 || gap > 12 || free < 3 || len2(blocker.vx, blocker.vz) > 0.5) return gap;
  if (toEnd < gap + PASS_ROOM + PASS_PAST) return gap;
  if (!stripClear(car, obstacles, across, 6, Math.min(PASS_CLEAR, toEnd))) return gap;
  r.passWant = 1;
  r.passFast = false;
  r.passUntil = r.odo + gap + 2 * (blocker.body?.reach ?? CAR_BODY.reach) + 2.4 + PASS_PAST;
  ai.held = 0;
  return clearDistance(car, obstacles, across);
}

/**
 * A speeder behind a slowcoach on the move (going its way, under
 * FAST_SLOWER of the speeder's pace, not the player) with the road to do it
 * and the oncoming lane empty: out it goes, at its own pace. True if it did.
 */
function passFast(r: LaneRoute, car: VehicleState, obstacles: Obstacle[], gap: number, blocker: VehicleState, free: number, toEnd: number, across: number): boolean {
  const ahead = len2(blocker.vx, blocker.vz);
  if (ahead < 1 || ahead > free * FAST_SLOWER || Math.cos(blocker.heading - car.heading) < 0.9) return false;
  // Ground covered while gaining the gap, both car lengths and FAST_PAST on it at the speed difference.
  const by = gap + 2 * (blocker.body?.reach ?? CAR_BODY.reach) + 2.4 + FAST_PAST;
  const need = (by * free) / (free - ahead);
  if (toEnd < Math.max(FAST_MIN, need + FAST_ROOM) || isPlayerAhead(car, obstacles)) return false;
  // On along the straight past the junction too: something coming out of it would meet us.
  if (!stripClear(car, obstacles, across, 6, FAST_CLEAR)) return false;
  r.passWant = 1;
  r.passFast = true;
  r.passUntil = r.odo + need;
  return true;
}

/** Was the obstacle the last clearDistance() found the player? (Checked again here: cheap, and keeps traffic.ts's state private.) */
function isPlayerAhead(car: VehicleState, obstacles: Obstacle[]): boolean {
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  for (const o of obstacles) {
    if (!o.player || o.owner === car || offLevel(o, car)) continue;
    const along = (o.x - car.x) * fx + (o.z - car.z) * fz;
    const lateral = Math.abs((o.z - car.z) * fx - (o.x - car.x) * fz);
    if (along > 0.5 && along < 8 && lateral < 1.1 + o.halfWidth) return true;
  }
  return false;
}

/**
 * The hooks that run systems/traffic.ts's drivers on this graph: spawning
 * near where the grid would have put them, driving, rerouting.
 */
export function laneHooks(g: RoadGraph, signals: GraphSignals | null): LaneHooks {
  return {
    spawn(x, z, rand, heading) {
      const r = newRoute();
      if (!routeFrom(g, x, z, heading ?? rand() * Math.PI * 2, rand, r, 45)) return null;
      // Off the junctions, a few metres into the lane.
      const lo = g.laneStart(r.lane) + 6;
      const hi = g.laneEnd(r.lane) - 6;
      if (hi <= lo) return null;
      r.s = Math.min(hi, Math.max(lo, r.s));
      // Not onto a causeway heading for its barrier.
      if (r.deadEnd) return null;
      g.lanePose(r.lane, r.s, offsetOf(g, r.lane, r.k), P);
      const driver = createDriver(rand);
      driver.lanes = r;
      driver.bestProgress = 0;
      return { driver, x: P.x, z: P.z, heading: Math.atan2(P.tx, P.tz) };
    },
    drive(ai, car, obstacles, rand, dt, traits) {
      return driveLanes(g, signals, ai, car, obstacles, rand, dt, traits);
    },
    reroute(ai, car, rand) {
      const r = (ai.lanes ??= newRoute());
      r.goal = r.goalEdge = -1;
      r.aimX = NaN;
      routeFrom(g, car.x, car.z, car.heading, rand, r, 40, car.floor);
      ai.stuck = 0;
      ai.reversing = 0;
      ai.attempts = 0;
      ai.stalled = 0;
      ai.bestProgress = r.odo;
    },
    aimAt(ai, x, z, y) {
      const r = ai.lanes;
      if (!r) return;
      const y0 = y ?? 0;
      if (r.aimX === x && r.aimZ === z && r.aimY === y0 && (r.goal >= 0 || r.goalEdge >= 0)) return;
      r.aimX = x;
      r.aimZ = z;
      r.aimY = y0;
      // The road the point is on (at its level: the deck, or the road under it), so it turns into it rather than passing the junction nearest it.
      const hit = g.nearest(x, z, AIM_REACH, HIT, y);
      if (hit && hit.node < 0) {
        if (r.goalEdge === hit.edge && Math.abs(r.goalS - hit.s) < AIM_SLACK) return;
        r.goal = -1;
        r.goalEdge = hit.edge;
        r.goalS = hit.s;
      } else {
        const goal = hit ? hit.node : g.nearestNode(x, z);
        if (goal === r.goal && r.goalEdge < 0) return;
        r.goal = goal;
        r.goalEdge = -1;
      }
      // Re-pick the coming turn now, unless already in it.
      if (!r.turning) chooseNext(g, r, NO_RAND);
    },
    misroute(ai, x, z, rand) {
      const r = ai.lanes;
      if (!r || r.turning) return -1;
      r.goal = r.goalEdge = -1;
      r.aimX = NaN;
      r.next = g.stepAway(r.lane, g.nearestNode(x, z), rand);
      r.deadEnd = laneEdge(r.next) === laneEdge(r.lane);
      return r.next;
    },
  };
}
