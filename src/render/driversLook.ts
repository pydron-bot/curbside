/**
 * City drivers on screen (docs/systems/city-drivers.md), a part for
 * CityLifeLook: hazards blinking on a road rage's stopped cars and a
 * broken-down car (the shared glow batch), steam pouring from the
 * broken-down car's bonnet (Effects' soft pool), and the cool glow of a
 * phone screen at the windscreen of a driver on their phone. No mesh or
 * program of its own; nothing allocates per frame.
 */
import type { CityLife } from '../game/cityLife';
import type { Rect } from '../world/city';
import { steamRate } from '../systems/breakdowns';
import type { CityLookPart } from './cityLifeLook';
import { near } from './cityLifeLook';
import type { Effects } from './effects';
import { GLOW, type GlowSprites } from './glowSprites';
import { worldUniforms } from './shaderLib';
import { hazards, indicator } from './trafficLook';

/** Steam: a pale, slightly cool grey (linear), from this high over the bonnet, m. */
const STEAM = [0.8, 0.82, 0.86] as const;
const BONNET_Y = 0.9;
/** The phone glow sits this far forward of the car's middle, toward the driver's side, this high, m. */
const PHONE_AHEAD = 0.55;
const PHONE_LEFT = 0.35;
const PHONE_Y = 1.3;
/** At most this many phone glows a frame (the nearest traffic in view, as the vehicles list comes). */
const MAX_PHONES = 8;

export function driversLook(life: CityLife): CityLookPart {
  const rage = life.roadRage;
  const breakdowns = life.breakdowns;
  let time = 0;
  let debt = 0;
  return {
    update(dt: number, view: Rect, fx: Effects) {
      time += dt;
      for (const b of breakdowns.list) {
        const s = b.car.sim;
        const rate = steamRate(b.stoppedFor) * fx.scale;
        if (rate <= 0 || !near(view, s.x, s.z, 6)) continue;
        debt = Math.min(4, debt + dt * rate);
        const f = Math.sin(s.heading);
        const g = Math.cos(s.heading);
        const reach = (s.body?.reach ?? 2.3) - 0.6;
        for (; debt >= 1; debt--) fx.emitSteam(s.x + f * reach, s.z + g * reach, STEAM[0], STEAM[1], STEAM[2], BONNET_Y);
      }
    },
    draw(glows: GlowSprites, view: Rect) {
      // A hazard blink: on 0.45 s, off 0.35 s (as the crashes' and the double-parkers').
      if (time % 0.8 < 0.45) {
        for (const r of rage.list) {
          if (!rage.hazards(r.a)) continue;
          hazards(glows, view, r.a);
          hazards(glows, view, r.b);
        }
        for (const b of breakdowns.list) if (breakdowns.hazards(b.car)) hazards(glows, view, b.car);
      }
      // Indicators (Low Key's lane drivers set them for a turn coming up): on 0.4 s, off 0.35 s.
      if (time % 0.75 < 0.4) for (const v of life.d.vehicles) if (v.ai && v.sim.signal) indicator(glows, view, v);
      // On the phone at the wheel: a cool screen-glow at the windscreen, flickering as they scroll.
      const lit = 0.5 + 0.9 * worldUniforms.uNight.value;
      let n = 0;
      for (const v of life.d.vehicles) {
        const ai = v.ai;
        if (!ai || ai.trait !== 'distracted' || ai.mood !== 'calm' || v.scene || !v.mesh.root.visible) continue;
        const s = v.sim;
        if (!near(view, s.x, s.z, 2)) continue;
        const f = Math.sin(s.heading);
        const g = Math.cos(s.heading);
        // Left of travel is (cos h, -sin h): the driver's side.
        const x = s.x + f * PHONE_AHEAD + g * PHONE_LEFT;
        const z = s.z + g * PHONE_AHEAD - f * PHONE_LEFT;
        const k = lit * (0.85 + 0.15 * Math.sin(time * 7 + s.x));
        glows.addFlat(x, PHONE_Y, z, s.heading, 0.7, 0.7, 0.25 * k, 0.35 * k, 0.6 * k, GLOW.disc);
        glows.addFlat(x, PHONE_Y + 0.01, z, s.heading, 0.16, 0.26, 0.9 * k, 1.1 * k, 1.6 * k, GLOW.bar);
        if (++n >= MAX_PHONES) break;
      }
    },
  };
}
