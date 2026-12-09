/**
 * The City's police station and hospital as buildings of their own, as on
 * Low Key (docs/systems/city-stations.md): the building behind each one's pavement door becomes the
 * station or the hospital (`Building.civic`: white walls, a blue or red band,
 * glass doors, a lettered sign over them: world/cityMesh.ts), its front set
 * back to leave a forecourt where its cruisers or ambulances stand nose-in,
 * a walkway to the doors between them. The door moves to the middle of that
 * front; `city.station` and `city.hospital` carry the result, which
 * placeStation and placeHospital hand out from then on.
 *
 * Run once on a freshly generated city, before anything reads its
 * buildings (buildCity does). Pure, deterministic, no draws from the seed's
 * streams: everything else comes out as before. Low Key (no blocks) places
 * its own.
 */
import { generateCity, type Building, type City } from './city';
import { placeStation, type ParkBay, type Station } from './landmarks';
import { placeHospital } from './streetSpots';
import type { MapEdits } from './mapEdits';

export type CivicKind = 'police' | 'hospital';

/** The forecourt between the pavement and the set-back front, m (a car's length and room round it). */
export const CIVIC_RECESS = 8;
/** A building needs this much front (m), and this much depth left behind the forecourt (m). */
const MIN_FRONT = 9;
const MIN_DEPTH = 8;
/** How far along the side from the door a building may stand (its middle), m. */
const REACH = 18;
/** The pavement door is at most this far out from the building's front, m. */
const FRONT_GAP = 5;
/** The walkway to the doors (bays either side of it) and the bays' pitch, m. */
const WALKWAY = 2.4;
const BAY_PITCH = 3.2;
/** A bay's half width with room to open a door, m. */
const BAY_HALF = 1.3;
/** Cruisers and ambulances kept in the forecourt. */
const BAYS: Record<CivicKind, number> = { police: 4, hospital: 2 };

/** generateCity, then the station and hospital buildings carved out (main.ts, the map editor, the live rebuild). */
export function buildCity(seed: number, edits?: MapEdits): City {
  const city = generateCity(seed, edits);
  carveCivic(city);
  return city;
}

export function carveCivic(city: City): void {
  if (city.blocks.length === 0) return;
  const st = placeStation(city);
  const police = carve(city, st.x, st.z, st.heading, 'police');
  if (police) city.station = police;
  const h = placeHospital(city);
  // The hospital's doors face north, onto the road (h.heading is the kerb's).
  const hospital = carve(city, h.x, h.z, Math.PI, 'hospital');
  if (hospital) city.hospital = { x: hospital.x, z: hospital.z, heading: h.heading, bays: hospital.bays, bayX: hospital.x, bayZ: h.bayZ };
}

/**
 * Make the building behind the pavement door at (x, z) (`heading`: facing
 * out to the road) the `kind`'s: the biggest that fronts that pavement
 * near the door with room to spare. Its door and bays, or null (none fits:
 * the door stays on the pavement as it was, the vehicles at the kerb).
 */
export function carve(city: City, x: number, z: number, heading: number, kind: CivicKind): Station | null {
  const ox = Math.round(Math.sin(heading));
  const oz = Math.round(Math.cos(heading));
  /** Side index (cityMesh's: 0 -z, 1 +x, 2 +z, 3 -x). */
  const side = oz < 0 ? 0 : ox > 0 ? 1 : oz > 0 ? 2 : 3;
  let best: Building | null = null;
  let bestArea = 0;
  for (const b of city.buildings) {
    if (b.civic) continue;
    const face = frontOf(b, side);
    const gap = side === 0 || side === 3 ? face - (side === 0 ? z : x) : (side === 2 ? z : x) - face;
    if (gap < 0.3 || gap > FRONT_GAP) continue;
    const alongX = side === 0 || side === 2;
    const front = alongX ? b.maxX - b.minX : b.maxZ - b.minZ;
    const depth = alongX ? b.maxZ - b.minZ : b.maxX - b.minX;
    const mid = alongX ? (b.minX + b.maxX) / 2 : (b.minZ + b.maxZ) / 2;
    if (front < MIN_FRONT || depth < CIVIC_RECESS + MIN_DEPTH || Math.abs(mid - (alongX ? x : z)) > REACH) continue;
    if (front * depth > bestArea) {
      bestArea = front * depth;
      best = b;
    }
  }
  if (!best) return null;
  const b = best;
  // Set the front back.
  if (side === 0) b.minZ += CIVIC_RECESS;
  else if (side === 1) b.maxX -= CIVIC_RECESS;
  else if (side === 2) b.maxZ -= CIVIC_RECESS;
  else b.minX += CIVIC_RECESS;
  if (b.roofBox && !inside(b.roofBox, b)) delete b.roofBox;
  b.civic = kind;
  b.front = side;
  const alongX = side === 0 || side === 2;
  const mid = alongX ? (b.minX + b.maxX) / 2 : (b.minZ + b.maxZ) / 2;
  const half = (alongX ? b.maxX - b.minX : b.maxZ - b.minZ) / 2;
  // Nose in, toward the doors' wall, halfway across the forecourt.
  const face = frontOf(b, side);
  const depthAt = face + (ox !== 0 ? ox : oz) * (CIVIC_RECESS / 2 + 0.4);
  const bays: ParkBay[] = [];
  for (let k = 0; bays.length < BAYS[kind]; k++) {
    const off = WALKWAY / 2 + BAY_PITCH / 2 + k * BAY_PITCH;
    if (off + BAY_HALF > half) break;
    for (const s of [-1, 1]) {
      if (bays.length >= BAYS[kind]) break;
      const along = mid + s * off;
      bays.push(alongX ? { x: along, z: depthAt, heading: heading + Math.PI } : { x: depthAt, z: along, heading: heading + Math.PI });
    }
  }
  return alongX ? { x: mid, z, heading, bays } : { x, z: mid, heading, bays };
}

/** The coordinate of a building's face on `side`. */
function frontOf(b: Building, side: number): number {
  return side === 0 ? b.minZ : side === 1 ? b.maxX : side === 2 ? b.maxZ : b.minX;
}

function inside(r: { minX: number; minZ: number; maxX: number; maxZ: number }, b: Building): boolean {
  return r.minX >= b.minX && r.maxX <= b.maxX && r.minZ >= b.minZ && r.maxZ <= b.maxZ;
}
