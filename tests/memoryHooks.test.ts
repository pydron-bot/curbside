import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/events';
import { CLOSE_WITNESS, FEAR, FEAR_CLOSE, IslandMemoryHooks } from '../src/game/islandMemoryHooks';
import { DELTA, F_HURT, F_THREATENED, F_WITNESS, IslanderMemory, SPREAD } from '../src/game/islanderMemory';
import { IslanderRoster, buildIslanders, islandPlaces } from '../src/game/islanders';
import type { CrowdPed } from '../src/game/population';
import { Conversation, openingCue } from '../src/game/talk';
import { TALK_LINES } from '../src/game/talkLines';
import { generateLowKey } from '../src/world/lowKey';

const island = generateLowKey(1337);
const people = buildIslanders(island);
/** Someone with family or workmates (their circle hears of it). */
const victim = people.find((p) => people.some((q) => q.id !== p.id && q.home === p.home && q.last === p.last))!;
const other = people.find((p) => p.id !== victim.id)!;

const ped = (islander: number, x: number, z: number, mode = 'walk') => ({ islander, agent: { mode, s: { x, z } } }) as unknown as CrowdPed;

function setup(crowd: CrowdPed[]) {
  const roster = new IslanderRoster(people, islandPlaces(island));
  const memory = new IslanderMemory(roster);
  const bus = new EventBus();
  let t = 100;
  const hooks = new IslandMemoryHooks(bus, crowd, memory, () => 12, () => t);
  const shoot = (dirX = 0, dirZ = 1) => bus.emit({ type: 'shot', x: 0, z: 0, dirX, dirZ, weapon: 'pistol', byPlayer: true });
  return { memory, bus, hooks, shoot, wait: (s: number) => (t += s) };
}

describe('memory of what the player did', () => {
  it('someone shot at remembers it, missed or not, and is afraid of the player for a while', () => {
    const { memory, hooks, shoot, wait } = setup([ped(victim.id, 0.8, 20)]);
    shoot();
    expect(memory.has(victim.id, F_THREATENED)).toBe(true);
    expect(memory.attitudeOf(victim.id, 12)).toBe(DELTA.shotAt);
    expect(memory.mood(victim.id, 12)).toBe('cold');
    for (const j of memory.circle[victim.id]) expect(memory.attitudeOf(j, 12)).toBeCloseTo(DELTA.shotAt * SPREAD);
    expect(hooks.afraid(victim.id)).toBe(true);
    wait(FEAR - 1);
    expect(hooks.afraid(victim.id)).toBe(true);
    wait(2);
    expect(hooks.afraid(victim.id)).toBe(false);
  });

  it('a burst counts once, a second burst later counts again', () => {
    const { memory, shoot, wait } = setup([ped(victim.id, 0, 10)]);
    shoot();
    shoot();
    shoot();
    expect(memory.attitudeOf(victim.id, 12)).toBe(DELTA.shotAt);
    wait(30);
    shoot();
    expect(memory.mood(victim.id, 12)).toBe('hostile');
  });

  it('gunfire close by is a close call; off the line and far away only the nearest few notice', () => {
    const { memory, hooks, shoot } = setup([ped(victim.id, -(CLOSE_WITNESS - 2), 0), ped(other.id, 0, -60)]);
    shoot();
    expect(memory.has(victim.id, F_THREATENED)).toBe(false);
    expect(memory.has(victim.id, F_WITNESS)).toBe(true);
    expect(memory.attitudeOf(victim.id, 12)).toBe(DELTA.closeCall);
    expect(hooks.afraid(victim.id)).toBe(true);
    // Behind the shooter and out of range: nothing.
    expect(memory.flags[other.id]).toBe(0);
    expect(hooks.afraid(other.id)).toBe(false);
  });

  it('a close call frightens for less time than being shot at', () => {
    const { hooks, shoot, wait } = setup([ped(victim.id, 5, 0)]);
    shoot();
    wait(FEAR_CLOSE + 1);
    expect(hooks.afraid(victim.id)).toBe(false);
  });

  it('a punch is remembered (a knock-down is pedDown\'s)', () => {
    const { memory, hooks, bus } = setup([ped(victim.id, 1, 0), ped(other.id, 1.2, 0, 'down')]);
    bus.emit({ type: 'punch', x: 1, z: 0, hit: true, byPlayer: true });
    expect(memory.has(victim.id, F_HURT)).toBe(true);
    expect(memory.attitudeOf(victim.id, 12)).toBe(DELTA.punched);
    expect(hooks.afraid(victim.id)).toBe(true);
    expect(memory.flags[other.id]).toBe(0);
  });

  it('someone afraid of the player won\'t stop to talk: one line and they run, even a fan with a gift', () => {
    expect(openingCue({ mood: 'neutral', flags: 0, afraid: true })).toBe('scared');
    let seed = 3;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const conv = new Conversation(TALK_LINES, people, islandPlaces(island), victim, rand, { mood: 'fan', flags: 0, afraid: true });
    const turn = conv.open(12, true);
    expect(turn.effect).toBe('flee');
    expect(conv.ended).toBe(true);
    expect(TALK_LINES.scared.some((l) => l.text === turn.text)).toBe(true);
  });
});
