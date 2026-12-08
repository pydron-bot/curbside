/**
 * Who's walking (rules in systems/passersBy.ts): a share of the passers-by
 * coming into range (picked out of view, so nobody changes in front of
 * the camera) are
 *
 *  - Joggers: round the loop at a run (3.2–3.8 m/s: crowd.ts `jog`), in
 *    bright sports colours, weaving round walkers in their way; most in
 *    the morning and the evening, hardly any in the rain or at night.
 *  - On their phone: dawdling (~0.75 m/s) with it held up (CrowdPed.phone:
 *    the witnesses' pose; its screen lit in the dark, render/peopleLook.ts).
 *    Now and then one walks into a lamppost, a bollard or someone else: a
 *    stagger (`bump`; the one walked into may shout), the phone down, a
 *    sheepish look round, then on their way.
 *
 * Neither is held by a scene (they're ordinary passers-by any scene may
 * borrow), bar the few moments after walking into something.
 */
import type { PedAgent } from '../../systems/crowd';
import { PHONE_PACE, PHONE_SHARE, jogPace, jogShare } from '../../systems/passersBy';
import { barges, sidestep } from '../../systems/streetPeople';
import type { CrowdPed } from '../population';
import type { Scene, SceneCtx } from '../cityLife';
import type { LabelSink } from '../debugLabels';
import { ambientRoom } from './people';
import { route, saveRoute, walkOff, type Route } from './passersBy';

/** Joggers about at once (near the player), and how far out they're kept track of, m. */
export const MAX_JOGGERS = 6;
const NEAR = 70;
/** A jogger keeps this far from a walker ahead, stepping aside at most this fast, m, m/s. */
const WEAVE = 1.05;
const WEAVE_SPEED = 2.6;
/** Bright tops and dark leggings. */
const JOG_SHIRTS = ['#ff3d7f', '#2ee6a8', '#ffd23f', '#3fa9ff', '#f4f4f4', '#ff7a1a'];
const JOG_PANTS = ['#16161a', '#2b2f3a', '#3a2f4a'];

/** The share of walkers on their phone is kept at most this many near the player. */
export const MAX_PHONES = 6;
/** Someone on their phone walks into what's this far ahead of them, m (a post's radius is ~0.2). */
const LOOK_AHEAD = 0.42;
const POST = 0.12;
/** ...or someone this close ahead of them, m. */
const PERSON = 0.6;
/** Bumps only this near the player, m. */
const BUMP_RANGE = 45;
/** Reeling, then looking round (phone down), s. */
const REEL = 0.45;
const SHEEPISH = 1.9;
/** Share of people walked into who shout about it (a temper always does). */
const SHOUTS = 0.4;

export class Joggers implements Scene {
  /** Runs on Low Key too. */
  readonly island = true;
  readonly kind = 'joggers';
  /** Joggers near the player now (refreshed twice a second). */
  readonly joggers: CrowdPed[] = [];
  /** Everyone seen (rolled once), and a jogger's own pace (they don't hurry in the rain). */
  private readonly seen = new WeakSet<PedAgent>();
  private readonly pace = new WeakMap<PedAgent, number>();
  private scan = 0;
  private readonly out = { x: 0, z: 0 };

  constructor(private readonly life: SceneCtx) {
    life.clock.define('jog', { every: [0.5, 2], cap: MAX_JOGGERS, first: 1 });
  }

  get running(): number {
    return this.joggers.length;
  }

  step(dt: number): void {
    if ((this.scan -= dt) <= 0) {
      this.scan = 0.5;
      this.refresh();
    }
    this.weave(dt);
  }

  reset(): void {
    this.joggers.length = 0;
  }

  describe(out: LabelSink): void {
    for (const c of this.joggers) if (!c.agent.scene && c.agent.mode === 'walk') out.ped(c, 'JOGGING', 'people');
  }

  /** Debug (__ub): the nearest passer-by sets off jogging. */
  force(): boolean {
    const life = this.life;
    let best: CrowdPed | null = null;
    let bestD = Infinity;
    for (const c of life.d.population.crowd) {
      const a = c.agent;
      if (!a.street || a.scene || a.role !== 'civilian' || a.mode !== 'walk' || a.jog) continue;
      const d = life.distance(a.s.x, a.s.z);
      if (d < bestD) (best = c), (bestD = d);
    }
    if (!best) return false;
    this.make(best);
    this.refresh();
    return true;
  }

  /** New walkers rolled (out of view), the joggers listed and kept to their pace. */
  private refresh(): void {
    const life = this.life;
    const mood = life.d.mood;
    const share = jogShare(mood?.hour ?? life.d.hour?.() ?? 13, mood?.rain ?? 0);
    const rand = life.d.rand;
    // The joggers about first, so the cap counts them all before anyone new is rolled.
    this.joggers.length = 0;
    for (const c of life.d.population.crowd) {
      const a = c.agent;
      if (!a.jog || !a.street || life.distance(a.s.x, a.s.z) > NEAR) continue;
      this.joggers.push(c);
      const p = this.pace.get(a);
      if (p !== undefined && !a.scene) a.pace = p;
    }
    for (const c of life.d.population.crowd) {
      const a = c.agent;
      if (!a.street || a.role !== 'civilian' || this.seen.has(a)) continue;
      // Rolled once, out of view (nobody breaks into a run on camera) and never someone a scene has.
      if (a.scene || a.mode !== 'walk' || life.inView(a.s.x, a.s.z, 3)) continue;
      this.seen.add(a);
      if (c.phone || rand() >= share || !life.due('jog', this.joggers.length)) continue;
      this.make(c);
      life.clock.start('jog', life.now);
      if (life.distance(a.s.x, a.s.z) <= NEAR) this.joggers.push(c);
    }
  }

  private make(c: CrowdPed): void {
    const a = c.agent;
    const rand = this.life.d.rand;
    this.seen.add(a);
    a.jog = true;
    a.pace = jogPace(rand);
    this.pace.set(a, a.pace);
    c.phone = false;
    c.model.setOutfit({ shirt: JOG_SHIRTS[Math.floor(rand() * JOG_SHIRTS.length)], pants: JOG_PANTS[Math.floor(rand() * JOG_PANTS.length)] });
  }

  /** Joggers ease round a walker ahead of them (people don't otherwise collide). */
  private weave(dt: number): void {
    const crowd = this.life.d.population.crowd;
    for (let i = 0; i < this.joggers.length; i++) {
      const j = this.joggers[i];
      const a = j.agent;
      if (a.mode !== 'walk' || a.scene) continue;
      const moved = j.lod ? j.lod.dt : dt;
      if (moved === 0) continue;
      const s = a.s;
      for (let k = 0; k < crowd.length; k++) {
        const w = crowd[k];
        if (w === j || w.agent.mode === 'down') continue;
        const o = w.agent.s;
        const dx = o.x - s.x;
        const dz = o.z - s.z;
        // Only someone ahead of them.
        if (Math.abs(dx) > WEAVE || Math.abs(dz) > WEAVE || dx * s.vx + dz * s.vz <= 0) continue;
        if (sidestep(s.x, s.z, s.vx, s.vz, o.x, o.z, WEAVE, WEAVE_SPEED * moved, this.out)) {
          s.x = this.out.x;
          s.z = this.out.z;
        }
      }
    }
  }
}

interface Oops {
  c: CrowdPed;
  r: Route;
  timer: number;
  /** Which way they look round first (±1), from the way they were facing. */
  side: number;
  facing: number;
}

export class PhoneZombies implements Scene {
  /** Runs on Low Key too. */
  readonly island = true;
  readonly kind = 'phones';
  /** People on their phone near the player now (refreshed 4× a second). */
  readonly phones: CrowdPed[] = [];
  /** Those just walked into something (looking round, phone down). */
  readonly oops: Oops[] = [];
  private readonly pool: Oops[] = [];
  private readonly seen = new WeakSet<PedAgent>();
  private readonly onPhone = new WeakSet<PedAgent>();
  private scan = 0;

  constructor(private readonly life: SceneCtx) {
    // The clock spaces out the bumps: one every few seconds at most, two going at once.
    life.clock.define('phone', { every: [10, 24], cap: 2, first: 5, range: BUMP_RANGE });
  }

  get running(): number {
    return this.oops.length;
  }

  step(dt: number): void {
    for (let i = this.oops.length - 1; i >= 0; i--) {
      const o = this.oops[i];
      if (this.stepOops(o, dt)) continue;
      walkOff(this.life, o.c, o.r);
      this.oops.splice(i, 1);
      this.pool.push(o);
    }
    if ((this.scan -= dt) > 0) return;
    this.scan = 0.25;
    this.refresh();
    if (this.life.due('phone', this.oops.length) && ambientRoom(this.life)) this.lookForBumps();
  }

  reset(): void {
    for (const o of this.oops) {
      walkOff(this.life, o.c, null);
      this.pool.push(o);
    }
    this.oops.length = 0;
    this.phones.length = 0;
  }

  describe(out: LabelSink): void {
    for (const c of this.phones) if (!c.agent.scene) out.ped(c, 'ON PHONE', 'people');
    for (const o of this.oops) out.ped(o.c, 'OOPS (walked into it)', 'people');
  }

  /** Is `c` one of the people on their phone (walking with it, not a witness's call)? */
  has(c: CrowdPed): boolean {
    return this.onPhone.has(c.agent);
  }

  /** Debug (__ub): the nearest passer-by gets their phone out (and walks into the next thing). */
  force(): boolean {
    const life = this.life;
    let best: CrowdPed | null = null;
    let bestD = Infinity;
    for (const c of life.d.population.crowd) {
      const a = c.agent;
      if (!a.street || a.scene || a.role !== 'civilian' || a.mode !== 'walk' || a.jog || this.onPhone.has(a)) continue;
      const d = life.distance(a.s.x, a.s.z);
      if (d < bestD) (best = c), (bestD = d);
    }
    if (!best) return false;
    this.seen.add(best.agent);
    this.onPhone.add(best.agent);
    life.clock.defer('phone', life.now, 1);
    this.refresh();
    return true;
  }

  /** New walkers rolled (out of view); everyone on their phone holds it up and dawdles. */
  private refresh(): void {
    const life = this.life;
    const rand = life.d.rand;
    this.phones.length = 0;
    for (const c of life.d.population.crowd) {
      const a = c.agent;
      if (!a.street || a.role !== 'civilian') continue;
      if (!this.seen.has(a)) {
        if (a.scene || a.mode !== 'walk' || life.inView(a.s.x, a.s.z, 3)) continue;
        this.seen.add(a);
        if (a.jog || rand() >= PHONE_SHARE) continue;
        this.onPhone.add(a);
      }
      if (!this.onPhone.has(a) || a.scene || a.jog) continue;
      // Phone up while walking (a scene holding them decides for itself; running, it's away).
      c.phone = a.mode === 'walk';
      if (!c.phone) continue;
      a.pace = PHONE_PACE;
      if (this.phones.length < MAX_PHONES * 2 && life.distance(a.s.x, a.s.z) < NEAR) this.phones.push(c);
    }
  }

  /** Someone on their phone about to walk into a post or a person: oops. */
  private lookForBumps(): void {
    const life = this.life;
    const crowd = life.d.population.crowd;
    for (let i = 0; i < this.phones.length; i++) {
      const c = this.phones[i];
      const a = c.agent;
      if (a.scene || a.mode !== 'walk' || a.stagger > 0) continue;
      const s = a.s;
      if (life.distance(s.x, s.z) > BUMP_RANGE) continue;
      const sp = Math.sqrt(s.vx * s.vx + s.vz * s.vz);
      if (sp < 0.3) continue;
      const px = s.x + (s.vx / sp) * LOOK_AHEAD;
      const pz = s.z + (s.vz / sp) * LOOK_AHEAD;
      if (life.d.solid?.(px, pz, POST)) {
        this.bump(c, null);
        return;
      }
      for (let k = 0; k < crowd.length; k++) {
        const w = crowd[k];
        if (w === c || w.agent.mode === 'down' || w.agent.role !== 'civilian') continue;
        if (!barges(s.x, s.z, s.vx, s.vz, w.agent.s.x, w.agent.s.z, 0.3, PERSON)) continue;
        this.bump(c, w);
        return;
      }
    }
  }

  /** Walked into `who` (or a post): a stagger back, the phone down, and a look round. */
  private bump(c: CrowdPed, who: CrowdPed | null): void {
    const life = this.life;
    const a = c.agent;
    const s = a.s;
    life.clock.start('phone', life.now);
    const o = this.pool.pop() ?? { c, r: route(), timer: 0, side: 1, facing: 0 };
    o.c = c;
    o.timer = 0;
    o.side = life.d.rand() < 0.5 ? -1 : 1;
    o.facing = s.heading;
    saveRoute(a, o.r);
    a.stagger = REEL;
    s.vx *= -0.9;
    s.vz *= -0.9;
    c.phone = false;
    life.borrow(c);
    a.march = true;
    this.oops.push(o);
    life.emit('bump', s.x, s.z);
    if (!who) return;
    const w = who.agent;
    // The one walked into: a jolt, and maybe a word.
    if (w.mode === 'walk' || w.mode === 'arrest') w.stagger = Math.max(w.stagger, 0.25);
    if (w.temper !== 'calm' || life.d.rand() < SHOUTS) {
      who.model.hail(0.8);
      life.emit('shout', w.s.x, w.s.z);
    }
  }

  /** Reeling, then a sheepish look either way, phone down; false when they walk on. */
  private stepOops(o: Oops, dt: number): boolean {
    const life = this.life;
    const c = o.c;
    const a = c.agent;
    o.timer += dt;
    if (!life.present(c) || !a.scene || (a.mode !== 'arrest' && a.mode !== 'walk')) return false;
    const s = a.s;
    life.walkTo(c, s.x, s.z);
    // Left, then right (or the other way), round about them.
    const h = o.facing + o.side * (o.timer < REEL + SHEEPISH / 2 ? 1.2 : -1.2);
    life.lookAt(c, s.x + Math.sin(h) * 3, s.z + Math.cos(h) * 3);
    return o.timer < REEL + SHEEPISH;
  }
}
