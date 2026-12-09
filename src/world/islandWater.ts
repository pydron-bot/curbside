/**
 * Where Low Key's sea is deep enough to sink a car or set someone swimming:
 * past the shore's edge, but not on a road over the water (a causeway, a
 * bridge's deck) or a pier's deck. By level: under a bridge it's still
 * water; up on it (`y`, the floor someone's on) it's dry.
 * Pure (no three.js); the field is the coast's baked distance (islandField.ts).
 */
import { coastDistance, type IslandField } from './islandField';
import type { LowKeyIsland } from './lowKey';

/** Into the sea this far past the shoreline before the water takes you, m (the surf is wadeable). */
export const SHORE_GRACE = 0.8;
/** A car drives through the shallows: it only goes under this far out past the shoreline, m (about where the sand stops showing through). */
export const CAR_DEPTH = 6;
/** The top of a pier's deck over the water, m: where you stand on one. */
export const DECK_TOP = 0.75;

export interface IslandWater {
  /** Is (x, z) water you swim in (for someone on floor `y`: 0, the ground's, unless given)? */
  wet(x: number, z: number, y?: number): boolean;
  /** Is (x, z) deep enough to sink a car (past the shallows), on floor `y`? */
  deep(x: number, z: number, y?: number): boolean;
  /** Is (x, z) on a pier's deck (stand DECK_TOP up)? */
  deck(x: number, z: number): boolean;
  /** Signed distance to the coast, m (+ on land): for steering a swimmer back. */
  shore(x: number, z: number): number;
  /** How far out to sea, m, to the nearest place to climb out: the coast, a causeway or a pier (≤ 0 ashore). */
  offshore(x: number, z: number): number;
}

export function islandWater(island: LowKeyIsland, field: IslandField): IslandWater {
  const g = island.graph;
  // Roads that run out over the water (any centreline sample off the land): dry where their road is.
  const overWater = new Uint8Array(g.edges.length);
  let anyOver = false;
  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    for (let i = 0; i < E.xs.length; i++) {
      if (coastDistance(field, E.xs[i], E.zs[i]) >= 0) continue;
      overWater[e] = 1;
      anyOver = true;
      break;
    }
  }
  // Pier decks as boxes: centre, half sizes, facing (local +z out to sea).
  const decks = island.piers.map((p) => {
    const mid = (p.length - 1) / 2;
    return { cx: p.x + Math.sin(p.rot) * mid, cz: p.z + Math.cos(p.rot) * mid, hx: p.width / 2 + 0.3, hz: (p.length + 1) / 2, s: Math.sin(p.rot), c: Math.cos(p.rot) };
  });
  const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  const onDeck = (x: number, z: number): boolean => {
    for (const d of decks) {
      const dx = x - d.cx, dz = z - d.cz;
      // Local +x is (c, −s), +z is (s, c).
      if (Math.abs(dx * d.c - dz * d.s) <= d.hx && Math.abs(dx * d.s + dz * d.c) <= d.hz) return true;
    }
    return false;
  };
  /** Distance from (x, z) to the nearest pier deck's edge, m. */
  const toDeck = (x: number, z: number): number => {
    let best = Infinity;
    for (const d of decks) {
      const dx = x - d.cx, dz = z - d.cz;
      const ox = Math.max(0, Math.abs(dx * d.c - dz * d.s) - d.hx);
      const oz = Math.max(0, Math.abs(dx * d.s + dz * d.c) - d.hz);
      best = Math.min(best, Math.hypot(ox, oz));
    }
    return best;
  };
  const onCauseway = (x: number, z: number, y: number): boolean => {
    if (!anyOver) return false;
    const h = g.nearest(x, z, 20, hit, y);
    if (!h) return false;
    if (h.node >= 0) return true;
    // A little over the edge still holds (the barrier's lip).
    return overWater[h.edge] === 1 && h.dist <= g.edges[h.edge].width / 2 + 0.6;
  };
  return {
    wet(x, z, y = 0) {
      return coastDistance(field, x, z) < -SHORE_GRACE && !onDeck(x, z) && !onCauseway(x, z, y);
    },
    deep(x, z, y = 0) {
      return coastDistance(field, x, z) < -CAR_DEPTH && !onDeck(x, z) && !onCauseway(x, z, y);
    },
    deck: onDeck,
    shore(x, z) {
      return coastDistance(field, x, z);
    },
    offshore(x, z) {
      let d = Math.min(-coastDistance(field, x, z), toDeck(x, z));
      // A causeway's road is somewhere to climb out too (land roads are never nearer than the coast).
      if (d > 0 && anyOver) {
        // Capped: past the shark's waters, nearer or further makes no odds.
        const h = g.nearest(x, z, Math.min(d, 70) + 10, hit);
        if (h) d = Math.min(d, h.dist - (h.node >= 0 ? 0 : g.edges[h.edge].width / 2));
      }
      return d;
    },
  };
}
