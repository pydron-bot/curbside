/**
 * Passers-by stopping for each other on the pavement (rules in
 * systems/passersBy.ts):
 *
 *  - Chats: two walkers who meet head on now and then stop face to face, a
 *    wave on meeting, talk 4–10 s (a third passing may join them), wave
 *    goodbye and walk on the way they were going. Walkers step round them
 *    (scenes/pavement.ts).
 *  - Arguments: now and then two passers-by close together stop and have
 *    it out: face to face, each in turn jabbing a finger or throwing up an
 *    arm, raised voices (`argue`). Others give them a wide berth or stop to
 *    watch (a Gathering crowd); one in four comes to blows, handed to the
 *    scuffles (Fights.argument: the shove-off, then fists), else they part
 *    after 9–15 s.
 *
 * Ambient, so nothing holds the chats off; an argument only comes to blows
 * when the scuffles may start (their holds). Records are pooled: allocation
 * only when the pool grows.
 */
import { chatSpot, CHAT_GAP, meets, planArgument, type ArguePlan, type Spot } from '../../systems/passersBy';
import { sidestep } from '../../systems/streetPeople';
import type { CrowdPed } from '../population';
import type { Scene, SceneCtx } from '../cityLife';
import { labelMembers, type LabelSink } from '../debugLabels';
import type { Fights } from './fights';
import { Gathering } from './gathering';
import { ambientRoom } from './people';
import { passer, route, saveRoute, standAt, walkOff, type Route } from './passersBy';
import { len2 } from '../../core/len';

/** Chats start only this near the player, m (someone should see them). */
const CHAT_RANGE = 60;
/** At most this many chats at once. */
export const MAX_CHATS = 3;
/** A chat's talk, s (once they've met). */
const TALK = [4, 10] as const;
/** Giving up on getting face to face after this long, they just talk where they are, s. */
const MEET_WITHIN = 3;
/** A passer-by this close to a chat of two may join it, with this chance a look (once a second). */
const JOIN_REACH = 4;
const JOIN_CHANCE = 0.3;
/** Arguments: this far from the player, m; the two this close together, m. */
const ARGUE_RANGE = [8, 55] as const;
const ARGUE_PAIR = 2.8;
/** They stand this far apart, m. */
const ARGUE_GAP = 1.5;
/** One beat of an argument (a jab, or an arm thrown up), s; raised voices this often. */
const BEAT = 1.1;
const SHOUT_EVERY = 2.2;
/** Walkers keep this far from an argument's middle, stepping aside at most this fast, m, m/s. */
const BERTH = 2.4;
const BERTH_SPEED = 1.6;

interface Chat {
  peds: CrowdPed[];
  routes: Route[];
  mx: number;
  mz: number;
  ux: number;
  uz: number;
  timer: number;
  talk: number;
  met: boolean;
  lookIn: number;
}

export class Chats implements Scene {
  /** Runs on Low Key too. */
  readonly island = true;
  readonly kind = 'chats';
  readonly chats: Chat[] = [];
  private readonly pool: Chat[] = [];
  private scan = 0;
  private readonly spot: Spot = { x: 0, z: 0, heading: 0 };

  constructor(private readonly life: SceneCtx) {
    life.clock.define('chat', { every: [4, 10], cap: MAX_CHATS, first: 6, range: CHAT_RANGE });
  }

  get running(): number {
    return this.chats.length;
  }

  step(dt: number): void {
    for (let i = this.chats.length - 1; i >= 0; i--) {
      const c = this.chats[i];
      if (this.stepChat(c, dt)) continue;
      this.end(c);
      this.chats.splice(i, 1);
    }
    if ((this.scan -= dt) > 0) return;
    this.scan = 0.4;
    if (this.life.due('chat', this.chats.length) && ambientRoom(this.life, 2)) this.lookForMeeting();
  }

  reset(): void {
    for (const c of this.chats) this.end(c);
    this.chats.length = 0;
  }

  describe(out: LabelSink): void {
    for (const c of this.chats) labelMembers(out, c.peds, 'CHATTING', false);
  }

  /** Debug (__ub): the two passers-by nearest the player stop for a chat. */
  force(): boolean {
    const [a, b] = nearestTwo(this.life);
    if (!a || !b || !ambientRoom(this.life, 2)) return false;
    this.start(a, b);
    return true;
  }

  /** Two walkers meeting head on near the player: they stop. */
  private lookForMeeting(): void {
    const life = this.life;
    const crowd = life.d.population.crowd;
    for (let i = 0; i < crowd.length; i++) {
      const a = crowd[i];
      if (!passer(a)) continue;
      const as = a.agent.s;
      if (!life.near('chat', as.x, as.z)) continue;
      for (let j = i + 1; j < crowd.length; j++) {
        const b = crowd[j];
        if (!passer(b)) continue;
        const bs = b.agent.s;
        if (!meets(as.x, as.z, as.vx, as.vz, bs.x, bs.z, bs.vx, bs.vz)) continue;
        this.start(a, b);
        return;
      }
    }
  }

  private start(a: CrowdPed, b: CrowdPed): void {
    const life = this.life;
    life.clock.start('chat', life.now);
    const c = this.pool.pop() ?? { peds: [], routes: [route(), route(), route()], mx: 0, mz: 0, ux: 1, uz: 0, timer: 0, talk: 0, met: false, lookIn: 0 };
    c.peds.length = 0;
    const as = a.agent.s;
    const bs = b.agent.s;
    c.mx = (as.x + bs.x) / 2;
    c.mz = (as.z + bs.z) / 2;
    const d = len2(bs.x - as.x, bs.z - as.z) || 1;
    c.ux = (bs.x - as.x) / d;
    c.uz = (bs.z - as.z) / d;
    c.timer = 0;
    c.talk = TALK[0] + life.d.rand() * (TALK[1] - TALK[0]);
    c.met = false;
    c.lookIn = 1;
    this.join(c, a);
    this.join(c, b);
    this.chats.push(c);
  }

  private join(c: Chat, p: CrowdPed): void {
    const i = c.peds.length;
    saveRoute(p.agent, c.routes[i]);
    this.life.borrow(p);
    p.agent.march = true;
    // Phone away to talk (walkers.ts gets it out again once they walk on).
    p.phone = false;
    c.peds.push(p);
  }

  /** One chat's step; false when it's over. */
  private stepChat(c: Chat, dt: number): boolean {
    const life = this.life;
    c.timer += dt;
    for (let i = c.peds.length - 1; i >= 0; i--) {
      const p = c.peds[i];
      const m = p.agent.mode;
      if (life.present(p) && p.agent.scene && m !== 'down' && m !== 'flee' && m !== 'fight' && m !== 'shoot') continue;
      // Scared off, knocked over or taken by something else: out of it (routes stay paired with their people).
      walkOff(life, p, null);
      c.peds.splice(i, 1);
      const r = c.routes[i];
      c.routes.splice(i, 1);
      c.routes.push(r);
    }
    if (c.peds.length < 2) return false;
    let there = true;
    for (let i = 0; i < c.peds.length; i++) {
      const p = c.peds[i];
      const s = chatSpot(c.mx, c.mz, c.ux, c.uz, i, CHAT_GAP, this.spot);
      if (!standAt(life, p, s.x, s.z)) there = false;
      life.lookAt(p, s.x + Math.sin(s.heading) * 2, s.z + Math.cos(s.heading) * 2);
    }
    if (!c.met) {
      if (!there && c.timer < MEET_WITHIN) return true;
      // Face to face: hello.
      c.met = true;
      c.peds[0].model.hail(0.9);
      c.peds[1].model.hail(0.7);
      return true;
    }
    if ((c.talk -= dt) <= 0) {
      // Goodbye.
      c.peds[0].model.hail(0.6);
      return false;
    }
    if (c.peds.length === 2 && (c.lookIn -= dt) <= 0) {
      c.lookIn = 1;
      if (c.talk > 3 && ambientRoom(life) && life.d.rand() < JOIN_CHANCE) this.joiner(c);
    }
    return true;
  }

  /** A passer-by right beside a chat of two who knows them: they join it. */
  private joiner(c: Chat): void {
    for (const p of this.life.d.population.crowd) {
      if (!passer(p)) continue;
      const s = p.agent.s;
      if (Math.abs(s.x - c.mx) > JOIN_REACH || Math.abs(s.z - c.mz) > JOIN_REACH || len2(s.x - c.mx, s.z - c.mz) > JOIN_REACH) continue;
      this.join(c, p);
      p.model.hail(0.8);
      return;
    }
  }

  private end(c: Chat): void {
    for (let i = 0; i < c.peds.length; i++) walkOff(this.life, c.peds[i], c.routes[i]);
    c.peds.length = 0;
    this.pool.push(c);
  }
}

interface Argument {
  a: CrowdPed;
  b: CrowdPed;
  ra: Route;
  rb: Route;
  mx: number;
  mz: number;
  ux: number;
  uz: number;
  timer: number;
  plan: ArguePlan;
  ring: Gathering;
  recruitIn: number;
  shoutIn: number;
  beat: number;
}

export class Arguments implements Scene {
  /** Runs on Low Key too. */
  readonly island = true;
  readonly kind = 'arguments';
  readonly args: Argument[] = [];
  private readonly pool: Argument[] = [];
  private scan = 0;
  private readonly out = { x: 0, z: 0 };

  constructor(
    private readonly life: SceneCtx,
    private readonly fights: Fights,
  ) {
    life.clock.define('argue', { every: [30, 70], cap: 1, first: 25, range: ARGUE_RANGE[1] });
  }

  get running(): number {
    return this.args.length;
  }

  step(dt: number): void {
    for (let i = this.args.length - 1; i >= 0; i--) {
      const g = this.args[i];
      const go = this.stepArgument(g, dt);
      if (go === 'on') continue;
      this.end(g, go === 'blows');
      this.args.splice(i, 1);
    }
    if ((this.scan -= dt) > 0) return;
    this.scan = 0.5;
    if (this.life.due('argue', this.args.length) && ambientRoom(this.life, 2)) this.lookForPair();
  }

  reset(): void {
    for (const g of this.args) this.end(g, false);
    this.args.length = 0;
  }

  describe(out: LabelSink): void {
    for (const g of this.args) {
      out.ped(g.a, 'ARGUING', 'people');
      out.ped(g.b, 'ARGUING', 'people');
      labelMembers(out, g.ring.members, 'ONLOOKER', false);
    }
  }

  /** Debug (__ub): the two passers-by nearest the player have words (and, one time in four, more). */
  force(): boolean {
    const [a, b] = nearestTwo(this.life);
    if (!a || !b || !ambientRoom(this.life, 2)) return false;
    // Brought together.
    b.agent.s.x = a.agent.s.x + 1.2;
    b.agent.s.z = a.agent.s.z;
    this.start(a, b);
    return true;
  }

  /** Two passers-by close together near the player, in view if any are. */
  private lookForPair(): void {
    const life = this.life;
    const crowd = life.d.population.crowd;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < crowd.length; i++) {
        const a = crowd[i];
        if (!passer(a)) continue;
        const as = a.agent.s;
        const d = life.distance(as.x, as.z);
        if (d < ARGUE_RANGE[0] || d > ARGUE_RANGE[1] || (pass === 0 && !life.inView(as.x, as.z, -2))) continue;
        for (let j = i + 1; j < crowd.length; j++) {
          const b = crowd[j];
          if (!passer(b)) continue;
          const bs = b.agent.s;
          if (Math.abs(bs.x - as.x) > ARGUE_PAIR || Math.abs(bs.z - as.z) > ARGUE_PAIR || len2(bs.x - as.x, bs.z - as.z) > ARGUE_PAIR) continue;
          this.start(a, b);
          return;
        }
      }
    }
    life.clock.defer('argue', life.now, 3);
  }

  private start(a: CrowdPed, b: CrowdPed): void {
    const life = this.life;
    life.clock.start('argue', life.now);
    const g =
      this.pool.pop() ??
      ({
        a,
        b,
        ra: route(),
        rb: route(),
        mx: 0,
        mz: 0,
        ux: 1,
        uz: 0,
        timer: 0,
        plan: { seconds: 0, blows: 0 },
        ring: new Gathering(life, { kind: 'crowd', capacity: 4, draw: 16, joinChance: 0.35, stay: [5, 10], radius: 3.4 }),
        recruitIn: 0,
        shoutIn: 0,
        beat: -1,
      } satisfies Argument);
    g.a = a;
    g.b = b;
    saveRoute(a.agent, g.ra);
    saveRoute(b.agent, g.rb);
    const as = a.agent.s;
    const bs = b.agent.s;
    g.mx = (as.x + bs.x) / 2;
    g.mz = (as.z + bs.z) / 2;
    const d = len2(bs.x - as.x, bs.z - as.z) || 1;
    g.ux = (bs.x - as.x) / d;
    g.uz = (bs.z - as.z) / d;
    g.timer = 0;
    g.recruitIn = 1.5;
    g.shoutIn = 0.6;
    g.beat = -1;
    planArgument(life.d.rand, a.agent.temper !== 'calm' || b.agent.temper !== 'calm', g.plan);
    life.borrow(a);
    life.borrow(b);
    a.agent.march = true;
    b.agent.march = true;
    a.phone = b.phone = false;
    this.args.push(g);
  }

  /** One argument's step: on, over, or come to blows (the scuffles have them now). */
  private stepArgument(g: Argument, dt: number): 'on' | 'over' | 'blows' {
    const life = this.life;
    g.timer += dt;
    if (!this.standing(g.a) || !this.standing(g.b)) return 'over';
    // Face to face, each in turn jabbing a finger (the jab) and throwing up an arm.
    const beat = Math.floor(g.timer / BEAT) % 4;
    standAt(life, g.a, g.mx - g.ux * (ARGUE_GAP / 2), g.mz - g.uz * (ARGUE_GAP / 2));
    standAt(life, g.b, g.mx + g.ux * (ARGUE_GAP / 2), g.mz + g.uz * (ARGUE_GAP / 2));
    life.lookAt(g.a, g.b.agent.s.x, g.b.agent.s.z);
    life.lookAt(g.b, g.a.agent.s.x, g.a.agent.s.z);
    if (beat !== g.beat) {
      g.beat = beat;
      const who = beat < 2 ? g.a : g.b;
      if (beat % 2 === 0) who.model.punch(0);
      else who.model.hail(0.5);
    }
    if ((g.shoutIn -= dt) <= 0) {
      g.shoutIn = SHOUT_EVERY * (0.8 + 0.4 * life.d.rand());
      const s = (beat < 2 ? g.a : g.b).agent.s;
      life.emit('argue', s.x, s.z);
    }
    // Onlookers, and everyone else giving them a wide berth.
    g.ring.at(g.mx, g.mz);
    if ((g.recruitIn -= dt) <= 0) {
      g.recruitIn = 1;
      if (life.live && ambientRoom(life, 2)) g.ring.recruit();
    }
    g.ring.step(dt);
    this.berth(g, dt);
    if (g.plan.blows > 0 && g.timer > g.plan.blows) {
      g.a.agent.march = false;
      g.b.agent.march = false;
      if (this.fights.argument(g.a, g.b)) return 'blows';
      g.plan.blows = 0;
    }
    return g.timer < g.plan.seconds ? 'on' : 'over';
  }

  /** Walkers passing ease out round the argument (people don't otherwise collide). */
  private berth(g: Argument, dt: number): void {
    const crowd = this.life.d.population.crowd;
    for (let i = 0; i < crowd.length; i++) {
      const c = crowd[i];
      const a = c.agent;
      if (a.mode !== 'walk' || a.scene) continue;
      const s = a.s;
      if (Math.abs(s.x - g.mx) > BERTH || Math.abs(s.z - g.mz) > BERTH) continue;
      const moved = c.lod ? c.lod.dt : dt;
      if (moved > 0 && sidestep(s.x, s.z, s.vx, s.vz, g.mx, g.mz, BERTH, BERTH_SPEED * moved, this.out)) {
        s.x = this.out.x;
        s.z = this.out.z;
      }
    }
  }

  private standing(c: CrowdPed): boolean {
    const a = c.agent;
    return this.life.present(c) && a.scene === true && (a.mode === 'arrest' || a.mode === 'walk');
  }

  /** Over: they go their ways (or, come to blows, the scuffle has them); the onlookers walk on. */
  private end(g: Argument, blows: boolean): void {
    g.ring.close();
    if (!blows) {
      walkOff(this.life, g.a, g.ra);
      walkOff(this.life, g.b, g.rb);
    }
    this.pool.push(g);
  }
}

/** The two free passers-by nearest the player (debug forces). */
function nearestTwo(life: SceneCtx): [CrowdPed | null, CrowdPed | null] {
  let a: CrowdPed | null = null;
  let b: CrowdPed | null = null;
  let da = Infinity;
  let db = Infinity;
  for (const c of life.d.population.crowd) {
    if (!passer(c)) continue;
    const d = life.distance(c.agent.s.x, c.agent.s.z);
    if (d < da) {
      b = a;
      db = da;
      a = c;
      da = d;
    } else if (d < db) {
      b = c;
      db = d;
    }
  }
  return [a, b];
}
