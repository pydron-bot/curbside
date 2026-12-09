/**
 * Traffic lights at a road graph's signal junctions (Low Key's crossroads).
 * Each junction's arms fall into two groups by axis (an arm and the one
 * roughly opposite it go together); the groups take turns: green, amber,
 * then red with an all-red gap before the other goes. Each junction runs
 * its own offset so the town's lights don't change in step. Pure: the sim
 * advances `time`; drivers and the lamps read `light(lane)`, people on
 * foot `walkLeft(lane)`.
 */
import type { Pose, RoadGraph } from './roadGraph';

export type Light = 'green' | 'amber' | 'red';

export const GREEN_SECONDS = 11;
export const AMBER_SECONDS = 3;
export const ALL_RED_SECONDS = 1.5;
const HALF = GREEN_SECONDS + AMBER_SECONDS + ALL_RED_SECONDS;
const CYCLE = HALF * 2;

const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };

export class GraphSignals {
  /** Seconds since the start (the sim's clock). */
  time = 0;
  /** Per lane arriving at a signal junction: its group (0 or 1); -1 elsewhere. */
  private readonly group: Int8Array;
  /** Per node: where in its cycle it starts, s. */
  private readonly offset: Float32Array;
  /** Lanes with road works at the kerb (world/roadworks.ts): a driver pulling over for a siren keeps to its lane there. */
  private readonly works = new Set<number>();

  /** The road-works sites, once at boot. */
  setRoadworks(sites: ReadonlyArray<{ lane?: number }>): void {
    this.works.clear();
    for (const s of sites) if (s.lane !== undefined) this.works.add(s.lane);
  }

  kerbWorks(lane: number): boolean {
    return this.works.has(lane);
  }

  constructor(private readonly graph: RoadGraph) {
    this.group = new Int8Array(graph.edges.length * 2).fill(-1);
    this.offset = new Float32Array(graph.nodes.length);
    for (let n = 0; n < graph.nodes.length; n++) {
      const N = graph.nodes[n];
      if (!N.signal || N.edges.length < 3) continue;
      this.offset[n] = ((n * 7.31) % 1) * CYCLE;
      let ax = 0;
      let az = 0;
      for (const e of N.edges) {
        const E = graph.edges[e];
        // The arriving lane on this arm, and its heading into the junction.
        const lane = E.b === n ? e * 2 : e * 2 + 1;
        // No light for an arm nobody drives in on (one-way out of here, closed, on foot).
        if (!graph.drivable(lane)) continue;
        graph.lanePose(lane, graph.laneLength(lane), 0, P);
        if (ax === 0 && az === 0) {
          ax = P.tx;
          az = P.tz;
        }
        this.group[lane] = Math.abs(P.tx * ax + P.tz * az) > 0.6 ? 0 : 1;
      }
    }
  }

  step(dt: number): void {
    this.time += dt;
  }

  /** Is the end of `lane` at a working light? */
  signalled(lane: number): boolean {
    return this.group[lane] >= 0;
  }

  /** The light at the end of `lane`, or null where there's none. */
  light(lane: number): Light | null {
    const g = this.group[lane];
    if (g < 0) return null;
    const node = this.graph.laneTo(lane);
    let t = (this.time + this.offset[node] + (g === 1 ? HALF : 0)) % CYCLE;
    if (t < 0) t += CYCLE;
    if (t < GREEN_SECONDS) return 'green';
    if (t < GREEN_SECONDS + AMBER_SECONDS) return 'amber';
    return 'red';
  }

  /**
   * For people crossing over `lane`'s arm: seconds of green left for the
   * traffic alongside them (the other group; its lanes are stopped then), 0
   * when it isn't green, -1 where there are no lights.
   */
  walkLeft(lane: number): number {
    const g = this.group[lane];
    if (g < 0) return -1;
    const node = this.graph.laneTo(lane);
    let t = (this.time + this.offset[node] + (g === 1 ? 0 : HALF)) % CYCLE;
    if (t < 0) t += CYCLE;
    return t < GREEN_SECONDS ? GREEN_SECONDS - t : 0;
  }

  /** Seconds until the light at the end of `lane` changes (for an amber: whether there's time to clear). */
  remaining(lane: number): number {
    const g = this.group[lane];
    if (g < 0) return Infinity;
    const node = this.graph.laneTo(lane);
    let t = (this.time + this.offset[node] + (g === 1 ? HALF : 0)) % CYCLE;
    if (t < 0) t += CYCLE;
    if (t < GREEN_SECONDS) return GREEN_SECONDS - t;
    if (t < GREEN_SECONDS + AMBER_SECONDS) return GREEN_SECONDS + AMBER_SECONDS - t;
    return CYCLE - t;
  }
}
