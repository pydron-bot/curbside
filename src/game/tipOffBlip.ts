/**
 * A friend's tip-off on the radar (game/scenes/townsfolkActs.ts, the
 * `tipOff` event): where the police car they spotted was, a pulsing blue
 * dot pinned to the rim if it's off the radar, for a few seconds. update()
 * once a frame; the options object is reused (Radar.setBlip copies it).
 */
import type { EventBus } from '../core/events';
import type { BlipOptions } from '../ui/radar';
import type { BlipSink } from './crasherBlips';

const ID = 'tipOff';
/** Shown this long, s. */
export const TIP_OFF_SHOWN = 6;

export class TipOffBlip {
  private readonly blip: BlipOptions = { x: 0, z: 0, kind: 'police', icon: '!', pulse: true, edgeArrow: true, size: 6 };
  private left = 0;

  constructor(
    private readonly radar: BlipSink,
    bus: EventBus,
  ) {
    bus.on('tipOff', (e) => {
      this.blip.x = e.x;
      this.blip.z = e.z;
      this.left = TIP_OFF_SHOWN;
      this.radar.setBlip(ID, this.blip);
    });
  }

  update(dt: number): void {
    if (this.left <= 0) return;
    if ((this.left -= dt) <= 0) this.radar.removeBlip(ID);
  }
}
