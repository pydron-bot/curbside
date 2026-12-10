/**
 * The street scenes on screen (W3-C: game/scenes/quietMarch.ts, roadCrews.ts,
 * binDay.ts, parcelVans.ts, and the tipper's rubbish in serviceTools.ts),
 * one CityLifeLook part:
 *
 *  - the march's placards (the `placard` stand-in, critterModels.ts) held
 *    up and bobbing to the chant, a QUIET PLEASE banner across the front
 *    row, the traders' red ones at their corner;
 *  - the roadworks' cones and barrels where the ConeField has them (flying,
 *    tipped), barriers across each end, the trench and its steel plate, a
 *    sign before each side, and the two temporary lights (the street
 *    family's `traffic_light`, small) with their red or green lens;
 *  - bin day's bins on the kerb and in the crew's hands, the lorry's
 *    hazards at a stop;
 *  - the parcels on doorsteps and stacked by a van (a faint amber ring
 *    round each when the player's on foot near: there for the taking), one
 *    in the courier's arms, the van's hazards;
 *  - the tipper's rubbish: bags, boxes and litter strewn by each pile's
 *    seed, a puff of dust as it lands.
 *
 * Models in the props' street and things families, lenses and hazards in
 * the shared glow batch, dust in Effects' pools: no mesh, no draw call of
 * its own, nothing allocated per frame.
 */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { CityLife } from '../game/cityLife';
import { kerbGraph, kerbPose, newKerb } from '../world/kerbside';
import type { Rect } from '../world/city';
import { SLICK_RADIUS } from '../systems/streetScenes';
import { near, type CityLookPart } from './cityLifeLook';
import type { Effects } from './effects';
import { GLOW, type GlowSprites } from './glowSprites';
import { hazards } from './trafficLook';
import type { WorldProps } from './worldProps';

/** Placard tints (the march's white, cream and yellow boards; the traders' red). */
const BOARDS = [
  [0.96, 0.95, 0.9],
  [1, 0.86, 0.3],
  [0.95, 0.95, 0.95],
  [0.75, 0.86, 1],
] as const;
const TRADERS = [0.86, 0.2, 0.16] as const;
/** A placard's held this far out to the right of its bearer; the banner's this wide (times the model). */
const HELD_OUT = 0.22;
const BANNER = 3.4;
/** The temporary lights are the street's traffic light at this scale; their lens heights (red, green) on it, m. */
const TEMP_SCALE = 0.6;
const TEMP_LENS = [3.85 * TEMP_SCALE, 3.25 * TEMP_SCALE] as const;
/** Carried things: this far ahead of the bearer, this high, m. */
const CARRY_AHEAD = 0.4;
const PARCEL_Y = 0.95;
/** Parcels within this of the player on foot get their ring, m. */
const PIRATE_HINT = 25;
/** Rubbish pieces per pile, by kind. */
const RUBBISH = ['trash_bags', 'loose_litter', 'cardboard_boxes', 'loose_litter', 'trash_bags', 'loose_litter', 'cardboard_boxes', 'trash_bags', 'loose_litter'] as const;

export function streetScenesLook(life: CityLife): CityLookPart {
  const march = life.march;
  const works = life.roadworks;
  const bins = life.binDay;
  const vans = life.parcelVans;
  const tools = life.tools;
  const k = newKerb();
  const m = new Matrix4();
  const e = new Euler(0, 0, 0, 'YXZ');
  const q = new Quaternion();
  const at = new Vector3();
  const size = new Vector3(1, 1, 1);
  let time = 0;
  let tipped = tools.slicks.count;

  return {
    update(dt: number, view: Rect, fx: Effects): void {
      time += dt;
      // A fresh pile: a cloud of dust where it lands.
      const sl = tools.slicks;
      if (sl.count !== tipped) {
        tipped = sl.count;
        for (const s of sl.list) {
          if (!s.live || s.seed !== tipped || !near(view, s.x, s.z, 4)) continue;
          for (let i = 0; i < 5; i++) {
            const a = i * 1.3 + s.seed;
            fx.puff(s.x + Math.cos(a) * 1.4, 0.5, s.z + Math.sin(a) * 1.4, 0.55, 0.8, 2.6, 0.45, Math.cos(a) * 1.2, 0.5, Math.sin(a) * 1.2, 1.4);
          }
        }
      }
    },
    draw(glows: GlowSprites, view: Rect, props: WorldProps): void {
      if (!props.loaded) return;
      const street = props.street;
      const things = props.things;
      const g = kerbGraph();

      // --- The march ---
      for (const mm of march.list) {
        const beat = mm.phase === 'faceOff' || mm.jeer > 0 ? 9 : 4.2;
        for (let i = 0; i < mm.marchers.length; i++) {
          const c = mm.marchers[i];
          const s = c.agent.s;
          if (c.agent.mode === 'down' || !near(view, s.x, s.z, 3)) continue;
          const slot = mm.slots[i];
          // The front row's middle carries the banner; one in five has no placard.
          const banner = slot === 1;
          if (!banner && (slot * 7) % 5 === 3) continue;
          const bob = 0.07 * Math.abs(Math.sin(time * beat + i * 1.7));
          const t = BOARDS[i % BOARDS.length];
          if (banner) things.add('placard', s.x + Math.sin(s.heading) * 0.25, bob, s.z + Math.cos(s.heading) * 0.25, s.heading, BANNER, 1, 1, 0, 0, 0.96, 0.95, 0.9);
          else things.add('placard', s.x - Math.cos(s.heading) * HELD_OUT, bob, s.z + Math.sin(s.heading) * HELD_OUT, s.heading + Math.sin(time * 1.3 + i) * 0.25, 1, 1, 1, 0, 0, t[0], t[1], t[2]);
        }
        for (let i = 0; i < mm.traders.length; i++) {
          const c = mm.traders[i];
          const s = c.agent.s;
          if (i % 2 === 1 || c.agent.mode === 'down' || !near(view, s.x, s.z, 3)) continue;
          const bob = 0.09 * Math.abs(Math.sin(time * 6 + i));
          things.add('placard', s.x - Math.cos(s.heading) * HELD_OUT, bob, s.z + Math.sin(s.heading) * HELD_OUT, s.heading, 1, 1, 1, 0, 0, TRADERS[0], TRADERS[1], TRADERS[2]);
        }
      }

      // --- Roadworks ---
      for (const w of works.sites) {
        if (!near(view, w.x, w.z, 30)) continue;
        for (let i = 0; i < w.cones.n; i++) {
          const c = w.cones.cones[i];
          if (!near(view, c.x, c.z, 2)) continue;
          const kind = c.barrel ? 'traffic_barrel' : 'traffic_cone';
          if (c.tip < 0.02 && c.y < 0.01) {
            street.add(kind, c.x, 0, c.z, c.yaw);
            continue;
          }
          // Tipped over (and flying): about its base, toward where it's going.
          e.set(c.tip * Math.PI * 0.5, c.yaw, 0);
          q.setFromEuler(e);
          m.compose(at.set(c.x, c.y + c.tip * 0.18, c.z), q, size.set(1, 1, 1));
          street.addMatrix(kind, m);
        }
        // Barriers across each end of the closed stretch; the trench, its plate and the digger inside.
        kerbPose(g, w.lane, w.a + 1.6, -2.2, k);
        if (near(view, k.x, k.z, 3)) street.add('work_barrier', k.x, 0, k.z, k.heading + Math.PI / 2);
        kerbPose(g, w.lane, w.b, -2.6, k);
        if (near(view, k.x, k.z, 3)) street.add('work_barrier', k.x, 0, k.z, k.heading + Math.PI / 2);
        if (near(view, w.trenchX, w.trenchZ, 3)) street.add('work_trench', w.trenchX, 0, w.trenchZ, w.heading);
        kerbPose(g, w.lane, w.a + 9.5, -3.6, k);
        if (near(view, k.x, k.z, 3)) street.add('steel_plate', k.x, 0, k.z, k.heading);
        // Signs: before the works on the closed side, and on the other.
        kerbPose(g, w.lane, w.a - 14, 0.5, k);
        if (near(view, k.x, k.z, 3)) street.add('roadwork_sign', k.x, 0, k.z, k.heading + Math.PI);
        kerbPose(g, w.other, w.len - w.b - 14, 0.5, k);
        if (near(view, k.x, k.z, 3)) street.add('roadwork_sign', k.x, 0, k.z, k.heading + Math.PI);
        // The temporary lights, facing the traffic they hold.
        for (let side = 0; side < 2; side++) {
          const p = w.poles[side];
          if (!near(view, p.x, p.z, 4)) continue;
          const face = p.heading + Math.PI;
          street.add('traffic_light', p.x, 0, p.z, face, TEMP_SCALE, TEMP_SCALE, TEMP_SCALE);
          const go = w.lights.go(side === 0);
          const fx = Math.sin(face) * 0.45 * TEMP_SCALE;
          const fz = Math.cos(face) * 0.45 * TEMP_SCALE;
          if (go) glows.addFlat(p.x + fx, TEMP_LENS[1], p.z + fz, face, 0.8, 0.8, 0.1, 1, 0.35, GLOW.disc);
          else glows.addFlat(p.x + fx, TEMP_LENS[0], p.z + fz, face, 0.8, 0.8, 1, 0.08, 0.04, GLOW.disc);
        }
        if (w.truck && w.truck.mesh.root.visible) hazards(glows, view, w.truck);
      }

      // --- Bin day ---
      for (const r of bins.rounds) {
        for (let i = 0; i < r.bins.length; i++) {
          const b = r.bins[i];
          if (b.state === 'carried') continue;
          if (near(view, b.x, b.z, 2)) street.add(b.recycling ? 'recycling_bin' : 'trash_bin', b.x, 0, b.z, b.heading);
        }
        for (const c of r.crew) {
          if (c.bin < 0 || r.bins[c.bin].state !== 'carried') continue;
          const s = c.ped.agent.s;
          if (!near(view, s.x, s.z, 2)) continue;
          const b = r.bins[c.bin];
          // Tipped back on its wheels, pulled along behind; up in the lift at the lorry.
          const tilt = c.leg === 'tip' ? -1.9 * Math.min(1, c.timer / 0.6) : -0.35;
          e.set(tilt, s.heading + Math.PI, 0);
          q.setFromEuler(e);
          const lift = c.leg === 'tip' ? 0.6 * Math.min(1, c.timer / 0.6) : 0;
          m.compose(at.set(s.x - Math.sin(s.heading) * 0.55, lift, s.z - Math.cos(s.heading) * 0.55), q, size.set(1, 1, 1));
          street.addMatrix(b.recycling ? 'recycling_bin' : 'trash_bin', m);
        }
        if (r.lorry && r.phase === 'stop') hazards(glows, view, r.lorry);
      }

      // --- Parcel vans ---
      // On foot near them, the parcels lying about get a faint amber ring: there for the taking.
      const me = life.d.player;
      const onFoot = me.driving === null && me.alive;
      const pulse = 0.5 + 0.5 * Math.sin(time * 4);
      for (const p of vans.parcels.list) {
        if (!p.live || !near(view, p.x, p.z, 2)) continue;
        things.add('package', p.x, 0, p.z, p.heading, 1, 0.75, 1);
        if (onFoot && Math.abs(p.x - me.ped.x) < PIRATE_HINT && Math.abs(p.z - me.ped.z) < PIRATE_HINT) glows.addFlat(p.x, 0.05, p.z, time, 0.8, 0.8, 0.7 + 0.3 * pulse, 0.5, 0.12, GLOW.ring);
      }
      for (const r of vans.runs) {
        if (r.phase === 'work' || r.phase === 'back') hazards(glows, view, r.van);
        const c = r.courier;
        if (!c || !r.carrying || c.agent.mode === 'down') continue;
        const s = c.agent.s;
        if (near(view, s.x, s.z, 2)) things.add('package', s.x + Math.sin(s.heading) * CARRY_AHEAD, PARCEL_Y, s.z + Math.cos(s.heading) * CARRY_AHEAD, s.heading, 0.7, 0.55, 0.7);
      }

      // --- The tipper's rubbish ---
      for (const s of tools.slicks.list) {
        if (!s.live || !near(view, s.x, s.z, SLICK_RADIUS)) continue;
        for (let i = 0; i < RUBBISH.length; i++) {
          // A scatter fixed by the pile's seed: spread along the lorry's way, more behind.
          const h = Math.sin(s.seed * 12.9898 + i * 78.233) * 43758.5453;
          const u = h - Math.floor(h);
          const a = s.heading + (i / RUBBISH.length) * Math.PI * 2 + u;
          const d = (0.25 + 0.75 * ((u * 7.13) % 1)) * SLICK_RADIUS * 0.8;
          street.add(RUBBISH[i], s.x + Math.sin(a) * d, 0, s.z + Math.cos(a) * d, a * 3, 0.9 + u * 0.3);
        }
      }
    },
  };
}
