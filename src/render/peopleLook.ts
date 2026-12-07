/**
 * The people scenes' look (game/scenes/: buskers, muggings, witnesses),
 * one CityLifeLook part: a coin flicked into a busker's hat glints in the
 * air; a mugger on the run is ringed in red, and a dropped bag pulses
 * amber with a little brown bag in it; a phone screen glows in a raised
 * hand (a witness's, someone photographing a flash car, with its flash,
 * and after dark a passer-by's on their phone: SCREENS at most). All of it is quads in the shared glow batch: no
 * mesh, no draw call, nothing allocated per frame.
 */
import type { CityLife } from '../game/cityLife';
import { Buskers, TIP_FLIGHT } from '../game/scenes/buskers';
import { Muggings } from '../game/scenes/muggings';
import type { Witnesses } from '../game/scenes/witnesses';
import { PhoneZombies } from '../game/scenes/walkers';
import { FLASH, Reactions } from '../game/scenes/reactions';
import type { CrowdPed } from '../game/population';
import type { Rect } from '../world/city';
import { near, type CityLookPart } from './cityLifeLook';
import { GLOW, type GlowSprites } from './glowSprites';
import { worldUniforms } from './shaderLib';

/** The phone is held this far in front and to the right of the body, this high, m. */
const PHONE_AHEAD = 0.42;
const PHONE_RIGHT = 0.16;
const PHONE_Y = 1.32;
/** Lit screens drawn at most (witnesses', photographers', then walkers' on their phone after dark). */
const SCREENS = 6;
/** Walkers' screens show once it's this dark (0 day .. 1 night). */
const SCREEN_NIGHT = 0.35;

export function peopleLook(life: CityLife): CityLookPart {
  const buskers = life.scenes.find((s): s is Buskers => s instanceof Buskers) ?? null;
  const muggings = life.scenes.find((s): s is Muggings => s instanceof Muggings) ?? null;
  const witnesses: Witnesses = life.witnesses;
  const zombies = life.scenes.find((s): s is PhoneZombies => s instanceof PhoneZombies) ?? null;
  const reactions = life.scenes.find((s): s is Reactions => s instanceof Reactions) ?? null;
  let time = 0;
  let lit = 1;
  let shown = 0;
  /** One phone's screen in `c`'s raised hand (`blink`: brighter, filming; `flash`: the camera's flash, 0..1). */
  const screen = (glows: GlowSprites, view: Rect, c: CrowdPed, blink: number, flash: number): void => {
    const m = c.model;
    if (shown >= SCREENS || !m.root.visible || c.agent.mode === 'down') return;
    const p = m.root.position;
    if (!near(view, p.x, p.z, 2)) return;
    shown++;
    const h = m.root.rotation.y;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    // Right of heading h is (-cos h, sin h).
    const x = p.x + fx * PHONE_AHEAD - fz * PHONE_RIGHT;
    const z = p.z + fz * PHONE_AHEAD + fx * PHONE_RIGHT;
    // A touch larger than life, so it reads from the camera's height.
    glows.addFlat(x, PHONE_Y, z, h, 0.24, 0.38, 1.3 * lit, 1.6 * lit, 2.2 * lit * blink, GLOW.bar);
    glows.addFlat(x, PHONE_Y - 0.02, z, h, 0.9, 0.9, 0.25 * lit, 0.32 * lit, 0.5 * lit, GLOW.disc);
    if (flash > 0) glows.addFlat(x + fx * 0.3, PHONE_Y, z + fz * 0.3, 0, 2.2 * flash, 2.2 * flash, 4 * flash, 4 * flash, 4.2 * flash, GLOW.disc);
  };
  return {
    update(dt: number) {
      time += dt;
    },
    draw(glows: GlowSprites, view: Rect) {
      const night = worldUniforms.uNight.value;
      // Coins in the air: a small arc from the tipper's hand to the hat.
      if (buskers) {
        for (const t of buskers.tips) {
          if (t.age >= TIP_FLIGHT || !near(view, t.toX, t.toZ, 3)) continue;
          const k = t.age / TIP_FLIGHT;
          const x = t.fromX + (t.toX - t.fromX) * k;
          const z = t.fromZ + (t.toZ - t.fromZ) * k;
          const y = 1.1 + 1.2 * k * (1 - k) - 1 * k;
          const g = 1.6 + 0.8 * Math.sin(time * 40);
          glows.addFlat(x, Math.max(0.1, y), z, time * 9, 0.22, 0.22, 1.8 * g, 1.4 * g, 0.4 * g, GLOW.disc);
        }
      }
      if (muggings) {
        // The mugger: a red ring at their feet while they run.
        const pulse = 0.5 + 0.5 * Math.sin(time * 7);
        for (const m of muggings.muggings) {
          if (m.phase !== 'run' || m.mugger.agent.mode === 'down' || !life.present(m.mugger)) continue;
          const p = m.mugger.model.root.position;
          if (!near(view, p.x, p.z, 2)) continue;
          const r = 1.3 + 0.25 * pulse;
          glows.addFlat(p.x, 0.06, p.z, time, r, r, 3 + pulse, 0.25, 0.15, GLOW.ring);
        }
        // A dropped bag: a pulsing amber ring round a little brown bag.
        for (const b of muggings.bags) {
          if (b.until === 0 || !near(view, b.x, b.z, 2)) continue;
          const r = 1.2 + 0.3 * pulse;
          glows.addFlat(b.x, 0.05, b.z, time, r, r, 1.1 + 0.5 * pulse, 0.75, 0.2, GLOW.ring);
          glows.addFlat(b.x, 0.12, b.z, 0.6, 0.35, 0.45, 0.45, 0.24, 0.1, GLOW.disc);
        }
      }
      // Phone screens in the raised hand: cool white, brighter at night.
      lit = 1 + 0.8 * night;
      shown = 0;
      for (const ph of witnesses.phones) screen(glows, view, ph.ped, ph.role === 'film' && Math.sin(time * 6) > 0.6 ? 1.6 : 1, 0);
      // A passer-by photographing a flash car: the screen, and the flash with each shot.
      if (reactions) for (const s of reactions.snaps) if (s.c.phone) screen(glows, view, s.c, 1, s.flash / FLASH);
      // People on their phone as they walk: only after dark, when a screen lights a face.
      if (zombies && night > SCREEN_NIGHT) for (const c of zombies.phones) if (c.phone && !c.agent.scene) screen(glows, view, c, 1, 0);
    },
  };
}
