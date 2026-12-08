/**
 * Low Key's traffic lights lit: the span-wire head over each signalled lane
 * (a `traffic_signal_island` prop, world/islandDressing.ts; its lenses are
 * dark glass) gets a glow on its red, amber or green lens as the junction
 * runs (world/graphSignals.ts), one on its top for the overhead view, and a
 * little pool of its colour on the road at night.
 */
import { GLOW, type GlowSprites } from '../glowSprites';
import type { Rect } from '../../world/city';
import type { GraphSignals } from '../../world/graphSignals';
import { SIGNAL_LENS_Y, signalHead } from '../../world/islandDressing';
import type { Pose, RoadGraph } from '../../world/roadGraph';
import { worldUniforms } from '../shaderLib';

const COLOUR = {
  red: [1.6, 0.12, 0.08],
  amber: [1.5, 0.75, 0.05],
  green: [0.1, 1.3, 0.55],
} as const;

export function signalGlows(g: RoadGraph, signals: GraphSignals): (glows: GlowSprites, view: Rect) => void {
  const heads: Array<{ lane: number; x: number; z: number; fx: number; fz: number; heading: number }> = [];
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  for (let lane = 0; lane < g.edges.length * 2; lane++) {
    if (!signals.signalled(lane)) continue;
    const heading = signalHead(g, lane, P);
    heads.push({ lane, x: P.x, z: P.z, fx: Math.sin(heading), fz: Math.cos(heading), heading });
  }
  return (glows, view) => {
    const night = worldUniforms.uNight.value;
    const lit = 0.8 + 0.4 * night;
    for (const h of heads) {
      if (h.x < view.minX - 6 || h.x > view.maxX + 6 || h.z < view.minZ - 6 || h.z > view.maxZ + 6) continue;
      const light = signals.light(h.lane);
      if (!light) continue;
      const [r, gg, b] = COLOUR[light];
      const y = SIGNAL_LENS_Y[light === 'red' ? 0 : light === 'amber' ? 1 : 2];
      // On the lens, facing the traffic; then a smaller one on top for the camera overhead.
      glows.addFlat(h.x + h.fx * 0.3, y, h.z + h.fz * 0.3, h.heading, 0.9, 0.9, r * lit * 1.3, gg * lit * 1.3, b * lit * 1.3, GLOW.disc);
      glows.addFlat(h.x, 6.05, h.z, 0, 0.8, 0.8, r * lit, gg * lit, b * lit, GLOW.disc);
      if (night > 0.05) glows.addFlat(h.x + h.fx * 2, 0.08, h.z + h.fz * 2, 0, 5, 5, r * night * 0.25, gg * night * 0.25, b * night * 0.25, GLOW.disc);
    }
  };
}
