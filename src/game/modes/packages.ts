/**
 * HIDDEN PACKAGES: spinning green parcels (the City's 40) tucked down
 * alleys, in park interiors and in plaza corners, the same places every game. Each pays
 * $100; every tenth unlocks a permanent perk. They don't show on the radar
 * unless the scanner has been bought at the shop. Pure logic, unit-tested.
 *
 * Where they are is the map's content (PACKAGE_SPOTS), so the save, which
 * keeps found packages by index, stays right.
 */
import { content } from '../content';

export interface HiddenPackage {
  /** Its place in the save's list (and its id, `pkg-<index>`). */
  index: number;
  x: number;
  z: number;
  where: 'alley' | 'park' | 'plaza';
}

export const PACKAGE_PAY = 100;
/** Reach to pick one up, m: on foot, and from a car. */
export const PACKAGE_REACH_FOOT = 1.5;
export const PACKAGE_REACH_CAR = 2.6;

/** Perks for every tenth package: [packages needed, unlock id, what the feed says]. */
export const PACKAGE_PERKS: ReadonlyArray<readonly [number, string, string]> = [
  [10, 'perk-pistol', 'EVERY LIFE STARTS WITH A PISTOL'],
  [20, 'perk-banker', 'BANKED CHAINS PAY 25% MORE'],
  [30, 'perk-smg', 'EVERY LIFE STARTS WITH AN SMG'],
  [40, 'perk-firstaid', 'HEALTH REFILLS WHEN YOU LIE LOW'],
];

/** The perk unlocked by finding the `found`-th package, if any. */
export function perkFor(found: number): (typeof PACKAGE_PERKS)[number] | null {
  return PACKAGE_PERKS.find((p) => p[0] === found) ?? null;
}

/** Where the packages are, by index: the map's content. */
export const PACKAGE_SPOTS: ReadonlyArray<readonly [number, number, HiddenPackage['where']]> = content().packages.map((p) => [p.x, p.z, p.where] as const);
/** How many the map hides (the City 40): the perks and 100% count against it. */
export const PACKAGE_COUNT = PACKAGE_SPOTS.length;

/** A package's map id. */
export const packageId = (index: number): string => `pkg-${index}`;

/** The map's packages, by index. */
export function placePackages(): HiddenPackage[] {
  return PACKAGE_SPOTS.map(([x, z, where], index) => ({ index, x, z, where }));
}

/** Package indices a save may keep: the map's. */
export function knownPackageIndices(): number[] {
  return placePackages().map((p) => p.index);
}
