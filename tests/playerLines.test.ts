import { theCity } from './cityWorld';
import { lowKeyIsland } from '../src/world/shippedMaps';
import { describe, expect, it } from 'vitest';
import { buildCitizens } from '../src/game/citizens';
import { CITY_TALK_LINES } from '../src/game/cityTalkLines';
import { F_ROBBED, F_TALKED } from '../src/game/islanderMemory';
import { buildIslanders, islandPlaces, type Islander } from '../src/game/islanders';
import { LineMemory } from '../src/game/lineMemory';
import { NEWS_LINES } from '../src/game/newsLines';
import { CITY_PROMPTS, KEY_PROMPTS, PLAYER_LINES, RIDGE_PROMPTS, type PromptBank } from '../src/game/playerLines';
import { Conversation, TALK_CHOICES, promptFits, promptTags, type Remembered, type TalkChoice } from '../src/game/talk';
import { TALK_LINES } from '../src/game/talkLines';
import { TownNews } from '../src/game/townNews';
import { planBuildings } from '../src/world/buildingPlans';

const island = lowKeyIsland();
const keyPeople = buildIslanders(island);
const keyPlaces = islandPlaces(island);
const city = theCity();
const town = buildCitizens(city, planBuildings(city));
const rng = (s: number) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

const MAPS: Array<[string, PromptBank, readonly Islander[]]> = [
  ['Low Key', KEY_PROMPTS, keyPeople],
  ['the City', CITY_PROMPTS, town.people],
  ['Northridge', RIDGE_PROMPTS, keyPeople],
];

/** A button holds about this many characters before it wraps to a third line. */
const BUTTON = 32;

describe('the player’s words', () => {
  it('fit on a button, filled in for anyone, with straight apostrophes and known fill-ins', () => {
    for (const [name, bank, people] of MAPS) {
      for (const p of people) {
        for (const c of TALK_CHOICES) {
          for (const l of bank[c.id]) {
            const text = l.text.replace('{first}', p.first).replace('{place}', p.title.split(' at ')[1] ?? 'work').replace('{tip}', '$20');
            if (l.text.includes('{place}') && !l.worker) throw new Error(`${l.text}: {place} needs worker`);
            expect(text.length, `${name}: ${text}`).toBeLessThanOrEqual(BUTTON);
          }
        }
      }
    }
    for (const c of TALK_CHOICES) {
      for (const l of PLAYER_LINES[c.id]) {
        expect(l.text).not.toMatch(/[’‘]/);
        for (const m of l.text.matchAll(/\{(\w+)\}/g)) expect(['first', 'place', 'time', 'tip']).toContain(m[1]);
        // What a tip costs is always on the button.
        if (c.id === 'tip') expect(l.text).toContain('{tip}');
        else expect(l.text).not.toContain('{tip}');
      }
    }
  });

  it('give every choice plenty of ways to say it to anyone, any time, on both maps', () => {
    for (const [name, bank, people] of MAPS) {
      const kinds = new Map<string, Islander>();
      for (const p of people) kinds.set(`${p.role}/${p.job >= 0}`, p);
      for (const c of TALK_CHOICES) {
        const plain = bank[c.id].filter((l) => !l.after && !l.when && !l.hours && !l.role && l.worker === undefined);
        expect(plain.length, `${name} ${c.id}`).toBeGreaterThanOrEqual(c.id === 'about' || c.id === 'work' ? 3 : 4);
        for (const p of kinds.values()) {
          for (let h = 0; h < 24; h += 2) {
            const fit = bank[c.id].filter((l) => !l.after && promptFits(l, p, h, new Set(['new'])));
            expect(fit.length, `${name} ${c.id} ${p.role} ${p.job} ${h}h`).toBeGreaterThanOrEqual(5);
          }
        }
        // What can be asked twice has a follow-up for anyone.
        if (c.id !== 'threaten' && c.id !== 'bye') for (const p of kinds.values()) expect(bank[c.id].filter((l) => l.after && promptFits(l, p, 12, new Set())).length, `${name} ${c.id}`).toBeGreaterThanOrEqual(2);
      }
    }
    // Each map's own words stay on it.
    expect(KEY_PROMPTS.island.some((l) => l.map === 'city')).toBe(false);
    expect(CITY_PROMPTS.island.some((l) => l.map === 'key')).toBe(false);
    expect(RIDGE_PROMPTS.island.some((l) => l.map && l.map !== 'ridge')).toBe(false);
  });

  it('read how they greeted the player', () => {
    expect([...promptTags({ mood: 'neutral', flags: 0 }, false)]).toEqual(['new']);
    expect([...promptTags({ mood: 'neutral', flags: F_TALKED }, false)]).toEqual(['again']);
    expect([...promptTags({ mood: 'fan', flags: F_TALKED }, false)]).toEqual(['fond']);
    expect([...promptTags({ mood: 'cold', flags: F_ROBBED }, false)].sort()).toEqual(['grudge', 'robbed']);
    expect([...promptTags({ mood: 'neutral', flags: 0 }, true)]).toEqual(['visit']);
    expect([...promptTags({ mood: 'warm', flags: 0 }, true)].sort()).toEqual(['fond', 'visit']);
  });

  it('change from one conversation to the next, and never ask the same thing twice running', () => {
    const shared = { heard: new LineMemory() };
    const rand = rng(11);
    const p = keyPeople.find((q) => q.job >= 0)!;
    const seen = new Map<TalkChoice, Set<string>>();
    for (let k = 0; k < 12; k++) {
      const c = new Conversation(TALK_LINES, keyPeople, keyPlaces, p, rand, { mood: 'neutral', flags: F_TALKED }, shared);
      c.open(12);
      for (const t of TALK_CHOICES) {
        if (!seen.has(t.id)) seen.set(t.id, new Set());
        seen.get(t.id)!.add(c.labels[t.id]);
      }
    }
    for (const t of TALK_CHOICES) expect(seen.get(t.id)!.size, t.id).toBeGreaterThanOrEqual(6);
  });

  it('say what the player said, and move on to a follow-up when asked again', () => {
    const p = keyPeople.find((q) => q.job >= 0)!;
    const c = new Conversation(TALK_LINES, keyPeople, keyPlaces, p, rng(5), undefined, { heard: new LineMemory() });
    c.open(10);
    const before = c.labels.about;
    const turn = c.choose('about', 10, 100);
    expect(turn.said).toBe(before);
    expect(KEY_PROMPTS.about.find((l) => l.text === c.labels.about)?.after).toBe(true);
    const next = c.labels.about;
    expect(c.choose('about', 10, 100).said).toBe(next);
    expect(c.labels.about).not.toBe(next);
    // The tip says what it costs; a second one is "another".
    expect(c.labels.tip).toContain('$20');
    c.choose('tip', 10, 100);
    expect(KEY_PROMPTS.tip.find((l) => l.text.replace('{tip}', '$20') === c.labels.tip)?.after).toBe(true);
  });

  it('suit the listener: no job talk to the jobless, grudges answered as grudges', () => {
    const idle = keyPeople.find((q) => q.job < 0 && q.role === 'local')!;
    for (let s = 1; s < 40; s++) {
      const c = new Conversation(TALK_LINES, keyPeople, keyPlaces, idle, rng(s), undefined, {});
      c.open(12);
      expect(KEY_PROMPTS.work.find((l) => l.text === c.labels.work)?.worker).not.toBe(true);
    }
    let grudges = 0;
    for (let s = 1; s < 60; s++) {
      const r: Remembered = { mood: 'cold', flags: F_ROBBED | F_TALKED };
      const c = new Conversation(TALK_LINES, keyPeople, keyPlaces, idle, rng(s), r, {});
      c.open(12);
      const line = KEY_PROMPTS.chat.find((l) => l.text === c.labels.chat)!;
      if (line.when !== 'grudge') continue;
      grudges++;
      const answer = c.choose('chat', 12, 0).text;
      expect(TALK_LINES.greetGrudge.some((l) => answer === l.text.replace('{first}', idle.first) || l.text.includes('{'))).toBe(true);
    }
    expect(grudges).toBeGreaterThan(5);
  });

  it('ask for the news when there is some, and get it', () => {
    const p = keyPeople[3];
    let asked = 0;
    for (let s = 1; s < 80; s++) {
      const news = new TownNews(NEWS_LINES, () => 'THE STRIP');
      news.note('shark', 0, 0);
      const c = new Conversation(TALK_LINES, keyPeople, keyPlaces, p, rng(s), undefined, { news });
      c.open(12);
      const choice = (['chat', 'island'] as const).find((id) => KEY_PROMPTS[id].find((l) => l.text === c.labels[id])?.when === 'news');
      if (!choice) continue;
      asked++;
      c.choose(choice, 12, 0);
      expect(news.items[0].told).toBe(1);
      // Told: nobody's still asking for it.
      for (const id of ['chat', 'island'] as const) expect(KEY_PROMPTS[id].find((l) => l.text === c.labels[id])?.when).not.toBe('news');
    }
    expect(asked).toBeGreaterThan(15);
    // No news, no asking.
    const c = new Conversation(CITY_TALK_LINES, town.people, town.places, town.people[0], rng(2), undefined, { prompts: CITY_PROMPTS, news: new TownNews(NEWS_LINES, () => 'X') });
    c.open(12);
    for (const id of ['chat', 'island'] as const) expect(CITY_PROMPTS[id].find((l) => l.text === c.labels[id])?.when).not.toBe('news');
  });
});
