/**
 * Weapon, ammo, armour and health crates on the sidewalks (placed by
 * world/islandExtras.ts from the map's seed or its file, so they're in the
 * same places every game); taken crates respawn. Grenades, molotovs and
 * above all rockets are rare.
 */
import { WEAPONS, type WeaponKind } from '../systems/weapons';

export type PickupKind = WeaponKind | 'health' | 'armour' | 'ammo';

export interface Pickup {
  x: number;
  z: number;
  kind: PickupKind;
  /** Sim time when it comes back, or 0 if it's available. */
  respawnAt: number;
}

export const PICKUP_RADIUS = 1.4;
export const PICKUP_RESPAWN = 30;
export const HEALTH_PICKUP = 50;
export const ARMOUR_PICKUP = 50;

const KINDS: Array<[PickupKind, number]> = [
  ['pistol', 0.14],
  ['smg', 0.12],
  ['shotgun', 0.11],
  ['health', 0.12],
  ['armour', 0.09],
  ['ammo', 0.1],
  ['grenade', 0.06],
  ['molotov', 0.05],
  ['rocket', 0.04],
  ['horn', 0.05],
  ['taser', 0.04],
  ['stinger', 0.04],
  ['smoke', 0.04],
];

/** Every kind a crate can be (the map file's added pickups pick from these: mapEdits PICKUP_ITEMS). */
export const PICKUP_KINDS: readonly PickupKind[] = KINDS.map(([k]) => k);

/** The feed line for picking one up. */
export function pickupLabel(kind: PickupKind): string {
  if (kind === 'health') return '+ HEALTH';
  if (kind === 'armour') return '+ ARMOUR';
  if (kind === 'ammo') return '+ AMMO';
  return `+ ${WEAPONS[kind].label}`;
}

/** A crate's kind, by the city's odds. */
export function pickKind(rand: () => number): PickupKind {
  let r = rand();
  for (const [k, w] of KINDS) if ((r -= w) <= 0) return k;
  return 'pistol';
}

/** The available pickup within reach of (x, z), if any. */
export function pickupAt(pickups: Pickup[], x: number, z: number): Pickup | null {
  // Squared distances: this runs over every crate each step (Math.hypot isn't inlined).
  for (const p of pickups) {
    if (p.respawnAt !== 0) continue;
    const dx = p.x - x;
    const dz = p.z - z;
    if (dx * dx + dz * dz < PICKUP_RADIUS * PICKUP_RADIUS) return p;
  }
  return null;
}

/** Bring back crates whose respawn time has passed. */
export function respawnPickups(pickups: Pickup[], now: number): void {
  for (const p of pickups) if (p.respawnAt > 0 && now >= p.respawnAt) p.respawnAt = 0;
}
