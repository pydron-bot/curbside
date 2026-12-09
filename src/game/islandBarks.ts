/**
 * When Low Key's islanders speak (docs/LOW_KEY.md, *Talking*): watches the
 * islanders on the street round the player a few times a second and the
 * events, and hands Barks (game/barks.ts) a cue. Only islanders (a
 * CrowdPed with `islander`) bark; cops and scenes' people don't.
 *
 * - The player on foot, standing or strolling within HELLO_RANGE: hello the
 *   first time, smalltalk after (rain instead when it's raining).
 * - The player's car past within SPEED_RANGE at SPEEDING m/s: speeding; a
 *   flash car rolling up slowly: admire.
 * - They leapt clear of the player's car: nearMiss (`nearMiss`, called by
 *   Reactions, which reads crowd.ts `dodged` for both).
 * - The player walked into them: bumped.
 * - Wanted and walking past: wanted.
 * - Shots or a carjack nearby: the nearest few say gunfire / carjack.
 * - Fleeing: fleeing, now and then. Up again after being knocked down
 *   with the player close: hurt.
 * - Just out of hospital (`justOut`), seeing the player: discharged, once a
 *   stay (hospitalBy if the player put them there).
 * - Someone who remembers the player calls out (fond, grudge, robbedBy,
 *   hospitalBy); a hostile one the player robbed, threatened or hurt
 *   phones the police about it too (`callPolice`), once a game day, if the
 *   player isn't wanted already.
 */
import type { BarkCue } from './barkTypes';
import type { Islander } from './islanders';
import { Barks } from './barks';
import type { CrowdPed, Vehicle } from './population';
import type { EventBus } from '../core/events';
import { F_HOSPITAL, F_HURT, F_ROBBED, F_THREATENED, type IslanderMemory } from './islanderMemory';
import type { Crime } from '../systems/wanted';
import { scare } from '../systems/crowd';

/** Polled this often, s. */
const POLL = 0.25;
/** The player on foot this close and this slow gets a hello, m and m/s. */
const HELLO_RANGE = 3.2;
const HELLO_SPEED = 2.2;
/** On foot and moving at least this fast this close: walked into them, m/s and m. */
const BUMP_SPEED = 1.4;
const BUMP_RANGE = 0.95;
/** A second word with the same person after this long, s. */
const SMALLTALK_AFTER = 20;
/** A car past this close at this speed is speeding, m and m/s. */
const SPEED_RANGE = 9;
const SPEEDING = 17;
/** Flash cars rolling up this close and slow, m and m/s. */
const ADMIRE_RANGE = 7;
const ADMIRE_SPEED = 6;
/** Wanted and on foot within this, m. */
const WANTED_RANGE = 7;
/** Shots and carjacks are remarked on by people within this, m (the nearest WITNESSES). */
const EVENT_RANGE = 28;
const WITNESSES = 2;
/** Fleeing people say so now and then (a chance per poll). */
const FLEE_CHANCE = 0.06;
/** Knocked down with the player this close when they get up: hurt, m. */
const HURT_RANGE = 14;
/** Someone who remembers the player calls out within this, m, at most every RECOGNISE_GAP s. */
const RECOGNISE = 7;
const RECOGNISE_GAP = 40;
/** Barks happen this far from the player at most (off-screen talk is wasted), m. */
const RANGE = 32;

export interface IslandBarksDeps {
  crowd: readonly CrowdPed[];
  barks: Barks;
  bus: EventBus;
  player(): { x: number; z: number; vx: number; vz: number; driving: Vehicle | null; wanted: number };
  hour(): number;
  raining(): boolean;
  /** What they remember of the player: people who do call out when they see them again. */
  memory?: IslanderMemory;
  /** An islander not to bark (the one being talked to), or -1. */
  quiet?: () => number;
  /** The roster's people (tempers, for who backs away from a grudge). */
  people?: readonly Islander[];
  /** When `id` was last discharged from hospital (game hours) if that was within the last few hours, else 0. */
  justOut?: (id: number) => number;
  /** A hostile islander phones the police about what the player did to them; false if they can't now. */
  callPolice?: (c: CrowdPed, crime: Crime) => boolean;
  /** The game day (for once-a-day calls). */
  day?: () => number;
  /** Cars people stop to look at (passersBy.flashCar). */
  flash(v: Vehicle): boolean;
  rand: () => number;
}

export class IslandBarks {
  private clock = 0;
  /** Per islander: was down at the last poll. */
  private readonly wasDown = new Set<number>();
  /** Per islander: has said hello (so the next stop is smalltalk). */
  private readonly greeted = new Set<number>();
  /** Per islander: the discharge they've already remarked on. */
  private readonly outSaid = new Map<number, number>();
  /** The game day each islander last phoned the police on the player. */
  private readonly called = new Map<number, number>();
  /** Scratch for the nearest witnesses. */
  private readonly near: CrowdPed[] = [];

  constructor(private readonly d: IslandBarksDeps) {
    d.bus.on('shot', (e) => {
      if (e.byPlayer) this.witness(e.x, e.z, 'gunfire');
    });
    d.bus.on('carjack', (e) => this.witness(e.x, e.z, 'carjack'));
  }

  update(dt: number): void {
    this.d.barks.step(dt);
    this.clock += dt;
    if (this.clock < POLL) return;
    this.clock = 0;
    const { crowd, rand } = this.d;
    const pl = this.d.player();
    const car = pl.driving;
    const speed = Math.hypot(pl.vx, pl.vz);
    const raining = this.d.raining();
    const quiet = this.d.quiet?.() ?? -1;
    for (const c of crowd) {
      const id = c.islander;
      if (id === undefined || id === quiet) continue;
      const a = c.agent;
      const dx = a.s.x - pl.x;
      const dz = a.s.z - pl.z;
      const d2 = dx * dx + dz * dz;
      const down = a.mode === 'down';
      // Knocked down: quiet till they're up, then a word if the player's still about.
      if (down) {
        this.wasDown.add(id);
        this.d.barks.hush(id);
        continue;
      }
      if (this.wasDown.delete(id) && d2 < HURT_RANGE * HURT_RANGE) {
        this.say(c, 'hurt', true);
        continue;
      }
      if (d2 > RANGE * RANGE) continue;
      if (a.mode === 'flee') {
        if (rand() < FLEE_CHANCE) this.say(c, 'fleeing', true);
        continue;
      }
      if (a.mode !== 'walk') continue;
      // Just out of hospital: they say so once, the first time they see the player.
      const out = d2 < (RECOGNISE * 1.5) ** 2 ? (this.d.justOut?.(id) ?? 0) : 0;
      if (out > 0 && this.outSaid.get(id) !== out) {
        const m = this.d.memory;
        const theirDoing = m !== undefined && m.has(id, F_HOSPITAL) && m.mood(id, this.d.hour()) !== 'warm' && m.mood(id, this.d.hour()) !== 'fan';
        if (this.say(c, theirDoing ? 'hospitalBy' : 'discharged')) this.outSaid.set(id, out);
        continue;
      }
      // Someone who remembers the player says so when they come close (not every time).
      if (d2 < RECOGNISE * RECOGNISE && this.d.barks.since(id) > RECOGNISE_GAP) {
        const cue = this.memoryCue(id);
        if (cue) {
          // The nervous back off from someone they've a grudge against.
          const said = this.say(c, cue);
          if (said && cue !== 'fond' && this.grudgeCall(c, id, pl.wanted)) continue;
          if (said && cue !== 'fond' && !car && this.d.people?.[id]?.temper === 'nervous') scare(a, pl.x, pl.z, 3);
          continue;
        }
      }
      if (car) {
        if (speed > SPEEDING && d2 < SPEED_RANGE * SPEED_RANGE) this.say(c, 'speeding');
        else if (speed < ADMIRE_SPEED && d2 < ADMIRE_RANGE * ADMIRE_RANGE && this.d.flash(car)) this.say(c, 'admire');
        continue;
      }
      if (pl.wanted > 0 && d2 < WANTED_RANGE * WANTED_RANGE) {
        this.say(c, 'wanted');
        continue;
      }
      // Walked into them (the city's Fights notices bumps; it doesn't run on the island).
      if (speed > BUMP_SPEED && d2 < BUMP_RANGE * BUMP_RANGE) {
        this.say(c, 'bumped', true);
        continue;
      }
      if (speed < HELLO_SPEED && d2 < HELLO_RANGE * HELLO_RANGE) {
        if (raining) this.say(c, 'rain');
        else if (!this.greeted.has(id)) {
          if (this.say(c, 'hello')) this.greeted.add(id);
        } else if (this.d.barks.since(id) > SMALLTALK_AFTER) this.say(c, 'smalltalk');
      }
    }
  }

  /** What `id` says on seeing the player, from what they remember; null if nothing (neutral). */
  private memoryCue(id: number): BarkCue | null {
    const m = this.d.memory;
    if (!m) return null;
    const mood = m.mood(id, this.d.hour());
    if (mood === 'warm' || mood === 'fan') return 'fond';
    if (mood !== 'cold' && mood !== 'hostile') return null;
    if (m.has(id, F_HOSPITAL)) return 'hospitalBy';
    if (m.has(id, F_ROBBED)) return 'robbedBy';
    return 'grudge';
  }

  /** `c` leapt clear of the player's car (Reactions' `onDodge`). */
  nearMiss(c: CrowdPed): void {
    if (c.islander === undefined || c.islander === (this.d.quiet?.() ?? -1)) return;
    const pl = this.d.player();
    if ((c.agent.s.x - pl.x) ** 2 + (c.agent.s.z - pl.z) ** 2 < RANGE * RANGE) this.say(c, 'nearMiss', true);
  }

  /** Hostile, and wronged by the player in person: they call the police (once a game day). */
  private grudgeCall(c: CrowdPed, id: number, wanted: number): boolean {
    const m = this.d.memory;
    if (!m || !this.d.callPolice || wanted > 0 || m.mood(id, this.d.hour()) !== 'hostile') return false;
    if (!m.has(id, F_ROBBED | F_THREATENED | F_HURT | F_HOSPITAL)) return false;
    const day = this.d.day?.() ?? 0;
    if (this.called.get(id) === day) return false;
    if (!this.d.callPolice(c, 'assault')) return false;
    this.called.set(id, day);
    return true;
  }

  /** The nearest islanders to (x, z) remark on it. */
  private witness(x: number, z: number, cue: BarkCue): void {
    const near = this.near;
    near.length = 0;
    for (const c of this.d.crowd) {
      if (c.islander === undefined || c.agent.mode === 'down') continue;
      if ((c.agent.s.x - x) ** 2 + (c.agent.s.z - z) ** 2 < EVENT_RANGE * EVENT_RANGE) near.push(c);
    }
    near.sort((a, b) => (a.agent.s.x - x) ** 2 + (a.agent.s.z - z) ** 2 - ((b.agent.s.x - x) ** 2 + (b.agent.s.z - z) ** 2));
    for (let i = 0; i < Math.min(WITNESSES, near.length); i++) this.say(near[i], cue, true);
  }

  private say(c: CrowdPed, cue: BarkCue, urgent = false): boolean {
    return this.d.barks.say(c.islander!, cue, this.d.hour(), urgent) !== null;
  }
}
