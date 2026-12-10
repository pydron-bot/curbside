/**
 * A graph map on the radar (and the teleport map): the sea, the land, sand
 * and lakes, sidewalks and roads along their curves, building footprints and
 * piers, in the radar's dark neon palette. Painted once (cityMap.ts's
 * useMapPainter), in world metres.
 */
import { SIDEWALK_W, landKind, obbCorners, type LowKeyIsland } from '../world/lowKey';
import type { Building } from '../world/city';
import type { SurfaceKind } from '../world/mapFile';
import { paintBuildings } from './cityMap';

const SEA = '#0b1b33';
const SHALLOW = '#123257';
const LAND = '#1d3326';
const SAND = '#5a5040';
const ASPHALT = '#211f30';
const WALK = '#4a4560';
const LANE = 'rgba(255, 46, 136, 0.3)';
const LOT = '#2d2a3c';
const SHOP = '#3b2f4f';
const WOOD = '#5b4636';
/** Loose roads on the radar, lighter than the ground round them. */
const LOOSE: Readonly<Record<'gravel' | 'dirt', string>> = { gravel: '#7a7264', dirt: '#6e5a42' };
/** Each ground's fill (the city's as the grid radar's: cityMap.ts). */
const GROUND: Readonly<Record<SurfaceKind, string>> = { land: LAND, sand: SAND, water: SHALLOW, paved: LOT, park: '#2c5a37', plaza: '#6a6153', carpark: '#6a6153', waste: '#4a4236', woods: '#22402a', meadow: '#3c5a32', gravel: '#4e4a44', dirt: '#4c3d2e', mountain: '#3a3848', gorge: '#0d0c12' };
/** A city's trees (its map's tree props), as the grid radar drew its parks' trees. */
const TREE = '#20442a';
const TREE_KINDS = new Set(['tree_round', 'tree_tall', 'palm']);
/** A tree's dot, m across (scaled with the tree). */
const TREE_R = 1.4;

/** `buildings`: the map's city buildings (world/cityLots.ts), painted as the grid radar paints the City's. */
export function islandMapPainter(island: LowKeyIsland, buildings: readonly Building[] = []): (ctx: CanvasRenderingContext2D) => void {
  return (ctx) => {
    ctx.fillStyle = SEA;
    ctx.fillRect(-5000, -5000, 10000, 10000);
    const poly = (pts: ArrayLike<number>) => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 2) (i === 0 ? ctx.moveTo : ctx.lineTo).call(ctx, pts[i], pts[i + 1]);
      ctx.closePath();
    };
    // The shallows round every shore, then the shapes in order: land, sand on it, water cut out of it.
    ctx.strokeStyle = SHALLOW;
    ctx.lineWidth = 26;
    ctx.lineJoin = 'round';
    for (const s of island.shapes) {
      if (!landKind(s.kind)) continue;
      poly(s.poly);
      ctx.stroke();
    }
    for (const s of island.shapes) {
      poly(s.poly);
      ctx.fillStyle = GROUND[s.kind];
      ctx.fill();
    }

    const g = island.graph;
    const P = { x: 0, z: 0, tx: 0, tz: 1 };
    const trace = (e: number) => {
      const E = g.edges[e];
      ctx.beginPath();
      for (let s = 0; ; s = Math.min(E.length, s + 4)) {
        g.centre(e, s, P);
        if (s === 0) ctx.moveTo(P.x, P.z);
        else ctx.lineTo(P.x, P.z);
        if (s >= E.length) break;
      }
    };
    ctx.lineCap = 'round';
    // Gravel and dirt roads (Northridge's) have verges, not pavements, and no lane line: their own browns.
    const loose = (e: number) => LOOSE[g.edges[e].kind as 'gravel' | 'dirt'] as string | undefined;
    for (const [width, colour] of [
      [(e: number) => (loose(e) ? 0 : g.edges[e].width + (g.edges[e].kind === 'causeway' || g.edges[e].deck ? 0 : SIDEWALK_W * 2)), () => WALK],
      [(e: number) => g.edges[e].width, (e: number) => loose(e) ?? ASPHALT],
    ] as const) {
      for (let e = 0; e < g.edges.length; e++) {
        if (width(e) <= 0) continue;
        ctx.strokeStyle = colour(e);
        ctx.lineWidth = width(e);
        trace(e);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = LANE;
    ctx.lineWidth = 0.8;
    for (let e = 0; e < g.edges.length; e++) {
      if (loose(e)) continue;
      trace(e);
      ctx.stroke();
    }

    // Car parks, then the buildings over them.
    ctx.fillStyle = ASPHALT;
    for (const p of island.pads) fillBox(ctx, p.x, p.z, p.w / 2, p.d / 2, p.rot);
    for (const l of island.lots) {
      if (l.style) continue;
      ctx.fillStyle = l.kind === 'shop' || l.kind === 'motel' || l.kind === 'boathouse' ? SHOP : LOT;
      fillBox(ctx, l.x, l.z, l.w / 2, l.d / 2, l.rot);
    }
    paintBuildings(ctx, buildings);
    if (buildings.length) {
      ctx.fillStyle = TREE;
      for (const p of island.props) {
        if (!TREE_KINDS.has(p.kind)) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.z, TREE_R * p.scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = WOOD;
    for (const p of island.piers) {
      const fx = Math.sin(p.rot), fz = Math.cos(p.rot);
      fillBox(ctx, p.x + (fx * p.length) / 2, p.z + (fz * p.length) / 2, p.width / 2, p.length / 2, p.rot);
    }
  };
}

function fillBox(ctx: CanvasRenderingContext2D, cx: number, cz: number, hx: number, hz: number, rot: number): void {
  const c = obbCorners({ cx, cz, hx, hz, rot });
  ctx.beginPath();
  ctx.moveTo(c[0], c[1]);
  for (let i = 2; i < 8; i += 2) ctx.lineTo(c[i], c[i + 1]);
  ctx.closePath();
  ctx.fill();
}
