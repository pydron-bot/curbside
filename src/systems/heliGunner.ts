/**
 * The police helicopter's door gunner (5 stars only). While the searchlight
 * is on the player and nothing holds fire, the gunner aims for a few
 * seconds (the warning), then fires short bursts with pauses between. The
 * gun's aim point on the ground chases where the player is going with a
 * lag, so a fast car leaves the rounds landing behind it while someone
 * standing still is easy; each round scatters round the aim point, more
 * against a fast target. Where a round lands is all this decides: the game
 * (game/combat.ts heliShoot) resolves what's there. Pure maths.
 */

import { len2 } from '../core/len';

export const GUNNER_FROM = 5;
/** Aiming before the first burst of an engagement: the player's warning, s. */
export const AIM_FIRST = 3;
/** Aiming again after losing them for LOSE_AFTER, s. */
export const AIM_AGAIN = 1.6;
/** Out of the light (or holding fire) this long: the next burst needs a fresh aim, s. */
export const LOSE_AFTER = 2.5;
/** Rounds per burst, and the gap between rounds, s. */
export const BURST_MIN = 5;
export const BURST_MAX = 8;
export const ROUND_EVERY = 0.11;
/** Pause between bursts, s. */
export const PAUSE_MIN = 1.8;
export const PAUSE_MAX = 3;
/** The aim point closes this share of its error per second (a fast car outruns it). */
export const TRACK_RATE = 3.2;
/** The gunner leads the target this far ahead, s (less than the lag: fire lands behind a fast car). */
export const LEAD = 0.12;
/** A round's scatter (σ, m) round the aim point: at a standing target, plus per m/s of its speed. */
export const SPREAD = 0.45;
export const SPREAD_PER_SPEED = 0.06;
/** No shot from further than this (the helicopter's ground position to the target: about the spotlight's reach), m. */
export const GUN_RANGE = 32;

export type GunnerPhase = 'idle' | 'aim' | 'burst' | 'pause';
/** What a step asks of the game: nothing, start the aim warning, or fire one round (at shotX, shotZ). */
export type GunnerCue = 'none' | 'aim' | 'round';

export interface HeliGunner {
  phase: GunnerPhase;
  /** Seconds left aiming or pausing. */
  timer: number;
  /** Rounds left in this burst, and seconds to the next. */
  rounds: number;
  nextRound: number;
  /** Where the gun points on the ground. */
  aimX: number;
  aimZ: number;
  /** Where the last round landed. */
  shotX: number;
  shotZ: number;
  /** Seconds since the gunner last had a clear shot. */
  lost: number;
  /** Fired this engagement already (the next aim is the shorter one). */
  engaged: boolean;
  /** 0..1 through the current aim (the look's warning). */
  warn: number;
}

export function createGunner(): HeliGunner {
  return { phase: 'idle', timer: 0, rounds: 0, nextRound: 0, aimX: 0, aimZ: 0, shotX: 0, shotZ: 0, lost: Infinity, engaged: false, warn: 0 };
}

/** Stand down: the helicopter's gone (or the chase is over). */
export function resetGunner(g: HeliGunner): void {
  g.phase = 'idle';
  g.timer = g.rounds = g.nextRound = g.warn = 0;
  g.lost = Infinity;
  g.engaged = false;
}

/** What the gunner sees this step. */
export interface GunnerView {
  /** A clear shot: 5 stars, the light on them, and nothing holding fire. */
  clear: boolean;
  /** The helicopter's ground position. */
  hx: number;
  hz: number;
  /** The target and its velocity. */
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/**
 * Advance the gunner one step. Returns 'aim' as an aim starts (the warning
 * cue), 'round' when a round is fired this step (it landed at shotX, shotZ).
 */
export function stepGunner(g: HeliGunner, v: GunnerView, dt: number, rand: () => number): GunnerCue {
  const clear = v.clear && len2(v.x - v.hx, v.z - v.hz) < GUN_RANGE;
  g.lost = clear ? 0 : g.lost + dt;
  // The gun follows wherever they're headed, a beat late.
  const k = Math.min(1, TRACK_RATE * dt);
  g.aimX += (v.x + v.vx * LEAD - g.aimX) * k;
  g.aimZ += (v.z + v.vz * LEAD - g.aimZ) * k;
  if (g.phase !== 'idle' && g.lost > LOSE_AFTER) {
    g.phase = 'idle';
    g.warn = 0;
  }
  switch (g.phase) {
    case 'idle':
      if (!clear) return 'none';
      g.phase = 'aim';
      g.timer = g.engaged ? AIM_AGAIN : AIM_FIRST;
      g.warn = 0;
      // From under the helicopter, swinging onto them.
      g.aimX = (v.hx + v.x) / 2;
      g.aimZ = (v.hz + v.z) / 2;
      return 'aim';
    case 'aim': {
      const total = g.engaged ? AIM_AGAIN : AIM_FIRST;
      // The clock only runs while they're in the light.
      if (clear) g.timer -= dt;
      g.warn = Math.min(1, 1 - g.timer / total);
      if (g.timer > 0 || !clear) return 'none';
      startBurst(g, rand);
      return 'none';
    }
    case 'pause':
      g.timer -= dt;
      if (g.timer > 0 || !clear) return 'none';
      startBurst(g, rand);
      return 'none';
    case 'burst': {
      if (!clear) {
        // Lost them (or told to hold): the burst stops short.
        endBurst(g, rand);
        return 'none';
      }
      g.nextRound -= dt;
      if (g.nextRound > 0) return 'none';
      g.nextRound += ROUND_EVERY;
      const sigma = SPREAD + SPREAD_PER_SPEED * len2(v.vx, v.vz);
      // Gaussian scatter (Box–Muller), radius then angle.
      const r = sigma * Math.sqrt(-2 * Math.log(1 - rand() * 0.999999));
      const a = rand() * Math.PI * 2;
      g.shotX = g.aimX + Math.cos(a) * r;
      g.shotZ = g.aimZ + Math.sin(a) * r;
      if (--g.rounds <= 0) endBurst(g, rand);
      return 'round';
    }
  }
}

function startBurst(g: HeliGunner, rand: () => number): void {
  g.phase = 'burst';
  g.engaged = true;
  g.warn = 1;
  g.rounds = BURST_MIN + Math.floor(rand() * (BURST_MAX - BURST_MIN + 1));
  g.nextRound = 0;
}

function endBurst(g: HeliGunner, rand: () => number): void {
  g.phase = 'pause';
  g.rounds = 0;
  g.warn = 0;
  g.timer = PAUSE_MIN + rand() * (PAUSE_MAX - PAUSE_MIN);
}
