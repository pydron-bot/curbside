/**
 * How busy the walks are by the roads they run beside (Northridge): a town
 * street keeps its crowd, a country road (gravel, dirt, the highway out of
 * town) gets a walker now and then. A coarse grid of the share round each
 * spot, from the walks' points, read where the crowd spawns and round the
 * player (game/population.ts: the crowd's size and where it spawns). The
 * barks read it too: town talk stays off the country roads (game/barks.ts).
 * Pure; null on a map with no country roads, which keeps its crowd as it was.
 */
import { ruralRoad, type RoadGraph } from '../world/roadGraph';
import type { Walks } from './sidewalks';

/** A country road's share of a town street's walkers. */
export const COUNTRY_WALKERS = 0.06;
/** The grid's cell, m; each reads its 3×3 round it, so the share eases over ~100 m. */
const CELL = 64;

/** The share at (x, z), 0..1: 1 among town streets, COUNTRY_WALKERS out on the country roads (and off every road). */
export type WalkerShare = (x: number, z: number) => number;

export function walkerShare(walks: Walks, g: RoadGraph): WalkerShare | null {
  if (!g.edges.some((e) => ruralRoad(e.kind))) return null;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const w of walks.walks) {
    for (let i = 0; i < w.xs.length; i++) {
      x0 = Math.min(x0, w.xs[i]);
      x1 = Math.max(x1, w.xs[i]);
      z0 = Math.min(z0, w.zs[i]);
      z1 = Math.max(z1, w.zs[i]);
    }
  }
  if (x0 > x1) return () => COUNTRY_WALKERS;
  const cols = Math.floor((x1 - x0) / CELL) + 1;
  const rows = Math.floor((z1 - z0) / CELL) + 1;
  const sum = new Float32Array(cols * rows);
  const count = new Float32Array(cols * rows);
  for (const w of walks.walks) {
    const share = ruralRoad(g.edges[w.edge].kind) ? COUNTRY_WALKERS : 1;
    for (let i = 0; i < w.xs.length; i++) {
      const k = Math.floor((w.zs[i] - z0) / CELL) * cols + Math.floor((w.xs[i] - x0) / CELL);
      sum[k] += share;
      count[k]++;
    }
  }
  // Each cell the mean of its 3×3 (no walks there: the country's).
  const share = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let s = 0, n = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
          s += sum[rr * cols + cc];
          n += count[rr * cols + cc];
        }
      }
      share[r * cols + c] = n > 0 ? s / n : COUNTRY_WALKERS;
    }
  }
  // Bilinear between the cells' middles.
  return (x, z) => {
    const fx = Math.min(cols - 1, Math.max(0, (x - x0) / CELL - 0.5));
    const fz = Math.min(rows - 1, Math.max(0, (z - z0) / CELL - 0.5));
    const c = Math.min(cols - 2, Math.floor(fx)), r = Math.min(rows - 2, Math.floor(fz));
    if (c < 0 || r < 0) return share[Math.round(fz) * cols + Math.round(fx)];
    const tx = fx - c, tz = fz - r;
    const i = r * cols + c;
    const a = share[i] + (share[i + 1] - share[i]) * tx;
    const b = share[i + cols] + (share[i + cols + 1] - share[i + cols]) * tx;
    return a + (b - a) * tz;
  };
}
