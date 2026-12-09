/**
 * Decks: the raised roads of a road graph (bridges and overpasses,
 * roadGraph.ts `deck`) as the sim meets them. Anything that moves carries
 * a floor: the height of the surface under it (a deck's, or 0 for the
 * ground). Cars and the player follow the road up a ramp; things on
 * different floors (more than LEVEL_GAP apart) pass over and under each
 * other.
 *
 * Solids: parapets along both kerbs of a raised road, the whole way from
 * the foot of one ramp to the foot of the other, hold whatever's up on it
 * in (`deck`), so in v1 a deck is left only at its ends. From the ground
 * the same parapets are a wall where the deck is too low to pass under
 * (DECK_CLEAR), and the columns under it are solid (`ground`, which joins
 * the island's obstacles). The crowd keeps to the ground: the ramps' low
 * stretches are solid to it (`ramps`). Pure: no three.js.
 */
import { launch, type VehicleState } from '../entities/vehicle';
import type { Obb, Rect } from './city';
import { StaticGrid } from './collision';
import { LEVEL_GAP, type Pose, type RoadGraph, type RoadHit } from './roadGraph';

/** The deck's slab under its road surface, m. */
export const DECK_THICK = 1;
/** Under a deck this high or more there's room to drive and walk, m (lower, its side is a wall). */
export const DECK_CLEAR = 4.2;
/** The parapet along each kerb: this wide, out from the kerb line, and this tall, m. */
export const PARAPET_W = 0.5;
export const PARAPET_H = 0.9;
/** A body whose floor is above this is up on a deck: it meets the decks' solids, not the ground's, m. */
export const DECK_ON = 1;
/** Columns under a deck about this far apart, and their half size, m. */
const COLUMN_EVERY = 24;
const COLUMN_HALF = 0.8;
/** Parapet boxes about this long, m. */
const RAIL_STEP = 4;
/** A floor that falls away by more than this in a step (off a deck's edge) is a drop, m. */
const DROP = 0.4;
/** The crowd may stand on the first and last of a ramp up to this height, m. */
const WALK_UP = 0.35;

export interface DeckColumn {
  x: number;
  z: number;
  /** Facing along the road (the vehicle convention). */
  rot: number;
  hx: number;
  hz: number;
  /** The slab's underside it holds up, m. */
  top: number;
}

export interface DeckPlan {
  /** Solid at ground level: the parapets where the deck is too low to pass under, and the columns. */
  ground: Rect[];
  /** Solid on the decks: every parapet. */
  deck: Rect[];
  /** The ramps' low stretches, kerb to kerb: solid to the crowd. */
  ramps: Rect[];
  columns: DeckColumn[];
}

/** Floor of something that may carry one (0 if not). */
export const floorOf = (s: { floor?: number }): number => s.floor ?? 0;
/** Are two floors on one level (close enough to meet)? */
export const sameLevel = (a: number, b: number): boolean => a - b <= LEVEL_GAP && b - a <= LEVEL_GAP;

function boxRect(b: Obb): Rect & { obb: Obb } {
  const s = Math.abs(Math.sin(b.rot)), c = Math.abs(Math.cos(b.rot));
  const ex = b.hx * c + b.hz * s, ez = b.hx * s + b.hz * c;
  return { minX: b.cx - ex, minZ: b.cz - ez, maxX: b.cx + ex, maxZ: b.cz + ez, obb: b };
}

/** The decks' parapets, ramps and columns, from the graph (at load). */
export function planDecks(g: RoadGraph): DeckPlan {
  const plan: DeckPlan = { ground: [], deck: [], ramps: [], columns: [] };
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const Q: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const hit: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  for (const e of g.raised) {
    const E = g.edges[e];
    const s0 = g.nodes[E.a].radius;
    const s1 = E.length - g.nodes[E.b].radius;
    const n = Math.max(1, Math.round((s1 - s0) / RAIL_STEP));
    const off = E.width / 2 + PARAPET_W / 2;
    for (let i = 0; i < n; i++) {
      const a = s0 + ((s1 - s0) * i) / n;
      const b = s0 + ((s1 - s0) * (i + 1)) / n;
      g.centre(e, a, P);
      g.centre(e, b, Q);
      const mx = (P.x + Q.x) / 2, mz = (P.z + Q.z) / 2;
      const tx = Q.x - P.x, tz = Q.z - P.z;
      const len = Math.hypot(tx, tz) || 1;
      const rot = Math.atan2(tx, tz);
      // Right of travel (a→b) is (−tz, tx).
      const rx = -tz / len, rz = tx / len;
      const low = Math.min(g.heightAt(e, a), g.heightAt(e, b));
      const high = Math.max(g.heightAt(e, a), g.heightAt(e, b));
      for (const side of [-1, 1]) {
        const r = boxRect({ cx: mx + rx * off * side, cz: mz + rz * off * side, hx: PARAPET_W / 2, hz: len / 2 + 0.3, rot });
        plan.deck.push(r);
        if (low < DECK_CLEAR) plan.ground.push(r);
      }
      // Too high to step onto, too low to walk under: the crowd goes round.
      if (high > WALK_UP && low < DECK_CLEAR) plan.ramps.push(boxRect({ cx: mx, cz: mz, hx: E.width / 2 + PARAPET_W, hz: len / 2 + 0.2, rot }));
    }
    // Columns where there's room under, off any road down there (a road or a junction under an overpass stays clear).
    const span = s1 - s0;
    const count = Math.floor(span / COLUMN_EVERY);
    const sides = E.width > 14 ? [-(E.width / 2 - 3), E.width / 2 - 3] : [0];
    for (let k = 1; k <= count; k++) {
      const s = s0 + (span * k) / (count + 1);
      const h = g.heightAt(e, s);
      if (h < DECK_CLEAR) continue;
      g.centre(e, s, P);
      for (const across of sides) {
        const x = P.x - P.tz * across, z = P.z + P.tx * across;
        const under = g.nearest(x, z, 30, hit, 0);
        if (under && (under.node >= 0 || under.dist < g.edges[under.edge].width / 2 + COLUMN_HALF + 1.2)) continue;
        const col: DeckColumn = { x, z, rot: Math.atan2(P.tx, P.tz), hx: COLUMN_HALF, hz: COLUMN_HALF, top: h - DECK_THICK };
        plan.columns.push(col);
        plan.ground.push(boxRect({ cx: x, cz: z, hx: col.hx, hz: col.hz, rot: col.rot }));
      }
    }
  }
  return plan;
}

/**
 * The decks at run time: the solids for whatever's up on one and the
 * crowd's ramps (as grids), and keeping each body's floor.
 */
export class Decks {
  /** Parapets, for bodies up on a deck. */
  readonly deckGrid: StaticGrid;
  /** The ramps' low stretches, for the crowd. */
  readonly rampGrid: StaticGrid;
  /** Any decks at all (else every floor stays 0 and nothing here runs). */
  readonly any: boolean;

  constructor(
    readonly graph: RoadGraph,
    plan: DeckPlan,
  ) {
    this.deckGrid = new StaticGrid(plan.deck);
    this.rampGrid = new StaticGrid(plan.ramps);
    this.any = graph.raised.length > 0;
  }

  /**
   * A car's floor after its step: up and down the ramps with the road;
   * off a deck's edge it drops (flying, from the height it was at). A car
   * in the air keeps its floor unless it's carried out over a lower one.
   */
  ride(s: VehicleState): void {
    if (!this.any) return;
    const was = s.floor ?? 0;
    const f = this.graph.floorAt(s.x, s.z, was);
    if (s.airborne) {
      if (f < was) {
        s.y += was - f;
        s.floor = f;
      }
      return;
    }
    if (f < was - DROP) {
      // Put somewhere else (a respawn, a teleport) rather than run off a deck: just there.
      if (!this.nearDeck(s.x, s.z, was)) {
        s.floor = f;
        return;
      }
      s.y += was - f;
      s.floor = f;
      launch(s, 0);
      return;
    }
    s.floor = f;
  }

  /** Is a deck overhead at (x, z) for someone on floor `floor` (for the view: a hole opens in it)? Not a hot path's worth of work: once a frame. */
  over(x: number, z: number, floor: number): boolean {
    return this.any && this.graph.underDeck(x, z, 1.5, floor + LEVEL_GAP);
  }

  /** Is there a deck at about height `y` within a few metres of (x, z)? */
  private nearDeck(x: number, z: number, y: number): boolean {
    const h = this.graph.nearest(x, z, 12, this.hit, y);
    return h !== null && this.graph.edges[h.edge].deck !== null;
  }

  private readonly hit: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };

  /**
   * Someone on foot: their floor after a step (up and down a ramp with the
   * road). Nobody goes over a parapet: someone found past one (out of a car
   * pulled up against it) is put back inside the kerb.
   */
  stand(p: { x: number; z: number; floor?: number }): void {
    if (!this.any) return;
    const was = p.floor ?? 0;
    let f = this.graph.floorAt(p.x, p.z, was);
    if (f < was - DROP) {
      const g = this.graph;
      const h = g.nearest(p.x, p.z, 12, this.hit, was);
      if (h && h.node < 0 && g.edges[h.edge].deck) {
        const lim = g.edges[h.edge].width / 2 - 0.5;
        if (Math.abs(h.lateral) > lim) {
          g.centre(h.edge, h.s, this.pose);
          const k = h.lateral > 0 ? lim : -lim;
          // Right of a→b is (−tz, tx).
          p.x = this.pose.x - this.pose.tz * k;
          p.z = this.pose.z + this.pose.tx * k;
        }
        f = h.height ?? was;
      }
    }
    p.floor = f;
  }

  private readonly pose: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
}

/** Is a body with this floor up on a deck (it meets the decks' solids, not the ground's)? */
export const upOnDeck = (floor: number): boolean => floor > DECK_ON;
