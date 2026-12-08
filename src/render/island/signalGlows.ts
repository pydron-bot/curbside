/**
 * Low Key's traffic lights as glows: a lamp on the kerb at the end of each
 * signalled lane, lit red, amber or green as the junction runs
 * (world/graphSignals.ts), with a little pool of its colour on the road.
 * No poles or meshes: from overhead the lit lamp is what reads.
 */
import { GLOW, type GlowSprites } from '../glowSprites';
import type { Rect } from '../../world/city';
import type { GraphSignals } from '../../world/graphSignals';
import { laneEdge, type Pose, type RoadGraph } from '../../world/roadGraph';
import { worldUniforms } from '../shaderLib';

const COLOUR = {
  red: [1.6, 0.12, 0.08],
  amber: [1.5, 0.75, 0.05],
  green: [0.1, 1.3, 0.55],
} as const;

export function signalGlows(g: RoadGraph, signals: GraphSignals): (glows: GlowSprites, view: Rect) => void {
  const lamps: Array<{ lane: number; x: number; z: number }> = [];
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  for (let lane = 0; lane < g.edges.length * 2; lane++) {
    if (!signals.signalled(lane)) continue;
    // On the right-hand kerb, at the lane's stop line.
    g.lanePose(lane, g.laneEnd(lane) - 0.5, g.edges[laneEdge(lane)].width / 2 + 0.6, P);
    lamps.push({ lane, x: P.x, z: P.z });
  }
  return (glows, view) => {
    const lit = 0.8 + 0.4 * worldUniforms.uNight.value;
    for (const l of lamps) {
      if (l.x < view.minX - 6 || l.x > view.maxX + 6 || l.z < view.minZ - 6 || l.z > view.maxZ + 6) continue;
      const light = signals.light(l.lane);
      if (!light) continue;
      const [r, gg, b] = COLOUR[light];
      glows.addFlat(l.x, 4.2, l.z, 0, 1.6, 1.6, r * lit * 1.4, gg * lit * 1.4, b * lit * 1.4, GLOW.disc);
      glows.addFlat(l.x, 0.08, l.z, 0, 5, 5, r * lit * 0.18, gg * lit * 0.18, b * lit * 0.18, GLOW.disc);
    }
  };
}
