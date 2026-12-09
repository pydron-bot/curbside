/**
 * What islanders see the player do, into their memory (game/islanderMemory.ts):
 * knocked down by the player (`pedDown`), shot at (in the line of fire, hit or
 * not), punched, gunfire close by, the nearest few seeing them shoot or
 * carjack, and taken to hospital soon after the player knocked them out
 * (Medics' `admitted`, through `admitted` here). Talk-to notes its own
 * (game/islandTalk.ts). One witness note per person per WITNESS_GAP, so a
 * long burst of fire doesn't pile it on; being shot at counts once a
 * SHOT_GAP for the same reason.
 *
 * Anything done to them also leaves them afraid of the player for a while
 * (`afraid`, FEAR s, not saved): they back off when the player comes near
 * (game/islandBarks.ts) and won't stop to talk (game/talk.ts `scared`),
 * whatever their mood says.
 */
import type { EventBus } from '../core/events';
import type { CrowdPed } from './population';
import { DELTA, F_HOSPITAL, F_HURT, F_THREATENED, F_WITNESS, type IslanderMemory } from './islanderMemory';

/** The knocked-down islander is found within this of the event, m. */
const DOWN_MATCH = 2.5;
/** Witnesses within this, m, the nearest WITNESSES of them. */
const WITNESS_RANGE = 25;
const WITNESSES = 3;
/** Gunfire this close is a close call for everyone in it, m. */
export const CLOSE_WITNESS = 9;
/** The same person notes what they saw at most this often, s. */
const WITNESS_GAP = 20;
/** In the line of fire: within this of the shot's line, m, out to LINE_RANGE ahead. */
export const LINE_WIDTH = 2.5;
export const LINE_RANGE = 45;
/** Shot at counts once per this long for the same person, s. */
const SHOT_GAP = 15;
/** A punch lands on whoever's within this of it, m. */
const PUNCH_MATCH = 2;
/** Taken in within this long of the player knocking them down: the player put them there, s. */
const HOSPITAL_LINK = 240;
/** Afraid of the player for this long after being shot at, punched, knocked down or threatened, s. */
export const FEAR = 300;
/** A close call scares them for this long, s. */
export const FEAR_CLOSE = 120;

export class IslandMemoryHooks {
  /** Sim time each islander was last knocked down by the player, last noted as a witness, last shot at. */
  private readonly hurtAt: Float64Array;
  private readonly sawAt: Float64Array;
  private readonly shotAt: Float64Array;
  /** Sim time each islander stops being afraid of the player. */
  private readonly fearUntil: Float64Array;
  private readonly near: CrowdPed[] = [];

  constructor(
    bus: EventBus,
    private readonly crowd: readonly CrowdPed[],
    private readonly memory: IslanderMemory,
    private readonly hour: () => number,
    private readonly now: () => number,
  ) {
    const n = memory.flags.length;
    this.hurtAt = new Float64Array(n).fill(-Infinity);
    this.sawAt = new Float64Array(n).fill(-Infinity);
    this.shotAt = new Float64Array(n).fill(-Infinity);
    this.fearUntil = new Float64Array(n);
    bus.on('pedDown', (e) => {
      if (!e.byPlayer || e.isPlayer) return;
      const c = this.downAt(e.x, e.z);
      if (!c) return;
      const id = c.islander!;
      this.hurtAt[id] = this.now();
      this.scare(id, FEAR);
      memory.note(id, DELTA.hurt, F_HURT, this.hour(), true);
    });
    bus.on('shot', (e) => {
      if (!e.byPlayer) return;
      this.lineOfFire(e.x, e.z, e.dirX, e.dirZ);
      this.witness(e.x, e.z, true);
    });
    bus.on('punch', (e) => {
      if (e.byPlayer && e.hit) this.punched(e.x, e.z);
    });
    bus.on('carjack', (e) => this.witness(e.x, e.z, false));
  }

  /** Medics took `id` to hospital: the player's doing if they knocked them down lately. */
  admitted(id: number): void {
    if (this.now() - this.hurtAt[id] < HOSPITAL_LINK) this.memory.note(id, DELTA.hospital, F_HOSPITAL, this.hour(), true);
  }

  /** Is `id` afraid of the player just now (shot at, hurt, threatened lately)? */
  afraid(id: number): boolean {
    return this.fearUntil[id] > this.now();
  }

  /** `id` has a fright of the player lasting `seconds` (talk-to's threats call this too). */
  scare(id: number, seconds: number): void {
    this.fearUntil[id] = Math.max(this.fearUntil[id], this.now() + seconds);
  }

  /** Everyone up and about in the line of a shot from (x, z) along (dx, dz): shot at, hit or not. */
  private lineOfFire(x: number, z: number, dx: number, dz: number): void {
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return;
    dx /= len;
    dz /= len;
    const t = this.now();
    for (const c of this.crowd) {
      const id = c.islander;
      if (id === undefined || c.agent.mode === 'down') continue;
      const rx = c.agent.s.x - x;
      const rz = c.agent.s.z - z;
      const along = rx * dx + rz * dz;
      if (along < 0 || along > LINE_RANGE || Math.abs(rx * dz - rz * dx) > LINE_WIDTH) continue;
      this.scare(id, FEAR);
      if (t - this.shotAt[id] < SHOT_GAP) continue;
      this.shotAt[id] = t;
      this.sawAt[id] = t;
      this.memory.note(id, DELTA.shotAt, F_THREATENED, this.hour(), true);
    }
  }

  private punched(x: number, z: number): void {
    let best: CrowdPed | null = null;
    let bestD = PUNCH_MATCH * PUNCH_MATCH;
    for (const c of this.crowd) {
      // Knocked down by it: pedDown has them.
      if (c.islander === undefined || c.agent.mode === 'down') continue;
      const d = (c.agent.s.x - x) ** 2 + (c.agent.s.z - z) ** 2;
      if (d < bestD) ((bestD = d), (best = c));
    }
    if (!best) return;
    const id = best.islander!;
    this.scare(id, FEAR);
    this.memory.note(id, DELTA.punched, F_HURT, this.hour(), true);
  }

  private downAt(x: number, z: number): CrowdPed | null {
    let best: CrowdPed | null = null;
    let bestD = DOWN_MATCH * DOWN_MATCH;
    for (const c of this.crowd) {
      if (c.islander === undefined || c.agent.mode !== 'down') continue;
      const d = (c.agent.s.x - x) ** 2 + (c.agent.s.z - z) ** 2;
      if (d < bestD) ((bestD = d), (best = c));
    }
    return best;
  }

  /** The nearest few to (x, z) saw it; with `gunfire`, everyone close by had a close call. */
  private witness(x: number, z: number, gunfire: boolean): void {
    const near = this.near;
    near.length = 0;
    for (const c of this.crowd) {
      if (c.islander === undefined || c.agent.mode === 'down') continue;
      if ((c.agent.s.x - x) ** 2 + (c.agent.s.z - z) ** 2 < WITNESS_RANGE * WITNESS_RANGE) near.push(c);
    }
    near.sort((a, b) => (a.agent.s.x - x) ** 2 + (a.agent.s.z - z) ** 2 - ((b.agent.s.x - x) ** 2 + (b.agent.s.z - z) ** 2));
    const t = this.now();
    for (let i = 0; i < near.length; i++) {
      const c = near[i];
      const close = gunfire && (c.agent.s.x - x) ** 2 + (c.agent.s.z - z) ** 2 < CLOSE_WITNESS * CLOSE_WITNESS;
      if (!close && i >= WITNESSES) break;
      const id = c.islander!;
      if (close) this.scare(id, FEAR_CLOSE);
      if (t - this.sawAt[id] < WITNESS_GAP) continue;
      this.sawAt[id] = t;
      this.memory.note(id, close ? DELTA.closeCall : DELTA.witness, F_WITNESS, this.hour());
    }
  }
}
