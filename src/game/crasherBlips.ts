/**
 * Gatecrashing on the radar (V2-12): while the player's in a street race
 * (RACE CRASHER), its next junction (on a road graph, the finish line)
 * pulses in the racers' pink, pinned to
 * the rim when it's off the radar; the car they won is a gold `★` (from
 * the win, as it finishes and pulls up) until they take it. update() once
 * a frame from main.ts; the options objects are reused (Radar.setBlip
 * copies them), so nothing allocates.
 */
import type { BlipOptions } from '../ui/radar';
import type { StreetRaces } from './scenes/streetRaces';
import { BLOCK_SIZE } from '../world/city';

export interface BlipSink {
  setBlip(id: string, opts: BlipOptions): void;
  removeBlip(id: string): void;
}

const NEXT = 'raceNext';
const PRIZE = 'racePrize';

export class CrasherBlips {
  private readonly next: BlipOptions = { x: 0, z: 0, kind: 'race', pulse: true, edgeArrow: true, size: 5 };
  private readonly prize: BlipOptions = { x: 0, z: 0, kind: 'objective', icon: '★', pulse: true, edgeArrow: true, size: 6 };
  private nextOn = false;
  private prizeOn = false;

  constructor(
    private readonly radar: BlipSink,
    private readonly races: StreetRaces,
  ) {}

  update(): void {
    const r = this.races.crashing;
    const c = r?.crasher;
    if (r && c && (r.finish || c.next < r.route.length)) {
      // On a road graph, the finish line; on the grid, the next junction.
      const n = r.finish ? null : r.route[c.next];
      this.next.x = n ? n.ix * BLOCK_SIZE : r.finish!.x;
      this.next.z = n ? n.iz * BLOCK_SIZE : r.finish!.z;
      this.radar.setBlip(NEXT, this.next);
      this.nextOn = true;
    } else if (this.nextOn) {
      this.radar.removeBlip(NEXT);
      this.nextOn = false;
    }
    const pz = this.races.prize;
    if (pz) {
      this.prize.x = pz.v.sim.x;
      this.prize.z = pz.v.sim.z;
      this.radar.setBlip(PRIZE, this.prize);
      this.prizeOn = true;
    } else if (this.prizeOn) {
      this.radar.removeBlip(PRIZE);
      this.prizeOn = false;
    }
  }
}
