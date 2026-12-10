/**
 * Arcade vehicle physics on the XZ ground plane. Pure functions, no three.js,
 * so it can be unit-tested and tuned in isolation.
 *
 * Conventions: 1 unit = 1 m. `heading` is the rotation about +Y in radians;
 * a heading of h points the car's nose along (sin h, cos h) in (x, z), which
 * matches three.js `rotation.y = h` for a mesh whose front faces local +Z.
 * With the top-down camera, screen-up is -Z (heading PI) and screen-right is +X.
 *
 * The feel, in short: each car reaches exactly its `maxSpeed` flat out; grip
 * only turns a car as fast as `latAccel` allows (so corners taken flat out
 * understeer wide and you brake or drift into them); the handbrake kicks the
 * rear loose into a drift you hold with the throttle, steer with the wheel
 * (countersteer straightens it) and leave by lifting off; handbrake + throttle
 * from a standstill is a burnout that launches the car when you let go.
 * There's a vertical axis too, for ramps: airborne cars fly ballistic with no
 * grip or steering until they land. Burst tyres (a stinger, systems/stinger.ts)
 * cut the top speed, power, brakes and grip and pull the car to one side.
 * A hard shove on the rear quarter (a PIT: systems/physics.ts collideVehicles)
 * knocks the tyres loose (`spin`): the wheel barely answers and the car
 * slews round, swapping ends if it's still rolling forward, until they bite.
 */

import { len2 } from '../core/len';

export interface VehicleSpec {
  /** Top forward speed flat out on the level, m/s: the car really reaches it. */
  maxSpeed: number;
  /** Top reverse speed, m/s. */
  maxReverseSpeed: number;
  /** Engine acceleration at standstill, m/s². Tapers so drag balances it at maxSpeed. */
  accel: number;
  reverseAccel: number;
  /** Deceleration when braking against the direction of travel, m/s². */
  brakeDecel: number;
  /** Extra longitudinal deceleration while the handbrake is on, m/s². */
  handbrakeDecel: number;
  /** Aerodynamic-ish drag, fraction of speed lost per second. */
  drag: number;
  /** Constant coast-down deceleration, m/s². */
  rollingResistance: number;
  /** Peak yaw rate at full lock, rad/s. */
  steerRate: number;
  /** Speed at which steering reaches full authority, m/s. */
  steerFullSpeed: number;
  /** Steering authority halves by this speed above steerFullSpeed, m/s. */
  steerFalloffSpeed: number;
  /** How quickly yaw rate follows input, 1/s (high = twitchy, low = heavy). */
  steerResponse: number;
  /** Lateral grip: fraction of sideways slip removed per second (as exp rate). */
  grip: number;
  /** Lateral grip with the handbrake on (lower = more drift). */
  handbrakeGrip: number;
  /** Yaw-rate multiplier while handbraking (rear steps out). */
  handbrakeYawBoost: number;
  /**
   * Cornering limit, m/s²: on grip the yaw rate is capped at latAccel / speed,
   * so a flat-out corner runs wide (and scrubs speed) unless you brake or drift.
   */
  latAccel: number;
  /** Lateral grip while the rear is still loose after a handbrake (a drift). */
  driftGrip: number;
  /** How fast a drift's loose rear grips again off the throttle, 1/s (on the throttle it holds longer). */
  driftRecover: number;
  /** Share of the sideways speed a power slide scrubs that goes into forward speed (drifts keep their pace). */
  driftCarry: number;
  /** Mass relative to a sedan, for car-on-car collisions and who gets hurt. */
  mass: number;
  /** Extra acceleration of a launch after a burnout (default LAUNCH_ACCEL): muscle cars leave harder. */
  launch?: number;
  /** Seconds of burnout to a full launch charge (default BURNOUT_CHARGE). */
  burnoutCharge?: number;
}

export interface VehicleState {
  x: number;
  z: number;
  heading: number;
  vx: number;
  vz: number;
  yawRate: number;
  /** Height of the car above the road, m (0 on the ground; >0 on a ramp or flying). */
  y: number;
  /**
   * Height of the road under it, m: a deck's (a bridge, an overpass:
   * world/decks.ts), else 0. It's drawn at floor + y; cars on other floors
   * don't touch.
   */
  floor?: number;
  /** Vertical speed, m/s (while airborne). */
  vy: number;
  /** Off the ground: no grip, no steering, no engine until it lands. */
  airborne: boolean;
  /** 0..1, how loose the rear is: 1 on the handbrake, fading as grip comes back. */
  slide: number;
  /** 0..1 burnout charge while held on the handbrake with the throttle down. */
  burnout: number;
  /** Seconds left of a launch (after a burnout), with extra acceleration. */
  launchTime: number;
  /**
   * 0..1, knocked loose by a hit on the rear quarter (a PIT): the steering
   * fades out and the car slews round on what yaw it was given (SPIN_*).
   */
  spin: number;
  /**
   * Indicating a turn (Low Key's lane drivers): −1 left, +1 right, 0 not;
   * the road it's turning into and the junction (-1: none). The look
   * blinks it; people at a crossing over that road read it.
   */
  signal?: number;
  signalEdge?: number;
  signalNode?: number;
  /**
   * Collision shape (circles along the body). Set from the archetype when a
   * car is built or restyled; left out (a standard car) by createVehicleState,
   * so Object.assign(sim, createVehicleState(...)) keeps the car's own.
   */
  body?: CarBody;
}

/**
 * A vehicle's footprint for collisions: circles of `radius` at `offsets`
 * along its forward axis. Long vehicles get more circles (a bus is five),
 * two-wheelers small ones. `reach` is how far the body extends from the
 * centre (furthest circle's edge), `halfWidth` how far to the side.
 */
export interface CarBody {
  radius: number;
  offsets: readonly number[];
  reach: number;
  halfWidth: number;
}

/** Circles of `radius` spread evenly from `rear` to `front` (circle centres), n of them. */
function makeBody(radius: number, rear: number, front: number, n: number, halfWidth = radius): CarBody {
  const offsets: number[] = [];
  for (let i = 0; i < n; i++) offsets.push(n === 1 ? (rear + front) / 2 : rear + ((front - rear) * i) / (n - 1));
  const reach = Math.max(...offsets.map((o) => Math.abs(o))) + radius;
  return { radius, offsets, reach, halfWidth };
}

/** The standard car: three 0.98 m circles 1.38 m apart (sedan-sized, ~4.7 m long). */
export const CAR_BODY: CarBody = makeBody(0.98, -1.38, 1.38, 3, 0.98);

/**
 * dst = src, field by field: the sim keeps last step's state of every car for
 * render interpolation, and Object.assign there boxed numbers every step.
 */
export function copyVehicleState(dst: VehicleState, src: VehicleState): void {
  dst.x = src.x;
  dst.z = src.z;
  dst.heading = src.heading;
  dst.vx = src.vx;
  dst.vz = src.vz;
  dst.yawRate = src.yawRate;
  dst.y = src.y;
  dst.floor = src.floor;
  dst.vy = src.vy;
  dst.airborne = src.airborne;
  dst.slide = src.slide;
  dst.burnout = src.burnout;
  dst.launchTime = src.launchTime;
  dst.spin = src.spin;
  dst.signal = src.signal;
  dst.signalEdge = src.signalEdge;
  dst.signalNode = src.signalNode;
  dst.body = src.body;
}

export interface VehicleControls {
  /** -1 (brake/reverse) .. 1 (full throttle) */
  throttle: number;
  /** -1 (left) .. 1 (right), screen-relative when driving up the screen */
  steer: number;
  handbrake: boolean;
  /** Nitro: more power and a higher top speed while held (the caller meters the tank). */
  boost?: boolean;
}

/**
 * A car's tyres, if any are burst (the stinger: systems/stinger.ts). Kept on
 * the car's DamageState, so a respray or a fresh car mends them.
 */
export interface Tyres {
  /** 0..1, how far gone: 1 is running on the rims. */
  flat?: number;
  /** -1..1: which way the flats drag the nose (+ is a positive yaw rate) and how hard. */
  pull?: number;
}

export const SEDAN: VehicleSpec = {
  maxSpeed: 33,
  maxReverseSpeed: 9,
  accel: 14,
  reverseAccel: 7,
  brakeDecel: 26,
  handbrakeDecel: 6,
  drag: 0.04,
  rollingResistance: 1.2,
  steerRate: 2.6,
  steerFullSpeed: 6,
  steerFalloffSpeed: 30,
  steerResponse: 10,
  grip: 9,
  handbrakeGrip: 1.4,
  handbrakeYawBoost: 1.5,
  latAccel: 21,
  driftGrip: 2.5,
  driftRecover: 2.2,
  driftCarry: 0.35,
  mass: 1,
};

export type VehicleArchetype =
  | 'sedan'
  | 'compact'
  | 'sports'
  | 'van'
  | 'police'
  | 'taxi'
  | 'pickup'
  | 'muscle'
  | 'limo'
  | 'police_suv'
  | 'swat'
  | 'ambulance'
  | 'firetruck'
  | 'garbage_truck'
  | 'tow_truck'
  | 'ice_cream_van'
  | 'bus'
  | 'scooter'
  | 'cop_bike'
  // The country's (Northridge: docs/BLENDER_TODO.md §17.9, §17.10); vehicles.glb builds them only on a country map.
  | 'logging_truck'
  | 'wagon'
  | 'rv'
  | 'snowplough'
  | 'atv'
  | 'snowmobile';

/** Driven only on a country map (main.ts leaves their models out elsewhere). */
export const COUNTRY_ARCHETYPES: ReadonlySet<VehicleArchetype> = new Set<VehicleArchetype>(['logging_truck', 'wagon', 'rv', 'snowplough', 'atv', 'snowmobile']);

/** Police vehicles: the force's own (stealing one is a crime, ramming one too). */
export function isPoliceArchetype(a: VehicleArchetype): boolean {
  return a === 'police' || a === 'police_suv' || a === 'swat' || a === 'cop_bike';
}

/** Ridden astride (two-wheelers, the quad and the snowmobile): the rider on its seat, and a hard crash throws them off. */
export function isBike(a: VehicleArchetype): boolean {
  return a === 'scooter' || a === 'cop_bike' || a === 'atv' || a === 'snowmobile';
}

/** How far a ridden vehicle leans into a turn, of a bike's lean: a quad hardly, a snowmobile some. */
export function leanShare(a: VehicleArchetype): number {
  return a === 'atv' ? 0.12 : a === 'snowmobile' ? 0.4 : 1;
}

/** Ambulances and fire trucks: run with sirens now and then, and traffic gives way. */
export function isEmergency(a: VehicleArchetype): boolean {
  return a === 'ambulance' || a === 'firetruck';
}

/**
 * Handling per archetype, as tweaks on the sedan baseline: the sports car is
 * quick and twitchy (fast steering response, high cornering limit, a loose
 * rear), the van heavy and lazy (slow response, low limit, grips back fast,
 * shoves other cars about), police a little quicker than most traffic.
 */
export const VEHICLE_SPECS: Record<VehicleArchetype, VehicleSpec> = {
  sedan: SEDAN,
  compact: { ...SEDAN, maxSpeed: 30, accel: 13, steerRate: 2.9, steerResponse: 12, grip: 9.5, latAccel: 22, mass: 0.85 },
  sports: {
    ...SEDAN,
    maxSpeed: 42,
    accel: 20,
    brakeDecel: 30,
    steerRate: 3,
    steerResponse: 15,
    grip: 10.5,
    handbrakeGrip: 1.1,
    handbrakeYawBoost: 1.6,
    latAccel: 26,
    driftGrip: 2.4,
    driftRecover: 1.8,
    driftCarry: 0.42,
    mass: 0.9,
  },
  van: {
    ...SEDAN,
    maxSpeed: 27,
    accel: 11,
    brakeDecel: 19,
    steerRate: 2.1,
    steerResponse: 6,
    grip: 7.5,
    handbrakeGrip: 1.9,
    handbrakeYawBoost: 1.3,
    latAccel: 16,
    driftGrip: 3.8,
    driftRecover: 3,
    driftCarry: 0.25,
    mass: 1.6,
  },
  police: { ...SEDAN, maxSpeed: 34, accel: 17, brakeDecel: 28, steerRate: 2.7, steerResponse: 11, latAccel: 24, mass: 1.15 },
  taxi: { ...SEDAN, maxSpeed: 32, accel: 13, latAccel: 20 },
  pickup: {
    ...SEDAN,
    maxSpeed: 31,
    accel: 12,
    steerRate: 2.3,
    steerResponse: 8,
    grip: 8,
    handbrakeGrip: 1.6,
    latAccel: 18,
    driftGrip: 3.4,
    mass: 1.35,
  },
  // A big-block muscle car: nearly as fast as the sports car in a straight
  // line, a loose, lazy rear that loves to slide, and burnouts that launch hard.
  muscle: {
    ...SEDAN,
    maxSpeed: 40,
    accel: 18,
    brakeDecel: 25,
    steerRate: 2.6,
    steerResponse: 10,
    grip: 8.5,
    handbrakeGrip: 1,
    handbrakeYawBoost: 1.7,
    latAccel: 20,
    driftGrip: 2,
    driftRecover: 1.5,
    driftCarry: 0.46,
    mass: 1.15,
    launch: 2.3,
    burnoutCharge: 0.6,
  },
  // Long and floaty: slow to answer the wheel, soft grip, slides that hang on.
  limo: {
    ...SEDAN,
    maxSpeed: 32,
    accel: 11,
    brakeDecel: 21,
    steerRate: 2,
    steerResponse: 4.5,
    grip: 6.5,
    handbrakeGrip: 1.3,
    latAccel: 15,
    driftGrip: 2.8,
    driftRecover: 1.4,
    driftCarry: 0.3,
    mass: 1.7,
  },
  police_suv: { ...SEDAN, maxSpeed: 35, accel: 16, brakeDecel: 27, steerRate: 2.5, steerResponse: 10, grip: 8.5, latAccel: 22, driftGrip: 3, mass: 1.45 },
  swat: {
    ...SEDAN,
    maxSpeed: 30,
    accel: 12,
    brakeDecel: 20,
    steerRate: 2,
    steerResponse: 6,
    grip: 8,
    handbrakeGrip: 2,
    latAccel: 16,
    driftGrip: 4,
    driftRecover: 3,
    mass: 2.2,
  },
  ambulance: { ...SEDAN, maxSpeed: 29, accel: 11, brakeDecel: 20, steerRate: 2.1, steerResponse: 6, grip: 7.5, latAccel: 16, driftGrip: 3.8, driftRecover: 3, mass: 1.8 },
  // The heavies: slow, lazy steering, a low cornering limit, and they shove everything.
  firetruck: {
    ...SEDAN,
    maxSpeed: 25,
    accel: 8,
    brakeDecel: 16,
    steerRate: 1.7,
    steerResponse: 4.5,
    grip: 7,
    handbrakeGrip: 2.4,
    handbrakeYawBoost: 1.15,
    latAccel: 13,
    driftGrip: 4.5,
    driftRecover: 3.5,
    driftCarry: 0.15,
    mass: 3,
  },
  garbage_truck: {
    ...SEDAN,
    maxSpeed: 21,
    accel: 6.5,
    brakeDecel: 15,
    steerRate: 1.7,
    steerResponse: 4,
    grip: 7,
    handbrakeGrip: 2.4,
    handbrakeYawBoost: 1.15,
    latAccel: 12,
    driftGrip: 4.5,
    driftRecover: 3.5,
    driftCarry: 0.15,
    mass: 3.1,
  },
  tow_truck: { ...SEDAN, maxSpeed: 27, accel: 10, brakeDecel: 19, steerRate: 2, steerResponse: 6, grip: 7.5, latAccel: 15, driftGrip: 3.8, driftRecover: 3, mass: 2 },
  // Top-heavy and in no hurry.
  ice_cream_van: { ...SEDAN, maxSpeed: 22, accel: 8, brakeDecel: 17, steerRate: 2, steerResponse: 5, grip: 7, latAccel: 13, driftGrip: 3.8, driftRecover: 3, mass: 1.5 },
  bus: {
    ...SEDAN,
    maxSpeed: 22,
    accel: 6,
    brakeDecel: 14,
    steerRate: 1.5,
    steerFullSpeed: 4,
    steerResponse: 4,
    grip: 7,
    handbrakeGrip: 2.6,
    handbrakeYawBoost: 1.1,
    latAccel: 12,
    driftGrip: 4.8,
    driftRecover: 4,
    driftCarry: 0.1,
    mass: 3.4,
  },
  // Two-wheelers: quick off the line, tight turns, a high cornering limit
  // (they lean into it), light enough that anything shoves them about.
  scooter: {
    ...SEDAN,
    maxSpeed: 24,
    maxReverseSpeed: 3,
    accel: 19,
    reverseAccel: 3,
    brakeDecel: 24,
    handbrakeDecel: 8,
    steerRate: 3.6,
    steerFullSpeed: 3,
    steerFalloffSpeed: 24,
    steerResponse: 16,
    grip: 12,
    handbrakeGrip: 3,
    handbrakeYawBoost: 1.4,
    latAccel: 29,
    driftGrip: 5,
    driftRecover: 3.5,
    driftCarry: 0.3,
    mass: 0.35,
  },
  cop_bike: {
    ...SEDAN,
    maxSpeed: 38,
    maxReverseSpeed: 3,
    accel: 26,
    reverseAccel: 3,
    brakeDecel: 28,
    handbrakeDecel: 8,
    steerRate: 3.4,
    steerFullSpeed: 3,
    steerFalloffSpeed: 30,
    steerResponse: 15,
    grip: 12,
    handbrakeGrip: 2.6,
    handbrakeYawBoost: 1.5,
    latAccel: 30,
    driftGrip: 4.5,
    driftRecover: 3,
    driftCarry: 0.35,
    mass: 0.5,
  },
  // The country's: the logging truck the heaviest thing on the road, the RV a slow barge,
  // the plough heavy and in no hurry, the wagon a soft saloon, the quad and the snowmobile nimble and light.
  logging_truck: {
    ...SEDAN,
    maxSpeed: 23,
    accel: 5.5,
    brakeDecel: 13,
    steerRate: 1.45,
    steerFullSpeed: 4,
    steerResponse: 3.8,
    grip: 7,
    handbrakeGrip: 2.6,
    handbrakeYawBoost: 1.1,
    latAccel: 11,
    driftGrip: 4.8,
    driftRecover: 4,
    driftCarry: 0.1,
    mass: 3.8,
  },
  wagon: { ...SEDAN, maxSpeed: 31, accel: 12.5, steerRate: 2.4, steerResponse: 8.5, grip: 8.6, latAccel: 19.5, driftGrip: 2.8, mass: 1.15 },
  rv: { ...SEDAN, maxSpeed: 25, accel: 7.5, brakeDecel: 16, steerRate: 1.8, steerResponse: 4.5, grip: 7, handbrakeGrip: 2.2, latAccel: 13, driftGrip: 4, driftRecover: 3.2, driftCarry: 0.15, mass: 2.3 },
  snowplough: {
    ...SEDAN,
    maxSpeed: 22,
    accel: 7,
    brakeDecel: 16,
    steerRate: 1.7,
    steerResponse: 4.5,
    grip: 7.5,
    handbrakeGrip: 2.4,
    handbrakeYawBoost: 1.15,
    latAccel: 13,
    driftGrip: 4.5,
    driftRecover: 3.5,
    driftCarry: 0.15,
    mass: 3.3,
  },
  atv: {
    ...SEDAN,
    maxSpeed: 24,
    maxReverseSpeed: 5,
    accel: 17,
    reverseAccel: 5,
    brakeDecel: 24,
    handbrakeDecel: 8,
    steerRate: 3.2,
    steerFullSpeed: 3,
    steerFalloffSpeed: 24,
    steerResponse: 14,
    grip: 10,
    handbrakeGrip: 2,
    handbrakeYawBoost: 1.6,
    latAccel: 22,
    driftGrip: 3.4,
    driftRecover: 2.6,
    driftCarry: 0.4,
    mass: 0.5,
  },
  snowmobile: {
    ...SEDAN,
    maxSpeed: 28,
    maxReverseSpeed: 3,
    accel: 16,
    reverseAccel: 3,
    brakeDecel: 18,
    handbrakeDecel: 7,
    steerRate: 2.9,
    steerFullSpeed: 3,
    steerFalloffSpeed: 26,
    steerResponse: 12,
    grip: 8.5,
    handbrakeGrip: 1.6,
    handbrakeYawBoost: 1.6,
    latAccel: 19,
    driftGrip: 2.6,
    driftRecover: 2.2,
    driftCarry: 0.45,
    mass: 0.45,
  },
};

/**
 * Collision footprints per archetype, matched to the models' lengths
 * (vehicles.glb): the standard car for the five original saloons, more and
 * bigger circles for the long ones (the bus is 12 m: five circles), two
 * small ones for the bikes.
 */
export const VEHICLE_BODIES: Record<VehicleArchetype, CarBody> = {
  sedan: CAR_BODY,
  compact: CAR_BODY,
  sports: CAR_BODY,
  van: CAR_BODY,
  police: CAR_BODY,
  taxi: CAR_BODY,
  pickup: CAR_BODY,
  muscle: makeBody(1, -1.45, 1.45, 3),
  limo: makeBody(1, -2.45, 2.45, 4),
  police_suv: makeBody(1.02, -1.48, 1.55, 3),
  swat: makeBody(1.18, -1.86, 2.07, 3, 1.25),
  ambulance: makeBody(1.1, -1.94, 2.02, 3, 1.13),
  firetruck: makeBody(1.28, -3.36, 3.44, 5, 1.31),
  garbage_truck: makeBody(1.28, -3.06, 3.14, 4, 1.31),
  tow_truck: makeBody(1.12, -2.38, 2.15, 4, 1.16),
  ice_cream_van: makeBody(1.1, -1.64, 1.72, 3, 1.11),
  bus: makeBody(1.3, -4.74, 4.83, 5, 1.33),
  scooter: makeBody(0.44, -0.4, 0.42, 2, 0.31),
  cop_bike: makeBody(0.45, -0.64, 0.66, 3, 0.38),
  // vehicles.glb's sizes (BLENDER_TODO §17 notes): the logging truck 14.8 m with its logs, the plough's blade 3.4 m across.
  logging_truck: makeBody(1.25, -6.3, 5.95, 6, 1.3),
  wagon: makeBody(0.98, -1.58, 1.58, 3, 0.98),
  rv: makeBody(1.2, -3.2, 3.2, 4, 1.3),
  snowplough: makeBody(1.28, -2.8, 4.25, 5, 1.6),
  atv: makeBody(0.58, -0.4, 0.4, 2, 0.58),
  snowmobile: makeBody(0.5, -0.95, 1.15, 3, 0.5),
};

/**
 * Max health per archetype. Tuned with damage.ts so a car survives a couple
 * of solid crashes: big and heavy takes more, the sports car the least.
 */
export const VEHICLE_HEALTH: Record<VehicleArchetype, number> = {
  sedan: 100,
  compact: 90,
  sports: 90,
  van: 140,
  police: 130,
  taxi: 100,
  pickup: 125,
  muscle: 110,
  limo: 150,
  police_suv: 160,
  swat: 220,
  ambulance: 160,
  firetruck: 300,
  garbage_truck: 320,
  tow_truck: 180,
  ice_cream_van: 120,
  bus: 320,
  // Bikes are fragile: a couple of hard knocks and they burn.
  scooter: 35,
  cop_bike: 60,
  logging_truck: 340,
  wagon: 105,
  rv: 200,
  snowplough: 320,
  atv: 55,
  snowmobile: 45,
};

/** Gravity for airborne cars, m/s² (a touch heavier than real: jumps read snappier from above). */
export const GRAVITY = 22;
/** Nitro: acceleration and top speed multipliers while boosting. */
export const BOOST_ACCEL = 1.7;
export const BOOST_TOP_SPEED = 1.25;
/** Handbrake + throttle below this speed is a burnout, m/s. */
export const BURNOUT_SPEED = 2.5;
/** Seconds of burnout to a full launch charge. */
const BURNOUT_CHARGE = 0.9;
/** A full charge launches for this long, s, with this much extra acceleration. */
const LAUNCH_SECONDS = 1.4;
const LAUNCH_ACCEL = 1.75;
/** Spinning on the spot in a burnout (a donut), rad/s at full lock. */
const DONUT_YAW = 2.3;
/** Speed lost per s while asking for more turn than grip gives, m/s² at the worst. */
const SCRUB = 5;
/** A loose rear turns this much faster than the grip limit allows (×, at slide 1). */
const DRIFT_YAW = 2.4;
/** Yaw rate decays in the air at this rate, 1/s (spins carry, slowly). */
const AIR_YAW_DAMP = 0.3;
/** Air drag on a flying car, per s. */
const AIR_DRAG = 0.02;
/**
 * On the rims (Tyres.flat 1): this share off the top speed, the engine's
 * pull, the brakes, sideways grip and the cornering limit; faster than the
 * new top speed, the rims scrub this much off, m/s²; and the flats drag the
 * nose round at up to FLAT_PULL rad/s (the driver has to hold it straight).
 */
export const FLAT_TOP = 0.5;
export const FLAT_ACCEL = 0.45;
export const FLAT_BRAKE = 0.4;
export const FLAT_GRIP = 0.5;
export const FLAT_LAT = 0.4;
export const FLAT_SCRUB = 7;
export const FLAT_PULL = 0.45;
/**
 * Spun out (VehicleState.spin 1): the rear grips like this (the car skids
 * sideways), the yaw it was given dies away at SPIN_YAW_DAMP per s, a car
 * still rolling forward with its tail out swings further round at
 * SPIN_SWAP rad/s² per m/s of sideways speed (as if at SPIN_SWAP_SPEED at
 * least, so a town-speed PIT still swaps ends), and the engine and brakes
 * only pull SPIN_POWER of their share; the tyres bite again at SPIN_RECOVER per s (four
 * times as fast once it's nearly stopped).
 */
export const SPIN_GRIP = 1.5;
const SPIN_YAW_DAMP = 0.6;
const SPIN_SWAP = 1.1;
const SPIN_SWAP_SPEED = 18;
const SPIN_POWER = 0.35;
export const SPIN_RECOVER = 0.7;

export function createVehicleState(x = 0, z = 0, heading = Math.PI): VehicleState {
  return { x, z, heading, vx: 0, vz: 0, yawRate: 0, y: 0, floor: 0, vy: 0, airborne: false, slide: 0, burnout: 0, launchTime: 0, spin: 0, signal: 0, signalEdge: -1, signalNode: -1 };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Move `v` toward 0 by `amount` without overshooting. */
function decay(v: number, amount: number): number {
  return Math.abs(v) <= amount ? 0 : v - Math.sign(v) * amount;
}

export function forwardSpeed(s: VehicleState): number {
  return s.vx * Math.sin(s.heading) + s.vz * Math.cos(s.heading);
}

export function lateralSpeed(s: VehicleState): number {
  return s.vx * Math.cos(s.heading) - s.vz * Math.sin(s.heading);
}

export function speed(s: VehicleState): number {
  return len2(s.vx, s.vz);
}

/**
 * Where the engine's taper reaches zero, so that engine and drag balance at
 * exactly `top`: accel·(1 − v/L) = drag·v at v = top.
 */
export function taperLimit(accel: number, top: number, drag: number): number {
  const net = accel - drag * top;
  return net > 1e-6 ? (accel * top) / net : top * 4;
}

/** Top speed flat out (what the speedometer should read at the limit), m/s. */
export function terminalSpeed(spec: Pick<VehicleSpec, 'maxSpeed'>, boost = false): number {
  return spec.maxSpeed * (boost ? BOOST_TOP_SPEED : 1);
}

/**
 * Advance the vehicle by `dt` seconds in place. Returns the vertical speed
 * (m/s) of a landing on this step, 0 otherwise, for landing damage and fx.
 * `tyres`: burst ones handle worse (FLAT_*). `ground`: loose ground under
 * them (world/looseGround.ts): less grip and a lower top speed; none is tarmac.
 */
export function stepVehicle(s: VehicleState, c: VehicleControls, spec: VehicleSpec, dt: number, tyres?: Tyres, ground?: { readonly grip: number; readonly top: number }): number {
  if (s.airborne) return stepAir(s, dt);
  const loose = ground ? ground.grip : 1;
  const throttle = clamp(c.throttle, -1, 1);
  const steer = clamp(c.steer, -1, 1);
  const boost = c.boost === true && throttle > 0;
  const flat = tyres?.flat ?? 0;
  const spin = s.spin;
  const brakeDecel = spec.brakeDecel * (1 - FLAT_BRAKE * flat) * (1 - (1 - SPIN_POWER) * spin) * (ground ? 0.7 + 0.3 * loose : 1);

  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  // Lateral axis: points out of the car's left (driver's) side.
  const lx = Math.cos(s.heading);
  const lz = -Math.sin(s.heading);

  let vF = s.vx * fx + s.vz * fz;
  let vL = s.vx * lx + s.vz * lz;

  // --- Burnout: held on the handbrake with the throttle down, it spins up a launch ---
  const burning = c.handbrake && throttle > 0.5 && Math.abs(vF) < BURNOUT_SPEED;
  if (burning) {
    s.burnout = Math.min(1, s.burnout + dt / (spec.burnoutCharge ?? BURNOUT_CHARGE));
  } else if (s.burnout > 0) {
    // Let go of the handbrake still on the gas: launch, as hard as it was charged.
    if (!c.handbrake && throttle > 0.3 && s.burnout > 0.25) s.launchTime = LAUNCH_SECONDS * s.burnout;
    s.burnout = 0;
  }
  if (s.launchTime > 0) s.launchTime = throttle > 0 ? Math.max(0, s.launchTime - dt) : 0;

  // --- Longitudinal ---
  const top = terminalSpeed(spec, boost) * (1 - FLAT_TOP * flat) * (ground ? ground.top : 1);
  // Loose ground: the wheels spin up some of the pull.
  const accel =
    spec.accel * (boost ? BOOST_ACCEL : 1) * (s.launchTime > 0 ? (spec.launch ?? LAUNCH_ACCEL) : 1) * (1 - FLAT_ACCEL * flat) * (1 - (1 - SPIN_POWER) * spin) * (ground ? 0.6 + 0.4 * loose : 1);
  const limit = taperLimit(accel, top, spec.drag);
  if (burning) {
    // The brakes hold the car while the rear wheels spin.
    vF = decay(vF, 14 * dt);
  } else if (throttle > 0) {
    if (vF < -0.5) {
      vF = decay(vF, brakeDecel * throttle * dt);
    } else {
      const headroom = Math.max(0, 1 - vF / limit);
      vF += accel * throttle * headroom * dt;
    }
  } else if (throttle < 0) {
    if (vF > 0.5) {
      vF = decay(vF, brakeDecel * -throttle * dt);
    } else {
      const headroom = Math.max(0, 1 + vF / spec.maxReverseSpeed);
      vF += spec.reverseAccel * throttle * headroom * dt;
    }
  }
  if (c.handbrake && !burning) vF = decay(vF, spec.handbrakeDecel * dt);
  vF -= vF * spec.drag * dt;
  if (throttle === 0) vF = decay(vF, spec.rollingResistance * dt);
  // On the rims, going faster than they allow: they scrub it off.
  if (flat > 0 && Math.abs(vF) > top) vF = decay(vF, Math.min(Math.abs(vF) - top, FLAT_SCRUB * flat * dt));

  // --- Drift: the handbrake kicks the rear loose; grip comes back slowly on the
  // throttle (a power slide holds) and quickly off it, or once the car is straight. ---
  const absF = Math.abs(vF);
  if (c.handbrake && absF > 4) s.slide = 1;
  else if (s.slide > 0) {
    const straight = Math.abs(vL) < 0.15 * Math.max(4, absF);
    const rate = spec.driftRecover * (throttle > 0.5 ? 0.3 : 1) * (straight ? 4 : 1);
    s.slide = Math.max(0, s.slide - rate * dt);
  }

  // --- Lateral grip: bleed off sideways slip ---
  let grip = (c.handbrake ? spec.handbrakeGrip : spec.grip + (spec.driftGrip - spec.grip) * s.slide) * (1 - FLAT_GRIP * flat) * loose;
  if (spin > 0) grip += (Math.min(grip, SPIN_GRIP) - grip) * spin;
  const vL0 = vL;
  vL *= Math.exp(-grip * dt);
  // A power slide carries part of the speed the tyres scrub sideways into forward speed.
  if (s.slide > 0 && throttle > 0 && vF > 0) {
    vF = Math.min(Math.max(vF, top), vF + Math.abs(vL0 - vL) * spec.driftCarry * s.slide * throttle);
  }

  // --- Steering: yaw authority grows with speed, then tapers at high speed ---
  let targetYaw: number;
  let response = spec.steerResponse;
  if (burning) {
    // Donuts: the wheel swings the car round on the spot.
    targetYaw = -steer * DONUT_YAW;
  } else {
    const lowSpeedFactor = Math.min(1, absF / spec.steerFullSpeed);
    const highSpeedFactor = 1 / (1 + Math.max(0, absF - spec.steerFullSpeed) / spec.steerFalloffSpeed);
    const direction = vF >= 0 ? 1 : -1; // reversing flips steering, like a real car
    targetYaw = -steer * spec.steerRate * lowSpeedFactor * highSpeedFactor * direction;
    if (c.handbrake) targetYaw *= spec.handbrakeYawBoost;
    // Cornering limit: grip turns the car only as fast as latAccel allows. A
    // loose rear rotates past it (that's the drift), and catches a bit quicker.
    const cap = ((spec.latAccel * (1 - FLAT_LAT * flat) * loose) / Math.max(1, absF)) * (1 + (DRIFT_YAW - 1) * s.slide);
    const want = Math.abs(targetYaw);
    if (want > cap) {
      targetYaw = Math.sign(targetYaw) * cap;
      // Asking for more than the tyres give: they scrub (understeer costs speed).
      if (s.slide < 0.5 && spin < 0.5) vF = decay(vF, SCRUB * Math.min(1, want / cap - 1) * dt);
    }
    response *= 1 + 0.4 * s.slide;
    // Burst tyres drag the nose to one side once it's rolling (the wheel has to hold it).
    if (flat > 0) targetYaw += (tyres?.pull ?? 0) * FLAT_PULL * flat * lowSpeedFactor * direction;
  }
  if (spin > 0) {
    // Spun out: the wheel fades out, the yaw the hit gave carries and dies
    // slowly, and while it's still going forward the loose tail swings on
    // round past sideways (a PIT ends facing the wrong way, not wobbling).
    const hold = 1 - spin;
    s.yawRate += (targetYaw - s.yawRate) * Math.min(1, response * hold * hold * dt);
    s.yawRate -= s.yawRate * SPIN_YAW_DAMP * spin * dt;
    if (vF > 0) {
      const sp = Math.max(1, len2(vF, vL0));
      s.yawRate -= SPIN_SWAP * spin * (vL0 / sp) * Math.max(sp, SPIN_SWAP_SPEED) * dt;
    }
    const rate = SPIN_RECOVER * (absF < 3 && Math.abs(vL) < 3 ? 4 : 1);
    s.spin = Math.max(0, spin - rate * dt);
  } else {
    s.yawRate += (targetYaw - s.yawRate) * Math.min(1, response * dt);
  }
  s.heading = wrapAngle(s.heading + s.yawRate * dt);

  // Rebuild world velocity from the *pre-rotation* axes: the body turns but
  // momentum doesn't, which creates slip that grip pulls back next step.
  s.vx = fx * vF + lx * vL;
  s.vz = fz * vF + lz * vL;

  s.x += s.vx * dt;
  s.z += s.vz * dt;
  return 0;
}

/** Flying: gravity, a little air drag, the spin it left with; no grip, steering or engine. */
function stepAir(s: VehicleState, dt: number): number {
  s.vy -= GRAVITY * dt;
  s.y += s.vy * dt;
  const k = 1 - AIR_DRAG * dt;
  s.vx *= k;
  s.vz *= k;
  s.yawRate *= Math.exp(-AIR_YAW_DAMP * dt);
  s.heading = wrapAngle(s.heading + s.yawRate * dt);
  s.x += s.vx * dt;
  s.z += s.vz * dt;
  s.burnout = 0;
  if (s.y > 0) return 0;
  const impact = Math.max(0, -s.vy);
  s.y = 0;
  s.vy = 0;
  s.airborne = false;
  // Landing at an angle to the way it's moving skids out like a drift.
  const slip = Math.abs(lateralSpeed(s)) / Math.max(4, speed(s));
  s.slide = Math.max(s.slide, Math.min(1, slip * 2));
  return impact;
}

/** Throw the car into the air at its current height with vertical speed `vy` (a ramp lip). */
export function launch(s: VehicleState, vy: number): void {
  s.airborne = true;
  s.vy = vy;
}

/** Where someone stands to get in: beside the driver's (left) door (on a bike, beside the saddle). */
export function driverDoorPosition(s: VehicleState, offset = (s.body ?? CAR_BODY).halfWidth + 0.62): { x: number; z: number } {
  const lx = Math.cos(s.heading);
  const lz = -Math.sin(s.heading);
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  return { x: s.x + lx * offset + fx * 0.3, z: s.z + lz * offset + fz * 0.3 };
}

export function wrapAngle(a: number): number {
  const TAU = Math.PI * 2;
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a <= -Math.PI) a += TAU;
  return a;
}

/** Shortest-path angle interpolation, for render smoothing. */
export function lerpAngle(a: number, b: number, t: number): number {
  return a + wrapAngle(b - a) * t;
}

// --- Two-wheelers ---------------------------------------------------------

/** A bike rider is thrown off by an impact harder than this (closing speed, m/s). */
export const BIKE_THROW_IMPACT = 8;
/** Lean (rad) per m/s² of sideways acceleration, and the most a bike leans. */
const LEAN_PER_ACCEL = 0.045;
export const MAX_LEAN = 0.62;

/** A bike lying on its side scrapes to a stop: no grip, no engine, a lot of friction. */
export function slideOnSide(s: VehicleState, dt: number): void {
  const k = Math.exp(-2.4 * dt);
  s.vx *= k;
  s.vz *= k;
  s.yawRate *= Math.exp(-5 * dt);
}

/** Does a crash at `impact` m/s throw the rider off a bike? */
export function bikeThrows(impact: number): boolean {
  return impact > BIKE_THROW_IMPACT;
}

/**
 * How far a bike leans for a sideways acceleration (m/s², positive toward
 * its left): into the turn, in proportion, capped at MAX_LEAN. As a roll
 * about the bike's forward axis, positive lifts the left side, so a left
 * turn (acceleration to the left) gives a negative roll.
 */
export function bikeLean(lateralAccel: number): number {
  return -Math.max(-MAX_LEAN, Math.min(MAX_LEAN, lateralAccel * LEAN_PER_ACCEL));
}

/** A bike's lean from its own motion: sideways acceleration = yaw rate × forward speed. */
export function leanOf(s: VehicleState): number {
  if (s.airborne) return 0;
  return bikeLean(s.yawRate * forwardSpeed(s));
}
