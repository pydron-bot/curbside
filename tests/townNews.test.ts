import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/events';
import { Barks, NEWS_BUBBLE, fits } from '../src/game/barks';
import { BARK_LINES } from '../src/game/barkLines';
import { CITY_BARK_LINES } from '../src/game/cityBarkLines';
import { CITY_TALK_LINES } from '../src/game/cityTalkLines';
import { buildIslanders, islandPlaces } from '../src/game/islanders';
import { LineMemory } from '../src/game/lineMemory';
import { NEWS_LINES } from '../src/game/newsLines';
import { Conversation } from '../src/game/talk';
import { TALK_LINES } from '../src/game/talkLines';
import { NEWS_KINDS, SHELF, TOLD_OUT, TownNews, areaName, watchNews, whenSaid } from '../src/game/townNews';
import { generateLowKey } from '../src/world/lowKey';

const island = generateLowKey(1337);
const people = buildIslanders(island);
const places = islandPlaces(island);
const rng = (s: number) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
const areaAt = (x: number) => (x < 0 ? 'THE STRIP' : 'LIGHTHOUSE POINT');

describe('the heard-line memory', () => {
  it('keeps a line just heard out of the way until most of the rest have been', () => {
    const m = new LineMemory();
    expect(m.freshness(3, 0, 10)).toBe(1);
    m.heard(3, 0);
    expect(m.freshness(3, 0, 10)).toBeLessThan(0.05);
    for (let i = 1; i < 6; i++) m.heard(3, i);
    expect(m.freshness(3, 0, 10)).toBeGreaterThan(0.2);
    expect(m.freshness(3, 0, 10)).toBeLessThan(0.5);
    for (let i = 6; i < 11; i++) m.heard(3, i);
    expect(m.freshness(3, 0, 10)).toBe(1);
    // Other cues keep their own count.
    m.heard(4, 0);
    expect(m.age(3, 10)).toBe(0);
  });
});

describe('the town news', () => {
  it('has lines for every kind of story, for everyone, with only known fill-ins', () => {
    const kinds = new Map<string, (typeof people)[number]>();
    for (const p of people) kinds.set(`${p.temper}/${p.role}/${p.job >= 0}`, p);
    for (const kind of NEWS_KINDS) {
      expect(NEWS_LINES[kind].length, kind).toBeGreaterThanOrEqual(8);
      // A story is told TOLD_OUT times at most: anyone has that many ways to tell it.
      expect(NEWS_LINES[kind].filter((l) => !l.temper && !l.role).length, kind).toBeGreaterThanOrEqual(TOLD_OUT);
      for (const l of NEWS_LINES[kind]) {
        expect(l.text).toContain('{area}');
        expect(l.text).not.toMatch(/^\{when\}|\. \{when\}/);
        for (const m of l.text.matchAll(/\{(\w+)\}/g)) expect(['area', 'when', 'first', 'job', 'time']).toContain(m[1]);
        expect(l.text.length, l.text).toBeLessThanOrEqual(100);
      }
      for (const p of kinds.values()) for (let h = 0; h < 24; h += 3) expect(NEWS_LINES[kind].some((l) => fits(l, p, h))).toBe(true);
    }
  });

  it('names places and times the way people say them', () => {
    expect(areaName('THE STRIP')).toBe('the Strip');
    expect(areaName('LIGHTHOUSE POINT')).toBe('Lighthouse Point');
    expect(whenSaid(10)).toBe('just now');
    expect(whenSaid(1000)).toBe('earlier today');
  });

  it('hears of things from the events, one story per gunfight, and lets them go stale', () => {
    const bus = new EventBus();
    const news = new TownNews(NEWS_LINES, areaAt);
    let live = true;
    watchNews(bus, news, () => ({ x: 5, z: 0 }), () => live);
    for (let i = 0; i < 20; i++) bus.emit({ type: 'shot', x: -10, z: 0, dirX: 1, dirZ: 0, weapon: null, byPlayer: true });
    bus.emit({ type: 'busted', fine: 100 });
    bus.emit({ type: 'wanted', level: 1, prev: 0, reason: 'assault' } as never);
    live = false;
    bus.emit({ type: 'carjack', x: 0, z: 0 });
    expect(news.items.map((i) => `${i.kind} ${i.area}`)).toEqual(['shooting the Strip', 'busted Lighthouse Point']);
    const rand = rng(3);
    const told = news.tell(people[0], 14, rand)!;
    expect(told.text).not.toMatch(/[{}]/);
    expect(told.text).toMatch(/the Strip|Lighthouse Point/);
    news.step(SHELF + 1);
    expect(news.tell(people[0], 14, rand)).toBeNull();
  });

  it('comes up in small talk now and then, short enough for a bubble', () => {
    const news = new TownNews(NEWS_LINES, areaAt);
    news.note('shark', 10, 0);
    const barks = new Barks(BARK_LINES, people, rng(5));
    barks.news = news;
    let gossip = 0;
    for (let i = 0; i < 60; i++) {
      const b = barks.say(i, 'smalltalk', 14, true)!;
      expect(b.text.length).toBeLessThanOrEqual(NEWS_BUBBLE);
      if (b.text.includes('Lighthouse Point')) gossip++;
      barks.step(PERSON_GAP_PLUS);
    }
    // Now and then, not every time; and once enough people have told it, it's old news.
    expect(gossip).toBeGreaterThan(4);
    expect(gossip).toBeLessThanOrEqual(TOLD_OUT);
  });

  it('comes up in conversation, a story once per conversation', () => {
    const news = new TownNews(NEWS_LINES, areaAt);
    news.note('blast', -10, 0);
    const shared = { heard: new LineMemory(), news };
    const rand = rng(9);
    let gossip = 0;
    for (const p of people.slice(0, 40)) {
      const c = new Conversation(TALK_LINES, people, places, p, rand, undefined, shared);
      c.open(14);
      let told = 0;
      for (const choice of ['chat', 'island', 'chat', 'island'] as const) if (c.choose(choice, 14, 100).text.includes('the Strip')) told++;
      expect(told).toBeLessThanOrEqual(1);
      gossip += told;
    }
    expect(gossip).toBeGreaterThan(4);
    expect(gossip).toBeLessThanOrEqual(TOLD_OUT);
  });
});

describe('not repeating', () => {
  it('gives every kind of speaker a good few lines for what they say most, on both maps, at every hour', () => {
    const kinds = new Map<string, (typeof people)[number]>();
    for (const p of people) kinds.set(`${p.temper}/${p.role}/${p.job >= 0}`, p);
    const least = (lines: readonly { text: string }[], skip?: (p: (typeof people)[number]) => boolean) => {
      let min = Infinity;
      for (const p of kinds.values()) if (!skip?.(p)) for (let h = 0; h < 24; h++) min = Math.min(min, lines.filter((l) => fits(l as never, p, h)).length);
      return min;
    };
    for (const bank of [BARK_LINES, CITY_BARK_LINES]) {
      for (const cue of ['hello', 'smalltalk'] as const) expect(least(bank[cue]), cue).toBeGreaterThanOrEqual(12);
      for (const cue of ['rain', 'fond', 'grudge', 'wave', 'wanted', 'speeding'] as const) expect(least(bank[cue]), cue).toBeGreaterThanOrEqual(10);
    }
    for (const bank of [TALK_LINES, CITY_TALK_LINES]) {
      for (const cue of ['greet', 'chat', 'greetAgain', 'greetFond', 'bye'] as const) expect(least(bank[cue]), cue).toBeGreaterThanOrEqual(12);
      expect(least(bank.idle, (p) => p.job >= 0)).toBeGreaterThanOrEqual(11);
    }
  });

  it('asked how it’s going, ten people in a row give ten different answers', () => {
    const shared = { heard: new LineMemory() };
    const rand = rng(21);
    const answers: string[] = [];
    // Ten people of one temper: the narrowest pool.
    const same = people.filter((p) => p.temper === people[0].temper && p.role === people[0].role).slice(0, 10);
    for (const p of same) {
      const c = new Conversation(TALK_LINES, people, places, p, rand, undefined, shared);
      answers.push(c.choose('chat', 14, 100).text.replaceAll(p.first, '{first}'));
    }
    expect(new Set(answers).size).toBe(answers.length);
  });

  it('a street of hellos goes through most of the lines before one comes round again', () => {
    const barks = new Barks(BARK_LINES, people, rng(4));
    const said: string[] = [];
    const p0 = people[0];
    const same = people.filter((p) => p.temper === p0.temper && p.role === p0.role);
    for (let i = 0; i < 15; i++) {
      const p = same[i % same.length];
      said.push(barks.say(p.id, 'hello', 13, true)!.text.replaceAll(p.first, '{first}'));
      barks.step(PERSON_GAP_PLUS);
    }
    expect(new Set(said).size).toBeGreaterThanOrEqual(14);
  });
});

const PERSON_GAP_PLUS = 13;
