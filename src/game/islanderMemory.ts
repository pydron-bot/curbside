/**
 * What Low Key's islanders remember about the player (docs/LOW_KEY.md,
 * *Talking*, step 4): an attitude, -100..100, and flags for what happened
 * (talked, tipped, robbed, threatened, hurt, put in hospital, saw them at
 * it, heard about it). Deeds against someone reach their circle (family
 * under the same roof and coworkers) at a share; attitudes ease back toward
 * nothing over game days (the flags stay). The barks (game/islandBarks.ts)
 * and talk-to (game/talk.ts) read `mood` and the flags.
 *
 * Saved with Low Key's save (SaveData.town): only people with something
 * remembered, plus the day count and who's in hospital, under a signature
 * of the roster so a changed roster drops old memories instead of pinning
 * them on the wrong people. Pure.
 */
import type { IslanderRoster, Islander } from './islanders';

export const F_TALKED = 1;
export const F_TIPPED = 2;
export const F_ROBBED = 4;
export const F_THREATENED = 8;
export const F_HURT = 16;
export const F_HOSPITAL = 32;
export const F_WITNESS = 64;
export const F_HEARD = 128;

/** Attitude changes per deed. */
export const DELTA = {
  /** A first conversation; later ones (once a day) TALK_AGAIN. */
  talk: 5,
  talkAgain: 2,
  tip: 15,
  robbed: -45,
  threatened: -30,
  hurt: -35,
  hospital: -25,
  witness: -6,
  /** Saw it from close by (gunfire within CLOSE_WITNESS, game/islandMemoryHooks.ts). */
  closeCall: -12,
  /** Shot at: in the line of fire, hit or not. */
  shotAt: -40,
  /** Punched (a knock-down counts as hurt instead). */
  punched: -20,
  /** Visited in hospital (the first visit of a stay). */
  visit: 10,
} as const;
/** Their circle takes this share of a deed against them. */
export const SPREAD = 0.35;
/** Attitudes ease toward 0 by this much a game day. */
export const EASE_PER_DAY = 10;

export type Mood = 'hostile' | 'cold' | 'neutral' | 'warm' | 'fan';

export function moodOf(attitude: number): Mood {
  return attitude <= -50 ? 'hostile' : attitude <= -15 ? 'cold' : attitude >= 50 ? 'fan' : attitude >= 15 ? 'warm' : 'neutral';
}

/** What's saved: the roster's signature, the day count, and per remembered person [attitude, flags, last change (game hours), discharge (game hours)]. */
export interface TownSave {
  sig: string;
  day: number;
  people: Record<string, [number, number, number, number]>;
}

/** A signature of the roster: its size and a hash of the names. */
export function rosterSignature(people: readonly Islander[]): string {
  let h = 2166136261;
  for (const p of people) for (let i = 0; i < p.first.length + p.last.length; i++) h = Math.imul(h ^ (p.first + p.last).charCodeAt(i), 16777619);
  return `${people.length}:${(h >>> 0).toString(36)}`;
}

export class IslanderMemory {
  readonly attitude: Float32Array;
  readonly flags: Uint8Array;
  /** When the attitude last changed or eased, game hours from day 0. */
  private readonly at: Float64Array;
  /** Each person's circle: family under the same roof, coworkers. */
  readonly circle: number[][];
  /** Called after any change (the owner saves). */
  onChange: () => void = () => {};

  constructor(private readonly roster: IslanderRoster) {
    const people = roster.people;
    const n = people.length;
    this.attitude = new Float32Array(n);
    this.flags = new Uint8Array(n);
    this.at = new Float64Array(n);
    this.circle = people.map((p) => people.filter((q) => q.id !== p.id && ((q.home === p.home && q.last === p.last) || (p.job >= 0 && q.job === p.job))).map((q) => q.id));
  }

  /** The game day (the roster keeps it). */
  get day(): number {
    return this.roster.day;
  }

  /** Game hours from day 0 at `hour` (the roster keeps the day). */
  private now(hour: number): number {
    return this.roster.day * 24 + hour;
  }

  /** Their attitude at `hour`, eased for the time gone by. */
  attitudeOf(id: number, hour: number): number {
    const a = this.attitude[id];
    if (a === 0) return 0;
    const ease = ((this.now(hour) - this.at[id]) / 24) * EASE_PER_DAY;
    return a > 0 ? Math.max(0, a - ease) : Math.min(0, a + ease);
  }

  mood(id: number, hour: number): Mood {
    return moodOf(this.attitudeOf(id, hour));
  }

  has(id: number, flag: number): boolean {
    return (this.flags[id] & flag) !== 0;
  }

  /** Something happened to `id`: `delta` on their eased attitude, `flag` set; `spread`: their circle hears of it. */
  note(id: number, delta: number, flag: number, hour: number, spread = false): void {
    this.shift(id, delta, flag, hour);
    if (spread) for (const j of this.circle[id]) this.shift(j, delta * SPREAD, F_HEARD, hour);
    this.onChange();
  }

  /** A conversation started: a first one counts more, later ones once a day. */
  talked(id: number, hour: number): void {
    if (!this.has(id, F_TALKED)) return this.note(id, DELTA.talk, F_TALKED, hour);
    if (this.now(hour) - this.at[id] >= 24) this.note(id, DELTA.talkAgain, 0, hour);
  }

  private shift(id: number, delta: number, flag: number, hour: number): void {
    const eased = this.attitudeOf(id, hour);
    this.attitude[id] = Math.max(-100, Math.min(100, eased + delta));
    this.at[id] = this.now(hour);
    this.flags[id] |= flag;
  }

  /** Anyone remembered at all? (For a quick census.) */
  count(): number {
    let n = 0;
    for (let i = 0; i < this.flags.length; i++) if (this.flags[i] || this.attitude[i]) n++;
    return n;
  }

  toSave(): TownSave {
    const people: TownSave['people'] = {};
    const r = this.roster;
    for (let i = 0; i < this.flags.length; i++) {
      const discharge = r.dischargeAt[i];
      if (!this.flags[i] && !this.attitude[i] && !discharge) continue;
      people[i] = [Math.round(this.attitude[i]), this.flags[i], Math.round(this.at[i] * 100) / 100, Math.round(discharge * 100) / 100];
    }
    return { sig: rosterSignature(r.people), day: r.day, people };
  }

  /** Take a save back (ignored if it was for another roster). */
  load(save: TownSave | undefined): boolean {
    const r = this.roster;
    if (!save || save.sig !== rosterSignature(r.people)) return false;
    r.day = save.day;
    for (const [k, [a, f, at, discharge]] of Object.entries(save.people)) {
      const i = Number(k);
      if (!(i >= 0 && i < this.flags.length)) continue;
      this.attitude[i] = a;
      this.flags[i] = f;
      this.at[i] = at;
      r.dischargeAt[i] = discharge;
    }
    return true;
  }
}
