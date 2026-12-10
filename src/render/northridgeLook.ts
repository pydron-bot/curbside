/**
 * The owner's picks on screen (Northridge; docs/systems/northridge.md *The
 * picks*): the drive-in's film on its screen at night with the projector's
 * beam over the lot, the snowplough's turning amber light bar (any plough,
 * traffic's or the player's), and Bigfoot (systems/northridgePicks.ts) in
 * `things`. Glows and instances only.
 */
import { Color } from 'three';
import type { Vehicle } from '../game/population';
import { filmFrame, filmShowing, type Bigfoot } from '../systems/northridgePicks';
import type { Rect } from '../world/city';
import { GLOW, type GlowSprites } from './glowSprites';
import { worldUniforms } from './shaderLib';
import type { WorldProps } from './worldProps';

/** The screen's face in drive_in_screen's frame (docs/BLENDER_TODO.md §17.10): 20 × 8.5 m from 3.5 m up, facing +Z. */
const SCREEN_W = 19.4;
const SCREEN_H = 8.3;
const SCREEN_Y = 3.6;
/** The projector booth stands this far out in front, m. */
const THROW = 52;
/** The plough's light bar (vehicles.glb snowplough_lightbar): across, up and forward of the origin, m. */
const BAR_X = 0.55;
const BAR_Y = 2.85;
const BAR_Z = 2.7;
/** Bigfoot's coat (§17.10's tint), and how much bigger than life it's drawn (it reads from the street camera). */
const COAT = new Color('#463224');
const BIGFOOT_SIZE = 1.1;

const near = (v: Rect, x: number, z: number, m: number) => x > v.minX - m && x < v.maxX + m && z > v.minZ - m && z < v.maxZ + m;

export interface Screen {
  x: number;
  z: number;
  heading: number;
}

export class NorthridgeLook {
  private time = 0;
  private readonly film = { r: 0, g: 0, b: 0 };

  constructor(
    private readonly screens: readonly Screen[],
    private readonly vehicles: readonly Vehicle[],
    private readonly bigfoot: Bigfoot,
    private readonly hour: () => number,
  ) {}

  update(dt: number): void {
    this.time += dt;
  }

  draw(glows: GlowSprites, view: Rect, props: WorldProps): void {
    const night = worldUniforms.uNight.value;
    if (night > 0.2 && filmShowing(this.hour())) for (const s of this.screens) if (near(view, s.x, s.z, THROW)) this.drawFilm(glows, s, night);
    for (const v of this.vehicles) {
      if (v.archetype !== 'snowplough' || v.damage.wrecked || !v.mesh.root.visible || (!v.ai && Math.hypot(v.sim.vx, v.sim.vz) < 0.5)) continue;
      const p = v.mesh.root.position;
      if (near(view, p.x, p.z, 4)) this.drawBeacon(glows, v, night);
    }
    const b = this.bigfoot;
    if (b.phase !== 'away' && props.loaded && near(view, b.x, b.z, 3)) {
      const look = b.phase === 'watch';
      const bob = look ? 0 : Math.abs(Math.sin(b.stride * Math.PI * 2)) * 0.05;
      props.things.add(look ? 'bigfoot_look' : 'bigfoot', b.x, bob, b.z, b.heading, BIGFOOT_SIZE, BIGFOOT_SIZE, BIGFOOT_SIZE, 0, 0, COAT.r, COAT.g, COAT.b);
      // Its eyes in the dusk, toward whoever it's looking at.
      if (night > 0.3 && look) {
        const k = 0.5 * night;
        glows.addFlat(b.x + Math.sin(b.look) * 0.3, 2.45, b.z + Math.cos(b.look) * 0.3, b.look, 0.5, 0.3, 1.4 * k, 0.5 * k, 0.15 * k, GLOW.bar);
      }
    }
  }

  private drawFilm(glows: GlowSprites, s: Screen, night: number): void {
    const f = this.film;
    const k = filmFrame(this.time, f) * Math.min(1, (night - 0.2) * 2);
    const fx = Math.sin(s.heading), fz = Math.cos(s.heading);
    glows.addUpright(s.x + fx * 0.3, SCREEN_Y, s.z + fz * 0.3, s.heading, SCREEN_W, SCREEN_H, f.r * k * 0.9, f.g * k * 0.9, f.b * k * 0.9, GLOW.bar);
    // The projector's beam from the booth to the screen, and the picture's light on the lot.
    const b = 0.1 * k;
    glows.addFlat(s.x + fx * THROW * 0.5, 4.5, s.z + fz * THROW * 0.5, s.heading + Math.PI, 22, THROW, (0.7 + f.r * 0.3) * b, (0.7 + f.g * 0.3) * b, (0.75 + f.b * 0.3) * b, GLOW.search);
    glows.addFlat(s.x + fx * 14, 0.06, s.z + fz * 14, s.heading, 30, 26, f.r * k * 0.12, f.g * k * 0.12, f.b * k * 0.12, GLOW.disc);
  }

  /** Two amber lamps turning on the cab, one bright at a time, and their wash on the snow at night. */
  private drawBeacon(glows: GlowSprites, v: Vehicle, night: number): void {
    const p = v.mesh.root.position;
    const h = v.sim.heading;
    const fx = Math.sin(h), fz = Math.cos(h);
    const turn = (this.time * 2.6) % 1;
    for (let side = -1; side <= 1; side += 2) {
      const k = (side < 0) === turn < 0.5 ? 1.8 : 0.25;
      glows.addFlat(p.x + fx * BAR_Z + fz * side * BAR_X, p.y + BAR_Y, p.z + fz * BAR_Z - fx * side * BAR_X, h, 1.4, 1.4, 1.6 * k, 0.75 * k, 0.05 * k, GLOW.disc);
    }
    const wash = (0.1 + 0.22 * night) * (0.6 + 0.4 * Math.sin(this.time * 16));
    glows.addFlat(p.x, 0.08, p.z, h, 11, 11, 1.4 * wash, 0.7 * wash, 0.05 * wash, GLOW.disc);
  }
}
