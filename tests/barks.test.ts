import { describe, expect, it } from 'vitest';
import { BARK_LINES } from '../src/game/barkLines';
import { BARK_CUES } from '../src/game/barkTypes';
import { BARK_GAP, Barks, MAX_BUBBLES, PERSON_GAP, fillLine, fits } from '../src/game/barks';
import { TEMPERS, buildIslanders } from '../src/game/islanders';
import { generateLowKey } from '../src/world/lowKey';

const people = buildIslanders(generateLowKey(1337));
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

describe('barks', () => {
  it('has lines for every cue, short enough for a bubble, with only known fill-ins', () => {
    for (const cue of BARK_CUES) {
      expect(BARK_LINES[cue].length, cue).toBeGreaterThanOrEqual(10);
      for (const l of BARK_LINES[cue]) {
        expect(l.text.length, l.text).toBeLessThanOrEqual(70);
        for (const m of l.text.matchAll(/\{(\w+)\}/g)) expect(['first', 'job', 'place', 'time']).toContain(m[1]);
        if (l.text.includes('{place}')) expect(l.worker, l.text).toBe(true);
      }
    }
  });

  it('gives everyone something to say to every cue at every hour', () => {
    // One of each kind of speaker: every temper, local and tourist, with and without a job.
    const kinds = new Map<string, (typeof people)[number]>();
    for (const p of people) kinds.set(`${p.temper}/${p.role}/${p.job >= 0}`, p);
    expect(kinds.size).toBeGreaterThanOrEqual(TEMPERS.length * 2);
    for (const p of kinds.values())
      for (const cue of BARK_CUES)
        for (let h = 0; h < 24; h += 1.5) expect(BARK_LINES[cue].some((l) => fits(l, p, h)), `${cue} ${p.temper} ${p.role} ${h}`).toBe(true);
  });

  it('fills in the speaker', () => {
    const p = people.find((q) => q.title.includes(' at '))!;
    const [job, place] = p.title.split(' at ');
    expect(fillLine('{first}, {job} at {place}, this {time}', p, 9)).toBe(`${p.first}, ${job} at ${place}, this morning`);
  });

  it('keeps to the limits: bubbles at once, the gaps, no line twice running', () => {
    const barks = new Barks(BARK_LINES, people, rand);
    expect(barks.say(0, 'hello', 12)).not.toBeNull();
    // Too soon after anyone, unless urgent.
    expect(barks.say(1, 'smalltalk', 12)).toBeNull();
    expect(barks.say(1, 'gunfire', 12, true)).not.toBeNull();
    barks.step(BARK_GAP + 0.01);
    expect(barks.say(2, 'hello', 12)).not.toBeNull();
    barks.step(BARK_GAP + 0.01);
    expect(barks.bubbles.length).toBe(MAX_BUBBLES);
    expect(barks.say(3, 'hello', 12)).toBeNull();
    // The same person waits PERSON_GAP; the bubbles have gone by then.
    barks.step(PERSON_GAP);
    expect(barks.bubbles.length).toBe(0);
    let last = '';
    for (let i = 0; i < 30; i++) {
      const b = barks.say(0, 'speeding', 12, true)!;
      expect(b).not.toBeNull();
      expect(b.text).not.toBe(last);
      last = b.text;
      barks.step(PERSON_GAP);
    }
  });

  it('doesn’t echo one line round the crowd: several people in a row say different things', () => {
    const barks = new Barks(BARK_LINES, people, rand);
    const said: string[] = [];
    for (let i = 0; i < 6; i++) {
      const b = barks.say(i, 'hello', 13, true)!;
      said.push(b.text.replace(people[i].first, '{first}'));
      barks.step(PERSON_GAP);
    }
    expect(new Set(said).size).toBe(said.length);
  });

  it('hushes someone knocked down mid-line', () => {
    const barks = new Barks(BARK_LINES, people, rand);
    barks.say(5, 'hello', 12);
    barks.hush(5);
    expect(barks.bubbles.length).toBe(0);
  });
});
