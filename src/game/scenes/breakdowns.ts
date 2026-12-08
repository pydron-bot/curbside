/**
 * Breakdowns. Every couple of minutes an ordinary car in traffic near the
 * player (on screen if one is) gives up: it stops dead in its lane or
 * limps in against the parked cars, hazards on, steam pouring from the
 * bonnet (Effects' soft pool, render/driversLook.ts). The driver gets out
 * and stands at the bonnet, peering in, turning to wave the traffic round
 * (LaneBlock: most of the queue goes round), now and then kicking a tyre.
 * After a while the tow's called (SceneStarter via CityLifeDeps.follow, a
 * link of the breakdown's chain, as for a crash); when the truck has it on
 * the hook the driver walks off.
 *
 * The player can push it (it's an ordinary car on the physics), drive off
 * in it (no driver to drag out: the driver's left standing and it's an
 * abandoned car of theirs), or knock the driver down (assault, as ever;
 * the knocked out go to the ambulance). BUSY with WANTED_PACE: fewer while
 * wanted, a car stuck in the lane for a pursuit to swerve round.
 */
import { BUSY, WANTED_PACE } from '../../systems/cityScenes';
import { TOW_AFTER, breakdownStyle, driverBeat, type BreakdownStyle } from '../../systems/breakdowns';
import { DOUBLE_PARK_OFFSET, clearOf } from '../../systems/trafficScenes';
import type { Obstacle } from '../../systems/traffic';
import type { Cause } from '../../systems/mess';
import { FIRE_AT } from '../../systems/damage';
import { forwardSpeed, isBike, isPoliceArchetype, type VehicleControls } from '../../entities/vehicle';
import { BLOCK_SIZE } from '../../world/city';
import { DIR_VEC, dirHeading, entryPoint } from '../../world/roads';
import { roadPoint } from '../../world/streetSpots';
import { KERB_CAR, kerbAhead, kerbGraph, newKerb } from '../../world/kerbside';
import type { CrowdPed, SceneDriver, Vehicle } from '../population';
import { SCENE_DROP, watch, type Scene, type SceneCtx, type Subject } from '../cityLife';
import { LaneBlock } from './laneBlock';
import { holdStill, pullIn, stopped } from './service';
import { Tows } from './tows';
import { handBack } from './people';
import { len2 } from '../../core/len';
import { secs, type LabelSink } from '../debugLabels';

type Phase = 'limp' | 'steam' | 'wait' | 'tow';

/** Cars this far from the player may break down, m. */
const RANGE = [25, 100] as const;
/** Not this close to the junction ahead (mid-block), m. */
const MID_BLOCK = 22;
/** Limping in: it stops this far on, m. */
const LIMP_AHEAD = 12;
/** Not stopped by now (wedged, shoved): it stops where it is, s. */
const LIMP_FOR = 10;
/** The driver gets out this long after it stops, s. */
const GET_OUT = 1.4;
/** Share of drivers who kick a tyre. */
const KICKERS = 0.45;
/** Asking for the tow again (none free) this often, s; the driver gives up waiting after this long, s. */
const TOW_ASK_EVERY = 4;
const TOW_WAIT = 60;
/** It's over this long after it stopped, whatever's happened, s. */
const MAX_AGE = 150;
/** Most of the queue behind goes round: the driver's waving them on. */
const PASS_SHARE = 0.9;
/** Not this close to another site in the road (a crash, a double-parked truck, a row), m. */
const SITE_GAP = 40;
/** Too long for the tow's hook (tows.ts MAX_REACH), m. */
const TOWABLE_REACH = 3.3;
/** The city's own service vehicles, and the big ones: not these. */
const SERVICE: ReadonlySet<string> = new Set(['ambulance', 'firetruck', 'tow_truck', 'garbage_truck', 'ice_cream_van', 'bus', 'limo']);

export interface Breakdown {
  car: Vehicle;
  style: BreakdownStyle;
  phase: Phase;
  timer: number;
  /** Seconds since it stopped (the steam's clock). */
  stoppedFor: number;
  /** Where it limps to (style 'kerb'), its heading. */
  x: number;
  z: number;
  heading: number;
  readonly left: { m: number };
  driver: CrowdPed | null;
  kicks: boolean;
  /** When the tow's asked for (s into the wait), the next ask, and whether one's coming. */
  towAt: number;
  towAsk: number;
  towed: boolean;
  /** Where the car stood when the tow was asked for (to tell when it's taken). */
  cx: number;
  cz: number;
  cause: Cause | null;
  readonly block: LaneBlock;
}

export class Breakdowns implements Scene {
  /** Runs on Low Key too. */
  readonly island = true;
  /** Its people-scene id (the TEST menu's force()). */
  readonly kind = 'breakdown';
  readonly list: Breakdown[] = [];
  /** How many started, were towed (tests, __ub). */
  readonly counts = { started: 0, towed: 0 };
  private scan = 0;
  private readonly wp = { x: 0, z: 0 };
  private readonly p = { x: 0, z: 0 };
  private readonly kerb = newKerb();

  constructor(private readonly life: SceneCtx) {
    life.clock.define('breakdown', { every: [100, 180], cap: 1, first: 50, range: RANGE[1], hold: BUSY, pace: WANTED_PACE });
  }

  get running(): number {
    return this.list.length;
  }

  step(dt: number): void {
    const life = this.life;
    if ((this.scan -= dt) <= 0) {
      this.scan = 1;
      if (life.due('breakdown', this.list.length)) {
        if (this.begin()) life.clock.start('breakdown', life.now);
        else life.clock.defer('breakdown', life.now, 5);
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (this.stepOne(this.list[i], dt)) continue;
      this.drop(this.list[i], false);
      this.list.splice(i, 1);
    }
  }

  reset(): void {
    for (const b of this.list) this.drop(b, true);
    this.list.length = 0;
  }

  /** Debug (TEST menu): one now near the player, whatever holds it off. */
  force(): boolean {
    if (this.list.length > 0) return false;
    return this.begin();
  }

  describe(out: LabelSink): void {
    for (const b of this.list) {
      const v = b.car;
      if (out.wants(v.sim.x, v.sim.z)) {
        out.car(v, b.phase === 'limp' ? 'BROKEN DOWN (limping in)' : b.towed ? 'BROKEN DOWN (tow called)' : `BROKEN DOWN ${secs(b.towAt - b.timer)}`, 'traffic');
      }
      const d = b.driver;
      if (d) {
        const beat = b.phase === 'wait' ? driverBeat(b.timer, b.kicks) : 'bonnet';
        out.ped(d, beat === 'kick' ? 'DRIVER (kicking a tyre)' : beat === 'wave' ? 'DRIVER (waving traffic round)' : b.phase === 'tow' ? 'DRIVER (waiting for the tow)' : 'DRIVER (broken down)', 'people');
      }
    }
  }

  subject(out: Subject): boolean {
    for (const b of this.list) {
      const s = b.car.sim;
      return watch(out, s.x, s.z, s.vx, s.vz);
    }
    return false;
  }

  /** Is `v` broken down with its hazards on (stopped)? */
  hazards(v: Vehicle): boolean {
    for (const b of this.list) if (b.car === v && b.phase !== 'limp') return true;
    return false;
  }

  /** Pick a car and break it down: false if none will do. */
  private begin(): boolean {
    const life = this.life;
    const g = kerbGraph();
    let best: Vehicle | null = null;
    let bestScore = 0;
    for (const v of life.d.vehicles) {
      if (!this.ordinary(v) || forwardSpeed(v.sim) < 3) continue;
      const s = v.sim;
      const d = life.distance(s.x, s.z);
      if (d < RANGE[0] || d > RANGE[1] || !life.onRoute(s.x, s.z)) continue;
      const ai = v.ai!;
      if (g) {
        // On the graph: its lane, mid-block where it would stop.
        if (!kerbAhead(g, ai.lanes, LIMP_AHEAD, MID_BLOCK, KERB_CAR, this.kerb)) continue;
      } else {
        const e = entryPoint(ai.ix, ai.iz, ai.dir, this.wp);
        if (len2(e.x - s.x, e.z - s.z) < MID_BLOCK + LIMP_AHEAD) continue;
      }
      if (this.sitesNear(s.x, s.z)) continue;
      // On screen (or just off it) first, so it's seen.
      const score = (life.inView(s.x, s.z, 20) ? 3 : 1) * (0.5 + life.d.rand());
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    if (!best) return false;
    const rand = life.d.rand;
    const v = best;
    const ai = v.ai!;
    let style = breakdownStyle(rand());
    // Limping in: against the parked cars LIMP_AHEAD on (on the graph, the kerb), if that's a fit place to stop.
    let p: { x: number; z: number };
    let heading: number;
    if (g) {
      p = kerbAhead(g, ai.lanes, LIMP_AHEAD, MID_BLOCK, KERB_CAR, this.kerb)!;
      heading = this.kerb.heading;
      if (style === 'kerb' && !clearOf(p.x, p.z, life.d.avoid)) style = 'dead';
    } else {
      const dv = DIR_VEC[ai.dir];
      const before = (ai.ix * BLOCK_SIZE - v.sim.x) * dv.x + (ai.iz * BLOCK_SIZE - v.sim.z) * dv.z;
      p = roadPoint(ai.ix, ai.iz, ai.dir, before - LIMP_AHEAD, DOUBLE_PARK_OFFSET, this.p);
      heading = dirHeading(ai.dir);
      if (style === 'kerb' && (life.d.signals.kerbWorks?.(ai.ix, ai.iz, ai.dir) || !clearOf(p.x, p.z, life.d.avoid))) style = 'dead';
    }
    v.scene = this.driverOf;
    this.counts.started++;
    this.list.push({
      car: v,
      style,
      phase: 'limp',
      timer: 0,
      stoppedFor: -1,
      x: p.x,
      z: p.z,
      heading,
      left: { m: 99 },
      driver: null,
      kicks: rand() < KICKERS,
      towAt: TOW_AFTER[0] + rand() * (TOW_AFTER[1] - TOW_AFTER[0]),
      towAsk: 0,
      towed: false,
      cx: v.sim.x,
      cz: v.sim.z,
      cause: null,
      block: new LaneBlock(life, PASS_SHARE),
    });
    return true;
  }

  /** An ordinary car nobody else has a use for, short enough for the tow's hook. */
  private ordinary(v: Vehicle): boolean {
    const life = this.life;
    const ai = v.ai;
    const d = v.damage;
    return (
      ai !== null &&
      ai.mood === 'calm' &&
      ai.phase === 'approach' &&
      !ai.urgent &&
      ai.overtaking <= 0 &&
      !v.scene &&
      !v.police &&
      !isPoliceArchetype(v.archetype) &&
      !v.pursuit &&
      !v.ambient &&
      !v.emergency &&
      !v.parked &&
      !isBike(v.archetype) &&
      !SERVICE.has(v.archetype) &&
      (v.sim.body?.reach ?? 2.4) <= TOWABLE_REACH &&
      !d.burning &&
      !d.wrecked &&
      d.health > d.maxHealth * FIRE_AT &&
      v !== life.d.player.driving &&
      v !== life.d.player.lastDriven &&
      !life.keeps(v)
    );
  }

  /** Another site in the road near (x, z): a crash left standing, a double-parked truck. */
  private sitesNear(x: number, z: number): boolean {
    const life = this.life;
    for (const c of life.accidents.list) if (len2(c.a.sim.x - x, c.a.sim.z - z) < SITE_GAP) return true;
    for (const st of life.doubleParking.stops) if (len2(st.truck.sim.x - x, st.truck.sim.z - z) < SITE_GAP) return true;
    return false;
  }

  /** Limping: to a stop where it is (gently: it's lost power), or in against the parked cars; then still. */
  readonly driverOf: SceneDriver = {
    drive: (v: Vehicle, obstacles: Obstacle[]): VehicleControls | null => {
      let b: Breakdown | null = null;
      for (const o of this.list) if (o.car === v) b = o;
      if (!b) return null;
      if (b.phase === 'limp' && b.style === 'kerb') return pullIn(v.sim, b.x, b.z, b.heading, 5, obstacles, b.left);
      const c = holdStill(v.sim);
      // Coasting to a stop, not braking hard: the engine's died.
      if (b.phase === 'limp' && forwardSpeed(v.sim) > 0.25) c.throttle = -0.15;
      return c;
    },
  };

  /** One breakdown's step; false when it's over. */
  private stepOne(b: Breakdown, dt: number): boolean {
    const life = this.life;
    const car = b.car;
    b.timer += dt;
    if (b.stoppedFor >= 0) b.stoppedFor += dt;
    const d = car.damage;
    if (!car.mesh.root.visible || d.wrecked || d.burning || b.stoppedFor > MAX_AGE) return false;
    if (life.distance(car.sim.x, car.sim.z) > SCENE_DROP) return false;
    if (car === life.d.player.driving) {
      // Driven off in by the player: theirs now; the driver's left standing.
      car.scene = null;
      car.towable = false;
      return false;
    }
    if (b.phase === 'limp') {
      // Rammed (heat's reactions), or taken some other way: called off.
      if (life.lost(car) || car.pursuit || car.ai!.mood !== 'calm') return false;
      const there = b.style === 'dead' || b.left.m < 0.6;
      if ((there && stopped(car.sim, 0.4)) || b.timer > LIMP_FOR) {
        b.phase = 'steam';
        b.timer = 0;
        b.stoppedFor = 0;
        b.cause = life.chain(null, 'breakdown', car.sim.x, car.sim.z);
        life.emit('breakdown', car.sim.x, car.sim.z);
      }
      return true;
    }
    if (b.phase === 'steam') {
      if (life.lost(car)) return false;
      if (b.timer > GET_OUT) this.getOut(b);
      return true;
    }
    const moved = len2(car.sim.x - b.cx, car.sim.z - b.cz) > 3;
    // Shoved along before the tow's asked for: it stands where it is now.
    if (!b.towed) {
      b.cx = car.sim.x;
      b.cz = car.sim.z;
    }
    if (!moved) b.block.step(dt);
    const p = b.driver;
    if (p && (!life.present(p) || p.agent.mode === 'down' || p.agent.mode === 'flee' || p.agent.mode === 'fight')) {
      // Knocked down, scared off or squaring up to the player: theirs now (the knocked out wait for the ambulance).
      handBack(life, p);
      b.driver = null;
    }
    if (b.phase === 'wait') {
      this.wait(b);
      if (b.timer > b.towAt) {
        b.phase = 'tow';
        b.timer = 0;
        car.towable = true;
        if (car.scene === this.driverOf) car.scene = null;
      }
      return true;
    }
    // The tow: asked for (again while none's free), the driver by the car; over once it's on the hook.
    if (!b.towed && (b.towAsk -= dt) <= 0) {
      b.towAsk = TOW_ASK_EVERY;
      const link = this.towFor(car) ? life.chain(b.cause, 'tow', car.sim.x, car.sim.z) : b.cause ? (life.d.follow?.('tow', car.sim.x, car.sim.z, b.cause) ?? null) : null;
      if (link) {
        b.cause = link;
        b.towed = true;
        this.counts.towed++;
      }
    }
    if (p) {
      this.bonnet(b, this.p);
      life.walkTo(p, this.p.x, this.p.z);
      life.lookAt(p, car.sim.x, car.sim.z);
    }
    return !((b.towed && (moved || !car.towable)) || b.timer > TOW_WAIT);
  }

  /** The driver out: the car's left in the lane (no driver), the lane blocked. */
  private getOut(b: Breakdown): void {
    const life = this.life;
    const car = b.car;
    // Kept as the scene's (held still, no driver) so the city's tows leave it till its own is due.
    car.ai = null;
    const door = life.doorOf(car.sim);
    const p = life.addPed(door.x, door.z, car.sim.heading);
    p.agent.street = true;
    b.driver = p;
    b.block.set(car, car);
    b.phase = 'wait';
    b.timer = 0;
  }

  /** At the bonnet, peering in; turning to wave the traffic round; a kick at the front tyre. */
  private wait(b: Breakdown): void {
    const life = this.life;
    const p = b.driver;
    if (!p) return;
    const s = b.car.sim;
    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    const reach = s.body?.reach ?? 2.3;
    const beat = driverBeat(b.timer, b.kicks);
    if (beat === 'kick') {
      // The front tyre on the driver's side (left of travel is (cos h, -sin h)).
      const wx = s.x + fx * (reach - 0.8) + fz * 1.5;
      const wz = s.z + fz * (reach - 0.8) - fx * 1.5;
      life.walkTo(p, wx, wz);
      life.lookAt(p, wx - fz * 1.5, wz + fx * 1.5);
      // Two kicks (the punch clip stands in).
      if (len2(p.agent.s.x - wx, p.agent.s.z - wz) < 0.8 && Math.floor(b.timer * 2) % 2 === 0 && (b.timer * 2) % 1 < 0.04) p.model.punch();
      return;
    }
    this.bonnet(b, this.p);
    life.walkTo(p, this.p.x, this.p.z);
    // Waving them round: facing back down the road at the queue.
    if (beat === 'wave') life.lookAt(p, s.x - fx * 20 + fz * 3, s.z - fz * 20 - fx * 3);
    else life.lookAt(p, s.x + fx * reach, s.z + fz * reach);
  }

  /** Where the driver stands: at the front corner on the driver's side, by the bonnet. */
  private bonnet(b: Breakdown, out: { x: number; z: number }): { x: number; z: number } {
    const s = b.car.sim;
    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    const reach = (s.body?.reach ?? 2.3) + 0.5;
    out.x = s.x + fx * reach + fz * 1.2;
    out.z = s.z + fz * reach - fx * 1.2;
    return out;
  }

  /** Is a city tow on its way to `car`? */
  private towFor(car: Vehicle): boolean {
    for (const t of Tows.of(this.life)?.tows ?? []) if (t.car === car) return true;
    return false;
  }

  /** Hand everything back (`now`: a fresh run, people off the street at once). */
  private drop(b: Breakdown, now: boolean): void {
    const life = this.life;
    b.block.clear();
    const car = b.car;
    if (car.scene === this.driverOf) {
      // Rammed into a temper of the player's own (heat's road rage, a panic): leave it be; else back to traffic.
      if (car.pursuit || (car.ai && car.ai.mood !== 'calm')) car.scene = null;
      else life.release(car);
    }
    const p = b.driver;
    if (p && life.present(p)) {
      if (now) life.removePed(p);
      else handBack(life, p);
    }
    b.driver = null;
  }
}
