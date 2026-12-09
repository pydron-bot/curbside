/**
 * Where the free-roam activities live: the safehouse (the shop), the
 * export garage's bay, the payphones that ring with story missions and
 * the frenzy tokens. The map's content says where (game/content.ts: the
 * City's from maps/cityContent.json, a map file's its own), so the
 * markers, the radar and the rules agree; a map without one has none. The
 * City's map edits (W3-D) can move the safehouse, payphones and frenzy
 * tokens (not remove them: jobs ring the phones, the shop is the
 * safehouse, and the frenzies count toward 100%); `edits` defaults to the
 * map this page plays.
 */
import { cornerPoint } from '../../systems/crowd';
import { core, type City } from '../../world/city';
import { bayFor, placeSprayShops, type SprayShop } from '../../world/landmarks';
import { landmarkEdit, type MapEdits } from '../../world/mapEdits';
import { ACTIVE_MAP, onActiveMap } from '../../world/shippedMap';
import { addedSpots, editSpot } from '../../world/spotEdits';
import { content, type Spot } from '../content';

export type { Spot } from '../content';

/**
 * A point on the pavement path round block (bx, bz): along edge `edge`
 * (0 north, 1 east, 2 south, 3 west, clockwise from the NW corner), `t` of
 * the way from its start corner.
 */
export function pavement(bx: number, bz: number, edge: number, t: number): { x: number; z: number } {
  const a = cornerPoint(bx, bz, edge);
  const b = cornerPoint(bx, bz, edge + 1);
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

/** `pavement` round core block (bx, bz): the same place in a bigger city. */
export function corePavement(bx: number, bz: number, edge: number, t: number): { x: number; z: number } {
  return pavement(core(bx), core(bz), edge, t);
}

/** The safehouse door (where the map edits moved it), or null on a map without one. */
export function placeSafehouse(edits: MapEdits = ACTIVE_MAP): Spot | null {
  const s = content().safehouse;
  return s ? editSpot({ id: 'safehouse', x: s.x, z: s.z }, edits, false) : null;
}

/** The safehouse door in the map this page plays (a live binding: it follows setActiveMap). */
export let SAFEHOUSE: Spot | null = placeSafehouse();
onActiveMap((edits) => (SAFEHOUSE = placeSafehouse(edits)));

export function placePayphones(edits: MapEdits = ACTIVE_MAP): Spot[] {
  // A phone the edits remove is gone (the checks make sure no job still rings it).
  const phones = content().payphones.flatMap((p) => editSpot({ ...p }, edits, true) ?? []);
  // Round 3: payphones the map adds (`phone-<n>`), after the map's own.
  for (const s of addedSpots(edits, 'phone')) phones.push({ id: s.id, x: s.x!, z: s.z! });
  return phones;
}

export function placeFrenzyTokens(edits: MapEdits = ACTIVE_MAP): Spot[] {
  const tokens = content().frenzies.map((f) => editSpot({ id: f.id, x: f.x, z: f.z }, edits, false)!);
  // Round 3: the map's own frenzies (`fz-<n>`, frenzies.ts frenzyList), after the content's.
  for (const s of addedSpots(edits, 'frenzy')) tokens.push({ id: s.id, x: s.x!, z: s.z! });
  return tokens;
}

/**
 * The export garage: the content's drive-in bay (the same shape as a spray
 * bay, see landmarks.ts), or the bay on the block the City's map edits move
 * it to; null on a map without one.
 */
export function placeDocks(city: City): SprayShop | null {
  const bay = content().docks;
  if (!bay) return null;
  // Moved by the map edits (round 3): that block's bay, if it's an open lot with room and no spray bay.
  return docksAt(city) ?? { ...bay };
}

/** The docks' bay on the block the map edits move it to, or null (no edit, or it doesn't fit there: the checks say why). */
function docksAt(city: City): SprayShop | null {
  const e = landmarkEdit(city.edits, 'docks');
  if (!e) return null;
  const taken = new Set(placeSprayShops(city).map((s) => s.id));
  const b = city.blocks.find((q) => q.bx === core(e.at[0]) && q.bz === core(e.at[1]));
  if (!b || b.kind === 'buildings') return null;
  const bay = bayFor(b.bx, b.bz, city);
  return bay && !taken.has(bay.id) ? { ...bay, id: 'docks' } : null;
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
