import { describe, expect, it } from 'vitest';
import { fits } from '../src/game/barks';
import { buildIslanders, islandPlaces } from '../src/game/islanders';
import { Conversation, TIP, acquaintance, threatOutcome, visitCue } from '../src/game/talk';
import { TALK_LINES } from '../src/game/talkLines';
import { TALK_CUES } from '../src/game/talkTypes';
import { generateLowKey } from '../src/world/lowKey';

const island = generateLowKey(1337);
const people = buildIslanders(island);
let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const talk = (p = people[0]) => new Conversation(TALK_LINES, people, islandPlaces(island), p, rand);

describe('talk', () => {
  it('has lines for everyone, for every cue, at every hour', () => {
    const kinds = new Map<string, (typeof people)[number]>();
    for (const p of people) kinds.set(`${p.temper}/${p.role}/${p.job >= 0}`, p);
    for (const p of kinds.values())
      for (const cue of TALK_CUES) {
        if (cue === 'work' && p.job < 0) continue;
        if (cue === 'idle' && p.job >= 0) continue;
        for (let h = 0; h < 24; h += 1.5) expect(TALK_LINES[cue].some((l) => fits(l, p, h)), `${cue} ${p.temper} ${p.role} ${h}`).toBe(true);
      }
    for (const rel of ['family', 'coworker', 'neighbor'] as const) expect(TALK_LINES.about.some((l) => l.rel === rel && !l.temper && !l.role)).toBe(true);
  });

  it('uses only fill-ins it knows, {place} only for workers', () => {
    for (const cue of TALK_CUES)
      for (const l of TALK_LINES[cue]) {
        for (const m of l.text.matchAll(/\{(\w+)\}/g)) expect(['first', 'job', 'place', 'time', 'spot', 'name2', 'job2', 'cash']).toContain(m[1]);
        if (l.text.includes('{place}')) expect(l.worker, l.text).toBe(true);
        expect(l.text.length, l.text).toBeLessThanOrEqual(120);
      }
  });

  it('fills every answer in, and never says the same line twice running', () => {
    for (const p of people.slice(0, 60)) {
      const c = talk(p);
      const seen: string[] = [c.open(14).text];
      for (const choice of ['chat', 'island', 'about', 'work', 'chat', 'island', 'about'] as const) {
        const t = c.choose(choice, 14, 100);
        expect(t.text).not.toMatch(/[{}]/);
        expect(t.text.length).toBeGreaterThan(2);
        expect(seen).not.toContain(t.text);
        seen.push(t.text);
      }
    }
  });

  it('knows people from the roster: family under the same roof, coworkers, neighbours', () => {
    const p = people.find((q) => people.some((r) => r.id !== q.id && r.home === q.home && r.last === q.last))!;
    const rels = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const k = acquaintance(people, islandPlaces(island), p, rand)!;
      expect(k.other.id).not.toBe(p.id);
      if (k.rel === 'family') expect(k.other.home).toBe(p.home);
      if (k.rel === 'coworker') expect(k.other.job).toBe(p.job);
      rels.add(k.rel);
    }
    expect(rels.has('family')).toBe(true);
    expect(rels.has('neighbor')).toBe(true);
  });

  it('takes a tip only when the player can pay', () => {
    expect(talk().choose('tip', 12, TIP - 1)).toMatchObject({ effect: 'none', cash: 0 });
    expect(talk().choose('tip', 12, TIP)).toMatchObject({ effect: 'tipped', cash: TIP });
  });

  it('ends on a threat: cash handed over, a fight or a run, by temper', () => {
    const nervous = people.find((p) => p.temper === 'nervous')!;
    const grumpy = people.find((p) => p.temper === 'grumpy')!;
    const count = (p: typeof nervous) => {
      const n = { comply: 0, refuse: 0, flee: 0 };
      for (let i = 0; i < 400; i++) n[threatOutcome(p, rand)]++;
      return n;
    };
    expect(count(nervous).comply).toBeGreaterThan(250);
    expect(count(nervous).refuse).toBe(0);
    expect(count(grumpy).refuse).toBeGreaterThan(180);
    for (let i = 0; i < 30; i++) {
      const c = talk(people[i]);
      const t = c.choose('threaten', 12, 0);
      expect(['robbed', 'fight', 'flee']).toContain(t.effect);
      if (t.effect === 'robbed') expect(t.cash).toBeGreaterThan(0);
      expect(t.text).not.toMatch(/[{}]/);
      expect(c.ended).toBe(true);
      expect(c.choose('chat', 12, 0).effect).toBe('end');
    }
  });

  it('says goodbye', () => {
    const c = talk();
    expect(c.choose('bye', 12, 0).effect).toBe('end');
    expect(c.ended).toBe(true);
  });

  it('a fan opens with a gift when allowed, fond otherwise', () => {
    const fan = { mood: 'fan' as const, flags: 1 };
    const p = people[3];
    const gift = new Conversation(TALK_LINES, people, islandPlaces(island), p, rand, fan).open(14, true);
    expect(gift.effect).toBe('gift');
    expect(gift.cash).toBeGreaterThanOrEqual(10);
    expect(gift.text).toContain(`$${gift.cash}`);
    expect(new Conversation(TALK_LINES, people, islandPlaces(island), p, rand, fan).open(14, false).effect).toBe('none');
    expect(new Conversation(TALK_LINES, people, islandPlaces(island), p, rand, { mood: 'warm', flags: 1 }).open(14, true).effect).toBe('none');
  });

  it('a patient visited: cold to the one who put them there, glad otherwise, nothing if hostile', () => {
    expect(visitCue({ mood: 'neutral', flags: 0 })).toBe('visit');
    expect(visitCue({ mood: 'neutral', flags: 32 })).toBe('visitGrudge');
    expect(visitCue({ mood: 'fan', flags: 32 })).toBe('visit');
    expect(visitCue({ mood: 'hostile', flags: 32 })).toBe('refuseTalk');
    const c = new Conversation(TALK_LINES, people, islandPlaces(island), people[5], rand, { mood: 'cold', flags: 32 });
    const t = c.openVisit(15);
    expect(t.text.length).toBeGreaterThan(5);
    expect(c.ended).toBe(false);
  });
});
