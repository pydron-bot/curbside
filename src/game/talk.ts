/**
 * Talking to the townsfolk (Low Key's islanders, the city's people; docs/LOW_KEY.md, *Talking*): one
 * conversation at a time, the player's choices and the islander's answers.
 * Pure: game/islandTalk.ts opens and closes it, ui/talkPanel.ts shows it.
 *
 * Answers come from game/talkLines.ts, picked like barks (temper, local or
 * tourist, a job, the hour; never the same line twice in a conversation, and
 * what the player heard in other conversations lately only once most of the
 * rest has been: game/lineMemory.ts) and filled in with the speaker; asked
 * how it's going or what's good, they may pass on the town's news instead
 * (game/townNews.ts), and for `about` someone they know from
 * the roster: family (same home, same surname), a coworker (same job), a
 * housemate or a neighbour (the nearest other home).
 */
import { fillLine, fits } from './barks';
import { within, type Islander, type Place } from './islanders';
import { KEY_PROMPTS, type PromptBank, type PromptLine, type PromptTag } from './playerLines';
import { TALK_CUES, type TalkBank, type TalkCue, type TalkLine, type TalkRel } from './talkTypes';
import { LineMemory } from './lineMemory';
import type { NewsItem, TownNews } from './townNews';
import { F_HEARD, F_HOSPITAL, F_HURT, F_ROBBED, F_TALKED, F_THREATENED, F_WITNESS, type Mood } from './islanderMemory';

export type TalkChoice = 'chat' | 'island' | 'about' | 'work' | 'tip' | 'threaten' | 'bye';

/** The choices in the order the panel lists them, and their labels. */
export const TALK_CHOICES: ReadonlyArray<{ id: TalkChoice; label: string }> = [
  { id: 'chat', label: 'How’s it going?' },
  { id: 'island', label: 'What’s good here?' },
  { id: 'about', label: 'Who do you know?' },
  { id: 'work', label: 'What do you do?' },
  { id: 'tip', label: 'Here, have $20' },
  { id: 'threaten', label: 'Hand over your cash' },
  { id: 'bye', label: 'See you' },
];

/** What a tip costs the player, $. */
export const TIP = 20;

/** What a threat comes to. */
export type ThreatOutcome = 'comply' | 'refuse' | 'flee';

/** What the conversation did beyond words: paid them, got paid, a fight, they ran, it's over. */
export type TalkEffect = 'none' | 'tipped' | 'robbed' | 'fight' | 'flee' | 'end' | 'gift';

export interface TalkTurn {
  text: string;
  effect: TalkEffect;
  /** Dollars that changed hands (a tip, a robbery). */
  cash: number;
  /** What the player said to get it (the choice's words at the time); none for their opening. */
  said?: string;
}

/** Threats by temper: [comply, refuse] (the rest flee). */
const THREAT: Record<Islander['temper'], readonly [number, number]> = {
  nervous: [0.75, 0],
  friendly: [0.4, 0.05],
  laidback: [0.5, 0.15],
  chatty: [0.45, 0.1],
  grumpy: [0.2, 0.6],
};

/** What they remember of the player when the conversation starts (game/islanderMemory.ts). */
export interface Remembered {
  mood: Mood;
  flags: number;
  /** Shot at, hurt or threatened by the player minutes ago (game/islandMemoryHooks.ts `afraid`): they won't stop. */
  afraid?: boolean;
}
const NOBODY: Remembered = { mood: 'neutral', flags: 0 };
/** Anything that makes a cold mood a grudge. */
const BAD = F_ROBBED | F_THREATENED | F_HURT | F_HOSPITAL | F_WITNESS | F_HEARD;

/** Their opening, by what they remember: too scared, won't talk, a grudge, fond, again, or hello. */
export function openingCue(r: Remembered): TalkCue {
  if (r.afraid) return 'scared';
  if (r.mood === 'hostile') return 'refuseTalk';
  if (r.mood === 'cold' || (r.flags & (F_ROBBED | F_HOSPITAL) && r.mood === 'neutral')) return 'greetGrudge';
  if (r.mood === 'warm' || r.mood === 'fan') return 'greetFond';
  return r.flags & F_TALKED || r.flags & BAD ? 'greetAgain' : 'greet';
}

/** A patient's opening when the player visits: won't see them, cold (the player put them there), or glad of it. */
export function visitCue(r: Remembered): TalkCue {
  if (r.mood === 'hostile') return 'refuseTalk';
  if (r.mood === 'warm' || r.mood === 'fan') return 'visit';
  return r.flags & F_HOSPITAL || r.mood === 'cold' ? 'visitGrudge' : 'visit';
}

/** Asked how it's going or what's good, they pass on the town's news this often (when there's any they haven't told). */
const GOSSIP = 0.4;

/** What a conversation shares with the rest: what the player has heard lately, the town's news. */
export interface TalkShared {
  heard?: LineMemory;
  news?: TownNews | null;
  /** The player's words for each choice (game/playerLines.ts), the map's. */
  prompts?: PromptBank;
}

/** The player's own words share the conversations' LineMemory, past the answers' cues. */
const PROMPT_CUE = 32;

/** What `r` makes true of a conversation for the player's words (game/playerLines.ts). */
export function promptTags(r: Remembered, visit: boolean): Set<PromptTag> {
  const tags = new Set<PromptTag>();
  const cue = visit ? visitCue(r) : openingCue(r);
  if (visit) tags.add('visit');
  if (cue === 'greet') tags.add('new');
  else if (cue === 'greetAgain') tags.add('again');
  else if (cue === 'greetFond' || (visit && cue === 'visit' && (r.mood === 'warm' || r.mood === 'fan'))) tags.add('fond');
  else if (cue === 'greetGrudge' || cue === 'visitGrudge') tags.add('grudge');
  if (r.flags & F_ROBBED) tags.add('robbed');
  return tags;
}

/** Can the player say `l` to `p` at `hour`, given `tags`? */
export function promptFits(l: PromptLine, p: Islander, hour: number, tags: ReadonlySet<PromptTag>): boolean {
  if (l.role && l.role !== p.role) return false;
  if (l.worker !== undefined && l.worker !== p.job >= 0) return false;
  if (l.hours && !within(hour, l.hours[0], l.hours[1])) return false;
  return !l.when || tags.has(l.when);
}

/** Robbed before: much less inclined to hand it over again. */
const ROBBED_AGAIN = 0.45;

export function threatOutcome(p: Islander, rand: () => number, robbedBefore = false): ThreatOutcome {
  const [c, refuse] = THREAT[p.temper];
  const comply = robbedBefore ? c * ROBBED_AGAIN : c;
  const r = rand();
  return r < comply ? 'comply' : r < comply + refuse ? 'refuse' : 'flee';
}

/** What they have on them: tourists carry more, $. */
/** What a fan presses on the player, $: tourists are freer with it. */
export function giftOf(p: Islander, rand: () => number): number {
  const [lo, hi] = p.role === 'tourist' ? [20, 60] : [10, 40];
  return Math.round((lo + rand() * (hi - lo)) / 5) * 5;
}

export function walletOf(p: Islander, rand: () => number): number {
  const [lo, hi] = p.role === 'tourist' ? [25, 90] : [5, 45];
  return Math.round(lo + rand() * (hi - lo));
}

/** Someone `p` knows, and how; null if nobody (a lone tourist in a motel room still has neighbours, so rare). */
export function acquaintance(people: readonly Islander[], lots: readonly Place[], p: Islander, rand: () => number): { other: Islander; rel: TalkRel } | null {
  const family: Islander[] = [];
  const coworkers: Islander[] = [];
  for (const q of people) {
    if (q.id === p.id) continue;
    // The motel's rooms are many households: only a shared surname makes family there.
    if (q.home === p.home && q.last === p.last) family.push(q);
    if (p.job >= 0 && q.job === p.job) coworkers.push(q);
  }
  const options: Array<[Islander[], TalkRel]> = [];
  if (family.length) options.push([family, 'family']);
  if (coworkers.length) options.push([coworkers, 'coworker']);
  // Neighbours: someone from one of the nearest other homes.
  const home = lots[p.home];
  let best = -1;
  let bestD = Infinity;
  for (const q of people) {
    if (q.home === p.home) continue;
    const l = lots[q.home];
    const d = (l.x - home.x) ** 2 + (l.z - home.z) ** 2 + rand() * 400;
    if (d < bestD) ((bestD = d), (best = q.id));
  }
  if (best >= 0) options.push([[people[best]], 'neighbor']);
  if (!options.length) return null;
  const [list, rel] = options[Math.floor(rand() * options.length)];
  return { other: list[Math.floor(rand() * list.length)], rel };
}

/** A place worth a word: any named place ("SHRIMP HUT", "the marina", "Garza's Deli"). */
function spotName(places: readonly Place[], rand: () => number): string {
  for (let t = 0; t < 40; t++) {
    const spot = places[Math.floor(rand() * places.length)].spot;
    if (spot) return spot;
  }
  for (const p of places) if (p.spot) return p.spot;
  return 'the corner shop';
}

export class Conversation {
  /** Lines said so far (a key per line), so nothing is said twice. */
  private readonly said = new Set<string>();
  /** The stories told in this conversation. */
  private readonly told = new Set<NewsItem>();
  private readonly heard: LineMemory;
  /** The player's words for each choice right now (the panel's buttons). */
  readonly labels = Object.fromEntries(TALK_CHOICES.map((c) => [c.id, c.label])) as Record<TalkChoice, string>;
  /** The line behind each label (null: the plain one). */
  private readonly prompt = new Map<TalkChoice, PromptLine | null>();
  /** Times each choice has been picked. */
  private readonly asked = new Map<TalkChoice, number>();
  private tags = new Set<PromptTag>();
  ended = false;

  constructor(
    private readonly bank: TalkBank,
    private readonly people: readonly Islander[],
    private readonly lots: readonly Place[],
    readonly who: Islander,
    private readonly rand: () => number,
    readonly remembered: Remembered = NOBODY,
    private readonly shared: TalkShared = {},
  ) {
    this.heard = shared.heard ?? new LineMemory();
  }

  /** A visit in hospital: their opening (someone who won't see the player says so, and it's over). */
  openVisit(hour: number): TalkTurn {
    this.tags = promptTags(this.remembered, true);
    this.words(hour);
    const cue = visitCue(this.remembered);
    if (cue === 'refuseTalk') this.ended = true;
    return this.turn(cue, hour, cue === 'refuseTalk' ? 'end' : 'none', 0);
  }

  /**
   * Their opening line (someone who won't talk says so, and it's over). A
   * fan, if `canGift` (once a game day, IslandTalk's call), opens with a gift.
   */
  open(hour: number, canGift = false): TalkTurn {
    this.tags = promptTags(this.remembered, false);
    this.words(hour);
    const cue = openingCue(this.remembered);
    if (canGift && this.remembered.mood === 'fan' && cue !== 'scared') return this.turn('gift', hour, 'gift', giftOf(this.who, this.rand));
    if (cue === 'scared') {
      this.ended = true;
      return this.turn(cue, hour, 'flee', 0);
    }
    if (cue === 'refuseTalk') {
      this.ended = true;
      return this.turn(cue, hour, 'end', 0);
    }
    return this.turn(cue, hour, 'none', 0);
  }

  /**
   * The player picks `choice`; `cash` is what the player has (a tip needs
   * TIP). The answer, and what it did.
   */
  choose(choice: TalkChoice, hour: number, cash: number): TalkTurn {
    if (this.ended) return { text: '', effect: 'end', cash: 0 };
    const said = this.labels[choice];
    const turn = this.answer(choice, hour, cash);
    turn.said = said;
    this.asked.set(choice, (this.asked.get(choice) ?? 0) + 1);
    if (!this.ended) {
      // Asked again, the words move on (a follow-up where there is one).
      this.word(choice, hour);
      // A story told: nobody asks for the news twice.
      if (this.told.size > 0) for (const c of TALK_CHOICES) if (this.prompt.get(c.id)?.when === 'news') this.word(c.id, hour);
    }
    return turn;
  }

  private answer(choice: TalkChoice, hour: number, cash: number): TalkTurn {
    const p = this.who;
    const asked = this.prompt.get(choice);
    switch (choice) {
      case 'chat':
      case 'island':
        if (asked?.cue) return this.turn(asked.cue, hour, 'none', 0);
        // Asked for the news: they tell it if they can.
        return this.gossip(hour, asked?.when === 'news') ?? this.turn(choice, hour, 'none', 0);
      case 'about':
        return this.turn('about', hour, 'none', 0);
      case 'work':
        return this.turn(p.job >= 0 ? 'work' : 'idle', hour, 'none', 0);
      case 'tip':
        if (cash < TIP) return { text: 'You’re short. Keep it, friend.', effect: 'none', cash: 0 };
        return this.turn('tipped', hour, 'tipped', TIP);
      case 'threaten': {
        this.ended = true;
        const again = (this.remembered.flags & F_ROBBED) !== 0;
        const out = threatOutcome(p, this.rand, again);
        if (out === 'comply') return this.turn(again ? 'complyAgain' : 'comply', hour, 'robbed', walletOf(p, this.rand));
        return this.turn(out, hour, out === 'refuse' ? 'fight' : 'flee', 0);
      }
      case 'bye':
        this.ended = true;
        return this.turn('bye', hour, 'end', 0);
    }
  }

  /** Now and then, a story going round instead of their usual answer; null if not this time. */
  private gossip(hour: number, asked = false): TalkTurn | null {
    const news = this.shared.news;
    // One story a conversation is plenty.
    if (!news || this.told.size > 0 || (!asked && this.rand() >= GOSSIP)) return null;
    const told = news.tell(this.who, hour, this.rand, this.told);
    if (!told) return null;
    this.told.add(told.item);
    return { text: told.text, effect: 'none', cash: 0 };
  }

  /** Words for every choice, for the conversation's start. */
  private words(hour: number): void {
    for (const c of TALK_CHOICES) this.word(c.id, hour);
  }

  /**
   * Words for `choice` that fit them, the hour and the conversation (a follow-up once it's been asked,
   * if one fits), the ones the player said lately much less likely; specific ones over plain.
   */
  private word(choice: TalkChoice, hour: number): void {
    const lines = (this.shared.prompts ?? KEY_PROMPTS)[choice];
    const p = this.who;
    const again = (this.asked.get(choice) ?? 0) > 0;
    const tags = this.tags;
    // A story going round they haven't told: the player can ask for it.
    const news = this.shared.news;
    if (news && this.told.size === 0 && news.fresh(this.rand, this.told)) tags.add('news');
    else tags.delete('news');
    const c = PROMPT_CUE + TALK_CHOICES.findIndex((t) => t.id === choice);
    const current = this.prompt.get(choice);
    for (const follow of again ? [true, false] : [false]) {
      const ok = (l: PromptLine) => !!l.after === follow && l !== current && promptFits(l, p, hour, tags);
      let pool = 0;
      for (const l of lines) if (ok(l)) pool++;
      let pick = -1;
      let total = 0;
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (!ok(l)) continue;
        const w = (l.when || l.hours || l.role || l.worker !== undefined ? 3 : 1) * this.heard.freshness(c, i, pool);
        total += w;
        if (this.rand() * total < w) pick = i;
      }
      if (pick >= 0) {
        this.heard.heard(c, pick);
        this.prompt.set(choice, lines[pick]);
        const text = fillLine(lines[pick].text, p, hour).replace(/\{tip\}/g, `$${TIP}`);
        // "{place}, right?" for someone at the fire station.
        this.labels[choice] = text[0].toUpperCase() + text.slice(1);
        return;
      }
    }
  }

  private turn(cue: TalkCue, hour: number, effect: TalkEffect, cash: number): TalkTurn {
    const p = this.who;
    // `about`: whoever they know first, so the line can fit the relation.
    const known = cue === 'about' ? acquaintance(this.people, this.lots, p, this.rand) : null;
    const line = this.pick(cue, hour, known?.rel);
    if (!line) return { text: '…', effect, cash };
    let text = fillLine(line.text, p, hour);
    if (known) {
      const job2 = known.other.title.split(' at ')[0];
      text = text.replace(/\{name2\}/g, known.other.first).replace(/\{job2\}/g, job2);
    }
    text = text.replace(/\{spot\}/g, () => spotName(this.lots, this.rand)).replace(/\{cash\}/g, `$${cash}`);
    return { text, effect, cash };
  }

  /**
   * A line for `cue` that fits them (and `rel`), not said yet in this conversation (repeats once they're all
   * used), the ones the player heard lately elsewhere much less likely.
   */
  private pick(cue: TalkCue, hour: number, rel?: TalkRel): TalkLine | null {
    const lines = this.bank[cue];
    const c = TALK_CUES.indexOf(cue);
    const ok = (l: TalkLine) => fits(l, this.who, hour) && !(rel && l.rel && l.rel !== rel) && !(cue === 'about' && rel && !l.rel);
    for (const fresh of [true, false]) {
      let pool = 0;
      for (let i = 0; i < lines.length; i++) if (ok(lines[i]) && !(fresh && this.said.has(`${cue}${i}`))) pool++;
      let pick = -1;
      let total = 0;
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (!ok(l) || (fresh && this.said.has(`${cue}${i}`))) continue;
        const w = (l.temper ? 3 : 1) * this.heard.freshness(c, i, pool);
        total += w;
        if (this.rand() * total < w) pick = i;
      }
      if (pick >= 0) {
        this.said.add(`${cue}${pick}`);
        this.heard.heard(c, pick);
        return lines[pick];
      }
    }
    return null;
  }
}
