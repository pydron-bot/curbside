/**
 * The shoplifter. By day (systems/shoplifting.ts shopliftChance), near the
 * player and on screen, someone bursts out of a shop door clutching the
 * goods (the props' `package`, held in front) and sprints off corner to
 * corner round the blocks like a mugger (`nextCorner`), ringed in red;
 * a moment later the shop's security guard (black from head to foot) is
 * out after them (`shoplift`), in bursts: a sprint, then a walk, shouting
 * and pointing, so he falls behind, and after 9–14 s he gives up, shakes
 * his fist and walks back in.
 *
 * Joining in: knock, trip or tase the thief (PedAgent.suspect while they
 * run: not an assault, nobody calls it in) and the goods drop in a pulsing
 * amber ring, the guard walking over to wait by them; walk over them to
 * hand them back (`goodsReturned`): the guard cheers, GOODS_REWARD cash
 * through deps.reward and a HAVE-A-GO HERO (deps.award), at most one every
 * HERO_GAP s from here. Ignored, the thief gets away.
 */
import { BUSY, WANTED_PACE } from '../../systems/cityScenes';
import { BLOCKS_PER_SIDE } from '../../world/city';
import { activeWalks, blockAt, cornerPoint } from '../../systems/crowd';
import { fleeWalk, walkOnward, type WalkPlace } from '../../systems/sidewalks';
import { nextCorner } from '../../systems/streetPeople';
import {
  GOODS_PICK_UP,
  GOODS_REWARD,
  GOODS_SECONDS,
  GUARD_CHASE,
  GUARD_DELAY,
  SHOPLIFT_CLOCK,
  SHOP_RING,
  THIEF_ESCAPE,
  THIEF_RUN,
  guardSprints,
  heroDue,
  shopliftChance,
} from '../../systems/shoplifting';
import type { ShopSpot } from '../../world/shopSpots';
import type { CrowdPed } from '../population';
import { watch, type Scene, type SceneCtx, type Subject } from '../cityLife';
import { secs, type LabelSink } from '../debugLabels';
import { handBack, roomFor, streetBody } from './people';
import { len2 } from '../../core/len';

/** Shop security: black from head to foot, so he reads apart from the street. */
export const SECURITY = { shirt: '#121316', pants: '#16181d', shoes: '#0b0b0b', hair: '#1a1a1a' };
/** Chance per corner the thief crosses the road instead of going on round. */
const CROSS = 0.4;
/** Waiting by the dropped goods, the guard stands this far off them, m. */
const GUARD_BY_GOODS = 1.6;
/** Back at the door within this he's gone in; given up walking back after this long, m / s. */
const DOOR_REACH = 1.2;
const BACK_GIVE_UP = 25;

type GuardPhase = 'door' | 'chase' | 'fist' | 'goods' | 'back';

export interface Lift {
  /** The shop door (its spot under the awning) and its way out. */
  x: number;
  z: number;
  outX: number;
  outZ: number;
  thief: CrowdPed | null;
  guard: CrowdPed | null;
  guardPhase: GuardPhase;
  /** Seconds since it started; seconds in the guard's phase; when he gives up the chase. */
  age: number;
  gt: number;
  giveUp: number;
  bx: number;
  bz: number;
  corner: number;
  cw: boolean;
  /** On Low Key: running along the sidewalks (systems/sidewalks.ts), over the roads at the junctions. */
  walk: WalkPlace | null;
  /** Dropped goods: where (also their label's spot), and till when (0: none, or handed back). */
  readonly goods: { x: number; z: number };
  until: number;
}

export class Shoplifters implements Scene {
  /** Runs on Low Key too: out of a boulevard shop's door, away along the sidewalks. */
  readonly island = true;
  readonly kind = 'shoplift';
  readonly lifts: Lift[] = [];
  /** The last HAVE-A-GO HERO from here (sim time). */
  private lastHero = -Infinity;
  private scan = 0;
  private seekX = 0;
  private seekZ = 0;
  private readonly corner = { x: 0, z: 0 };
  private readonly next = { bx: 0, bz: 0, corner: 0 };
  /** A shop door on screen in the ring round the player (bound once for the spot grid). */
  private readonly pickable = (i: number): boolean => {
    const s = this.life.streetMood.spots[i];
    const d = this.life.distance(s.x, s.z);
    return d >= SHOP_RING[0] && d <= SHOP_RING[1] && this.life.inView(s.x, s.z, -3) && !this.life.crowded(s.x, s.z, 1.5);
  };

  constructor(private readonly life: SceneCtx) {
    life.clock.define('shoplift', { ...SHOPLIFT_CLOCK, hold: BUSY, pace: WANTED_PACE });
  }

  get running(): number {
    return this.lifts.length;
  }

  step(dt: number): void {
    const life = this.life;
    if ((this.scan -= dt) <= 0) {
      this.scan = 1;
      if (life.live && life.due('shoplift', this.lifts.length) && roomFor(life, 2)) this.look();
    }
    for (let i = this.lifts.length - 1; i >= 0; i--) {
      const l = this.lifts[i];
      if (this.stepLift(l, dt)) continue;
      this.end(l);
      this.lifts.splice(i, 1);
    }
  }

  reset(): void {
    // A fresh run: off the street at once (the guard's uniform would wander about as a passer-by).
    for (const l of this.lifts) {
      for (const c of [l.thief, l.guard]) if (c && this.life.present(c)) this.life.removePed(c);
      l.thief = l.guard = null;
      this.end(l);
    }
    this.lifts.length = 0;
    this.lastHero = -Infinity;
  }

  describe(out: LabelSink): void {
    const now = this.life.now;
    for (const l of this.lifts) {
      if (l.thief) out.ped(l.thief, 'SHOPLIFTER (running)', 'people');
      const g = l.guard;
      if (g && out.wants(g.agent.s.x, g.agent.s.z)) {
        const what =
          l.guardPhase === 'chase' ? `SECURITY (after them ${secs(l.giveUp - l.gt)})` : l.guardPhase === 'goods' ? 'SECURITY (minding the goods)' : l.guardPhase === 'back' ? 'SECURITY (back in)' : 'SECURITY';
        out.ped(g, what, 'people');
      }
      if (l.until > now && out.wants(l.goods.x, l.goods.z)) out.spot(l.goods, `GOODS ${secs(l.until - now)}`, 'people');
    }
  }

  /** The thief while they run, else the dropped goods. */
  subject(out: Subject): boolean {
    const l = this.lifts[0];
    if (!l) return false;
    const t = l.thief;
    if (t && this.life.present(t)) return watch(out, t.agent.s.x, t.agent.s.z, t.agent.s.vx, t.agent.s.vz);
    if (l.until > this.life.now) return watch(out, l.goods.x, l.goods.z);
    return false;
  }

  /** Debug (TEST menu) and the title's show: the nearest shop door 6–45 m off, whatever the hour. */
  force(): boolean {
    const life = this.life;
    if (this.lifts.length > 0) return false;
    const at = life.d.focus();
    const spots = life.streetMood.spots;
    const i = life.streetMood.grid.nearest(at.x, at.z, 45, (j) => life.distance(spots[j].x, spots[j].z) > 6 && !life.inSight(spots[j].x, spots[j].z));
    if (i < 0) return false;
    this.start(spots[i]);
    return true;
  }

  // --- Internals ---

  private look(): void {
    const life = this.life;
    const rand = life.d.rand;
    const hour = life.d.hour?.() ?? life.d.mood?.hour ?? 13;
    if (rand() > shopliftChance(hour)) {
      life.clock.defer('shoplift', life.now, 20);
      return;
    }
    // A door somewhere about the screen (round a point near the player, so it isn't always the nearest).
    const at = life.d.focus();
    const a = rand() * Math.PI * 2;
    this.seekX = at.x + Math.sin(a) * 20;
    this.seekZ = at.z + Math.cos(a) * 20;
    const i = life.streetMood.grid.nearest(this.seekX, this.seekZ, 45, this.pickable);
    if (i < 0) {
      life.clock.defer('shoplift', life.now, 6);
      return;
    }
    this.start(life.streetMood.spots[i]);
  }

  private start(s: ShopSpot): void {
    const life = this.life;
    life.clock.start('shoplift', life.now);
    const heading = Math.atan2(s.outX, s.outZ);
    const thief = life.addPed(s.x - s.outX * 0.3, s.z - s.outZ * 0.3, heading, undefined, streetBody(life, true));
    thief.agent.street = true;
    thief.agent.suspect = true;
    const guard = life.addPed(s.x - s.outX * 0.5, s.z - s.outZ * 0.5, heading, SECURITY, streetBody(life, true));
    guard.agent.street = true;
    life.walkTo(guard, guard.agent.s.x, guard.agent.s.z);
    const l: Lift = {
      x: s.x,
      z: s.z,
      outX: s.outX,
      outZ: s.outZ,
      thief,
      guard,
      guardPhase: 'door',
      age: 0,
      gt: 0,
      giveUp: GUARD_CHASE[0] + life.d.rand() * (GUARD_CHASE[1] - GUARD_CHASE[0]),
      bx: 0,
      bz: 0,
      corner: 0,
      cw: life.d.rand() < 0.5,
      walk: null,
      goods: { x: 0, z: 0 },
      until: 0,
    };
    // On the island: out across the car park to the sidewalk, then along it away from the player.
    const walks = activeWalks();
    const at = life.d.focus();
    l.walk = walks && fleeWalk(walks, s.x + s.outX * (s.apron ?? 0), s.z + s.outZ * (s.apron ?? 0), at.x, at.z, 60, { walk: 0, i: 0, dir: 1 });
    // The corner of this block furthest from the player first: away from them.
    const b = blockAt(s.x, s.z);
    l.bx = b.bx;
    l.bz = b.bz;
    let best = -1;
    for (let k = 0; k < 4; k++) {
      const c = cornerPoint(b.bx, b.bz, k, this.corner);
      const d = life.distance(c.x, c.z);
      if (d > best) {
        best = d;
        l.corner = k;
      }
    }
    this.lifts.push(l);
    life.emit('shoplift', s.x, s.z);
  }

  /** One step; false when it's all over. */
  private stepLift(l: Lift, dt: number): boolean {
    l.age += dt;
    l.gt += dt;
    if (l.thief) this.stepThief(l);
    if (l.guard) this.stepGuard(l);
    this.stepGoods(l);
    return l.thief !== null || l.guard !== null || l.until > 0;
  }

  private stepThief(l: Lift): void {
    const life = this.life;
    const t = l.thief!;
    const a = t.agent;
    if (!life.present(t) || !a.scene) {
      l.thief = null;
      return;
    }
    if (a.mode === 'down') {
      // Floored: the goods go down beside them; they're the street's now (the knocked out wait for the ambulance).
      l.goods.x = a.s.x + 0.6;
      l.goods.z = a.s.z;
      l.until = life.now + GOODS_SECONDS;
      this.letThiefGo(l);
      return;
    }
    // Clear away (or long gone): they've got away with it.
    if (l.age > THIEF_RUN || (l.age > 6 && life.distance(a.s.x, a.s.z) > THIEF_ESCAPE)) {
      this.letThiefGo(l);
      return;
    }
    if (a.mode !== 'arrest' && a.mode !== 'walk') return;
    const walks = activeWalks();
    if (walks && l.walk) {
      walkOnward(walks, l.walk, a.s.x, a.s.z, 1.2, life.d.rand, this.corner);
      life.walkTo(t, this.corner.x, this.corner.z);
      return;
    }
    const c = cornerPoint(l.bx, l.bz, l.corner, this.corner);
    if (len2(c.x - a.s.x, c.z - a.s.z) < 1.2) {
      const n = nextCorner(l.bx, l.bz, l.corner, l.cw, life.d.rand() < CROSS, BLOCKS_PER_SIDE, this.next);
      l.bx = n.bx;
      l.bz = n.bz;
      l.corner = n.corner;
      cornerPoint(l.bx, l.bz, l.corner, this.corner);
    }
    life.walkTo(t, this.corner.x, this.corner.z);
  }

  /** The guard: out of the door, after them in bursts, then back in (or minding the goods till they're handed back). */
  private stepGuard(l: Lift): void {
    const life = this.life;
    const g = l.guard!;
    const a = g.agent;
    if (!life.present(g) || !a.scene) {
      l.guard = null;
      return;
    }
    // Knocked over (by the player, say): he's had enough.
    if (a.mode === 'down') {
      handBack(life, g);
      l.guard = null;
      return;
    }
    if (a.mode !== 'arrest' && a.mode !== 'walk') return;
    const t = l.thief;
    switch (l.guardPhase) {
      case 'door':
        if (l.gt >= GUARD_DELAY) this.guardTo(l, 'chase');
        return;
      case 'chase': {
        if (l.until > 0) {
          this.guardTo(l, 'goods');
          return;
        }
        if (!t || l.gt >= l.giveUp) {
          this.guardTo(l, 'fist');
          return;
        }
        const sprint = guardSprints(l.gt);
        a.march = !sprint;
        life.walkTo(g, t.agent.s.x, t.agent.s.z);
        // Walking, he shouts after them, pointing.
        if (!sprint) {
          life.lookAt(g, t.agent.s.x, t.agent.s.z);
          g.model.hail(0.4);
        }
        return;
      }
      case 'fist':
        // Stands, shakes his fist after them, then back to the shop.
        life.walkTo(g, a.s.x, a.s.z);
        if (t) life.lookAt(g, t.agent.s.x, t.agent.s.z);
        g.model.hail(0.4);
        if (l.gt > 1.6) this.guardTo(l, 'back');
        return;
      case 'goods': {
        if (l.until === 0) {
          this.guardTo(l, 'back');
          return;
        }
        // To beside the goods, facing them.
        const dx = a.s.x - l.goods.x;
        const dz = a.s.z - l.goods.z;
        const d = len2(dx, dz) || 1;
        a.march = d < 8;
        life.walkTo(g, l.goods.x + (dx / d) * GUARD_BY_GOODS, l.goods.z + (dz / d) * GUARD_BY_GOODS);
        life.lookAt(g, l.goods.x, l.goods.z);
        return;
      }
      case 'back':
        a.march = true;
        life.walkTo(g, l.x, l.z);
        if (len2(a.s.x - l.x, a.s.z - l.z) < DOOR_REACH || l.gt > BACK_GIVE_UP || (life.distance(a.s.x, a.s.z) > 90 && !life.inView(a.s.x, a.s.z, 4))) {
          life.removePed(g);
          l.guard = null;
        }
        return;
    }
  }

  private guardTo(l: Lift, phase: GuardPhase): void {
    l.guardPhase = phase;
    l.gt = 0;
    if (l.guard) l.guard.agent.march = phase === 'back';
  }

  /** The goods lying there: gone after a while, handed back when the player walks over them. */
  private stepGoods(l: Lift): void {
    if (l.until === 0) return;
    const life = this.life;
    const now = life.now;
    if (now > l.until) {
      l.until = 0;
      return;
    }
    const p = life.d.player;
    if (p.driving || !p.alive || p.arrested || !life.d.playing()) return;
    if (len2(p.ped.x - l.goods.x, p.ped.z - l.goods.z) > GOODS_PICK_UP) return;
    l.until = 0;
    life.emit('goodsReturned', l.goods.x, l.goods.z);
    if (heroDue(now, this.lastHero)) {
      this.lastHero = now;
      life.emit('haveAGo', l.goods.x, l.goods.z);
      life.d.award?.('haveAGo');
    }
    life.d.reward?.(GOODS_REWARD, 'HAVE-A-GO HERO');
    const g = l.guard;
    if (g && life.present(g) && g.agent.mode !== 'down') {
      g.model.cheer(2);
      this.guardTo(l, 'back');
    }
  }

  /** The thief's part is over: away out of sight they're gone; else they walk on (or lie there). */
  private letThiefGo(l: Lift): void {
    const life = this.life;
    const c = l.thief;
    l.thief = null;
    if (!c) return;
    c.agent.suspect = false;
    if (life.present(c) && c.agent.scene && c.agent.mode !== 'down' && !life.inView(c.agent.s.x, c.agent.s.z, 4)) life.removePed(c);
    else handBack(life, c);
  }

  /** Over (or reset): everyone handed back. */
  private end(l: Lift): void {
    this.letThiefGo(l);
    const g = l.guard;
    l.guard = null;
    if (g) {
      g.agent.march = false;
      handBack(this.life, g);
    }
    l.until = 0;
  }
}
