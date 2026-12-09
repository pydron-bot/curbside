import { describe, expect, it } from 'vitest';
import { CIVIC_RECESS, buildCity, carveCivic } from '../src/world/civic';
import { generateCity } from '../src/world/city';
import { placeStation } from '../src/world/landmarks';
import { hospitalDoor, placeHospital } from '../src/world/streetSpots';
import { buildIslandWorld } from '../src/world/islandWorld';

const city = buildCity(1337);
const plain = generateCity(1337);

describe('the City station and hospital buildings', () => {
  it('makes one building each the station and the hospital', () => {
    expect(city.buildings.filter((b) => b.civic === 'police')).toHaveLength(1);
    expect(city.buildings.filter((b) => b.civic === 'hospital')).toHaveLength(1);
  });

  it('sets the front back by the forecourt and keeps everything else as generated', () => {
    expect(city.buildings).toHaveLength(plain.buildings.length);
    for (let i = 0; i < city.buildings.length; i++) {
      const b = city.buildings[i];
      const o = plain.buildings[i];
      if (!b.civic) {
        expect(b).toEqual(o);
        continue;
      }
      const shrunk = o.maxX - o.minX - (b.maxX - b.minX) + (o.maxZ - o.minZ - (b.maxZ - b.minZ));
      expect(shrunk).toBeCloseTo(CIVIC_RECESS);
    }
  });

  it('parks four cruisers and two ambulances in the forecourt, clear of the building and the road', () => {
    const st = city.station!;
    const h = city.hospital!;
    expect(st.bays).toHaveLength(4);
    expect(h.bays).toHaveLength(2);
    for (const [kind, door] of [['police', st], ['hospital', h]] as const) {
      const b = city.buildings.find((x) => x.civic === kind)!;
      for (const bay of door.bays!) {
        // Outside the building, between its front and the door on the pavement.
        const inX = bay.x > b.minX && bay.x < b.maxX;
        const inZ = bay.z > b.minZ && bay.z < b.maxZ;
        expect(inX && inZ).toBe(false);
        expect(Math.hypot(bay.x - door.x, bay.z - door.z)).toBeLessThan(CIVIC_RECESS + 8);
        // Nose in: facing back from the door toward the building.
        const fx = Math.sin(bay.heading);
        const fz = Math.cos(bay.heading);
        expect(fx * (bay.x - door.x) + fz * (bay.z - door.z)).toBeGreaterThan(0);
      }
    }
  });

  it('hands placeStation and placeHospital the new doors', () => {
    expect(placeStation(city)).toBe(city.station);
    const h = placeHospital(city);
    expect(h.x).toBe(city.hospital!.x);
    expect(h.z).toBe(city.hospital!.z);
  });

  it('is deterministic', () => {
    const again = buildCity(1337);
    expect(again.station).toEqual(city.station);
    expect(again.hospital).toEqual(city.hospital);
    expect(again.buildings).toEqual(city.buildings);
  });

  it('leaves Low Key (no blocks) as it places them', () => {
    const island = buildIslandWorld(1337).city;
    const before = { station: island.station, hospital: island.hospital, n: island.buildings.length };
    carveCivic(island);
    expect({ station: island.station, hospital: island.hospital, n: island.buildings.length }).toEqual(before);
    expect(island.buildings.some((b) => b.civic)).toBe(false);
  });
});

describe('hospitalDoor', () => {
  it('faces from the doors out to the kerb bay', () => {
    for (const h of [placeHospital(city), placeHospital(plain), placeHospital(buildIslandWorld(1337).city)]) {
      const d = hospitalDoor(h);
      const fx = Math.sin(d.heading);
      const fz = Math.cos(d.heading);
      const dist = Math.hypot(h.bayX - h.x, h.bayZ - h.z);
      if (dist > 0.1) expect(fx * (h.bayX - h.x) + fz * (h.bayZ - h.z)).toBeCloseTo(dist);
    }
  });
});
