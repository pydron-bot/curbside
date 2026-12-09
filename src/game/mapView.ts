/**
 * The map editors' 2D view (the grid's ui/mapEditor.ts and the graph's
 * ui/graphEditor.ts): world metres to canvas pixels, north up. Pure.
 */
export type Point = { x: number; z: number };

/** The 2D view: centred on (cx, cz) world m, `scale` CSS px per m, over a width × height CSS px canvas (north up: +z down the screen). */
export interface MapView {
  cx: number;
  cz: number;
  scale: number;
  width: number;
  height: number;
}

export const SCALE_MIN = 0.25;
export const SCALE_MAX = 12;

export function toScreen(v: MapView, x: number, z: number): { sx: number; sy: number } {
  return { sx: v.width / 2 + (x - v.cx) * v.scale, sy: v.height / 2 + (z - v.cz) * v.scale };
}

export function toWorld(v: MapView, sx: number, sy: number): Point {
  return { x: v.cx + (sx - v.width / 2) / v.scale, z: v.cz + (sy - v.height / 2) / v.scale };
}

/** Zoom by `factor` keeping the world point under (sx, sy) where it is. */
export function zoomAt(v: MapView, sx: number, sy: number, factor: number): void {
  const before = toWorld(v, sx, sy);
  v.scale = Math.min(SCALE_MAX, Math.max(SCALE_MIN, v.scale * factor));
  const after = toWorld(v, sx, sy);
  v.cx += before.x - after.x;
  v.cz += before.z - after.z;
}

/** Drag the map by (dx, dy) px, keeping its centre within `extent` m of (ox, oz) (the origin by default). */
export function panBy(v: MapView, dx: number, dy: number, extent: number, ox = 0, oz = 0): void {
  v.cx = Math.max(ox - extent, Math.min(ox + extent, v.cx - dx / v.scale));
  v.cz = Math.max(oz - extent, Math.min(oz + extent, v.cz - dy / v.scale));
}

/** Fit a square of half-size `extent` m round the origin into the view. */
export function fitView(v: MapView, extent: number): void {
  v.cx = v.cz = 0;
  v.scale = Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.min(v.width, v.height) / (2 * extent)));
}

/** Fit a box (world m, with `pad` m round it) into the view. */
export function fitBox(v: MapView, box: { minX: number; minZ: number; maxX: number; maxZ: number }, pad = 40): void {
  v.cx = (box.minX + box.maxX) / 2;
  v.cz = (box.minZ + box.maxZ) / 2;
  const w = Math.max(1, box.maxX - box.minX + 2 * pad);
  const h = Math.max(1, box.maxZ - box.minZ + 2 * pad);
  v.scale = Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.min(v.width / w, v.height / h)));
}
