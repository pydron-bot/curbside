/**
 * Passers-by reacting to the player (rules in systems/passersBy.ts):
 *
 *  - Bumped into on foot: the scuffles' barge check (scenes/fights.ts) hands
 *    over a bump nothing came of (a walk into someone, or a barge with
 *    nobody beside them to fall into): they stop, turn and shove back (a
 *    `punch` and a little push) or shout (`shout`: OI!), or let it go.
 *    Once per person every few seconds.
 *  - Leapt clear of the player's car (crowd.ts dodge: driving fast at them,
 *    or up onto the pavement): once they've landed, most turn and shake a
 *    fist after it (`shout`).
 *  - A flash car (a sports car, a limo, a muscle car) standing at the kerb
 *    near the player, theirs (got out of, or sat in) or parked: a passer-by
 *    or two stop to take a photo of it for a few seconds (the witnesses'
 *    phone pose, the screen lit and a flash with each `photo`).
 *
 * Only in play (nothing to react to behind the title). People held at most
 * a few seconds, within the scenes' people cap.
 */
import { speed, CAR_BODY, type VehicleState } from '../../entities/vehicle';
import { BUSY, IN_PLAY } from '../../systems/cityScenes';
import type { PedAgent } from '../../systems/crowd';
import { PHOTO_DIST, bumpReaction, flashCar, photoSpot, shakesFist, type Spot } from '../../systems/passersBy';
import type { CrowdPed, Vehicle } from '../population';
import type { Scene, SceneCtx } from '../cityLife';
import type { LabelSink } from '../debugLabels';
import type { Fights } from './fights';
import { ambientRoom } from './people';
import { passer, route, saveRoute, standAt, walkOff, type Route } from './passersBy';
import { len2 } from '../../core/len';

/** Reactions going at once (fists, shouts, shoves). */
export const MAX_REACTIONS = 4;
/** Someone answers a bump at most once in this long, s. */
const BUMP_COOLDOWN = 6;
/** A shove back pushes the player this hard, m/s. */
const SHOVE_PUSH = 4;
/** How long each holds them: a shout, a shove, a fist shaken (a shake every SHAKE_EVERY), s. */
const SHOUT_SECONDS = 1.1;
const SHOVE_SECONDS = 1;
const FIST_SECONDS = [1.6, 2.4] as const;
const SHAKE_EVERY = 0.55;
/** Someone who leapt clear is remembered this long for a fist once they've landed, s. */
const DODGE_MEMORY = 4;
/** Photos: the car stood still (slower than this, m/s), this near the player, m... */
const PARKED_SPEED = 0.8;
const PHOTO_RANGE = 40;
/** ...people this near it come over, m; at most this many each, this many at once. */
const PHOTO_DRAW = 15;
const PHOTOGRAPHERS = 2;
export const MAX_PHOTOGRAPHERS = 4;
/** Photographing it for this long, a shot every so often, s; the flash lasts this long, s. */
const PHOTO_SECONDS = [3.5, 6.5] as const;
const SHOT_EVERY = [1, 2.2] as const;
export const FLASH = 0.12;
/** Not at their spot in this long (in the way of something), they give up, s. */
const GET_THERE = 8;
/** Share of photo ops that go to a parked flash car that isn't the player's. */
const PARKED_SHARE = 0.35;

type ActKind = 'fist' | 'shout' | 'shove';

interface Act {
  c: CrowdPed;
  r: Route;
  kind: ActKind;
  timer: number;
  until: number;
  /** The car they shake a fist after, else they face the player. */
  car: VehicleState | null;
  shakeIn: number;
}

/** Someone photographing a car. */
export interface Snap {
  c: CrowdPed;
  r: Route;
  car: Vehicle;
  timer: number;
  until: number;
  shotIn: number;
  /** Seconds left on the camera's flash (render/peopleLook.ts). */
  flash: number;
  there: boolean;
}

interface Dodger {
  c: CrowdPed;
  car: VehicleState;
  at: number;
}

export class Reactions implements Scene {
  /** Runs on Low Key too. */
  readonly island = true;
  /** Someone leapt clear of the player's car (the only reader of crowd.ts `dodged`; Low Key's barks listen here). */
  onDodge: ((c: CrowdPed) => void) | null = null;

  /** The director's reactions scene. */
  static of(life: SceneCtx): Reactions | null {
    for (const s of life.scenes) if (s instanceof Reactions) return s;
    return null;
  }
  readonly kind = 'reactions';
  readonly acts: Act[] = [];
  readonly snaps: Snap[] = [];
  private readonly dodgers: Dodger[] = [];
  private readonly actPool: Act[] = [];
  private readonly snapPool: Snap[] = [];
  private readonly lastBump = new WeakMap<PedAgent, number>();
  private scan = 0;
  private photoScan = 0;
  private readonly spot: Spot = { x: 0, z: 0, heading: 0 };

  constructor(
    private readonly life: SceneCtx,
    fights: Fights,
  ) {
    // No shoving the player about in the cold open or a quiet activity.
    life.clock.define('react', { every: [0.3, 0.9], cap: MAX_REACTIONS, first: 1, hold: BUSY });
    life.clock.define('photo', { every: [12, 30], cap: MAX_PHOTOGRAPHERS, first: 12, range: PHOTO_RANGE, hold: IN_PLAY });
    fights.bumped = (c, hard) => this.bumped(c, hard);
  }

  get running(): number {
    return this.acts.length + this.snaps.length;
  }

  step(dt: number): void {
    for (let i = this.acts.length - 1; i >= 0; i--) {
      const a = this.acts[i];
      if (this.stepAct(a, dt)) continue;
      walkOff(this.life, a.c, a.r);
      a.car = null;
      this.acts.splice(i, 1);
      this.actPool.push(a);
    }
    for (let i = this.snaps.length - 1; i >= 0; i--) {
      const s = this.snaps[i];
      if (this.stepSnap(s, dt)) continue;
      walkOff(this.life, s.c, s.r);
      this.snaps.splice(i, 1);
      this.snapPool.push(s);
    }
    if ((this.scan -= dt) <= 0) {
      this.scan = 0.2;
      this.dodges();
    }
    if ((this.photoScan -= dt) <= 0) {
      this.photoScan = 1;
      if (this.life.d.playing() && this.life.due('photo', this.snaps.length)) this.lookForPhoto();
    }
  }

  reset(): void {
    for (const a of this.acts) {
      walkOff(this.life, a.c, null);
      a.car = null;
      this.actPool.push(a);
    }
    for (const s of this.snaps) {
      walkOff(this.life, s.c, null);
      this.snapPool.push(s);
    }
    this.acts.length = 0;
    this.snaps.length = 0;
    this.dodgers.length = 0;
  }

  describe(out: LabelSink): void {
    for (const a of this.acts) out.ped(a.c, a.kind === 'fist' ? 'SHAKING FIST' : a.kind === 'shove' ? 'SHOVING BACK' : 'SHOUTING (OI!)', 'people');
    for (const s of this.snaps) out.ped(s.c, 'PHOTOGRAPHING', 'people');
  }

  /**
   * Debug (__ub): a passer-by or two come and photograph a car: the
   * player's (in it or just out), else the nearest parked flash car, else
   * the nearest parked car.
   */
  force(): boolean {
    const life = this.life;
    const p = life.d.player;
    let car = p.driving ?? p.lastDriven;
    if (!car || !car.mesh.root.visible || car.damage.wrecked) car = this.nearestParked(true, 80) ?? this.nearestParked(false, 40);
    if (!car) return false;
    return this.photograph(car, 40) > 0;
  }

  /** The player bumped into `c` (scenes/fights.ts' barge check): a shove back, an OI!, or nothing. */
  private bumped(c: CrowdPed, hard: boolean): void {
    const life = this.life;
    if (!life.d.playing()) return;
    const a = c.agent;
    const now = life.now;
    if (now - (this.lastBump.get(a) ?? -Infinity) < BUMP_COOLDOWN) return;
    this.lastBump.set(a, now);
    const how = bumpReaction(life.d.rand, a.temper, hard);
    if (how === 'none' || !ambientRoom(life) || !life.due('react', this.acts.length)) return;
    this.act(c, how, null);
    const p = life.d.player.ped;
    if (how === 'shove') {
      const dx = p.x - a.s.x;
      const dz = p.z - a.s.z;
      const d = len2(dx, dz) || 1;
      p.vx += (dx / d) * SHOVE_PUSH;
      p.vz += (dz / d) * SHOVE_PUSH;
      a.s.heading = Math.atan2(dx, dz);
      c.model.punch(0);
      life.d.bus.emit({ type: 'punch', x: a.s.x, z: a.s.z, hit: true, byPlayer: false });
    } else c.model.hail(SHOUT_SECONDS);
    life.emit('shout', a.s.x, a.s.z);
  }

  /** Remember who leapt clear of the player's car; once they've landed, a fist after it. */
  private dodges(): void {
    const life = this.life;
    const p = life.d.player;
    const mine = p.driving?.sim ?? null;
    const now = life.now;
    const crowd = life.d.population.crowd;
    for (let i = 0; i < crowd.length; i++) {
      const c = crowd[i];
      const a = c.agent;
      if (!a.dodged) continue;
      const car = a.dodged;
      a.dodged = null;
      if (car === mine) this.onDodge?.(c);
      if (car !== mine || !a.street || a.scene || a.role !== 'civilian' || !life.d.playing() || this.dodgers.length >= MAX_REACTIONS * 2) continue;
      let known = false;
      for (const d of this.dodgers) if (d.c === c) known = true;
      if (!known) this.dodgers.push({ c, car, at: now });
    }
    for (let i = this.dodgers.length - 1; i >= 0; i--) {
      const d = this.dodgers[i];
      const a = d.c.agent;
      if (!life.present(d.c) || a.scene || a.mode === 'down' || now - d.at > DODGE_MEMORY) {
        this.dodgers.splice(i, 1);
        continue;
      }
      // Still leaping clear.
      if (a.mode !== 'walk') continue;
      this.dodgers.splice(i, 1);
      if (!shakesFist(life.d.rand, a.temper) || !ambientRoom(life) || !life.due('react', this.acts.length)) continue;
      this.act(d.c, 'fist', d.car);
      d.c.model.hail(0.5);
      life.emit('shout', a.s.x, a.s.z);
    }
  }

  private act(c: CrowdPed, kind: ActKind, car: VehicleState | null): void {
    const life = this.life;
    life.clock.start('react', life.now);
    const a = this.actPool.pop() ?? { c, r: route(), kind, timer: 0, until: 0, car: null, shakeIn: 0 };
    a.c = c;
    a.kind = kind;
    a.timer = 0;
    a.car = car;
    a.shakeIn = 0.35;
    a.until = kind === 'fist' ? FIST_SECONDS[0] + life.d.rand() * (FIST_SECONDS[1] - FIST_SECONDS[0]) : kind === 'shove' ? SHOVE_SECONDS : SHOUT_SECONDS;
    saveRoute(c.agent, a.r);
    life.borrow(c);
    c.agent.march = true;
    this.acts.push(a);
  }

  /** One reaction's step; false when they walk on. */
  private stepAct(a: Act, dt: number): boolean {
    const life = this.life;
    const c = a.c;
    const ag = c.agent;
    a.timer += dt;
    if (!life.present(c) || !ag.scene || (ag.mode !== 'arrest' && ag.mode !== 'walk')) return false;
    life.walkTo(c, ag.s.x, ag.s.z);
    if (a.car) life.lookAt(c, a.car.x, a.car.z);
    else {
      const p = life.d.player.position;
      life.lookAt(c, p.x, p.z);
    }
    if (a.kind === 'fist' && (a.shakeIn -= dt) <= 0) {
      a.shakeIn = SHAKE_EVERY;
      c.model.punch(0);
    }
    return a.timer < a.until;
  }

  /** A flash car stood at the kerb near the player: the player's own first, else now and then a parked one. */
  private lookForPhoto(): void {
    const life = this.life;
    const p = life.d.player;
    let car: Vehicle | null = null;
    const own = p.driving ?? p.lastDriven;
    if (own && flashCar(own.archetype) && own.mesh.root.visible && !own.damage.wrecked && speed(own.sim) < PARKED_SPEED && life.distance(own.sim.x, own.sim.z) < PHOTO_RANGE) car = own;
    if (!car && life.d.rand() < PARKED_SHARE) {
      const v = this.nearestParked(true, PHOTO_RANGE);
      if (v && life.inView(v.sim.x, v.sim.z, -2)) car = v;
    }
    if (!car || this.photographing(car) || this.photograph(car, PHOTO_DRAW) === 0) life.clock.defer('photo', life.now, 3);
  }

  /** Is anyone photographing `car` already? */
  private photographing(car: Vehicle): boolean {
    for (const s of this.snaps) if (s.car === car) return true;
    return false;
  }

  /** Up to PHOTOGRAPHERS passers-by within `draw` m of `car` come and photograph it; how many. */
  private photograph(car: Vehicle, draw: number): number {
    const life = this.life;
    let n = 0;
    for (let k = 0; k < PHOTOGRAPHERS && this.snaps.length < MAX_PHOTOGRAPHERS && ambientRoom(life); k++) {
      let best: CrowdPed | null = null;
      let bestD = draw;
      for (const c of life.d.population.crowd) {
        if (!passer(c) || c.agent.temper !== 'calm') continue;
        const d = len2(c.agent.s.x - car.sim.x, c.agent.s.z - car.sim.z);
        if (d < bestD) (best = c), (bestD = d);
      }
      if (!best) break;
      const s = this.snapPool.pop() ?? { c: best, r: route(), car, timer: 0, until: 0, shotIn: 0, flash: 0, there: false };
      s.c = best;
      s.car = car;
      s.timer = 0;
      s.until = PHOTO_SECONDS[0] + life.d.rand() * (PHOTO_SECONDS[1] - PHOTO_SECONDS[0]);
      s.shotIn = 0.4;
      s.flash = 0;
      s.there = false;
      saveRoute(best.agent, s.r);
      life.borrow(best);
      best.agent.march = true;
      this.snaps.push(s);
      n++;
    }
    if (n > 0) life.clock.start('photo', life.now);
    return n;
  }

  /** One photographer's step; false when they walk on (done, or the car's gone). */
  private stepSnap(s: Snap, dt: number): boolean {
    const life = this.life;
    const c = s.c;
    const a = c.agent;
    s.flash = Math.max(0, s.flash - dt);
    if (!life.present(c) || !a.scene || (a.mode !== 'arrest' && a.mode !== 'walk')) return false;
    const car = s.car.sim;
    // Driven off (or gone): nothing left to photograph.
    if (!s.car.mesh.root.visible || s.car.damage.wrecked || speed(car) > 3) return false;
    const spot = photoSpot(car.x, car.z, a.s.x, a.s.z, PHOTO_DIST + (car.body ?? CAR_BODY).reach - CAR_BODY.reach, this.spot);
    s.timer += dt;
    if (!s.there) {
      life.lookAt(c, car.x, car.z);
      if (standAt(life, c, spot.x, spot.z)) {
        s.there = true;
        s.timer = 0;
      }
      // Too long getting there: forget it.
      return s.timer < GET_THERE;
    }
    life.walkTo(c, a.s.x, a.s.z);
    life.lookAt(c, car.x, car.z);
    c.phone = true;
    if ((s.shotIn -= dt) <= 0) {
      s.shotIn = SHOT_EVERY[0] + life.d.rand() * (SHOT_EVERY[1] - SHOT_EVERY[0]);
      s.flash = FLASH;
      life.emit('photo', a.s.x, a.s.z);
    }
    return s.timer < s.until;
  }

  /** The nearest parked car (a flash one if `flash`) within `range` m of the player. */
  private nearestParked(flash: boolean, range: number): Vehicle | null {
    const life = this.life;
    let best: Vehicle | null = null;
    let bestD = range;
    for (const v of life.d.vehicles) {
      if (!v.parked || !v.mesh.root.visible || v.damage.wrecked || (flash && !flashCar(v.archetype))) continue;
      const d = life.distance(v.sim.x, v.sim.z);
      if (d < bestD) (best = v), (bestD = d);
    }
    return best;
  }
}
