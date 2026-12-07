/**
 * The street events on screen (game/scenes/: shoplifters, dogWalkers,
 * deliveries), one CityLifeLook part: the shoplifter's bag of goods held
 * in front and a red ring at their feet; dropped goods (the `package`
 * model) in a pulsing amber ring; the dog walkers' leads (the `dog_lead`
 * stand-in, critterModels.ts) from the hand to the collar, and a faint
 * ring on a runaway; the food box on every delivery scooter (and the
 * player's delivery moped); a spilled order thrown about in Effects' soft
 * pool. Models in the props' `things` family, rings in the shared glow
 * batch, particles in the shared pools: no mesh, no draw call of its own,
 * nothing allocated per frame.
 */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { CityLife } from '../game/cityLife';
import type { Vehicle } from '../game/population';
import type { DogWalkers } from '../game/scenes/dogWalkers';
import { Shoplifters } from '../game/scenes/shoplifters';
import type { Rect } from '../world/city';
import { near, type CityLookPart } from './cityLifeLook';
import type { Effects } from './effects';
import { FLAG, FRAME, RAMP } from './fxParticles';
import { GLOW, type GlowSprites } from './glowSprites';
import type { WorldProps } from './worldProps';
import { len2 } from '../core/len';

/** The goods are held this far ahead of the thief, this high, m. */
const HELD_AHEAD = 0.38;
const HELD_Y = 0.95;
/** The lead runs from the owner's hand (this far out to the dog's side, this high) to the collar (the model's neck at the look's 1.3×). */
const HAND_OUT = 0.28;
const HAND_Y = 0.95;
const COLLAR_AHEAD = 0.42;
const COLLAR_Y = 0.78;
/** The food box sits behind the scooter's seat. */
const BOX_BACK = 0.62;
const BOX_Y = 0.95;
/** Bits of a spilled order: how many (times the tier's scale), and their colours (chips, sauce, salad, bun). */
const SPILL_BITS = 26;
const FOOD = [
  [0.95, 0.78, 0.3],
  [0.75, 0.16, 0.1],
  [0.35, 0.6, 0.2],
  [0.6, 0.38, 0.18],
] as const;

export function cityEventsLook(life: CityLife): CityLookPart {
  const lifts = life.scenes.find((s): s is Shoplifters => s instanceof Shoplifters) ?? null;
  const food = life.deliveries;
  const walks: DogWalkers = life.dogWalks;
  const m = new Matrix4();
  const e = new Euler(0, 0, 0, 'YXZ');
  const q = new Quaternion();
  const at = new Vector3();
  const size = new Vector3(1, 1, 1);
  let seen = food.spilt;
  let time = 0;

  const box = (things: WorldProps['things'], v: Vehicle, view: Rect): void => {
    const s = v.sim;
    if (!v.mesh.root.visible || v.tipped === true || !near(view, s.x, s.z, 2)) return;
    things.add('package', s.x - Math.sin(s.heading) * BOX_BACK, BOX_Y, s.z - Math.cos(s.heading) * BOX_BACK, s.heading, 1.1, 1, 1.1);
  };

  return {
    update(dt: number, view: Rect, fx: Effects): void {
      time += dt;
      // A new spill: the order thrown up and out, bouncing to rest on the road.
      for (const s of food.spills) {
        if (s.n <= seen) continue;
        if (near(view, s.x, s.z, 6)) spill(fx, s.x, s.z);
      }
      seen = food.spilt;
    },
    draw(glows: GlowSprites, view: Rect, props: WorldProps): void {
      const things = props.loaded ? props.things : null;
      const pulse = 0.5 + 0.5 * Math.sin(time * 6);
      if (lifts) {
        for (const l of lifts.lifts) {
          const t = l.thief;
          if (t && t.agent.mode !== 'down' && life.present(t)) {
            const p = t.agent.s;
            if (near(view, p.x, p.z, 2)) {
              const r = 1.3 + 0.25 * pulse;
              glows.addFlat(p.x, 0.06, p.z, time, r, r, 3 + pulse, 0.25, 0.15, GLOW.ring);
              things?.add('package', p.x + Math.sin(p.heading) * HELD_AHEAD, HELD_Y, p.z + Math.cos(p.heading) * HELD_AHEAD, p.heading, 0.7, 0.5, 0.7);
            }
          }
          if (l.until > life.now && near(view, l.goods.x, l.goods.z, 2)) {
            const r = 1.2 + 0.3 * pulse;
            glows.addFlat(l.goods.x, 0.05, l.goods.z, time, r, r, 1.1 + 0.5 * pulse, 0.75, 0.2, GLOW.ring);
            things?.add('package', l.goods.x, 0, l.goods.z, l.goods.x * 3, 0.8, 0.6, 0.8);
          }
        }
      }
      const run = walks.runaway;
      if (things) {
        for (const w of walks.walkers) {
          const d = w.dog;
          if (d.mode !== 'led' || run?.w === w) continue;
          const o = w.owner.agent.s;
          if (!near(view, d.x, d.z, 3) || w.owner.agent.mode === 'down') continue;
          // Right of heading h is (-cos h, sin h).
          const hx = o.x - Math.cos(o.heading) * HAND_OUT * w.side;
          const hz = o.z + Math.sin(o.heading) * HAND_OUT * w.side;
          const cx = d.x + Math.sin(d.heading) * COLLAR_AHEAD;
          const cz = d.z + Math.cos(d.heading) * COLLAR_AHEAD;
          const dx = cx - hx;
          const dz = cz - hz;
          const flat = len2(dx, dz);
          const dy = COLLAR_Y - HAND_Y;
          e.set(Math.atan2(-dy, flat), Math.atan2(dx, dz), 0);
          q.setFromEuler(e);
          size.z = len2(flat, dy);
          m.compose(at.set(hx, HAND_Y, hz), q, size);
          things.addMatrix('dog_lead', m, 0, 0, 0.12, 0.12, 0.14);
        }
      }
      if (run && run.phase !== 'follow' && run.phase !== 'home') {
        const d = run.w.dog;
        if (near(view, d.x, d.z, 2)) {
          const r = 1 + 0.2 * pulse;
          glows.addFlat(d.x, 0.05, d.z, time, r, r, 1.1, 0.8 + 0.3 * pulse, 0.3, GLOW.ring);
        }
      }
      if (things) {
        for (const r of food.riders) box(things, r.v, view);
        if (food.mine) box(things, food.mine.v, view);
      }
    },
  };
}

/** An order going everywhere at (x, z): bits of food thrown up and out, a puff of steam. */
function spill(fx: Effects, x: number, z: number): void {
  const pool = fx.soft;
  const n = Math.ceil(SPILL_BITS * fx.scale);
  for (let k = 0; k < n; k++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 1.5 + Math.random() * 3.5;
    const i = pool.spawn(x, 0.9, z, Math.cos(a) * sp, 2 + Math.random() * 3, Math.sin(a) * sp, 4 + Math.random() * 3, 0.16 + Math.random() * 0.12, 0.14, RAMP.flat, FRAME.dot);
    if (i < 0) break;
    const c = FOOD[k % FOOD.length];
    pool.r[i] = c[0];
    pool.g[i] = c[1];
    pool.b[i] = c[2];
    pool.alpha[i] = 1;
    pool.gravity[i] = 9;
    pool.drag[i] = 1.2;
    pool.flags[i] = FLAG.bounce;
  }
  fx.puff(x, 0.8, z, 0.95, 0.5, 1.6, 0.35, 0, 0.7, 0, 1.2);
}
