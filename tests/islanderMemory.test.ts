import { describe, expect, it } from 'vitest';
import { IslanderRoster, buildIslanders, islandPlaces } from '../src/game/islanders';
import { DELTA, EASE_PER_DAY, F_HEARD, F_ROBBED, F_TALKED, IslanderMemory, SPREAD, moodOf, rosterSignature } from '../src/game/islanderMemory';
import { Conversation, openingCue, threatOutcome } from '../src/game/talk';
import { TALK_LINES } from '../src/game/talkLines';
import { BARK_LINES } from '../src/game/barkLines';
import { fits } from '../src/game/barks';
import { loadSave } from '../src/game/progressSave';
import { generateLowKey } from '../src/world/lowKey';

const island = generateLowKey(1337);
const people = buildIslanders(island);
const fresh = () => {
  const roster = new IslanderRoster(people, islandPlaces(island));
  return { roster, memory: new IslanderMemory(roster) };
};
let seed = 5;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** Someone with family under the same roof. */
const withFamily = people.find((p) => people.some((q) => q.id !== p.id && q.home === p.home && q.last === p.last))!;

describe('islander memory', () => {
  it('remembers a mugging, and their family and coworkers hear of it', () => {
    const { memory } = fresh();
    memory.note(withFamily.id, DELTA.robbed, F_ROBBED, 12, true);
    expect(memory.attitudeOf(withFamily.id, 12)).toBe(DELTA.robbed);
    expect(memory.mood(withFamily.id, 12)).toBe('cold');
    expect(memory.circle[withFamily.id].length).toBeGreaterThan(0);
    for (const j of memory.circle[withFamily.id]) {
      expect(memory.attitudeOf(j, 12)).toBeCloseTo(DELTA.robbed * SPREAD);
      expect(memory.has(j, F_HEARD)).toBe(true);
    }
  });

  it('eases back toward nothing over the days, the flags kept', () => {
    const { roster, memory } = fresh();
    memory.note(3, -40, F_ROBBED, 12);
    roster.day = 2;
    expect(memory.attitudeOf(3, 12)).toBeCloseTo(-40 + 2 * EASE_PER_DAY);
    roster.day = 10;
    expect(memory.attitudeOf(3, 12)).toBe(0);
    expect(memory.has(3, F_ROBBED)).toBe(true);
  });

  it('counts a first conversation, then at most once a day', () => {
    const { roster, memory } = fresh();
    memory.talked(4, 10);
    memory.talked(4, 11);
    // The second chat the same day adds nothing (an hour's easing only).
    expect(memory.attitudeOf(4, 11)).toBeCloseTo(DELTA.talk - EASE_PER_DAY / 24);
    expect(memory.has(4, F_TALKED)).toBe(true);
    // A day on: eased away, and today's chat counts.
    roster.day = 1;
    memory.talked(4, 11);
    expect(memory.attitudeOf(4, 11)).toBeCloseTo(DELTA.talkAgain);
  });

  it('saves and loads, through the save sanitiser, and drops a save for another roster', () => {
    const a = fresh();
    a.memory.note(7, DELTA.tip, 2, 9);
    a.memory.note(withFamily.id, DELTA.robbed, F_ROBBED, 9, true);
    a.roster.admit(7, 9);
    a.roster.day = 3;
    const raw = JSON.stringify({ v: 1, town: a.memory.toSave() });
    const store = { getItem: () => raw, setItem: () => {}, removeItem: () => {} };
    const loaded = loadSave(store as never).town!;
    const b = fresh();
    expect(b.memory.load(loaded)).toBe(true);
    expect(b.roster.day).toBe(3);
    expect(b.memory.attitudeOf(7, 9)).toBeCloseTo(a.memory.attitudeOf(7, 9));
    expect(b.memory.has(withFamily.id, F_ROBBED)).toBe(true);
    expect(b.roster.dischargeAt[7]).toBeCloseTo(a.roster.dischargeAt[7], 1);
    expect(b.memory.load({ ...loaded, sig: 'other' })).toBe(false);
    expect(rosterSignature(people)).toBe(rosterSignature(buildIslanders(generateLowKey(1337))));
  });

  it('opens a conversation by what they remember', () => {
    expect(openingCue({ mood: 'neutral', flags: 0 })).toBe('greet');
    expect(openingCue({ mood: 'neutral', flags: F_TALKED })).toBe('greetAgain');
    expect(openingCue({ mood: 'warm', flags: F_TALKED })).toBe('greetFond');
    expect(openingCue({ mood: 'cold', flags: F_ROBBED })).toBe('greetGrudge');
    expect(openingCue({ mood: 'hostile', flags: F_ROBBED })).toBe('refuseTalk');
    expect(moodOf(-60)).toBe('hostile');
    expect(moodOf(60)).toBe('fan');
  });

  it('won’t talk when hostile: one line and it’s over', () => {
    const c = new Conversation(TALK_LINES, people, islandPlaces(island), people[0], rand, { mood: 'hostile', flags: F_ROBBED });
    const t = c.open(12);
    expect(t.effect).toBe('end');
    expect(t.text.length).toBeGreaterThan(2);
    expect(c.ended).toBe(true);
  });

  it('is slower to pay up a second time', () => {
    const p = people.find((q) => q.temper === 'nervous')!;
    let first = 0;
    let again = 0;
    for (let i = 0; i < 600; i++) {
      if (threatOutcome(p, rand) === 'comply') first++;
      if (threatOutcome(p, rand, true) === 'comply') again++;
    }
    expect(again).toBeLessThan(first * 0.6);
  });

  it('has memory lines for everyone at every hour', () => {
    const kinds = new Map<string, (typeof people)[number]>();
    for (const p of people) kinds.set(`${p.temper}/${p.role}`, p);
    for (const p of kinds.values()) {
      for (const cue of ['greetAgain', 'greetFond', 'greetGrudge', 'refuseTalk', 'complyAgain'] as const)
        for (let h = 0; h < 24; h += 3) expect(TALK_LINES[cue].some((l) => fits(l, p, h)), `${cue} ${p.temper}`).toBe(true);
      for (const cue of ['grudge', 'fond', 'robbedBy', 'hospitalBy'] as const)
        for (let h = 0; h < 24; h += 3) expect(BARK_LINES[cue].some((l) => fits(l, p, h)), `${cue} ${p.temper}`).toBe(true);
    }
  });
});
