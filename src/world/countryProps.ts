/**
 * forest.glb's models that a map file places (Northridge: docs/systems/northridge.md
 * *Models*; docs/BLENDER_TODO.md §17): the junkyard, the kerbside, the
 * town's, mill's and farm's pieces and the big rocks. Which family draws
 * them, what's solid (boxes in the model's frame, before its scale) and
 * what a car knocks flying. Pure data.
 */

/** Drawn in the street family. */
export const COUNTRY_STREET_KINDS = [
  'chainlink_fence',
  'yard_gate',
  'delineator',
  'split_rail_fence',
  'guard_rail',
  'mailbox_rural',
  'mailbox_row',
  'deer_sign',
  'wood_sign',
  'log_pile',
  'bear_bin',
  'picnic_table',
  'tent',
  'campfire',
  'outhouse',
  'chainsaw_bear',
  'hay_bale',
  'gas_pump',
  'lumber_stack',
  'stump_cut',
] as const;

/** Drawn in the landmarks family (big pieces, and the mountains' foot: world/mountainFoot.ts). */
export const COUNTRY_LANDMARK_KINDS = [
  'car_stack',
  'car_wreck',
  'car_crusher',
  'scrap_pile',
  'gas_canopy',
  'church_steeple',
  'water_tower',
  'welcome_sign',
  'sawmill',
  'wigwam_burner',
  'log_deck',
  'barn',
  'silo',
  'boulder_l',
  'rock_cluster',
  'rock_slab',
  'cliff_face',
  'cliff_face_b',
  'talus',
  'crag',
] as const;

export const COUNTRY_PROP_KINDS = [...COUNTRY_STREET_KINDS, ...COUNTRY_LANDMARK_KINDS] as const;
export type CountryPropKind = (typeof COUNTRY_PROP_KINDS)[number];

/** A solid box in a model's frame: centre x, z and half sizes x, z, m. */
type Box = readonly [number, number, number, number];
const posts = (xs: readonly number[], zs: readonly number[], h: number): Box[] => xs.flatMap((x) => zs.map((z) => [x, z, h, h] as const));

/** What stops a car, per kind (from the §17 notes' sizes). Fences and gates leave the yard's way in open. */
export const COUNTRY_SOLIDS: Readonly<Partial<Record<CountryPropKind, readonly Box[]>>> = {
  car_stack: [[0, 0, 1.0, 2.25]],
  car_wreck: [[0, 0, 0.9, 2.25]],
  car_crusher: [[0, 0, 4, 1.5]],
  scrap_pile: [[0, 0, 2.4, 2.0]],
  chainlink_fence: [[0, 0, 2, 0.12]],
  guard_rail: [[0, 0, 2, 0.15]],
  outhouse: [[0, 0, 0.6, 0.6]],
  log_pile: [[0, 0, 1.2, 0.4]],
  hay_bale: [[0, 0, 0.8, 0.75]],
  gas_pump: [[0, 0, 0.4, 0.25]],
  lumber_stack: [[0, 0, 3, 1.2]],
  gas_canopy: posts([-4.5, 4.5], [-2, 2], 0.25),
  church_steeple: [[0, 0, 2, 2]],
  water_tower: posts([-3.1, 3.1], [-3.1, 3.1], 0.35),
  welcome_sign: posts([-2.7, 2.7], [0], 0.35),
  sawmill: [...posts([-14.5, -7.25, 0, 7.25, 14.5], [-6.8, 6.8], 0.25), [0, 0, 12, 0.9]],
  wigwam_burner: [[0, 0, 3.4, 3.4]],
  log_deck: [[0, 0, 6, 2.8]],
  barn: [[0, 0, 6, 9]],
  silo: [[0, 0, 1.8, 1.8]],
  boulder_l: [[0, 0, 1.4, 1.4]],
  rock_cluster: [[0, 0, 1.7, 1.7]],
  crag: [[0, 0, 2.6, 2.6]],
};

/** Knocked flying by a car (the circle's radius, m), as the street furniture. */
export const COUNTRY_KNOCK: Readonly<Partial<Record<CountryPropKind, number>>> = {
  delineator: 0.15,
  split_rail_fence: 1.0,
  mailbox_rural: 0.3,
  mailbox_row: 0.9,
  deer_sign: 0.25,
  bear_bin: 0.6,
  picnic_table: 0.9,
  chainsaw_bear: 0.4,
};

/** How far round a prop's origin the forest keeps clear (half sizes x, z before its scale), m; small things 1.5. */
export function countryFootprint(kind: string): readonly [number, number] {
  const boxes = COUNTRY_SOLIDS[kind as CountryPropKind];
  if (!boxes) return [1.5, 1.5];
  let hx = 1.5, hz = 1.5;
  for (const [x, z, bx, bz] of boxes) {
    hx = Math.max(hx, Math.abs(x) + bx);
    hz = Math.max(hz, Math.abs(z) + bz);
  }
  return [hx, hz];
}
