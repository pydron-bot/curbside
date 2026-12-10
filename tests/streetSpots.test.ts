import { theCity } from './cityWorld';
import { describe, expect, it } from 'vitest';
import { LANE_OFFSET, ROAD_WIDTH } from '../src/world/city';
import {
  carParkBays,
  crowdSpot,
  pickBay,
  PARK_OFFSET,
  pickParkingSpot,
  placeHospital,
  queueSpot,
  type RoadSpot,
} from '../src/world/streetSpots';
import { random } from './helpers';

const city = theCity();

describe('parking', () => {
  it('parks clear of the lane traffic drives in and short of the kerb', () => {
    // A sedan is 1.9 m across.
    expect(PARK_OFFSET - 0.95).toBeGreaterThan(LANE_OFFSET + 1 + 0.5);
    expect(PARK_OFFSET + 0.95).toBeLessThan(ROAD_WIDTH / 2);
  });
});

describe('pickParkingSpot', () => {
  it('lands mid-block against a kerb on a real road, in the ring, away from `avoid`', () => {
    const rand = random(7);
    const out: RoadSpot = { x: 0, z: 0, heading: 0 };
    const avoid = [{ x: 40, z: 40, r: 30 }];
    let found = 0;
    for (let i = 0; i < 400; i++) {
      const s = pickParkingSpot(10, 10, 30, 150, rand, avoid, out);
      if (!s) continue;
      found++;
      const d = Math.hypot(s.x - 10, s.z - 10);
      expect(d).toBeGreaterThanOrEqual(30);
      expect(d).toBeLessThanOrEqual(150);
      expect(Math.hypot(s.x - 40, s.z - 40)).toBeGreaterThanOrEqual(30);
      // On a City street (every 64 m): one coordinate is its centreline ± PARK_OFFSET, the other clear of the junctions.
      const offX = Math.abs(s.x - Math.round(s.x / 64) * 64);
      const offZ = Math.abs(s.z - Math.round(s.z / 64) * 64);
      expect(Math.min(Math.abs(offX - PARK_OFFSET), Math.abs(offZ - PARK_OFFSET))).toBeLessThan(1e-6);
      expect(Math.max(offX, offZ)).toBeGreaterThan(ROAD_WIDTH / 2 + 4);
      // Facing the way that side's traffic goes (on the right).
      const right = { x: -Math.cos(s.heading), z: Math.sin(s.heading) };
      const toKerb = offX < offZ ? { x: Math.sign(s.x - Math.round(s.x / 64) * 64), z: 0 } : { x: 0, z: Math.sign(s.z - Math.round(s.z / 64) * 64) };
      expect(right.x * toKerb.x + right.z * toKerb.z).toBeCloseTo(1);
    }
    expect(found).toBeGreaterThan(100);
  });

  it('never parks on the bridge off the east edge (a causeway: no kerb)', () => {
    const rand = random(11);
    const out: RoadSpot = { x: 0, z: 0, heading: 0 };
    let found = 0;
    for (let i = 0; i < 600; i++) {
      const s = pickParkingSpot(640, 30, 0, 200, rand, [], out);
      if (!s) continue;
      found++;
      // The paved square ends at ±530: past it is the bridge over the water.
      expect(s.x).toBeLessThan(545);
    }
    expect(found).toBeGreaterThan(10);
  });
});

describe('placeHospital', () => {
  it("is the City's hospital building, its bay on the road beside the doors", () => {
    const h = placeHospital(city);
    expect(city.hospital).toBeDefined();
    expect([h.x, h.z]).toEqual([city.hospital!.x, city.hospital!.z]);
    const b = city.buildings.find((k) => k.civic === 'hospital')!;
    expect(Math.abs(h.x - (b.minX + b.maxX) / 2)).toBeLessThan(1);
    expect(Math.abs(h.bayZ - h.z)).toBeLessThan(5);
  });
});

describe('queueSpot', () => {
  it('stands the first at the hatch facing it, the rest back along the pavement', () => {
    const o = { x: 0, z: 0, heading: 0 };
    // A van facing +z: its right (the kerb) is -x.
    queueSpot(0, 0, 0, 2, 0, o);
    expect(o.x).toBeCloseTo(-2);
    expect(o.z).toBeCloseTo(0);
    expect(Math.sin(o.heading)).toBeCloseTo(1);
    queueSpot(0, 0, 0, 2, 3, o);
    expect(o.x).toBeCloseTo(-2);
    expect(o.z).toBeLessThan(-2);
  });
});

describe('car parks', () => {
  const bays = carParkBays(city);

  it('bays sit inside their car park, a car-width apart, nose-in along the rows', () => {
    expect(city.carParks!.length).toBeGreaterThan(0);
    expect(bays.length).toBeGreaterThan(50);
    for (const b of bays) {
      // A 4.6 m car inside the painted span (1.5 m in from the ground's edge).
      const r = city.carParks!.find((k) => b.x > k.minX && b.x < k.maxX && b.z > k.minZ && b.z < k.maxZ)!;
      expect(r).toBeDefined();
      expect(b.x - 1.3).toBeGreaterThanOrEqual(r.minX + 1.5 - 1e-9);
      expect(b.x + 1.3).toBeLessThanOrEqual(r.maxX - 1.5 + 1e-9);
      expect(b.z - 2.3).toBeGreaterThanOrEqual(r.minZ + 1.5 - 0.01);
      expect(b.z + 2.3).toBeLessThanOrEqual(r.maxZ - 1.5 + 0.01);
      expect([0, Math.PI]).toContain(b.heading);
    }
    // Neighbours in a row: 2.6 m apart (a 1.9 m car each).
    const row = bays.filter((b) => b.z === bays[0].z && Math.abs(b.x - bays[0].x) < 20).sort((a, b) => a.x - b.x);
    expect(row[1].x - row[0].x).toBeCloseTo(2.6);
  });

  it('pickBay keeps to the ring and clear of `avoid`', () => {
    const rand = random(3);
    let got = 0;
    for (let i = 0; i < 2000; i++) {
      const b = pickBay(bays, 0, 0, 30, 400, rand, [{ x: bays[0].x, z: bays[0].z, r: 25 }]);
      if (!b) continue;
      got++;
      const d = Math.hypot(b.x, b.z);
      expect(d).toBeGreaterThanOrEqual(30);
      expect(d).toBeLessThanOrEqual(400);
      expect(Math.hypot(b.x - bays[0].x, b.z - bays[0].z)).toBeGreaterThanOrEqual(25);
    }
    expect(got).toBeGreaterThan(0);
  });
});

describe('crowdSpot', () => {
  it('rings the middle, everyone facing in, nobody on top of anyone', () => {
    const o = { x: 0, z: 0, heading: 0 };
    const placed: Array<[number, number]> = [];
    for (let i = 0; i < 24; i++) {
      crowdSpot(10, 20, 3, i, o);
      const r = Math.hypot(o.x - 10, o.z - 20);
      expect(r).toBeGreaterThanOrEqual(3 - 1e-9);
      // Facing the middle.
      expect(Math.sin(o.heading) * (10 - o.x) + Math.cos(o.heading) * (20 - o.z)).toBeCloseTo(r);
      for (const [x, z] of placed) expect(Math.hypot(x - o.x, z - o.z)).toBeGreaterThan(0.6);
      placed.push([o.x, o.z]);
    }
  });

  it('keeps to an arc round the way it faces', () => {
    const o = { x: 0, z: 0, heading: 0 };
    for (let i = 0; i < 8; i++) {
      crowdSpot(0, 0, 4, i, o, 0, Math.PI / 2);
      // In front (+z), within the quarter circle (with half a place of slack).
      expect(Math.abs(Math.atan2(o.x, o.z))).toBeLessThanOrEqual(Math.PI / 4 + 0.3);
    }
  });
});
