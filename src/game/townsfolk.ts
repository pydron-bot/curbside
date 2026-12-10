/**
 * The townsfolk as the street scenes see them (docs/systems/npc-actions.md):
 * for anyone in the crowd, what they think of the player, their temper and
 * their circle, and a way to make them say something. Strangers (anyone
 * without a roster record: drivers out of their cars, officers, the
 * scenes' extras) have no mood and say nothing. Built in main.ts from the
 * roster, its memory and the barks, on either map; pure, no three.js.
 */
import type { Barks } from './barks';
import type { BarkCue } from './barkTypes';
import type { Islander, Place, Temper } from './islanders';
import type { IslanderMemory, Mood } from './islanderMemory';
import type { CrowdPed } from './population';

export interface Townsfolk {
  /** How they feel about the player; null for a stranger. */
  mood(c: CrowdPed): Mood | null;
  /** Their temper; null for a stranger. */
  temper(c: CrowdPed): Temper | null;
  /** Do they remember any of these flags (islanderMemory's F_*)? */
  has(c: CrowdPed, flags: number): boolean;
  /** Are `a` and `b` family or workmates? */
  related(a: CrowdPed, b: CrowdPed): boolean;
  /** `c` says a `cue` line (false: a stranger, or the barks' limits said no). */
  say(c: CrowdPed, cue: BarkCue, urgent?: boolean): boolean;
  /** Their attitude to the player moves by `delta` (no flag, no word to their circle). */
  feel(c: CrowdPed, delta: number): void;
  /** Where they live (`home`) or work (`work`, null without a job); null for a stranger. */
  placeOf(c: CrowdPed, which: 'home' | 'work'): Place | null;
  /** Afraid of the player just now (shot at, hurt or threatened lately: game/islandMemoryHooks.ts)? */
  afraid?(c: CrowdPed): boolean;
}

export class TownsfolkView implements Townsfolk {
  constructor(
    private readonly people: readonly Islander[],
    private readonly memory: IslanderMemory,
    private readonly barks: Barks,
    private readonly hour: () => number,
    private readonly places: readonly Place[] = [],
    private readonly fear: (id: number) => boolean = () => false,
  ) {}

  afraid(c: CrowdPed): boolean {
    return c.islander !== undefined && this.fear(c.islander);
  }

  mood(c: CrowdPed): Mood | null {
    return c.islander === undefined ? null : this.memory.mood(c.islander, this.hour());
  }

  temper(c: CrowdPed): Temper | null {
    return c.islander === undefined ? null : this.people[c.islander].temper;
  }

  has(c: CrowdPed, flags: number): boolean {
    return c.islander !== undefined && (this.memory.flags[c.islander] & flags) !== 0;
  }

  related(a: CrowdPed, b: CrowdPed): boolean {
    if (a.islander === undefined || b.islander === undefined || a === b) return false;
    return this.memory.circle[a.islander].includes(b.islander);
  }

  say(c: CrowdPed, cue: BarkCue, urgent = false): boolean {
    return c.islander !== undefined && this.barks.say(c.islander, cue, this.hour(), urgent, c.agent.s.x, c.agent.s.z) !== null;
  }

  feel(c: CrowdPed, delta: number): void {
    if (c.islander !== undefined) this.memory.note(c.islander, delta, 0, this.hour());
  }

  placeOf(c: CrowdPed, which: 'home' | 'work'): Place | null {
    if (c.islander === undefined) return null;
    const p = this.people[c.islander];
    const i = which === 'home' ? p.home : p.job;
    return i >= 0 ? (this.places[i] ?? null) : null;
  }
}
