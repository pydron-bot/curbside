/**
 * The traffic scenes' look (game/scenes/: races, accidents, double-parked
 * trucks), as parts for CityLifeLook: a racer's nitro is a flare of
 * exhaust flame through Effects' pools; hazard lights on crashed cars and
 * double-parked trucks blink in the shared glow batch; the courier's
 * parcel is the props' `package` model (the `things` family), the garbage
 * crew's bins the kerbside `trash_bin` (the `street` family, which is in
 * view nearly everywhere). A player in a street race (RACE CRASHER) sees
 * the next junction marked on the road (a chevron the way out, a ring),
 * and the car they won ringed in gold. On a road graph a race's finish line
 * is chequered across the road, a gold beacon at each end. No mesh or program of its own;
 * nothing allocates per frame. Police lights are the cars'
 * own (CarMesh.siren).
 */
import type { Rect } from '../world/city';
import type { FinishLine, StreetRaces } from '../game/scenes/streetRaces';
import type { Accidents } from '../game/scenes/accidents';
import type { DoubleParking } from '../game/scenes/doubleParking';
import type { Vehicle } from '../game/population';
import type { CityLookPart } from './cityLifeLook';
import { near } from './cityLifeLook';
import type { Effects } from './effects';
import { GLOW, type GlowSprites } from './glowSprites';
import type { WorldProps } from './worldProps';
import { beacon, chequer, MARK } from './progressLook';
import { BLOCK_SIZE } from '../world/city';
import { dirHeading } from '../world/roads';
import { routeTurn } from '../systems/trafficScenes';

/** Nitro: flame flares per second out of each tailpipe. */
const FLARE_RATE = 60;

/** Street racers' nitro: exhaust flame while it burns; the race crasher's next junction and prize. */
export class RaceLook implements CityLookPart {
  private debt = 0;
  private time = 0;

  constructor(private readonly races: StreetRaces) {}

  draw(glows: GlowSprites, view: Rect): void {
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 6);
    const r = this.races.crashing;
    const c = r?.crasher;
    if (r && c && c.next < r.route.length) {
      const n = r.route[c.next];
      const x = n.ix * BLOCK_SIZE;
      const z = n.iz * BLOCK_SIZE;
      if (near(view, x, z, 8)) {
        const last = c.next === r.route.length - 1;
        const k = 0.8 + 0.6 * pulse;
        // The way out of it (the finish: straight on), in the racers' magenta; the finish brighter and gold.
        const out = dirHeading(routeTurn(r.route, c.next) ?? n.dir);
        glows.addFlat(x, 0.07, z, out, 4.5, 4.5, (last ? 2 : 1.9) * k, (last ? 1.5 : 0.3) * k, (last ? 0.3 : 1.2) * k, GLOW.chevron);
        glows.addFlat(x, 0.06, z, this.time, 10, 10, 0.9 * k, (last ? 0.7 : 0.15) * k, (last ? 0.15 : 0.6) * k, GLOW.ring);
      }
    }
    // On a road graph: each race's finish line across the road, chequered, posts of light at its ends (brighter when the player's in it).
    for (const race of this.races.races) {
      const f = race.finish;
      if (f && near(view, f.x, f.z, f.half + 2)) finishLine(glows, f, race === r ? 0.9 + 0.3 * pulse : 0.6);
    }
    const pz = this.races.prize;
    if (pz && pz.handed) {
      const s = pz.v.sim;
      if (near(view, s.x, s.z, 4)) {
        const size = (s.body?.reach ?? 2.3) * 2 + 1.2 + pulse * 0.4;
        const k = 0.7 + 0.5 * pulse;
        glows.addFlat(s.x, 0.06, s.z, s.heading, size * 0.75, size, 1.8 * k, 1.35 * k, 0.3 * k, GLOW.ring);
      }
    }
  }

  update(dt: number, view: Rect, fx: Effects): void {
    this.time += dt;
    this.debt = Math.min(4, this.debt + dt * FLARE_RATE);
    const n = Math.floor(this.debt);
    if (n <= 0) return;
    this.debt -= n;
    for (const r of this.races.races) {
      for (const racer of r.racers) {
        if (racer.nitro <= 0 || racer.done) continue;
        const v = racer.v;
        const s = v.sim;
        if (!near(view, s.x, s.z, 6)) continue;
        const root = v.mesh.root.position;
        const fx0 = Math.sin(s.heading);
        const fz0 = Math.cos(s.heading);
        const back = (s.body?.reach ?? 2.3) + 0.2;
        const bx = root.x - fx0 * back;
        const bz = root.z - fz0 * back;
        for (let k = 0; k < n; k++) {
          const side = k % 2 ? 0.42 : -0.42;
          fx.flare(bx + Math.cos(s.heading) * side, 0.5 + root.y, bz - Math.sin(s.heading) * side, 0.45 + Math.random() * 0.3, 0.06, 0.9, 1.4, 3.2);
        }
      }
    }
  }
}

/** A chequered strip across the road at a finish line (the race mode's), and a beacon at each end. */
function finishLine(glows: GlowSprites, f: FinishLine, k: number): void {
  const h = Math.atan2(f.tx, f.tz);
  chequer(glows, f.x, f.z, h, f.half * 2, k, Math.max(8, Math.round(f.half / 0.9)));
  // Across: right of travel is (−tz, tx).
  for (const side of [-1, 1]) beacon(glows, f.x - f.tz * side * (f.half + 0.4), f.z + f.tx * side * (f.half + 0.4), 1.4, 10, MARK.gold, k);
}

/** Hazard lights on crashed cars and double-parked trucks; the courier's parcels, the crew's bins. */
export class RoadsideLook implements CityLookPart {
  private time = 0;

  constructor(
    private readonly accidents: Accidents,
    private readonly parking: DoubleParking,
  ) {}

  update(dt: number): void {
    this.time += dt;
  }

  draw(glows: GlowSprites, view: Rect, props: WorldProps): void {
    // A hazard blink: on 0.45 s, off 0.35 s.
    const on = this.time % 0.8 < 0.45;
    for (const c of this.accidents.list) {
      if (c.phase === 'closing' || !on) continue;
      if (c.a.towable && !c.a.ai) hazards(glows, view, c.a);
      if (c.b.towable && !c.b.ai) hazards(glows, view, c.b);
    }
    // The player's mess (V2-10): the other car, once its driver's out.
    if (on) for (const m of this.accidents.mine) if (m.car.towable && !m.car.ai) hazards(glows, view, m.car);
    if (!props.loaded) return;
    for (const s of this.parking.stops) {
      const working = s.phase === 'work' || s.phase === 'back';
      if (on && working) hazards(glows, view, s.truck);
      const garbage = s.job === 'garbage';
      for (const c of s.crew) {
        const p = c.ped.agent.s;
        if (c.carrying) {
          if (!near(view, p.x, p.z, 2)) continue;
          // Held (or wheeled) in front.
          const x = p.x + Math.sin(p.heading) * (garbage ? 0.55 : 0.38);
          const z = p.z + Math.cos(p.heading) * (garbage ? 0.55 : 0.38);
          // A bin goes in the street family (always drawn): no draw call of its own.
          if (garbage) props.street.add('trash_bin', x, 0, z, p.heading);
          else props.things.add('package', x, 1.0, z, p.heading);
        } else if (garbage && working && near(view, c.x, c.z, 2)) props.street.add('trash_bin', c.x, 0, c.z, s.heading);
      }
    }
  }
}

/** An indicator: amber blinkers at the front and back corners on the side `v` is turning (VehicleState.signal). */
export function indicator(glows: GlowSprites, view: Rect, v: Vehicle): void {
  const s = v.sim;
  const side = s.signal ?? 0;
  if (side === 0 || !v.mesh.root.visible || !near(view, s.x, s.z, 4)) return;
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  const reach = (s.body?.reach ?? 2.3) - 0.15;
  // (fz, −fx) is the left of travel: a right turn (+1) blinks on the other side.
  const across = -side * ((s.body?.halfWidth ?? 0.95) - 0.1);
  for (const along of [reach, -reach]) {
    const x = s.x + fx * along + fz * across;
    const z = s.z + fz * along - fx * across;
    glows.addFlat(x, 0.9, z, s.heading, 0.7, 0.7, 1.6, 0.75, 0.1, GLOW.disc);
  }
}

/** Four amber blinkers at the corners of `v`. */
export function hazards(glows: GlowSprites, view: Rect, v: Vehicle): void {
  const s = v.sim;
  if (!v.mesh.root.visible || !near(view, s.x, s.z, 4)) return;
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  const reach = (s.body?.reach ?? 2.3) - 0.15;
  const half = (s.body?.halfWidth ?? 0.95) - 0.1;
  for (let k = 0; k < 4; k++) {
    const along = k < 2 ? reach : -reach;
    const across = k % 2 ? half : -half;
    const x = s.x + fx * along + fz * across;
    const z = s.z + fz * along - fx * across;
    glows.addFlat(x, 0.9, z, s.heading, 0.9, 0.9, 1.6, 0.75, 0.1, GLOW.disc);
  }
}
