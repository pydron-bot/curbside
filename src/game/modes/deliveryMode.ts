/**
 * The player's delivery on the screen (W3-C): take a moped off a delivery
 * rider (game/scenes/deliveries.ts) and the order's yours. This shows it:
 * the activity card (DELIVERY, the clock, the distance to the door and
 * the tip as it stands), the door on the radar (a pulsing blip and the
 * route) and on the road (the taxi drop-off's ring and beacon, in the
 * docks orange), and a banner when it ends badly. The scene keeps the
 * rules and pays the tip (deps.reward).
 */
import type { GlowSprites } from '../../render/glowSprites';
import { MARK, beacon, groundRing, nearView, type ProgressProps } from '../../render/progressLook';
import { deliveryTip } from '../../systems/deliveries';
import type { BlipOptions } from '../../ui/radar';
import { fmt } from '../../ui/scoreHud';
import type { Rect } from '../../world/city';
import type { Deliveries } from '../scenes/deliveries';
import { KeyedText, type Mode, type ModeCtx } from './context';
import { len2 } from '../../core/len';

const BLIP = 'delivery';
const FAILS = { cancelled: ['ORDER CANCELLED', 'TOO SLOW'], lost: ['ORDER LOST', 'THE FOOD NEVER MADE IT'] } as const;

export class DeliveryMode implements Mode {
  private readonly goal = new KeyedText();
  private readonly blipOpts: BlipOptions = { x: 0, z: 0, kind: 'objective', icon: 'D', size: 6, pulse: true, edgeArrow: true };
  private on = false;

  constructor(
    private readonly ctx: ModeCtx,
    private readonly deliveries: Deliveries | null,
  ) {}

  step(): void {
    const d = this.deliveries;
    if (!d) return;
    const ctx = this.ctx;
    const m = d.mine;
    if (m && ctx.live) {
      this.blipOpts.x = m.x;
      this.blipOpts.z = m.z;
      if (!this.on) {
        ctx.notice(`DELIVERY · ${Math.round(m.dist)} M`, 'progress');
        ctx.deps.audio.ui('confirm');
        if (ctx.busy === null) ctx.deps.radar.setWaypoint(m.x, m.z);
      }
      ctx.blip(BLIP, this.blipOpts);
      this.on = true;
    } else if (this.on) this.off();
    const r = d.result;
    if (!r) return;
    d.result = null;
    if (!ctx.live) return;
    if (r.end === 'delivered') {
      ctx.ui.banner('DELIVERED', r.tip > 0 ? 'pass' : 'info', r.tip > 0 ? `+$${fmt(r.tip)} TIP` : 'NO TIP · THE FOOD WAS A MESS');
      ctx.deps.audio.ui(r.tip > 0 ? 'success' : 'fail');
    } else {
      const [title, sub] = FAILS[r.end];
      ctx.ui.banner(title, 'fail', sub);
      ctx.deps.audio.ui('fail');
    }
  }

  hud(): boolean {
    const m = this.deliveries?.mine;
    if (!m || !this.ctx.live) return false;
    const ui = this.ctx.ui;
    ui.activity('DELIVERY');
    ui.timer(Math.max(0, m.left), m.left <= 10, 0);
    const at = this.ctx.deps.player.position;
    const left = Math.round(len2(m.x - at.x, m.z - at.z) / 10) * 10;
    const tip = deliveryTip(m.dist, m.left, m.total, m.condition);
    const food = Math.round(m.condition * 10);
    if (this.goal.stale(left * 1e6 + tip * 100 + food + (m.left < 0 ? 50 : 0))) {
      const state = m.left < 0 ? 'LATE' : food >= 9 ? 'HOT' : food >= 5 ? 'BATTERED' : 'A MESS';
      this.goal.text = `DOOR ${left} M · FOOD ${state} · $${fmt(tip)}`;
    }
    ui.goal(this.goal.text);
    return true;
  }

  prompt(): string | null {
    return null;
  }

  glow(g: GlowSprites, _props: ProgressProps, view: Rect, t: number): void {
    const m = this.deliveries?.mine;
    if (!m || !nearView(m.x, m.z, view, 10)) return;
    groundRing(g, m.x, m.z, 7, MARK.docks, 0.7 + 0.3 * Math.sin(t * 4), t * 0.6);
    beacon(g, m.x, m.z, 1.4, 12, MARK.docks, 0.6);
  }

  reset(): void {
    if (this.on) this.off();
    this.goal.reset();
  }

  private off(): void {
    this.on = false;
    this.ctx.unblip(BLIP);
    if (this.ctx.busy === null) this.ctx.deps.radar.clearWaypoint();
  }
}
