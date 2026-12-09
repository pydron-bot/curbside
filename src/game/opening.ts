/**
 * The live cold open (V2-07), as rules and geometry: PLAY on a fresh save
 * puts the player at a bus shelter as a bus pulls in, and a police chase's
 * getaway comes down the far lane, swerves across and piles into the kerb a
 * few steps away: GET IN · LOSE THE HEAT (story job s1, WRONG STOP). If the
 * chase can't start, the getaway is already there, crashed (the fallback),
 * and getting in brings the same 2 stars. It runs once (`save.opening`).
 *
 * Also the side-mode gate: Chaos Run, frenzies, races, exports and taxi
 * fares stay hidden from a brand-new player until the content's gate job
 * (the City's story job 2) is passed (no gate job: open from the start);
 * and what the title offers each save (V2-17), with PROGRESS's list of
 * what's still to come.
 *
 * Pure (no three.js): modes/openingMode.ts puts it on the street.
 */
import { BLOCK_SIZE } from '../world/city';
import { LANE_OFFSET } from '../world/roads';
import type { BusStop } from '../world/streetStops';
import { kerbGraph } from '../world/kerbside';
import type { Pose as GraphPose } from '../world/roadGraph';
import type { SaveData } from './progressSave';
import { content } from './content';

/** The cold open's story job (the map content's `opening` one, a `direct` job: nothing rings for it), or null on a map without one. */
export const OPENING_JOB: string | null = content().jobs.find((j) => j.opening)?.id ?? null;
/** The getaway's tag in that job (the car the cold open lends it). */
export const GETAWAY_TAG = 'getaway';
/** Passing this job opens the side modes (the content's `opensSideModes` one); null: they're open from the start. */
export const SIDE_MODES_AFTER: string | null = content().jobs.find((j) => j.opensSideModes)?.id ?? null;
/** An unlock (save.unlocks) that opens them without it: a save from before the gate. */
export const SIDE_MODES_UNLOCK = 'sideModes';

/** The player stands this far past the middle of the shelter (by its end, toward where the getaway ends up: in view on a phone), m. */
export const STAND_AHEAD = 7;
/** The getaway piles in this far ahead of the bus's stop (clear of its nose), m... */
export const CRASH_AHEAD = 11;
/** ...this far from the road's centreline on the shelter's side (its kerb lane, tight to the kerb), m. */
export const CRASH_ACROSS = 5;
/** It starts on the far lane this far ahead of the stop (off screen), coming the other way, m. */
export const GETAWAY_AHEAD = 62;
/** The bus is put down this far back on its lane, pulling in. */
export const BUS_BACK = 22;
/** The getaway (and its units) wait this long off screen, sirens going, before it comes, s. */
export const CHASE_WAIT = 2;
/** Once it sets off it crashes within this, wherever it's got to, s (the spec: within 10 s of PLAY). */
export const CRASH_BY = 6;
/** A staged chase that hasn't crashed by then has gone wrong: the fallback, s after PLAY. */
export const CHASE_GIVE_UP = CHASE_WAIT + CRASH_BY + 2;
/** A stop needs at least this much road ahead of it to the next junction's middle, m (the crash clear of the junction). */
const ROOM_AHEAD = CRASH_AHEAD + 12;

export interface Pose {
  x: number;
  z: number;
  heading: number;
}

export interface OpeningPlan {
  stop: BusStop;
  /** Where the player stands, facing the road. */
  stand: Pose;
  /** Where the getaway ends up (and the fallback's crashed car stands). */
  crash: Pose;
  /** Where it starts: the far lane, heading back toward the stop. */
  getaway: Pose;
  /** The road the getaway comes down (from `back` m behind the stop to `ahead` m ahead, both lanes): cleared of traffic first. */
  road: { x: number; z: number; fx: number; fz: number; back: number; ahead: number; half: number };
}

const MID: GraphPose = { x: 0, z: 0, tx: 0, tz: 1 };

/** The plan round shelter `s`. */
export function openingPlan(s: BusStop): OpeningPlan {
  const h = s.stopHeading;
  const fx = Math.sin(h);
  const fz = Math.cos(h);
  // Across the road toward the shelter (the stop's lane is on that side).
  let ax = s.waitX - s.stopX;
  let az = s.waitZ - s.stopZ;
  const al = Math.hypot(ax, az) || 1;
  ax /= al;
  az /= al;
  // The road's centreline beside the stop: the stop's offset from the junction's line, across.
  // On a map's roads, the stop's lane says where the centreline is.
  const g = s.lane !== undefined ? kerbGraph() : null;
  const mid = g ? g.lanePose(s.lane!, s.laneS!, 0, MID) : null;
  const jx = mid ? mid.x : s.ix * BLOCK_SIZE;
  const jz = mid ? mid.z : s.iz * BLOCK_SIZE;
  const kerbSide = (s.stopX - jx) * ax + (s.stopZ - jz) * az;
  const cx = s.stopX - ax * kerbSide;
  const cz = s.stopZ - az * kerbSide;
  const laneOff = g ? g.laneOffset(s.lane! >> 1) : LANE_OFFSET;
  // The getaway arrives along -f on the far lane and swerves across: it ends up nose-in toward the kerb.
  const crashHeading = Math.atan2(-fx + ax * 0.6, -fz + az * 0.6);
  return {
    stop: s,
    stand: { x: s.waitX + fx * STAND_AHEAD, z: s.waitZ + fz * STAND_AHEAD, heading: s.heading },
    crash: { x: cx + ax * CRASH_ACROSS + fx * CRASH_AHEAD, z: cz + az * CRASH_ACROSS + fz * CRASH_AHEAD, heading: crashHeading },
    getaway: { x: cx - ax * laneOff + fx * GETAWAY_AHEAD, z: cz - az * laneOff + fz * GETAWAY_AHEAD, heading: Math.atan2(-fx, -fz) },
    road: { x: cx, z: cz, fx, fz, back: BUS_BACK + 20, ahead: GETAWAY_AHEAD + 50, half: 9 },
  };
}

/** Road ahead of a stop to the next junction's middle, m. */
export function roomAhead(s: BusStop): number {
  const g = s.lane !== undefined ? kerbGraph() : null;
  if (g) return g.laneLength(s.lane!) - s.laneS!;
  const fx = Math.sin(s.stopHeading);
  const fz = Math.cos(s.stopHeading);
  return (s.ix * BLOCK_SIZE - s.stopX) * fx + (s.iz * BLOCK_SIZE - s.stopZ) * fz;
}

/**
 * Is the shelter on the south side of its road? The camera looks north
 * with a tilt (render/cameraRig.ts), so the building behind such a shelter
 * stands between the camera and the player.
 */
export function southSide(s: BusStop): boolean {
  const ax = s.waitX - s.stopX;
  const az = s.waitZ - s.stopZ;
  return az > 0.5 * Math.hypot(ax, az);
}

/** The shelter the opening plays at: the nearest to (x, z) in view of the camera, with room for the crash ahead of it (null if none). */
export function pickOpeningStop(stops: readonly BusStop[], x: number, z: number): BusStop | null {
  let best: BusStop | null = null;
  let bestD = Infinity;
  for (const s of stops) {
    if (roomAhead(s) < ROOM_AHEAD || southSide(s)) continue;
    const d = Math.hypot(s.waitX - x, s.waitZ - z);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/** Is (x, z) on the plan's road (to be cleared before the getaway comes)? */
export function onOpeningRoad(p: OpeningPlan, x: number, z: number): boolean {
  const r = p.road;
  const along = (x - r.x) * r.fx + (z - r.z) * r.fz;
  const across = (x - r.x) * r.fz - (z - r.z) * r.fx;
  return along > -r.back && along < r.ahead && Math.abs(across) < r.half;
}

/** Does PLAY start with the cold open? Not once it has run (or a save from before it skipped it). */
export function openingDue(save: Pick<SaveData, 'opening'>): boolean {
  return !save.opening;
}

/** Are Chaos Run, frenzies, races, exports and taxi fares open (on the title, in the street)? */
export function sideModesOpen(save: Pick<SaveData, 'missions' | 'unlocks'>): boolean {
  return SIDE_MODES_AFTER === null || save.missions.includes(SIDE_MODES_AFTER) || save.unlocks.includes(SIDE_MODES_UNLOCK);
}

/** SIDE_MODES_AFTER's title and place in the main story, for the unlock list. */
export const SIDE_MODES_AFTER_TITLE: string = content().jobs.find((j) => j.opensSideModes)?.title ?? '';
const SIDE_MODES_AFTER_NO = content().jobs.filter((j) => (j.arc ?? 'main') === 'main').findIndex((j) => j.opensSideModes) + 1;
/** What opens with it, as the unlock list and the SIDE JOBS OPEN notice name them. */
export const SIDE_MODES = ['Chaos Run', 'Races', 'Frenzies', 'Exports', 'Taxi fares'] as const;

/**
 * Has this save been past the cold open? Its flag, or anything only play
 * after it brings (a passed job, the side modes): REPLAY OPENING clears the
 * flag, and that shouldn't take a veteran's title back to a newcomer's.
 */
export function pastOpening(save: Pick<SaveData, 'opening' | 'missions' | 'unlocks'>): boolean {
  return OPENING_JOB === null || save.opening || save.missions.length > 0 || sideModesOpen(save);
}

/** What the title offers past PLAY and SETTINGS (V2-17: a fresh save sees only those two). */
export interface TitleOffer {
  /** CHARACTER and HOW TO PLAY (HOW TO PLAY is in the pause menu all along). */
  extras: boolean;
  /** OBSERVE, on the title and in the pause menu: after the cold open, or any time as a testing mode. */
  observe: boolean;
  /** CHAOS RUN. */
  sideModes: boolean;
}

export function titleOffer(save: Pick<SaveData, 'opening' | 'missions' | 'unlocks'>, testTools: boolean): TitleOffer {
  const past = pastOpening(save);
  return { extras: past, observe: past || testTools, sideModes: sideModesOpen(save) };
}

/** PROGRESS's STILL TO COME: what's locked and what opens it (null once everything is open). */
export interface StillToCome {
  rows: Array<{ label: string; value: string }>;
  chips?: { label: string; items: Array<{ text: string; done: boolean }> };
}

export function stillToCome(save: Pick<SaveData, 'opening' | 'missions' | 'unlocks'>): StillToCome | null {
  const rows = pastOpening(save) ? [] : [{ label: 'Observe: watch the city, no player', value: 'AFTER THE GETAWAY' }];
  const side = sideModesOpen(save);
  if (rows.length === 0 && side) return null;
  return {
    rows,
    chips: side ? undefined : { label: `AFTER STORY JOB ${SIDE_MODES_AFTER_NO}, ${SIDE_MODES_AFTER_TITLE}`, items: SIDE_MODES.map((text) => ({ text, done: false })) },
  };
}
