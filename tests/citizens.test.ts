import { describe, expect, it } from 'vitest';
import { BARK_CUES } from '../src/game/barkTypes';
import { Barks, fits } from '../src/game/barks';
import { CITY_BARK_LINES } from '../src/game/cityBarkLines';
import { CITY_TALK_LINES } from '../src/game/cityTalkLines';
import { CITY_GUESTS, CITY_HOUSEHOLDS, buildCitizens } from '../src/game/citizens';
import { IslanderRoster, fullName, whereAt } from '../src/game/islanders';
import { Conversation, TALK_CHOICES, acquaintance } from '../src/game/talk';
import { TALK_CUES } from '../src/game/talkTypes';
import { planBuildings } from '../src/world/buildingPlans';
import { generateCity } from '../src/world/city';

const city = generateCity(1337);
const plans = planBuildings(city);
const town = buildCitizens(city, plans);
const { people, places } = town;
let seed = 5;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

describe('the city’s people', () => {
  it('is about 3,000 people, the same every time', () => {
    expect(people.length).toBeGreaterThan(2500);
    expect(people.length).toBeLessThan(3500);
    const again = buildCitizens(city, plans);
    expect(again.people.map(fullName)).toEqual(people.map(fullName));
    expect(again.people.map((p) => p.title)).toEqual(people.map((p) => p.title));
    const guests = people.filter((p) => p.role === 'tourist').length;
    expect(guests).toBeGreaterThan(CITY_GUESTS * 0.7);
    expect(guests).toBeLessThan(CITY_GUESTS * 1.3);
    expect(new Set(people.filter((p) => p.role === 'local').map((p) => p.home)).size).toBeGreaterThan(CITY_HOUSEHOLDS * 0.9);
  });

  it('gives everyone a unique name, a home and (for most locals) a job in a real place', () => {
    expect(new Set(people.map(fullName)).size).toBe(people.length);
    for (const p of people) {
      expect(places[p.home], fullName(p)).toBeDefined();
      if (p.job >= 0) {
        expect(places[p.job]).toBeDefined();
        expect(p.title).toContain(' at ');
      } else expect(p.title).not.toContain(' at ');
      if (p.role === 'tourist') expect(p.job).toBe(-1);
    }
    const locals = people.filter((p) => p.role === 'local');
    const working = locals.filter((p) => p.job >= 0).length / locals.length;
    expect(working).toBeGreaterThan(0.5);
    expect(working).toBeLessThan(0.7);
  });

  it('staffs the police and fire stations and the hospital, and names the shops once each', () => {
    for (const name of ['the police station', 'the fire station', 'the hospital']) expect(people.filter((p) => p.title.endsWith(` at ${name}`)).length, name).toBeGreaterThanOrEqual(9);
    expect(people.some((p) => p.title.endsWith("at the Pay 'n' Spray"))).toBe(true);
    const spots = places.map((p) => p.spot).filter((s): s is string => !!s);
    expect(spots.length).toBeGreaterThan(200);
    expect(new Set(spots).size).toBe(spots.length);
    // Every named workplace has someone working there.
    places.forEach((pl, i) => {
      if (pl.spot) expect(people.some((p) => p.job === i), pl.spot).toBe(true);
    });
  });

  it('puts a steady few out on the street, more by day than at 4 am, and picks them near where they live or work', () => {
    const roster = new IslanderRoster(people, places);
    const night = roster.countOut(4);
    const day = roster.countOut(15);
    expect(day).toBeGreaterThan(night * 3);
    const id = roster.pickOut(15, 0, 0, 0, rand);
    expect(id).toBeGreaterThanOrEqual(0);
    expect(whereAt(people[id], 15, 0)).toBe('out');
  });
});

describe('the city’s lines', () => {
  // One of each kind of speaker: every temper, local and tourist, with and without a job.
  const kinds = new Map<string, (typeof people)[number]>();
  for (const p of people) kinds.set(`${p.temper}/${p.role}/${p.job >= 0}`, p);

  it('has a bark for everyone, for every cue, at every hour, short enough for a bubble', () => {
    expect(kinds.size).toBeGreaterThanOrEqual(15);
    for (const cue of BARK_CUES) {
      expect(CITY_BARK_LINES[cue].length, cue).toBeGreaterThanOrEqual(10);
      for (const l of CITY_BARK_LINES[cue]) {
        expect(l.text.length, l.text).toBeLessThanOrEqual(70);
        for (const m of l.text.matchAll(/\{(\w+)\}/g)) expect(['first', 'job', 'place', 'time']).toContain(m[1]);
        if (l.text.includes('{place}')) expect(l.worker, l.text).toBe(true);
      }
      for (const p of kinds.values()) for (let h = 0; h < 24; h += 1.5) expect(CITY_BARK_LINES[cue].some((l) => fits(l, p, h)), `${cue} ${p.temper} ${p.role} ${h}`).toBe(true);
    }
    const barks = new Barks(CITY_BARK_LINES, people, rand);
    const b = barks.say(people.findIndex((p) => p.job >= 0), 'hello', 9);
    expect(b?.text).not.toMatch(/[{}]/);
  });

  it('has an answer for everyone, for every cue, at every hour', () => {
    for (const p of kinds.values())
      for (const cue of TALK_CUES) {
        if ((cue === 'work' && p.job < 0) || (cue === 'idle' && p.job >= 0)) continue;
        for (let h = 0; h < 24; h += 1.5) expect(CITY_TALK_LINES[cue].some((l) => fits(l, p, h)), `${cue} ${p.temper} ${p.role} ${h}`).toBe(true);
      }
    for (const cue of TALK_CUES)
      for (const l of CITY_TALK_LINES[cue]) {
        for (const m of l.text.matchAll(/\{(\w+)\}/g)) expect(['first', 'job', 'place', 'time', 'spot', 'name2', 'job2', 'cash']).toContain(m[1]);
        if (l.text.includes('{place}')) expect(l.worker, l.text).toBe(true);
        expect(l.text.length, l.text).toBeLessThanOrEqual(120);
      }
    for (const rel of ['family', 'coworker', 'neighbor'] as const) expect(CITY_TALK_LINES.about.some((l) => l.rel === rel && !l.temper && !l.role)).toBe(true);
  });

  it('fills every answer in, with real people and places', () => {
    for (const p of [...kinds.values()]) {
      for (const { id } of TALK_CHOICES) {
        if (id === 'threaten' || id === 'bye') continue;
        const c = new Conversation(CITY_TALK_LINES, people, places, p, rand);
        expect(c.open(13).text).not.toMatch(/[{}]/);
        const t = c.choose(id, 13, 100);
        expect(t.text, `${id} ${p.temper}`).not.toMatch(/[{}]/);
        expect(t.text.length).toBeGreaterThan(2);
      }
    }
  });

  it('knows family under the same roof, coworkers and the neighbours in the same block', () => {
    const rels = new Set<string>();
    for (let i = 0; i < 300; i += 7) {
      const p = people[i];
      const k = acquaintance(people, places, p, rand);
      if (!k) continue;
      rels.add(k.rel);
      if (k.rel === 'family') expect(k.other.home).toBe(p.home);
      if (k.rel === 'coworker') expect(k.other.job).toBe(p.job);
      if (k.rel === 'neighbor') expect(k.other.home).not.toBe(p.home);
    }
    expect([...rels].sort()).toEqual(['coworker', 'family', 'neighbor']);
  });
});
