/**
 * W3-D: the map edits' roads, spots and props sections applied in the game
 * (road rules in the road graph, spots where the placement functions put
 * them, props and closure barriers in the dressing).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { placePackages } from '../src/game/modes/packages';
import { placeFrenzyTokens, placePayphones, placeSafehouse } from '../src/game/modes/places';
import { GANGS, placeHangouts } from '../src/game/gangs';
import { createVehicleState } from '../src/entities/vehicle';
import { routeToward } from '../src/systems/pursuit';
import { rerouteAi, spawnAi, createDriver } from '../src/systems/traffic';
import { CORE_OFFSET, generateCity } from '../src/world/city';
import { dressCity } from '../src/world/dressing';
import { NO_EDITS, type MapEdits, type PropEdit, type RoadEdit, type SpotEdit } from '../src/world/mapEdits';
import { generatePickups } from '../src/world/pickups';
import { placeCityRamps } from '../src/world/ramps';
import { roadRules } from '../src/world/roadRules';
import { DIRS, DIR_VEC, canLeave, chooseTurn, roadExists } from '../src/world/roads';
import { segmentValid } from '../src/world/streetSpots';
import { mulberry32 } from '../src/world/random';

afterEach(() => void generateCity(1337));

const edits = (e: Partial<MapEdits>): MapEdits => ({ ...NO_EDITS, ...e });
const road = (a: [number, number], b: [number, number], rule: 'closed' | 'oneWay'): RoadEdit => ({ a, b, [rule]: true });

function dressed(map: MapEdits) {
  const city = generateCity(1337, map);
  const ramps = placeCityRamps(1337, map);
  const d = dressCity(city, generatePickups(1337), ramps);
  return { city, ramps, d };
}

describe('road rules in the road graph', () => {
  it('a closed road takes no traffic either way, a one-way only a → b', () => {
    generateCity(1337, edits({ roads: [road([2, 1], [3, 1], 'closed'), road([0, 4], [0, 5], 'oneWay')] }));
    expect(canLeave(2, 1, 1)).toBe(false);
    expect(canLeave(3, 1, 3)).toBe(false);
    expect(roadExists(2, 1, 1)).toBe(true);
    expect(canLeave(0, 4, 2)).toBe(true);
    expect(canLeave(0, 5, 0)).toBe(false);
    expect(roadRules().isClosed(3, 1, 2, 1)).toBe(true);
    // Spawns and kerb spots: none on the closed road, none in the one-way's empty lane.
    expect(spawnAi(3, 1, 1, 0.5, mulberry32(1))).toBeNull();
    expect(spawnAi(0, 4, 0, 0.5, mulberry32(1))).toBeNull();
    expect(spawnAi(0, 5, 2, 0.5, mulberry32(1))).not.toBeNull();
    expect(segmentValid(3, 1, 1)).toBe(false);
    // Generated again unedited: the rules go.
    generateCity(1337);
    expect(canLeave(2, 1, 1)).toBe(true);
  });

  it('traffic never drives onto a closed road or the wrong way, and turns back at a dead end', () => {
    const closed = [road([1, 0], [1, 1], 'closed'), road([-2, -2], [-1, -2], 'closed'), road([0, 2], [1, 2], 'closed')];
    const oneWays = [road([0, 0], [0, 1], 'oneWay'), road([2, 2], [2, 3], 'oneWay')];
    // A dead end: (5, 5) has one way out, closed.
    const deadEnd = [road([5, 5], [6, 5], 'closed'), road([5, 5], [5, 6], 'closed'), road([5, 5], [5, 4], 'closed')];
    generateCity(1337, edits({ roads: [...closed, ...oneWays, ...deadEnd] }));
    const rand = mulberry32(7);
    const shut = new Set<string>();
    for (const r of [...closed, ...deadEnd]) shut.add(`${r.a}>${r.b}`).add(`${r.b}>${r.a}`);
    for (const r of oneWays) shut.add(`${r.b}>${r.a}`);
    let legs = 0;
    for (let car = 0; car < 60; car++) {
      let ix = Math.floor(rand() * 13) - 6;
      let iz = Math.floor(rand() * 13) - 6;
      let d = DIRS[Math.floor(rand() * 4)];
      for (let step = 0; step < 300; step++) {
        const next = step % 3 === 0 ? routeToward(ix, iz, d, 0, 0) : chooseTurn(ix, iz, d, rand);
        const v = DIR_VEC[next];
        expect(shut.has(`${ix},${iz}>${ix + v.x},${iz + v.z}`), `${ix},${iz} heading ${next}`).toBe(false);
        ix += v.x;
        iz += v.z;
        d = next;
        legs++;
      }
    }
    expect(legs).toBe(60 * 300);
    // Arriving at the dead end heading east: the only way on is back.
    expect(chooseTurn(5, 5, 1, rand)).toBe(3);
  });

  it('a car knocked onto a closed road drives off it', () => {
    generateCity(1337, edits({ roads: [road([0, 1], [0, 2], 'closed')] }));
    const ai = createDriver(0, 0, 0, mulberry32(3));
    // Mid-block on the closed road, nose north.
    rerouteAi(ai, createVehicleState(2, 96, Math.PI), mulberry32(3));
    expect([ai.ix, ai.iz, ai.dir]).toEqual([0, 1, 0]);
  });
});

describe('the dressing with road and prop edits', () => {
  const plain = dressed(NO_EDITS);
  const shelter = plain.d.street.busStops[3];
  const v = DIR_VEC[shelter.dir];
  const busRoad = road([shelter.ix - v.x, shelter.iz - v.z], [shelter.ix, shelter.iz], 'closed');

  it('closes a road with knockable barriers at both ends, and no stop or works on it', () => {
    const { d } = dressed(edits({ roads: [busRoad] }));
    const [ax, az] = busRoad.a;
    const [bx, bz] = busRoad.b;
    const near = (x: number, z: number) => d.street.props.filter((p) => (p.kind === 'work_barrier' || p.kind === 'traffic_barrel') && Math.hypot(p.x - x * 64, p.z - z * 64) < 15 && Math.hypot(p.x - x * 64, p.z - z * 64) > 10);
    expect(near(ax, az).length).toBeGreaterThanOrEqual(8);
    expect(near(bx, bz).length).toBeGreaterThanOrEqual(8);
    const barriers = new Set(near(ax, az).map((p) => d.street.props.indexOf(p)));
    expect(d.knockables.filter((k) => barriers.has(k.id)).length).toBe(barriers.size);
    expect(d.street.busStops.some((s) => s.ix === shelter.ix && s.iz === shelter.iz && s.dir === shelter.dir)).toBe(false);
    expect(d.street.roadworks.some((w) => w.ix === shelter.ix && w.iz === shelter.iz && w.dir === shelter.dir)).toBe(false);
  });

  it('removes a generated prop and adds one, with its solid and knockable; a removal matching nothing is reported', () => {
    const hydrant = plain.d.street.props.find((p) => p.kind === 'hydrant')!;
    const props: PropEdit[] = [
      { kind: 'hydrant', x: Math.round(hydrant.x * 10) / 10, z: Math.round(hydrant.z * 10) / 10, removed: true },
      { kind: 'bench', x: 20, z: 9.6, heading: 0 },
      { kind: 'mailbox', x: 400.4, z: 400.4, removed: true },
      { kind: 'streetlamp', x: 30, z: 9.6 },
    ];
    const { d } = dressed(edits({ props }));
    expect(d.street.props.length).toBe(plain.d.street.props.length - 1 + 1);
    expect(d.street.props.some((p) => p.kind === 'hydrant' && p.x === hydrant.x && p.z === hydrant.z)).toBe(false);
    const bench = d.street.props.findIndex((p) => p.kind === 'bench' && p.x === 20 && p.z === 9.6);
    expect(bench).toBeGreaterThan(-1);
    expect(d.knockables.some((k) => k.id === bench)).toBe(true);
    expect(d.street.propEditProblems.map((p) => p.edit.kind)).toEqual(['mailbox', 'streetlamp']);
    // Everything else stays put.
    const key = (p: { kind: string; x: number; z: number }) => `${p.kind}@${p.x},${p.z}`;
    const before = new Set(plain.d.street.props.map(key));
    expect(d.street.props.filter((p) => !before.has(key(p))).map((p) => p.kind)).toEqual(['bench']);
  });
});

describe('spot edits', () => {
  it('move the safehouse, payphones and tokens (phones can go too), move or remove hangouts and ramps', () => {
    const spots: SpotEdit[] = [
      { id: 'safehouse', x: 100, z: 41 },
      { id: 'phone-docks', x: 200, z: 41 },
      { id: 'fz-drift', removed: true },
      { id: 'phone-arts', removed: true },
      { id: `${GANGS[0].id}-0`, x: -150, z: 41 },
      { id: `${GANGS[0].id}-1`, removed: true },
      { id: 'ramp-2', x: 64, z: 150, heading: 0.1 },
      { id: 'ramp-4', removed: true },
    ];
    const map = edits({ spots });
    expect(placeSafehouse(map)).toEqual({ id: 'safehouse', x: 100, z: 41 });
    expect(placePayphones(map).find((p) => p.id === 'phone-docks')).toEqual({ id: 'phone-docks', x: 200, z: 41 });
    expect(placePayphones(map).length).toBe(placePayphones(NO_EDITS).length - 1);
    expect(placeFrenzyTokens(map)).toEqual(placeFrenzyTokens(NO_EDITS));
    const h = placeHangouts(GANGS, map);
    expect(h.length).toBe(placeHangouts(GANGS, NO_EDITS).length - 1);
    const moved = h.find((x) => x.id === `${GANGS[0].id}-0`)!;
    expect([moved.x, moved.z]).toEqual([-150, 41]);
    const mx = moved.members.reduce((s, m) => s + m.x, 0) / moved.members.length;
    expect(mx).toBeCloseTo(-150, 0);
    const ramps = placeCityRamps(1337, map);
    expect(ramps.length).toBe(placeCityRamps(1337, NO_EDITS).length - 1);
    expect(ramps.some((r) => r.id === 'ramp-4')).toBe(false);
    const r2 = ramps.find((r) => r.id === 'ramp-2')!;
    expect([r2.x, r2.z, r2.dir, r2.heading]).toEqual([64, 150, 2, 0]);
  });

  it('added ramps, kickers, hangouts and packages are placed, with new ids', () => {
    const g = GANGS[0].id;
    const spots: SpotEdit[] = [
      { id: 'ramp-30', add: 'ramp', x: 64, z: 100, heading: 3.1 },
      { id: 'ramp-31', add: 'kicker', x: 120, z: 64 },
      { id: `${g}-9`, add: 'hangout', x: 74.5, z: 100 },
      { id: 'pkg-40', add: 'package', x: 100, z: 100 },
      { id: 'pkg-7', removed: true },
    ];
    const map = edits({ spots });
    const ramps = placeCityRamps(1337, map);
    expect(ramps.find((r) => r.id === 'ramp-30')).toMatchObject({ kind: 'ramp', x: 64, z: 100, dir: 0, length: 6 });
    expect(ramps.find((r) => r.id === 'ramp-31')).toMatchObject({ kind: 'kicker', dir: 1, length: 2.5 });
    const h = placeHangouts(GANGS, map).find((x) => x.id === `${g}-9`)!;
    // Nearer the road at x = 64 than z = 64 or 128: the crew lines up north–south.
    expect(new Set(h.members.map((m) => m.x))).toEqual(new Set([74.5]));
    expect(h.members.length).toBeGreaterThan(1);
    const pk = placePackages(map);
    expect(pk.length).toBe(40);
    expect(pk.some((p) => p.index === 7)).toBe(false);
    expect(pk.find((p) => p.index === 40)).toMatchObject({ x: 100, z: 100 });
  });

  it('packages stay put whatever a block becomes', () => {
    const before = placePackages(NO_EDITS);
    generateCity(1337, edits({ blocks: [{ at: [3, 4], kind: 'park' }, { at: [9, 9], variant: 3 }] }));
    expect(placePackages(NO_EDITS)).toEqual(before);
    expect(before.map((p) => p.index)).toEqual([...Array(40).keys()]);
  });
});

describe('an empty lot', () => {
  it('has junk and a broken line of bollards, no carts and no buskers’ plaza', () => {
    const plain = generateCity(1337);
    const b = plain.blocks.find((x) => x.kind === 'buildings' && x.bx > 4 && x.bz > 4)!;
    const map = edits({ blocks: [{ at: [b.bx - CORE_OFFSET, b.bz - CORE_OFFSET], kind: 'lot' }] });
    const { d } = dressed(map);
    const r = b.interior;
    const inLot = (p: { x: number; z: number }) => p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ;
    const junk = d.street.props.filter(inLot).map((p) => p.kind);
    expect(junk.length).toBeGreaterThan(2);
    expect(junk.every((k) => ['dumpster', 'traffic_barrel', 'shopping_cart', 'traffic_cone', 'trash_bin', 'pallets', 'cardboard_boxes', 'trash_bags', 'tyres', 'mattress', 'old_sofa', 'old_fridge', 'milk_crates', 'loose_litter'].includes(k))).toBe(true);
    expect(d.street.vendors.filter((v) => Math.abs(v.x - (r.minX + r.maxX) / 2) < 36 && Math.abs(v.z - (r.minZ + r.maxZ) / 2) < 36 && inLot({ x: v.x, z: v.z }))).toEqual([]);
  });
});
