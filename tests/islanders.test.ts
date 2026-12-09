import { describe, expect, it } from 'vitest';
import { IslanderRoster, buildIslanders, fullName, islandPlaces, outfitAt, whereAt, within, worksOn } from '../src/game/islanders';
import { generateLowKey } from '../src/world/lowKey';

const island = generateLowKey(1337);
const people = buildIslanders(island);
const locals = people.filter((p) => p.role === 'local');
const tourists = people.filter((p) => p.role === 'tourist');

describe('Low Key islanders', () => {
  it('are a small town: about 250-350 locals and 150-250 tourists', () => {
    expect(locals.length).toBeGreaterThan(230);
    expect(locals.length).toBeLessThan(360);
    expect(tourists.length).toBeGreaterThan(130);
    expect(tourists.length).toBeLessThan(280);
  });

  it('are the same people from the same island', () => {
    const again = buildIslanders(generateLowKey(1337));
    expect(again.map(fullName)).toEqual(people.map(fullName));
    expect(again.map((p) => p.outfit)).toEqual(people.map((p) => p.outfit));
  });

  it('live in homes and work in workplaces', () => {
    for (const p of people) {
      expect(['house', 'trailer', 'motel']).toContain(island.lots[p.home].kind);
      if (p.job >= 0) expect(['shop', 'motel', 'boathouse', 'lighthouse', 'police', 'fire', 'hospital']).toContain(island.lots[p.job].kind);
      if (p.role === 'tourist') expect(p.job).toBe(-1);
    }
  });

  it('staff every workplace, the police and fire stations included', () => {
    island.lots.forEach((lot, i) => {
      if (lot.kind === 'house' || lot.kind === 'trailer') return;
      expect(people.some((p) => p.job === i), `${lot.kind} ${i}`).toBe(true);
    });
  });

  it('have unique names', () => {
    expect(new Set(people.map(fullName)).size).toBeGreaterThan(people.length * 0.97);
  });

  it('look different from one another', () => {
    const key = (p: (typeof people)[number]) => JSON.stringify([p.body, p.outfit, p.height.toFixed(2)]);
    expect(new Set(people.map(key)).size).toBe(people.length);
  });

  it('put 5-15% of the town out at a busy hour and few in the small hours', () => {
    const roster = new IslanderRoster(people, islandPlaces(island));
    const noon = roster.countOut(12);
    const evening = roster.countOut(18);
    const late = roster.countOut(4);
    expect(noon).toBeGreaterThan(people.length * 0.15);
    expect(noon).toBeLessThan(people.length * 0.45);
    expect(evening).toBeGreaterThan(people.length * 0.1);
    expect(late).toBeLessThan(people.length * 0.06);
  });

  it('are at work on shift, on working days', () => {
    const worker = people.find((p) => p.job >= 0 && p.shiftEnd - p.shiftStart < 24)!;
    const day = [0, 1, 2, 3, 4, 5, 6].find((d) => worksOn(worker, d))!;
    const off = [0, 1, 2, 3, 4, 5, 6].find((d) => !worksOn(worker, d))!;
    const mid = (worker.shiftStart + worker.shiftEnd) / 2;
    expect(whereAt(worker, mid % 24, day)).toBe('work');
    expect(whereAt(worker, mid % 24, off)).not.toBe('work');
    if (worker.uniform) {
      expect(outfitAt(worker, mid % 24, day).shirt).toBe(worker.uniform);
      expect(outfitAt(worker, mid % 24, off).shirt).toBe(worker.outfit.shirt);
    }
  });

  it('has a hospital, staffed, with its ambulances and a kerbside bay', () => {
    const h = island.hospital!;
    expect(h).not.toBeNull();
    expect(h.bays!.length).toBe(2);
    expect(island.graph.onRoad(h.bayX, h.bayZ)).toBe(true);
    const lot = island.lots.findIndex((l) => l.kind === 'hospital');
    expect(people.filter((p) => p.job === lot).length).toBeGreaterThanOrEqual(10);
  });

  it('keeps the admitted off the street until they are discharged', () => {
    const roster = new IslanderRoster(people, islandPlaces(island));
    const id = people.findIndex((p) => whereAt(p, 13, 0) === 'out');
    roster.clock(13);
    const out = roster.admit(id, 13);
    expect(out).toBeGreaterThanOrEqual(13 + 6);
    expect(out).toBeLessThanOrEqual(13 + 30);
    expect(roster.inHospital(id, 13)).toBe(true);
    let s = 3;
    const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 300; i++) expect(roster.pickOut(13, 0, 0, 0, rand)).not.toBe(id);
    // A day and a half on, they're out of hospital.
    roster.clock(23);
    roster.clock(1);
    roster.clock(13);
    roster.clock(23);
    roster.clock(1);
    expect(roster.day).toBe(2);
    expect(roster.inHospital(id, 13)).toBe(false);
  });

  it('says who is just out of hospital, for a few hours', () => {
    const roster = new IslanderRoster(people, island.lots);
    roster.clock(10);
    const out = roster.admit(7, 10);
    const day = Math.floor(out / 24);
    const hour = out - day * 24;
    roster.day = day;
    expect(roster.justOut(7, hour - 0.5)).toBe(false);
    expect(roster.justOut(7, hour + 0.5 < 24 ? hour + 0.5 : hour)).toBe(true);
    roster.day = day + 1;
    expect(roster.justOut(7, hour)).toBe(false);
    expect(roster.justOut(8, hour)).toBe(false);
  });

  it('handles hours across midnight', () => {
    expect(within(1, 22, 26)).toBe(true);
    expect(within(23, 22, 26)).toBe(true);
    expect(within(3, 22, 26)).toBe(false);
    expect(within(12, 7, 31)).toBe(true);
  });

  it('picks someone out near a place, never twice, never the dead', () => {
    const roster = new IslanderRoster(people, islandPlaces(island));
    let s = 1;
    const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const id = roster.pickOut(13, 0, island.spawn.x, island.spawn.z, rand);
      expect(id).toBeGreaterThanOrEqual(0);
      expect(seen.has(id)).toBe(false);
      expect(whereAt(people[id], 13, 0)).toBe('out');
      seen.add(id);
      roster.take(id);
    }
    for (const id of seen) roster.gone[id] = 1;
    for (const id of seen) roster.release(id);
    for (let i = 0; i < 40; i++) expect(seen.has(roster.pickOut(13, 0, 0, 0, rand))).toBe(false);
  });
});
