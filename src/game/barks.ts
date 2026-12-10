/**
 * Low Key's barks (docs/LOW_KEY.md, *Talking*): one line over an
 * islander's head, picked for what happened (the cue), who they are (temper,
 * local or tourist, a job) and the hour, filled in with their name and work.
 * Pure: game/islandBarks.ts decides when, ui/speechOverlay.ts draws them.
 *
 * Limits keep it from turning into a chorus: a few bubbles at once, a
 * pause between any two, a longer one before the same person speaks again,
 * and nobody says the same line twice running. What the street said lately
 * (game/lineMemory.ts) is picked again only once most of the rest has been.
 */
import type { BarkBank, BarkCue, BarkLine } from './barkTypes';
import { within, type Islander } from './islanders';
import { LineMemory } from './lineMemory';
import type { TownNews } from './townNews';

/** Bubbles on screen at most. */
export const MAX_BUBBLES = 3;
/** Least gap between any two barks, s (reactions to the same moment share a beat). */
export const BARK_GAP = 0.7;
/** Least gap before the same person barks again, s. */
export const PERSON_GAP = 12;
/** A bubble shows this long, s: a base plus a little per character so longer lines can be read. */
const SHOW_BASE = 2.2;
const SHOW_PER_CHAR = 0.045;
/** A line in the speaker's own temper is picked this many times as often as an anyone line. */
const OWN_TEMPER = 3;
/** Small talk is the town's news this often, when there's any. */
const GOSSIP = 0.45;
/**
 * Town talk: lines about crosswalks, sidewalks, kids, the city or the island
 * don't fit a country road (Northridge's gravel and dirt, the highway out of
 * town), so they're left out there (`Barks.country`).
 */
export const TOWN_TALK = /\b(crosswalks?|sidewalks?|pavements?|kids?|children|school|city|island|islanders?|beach|mainland)\b/i;

/** The longest news line that goes in a bubble, filled in (the bark lines keep to 70). */
export const NEWS_BUBBLE = 80;

/** Who said what: a bubble while it lasts. */
export interface Bubble {
  /** The islander speaking. */
  id: number;
  cue: BarkCue;
  text: string;
  age: number;
  life: number;
}

/** "Bartender at LOW TIDE BAR" → ["Bartender", "LOW TIDE BAR"]. */
function splitTitle(title: string): [string, string] {
  const at = title.indexOf(' at ');
  return at < 0 ? [title, ''] : [title.slice(0, at), title.slice(at + 4)];
}

function partOfDay(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  return h >= 5 && h < 12 ? 'morning' : h < 17 && h >= 12 ? 'afternoon' : h >= 17 && h < 21 ? 'evening' : 'night';
}

/** The line's fill-ins for `p` at `hour`. */
export function fillLine(text: string, p: Islander, hour: number): string {
  const [job, place] = splitTitle(p.title);
  return text
    .replace(/\{first\}/g, p.first)
    .replace(/\{job\}/g, job)
    .replace(/\{place\}/g, place || 'work')
    .replace(/\{time\}/g, partOfDay(hour));
}

/** Can `p` say `line` at `hour`? */
export function fits(line: BarkLine, p: Islander, hour: number): boolean {
  if (line.role && line.role !== p.role) return false;
  if (line.worker && p.job < 0) return false;
  if (line.hours && !within(hour, line.hours[0], line.hours[1])) return false;
  return !line.temper || line.temper === p.temper;
}

export class Barks {
  readonly bubbles: Bubble[] = [];
  /** Per islander: when they last spoke (sim seconds) and the line they said. */
  private readonly lastAt: Float64Array;
  private readonly lastLine: Int32Array;
  private time = 0;
  private lastAny = -Infinity;
  /** Lines said so far, for tuning. */
  said = 0;
  /** The town's news (game/townNews.ts), passed on in small talk; null: none. */
  news: TownNews | null = null;
  /** Is (x, z) out in the country (no town talk there)? Null: everywhere's town. */
  country: ((x: number, z: number) => boolean) | null = null;
  /** Per cue, where each line is said: 0 anywhere, 1 in town only, 2 in the country only. */
  private readonly where: Record<string, Uint8Array> = {};

  constructor(
    private readonly bank: BarkBank,
    private readonly people: readonly Islander[],
    private readonly rand: () => number,
    /** What the player has heard lately: a busy street doesn't echo one line round the crowd. */
    readonly heard = new LineMemory(),
  ) {
    this.lastAt = new Float64Array(people.length).fill(-Infinity);
    this.lastLine = new Int32Array(people.length).fill(-1);
    for (const cue of Object.keys(bank) as BarkCue[]) this.where[cue] = Uint8Array.from(bank[cue], (l) => (l.country ? 2 : TOWN_TALK.test(l.text) ? 1 : 0));
  }

  step(dt: number): void {
    this.time += dt;
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.age += dt;
      if (b.age >= b.life) this.bubbles.splice(i, 1);
    }
  }

  /** Would `id` be let speak now (the limits, not the lines)? `urgent` (gunfire, a near miss) skips the shared gap. */
  canSpeak(id: number, urgent = false): boolean {
    if (this.bubbles.length >= MAX_BUBBLES) return false;
    if (!urgent && this.time - this.lastAny < BARK_GAP) return false;
    if (this.time - this.lastAt[id] < PERSON_GAP) return false;
    for (const b of this.bubbles) if (b.id === id) return false;
    return true;
  }

  /** When `id` last spoke, sim seconds ago (Infinity if never). */
  since(id: number): number {
    return this.time - this.lastAt[id];
  }

  /**
   * `id` says a line for `cue` at `hour`, if the limits allow and a line
   * fits; returns the bubble or null. (x, z): where they stand, for `country`.
   */
  say(id: number, cue: BarkCue, hour: number, urgent = false, x = NaN, z = NaN): Bubble | null {
    if (!this.canSpeak(id, urgent)) return null;
    const p = this.people[id];
    // Out in the country (x, z given): no town talk, and no town news; in town, no country lines.
    const country = this.country !== null && !Number.isNaN(x) && this.country(x, z);
    const where = this.where[cue];
    const off = country ? 1 : 2;
    if (cue === 'smalltalk' && this.news && !country && this.rand() < GOSSIP) {
      const told = this.news.tell(p, hour, this.rand, undefined, NEWS_BUBBLE);
      if (told) return this.speak(id, cue, told.text, -1);
    }
    const lines = this.bank[cue];
    // Own-temper lines count OWN_TEMPER, anyone lines 1, each by how long since it was heard
    // (out of what fits them); never the line they said last.
    const c = BARK_INDEX[cue];
    let pool = 0;
    for (let i = 0; i < lines.length; i++) if (fits(lines[i], p, hour) && where[i] !== off && this.lastLine[id] !== key(cue, i)) pool++;
    let pick = -1;
    let total = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!fits(line, p, hour) || where[i] === off || this.lastLine[id] === key(cue, i)) continue;
      const w = (line.temper ? OWN_TEMPER : 1) * this.heard.freshness(c, i, pool);
      total += w;
      if (this.rand() * total < w) pick = i;
    }
    if (pick < 0) return null;
    this.heard.heard(c, pick);
    return this.speak(id, cue, fillLine(lines[pick].text, p, hour), key(cue, pick));
  }

  private speak(id: number, cue: BarkCue, text: string, lineKey: number): Bubble {
    const bubble: Bubble = { id, cue, text, age: 0, life: SHOW_BASE + text.length * SHOW_PER_CHAR };
    this.bubbles.push(bubble);
    this.lastAt[id] = this.time;
    this.lastAny = this.time;
    this.lastLine[id] = lineKey;
    this.said++;
    return bubble;
  }

  /** Take `id`'s bubble down (they were knocked over mid-sentence, or left the street). */
  hush(id: number): void {
    for (let i = this.bubbles.length - 1; i >= 0; i--) if (this.bubbles[i].id === id) this.bubbles.splice(i, 1);
  }
}

const BARK_INDEX: Record<BarkCue, number> = {
  hello: 0,
  smalltalk: 1,
  speeding: 2,
  nearMiss: 3,
  bumped: 4,
  wanted: 5,
  gunfire: 6,
  carjack: 7,
  hurt: 8,
  fleeing: 9,
  rain: 10,
  admire: 11,
  grudge: 12,
  fond: 13,
  robbedBy: 14,
  hospitalBy: 15,
  dragOut: 16,
  joinFight: 17,
  helpUp: 18,
  warnCops: 19,
  snitch: 20,
  vandal: 21,
  pickpocketed: 22,
  wave: 23,
  cheer: 24,
  tut: 25,
  gift: 26,
  towCall: 27,
  payback: 28,
  liftAsk: 29,
  liftThanks: 30,
  pointOut: 31,
  wrongWay: 32,
  discharged: 33,
};
/** A line's key: its cue (6 bits: room for 64) and index, packed. */
const key = (cue: BarkCue, i: number): number => (i << 6) | BARK_INDEX[cue];
