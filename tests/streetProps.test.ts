import { cityWorld, theCity } from './cityWorld';
import { describe, expect, it } from 'vitest';
import { SAFEHOUSE, placeDocks, placePayphones } from '../src/game/modes/places';
import { ROAD_WIDTH, SIDEWALK } from '../src/world/city';
import { StaticGrid, circleVsRect } from '../src/world/collision';
import { CLUTTER_KINDS } from '../src/world/clutter';
import { buildIslandWorld } from '../src/world/islandWorld';
import { inShop, placeSprayShops, placeStation } from '../src/world/landmarks';
import { cityMap } from '../src/world/shippedMaps';

const city = theCity();
const world = cityWorld();
const dressing = world.dressing;
const { street, landmarks } = dressing;
/** The City's streets are 16 m wide, one lane each way, its lanes 4 m off the middle. */
const LANE_OFFSET = ROAD_WIDTH / 4;

/** The road works' kit, standing in the road. */
const ROAD_KINDS = new Set(['traffic_cone', 'traffic_barrel', 'work_barrier', 'roadwork_sign', 'steel_plate', 'work_trench', 'skip', 'mini_digger', 'portable_toilet']);

/** Distance from the nearest road centreline (the City's streets are every 64 m). */
function fromCentreline(x: number, z: number): number {
  const dx = Math.abs(x - Math.round(x / 64) * 64);
  const dz = Math.abs(z - Math.round(z / 64) * 64);
  return Math.min(dx, dz);
}

describe('street furniture', () => {
  it('is the same every game', () => {
    expect(buildIslandWorld(cityMap()).dressing.street.props).toEqual(street.props);
  });

  it('keeps kerbside things on the pavement, out of the road', () => {
    for (const p of street.props) {
      if (!['hydrant', 'trash_bin', 'mailbox', 'newspaper_box', 'parking_meter', 'streetlamp', 'bus_shelter'].includes(p.kind)) continue;
      const d = fromCentreline(p.x, p.z);
      expect(d, `${p.kind} at ${p.x}, ${p.z}`).toBeGreaterThan(ROAD_WIDTH / 2);
    }
  });

  it("puts the City's mix on the streets", () => {
    const kinds = new Set(street.props.map((p) => p.kind));
    for (const k of ['hydrant', 'bench', 'trash_bin', 'mailbox', 'streetlamp', 'bus_shelter', 'vending_machine', 'food_cart_hotdog', 'food_cart_coffee', 'fruit_stand']) {
      expect(kinds, k).toContain(k);
    }
  });

  it('never stands inside a building', () => {
    const buildings = new StaticGrid(city.buildings);
    for (const p of street.props) {
      if (p.kind === 'dumpster' || CLUTTER_KINDS.has(p.kind) || ROAD_KINDS.has(p.kind)) continue;
      for (const b of buildings.near(p.x, p.z, 0.1)) expect(circleVsRect(p.x, p.z, 0.05, b), `${p.kind} at ${p.x}, ${p.z}`).toBeNull();
    }
  });

  it('keeps clear of the spray bays and the export bay (and their mouths)', () => {
    const shops = [...placeSprayShops(city), placeDocks(city)!];
    expect(placePayphones().length).toBeGreaterThan(0);
    // Nothing solid in the way in to any bay.
    const solids = new StaticGrid(dressing.solids);
    for (const s of shops) {
      const fx = Math.sin(s.heading);
      const fz = Math.cos(s.heading);
      for (let along = -s.halfLength - 8; along < -s.halfLength; along += 1) {
        for (let across = -2; across <= 2; across += 1) {
          const x = s.x + fx * along + fz * across;
          const z = s.z + fz * along - fx * across;
          for (const r of solids.near(x, z, 0.9)) expect(circleVsRect(x, z, 0.9, r), `in front of ${s.id}`).toBeNull();
        }
      }
    }
  });
});

describe('landmark models', () => {
  it('puts a booth over every spray bay and the export garage over the docks, mouths to the road', () => {
    const shops = placeSprayShops(city);
    const booths = landmarks.props.filter((p) => p.kind === 'spray_booth');
    expect(booths).toHaveLength(shops.length);
    for (const s of shops) {
      const b = booths.find((p) => p.x === s.x && p.z === s.z)!;
      expect(b.heading).toBe(s.heading);
    }
    const docks = placeDocks(city)!;
    expect(landmarks.props.find((p) => p.kind === 'export_bay')).toMatchObject({ x: docks.x, z: docks.z, heading: docks.heading });
  });

  it("leaves a car room to drive into a booth and stop in the bay, but its walls are solid", () => {
    const grid = new StaticGrid(landmarks.solids);
    for (const s of [...placeSprayShops(city), placeDocks(city)!]) {
      const fx = Math.sin(s.heading);
      const fz = Math.cos(s.heading);
      // A car's three circles down the middle of the bay, from the mouth to the back.
      for (let along = -s.halfLength - 2; along < 1.8; along += 0.5) {
        for (const o of [-1.38, 0, 1.38]) {
          const x = s.x + fx * (along + o);
          const z = s.z + fz * (along + o);
          for (const r of grid.near(x, z, 1)) expect(circleVsRect(x, z, 0.98, r), s.id).toBeNull();
        }
      }
      expect(inShop(s, s.x, s.z)).toBe(true);
      // Beside the bay (through the side wall) is blocked.
      const side = { x: s.x + fz * 3, z: s.z - fx * 3 };
      expect(grid.near(side.x, side.z, 0.5).some((r) => circleVsRect(side.x, side.z, 0.5, r) !== null)).toBe(true);
    }
  });

  it('hangs the police sign on the station wall and the door on the safehouse wall', () => {
    const st = placeStation(city);
    const sign = landmarks.props.find((p) => p.kind === 'police_sign')!;
    expect(sign.x).toBeCloseTo(st.x);
    expect(st.z - sign.z).toBeGreaterThan(0.5);
    // On the station's front wall, set back behind its forecourt (world/civic.ts CIVIC_RECESS).
    expect(st.z - sign.z).toBeLessThan(SIDEWALK + 2.1 + 8);
    const door = landmarks.props.find((p) => p.kind === 'safehouse_door')!;
    expect(door.x).toBe(SAFEHOUSE!.x);
    expect(door.z - SAFEHOUSE!.z).toBeGreaterThan(0.5);
    expect(door.heading).toBeCloseTo(Math.PI);
  });

  it("spans every race's first straight with a gantry whose pillars stand clear of the lanes", () => {
    const gantries = landmarks.props.filter((p) => p.kind === 'start_gantry');
    expect(gantries).toHaveLength(6);
    for (const g of gantries) {
      const across = 8.6 * g.sx; // the model's pillars stand 8.6 m from its middle
      expect(across).toBeGreaterThan(LANE_OFFSET + 1 + 3); // a car pulled over to the kerb still passes
    }
    // Ramps and kickers carry their models.
    const ramps = world.extras.ramps;
    expect(landmarks.props.filter((p) => p.kind === 'ramp')).toHaveLength(ramps.filter((r) => r.kind === 'ramp').length);
    expect(landmarks.props.filter((p) => p.kind === 'kicker')).toHaveLength(ramps.filter((r) => r.kind === 'kicker').length);
  });
});
