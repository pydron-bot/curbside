import { describe, expect, it } from 'vitest';
import { BARK_CUES } from '../src/game/barkTypes';
import { Barks, fits } from '../src/game/barks';
import { buildIslanders } from '../src/game/islanders';
import { RIDGE_BARK_LINES, RIDGE_TALK_LINES, SEASIDE } from '../src/game/ridgeLines';
import { TALK_CUES } from '../src/game/talkTypes';
import { islandFromMap } from '../src/world/mapIsland';
import { shippedMap } from '../src/world/shippedMaps';

const people = buildIslanders(islandFromMap(shippedMap('northridge')!));
const kinds = new Map<string, (typeof people)[number]>();
for (const p of people) kinds.set(`${p.temper}/${p.role}/${p.job >= 0}`, p);
const AMERICAN = /\b(vacation|neighbor\w*|favorite|mom|sidewalks?|crosswalks?|buddy|curbs?|color)\b/i;

describe('Northridge’s words', () => {
  it('give everyone something to say, in town and out, to every cue at every hour, and no beach talk', () => {
    for (const cue of BARK_CUES) {
      for (const l of RIDGE_BARK_LINES[cue]) {
        expect(l.text.length, l.text).toBeLessThanOrEqual(70);
        expect(l.text, cue).not.toMatch(AMERICAN);
        for (const m of l.text.matchAll(/\{(\w+)\}/g)) expect(['first', 'job', 'place', 'time']).toContain(m[1]);
      }
      for (const p of kinds.values())
        for (let h = 0; h < 24; h += 1.5) expect(RIDGE_BARK_LINES[cue].some((l) => !l.country && fits(l, p, h)), `${cue} ${p.temper} ${p.role} ${h}`).toBe(true);
    }
    // Only the borrowed lines are filtered: the valley's own may name the coast.
    expect(RIDGE_BARK_LINES.hello.filter((l) => SEASIDE.test(l.text)).length).toBeLessThanOrEqual(2);
  });

  it('answer every talk cue, with no American spellings', () => {
    for (const p of kinds.values())
      for (const cue of TALK_CUES) {
        if (cue === 'work' && p.job < 0) continue;
        if (cue === 'idle' && p.job >= 0) continue;
        for (let h = 0; h < 24; h += 1.5) expect(RIDGE_TALK_LINES[cue].some((l) => fits(l, p, h)), `${cue} ${p.temper} ${p.role} ${h}`).toBe(true);
        for (const l of RIDGE_TALK_LINES[cue]) expect(l.text).not.toMatch(AMERICAN);
      }
    expect(RIDGE_TALK_LINES.island.length).toBeGreaterThanOrEqual(25);
  });

  it('says country lines out of town only, and talks in the country instead of falling silent', () => {
    let seed = 3;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const said = (out: boolean) => {
      const barks = new Barks(RIDGE_BARK_LINES, people, rand);
      barks.country = () => out;
      const texts = new Set<string>();
      for (let i = 0; i < 400; i++) {
        barks.step(30);
        const b = barks.say(i % people.length, 'smalltalk', 14, true, 0, 0);
        if (b) texts.add(b.text);
      }
      return texts;
    };
    const country = new Set(RIDGE_BARK_LINES.smalltalk.filter((l) => l.country).map((l) => l.text));
    const inTown = said(false);
    const outside = said(true);
    expect([...inTown].some((t) => country.has(t))).toBe(false);
    expect([...outside].some((t) => country.has(t))).toBe(true);
  });
});
