/**
 * The delivery rush's parcel vans (W3-C; the moped riders are
 * scenes/deliveries.ts). Late morning and late afternoon (parcelRush) a
 * courier van double-parks in its lane, hazards on, and its courier dashes:
 * a stack of parcels out on the pavement by the back doors, then one at a
 * time at a run to the doors along the street, left on the doorstep
 * (`parcel`), back for the next. Stack gone, the courier jumps back in and
 * the van's off as traffic, to stop again a block or two on (PARCEL_STOPS
 * on a round). The queue behind honks and the odd driver goes round
 * (LaneBlock), as for a double-parked truck.
 *
 * Porch pirates: on foot, walk over a parcel (on a doorstep or the stack)
 * and it's yours (deps.reward, PORCH PIRATE; `parcelNicked`); a courier in
 * sight shouts after you and a passer-by tuts. Parcels on doorsteps lie
 * there a while (PARCEL_LIFE). Holds: the title and activities. City only.
 */
import { IN_PLAY } from '../../systems/cityScenes';
import { clearOf } from '../../systems/trafficScenes';
import {
  PARCEL_CLOCK,
  PARCEL_DOORS,
  PARCEL_STOPS,
  Parcels,
  parcelRush,
  parcelValue,
  type Parcel,
} from '../../systems/streetScenes';
import type { Obstacle } from '../../systems/traffic';
import type { VehicleControls } from '../../entities/vehicle';
import { KERB_CAR, kerbAhead, kerbGraph, kerbPose, nearestDoor, newKerb, type Door } from '../../world/kerbside';
import { SIDEWALK_W } from '../../world/lowKey';
import type { CrowdPed, SceneDriver, Vehicle } from '../population';
import { watch, type Scene, type SceneCtx, type Subject } from '../cityLife';
import { secs, type LabelSink } from '../debugLabels';
import { LaneBlock } from './laneBlock';
import { cityStreets, roomFor } from './people';
import { holdStill, pullIn } from './service';
import { len2 } from '../../core/len';

/** Vans are taken from traffic this close to the player, m; the stop this far ahead of the van, m. */
const RANGE = [30, 130] as const;
const AHEAD = 14;
/** On a road graph: the stop at least this far from either junction, m. */
const GRAPH_CLEAR = 16;
const VAN_PAINTS = ['#7a5230', '#f2f2ee', '#c23b22', '#7a5230'];
const COURIER = { shirt: '#c23b22', pants: '#2a2a30', accent: '#ffd21a' };
/** Doors are looked for this far either side of the stop, m, each this close to its probe, m. */
const DOOR_ALONG = [0, -9, 9, -16, 16] as const;
const DOOR_REACH = 9;
/** A leg wedged this long is given up, s; a doorstep drop takes this long, s. */
const LEG_GIVE_UP = 12;
const DROP = 0.7;
/** Between stops: on as traffic this long, s (then the next spot ahead). */
const DRIVE_ON = [7, 14] as const;
/** A pulling-in van that hasn't got there by now gives up the stop, s; a brought-in van that hasn't found a spot, s. */
const PULL_GIVE_UP = 20;
const PENDING_GIVE_UP = 50;
/** A courier sees the theft from this far, m. */
const SEES = 26;

type Phase = 'pullIn' | 'work' | 'back' | 'drive';
type Leg = 'unload' | 'stack' | 'run' | 'drop' | 'return' | 'cab';

export interface ParcelRun {
  van: Vehicle;
  phase: Phase;
  /** The stop: its middle, heading, lane and distance along it. */
  x: number;
  z: number;
  heading: number;
  lane: number;
  s: number;
  /** This stop's doors, and the one being run to. */
  doors: Door[];
  door: number;
  courier: CrowdPed | null;
  leg: Leg;
  /** Carrying a parcel (the look draws it). */
  carrying: boolean;
  /** Parcels stacked on the pavement by the back doors. */
  stack: Parcel[];
  timer: number;
  /** Stops made, and the round's length. */
  stops: number;
  maxStops: number;
  readonly left: { m: number };
  readonly block: LaneBlock;
}

export class ParcelVans implements Scene {
  /** Stepped on every map (main.ts), but only the City's streets have one (cityStreets). */
  readonly island = true;
  readonly mountain = false;
  readonly kind = 'parcels';
  readonly runs: ParcelRun[] = [];
  readonly parcels = new Parcels();
  /** Counts (tests, __ub). */
  readonly counts = { vans: 0, stops: 0, delivered: 0, nicked: 0 };
  private pending: Vehicle | null = null;
  private pendingAge = 0;
  private scan = 0;
  private readonly kerb = newKerb();
  private readonly spot = newKerb();
  private readonly rear = { x: 0, z: 0 };
  private readonly driver: SceneDriver;

  constructor(private readonly life: SceneCtx) {
    life.clock.define('parcels', { ...PARCEL_CLOCK, hold: [...IN_PLAY, 'activity'] });
    this.driver = { drive: (v, obstacles) => this.drive(v, obstacles) };
  }

  get running(): number {
    return this.runs.length;
  }

  step(dt: number): void {
    const life = this.life;
    this.parcels.step(dt);
    if ((this.scan -= dt) <= 0) {
      this.scan = 0.5;
      if (life.due('parcels', this.runs.length)) this.look();
    }
    if (this.pending && (this.pendingAge += dt) > PENDING_GIVE_UP) this.pending = null;
    // A van brought in for this: taken once it's in a good spot.
    if (this.pending && !life.lost(this.pending) && this.pending.ai && this.free(this.pending) && this.fits(this.pending)) {
      const v = this.pending;
      this.pending = null;
      this.start(v);
    }
    for (let i = this.runs.length - 1; i >= 0; i--) {
      if (this.stepRun(this.runs[i], dt)) continue;
      this.end(this.runs[i]);
      this.runs.splice(i, 1);
    }
    this.pirate();
  }

  reset(): void {
    for (const r of this.runs) this.end(r);
    this.runs.length = 0;
    this.parcels.clear();
    this.pending = null;
  }

  describe(out: LabelSink): void {
    for (const r of this.runs) {
      if (r.phase !== 'drive') out.car(r.van, r.phase === 'work' ? `PARCEL VAN ${r.stops}/${r.maxStops} · ${r.stack.length} LEFT` : r.phase === 'pullIn' ? 'PARCEL VAN (pulling in)' : 'PARCEL VAN', 'traffic');
      else out.car(r.van, `PARCEL VAN → NEXT ${secs(r.timer)}`, 'traffic');
      if (r.courier) out.ped(r.courier, r.carrying ? 'COURIER (parcel)' : 'COURIER', 'people');
    }
  }

  /** The courier (or the van). */
  subject(out: Subject): boolean {
    const r = this.runs[0];
    if (!r) return false;
    if (r.courier) return watch(out, r.courier.agent.s.x, r.courier.agent.s.z);
    return watch(out, r.van.sim.x, r.van.sim.z, r.van.sim.vx, r.van.sim.vz);
  }

  /** Debug (TEST menu) and the title's show: a van now (or brought in to stop when it finds a spot), any hour. */
  force(): boolean {
    if (!cityStreets(this.life)) return false;
    if (this.runs.length >= PARCEL_CLOCK.cap) return false;
    return this.begin(true);
  }

  // --- Internals ---

  private look(): void {
    const life = this.life;
    if (!cityStreets(life)) {
      life.clock.defer('parcels', life.now, 600);
      return;
    }
    const hour = life.d.hour?.() ?? life.d.mood?.hour ?? 13;
    if (life.d.rand() >= parcelRush(hour) || !roomFor(life, 2)) {
      life.clock.defer('parcels', life.now, 20);
      return;
    }
    if (!this.begin(false)) life.clock.defer('parcels', life.now, 4);
  }

  /** A van in traffic in a good spot now, else one brought in. */
  private begin(force: boolean): boolean {
    const life = this.life;
    for (const v of life.d.vehicles) {
      if (v.archetype !== 'van' || !this.free(v) || !this.fits(v)) continue;
      this.start(v);
      return true;
    }
    if (!this.pending || life.lost(this.pending) || !this.pending.ai) {
      const paint = VAN_PAINTS[Math.floor(life.d.rand() * VAN_PAINTS.length)];
      this.pending = life.spawnCar('van', paint, 0.75);
      this.pendingAge = 0;
      return force && this.pending !== null;
    }
    return false;
  }

  /** Calm traffic nobody else has a use for (or the one brought in for this). */
  private free(v: Vehicle): boolean {
    const life = this.life;
    const ai = v.ai;
    if (!ai || ai.mood !== 'calm' || ai.overtaking > 0 || ai.yielding > 0) return false;
    if (v.scene || v.police || v.pursuit || v.emergency || v.parked || v.damage.burning) return false;
    if (v.ambient && v !== this.pending && !this.ours(v)) return false;
    if (v === life.d.player.driving || life.keeps(v)) return false;
    const d = life.distance(v.sim.x, v.sim.z);
    return d >= RANGE[0] && d <= RANGE[1];
  }

  private ours(v: Vehicle): boolean {
    for (const r of this.runs) if (r.van === v) return true;
    return false;
  }

  /** A stop AHEAD m on, mid-block, clear of stops, landmarks and anything stopped there (into this.spot). */
  private fits(v: Vehicle): boolean {
    const life = this.life;
    const p = kerbAhead(kerbGraph(), v.ai!.lanes, AHEAD, GRAPH_CLEAR, KERB_CAR, this.spot);
    if (!p || !clearOf(p.x, p.z, life.d.avoid)) return false;
    for (const s of life.stops) if (len2(s.x - p.x, s.z - p.z) < 18) return false;
    for (const o of life.d.vehicles) {
      if (o === v) continue;
      if (Math.abs(o.sim.x - p.x) < 7 && Math.abs(o.sim.z - p.z) < 7 && len2(o.sim.vx, o.sim.vz) < 2) return false;
    }
    return true;
  }

  private start(v: Vehicle): void {
    const life = this.life;
    const rand = life.d.rand;
    v.scene = this.driver;
    if (v === this.pending) this.pending = null;
    const r: ParcelRun = {
      van: v,
      phase: 'pullIn',
      x: 0,
      z: 0,
      heading: 0,
      lane: 0,
      s: 0,
      doors: [],
      door: 0,
      courier: null,
      leg: 'unload',
      carrying: false,
      stack: [],
      timer: 0,
      stops: 0,
      maxStops: PARCEL_STOPS[0] + Math.floor(rand() * (PARCEL_STOPS[1] - PARCEL_STOPS[0] + 1)),
      left: { m: 0 },
      block: new LaneBlock(life),
    };
    this.stopAt(r);
    this.runs.push(r);
    this.counts.vans++;
    life.clock.start('parcels', life.now);
  }

  /** The stop fits() just wrote (this.spot), and its doors. */
  private stopAt(r: ParcelRun): void {
    const k = this.spot;
    r.phase = 'pullIn';
    r.timer = 0;
    r.x = k.x;
    r.z = k.z;
    r.heading = k.heading;
    r.lane = k.lane;
    r.s = k.s;
    r.left.m = 99;
    r.doors.length = 0;
    const want = PARCEL_DOORS[0] + Math.floor(this.life.d.rand() * (PARCEL_DOORS[1] - PARCEL_DOORS[0] + 1));
    for (const along of DOOR_ALONG) {
      if (r.doors.length >= want) break;
      const p = kerbPose(kerbGraph(), k.lane, k.s + along, SIDEWALK_W + 1, this.kerb);
      const d = nearestDoor(p.x, p.z, DOOR_REACH);
      if (d && !r.doors.includes(d)) r.doors.push(d);
    }
    if (r.doors.length === 0) {
      // No door about: the back of the pavement.
      const p = kerbPose(kerbGraph(), k.lane, k.s + 3, SIDEWALK_W - 0.4, this.kerb);
      r.doors.push({ x: p.x, z: p.z, heading: p.heading, shop: false });
    }
  }

  private stepRun(r: ParcelRun, dt: number): boolean {
    const life = this.life;
    const v = r.van;
    if (life.lost(v) || v === life.d.player.driving) return false;
    if (r.phase !== 'drive' && v.scene !== this.driver) return false;
    r.timer += dt;
    switch (r.phase) {
      case 'pullIn':
        if (r.left.m < 0.5 && v.sim.vx * v.sim.vx + v.sim.vz * v.sim.vz < 0.2) this.arrive(r);
        else if (r.timer > PULL_GIVE_UP) return false;
        return true;
      case 'work':
        r.block.step(dt);
        this.work(r);
        return true;
      case 'back':
        r.block.step(dt);
        if (this.backIn(r)) return true;
        return this.driveOn(r);
      case 'drive':
        // On as traffic; then the next stop ahead, if it's still about and free.
        if (r.timer < 0) return true;
        if (r.stops >= r.maxStops || !v.ai) return false;
        if (this.free(v) && this.fits(v)) {
          v.scene = this.driver;
          this.stopAt(r);
        } else if (r.timer > 30) return false;
        return true;
    }
  }

  /** Stopped: hazards on, the courier out with the stack. */
  private arrive(r: ParcelRun): void {
    const life = this.life;
    const v = r.van;
    r.phase = 'work';
    r.timer = 0;
    r.stops++;
    this.counts.stops++;
    r.block.set(v, v);
    if (!roomFor(life)) {
      r.phase = 'back';
      return;
    }
    const door = life.doorOf(v.sim);
    const ped = life.addPed(door.x, door.z, v.sim.heading, COURIER);
    ped.agent.street = true;
    r.courier = ped;
    r.leg = 'unload';
    r.door = 0;
    r.carrying = false;
    life.emit('parcel', v.sim.x, v.sim.z);
  }

  /** The courier: the stack out at the back doors, then a dash to each door and back. */
  private work(r: ParcelRun): void {
    const life = this.life;
    const c = r.courier;
    if (!c || !life.present(c) || c.agent.mode === 'down' || c.agent.mode === 'flee' || !c.agent.scene) {
      // Knocked flat or scared off: the van waits a bit, then goes without them.
      if (c && life.present(c) && c.agent.scene) life.giveBack(c);
      r.courier = null;
      r.carrying = false;
      if (r.timer > 6) {
        r.phase = 'back';
        r.timer = 0;
      }
      return;
    }
    const a = c.agent;
    const rear = life.rearOf(r.van.sim, this.rear);
    // The pavement beside the back doors.
    const pave = kerbPose(kerbGraph(), r.lane, r.s - 2.2, 0.9, this.kerb);
    switch (r.leg) {
      case 'unload':
        // To the back doors, and the parcels out.
        if (this.walk(r, rear.x, rear.z)) {
          life.walkTo(c, a.s.x, a.s.z);
          if (r.timer > LEG_GIVE_UP || len2(a.s.x - rear.x, a.s.z - rear.z) < 1.1) {
            r.carrying = true;
            this.next(r, 'stack');
          }
        }
        break;
      case 'stack':
        // Stacked on the pavement beside the van, one per door.
        if (this.walk(r, pave.x, pave.z)) {
          for (let i = 0; i < r.doors.length; i++) r.stack.push(this.parcels.drop(pave.x + (i % 2) * 0.35, pave.z + (i >> 1) * 0.35, pave.heading + i * 0.4, true));
          r.carrying = false;
          this.next(r, 'run');
        }
        break;
      case 'run': {
        // The next parcel off the stack (one nicked: the next door gets nothing).
        if (!r.carrying && (r.door >= r.doors.length || r.stack.length === 0)) {
          this.next(r, 'cab');
          break;
        }
        if (!r.carrying) {
          if (!this.walk(r, pave.x, pave.z)) break;
          const p = r.stack.pop()!;
          p.live = false;
          r.carrying = true;
          r.timer = 0;
        }
        const d = r.doors[r.door];
        if (this.walk(r, d.x, d.z)) this.next(r, 'drop');
        break;
      }
      case 'drop':
        life.walkTo(c, a.s.x, a.s.z);
        if (r.timer > DROP) {
          const d = r.doors[r.door];
          this.parcels.drop(d.x, d.z, d.heading + (life.d.rand() - 0.5), false);
          this.counts.delivered++;
          r.carrying = false;
          r.door++;
          life.emit('parcel', d.x, d.z);
          this.next(r, 'return');
        }
        break;
      case 'return':
        if (this.walk(r, pave.x, pave.z)) this.next(r, 'run');
        break;
      case 'cab':
        r.phase = 'back';
        r.timer = 0;
        break;
    }
  }

  private walk(r: ParcelRun, x: number, z: number): boolean {
    const c = r.courier!;
    const s = c.agent.s;
    this.life.walkTo(c, x, z);
    return len2(s.x - x, s.z - z) < 1.1 || r.timer > LEG_GIVE_UP;
  }

  private next(r: ParcelRun, leg: Leg): void {
    r.leg = leg;
    r.timer = 0;
  }

  /** Back to the cab: true while still walking. */
  private backIn(r: ParcelRun): boolean {
    const life = this.life;
    const c = r.courier;
    r.carrying = false;
    if (!c || !life.present(c)) return false;
    if (c.agent.mode === 'down' || !c.agent.scene) {
      if (life.present(c) && c.agent.scene) life.giveBack(c);
      r.courier = null;
      return false;
    }
    const door = life.doorOf(r.van.sim);
    life.walkTo(c, door.x, door.z);
    if (len2(c.agent.s.x - door.x, c.agent.s.z - door.z) < 1.4 || r.timer > 16) {
      life.removePed(c);
      r.courier = null;
      return false;
    }
    return true;
  }

  /** Off as traffic to the next stop (or the round's over). */
  private driveOn(r: ParcelRun): boolean {
    const life = this.life;
    r.block.clear();
    // Anything left on the stack stays on the pavement (a gift for porch pirates).
    r.stack.length = 0;
    life.release(r.van);
    if (r.stops >= r.maxStops) return false;
    r.phase = 'drive';
    r.timer = -(DRIVE_ON[0] + life.d.rand() * (DRIVE_ON[1] - DRIVE_ON[0]));
    return true;
  }

  /** On foot over a parcel: yours. The courier shouts if they see; a passer-by tuts. */
  private pirate(): void {
    const life = this.life;
    const p = life.d.player;
    if (p.driving || !p.alive || !life.d.playing()) return;
    const parcel = this.parcels.near(p.ped.x, p.ped.z);
    if (!parcel) return;
    parcel.live = false;
    for (const r of this.runs) {
      const i = r.stack.indexOf(parcel);
      if (i >= 0) r.stack.splice(i, 1);
    }
    this.counts.nicked++;
    life.d.reward?.(parcelValue(life.d.rand()), 'PORCH PIRATE');
    life.emit('parcelNicked', parcel.x, parcel.z);
    for (const r of this.runs) {
      const c = r.courier;
      if (!c || !life.present(c) || len2(c.agent.s.x - p.ped.x, c.agent.s.z - p.ped.z) > SEES) continue;
      life.lookAt(c, p.ped.x, p.ped.z);
      c.model.punch(0);
      life.emit('shout', c.agent.s.x, c.agent.s.z);
      break;
    }
    const folk = life.d.folk;
    if (!folk) return;
    for (const c of life.d.population.crowd) {
      if (c.agent.scene || !c.agent.street || c.islander === undefined || c.agent.mode === 'down') continue;
      if (len2(c.agent.s.x - p.ped.x, c.agent.s.z - p.ped.z) > 20) continue;
      if (folk.say(c, 'tut', true)) return;
    }
  }

  private drive(v: Vehicle, obstacles: Obstacle[]): VehicleControls | null {
    for (const r of this.runs) {
      if (r.van !== v) continue;
      if (r.phase === 'pullIn') return pullIn(v.sim, r.x, r.z, r.heading, 8, obstacles, r.left);
      if (r.phase === 'drive') return null;
      return holdStill(v.sim);
    }
    return null;
  }

  private end(r: ParcelRun): void {
    const life = this.life;
    r.block.clear();
    r.stack.length = 0;
    const c = r.courier;
    if (c && life.present(c)) life.giveBack(c);
    r.courier = null;
    if (r.van.scene === this.driver) life.release(r.van);
  }
}
