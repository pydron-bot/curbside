/**
 * The delivery rush (W3-C; rules in systems/deliveries.ts). At meal times
 * (lunch 12–14, dinner 18–21:30: mealRush) moped riders in delivery orange
 * (the traffic scooter, tinted, a food box on the back: the props'
 * `package`) zip between the takeaways (the shopfronts, neon first) and
 * people's doors: up to three near the player, brought in off-screen, each
 * on a few legs (pick up, drop off) before riding off as traffic. With
 * food on board they ride as urgent drivers (systems/traffic.ts: running
 * ambers, cutting through gaps, overtaking; the reds on RUN_REDS of legs;
 * on the way to a pick-up, as traffic), turning at each junction toward the
 * next stop (routeToward), pull in at the kerb a few seconds, and go on.
 *
 * Knock one off (a bike's rider is thrown in a hard crash, main.ts
 * throwRider) or wreck it and the food goes everywhere (`dinnerSpill`;
 * render/cityEventsLook.ts throws it about in Effects' pools); the
 * player's doing is DINNER'S RUINED (deps.award 'dinnersRuined': the score
 * and its stamp). Take a moped off its rider and the order's yours
 * (`deliveryTaken`): a door 180–420 m off (the one it was going to, if
 * that far), on the radar and marked on the road (modes/deliveryMode.ts
 * draws it and the clock), the time by the distance. Stop at the door
 * (or walk the food over from the moped) for a tip through deps.reward:
 * taxi-style, distance and time to spare, times the food's condition
 * (every crash on the way knocks it about, being thrown off more); late,
 * a token; ruined, wrecked or abandoned, nothing.
 */
import { speed } from '../../entities/vehicle';
import { BUSY } from '../../systems/cityScenes';
import { blamesPlayer } from '../../systems/damage';
import {
  DELIVERY_CLOCK,
  DELIVERY_PAINT,
  DROP_STOP,
  LEGS,
  LEG_MAX,
  RIDER_CRUISE,
  RIDER_TURN,
  STOP_RING,
  THROWN,
  TRIP_RANGE,
  bump,
  deliveryTime,
  deliveryTip,
  mealRush,
  stepDelivery,
  type DeliveryEnd,
  type DeliveryJob,
  type DeliverySense,
} from '../../systems/deliveries';
import { kerbOf, type Kerb } from '../../systems/incidents';
import { routeToward } from '../../systems/pursuit';
import { aimLanes, driveAi, rerouteAi, type Obstacle } from '../../systems/traffic';
import type { VehicleControls } from '../../entities/vehicle';
import { BUS_PULL_IN, pickParkingSpot, roadPoint, type RoadSpot } from '../../world/streetSpots';
import type { SceneDriver, Vehicle } from '../population';
import { SCENE_RANGE, watch, type Scene, type SceneCtx, type Subject } from '../cityLife';
import { secs, type LabelSink } from '../debugLabels';
import { holdStill, pullIn, stopped } from './service';
import { len2 } from '../../core/len';

type Phase = 'ride' | 'pull' | 'stop';

export interface Rider {
  v: Vehicle;
  phase: Phase;
  /** Carrying an order (to a door), else on its way to pick one up (a takeaway). */
  food: boolean;
  /** Its cruise, times RIDER_CRUISE (less on the way to a pick-up); this leg it runs the reds. */
  pace: number;
  reds: boolean;
  legs: number;
  legsMax: number;
  /** The stop: on the kerbside lane (x, z), the way it faces. */
  gx: number;
  gz: number;
  gh: number;
  /** The stop it pulls in to (the side of the road it came along). */
  px: number;
  pz: number;
  ph: number;
  /** Seconds on this leg / at the stop; how long it stops. */
  timer: number;
  stopFor: number;
}

/** The player's order: the job and the moped it's on. */
export interface MyDelivery extends DeliveryJob {
  v: Vehicle;
  /** The moped was on its side (rider thrown) last step: one THROWN knock per spill. */
  tipped: boolean;
}

/** A spill of food (the look throws it about once per spill: `n` counts them). */
export interface Spill {
  x: number;
  z: number;
  n: number;
}

const SPILLS = 4;
/** A knock-down of the player's this close to the moped, this recently, threw its rider off: theirs, m / s. */
const KNOCK_MATCH = 4;
const KNOCK_RECENT = 1.2;
/** Pulling in: at this pace; a stop this far ahead (and this close to the lane's line) is close enough to pull in for, m. */
const PULL_SPEED = 7;
const PULL_AHEAD = [5, 40] as const;
const PULL_LATERAL = 6;
/** A leg with food on board runs the reds this often (urgent otherwise, but stops at them). */
const RUN_REDS = 0.3;

export class Deliveries implements Scene {
  /** Runs on Low Key too. */
  readonly island = true;
  readonly kind = 'delivery';
  readonly riders: Rider[] = [];
  /** The order the player took (null: none). */
  mine: MyDelivery | null = null;
  /** How the player's last order ended (the mode reads and clears it). */
  result: { end: DeliveryEnd; tip: number; late: boolean } | null = null;
  readonly spills: Spill[] = [];
  /** Spills so far (the look's cursor). */
  spilt = 0;
  /** Counts (tests, __ub). */
  readonly counts = { riders: 0, drops: 0, spilled: 0, ruinedByPlayer: 0, taken: 0, delivered: 0, failed: 0 };
  private scan = 0;
  private readonly driver: SceneDriver;
  private readonly left = { m: 0 };
  private readonly kerb: Kerb = { x: 0, z: 0, laneX: 0, laneZ: 0, heading: 0 };
  private readonly spot: RoadSpot = { ix: 0, iz: 0, dir: 0, along: 0, x: 0, z: 0, heading: 0 };
  private readonly p = { x: 0, z: 0 };
  private readonly sense: DeliverySense = { riding: false, toDoor: 0, speed: 0, toMoped: 0, wrecked: false };
  private knockX = 0;
  private knockZ = 0;
  private knockAt = -Infinity;
  /** A shopfront to pick up from, in the ring round the player (bound once). */
  private readonly takeaway = (i: number): boolean => {
    const s = this.life.streetMood.spots[i];
    const d = this.life.distance(s.x, s.z);
    return d >= STOP_RING[0] && d <= STOP_RING[1];
  };

  constructor(private readonly life: SceneCtx) {
    life.clock.define('delivery', { ...DELIVERY_CLOCK, hold: BUSY });
    this.driver = { drive: (v, obstacles, dt) => this.drive(v, obstacles, dt) };
    for (let i = 0; i < SPILLS; i++) this.spills.push({ x: 0, z: 0, n: 0 });
    const bus = life.d.bus;
    bus.on('pedDown', (e) => {
      if (!e.byPlayer || e.isPlayer) return;
      this.knockX = e.x;
      this.knockZ = e.z;
      this.knockAt = life.now;
    });
    bus.on('crash', (e) => {
      const m = this.mine;
      if (m && e.involvesPlayer && life.d.player.driving === m.v) m.condition = bump(m.condition, e.impact);
    });
  }

  get running(): number {
    return this.riders.length;
  }

  step(dt: number): void {
    const life = this.life;
    if ((this.scan -= dt) <= 0) {
      this.scan = 1;
      if (life.due('delivery', this.riders.length)) this.bringIn();
    }
    for (let i = this.riders.length - 1; i >= 0; i--) {
      if (this.stepRider(this.riders[i], dt)) continue;
      this.riders.splice(i, 1);
    }
    if (this.mine) this.stepMine(this.mine, dt);
  }

  reset(): void {
    for (const r of this.riders) if (r.v.scene === this.driver) this.life.release(r.v);
    this.riders.length = 0;
    this.mine = null;
    this.result = null;
  }

  describe(out: LabelSink): void {
    for (const r of this.riders) {
      if (!out.wants(r.v.sim.x, r.v.sim.z)) continue;
      const what = r.phase === 'stop' ? (r.food ? 'DELIVERY (handing over)' : 'DELIVERY (picking up)') : r.food ? `DELIVERY → door ${r.legs + 1}/${r.legsMax}` : `DELIVERY → takeaway ${r.legs + 1}/${r.legsMax}`;
      out.car(r.v, what, 'traffic');
    }
    const m = this.mine;
    if (m && out.wants(m.v.sim.x, m.v.sim.z)) out.car(m.v, `YOUR DELIVERY ${secs(m.left)}`, 'mission');
  }

  /** The nearest rider. */
  subject(out: Subject): boolean {
    let best: Rider | null = null;
    let bestD = Infinity;
    for (const r of this.riders) {
      const d = this.life.distance(r.v.sim.x, r.v.sim.z);
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    if (!best) return false;
    const s = best.v.sim;
    return watch(out, s.x, s.z, s.vx, s.vz);
  }

  /** Debug (TEST menu) and the title's show: a rider brought in now, whatever the hour. */
  force(): boolean {
    return this.bringIn(true);
  }

  /** Is `v` carrying food now (a rider's moped with an order on, or the player's)? The look puts the box on it. */
  boxed(v: Vehicle): boolean {
    return this.mine?.v === v;
  }

  // --- Internals ---

  private bringIn(forced = false): boolean {
    const life = this.life;
    const hour = life.d.hour?.() ?? life.d.mood?.hour ?? 13;
    if (!forced && life.d.rand() > mealRush(hour)) {
      life.clock.defer('delivery', life.now, 20);
      return false;
    }
    const v = life.spawnCar('scooter', DELIVERY_PAINT, 0.7);
    if (!v) {
      life.clock.defer('delivery', life.now, 4);
      return false;
    }
    life.clock.start('delivery', life.now);
    const rand = life.d.rand;
    const ai = v.ai!;
    ai.turnSpeed = RIDER_TURN;
    v.scene = this.driver;
    const r: Rider = {
      v,
      phase: 'ride',
      // Most come carrying: on their way past the player to a door.
      food: rand() < 0.7,
      pace: 0.9 + rand() * 0.2,
      reds: false,
      legs: 0,
      legsMax: LEGS[0] + Math.floor(rand() * (LEGS[1] - LEGS[0] + 1)),
      gx: 0,
      gz: 0,
      gh: 0,
      px: 0,
      pz: 0,
      ph: 0,
      timer: 0,
      stopFor: 0,
    };
    // The first stop is on the far side of the player from where it comes in: it rides past them.
    const at = life.d.focus();
    const dx = at.x - v.sim.x;
    const dz = at.z - v.sim.z;
    const d = len2(dx, dz) || 1;
    const on = STOP_RING[0] + rand() * 50;
    if (!this.pickStop(r, at.x + (dx / d) * on, at.z + (dz / d) * on)) this.pickStop(r, at.x, at.z);
    this.riders.push(r);
    this.counts.riders++;
    return true;
  }

  /** The rider's next stop round (x, z): a door if it's carrying, else a takeaway. False if none was found. */
  private pickStop(r: Rider, x: number, z: number): boolean {
    const life = this.life;
    const rand = life.d.rand;
    if (!r.food) {
      const spots = life.streetMood.spots;
      // Neon shopfronts first (the takeaways), else any.
      const i = life.streetMood.grid.nearest(x, z, 60, (k) => spots[k].neon && this.takeaway(k));
      const k = i >= 0 ? i : life.streetMood.grid.nearest(x, z, 90, this.takeaway);
      if (k >= 0) {
        const s = spots[k];
        kerbOf(s.x, s.z, s.outX, s.outZ, this.kerb);
        this.setStop(r, this.kerb.laneX, this.kerb.laneZ, this.kerb.heading);
        return true;
      }
    }
    for (let t = 0; t < 12; t++) {
      const s = pickParkingSpot(x, z, 0, 70, rand, [], this.spot);
      if (!s) continue;
      const lane = roadPoint(s.ix, s.iz, s.dir, s.along, BUS_PULL_IN, this.p);
      const dist = life.distance(lane.x, lane.z);
      if (dist < STOP_RING[0] * 0.5 || dist > STOP_RING[1] + 40) continue;
      // A pick-up that found no shop goes to the door instead (it's carrying, then).
      r.food = true;
      this.setStop(r, lane.x, lane.z, s.heading);
      return true;
    }
    return false;
  }

  private setStop(r: Rider, x: number, z: number, heading: number): void {
    r.gx = x;
    r.gz = z;
    r.gh = heading;
    r.phase = 'ride';
    r.timer = 0;
    r.reds = r.food && this.life.d.rand() < RUN_REDS;
    // On the way to a pick-up, a touch slower (and not urgent: drive()).
    if (r.v.ai) r.v.ai.cruise = RIDER_CRUISE * r.pace * (r.food ? 1 : 0.8);
  }

  /** One rider's step; false when it's done (back to traffic, knocked off, or taken). */
  private stepRider(r: Rider, dt: number): boolean {
    const life = this.life;
    const v = r.v;
    r.timer += dt;
    if (v === life.d.player.driving) {
      this.take(r);
      return false;
    }
    if (v.tipped || v.damage.wrecked) {
      this.spill(v, blamesPlayer(v.damage, life.now) || (life.now - this.knockAt < KNOCK_RECENT && len2(v.sim.x - this.knockX, v.sim.z - this.knockZ) < KNOCK_MATCH));
      if (v.scene === this.driver) v.scene = null;
      return false;
    }
    if (life.lost(v) || v.scene !== this.driver) {
      if (v.scene === this.driver) life.release(v);
      return false;
    }
    // Far off and unseen: back to traffic (the director retires it).
    if (life.distance(v.sim.x, v.sim.z) > SCENE_RANGE + 30 && !life.inView(v.sim.x, v.sim.z, 4)) {
      life.release(v);
      return false;
    }
    if (r.phase === 'stop' && r.timer >= r.stopFor) {
      this.counts.drops++;
      life.emit('delivery', v.sim.x, v.sim.z);
      r.legs++;
      if (r.legs >= r.legsMax) {
        life.release(v);
        return false;
      }
      r.food = !r.food;
      const at = life.d.focus();
      if (!this.pickStop(r, at.x + (life.d.rand() - 0.5) * 160, at.z + (life.d.rand() - 0.5) * 160)) {
        life.release(v);
        return false;
      }
      rerouteAi(v.ai!, v.sim, life.d.rand);
    } else if (r.phase !== 'stop' && r.timer > LEG_MAX) {
      // Couldn't get there: off as traffic.
      life.release(v);
      return false;
    }
    return true;
  }

  /** Its steering (v.scene): riding urgent to the stop, pulling in, stopped. */
  private drive(v: Vehicle, obstacles: Obstacle[], dt: number): VehicleControls | null {
    if (v.pursuit || !v.ai) return null;
    const r = this.riderOf(v);
    if (!r) return null;
    const life = this.life;
    if (r.phase === 'stop') return holdStill(v.sim);
    if (r.phase === 'pull') {
      const c = pullIn(v.sim, r.px, r.pz, r.ph, PULL_SPEED, obstacles, this.left);
      if (this.left.m < 0.6 && stopped(v.sim, 0.6)) {
        r.phase = 'stop';
        r.timer = 0;
        r.stopFor = DROP_STOP[0] + life.d.rand() * (DROP_STOP[1] - DROP_STOP[0]);
      } else if (this.left.m < -4) {
        r.phase = 'ride';
        rerouteAi(v.ai, v.sim, life.d.rand);
      }
      return c;
    }
    const ai = v.ai;
    // With food on board: through ambers and gaps; through a red only on a leg it's that late on (or every rider ends in a heap).
    ai.urgent = r.food && (r.reds || ai.phase !== 'approach' || life.d.signals.at(ai.ix, ai.iz, ai.dir) !== 'red');
    const c = driveAi(ai, v.sim, obstacles, life.d.rand, dt, life.d.signals);
    if (ai.honk > 0) {
      life.d.bus.emit({ type: 'horn', x: v.sim.x, z: v.sim.z, duration: ai.honk });
      ai.honk = 0;
    }
    // On a map's roads the lanes steer for the stop; on the grid, the turn at each junction.
    if (aimLanes(ai, r.gx, r.gz)) this.approach(r, v);
    else if (ai.phase === 'approach') {
      ai.next = routeToward(ai.ix, ai.iz, ai.dir, r.gx, r.gz);
      this.approach(r, v);
    }
    return c;
  }

  /** On the stop's road, going either way, with it a little ahead: pull in on this side. */
  private approach(r: Rider, v: Vehicle): void {
    const s = v.sim;
    // The stop's own side (its heading), or the same place across the road (the other way).
    for (let k = 0; k < 2; k++) {
      const h = k === 0 ? r.gh : r.gh + Math.PI;
      const fx = Math.sin(h);
      const fz = Math.cos(h);
      if (Math.sin(s.heading) * fx + Math.cos(s.heading) * fz < 0.8) continue;
      // Across the road: mirrored over the centreline (the lane is BUS_PULL_IN right of it; right of h is (-cos h, sin h)).
      const x = k === 0 ? r.gx : r.gx + 2 * BUS_PULL_IN * Math.cos(r.gh);
      const z = k === 0 ? r.gz : r.gz - 2 * BUS_PULL_IN * Math.sin(r.gh);
      const along = (x - s.x) * fx + (z - s.z) * fz;
      const lateral = Math.abs((x - s.x) * fz - (z - s.z) * fx);
      if (along < PULL_AHEAD[0] || along > PULL_AHEAD[1] || lateral > PULL_LATERAL) continue;
      r.px = x;
      r.pz = z;
      r.ph = h;
      r.phase = 'pull';
      return;
    }
  }

  private riderOf(v: Vehicle): Rider | null {
    for (const r of this.riders) if (r.v === v) return r;
    return null;
  }

  /** Knocked off or wrecked: the food goes everywhere; the player's doing is DINNER'S RUINED. */
  private spill(v: Vehicle, byPlayer: boolean): void {
    const life = this.life;
    const s = this.spills[this.spilt % SPILLS];
    s.x = v.sim.x;
    s.z = v.sim.z;
    s.n = ++this.spilt;
    this.counts.spilled++;
    life.emit('dinnerSpill', s.x, s.z);
    if (!byPlayer || !life.d.playing() || !life.d.player.alive) return;
    this.counts.ruinedByPlayer++;
    life.d.award?.('dinnersRuined');
  }

  /** The player's on the moped: the order's theirs (one at a time). */
  private take(r: Rider): void {
    const life = this.life;
    const v = r.v;
    if (this.mine) return;
    const at = life.d.player.position;
    let x = r.gx;
    let z = r.gz;
    let dist = r.food ? len2(x - at.x, z - at.z) : 0;
    if (dist < TRIP_RANGE[0] || dist > TRIP_RANGE[1]) {
      dist = 0;
      for (let t = 0; t < 40 && dist === 0; t++) {
        const s = pickParkingSpot(at.x, at.z, TRIP_RANGE[0], TRIP_RANGE[1], life.d.rand, [], this.spot);
        if (!s) continue;
        x = s.x;
        z = s.z;
        dist = len2(x - at.x, z - at.z);
      }
      if (dist === 0) return;
    }
    const total = deliveryTime(dist);
    this.mine = { v, x, z, dist, total, left: total, condition: 1, away: 0, tipped: v.tipped === true };
    this.result = null;
    this.counts.taken++;
    life.emit('deliveryTaken', v.sim.x, v.sim.z);
  }

  private stepMine(m: MyDelivery, dt: number): void {
    const life = this.life;
    const p = life.d.player;
    if (!life.d.playing() || !p.alive || p.arrested) {
      this.finish(m, 'lost');
      return;
    }
    const v = m.v;
    if (v.tipped && !m.tipped) m.condition = Math.max(0, m.condition - THROWN);
    m.tipped = v.tipped === true;
    const s = this.sense;
    s.riding = p.driving === v;
    const at = p.position;
    s.toDoor = len2(m.x - at.x, m.z - at.z);
    s.speed = s.riding ? speed(v.sim) : len2(p.ped.vx, p.ped.vz);
    s.toMoped = s.riding ? 0 : len2(v.sim.x - p.ped.x, v.sim.z - p.ped.z);
    s.wrecked = v.damage.wrecked || !v.mesh.root.visible;
    const end = stepDelivery(m, dt, s);
    if (end) this.finish(m, end);
  }

  private finish(m: MyDelivery, end: DeliveryEnd): void {
    const life = this.life;
    this.mine = null;
    const late = m.left < 0;
    let tip = 0;
    if (end === 'delivered') {
      tip = deliveryTip(m.dist, m.left, m.total, m.condition);
      this.counts.delivered++;
      life.emit('delivered', m.x, m.z);
      if (tip > 0) life.d.reward?.(tip, late ? 'COLD FOOD' : 'DELIVERY TIP');
    } else {
      this.counts.failed++;
      if (m.v.damage.wrecked) {
        const s = this.spills[this.spilt % SPILLS];
        s.x = m.v.sim.x;
        s.z = m.v.sim.z;
        s.n = ++this.spilt;
        life.emit('dinnerSpill', s.x, s.z);
      }
    }
    this.result = { end, tip, late };
  }
}
