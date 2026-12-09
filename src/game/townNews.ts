/**
 * What the town is talking about: the notable things that happened lately (an
 * explosion, a shooting, a carjacking, a shark bite, an arrest, a chase, a big
 * jump), where and how long ago, passed on by anyone in small talk (game/barks.ts)
 * and when the player asks how it's going or what's good (game/talk.ts). The words
 * are in game/newsLines.ts; `watchNews` fills it from the event bus. Pure.
 */
import type { EventBus } from '../core/events';
import { fillLine, fits } from './barks';
import type { BarkLine } from './barkTypes';
import type { Islander } from './islanders';
import { LineMemory } from './lineMemory';

export type NewsKind = 'blast' | 'shooting' | 'carjack' | 'mugging' | 'shark' | 'busted' | 'chase' | 'stunt' | 'splash' | 'pickpocket' | 'hitAndRun';
export const NEWS_KINDS: readonly NewsKind[] = ['blast', 'shooting', 'carjack', 'mugging', 'shark', 'busted', 'chase', 'stunt', 'splash', 'pickpocket', 'hitAndRun'];

/** Lines by what happened; fill-ins {area} ("the Strip", "Glass Heights") and {when} ("just now", "earlier"), and a bark's. */
export type NewsBank = Record<NewsKind, readonly BarkLine[]>;

export interface NewsItem {
  kind: NewsKind;
  /** Where, as people say it ("the Strip", "Glass Heights"). */
  area: string;
  /** When (TownNews' clock, s), and how many have passed it on. */
  at: number;
  told: number;
}

/** News is worth telling this long, s (about a game evening). */
export const SHELF = 1200;
/** The same kind of thing in the same area within this long is the same story (a gunfight, not forty shootings), s. */
const SAME_STORY = 180;
/** Stories kept at once. */
const KEEP = 8;
/** After this many tellings it's old news (fewer than the lines anyone can tell it in). */
export const TOLD_OUT = 6;

/** "THE STRIP" → "the Strip", "GLASS HEIGHTS" → "Glass Heights". */
export function areaName(name: string): string {
  const words = name.toLowerCase().split(/\s+/).filter(Boolean);
  return words.map((w, i) => (i === 0 && w === 'the' ? w : w[0].toUpperCase() + w.slice(1))).join(' ');
}

/** How long ago, as people say it. */
export function whenSaid(ago: number): string {
  return ago < 60 ? 'just now' : ago < 300 ? 'a few minutes ago' : ago < 700 ? 'earlier' : 'earlier today';
}

export class TownNews {
  readonly items: NewsItem[] = [];
  /** Seconds of play (stepped by the sim). */
  time = 0;
  /** What the player has heard told lately, so the same words don't come round. */
  readonly heard = new LineMemory();

  constructor(
    private readonly lines: NewsBank,
    /** The area at (x, z), as the area card names it ("THE STRIP"). */
    private readonly areaAt: (x: number, z: number) => string,
  ) {}

  step(dt: number): void {
    this.time += dt;
  }

  /** Something happened at (x, z). */
  note(kind: NewsKind, x: number, z: number): void {
    const area = areaName(this.areaAt(x, z));
    for (const it of this.items) {
      if (it.kind === kind && it.area === area && this.time - it.at < SAME_STORY) {
        it.at = this.time;
        return;
      }
    }
    if (this.items.length >= KEEP) this.items.shift();
    this.items.push({ kind, area, at: this.time, told: 0 });
  }

  /** A story still worth telling, the newer the likelier; none of `skip`. */
  fresh(rand: () => number, skip?: ReadonlySet<NewsItem>): NewsItem | null {
    let pick: NewsItem | null = null;
    let total = 0;
    for (const it of this.items) {
      const ago = this.time - it.at;
      if (ago > SHELF || it.told >= TOLD_OUT || skip?.has(it)) continue;
      const w = 1 - ago / SHELF;
      total += w;
      if (rand() * total < w) pick = it;
    }
    return pick;
  }

  /**
   * `p` passes on a story (none of `skip`) in a line of at most `max` characters filled in (a speech bubble's
   * are short): the line and the story; null if there's no news or no line fits them.
   */
  tell(p: Islander, hour: number, rand: () => number, skip?: ReadonlySet<NewsItem>, max = Infinity): { text: string; item: NewsItem } | null {
    const item = this.fresh(rand, skip);
    if (!item) return null;
    const lines = this.lines[item.kind];
    const cue = NEWS_KINDS.indexOf(item.kind);
    const when = whenSaid(this.time - item.at);
    const fill = (text: string) => fillLine(text, p, hour).replace(/\{area\}/g, item.area).replace(/\{when\}/g, when);
    const ok = (l: BarkLine) => fits(l, p, hour) && (max === Infinity || fill(l.text).length <= max);
    let pool = 0;
    for (const l of lines) if (ok(l)) pool++;
    let pick = -1;
    let total = 0;
    for (let i = 0; i < lines.length; i++) {
      if (!ok(lines[i])) continue;
      const w = (lines[i].temper ? 3 : 1) * this.heard.freshness(cue, i, pool);
      total += w;
      if (rand() * total < w) pick = i;
    }
    if (pick < 0) return null;
    this.heard.heard(cue, pick);
    item.told++;
    return { text: fill(lines[pick].text), item };
  }
}

/** Big enough a jump for people to talk about, points (a GREAT STUNT, systems/stunts.ts). */
const TALKED_ABOUT_STUNT = 2000;

/**
 * Fill `news` from what happens on `bus` while `live()` (not the title screen's demo); `player()` is where
 * the player is (for an arrest or a chase).
 */
export function watchNews(bus: EventBus, news: TownNews, player: () => { x: number; z: number }, live: () => boolean = () => true): void {
  const note = (kind: NewsKind, x: number, z: number) => live() && news.note(kind, x, z);
  bus.on('explosion', (e) => note('blast', e.x, e.z));
  bus.on('shot', (e) => note('shooting', e.x, e.z));
  bus.on('carjack', (e) => note('carjack', e.x, e.z));
  bus.on('mugging', (e) => note('mugging', e.x, e.z));
  bus.on('pickpocketed', (e) => note('pickpocket', e.x, e.z));
  bus.on('shark', (e) => e.phase === 'bite' && note('shark', e.x, e.z));
  bus.on('splash', (e) => e.car && note('splash', e.x, e.z));
  bus.on('stunt', (e) => e.points >= TALKED_ABOUT_STUNT && note('stunt', e.x, e.z));
  bus.on('pedDown', (e) => e.cause === 'vehicle' && e.byPlayer && e.ko === true && note('hitAndRun', e.x, e.z));
  bus.on('busted', () => {
    const at = player();
    note('busted', at.x, at.z);
  });
  bus.on('wanted', (e) => {
    if (e.level < 3 || e.level <= e.prev) return;
    const at = player();
    note('chase', at.x, at.z);
  });
}
