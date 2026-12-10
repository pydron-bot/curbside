import { theCity } from './cityWorld';
import { describe, expect, it } from 'vitest';
import { PERK_IDS, PERK_RANKS, levelFor, pendingLevels, sanitiseCred } from '../src/game/cred';
import { defaultSave, migrateSave } from '../src/game/progressSave';
import {
  addCredLevel,
  credForLevel,
  exportSave,
  importSave,
  jumpToMission,
  maxPerks,
  replaceSave,
  resetCred,
  resetSave,
  setOpening,
  unlockAllMissions,
} from '../src/game/saveTools';
import { CAR_R, districtCentre, onRoad, snapOnFoot, snapToLane, spawnBeside, walkable, type Free } from '../src/game/testSpots';
import { BLOCK_SIZE } from '../src/world/city';
import { districtAt } from '../src/world/districts';

const open: Free = () => true;
/** Clear except within `r` of each of `blocks`. */
const blockedAt =
  (blocks: Array<[number, number, number]>): Free =>
  (x, z, r) =>
    blocks.every(([bx, bz, br]) => Math.hypot(x - bx, z - bz) >= br + r);

describe('test spots: teleport snapping (the City)', () => {
  const city = theCity();
  const pave = snapOnFoot(20, 30, open)!;

  it('a sidewalk point stays where it is on foot', () => {
    expect(walkable(pave.x, pave.z)).toBe(true);
    const s = snapOnFoot(pave.x, pave.z, open)!;
    expect([s.x, s.z]).toEqual([pave.x, pave.z]);
  });

  it('a spot inside a building steps out to a sidewalk', () => {
    const o = city.obstacles.find((r) => r.maxX - r.minX > 10 && r.maxZ - r.minZ > 10)!;
    const s = snapOnFoot((o.minX + o.maxX) / 2, (o.minZ + o.maxZ) / 2, open)!;
    expect(walkable(s.x, s.z)).toBe(true);
    expect(onRoad(s.x, s.z)).toBe(false);
  });

  it('a blocked sidewalk point moves to the nearest clear street point', () => {
    const s = snapOnFoot(pave.x, pave.z, blockedAt([[pave.x, pave.z, 1]]))!;
    expect(walkable(s.x, s.z)).toBe(true);
    expect(Math.hypot(s.x - pave.x, s.z - pave.z)).toBeLessThan(4);
    expect(Math.hypot(s.x - pave.x, s.z - pave.z)).toBeGreaterThanOrEqual(1.6 - 1e-9);
  });

  it('far out to sea: null (no sidewalk in reach)', () => {
    expect(snapOnFoot(5000, -5000, open)).toBeNull();
  });

  it('nothing clear near: null', () => {
    expect(snapOnFoot(pave.x, pave.z, () => false)).toBeNull();
    expect(snapToLane(pave.x, pave.z, () => false)).toBeNull();
  });

  it('with a car it lands on a lane', () => {
    const s = snapToLane(pave.x, pave.z, open)!;
    expect(onRoad(s.x, s.z)).toBe(true);
    expect(Math.hypot(s.x - pave.x, s.z - pave.z)).toBeLessThan(20);
  });
});

describe('test spots: a car beside the player', () => {
  theCity();
  const p = snapOnFoot(20, 30, open)!;

  it('on a lane of the nearest road, not on top of them, clear of other cars', () => {
    const s = spawnBeside(p.x, p.z, 0, open)!;
    expect(onRoad(s.x, s.z)).toBe(true);
    const d = Math.hypot(s.x - p.x, s.z - p.z);
    expect(d).toBeGreaterThanOrEqual(4.5);
    expect(d).toBeLessThanOrEqual(16);
    const busy = blockedAt([[s.x, s.z, 1]]);
    const t = spawnBeside(p.x, p.z, 0, busy)!;
    expect(Math.hypot(t.x - s.x, t.z - s.z)).toBeGreaterThanOrEqual(1 + CAR_R);
  });

  it('keeps to the distance asked (a car to blow up a safe way off)', () => {
    const s = spawnBeside(p.x, p.z, 0, open, 14, 24)!;
    const d = Math.hypot(s.x - p.x, s.z - p.z);
    expect(d).toBeGreaterThanOrEqual(14);
    expect(d).toBeLessThanOrEqual(24);
  });

  it('nowhere clear: null', () => {
    expect(spawnBeside(p.x, p.z, 0, () => false)).toBeNull();
  });
});

describe('test spots: landmarks', () => {
  it("a district's centre is in that district", () => {
    const city = theCity();
    const c = districtCentre(city, 'arts');
    expect(districtAt(c.x, c.z)).toBe('arts');
    expect(Math.abs(c.x)).toBeLessThan(BLOCK_SIZE * 8);
  });
});

describe('save tools', () => {
  it('a level of CRED reaches the next level, with a perk waiting', () => {
    const s = defaultSave();
    s.cred.total = 30;
    expect(addCredLevel(s.cred)).toBe(70);
    expect(levelFor(s.cred.total).level).toBe(1);
    expect(pendingLevels(s.cred)).toBe(1);
    addCredLevel(s.cred);
    expect(levelFor(s.cred.total)).toMatchObject({ level: 2, into: 0 });
  });

  it('max perks: every rank at the top, with the levels to match, and it survives sanitising', () => {
    const s = defaultSave();
    maxPerks(s.cred);
    for (const id of PERK_IDS) expect(s.cred.perks[id]).toBe(PERK_RANKS);
    expect(s.cred.picked).toBe(PERK_IDS.length * PERK_RANKS);
    expect(pendingLevels(s.cred)).toBe(0);
    expect(s.cred.total).toBe(credForLevel(s.cred.picked));
    expect(sanitiseCred(JSON.parse(JSON.stringify(s.cred)))).toEqual(s.cred);
    resetCred(s.cred);
    expect(s.cred).toEqual({ total: 0, picked: 0, perks: {} });
  });

  it('missions: unlock all, or jump to any job (the ones before it passed, it and later not)', () => {
    const ids = ['m1', 'm2', 'm3', 'm4'];
    const s = defaultSave();
    s.missions = ['m1', 'other'];
    expect(unlockAllMissions(s, ids)).toBe(3);
    expect(s.missions).toEqual(['m1', 'other', 'm2', 'm3', 'm4']);
    expect(jumpToMission(s, ids, 'm3')).toBe(true);
    expect(s.missions).toEqual(['m1', 'm2', 'other']);
    expect(jumpToMission(s, ids, 'm1')).toBe(true);
    expect(s.missions).toEqual(['other']);
    expect(jumpToMission(s, ids, 'nope')).toBe(false);
  });

  it('the cold open: had, or due on the next PLAY', () => {
    const s = defaultSave();
    expect(s.opening).toBe(false);
    setOpening(s, true);
    expect(s.opening).toBe(true);
    setOpening(s, false);
    expect(s.opening).toBe(false);
  });

  it('reset and replace keep the live record (Progress holds it) but swap everything in it', () => {
    const s = defaultSave();
    const live = s;
    s.cash = 900;
    s.missions.push('m1');
    (s as unknown as Record<string, unknown>).future = 1;
    resetSave(s);
    expect(s).toBe(live);
    expect(s).toEqual(defaultSave());
    const other = defaultSave();
    other.cash = 5;
    replaceSave(s, other);
    other.missions.push('x');
    expect(s.cash).toBe(5);
    expect(s.missions).toEqual([]);
  });

  it('export then import gives the same save back', () => {
    const s = defaultSave();
    s.cash = 1234;
    s.missions = ['m1'];
    s.cred.total = 260;
    const r = importSave(exportSave(s), { missions: ['m1', 'm2'] });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.save).toEqual(migrateSave(JSON.parse(exportSave(s))));
  });

  it('a pasted save is sanitised: bad values fall back, unknown ids go', () => {
    const r = importSave(' {"v":1,"cash":-50,"missions":["m1","hacked"],"stats":{"wasted":"lots"}} ', { missions: ['m1'] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.save.cash).toBe(0);
    expect(r.save.missions).toEqual(['m1']);
    expect(r.save.stats.wasted).toBe(0);
  });

  it('text that is not a save is refused', () => {
    for (const text of ['', '   ', 'hello', '[1,2]', '42', '{"name":"x"}', '{"cash":']) {
      expect(importSave(text, {}).ok).toBe(false);
    }
  });
});
