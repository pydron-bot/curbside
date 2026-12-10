/**
 * The whole map drawn once into an offscreen canvas for the radar (the
 * map's painter: ui/islandMap.ts). The radar then just copies the part
 * around the player each redraw, so the map costs nothing per frame.
 */
import { WORLD_LIMIT, type Building } from '../world/city';
import type { District } from '../world/districts';

/** Dark ground drawn beyond the walls, m. */
export const MAP_MARGIN = 30;
/** The map canvas's side is kept to this, px (a bigger city, W3-A, draws a little coarser rather than a 40 MB canvas). */
const MAP_MAX_PX = 2048;
/** Half the map's extent in metres (it's centred on the world origin): the map's bounds (useMapPainter). */
export let MAP_EXTENT = WORLD_LIMIT + MAP_MARGIN;
/** Map resolution: about native for a ~100 px radar at 2x showing ±60 m (1.5 for the core city). */
export let MAP_PX_PER_M = Math.min(1.5, MAP_MAX_PX / (2 * MAP_EXTENT));

const OUTSIDE = '#090b10';

/** Radar hue per district (the city's own, wobbly borders and all), so each part of town reads differently. */
export const DISTRICT_HUE: Readonly<Record<District, number>> = {
  downtown: 285, // violet
  arts: 185, // NE teal
  industrial: 215, // SE blue
  oldtown: 32, // NW amber
  residential: 345, // SW rose
};

/** The map's painter (ui/islandMap.ts), drawing in world metres. */
let painter: ((ctx: CanvasRenderingContext2D) => void) | null = null;

/** Draw the map with `paint`, over `half` m either side of the origin (set once, at boot). */
export function useMapPainter(paint: (ctx: CanvasRenderingContext2D) => void, half: number): void {
  painter = paint;
  MAP_EXTENT = half + MAP_MARGIN;
  MAP_PX_PER_M = Math.min(1.5, MAP_MAX_PX / (2 * MAP_EXTENT));
}

export function renderCityMap(pxPerM = MAP_PX_PER_M): HTMLCanvasElement {
  const size = Math.ceil(MAP_EXTENT * 2 * pxPerM);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.fillStyle = OUTSIDE;
  ctx.fillRect(0, 0, size, size);
  // World metres from here on: (x, z) → canvas (x, z), origin at the centre.
  ctx.setTransform(pxPerM, 0, 0, pxPerM, MAP_EXTENT * pxPerM, MAP_EXTENT * pxPerM);
  painter?.(ctx);
  return canvas;
}

/** The city's buildings on the radar: district tints, taller lighter (a map file's city too, ui/islandMap.ts). */
export function paintBuildings(ctx: CanvasRenderingContext2D, buildings: readonly Building[]): void {
  for (const bd of buildings) {
    const hue = DISTRICT_HUE[bd.district];
    // Taller buildings read lighter, like roofs catching the sun; the
    // district shows as a gentle tint, not a colour wash.
    const light = 36 + Math.min(1, bd.height / 12) * 14 + bd.tint * 6;
    ctx.fillStyle = `hsl(${hue} 13% ${light.toFixed(0)}%)`;
    ctx.fillRect(bd.minX, bd.minZ, bd.maxX - bd.minX, bd.maxZ - bd.minZ);
    ctx.strokeStyle = `hsl(${hue} 22% ${(light + 14).toFixed(0)}%)`;
    ctx.lineWidth = 0.6;
    ctx.strokeRect(bd.minX + 0.3, bd.minZ + 0.3, bd.maxX - bd.minX - 0.6, bd.maxZ - bd.minZ - 0.6);
  }
}
