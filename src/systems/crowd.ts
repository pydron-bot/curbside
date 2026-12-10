/**
 * Pedestrian AI: walk the map's sidewalks, cross at its crossings, dodge
 * speeding cars, get knocked over when hit, then get up and run.
 *
 * Police officers on foot are crowd peds too (role 'cop'), so they're drawn,
 * shot, punched and run over like anyone else. The police system steers
 * them: 'arrest' runs to a goal point (the player, or the driver's door of
 * their car), 'shoot' advances while firing. Cops don't scare and don't
 * hold grudges of their own.
 *
 * Everyone has hit points (PED_HP): bullets, punches, blasts and fire take
 * them off. A hit staggers (a beat with no moving or attacking); a big one,
 * or the third punch of a combo, knocks them over; at 0 HP they're knocked
 * out, down for KO_SECONDS, and then run (no grudge left in them). Police
 * officers take hits the same way.
 */
import { chooseAtEnd, nextPoint, faceAlong, nearestWalk, walkAway, walkTarget, type CornerLinks, type WalkPlace, type Walks } from './sidewalks';
import { crossingClear, crossingPoint, hasRefuge, type Crossing, type Crosswalks } from '../world/crosswalks';
import type { GraphSignals } from '../world/graphSignals';
import { PLAYER_ON_FOOT, createPedState, stepPedestrian, type PedSpec, type PedState } from '../entities/pedestrian';
import { type VehicleState } from '../entities/vehicle';
import { PED_RADIUS, bodyOf, carCircles } from './physics';
import { len2 } from '../core/len';
import { wrapAngle } from '../entities/vehicle';

export type PedMode = 'walk' | 'flee' | 'down' | 'fight' | 'shoot' | 'arrest';
export type PedRole = 'civilian' | 'cop';
/** How a ped reacts to being attacked. */
export type Temper = 'calm' | 'fighter' | 'armed';

/** Something a hostile ped did this step, for the game to resolve. */
export type CrowdEvent =
  | { kind: 'punch' }
  | { kind: 'shoot'; dirX: number; dirZ: number }
  /** Knocked down by `car` this step (who's to blame is the caller's call). */
  | { kind: 'struck'; car: VehicleState };

/** Who hostile peds go after. */
export interface Target {
  x: number;
  z: number;
  /** Fighters can't punch someone in a car; shooters shoot the car. */
  inCar: boolean;
  alive: boolean;
}

export interface PedAgent {
  s: PedState;
  mode: PedMode;
  /** Seconds left in flee/down. */
  timer: number;
  fleeX: number;
  fleeZ: number;
  /** 0..1 walking pace multiplier. */
  pace: number;
  temper: Temper;
  /** Set when attacked while down: turns hostile on getting up. */
  provoked: boolean;
  attackCooldown: number;
  role: PedRole;
  /** Where an officer in 'arrest' mode is running to. */
  goalX: number;
  goalZ: number;
  /** Hit points, 0..PED_HP. */
  hp: number;
  /** Seconds left reeling from a hit: no walking, no attacking. */
  stagger: number;
  /** Down because their HP ran out (knocked out), not just knocked over. */
  ko: boolean;
  /** Seconds left on fire (a molotov): running about in a panic. */
  burning: number;
  /** Seconds left crouched with their arms over their head (scared stiff), then they run. */
  cower: number;
  /**
   * Seconds left coughing in a smoke grenade's cloud (systems/smoke.ts):
   * officers and fighters stop where they are; everyone else walks out of it.
   */
  cough: number;
  /** A gang member: the gang's id (game/gangs.ts). */
  gang?: string;
  /**
   * An ordinary passer-by (crowd upkeep, a driver out of their car): the
   * city's scenes (game/cityLife.ts) may borrow them. Never set on people
   * other systems own (officers, gangs, story characters, fares).
   */
  street?: boolean;
  /** Borrowed by a city scene, which steers them and takes them off the street itself (crowd upkeep leaves them be). */
  scene?: boolean;
  /** Knocked out and waiting for the ambulance: stays down until collected (or let go). */
  injured?: boolean;
  /** Fleeing a crime (a chase's suspect, a mugger on the run): flooring them isn't an assault. */
  suspect?: boolean;
  /** In 'arrest' mode, walks to the goal rather than running (a warden marching on a busker). */
  march?: boolean;
  /**
   * In 'arrest' mode, going round something in the way (a building, a wall): seconds left sidestepping,
   * the side they go round by (kept, so they don't dither), how long they've been stuck, where they were last step.
   */
  around?: number;
  aroundSide?: number;
  blocked?: number;
  lastX?: number;
  lastZ?: number;
  /** A jogger (scenes/walkers.ts): goes round the loop at a run, `pace` of the run speed. */
  jog?: boolean;
  /** The car they last leapt clear of (dodge): scenes/reactions.ts reads it to shake a fist at the player's. */
  dodged?: VehicleState | null;
  /** Waiting at the kerb (or a median) to cross (*Crossing the road*): 1 while waiting; seconds waited, and seconds left before stepping off once it's clear (-1 while it isn't). */
  kerb?: number;
  kerbWait?: number;
  kerbGo?: number;
  /** Out on the road over a crossing: walks briskly, and drivers give them a wider berth. */
  crossing?: boolean;
  /** Seconds left stood still on the pavement, looking in a shop window. */
  pause?: number;
  /** Where on the map's sidewalks (systems/sidewalks.ts); none for someone too far from any (they stand). */
  walk?: WalkPlace;
}

/** Hit points everyone starts with. */
export const PED_HP = 100;
/** A hit staggers for this long, s, and pushes the next attack back as much. */
export const STAGGER_SECONDS = 0.3;
/** Knocked out (0 HP): down this long, s. */
export const KO_SECONDS = 8;
/** An ordinary knock-down (third punch, a blast's edge): down this long, s. */
export const KNOCKDOWN_SECONDS = 2.5;
/** Back up after a knockout with this much HP. */
const KO_RECOVER_HP = 50;
/** The injured lie still: their down timer never runs below this (the get-up clip waits for it), s. */
const INJURED_HOLD = 3;

export const NPC_SPEC: PedSpec = { ...PLAYER_ON_FOOT, walkSpeed: 2.2, runSpeed: 5.2 };
/** Chase speed for fighters: a little slower than a sprinting player, so you can escape. */
const FIGHTER_SPEC: PedSpec = { ...NPC_SPEC, runSpeed: 4.6 };
/** Officers on foot: quicker than a fighter, still slower than the player's 6 m/s sprint. */
export const COP_SPEC: PedSpec = { ...NPC_SPEC, runSpeed: 5 };
/** Officers fire less often than an armed civilian, but from further. */
const COP_SHOOT_EVERY = 1.5;
const COP_SHOOT_RANGE = 24;
/** An officer (anyone a scene walks somewhere) this close to their goal stops, m. */
export const ARREST_STOP = 0.6;
/** An officer running slower than this (m/s) is blocked; this long (s) and they go round, for AROUND_SECONDS. */
const AROUND_HEADWAY = 1;
const AROUND_AFTER = 0.5;
const AROUND_SECONDS = 2;
export const PUNCH_REACH = 1.3;
const PUNCH_EVERY = 1.0;
const SHOOT_EVERY = 1.1;
const SHOOT_RANGE = 22;
const HOSTILE_SECONDS = 15;
const GIVE_UP_DISTANCE = 40;

/** At a light, start over only with this much green left, s (they walk briskly; stragglers are braked for). */
const GREEN_TO_START = 4;
/** No light (or against one): the nearest car must be this many seconds off the crossing. */
const GAP_SECONDS = 4.5;
/** Even on green: nobody steps out in front of a car this close in time (a red-runner, a turner). */
const GREEN_GAP_SECONDS = 1.5;
/** Out on the road: at least this pace (×walkSpeed), and a fifth quicker than their stroll. */
const CROSS_PACE = 0.72;
/** Bold enough (trait above this) to cross against the light. */
const BOLD = 0.8;
/** Low Key: reaching a median with this much of their green left, s, they carry straight on over the other half. */
const MEDIAN_ON = 1;
/** Chance per second of stopping on the pavement for a bit. */
const PAUSE_RATE = 0.015;

/**
 * How wide a ped looks to drivers (traffic.ts Obstacle.halfWidth), m: out on
 * the road they may step into the lane any moment, so cars keep clear of the
 * next lane over too.
 */
export function pedObstacleWidth(p: PedAgent): number {
  return p.crossing ? 1.9 : 0.4;
}

/** A ped's trait `k` (0..1), hashed from their pace: steady for life, no draw. */
function trait(p: PedAgent, k: number): number {
  const v = p.pace * k;
  return v - Math.floor(v);
}
const boldness = (p: PedAgent) => trait(p, 9137.31);
/** Seconds a bold ped waits at a red before giving up on it. */
const patience = (p: PedAgent) => 6 + trait(p, 5521.93) * 18;
/** Seconds from "clear" to stepping off. */
const reaction = (p: PedAgent) => 0.3 + trait(p, 7919.17) * 1.1;

/** The per-step walk's target (read at once, never kept). */
const cornerAt = { x: 0, z: 0 };
/** The map's sidewalks (systems/sidewalks.ts)... */
let walks: Walks;
/** ...and how people get over its roads: the crossings, how the walks meet at the corners, the lights. */
export interface WalkCrossings {
  crosswalks: Crosswalks;
  links: CornerLinks;
  signals: GraphSignals | null;
}
let crossings: WalkCrossings;
/** Walk this map's sidewalks (boot only). */
export function useWalks(w: Walks, over: WalkCrossings): void {
  walks = w;
  crossings = over;
}
/** The map's sidewalks (Population spawns onto them). */
export function activeWalks(): Walks {
  return walks;
}
/** Round a walker onto the nearest sidewalk point (spawning, calming down). */
const WALK_REACH = 60;
const HALF = (): number => 0.5;

/** Someone new on foot at (x, z), walking (place them on a sidewalk yourself). */
export function newPed(x: number, z: number, rand: () => number): PedAgent {
  const s = createPedState(x, z);
  return {
    s,
    mode: 'walk',
    timer: 0,
    fleeX: 0,
    fleeZ: 0,
    pace: 0.45 + rand() * 0.25,
    temper: rollTemper(rand),
    provoked: false,
    attackCooldown: 0,
    role: 'civilian',
    goalX: 0,
    goalZ: 0,
    hp: PED_HP,
    stagger: 0,
    ko: false,
    burning: 0,
    cower: 0,
    cough: 0,
  };
}

/** What a hit did: nothing (already down), a stagger, a knock-down, or a knockout. */
export type HurtResult = 'none' | 'hit' | 'down' | 'ko';

/**
 * Take `damage` off a ped hit from (fromX, fromZ). 0 HP knocks them out
 * (down for KO_SECONDS, then they run); `knock` (push, m/s) knocks them over
 * anyway (the third punch, a blast); otherwise they stagger. Someone already
 * on the ground takes nothing more.
 */
export function hurtPed(p: PedAgent, damage: number, fromX: number, fromZ: number, knock = 0): HurtResult {
  if (p.mode === 'down' || damage <= 0) return 'none';
  p.hp = Math.max(0, p.hp - damage);
  p.cower = 0;
  if (p.hp <= 0) {
    knockDown(p, fromX, fromZ, Math.max(3, knock), KO_SECONDS);
    p.ko = true;
    p.provoked = false;
    p.stagger = 0;
    return 'ko';
  }
  if (knock > 0) {
    knockDown(p, fromX, fromZ, knock, KNOCKDOWN_SECONDS);
    p.stagger = 0;
    return 'down';
  }
  p.stagger = STAGGER_SECONDS;
  p.attackCooldown += STAGGER_SECONDS;
  // A small shove away from the hit.
  const dx = p.s.x - fromX;
  const dz = p.s.z - fromZ;
  const d = len2(dx, dz) || 1;
  p.s.vx = (dx / d) * 1.6;
  p.s.vz = (dz / d) * 1.6;
  return 'hit';
}

/** Set a ped alight for `seconds` (a molotov's fire): they run about in a panic. */
export function setAlight(p: PedAgent, seconds: number): void {
  p.burning = Math.max(p.burning, seconds);
  p.cower = 0;
}

export function rollTemper(rand: () => number): Temper {
  const r = rand();
  return r < 0.1 ? 'armed' : r < 0.3 ? 'fighter' : 'calm';
}

/**
 * React to an attack from (fromX, fromZ): calm peds run, fighters come at
 * you, armed peds shoot. A ped who's down reacts when they get up.
 */
export function provoke(p: PedAgent, fromX: number, fromZ: number): void {
  // The police system decides what officers do.
  if (p.role === 'cop') return;
  if (p.mode === 'down') {
    p.provoked = true;
    return;
  }
  p.cower = 0;
  if (p.temper === 'fighter') {
    p.mode = 'fight';
    p.timer = HOSTILE_SECONDS;
  } else if (p.temper === 'armed') {
    p.mode = 'shoot';
    p.timer = HOSTILE_SECONDS;
    p.attackCooldown = 0.6; // a beat before the first shot
  } else {
    scare(p, fromX, fromZ, 4);
  }
}

/** Knock a ped over, sliding away from a point (punch, explosion). */
export function knockDown(p: PedAgent, fromX: number, fromZ: number, push = 3, seconds = 2.5): void {
  const dx = p.s.x - fromX;
  const dz = p.s.z - fromZ;
  const d = len2(dx, dz) || 1;
  // Bowled over backwards: facing whatever hit them (already lying there, they don't spin round).
  if (p.mode !== 'down') p.s.heading = Math.atan2(-dx, -dz);
  p.mode = 'down';
  p.timer = seconds;
  p.cower = 0;
  p.s.vx = (dx / d) * push;
  p.s.vz = (dz / d) * push;
}

/** Make a ped run from a point (e.g. a carjacker) for a while. */
export function scare(p: PedAgent, fromX: number, fromZ: number, seconds = 4): void {
  if (p.mode === 'down' || p.mode === 'fight' || p.mode === 'shoot' || p.role === 'cop') return;
  const dx = p.s.x - fromX;
  const dz = p.s.z - fromZ;
  const d = len2(dx, dz) || 1;
  p.mode = 'flee';
  p.timer = seconds;
  p.fleeX = dx / d;
  p.fleeZ = dz / d;
}

/**
 * Scared stiff (gunfire right beside them): crouch with arms over the head
 * for `seconds`, then run from (fromX, fromZ). Only calm civilians freeze.
 */
export function cower(p: PedAgent, fromX: number, fromZ: number, seconds: number): void {
  if (p.mode === 'down' || p.mode === 'fight' || p.mode === 'shoot' || p.role === 'cop' || p.burning > 0) return;
  scare(p, fromX, fromZ, seconds + 3);
  p.cower = Math.max(p.cower, seconds);
}

export function stepCrowdPed(
  p: PedAgent,
  vehicles: VehicleState[],
  rand: () => number,
  dt: number,
  target?: Target,
): CrowdEvent | null {
  p.attackCooldown = Math.max(0, p.attackCooldown - dt);
  // --- Hit or about to be hit by a car? ---
  let struck: VehicleState | null = null;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    // Every car against every pedestrian each step: drop the far ones first.
    // 17 m covers dodge's reach (16 m ahead, 3 m aside) and touchesCar's 8 m.
    if (Math.abs(v.x - p.s.x) > 17 || Math.abs(v.z - p.s.z) > 17) continue;
    const sp2 = v.vx * v.vx + v.vz * v.vz;
    if (sp2 < 9 || p.mode === 'down') continue;
    const sp = Math.sqrt(sp2);
    if (Math.abs(v.x - p.s.x) > 8 || Math.abs(v.z - p.s.z) > 8) {
      if (sp > 7) dodge(p, v, sp);
      continue;
    }
    const hit = touchesCar(p.s, v);
    if (hit && sp > 4) {
      p.mode = 'down';
      p.timer = 3;
      p.cower = 0;
      // Thrown back along the car's path, facing it.
      p.s.heading = Math.atan2(-v.vx, -v.vz);
      p.s.vx = v.vx * 0.6;
      p.s.vz = v.vz * 0.6;
      p.stagger = 0;
      // Hit hard enough, it's a knockout: down for longer, no fight left after.
      p.hp = Math.max(0, p.hp - sp * 5);
      if (p.hp <= 0) {
        p.ko = true;
        p.provoked = false;
        p.timer = KO_SECONDS;
      }
      struck = v;
      break;
    }
    if (sp > 7) dodge(p, v, sp);
  }

  if (p.mode === 'down') {
    p.burning = Math.max(0, p.burning - dt);
    if (p.injured) p.timer = Math.max(p.timer, INJURED_HOLD);
    const k = Math.exp(-4 * dt);
    p.s.vx *= k;
    p.s.vz *= k;
    p.s.x += p.s.vx * dt;
    p.s.z += p.s.vz * dt;
    if ((p.timer -= dt) <= 0) {
      if (p.ko) {
        // Coming round from a knockout: shaken, and in no mood for a rematch.
        p.ko = false;
        p.hp = Math.max(p.hp, KO_RECOVER_HP);
        p.provoked = false;
      }
      if (p.role === 'cop') {
        // Back on their feet and back on the job.
        p.mode = 'arrest';
        p.timer = 3;
        return null;
      }
      p.mode = 'flee';
      p.timer = 3;
      const d = len2(p.s.vx, p.s.vz) || 1;
      p.fleeX = p.s.vx / d || 1;
      p.fleeZ = p.s.vz / d;
      if (p.provoked && target) {
        p.provoked = false;
        provoke(p, target.x, target.z);
      }
    }
    // Only the car that hit them is to blame (the caller decides whose it was).
    return struck ? { kind: 'struck', car: struck } : null;
  }

  // Reeling from a hit: slide to a stop, no walking, no attacking.
  if (p.stagger > 0) {
    p.stagger = Math.max(0, p.stagger - dt);
    const k = Math.exp(-8 * dt);
    p.s.vx *= k;
    p.s.vz *= k;
    p.s.x += p.s.vx * dt;
    p.s.z += p.s.vz * dt;
    return null;
  }

  // On fire: run about blindly, swerving, until it goes out.
  if (p.burning > 0) {
    p.burning = Math.max(0, p.burning - dt);
    if (p.mode !== 'flee' || rand() < dt * 3) {
      const a = rand() * Math.PI * 2;
      p.mode = 'flee';
      p.fleeX = Math.cos(a);
      p.fleeZ = Math.sin(a);
    }
    p.timer = Math.max(p.timer, 1);
    stepPedestrian(p.s, move(p.fleeX, -p.fleeZ, true), NPC_SPEC, dt);
    return null;
  }

  // Coughing in smoke: officers and fighters stand there (no shots, no punches); the rest walk out of it.
  if (p.cough > 0) {
    p.cough = Math.max(0, p.cough - dt);
    const out = p.mode === 'flee';
    stepPedestrian(p.s, out ? move(p.fleeX, -p.fleeZ, false) : move(0, 0, false), NPC_SPEC, dt);
    if (out && p.cough === 0) resumeWalking(p);
    return null;
  }

  if (p.mode === 'fight' || p.mode === 'shoot') return stepHostile(p, target, dt);
  if (p.mode === 'arrest') {
    stepArrest(p, target, dt);
    return null;
  }

  if (p.mode === 'flee' && p.cower > 0) {
    // Crouched where they stand until it passes (then the flee below takes over).
    p.cower = Math.max(0, p.cower - dt);
    stepPedestrian(p.s, move(0, 0, false), NPC_SPEC, dt);
    return null;
  }

  if (p.mode === 'flee') {
    stepPedestrian(p.s, move(p.fleeX, -p.fleeZ, true), NPC_SPEC, dt);
    if ((p.timer -= dt) <= 0) resumeWalking(p);
    return null;
  }

  // --- Walking the sidewalk loop ---
  const over = p.walk && p.walk.cross !== undefined && p.walk.cross >= 0 ? crossings.crosswalks.list[p.walk.cross] : null;
  if (over && p.kerb) {
    atCrossing(p, over, vehicles, dt);
    return null;
  }
  // Stood a moment on the pavement.
  if (p.pause && p.pause > 0) {
    p.pause = Math.max(0, p.pause - dt);
    stepPedestrian(p.s, move(0, 0, false), NPC_SPEC, dt);
    return null;
  }
  let pace = p.pace;
  if (p.crossing && !p.jog) pace = Math.max(pace * 1.2, CROSS_PACE);
  if (over && p.crossing) legEnd(p, over, cornerAt);
  else if (p.walk) walkTarget(walks, p.walk, cornerAt);
  else {
    // Nowhere to walk: stand.
    stepPedestrian(p.s, move(0, 0, false), NPC_SPEC, dt);
    return null;
  }
  const dx = cornerAt.x - p.s.x;
  const dz = cornerAt.z - p.s.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < 0.8) {
    if (over && p.crossing) {
      // Over, or onto the median: straight on while their green lasts, else wait there for the other half.
      p.crossing = false;
      if (hasRefuge(over) && p.walk!.leg === 0) {
        p.walk!.leg = 1;
        const left = crossings.signals ? crossings.signals.walkLeft(over.lane) : -1;
        if (left > MEDIAN_ON && crossingClear(over, vehicles, -p.walk!.from!, GREEN_GAP_SECONDS)) p.crossing = true;
        else waitToCross(p);
      } else p.walk!.cross = -1;
      return null;
    }
    p.crossing = false;
    // On to the next point, or round the corner, or to the kerb to cross.
    if (!nextPoint(walks, p.walk!) && chooseAtEnd(walks, crossings.links, p.walk!, rand) >= 0) waitToCross(p);
    return null;
  }
  if (!p.crossing && p.role === 'civilian' && !p.jog && d > 3 && rand() < dt * PAUSE_RATE) {
    startPause(p, rand);
    return null;
  }
  stepPedestrian(p.s, move((dx / d) * pace, (-dz / d) * pace, p.jog === true), NPC_SPEC, dt);
  return null;
}

/** Stop on the pavement for a few seconds for a look in a shop window (facing the block). */
function startPause(p: PedAgent, rand: () => number): void {
  // They stop where they are, facing on.
  p.pause = 2 + rand() * 5;
}

const kerbFrom = { x: 0, z: 0 };

/** Start waiting at the kerb (or on the median) of the crossing in `p.walk`. */
function waitToCross(p: PedAgent): void {
  p.kerb = 1;
  p.kerbWait = 0;
  p.kerbGo = -1;
}

/** Their own line over a crossing, m out from its middle (from their pace: no draw). */
const crossLine = (p: PedAgent, c: Crossing) => (trait(p, 3301.7) - 0.5) * (c.band - 0.4) * 2;

/** Where this leg of a crossing ends: the median their side of it, or the far kerb. */
function legEnd(p: PedAgent, c: Crossing, out: { x: number; z: number }): void {
  const w = p.walk!;
  if (hasRefuge(c) && w.leg === 0) crossingPoint(c, w.from!, crossLine(p, c), true, out);
  else crossingPoint(c, -w.from!, crossLine(p, c), false, out);
}

/**
 * At the kerb (or a median) of a crossing: step up to it, face over, and go. At
 * lights they go on the green of the traffic alongside them
 * (`GraphSignals.walkLeft`); elsewhere for a gap. A crossing over a median
 * goes in two halves, each its own wait.
 */
function atCrossing(p: PedAgent, c: Crossing, vehicles: VehicleState[], dt: number): void {
  const w = p.walk!;
  const from = w.from!;
  const onMedian = w.leg === 1;
  crossingPoint(c, from, crossLine(p, c), onMedian, kerbFrom);
  const dx = kerbFrom.x - p.s.x;
  const dz = kerbFrom.z - p.s.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d > 0.3) stepPedestrian(p.s, move((dx / d) * p.pace, (-dz / d) * p.pace, false), NPC_SPEC, dt);
  else {
    stepPedestrian(p.s, move(0, 0, false), NPC_SPEC, dt);
    const turn = wrapAngle(Math.atan2(-c.ax * from, -c.az * from) - p.s.heading);
    p.s.heading = wrapAngle(p.s.heading + Math.max(-dt * 5, Math.min(dt * 5, turn)));
  }
  const waited = (p.kerbWait = (p.kerbWait ?? 0) + dt);
  // Not until they're there (a crowd arriving together still steps off in a ripple).
  if (d > 1.2) return;
  const half = hasRefuge(c) ? (onMedian ? -from : from) : 0;
  const left = crossings.signals ? crossings.signals.walkLeft(c.lane) : -1;
  let go: boolean;
  if (left >= 0) {
    go = left > GREEN_TO_START && crossingClear(c, vehicles, half, GREEN_GAP_SECONDS);
    // Against the light: the bold, once fed up, if there's a real gap.
    if (!go && left === 0 && boldness(p) > BOLD && waited > patience(p)) go = crossingClear(c, vehicles, half, GAP_SECONDS);
  } else go = crossingClear(c, vehicles, half, GAP_SECONDS);
  if (!go) {
    p.kerbGo = -1;
    // Held up far too long at the kerb (a jam sat on the crossing): give up and walk on round.
    if (!onMedian && waited > patience(p) * 2 + 30) {
      p.kerb = 0;
      walkAway(walks, w, p.s.x, p.s.z, c.node);
    }
    return;
  }
  const beat = (p.kerbGo = (p.kerbGo === undefined || p.kerbGo < 0 ? reaction(p) : p.kerbGo) - dt);
  if (beat > 0) return;
  p.kerb = 0;
  p.crossing = true;
}

/** Reused stick input for officers (they step every frame; no garbage). */
const copMove = { x: 0, y: 0, sprint: false };
/** Reused stick input for everyone else: `move(x, y, sprint)` fills and returns it. */
const moveIn = { x: 0, y: 0, sprint: false };
function move(x: number, y: number, sprint: boolean): typeof moveIn {
  moveIn.x = x;
  moveIn.y = y;
  moveIn.sprint = sprint;
  return moveIn;
}

/** An officer running to their goal (the player, or a car door), then standing ready. */
function stepArrest(p: PedAgent, target: Target | undefined, dt: number): void {
  const dx = p.goalX - p.s.x;
  const dz = p.goalZ - p.s.z;
  const d = len2(dx, dz);
  const run = d > ARREST_STOP;
  let ux = run ? dx / d : 0;
  let uz = run ? dz / d : 0;
  // Running at the goal but going nowhere (into a wall, the side of a building): go round it a while.
  if (run && !p.march && p.lastX !== undefined && dt > 0) {
    const moved = len2(p.s.x - p.lastX, p.s.z - (p.lastZ ?? p.s.z)) / dt;
    p.blocked = moved < AROUND_HEADWAY ? (p.blocked ?? 0) + dt : 0;
    if (p.blocked > AROUND_AFTER && !p.around) {
      p.aroundSide ??= p.s.heading > 0 ? 1 : -1;
      p.around = AROUND_SECONDS;
      p.blocked = 0;
    }
  }
  p.lastX = p.s.x;
  p.lastZ = p.s.z;
  if (p.around) {
    const side = p.aroundSide ?? 1;
    // Mostly sideways, a little forward: slides along the wall and round its corner.
    const sx = -uz * side;
    const sz = ux * side;
    ux = sx * 0.8 + ux * 0.6;
    uz = sz * 0.8 + uz * 0.6;
    p.around = Math.max(0, p.around - dt);
  }
  copMove.x = ux;
  copMove.y = -uz;
  copMove.sprint = d > 2.5 && !p.march;
  stepPedestrian(p.s, copMove, COP_SPEC, dt);
  if (run) return;
  if (target) p.s.heading = Math.atan2(target.x - p.s.x, target.z - p.s.z);
}

function stepHostile(p: PedAgent, target: Target | undefined, dt: number): CrowdEvent | null {
  p.timer -= dt;
  const dx = target ? target.x - p.s.x : 0;
  const dz = target ? target.z - p.s.z : 0;
  const d = len2(dx, dz);
  const cop = p.role === 'cop';
  // Officers stay on the job until the police system stands them down.
  const done = !target || !target.alive || (!cop && (p.timer <= 0 || d > GIVE_UP_DISTANCE));
  if (done || (p.mode === 'fight' && target!.inCar)) {
    resumeWalking(p);
    return null;
  }
  const ux = dx / (d || 1);
  const uz = dz / (d || 1);

  if (p.mode === 'fight') {
    if (d > PUNCH_REACH) {
      stepPedestrian(p.s, move(ux, -uz, true), FIGHTER_SPEC, dt);
      return null;
    }
    stepPedestrian(p.s, move(0, 0, false), NPC_SPEC, dt);
    p.s.heading = Math.atan2(ux, uz);
    if (p.attackCooldown > 0) return null;
    p.attackCooldown = PUNCH_EVERY;
    return { kind: 'punch' };
  }

  // Shooter: hold a middle distance, face the target, fire on a cadence.
  // Officers keep advancing instead (they want the arrest), at a run when far.
  if (cop) {
    copMove.x = d > 3 ? ux * 0.8 : 0;
    copMove.y = d > 3 ? -uz * 0.8 : 0;
    copMove.sprint = d > 16;
    stepPedestrian(p.s, copMove, COP_SPEC, dt);
  }
  else if (d > 12) stepPedestrian(p.s, move(ux * 0.8, -uz * 0.8, false), NPC_SPEC, dt);
  else if (d < 6) stepPedestrian(p.s, move(-ux * 0.6, uz * 0.6, false), NPC_SPEC, dt);
  else stepPedestrian(p.s, move(0, 0, false), NPC_SPEC, dt);
  p.s.heading = Math.atan2(ux, uz);
  if (p.attackCooldown > 0 || d > (cop ? COP_SHOOT_RANGE : SHOOT_RANGE)) return null;
  p.attackCooldown = cop ? COP_SHOOT_EVERY : SHOOT_EVERY;
  return { kind: 'shoot', dirX: ux, dirZ: uz };
}

/** Reused for each car's collision circles (carCircles resizes it to the body). */
const circles: Array<{ x: number; z: number }> = [];

/** Is the ped within reach of any of the car's collision circles? */
function touchesCar(s: PedState, v: VehicleState): boolean {
  const reach = bodyOf(v).radius + PED_RADIUS + 0.1;
  for (const c of carCircles(v, circles)) {
    const dx = c.x - s.x;
    const dz = c.z - s.z;
    if (dx * dx + dz * dz < reach * reach) return true;
  }
  return false;
}

function dodge(p: PedAgent, v: VehicleState, sp: number) {
  if (p.mode === 'fight' || p.mode === 'shoot') return; // too angry to notice
  // On the island's crossings: a step back from the kerb, or on out of the road
  // to whichever kerb is nearer, never a leap along it (on a median, stay put).
  const over = (p.kerb || p.crossing) && p.walk && p.walk.cross !== undefined && p.walk.cross >= 0 ? crossings.crosswalks.list[p.walk.cross] : null;
  let backX = 0;
  let backZ = 0;
  if (over) {
    if (p.kerb && p.walk!.leg === 1) return;
    const lat = (p.s.x - over.x) * over.ax + (p.s.z - over.z) * over.az;
    // Still on (or just off) the median: stay there, rather than run back over the half just crossed.
    if (hasRefuge(over) && Math.abs(lat) < over.median + 0.6) return;
    const side = p.kerb ? p.walk!.from! : lat >= 0 ? 1 : -1;
    backX = over.ax * side;
    backZ = over.az * side;
  } else if (p.walk) {
    // On the sidewalk: back off the kerb, away from the road (the walks run a→b, `side` of it).
    const k = walks.walks[p.walk.walk];
    const i0 = Math.max(0, p.walk.i - 1);
    const i1 = Math.min(k.xs.length - 1, i0 + 1);
    const tx = k.xs[i1] - k.xs[i0];
    const tz = k.zs[i1] - k.zs[i0];
    const tl = Math.sqrt(tx * tx + tz * tz) || 1;
    backX = (-tz / tl) * k.side;
    backZ = (tx / tl) * k.side;
  }
  const away = over !== null || backX !== 0 || backZ !== 0;
  const fx = v.vx / sp;
  const fz = v.vz / sp;
  const rx = p.s.x - v.x;
  const rz = p.s.z - v.z;
  const along = rx * fx + rz * fz;
  if (along < 0 || along > 16) return;
  const lateral = rx * fz - rz * fx; // signed: which side of the car's path
  if (Math.abs(lateral) > 3) return;
  // Leap sideways, away from the car's path (even out of a crouch).
  const side = lateral >= 0 ? 1 : -1;
  p.cower = 0;
  p.mode = 'flee';
  p.timer = 1.5;
  p.fleeX = away ? backX : fz * side;
  p.fleeZ = away ? backZ : -fx * side;
  p.dodged = v;
}

/**
 * Must this ped think every step wherever they are (systems/simLod.ts)?
 * Officers, anyone fighting, shooting or running to an arrest, anyone
 * reeling, on fire or coughing, and the people other systems own (gangs, story
 * characters, fares: neither passers-by nor a scene's): only the street's
 * ordinary walkers and a scene's people go slower off screen.
 */
export function fullRatePed(p: PedAgent): boolean {
  return (
    p.role === 'cop' ||
    p.mode === 'fight' ||
    p.mode === 'shoot' ||
    p.stagger > 0 ||
    p.burning > 0 ||
    p.cough > 0 ||
    (p.street !== true && p.scene !== true)
  );
}

/** Forget any crossing or pause in hand (a scene borrowing them steers them itself). */
export function dropWalkPlans(p: PedAgent): void {
  // Partway over a crossing: back onto the nearest sidewalk instead (not straight on over the road).
  if (p.walk && p.walk.cross !== undefined && p.walk.cross >= 0) {
    walkAway(walks, p.walk, p.s.x, p.s.z, crossings.crosswalks.list[p.walk.cross].node);
  }
  p.kerb = 0;
  p.crossing = false;
  p.pause = 0;
}

/** Calm down and head back to the sidewalk loop. */
export function resumeWalking(p: PedAgent) {
  // The nearest sidewalk point, walking on the way they face.
  const place = p.walk ?? (p.walk = { walk: 0, i: 0, dir: 1 });
  place.cross = -1;
  if (nearestWalk(walks, p.s.x, p.s.z, WALK_REACH * 4, HALF, place)) faceAlong(walks, place, p.s.heading);
  else p.walk = undefined;
  p.mode = 'walk';
  p.cower = 0;
  dropWalkPlans(p);
}

