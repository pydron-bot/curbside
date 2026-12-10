/**
 * Bin day (W3-C; rules in systems/streetScenes.ts). Early in the morning
 * in Maple Flats and Cobble Row, the bins are out along one side of a
 * street for two blocks, and the bin lorry works down it: it creeps from
 * pair to pair, stops in the lane (the traffic behind queues, honks, and
 * the odd driver pulls out round it: LaneBlock and the drivers' own
 * overtaking), and its two-man crew in hi-vis wheel each bin to the back,
 * tip it in (`binTip`: the lift's hiss and the clatter) and wheel it back.
 * It waits at a red before each junction (it drives itself: scenes' own
 * driver) and goes off as traffic at the end of the round.
 *
 * Take the lorry and the round's off: the crew wave after you, a
 * passer-by tuts, and the lorry's tipper is yours (Borrowed Blues: the
 * fourth tool, scenes/serviceTools.ts). The bins stay out until the
 * street's out of view. Holds: the title and activities.
 */
import { IN_PLAY } from '../../systems/cityScenes';
import {
  BIN_CLOCK,
  BIN_STOP,
  LORRY_CREEP,
  RoadPath,
  binSpots,
  binTime,
  laneRun,
  lorryStops,
  plainStreet,
} from '../../systems/streetScenes';
import { districtAt } from '../../world/districts';
import { kerbGraph, kerbOffset } from '../../world/kerbside';
import { laneEdge, laneOf, type Pose } from '../../world/roadGraph';
import type { VehicleControls } from '../../entities/vehicle';
import type { Obstacle } from '../../systems/traffic';
import type { CrowdPed, SceneDriver, Vehicle } from '../population';
import { SCENE_DROP, watch, type Scene, type SceneCtx, type Subject } from '../cityLife';
import { secs, type LabelSink } from '../debugLabels';
import { LaneBlock } from './laneBlock';
import { cityStreets, handBack, roomFor, streetBody } from './people';
import { holdStill, pullIn } from './service';
import { len2 } from '../../core/len';

/** The round starts this far from the player (out of view), m. */
const PICK = [40, 120] as const;
const BLOCKS = 2;
const LORRY_PAINT = '#3f7a3a';
const CREW = { shirt: '#ff7a1a', pants: '#2a3340', accent: '#ffd21a', look: { hair: 0, hat: 0, back: 3, pattern: 4 } };
/** A crewman's leg wedged this long is skipped, s; tipping takes this long, s. */
const LEG_GIVE_UP = 10;
const TIP = 1.5;
/** At a stop no longer than this, s (then on, bins or no). */
const STOP_MAX = 28;
/** It waits at a red this far before a junction, m. */
const RED_STOP = 3;
/** The bins stay out after the lorry's gone until the street's out of view, at most this long, s. */
const TAIL = 60;
/** The pavement's edge: bins stand this far out from the kerb line, m. */
const BIN_OUT = 0.55;

export type BinState = 'out' | 'carried' | 'back';
type CrewLeg = 'wait' | 'fetch' | 'wheel' | 'tip' | 'return';

export interface Bin {
  /** Along the round's path, m, and where it stands on the kerb. */
  d: number;
  x: number;
  z: number;
  heading: number;
  state: BinState;
  /** The lorry's stop for it (index into BinRound.stops). */
  stop: number;
  /** A recycling bin (the look's other model). */
  recycling: boolean;
}

export interface BinCrew {
  ped: CrowdPed;
  leg: CrewLeg;
  timer: number;
  /** The bin they're on (index), or -1. */
  bin: number;
}

export interface BinRound {
  readonly path: RoadPath;
  lorry: Vehicle | null;
  bins: Bin[];
  /** The lorry's stops along the path (lorryStops), and the one it's making for. */
  stops: number[];
  stop: number;
  phase: 'drive' | 'stop' | 'done';
  timer: number;
  crew: BinCrew[];
  age: number;
  readonly left: { m: number };
  readonly block: LaneBlock;
  /** Taken by the player (the crew left in the road). */
  taken: boolean;
}

export class BinDays implements Scene {
  /** Stepped on every map (main.ts), but only the City's streets have one (cityStreets). */
  readonly island = true;
  readonly mountain = false;
  readonly kind = 'binDay';
  readonly rounds: BinRound[] = [];
  /** Counts (tests, __ub). */
  readonly counts = { rounds: 0, tipped: 0, stops: 0, taken: 0 };
  private scan = 0;
  private readonly path = new RoadPath();
  private readonly P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  private readonly spots: number[] = [];
  private readonly stopOf: number[] = [];
  private readonly rear = { x: 0, z: 0 };
  private readonly driver: SceneDriver;

  constructor(private readonly life: SceneCtx) {
    life.clock.define('binDay', { ...BIN_CLOCK, hold: [...IN_PLAY, 'activity'] });
    this.driver = { drive: (v, obstacles) => this.drive(v, obstacles) };
  }

  get running(): number {
    return this.rounds.length;
  }

  step(dt: number): void {
    const life = this.life;
    if ((this.scan -= dt) <= 0) {
      this.scan = 2;
      if (life.due('binDay', this.rounds.length)) this.look();
    }
    for (let i = this.rounds.length - 1; i >= 0; i--) {
      if (this.stepRound(this.rounds[i], dt)) continue;
      this.end(this.rounds[i]);
      this.rounds.splice(i, 1);
    }
  }

  reset(): void {
    for (const r of this.rounds) this.end(r);
    this.rounds.length = 0;
  }

  describe(out: LabelSink): void {
    for (const r of this.rounds) {
      if (r.lorry) out.car(r.lorry, r.phase === 'stop' ? `BIN LORRY ${r.stop + 1}/${r.stops.length} ${secs(STOP_MAX - r.timer)}` : `BIN LORRY → ${r.stop + 1}/${r.stops.length}`, 'traffic');
      for (const c of r.crew) out.ped(c.ped, c.leg === 'wheel' || c.leg === 'return' ? 'BIN CREW (bin)' : c.leg === 'tip' ? 'BIN CREW (tipping)' : 'BIN CREW', 'people');
    }
  }

  /** The lorry (or, once it's gone, the bins). */
  subject(out: Subject): boolean {
    const r = this.rounds[0];
    if (!r) return false;
    if (r.lorry) return watch(out, r.lorry.sim.x, r.lorry.sim.z, r.lorry.sim.vx, r.lorry.sim.vz);
    const b = r.bins[r.bins.length >> 1];
    return b ? watch(out, b.x, b.z) : false;
  }

  /** Debug (TEST menu) and the title's show: a round down the nearest street that takes one, any hour. */
  force(): boolean {
    if (!cityStreets(this.life)) return false;
    if (this.rounds.length > 0) return false;
    return this.startNear(true);
  }

  // --- Internals ---

  private look(): void {
    const life = this.life;
    if (!cityStreets(life)) {
      life.clock.defer('binDay', life.now, 600);
      return;
    }
    const at = life.d.focus();
    const hour = life.d.hour?.() ?? life.d.mood?.hour ?? 13;
    if (!binTime(hour, districtAt(at.x, at.z)) || !roomFor(life, 2)) {
      life.clock.defer('binDay', life.now, 30);
      return;
    }
    if (!this.startNear(false)) life.clock.defer('binDay', life.now, 10);
  }

  private startNear(forced: boolean): boolean {
    const life = this.life;
    const g = kerbGraph();
    const n = g.edges.length;
    const from = Math.floor(life.d.rand() * n);
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < n; k++) {
      const e = (from + k) % n;
      if (g.edges[e].major) continue;
      for (const b of [0, 1] as const) {
        const lane = laneOf(e, b);
        if (!plainStreet(g, lane)) continue;
        // Its start (where the lorry's put down) and the round's middle.
        g.lanePose(lane, g.laneStart(lane) + 2, g.laneOffset(e), this.P);
        const d = life.distance(this.P.x, this.P.z);
        if (forced) {
          if (d < 22 || d > 140 || d >= bestD || life.inSight(this.P.x, this.P.z, 14)) continue;
        } else if (d < PICK[0] || d > PICK[1] || life.inView(this.P.x, this.P.z, 14) || !binTime(8, districtAt(this.P.x, this.P.z))) continue;
        if (life.crowded(this.P.x, this.P.z, 7)) continue;
        if (laneRun(g, lane, g.laneStart(lane) + 2, BLOCKS, 0, this.path) < BLOCKS) continue;
        if (!forced) return this.start();
        best = lane;
        bestD = d;
      }
    }
    if (best < 0) return false;
    const g2 = kerbGraph();
    laneRun(g2, best, g2.laneStart(best) + 2, BLOCKS, 0, this.path);
    return this.start();
  }

  /** The round down `this.path` (just laid): bins out, lorry at the start, crew aboard. */
  private start(): boolean {
    const life = this.life;
    const g = kerbGraph();
    const rand = life.d.rand;
    const path = new RoadPath(this.path.n + 2);
    for (let i = 0; i < this.path.n; i++) path.push(this.path.xs[i], this.path.zs[i]);
    path.lanes.push(...this.path.lanes);
    path.laneFrom.push(...this.path.laneFrom);
    path.laneTo.push(...this.path.laneTo);
    const lane = path.lanes[0];
    const side = kerbOffset(g, lane) - g.laneOffset(laneEdge(lane)) + BIN_OUT;
    binSpots(path, 9, 3, rand, this.spots);
    if (this.spots.length < 2) return false;
    const stops: number[] = [];
    lorryStops(this.spots, stops, this.stopOf);
    const bins: Bin[] = [];
    for (let i = 0; i < this.spots.length; i++) {
      const d = this.spots[i];
      const p = path.at(d, side, this.P);
      // Side on to the road, handle to the kerb.
      bins.push({ d, x: p.x, z: p.z, heading: Math.atan2(p.tx, p.tz) + Math.PI / 2, state: 'out', stop: this.stopOf[i], recycling: rand() < 0.35 });
    }
    const at = path.at(0, 0, this.P);
    const lorry = life.placeCar('garbage_truck', LORRY_PAINT, at.x, at.z, Math.atan2(at.tx, at.tz));
    lorry.scene = this.driver;
    const r: BinRound = {
      path,
      lorry,
      bins,
      stops,
      stop: 0,
      phase: 'drive',
      timer: 0,
      crew: [],
      age: 0,
      left: { m: 0 },
      block: new LaneBlock(life),
      taken: false,
    };
    this.rounds.push(r);
    this.counts.rounds++;
    life.clock.start('binDay', life.now);
    life.emit('binDay', at.x, at.z);
    return true;
  }

  private stepRound(r: BinRound, dt: number): boolean {
    const life = this.life;
    r.age += dt;
    const lorry = r.lorry;
    if (lorry && (life.lost(lorry) || lorry.scene !== this.driver)) {
      // Taken (or wrecked): the round's off.
      if (lorry === life.d.player.driving) this.taken(r);
      else if (lorry.scene === this.driver) lorry.scene = null;
      r.block.clear();
      r.lorry = null;
      r.phase = 'done';
      r.timer = 0;
    }
    const mid = r.bins[r.bins.length >> 1];
    const out = !life.inView(mid.x, mid.z, 10) && !life.inView(r.bins[0].x, r.bins[0].z, 6) && !life.inView(r.bins[r.bins.length - 1].x, r.bins[r.bins.length - 1].z, 6);
    if (life.distance(mid.x, mid.z) > SCENE_DROP && out && (!r.lorry || !life.inView(r.lorry.sim.x, r.lorry.sim.z, 6))) return false;
    if (r.phase === 'done') {
      r.timer += dt;
      this.crewHome(r);
      return r.crew.length > 0 || (r.timer < TAIL && !out);
    }
    if (r.phase === 'stop') {
      r.timer += dt;
      r.block.step(dt);
      // On once this stop's bins are back (or it's waited long enough), and the crew aren't wheeling one.
      if ((this.stopDone(r) && r.timer > BIN_STOP[0]) || r.timer > STOP_MAX) {
        r.stop++;
        r.block.clear();
        r.phase = 'drive';
        r.timer = 0;
        if (r.stop >= r.stops.length) this.finish(r);
      }
    }
    this.crewStep(r, dt);
    return true;
  }

  /** At the stop: in the lane, hazards on, the crew down from the cab (the first time). */
  private arrive(r: BinRound): void {
    const life = this.life;
    const v = r.lorry!;
    r.phase = 'stop';
    r.timer = 0;
    r.block.set(v, v);
    this.counts.stops++;
    if (r.crew.length === 0) {
      for (let i = 0; i < 2 && roomFor(life); i++) {
        const door = life.doorOf(v.sim);
        const ped = life.addPed(door.x, door.z, v.sim.heading, CREW, streetBody(life, false));
        ped.agent.street = true;
        r.crew.push({ ped, leg: 'wait', timer: -i * 0.8, bin: -1 });
      }
    }
  }

  /** Both of this stop's bins back on the kerb? */
  private stopDone(r: BinRound): boolean {
    for (const b of r.bins) if (b.stop === r.stop && b.state !== 'back') return false;
    for (const c of r.crew) if (c.leg === 'wheel' || c.leg === 'tip' || c.leg === 'return') return false;
    return true;
  }

  /** Each crewman to the next bin not done, out to the back, tipped, back to the kerb. */
  private crewStep(r: BinRound, dt: number): void {
    const life = this.life;
    const v = r.lorry;
    if (v) life.rearOf(v.sim, this.rear);
    for (let i = r.crew.length - 1; i >= 0; i--) {
      const c = r.crew[i];
      const a = c.ped.agent;
      if (!life.present(c.ped) || !a.scene || a.mode === 'down' || a.mode === 'fight' || a.mode === 'shoot' || a.mode === 'flee') {
        if (c.bin >= 0 && r.bins[c.bin].state === 'carried') this.dropBin(r, c, a.s.x, a.s.z);
        handBack(life, c.ped);
        r.crew.splice(i, 1);
        continue;
      }
      if ((c.timer += dt) < 0) continue;
      const bin = c.bin >= 0 ? r.bins[c.bin] : null;
      switch (c.leg) {
        case 'wait': {
          // This stop's bins (and the next's, while the lorry creeps up), one each.
          const k = this.nextBin(r, i);
          if (k >= 0) {
            c.bin = k;
            this.leg(c, 'fetch');
          } else if (v) life.walkTo(c.ped, this.rear.x + Math.cos(v.sim.heading) * (i ? -1.2 : 1.2), this.rear.z - Math.sin(v.sim.heading) * (i ? -1.2 : 1.2));
          break;
        }
        case 'fetch':
          if (this.walk(c, bin!.x, bin!.z)) {
            // Only out to the back once the lorry's stopped for it.
            if (r.phase !== 'stop' || bin!.stop !== r.stop) {
              life.walkTo(c.ped, a.s.x, a.s.z);
              break;
            }
            bin!.state = 'carried';
            this.leg(c, 'wheel');
          }
          break;
        case 'wheel':
          if (!v) {
            this.dropBin(r, c, a.s.x, a.s.z);
            this.leg(c, 'wait');
          } else if (this.walk(c, this.rear.x, this.rear.z)) this.leg(c, 'tip');
          break;
        case 'tip':
          life.walkTo(c.ped, a.s.x, a.s.z);
          if (c.timer > TIP) {
            this.counts.tipped++;
            life.emit('binTip', a.s.x, a.s.z);
            this.leg(c, 'return');
          }
          break;
        case 'return': {
          const b = bin!;
          if (this.walk(c, b.x, b.z)) this.dropBin(r, c, b.x, b.z);
          break;
        }
      }
    }
  }

  /** The first bin not yet done or taken, for this stop or the next, for crewman `i`. */
  private nextBin(r: BinRound, i: number): number {
    for (let k = 0; k < r.bins.length; k++) {
      const b = r.bins[k];
      if (b.state !== 'out' || b.stop < r.stop || b.stop > r.stop + 1) continue;
      if (r.crew.some((o, j) => j !== i && o.bin === k)) continue;
      return k;
    }
    return -1;
  }

  private dropBin(r: BinRound, c: BinCrew, x: number, z: number): void {
    const b = r.bins[c.bin];
    if (b) {
      b.x = x;
      b.z = z;
      b.state = 'back';
    }
    c.bin = -1;
    this.leg(c, 'wait');
  }

  private walk(c: BinCrew, x: number, z: number): boolean {
    const s = c.ped.agent.s;
    this.life.walkTo(c.ped, x, z);
    return len2(s.x - x, s.z - z) < 1.1 || c.timer > LEG_GIVE_UP;
  }

  private leg(c: BinCrew, leg: CrewLeg): void {
    c.leg = leg;
    c.timer = 0;
  }

  /** The round's done: the crew back up into the cab, the lorry off as traffic. */
  private finish(r: BinRound): void {
    r.phase = 'done';
    r.timer = 0;
  }

  /** The crew back to the cab (then the lorry's off), or, the lorry taken, off on foot. */
  private crewHome(r: BinRound): void {
    const life = this.life;
    const v = r.lorry;
    for (let i = r.crew.length - 1; i >= 0; i--) {
      const c = r.crew[i];
      if (c.bin >= 0 && r.bins[c.bin].state === 'carried') this.dropBin(r, c, c.ped.agent.s.x, c.ped.agent.s.z);
      if (!v || !life.present(c.ped)) {
        if (r.timer > 3 || !life.present(c.ped)) {
          handBack(life, c.ped);
          r.crew.splice(i, 1);
        }
        continue;
      }
      const door = life.doorOf(v.sim);
      life.walkTo(c.ped, door.x, door.z);
      if (len2(c.ped.agent.s.x - door.x, c.ped.agent.s.z - door.z) < 1.4 || r.timer > 14) {
        life.removePed(c.ped);
        r.crew.splice(i, 1);
      }
    }
    if (v && r.crew.length === 0) {
      life.release(v);
      r.lorry = null;
    }
  }

  /** The player's in the lorry: the crew wave after it, the street tuts. */
  private taken(r: BinRound): void {
    const life = this.life;
    this.counts.taken++;
    for (const c of r.crew) {
      c.ped.model.hail(2.5);
      life.lookAt(c.ped, r.lorry!.sim.x, r.lorry!.sim.z);
    }
    if (r.crew.length) life.emit('shout', r.crew[0].ped.agent.s.x, r.crew[0].ped.agent.s.z);
    const folk = life.d.folk;
    if (!folk) return;
    const s = r.lorry!.sim;
    for (const c of life.d.population.crowd) {
      if (c.agent.scene || !c.agent.street || c.islander === undefined || c.agent.mode === 'down') continue;
      if (len2(c.agent.s.x - s.x, c.agent.s.z - s.z) > 25) continue;
      if (folk.say(c, 'tut', true)) return;
    }
  }

  /** The lorry: creeping to its next stop, waiting at a red before a junction, still at a stop. */
  private drive(v: Vehicle, obstacles: Obstacle[]): VehicleControls | null {
    for (const r of this.rounds) {
      if (r.lorry !== v) continue;
      if (r.phase !== 'drive') return holdStill(v.sim);
      const path = r.path;
      const at = path.project(v.sim.x, v.sim.z, r.stops[r.stop] - 10, 40);
      // A red ahead: wait short of the junction.
      const lane = path.laneAt(at);
      const li = path.lanes.indexOf(lane);
      const end = li >= 0 ? path.laneTo[li] : Infinity;
      const goal = r.stops[r.stop];
      if (goal > end && at < end && end - at < RED_STOP + 8 && this.life.d.signals.light(lane) === 'red') {
        const p = path.at(end - RED_STOP - (v.sim.body?.reach ?? 4), 0, this.P);
        return pullIn(v.sim, p.x, p.z, Math.atan2(p.tx, p.tz), LORRY_CREEP, obstacles, r.left);
      }
      const p = path.at(goal, 0, this.P);
      const c = pullIn(v.sim, p.x, p.z, Math.atan2(p.tx, p.tz), goal - at > 12 ? LORRY_CREEP * 1.6 : LORRY_CREEP, obstacles, r.left);
      if (r.left.m < 0.6 && len2(v.sim.vx, v.sim.vz) < 0.3) this.arrive(r);
      return c;
    }
    return null;
  }

  private end(r: BinRound): void {
    const life = this.life;
    r.block.clear();
    for (const c of r.crew) {
      if (!life.present(c.ped)) continue;
      if (r.lorry) life.removePed(c.ped);
      else handBack(life, c.ped);
    }
    r.crew.length = 0;
    if (r.lorry && r.lorry.scene === this.driver) life.release(r.lorry);
    r.lorry = null;
  }
}
