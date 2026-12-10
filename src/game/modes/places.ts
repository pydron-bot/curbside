/**
 * Where the free-roam activities live: the safehouse (the shop), the
 * export garage's bay, the payphones that ring with story missions and
 * the frenzy tokens. The map's content says where (game/content.ts: the
 * City's from maps/cityContent.json, a map file's its own), so the
 * markers, the radar and the rules agree; a map without one has none.
 */
import type { City } from '../../world/city';
import type { SprayShop } from '../../world/landmarks';
import { content, type Spot } from '../content';

export type { Spot } from '../content';

/** The safehouse door, or null on a map without one. */
export function placeSafehouse(): Spot | null {
  const s = content().safehouse;
  return s ? { id: 'safehouse', x: s.x, z: s.z } : null;
}

/** The safehouse door in the map this page plays. */
export const SAFEHOUSE: Spot | null = placeSafehouse();

export function placePayphones(): Spot[] {
  return content().payphones.map((p) => ({ ...p }));
}

export function placeFrenzyTokens(): Spot[] {
  return content().frenzies.map((f) => ({ id: f.id, x: f.x, z: f.z }));
}

/** The export garage: the content's drive-in bay (the same shape as a spray bay, see landmarks.ts), or null on a map without one. */
export function placeDocks(_city?: City): SprayShop | null {
  const bay = content().docks;
  return bay ? { ...bay } : null;
}

/** The tow side job's yard (the content's, following the docks where it stands by them), or null. */
export function placeYard(city: City): { x: number; z: number } | null {
  const c = content();
  const y = c.places.find((p) => p.role === 'yard');
  if (!y) return null;
  const by = y.at ? c.places.find((p) => p.id === y.at) : undefined;
  if (by?.role === 'exports' && !y.off) {
    const d = placeDocks(city);
    if (d) return { x: d.x, z: d.z };
  }
  return { x: y.x, z: y.z };
}
