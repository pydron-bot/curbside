/**
 * Road rage between two of the city's drivers. Every few minutes, near the
 * player (on screen if it can be), a driver in a temper (a hothead first,
 * then a speeder: systems/driverTraits.ts) gets right up behind the car in
 * front, leaning on the horn. Then (systems/roadRage.ts rageOutcome):
 *
 * - **Words** (most): the one in front brake-checks it mid-block, both stop,
 *   hazards on, and the drivers get out and have it out between the cars
 *   (a step in, a step back, as after an accident); **blows** now and then
 *   (life.setOn). Traffic queues and goes round (LaneBlock). A patrol may
 *   come (lights on) and break it up; then both get back in and drive off.
 *   Anyone knocked out stays down for the ambulance (handed to the street),
 *   their car left in the lane for a tow.
 * - **A chase**: the one in front panics and floors it; the other goes
 *   after it (a pursuit controller with the car as its quarry), honking,
 *   for 14–22 s or until it's left 80 m behind, then gives up and calms
 *   down.
 *
 * Joining in is as ever: hitting either driver is assault, a knocked-out
 * one goes to the ambulance; ram either car and its driver reacts to you
 * instead (heat), and the scene lets it go. BUSY with WANTED_PACE, one at
 * a time, not alongside a chase, race or accident.
 */
import { BUSY, WANTED_PACE } from '../../systems/cityScenes';
import { CHASE_FOR, chaseOver, rageOutcome, rageScore, tailWant, type RageOutcome } from '../../systems/roadRage';
import { laneGapAhead } from '../../systems/trafficScenes';
import { driveAi, driverFor, scareDriver, type Obstacle } from '../../systems/traffic';
import { createPursuit, drivePursuit, type PursuitDriver, type PursuitTarget } from '../../systems/pursuit';
import { forwardSpeed, isBike, isPoliceArchetype, type VehicleControls } from '../../entities/vehicle';
import { entryPoint } from '../../world/roads';
import { COP_OUTFIT } from '../../systems/police';
import type { CrowdPed, SceneDriver, Vehicle } from '../population';
import { SCENE_DROP, watch, type Scene, type SceneCtx, type Subject } from '../cityLife';
import { incident } from './chases';
import { LaneBlock } from './laneBlock';
import { ServiceRun, holdStill, stopped } from './service';
import { PATROL_CALL } from './patrol';
import { handBack } from './people';
import { len2 } from '../../core/len';
import type { LabelSink } from '../debugLabels';
import type { DriverTrait } from '../../systems/driverTraits';

type Phase = 'tailgate' | 'brake' | 'stopped' | 'argue' | 'fight' | 'sorted' | 'back' | 'chase';

/** It starts this far from the player, m. */
const RANGE = [20, 110] as const;
/** The car in front is this far ahead (nose to tail) to begin with, m. */
const PAIR_GAP = [2, 25] as const;
/** On its bumper this long (mid-block) before the brake-check or the chase, s. */
const TAILGATE = [2.5, 4] as const;
/** The brake-check only this far short of the junction ahead (mid-block), m. */
const BRAKE_ROOM = 18;
/** Never got going (turned off, wedged): called off after this long, s. */
const TAILGATE_GIVE_UP = 14;
/** Honks while tailgating and chasing, every this long, s. */
const HONK_EVERY = [0.7, 1.4] as const;
/** Stopped this long before the drivers get out, s. */
const GET_OUT = 0.9;
/** Words this long (no fists), s; fists after this long into it. */
const ARGUE = [9, 15] as const;
const BLOWS = [3, 6] as const;
/** Share of rows a patrol comes to (more with fists), and when it's called, s in. */
const PATROL_SHARE = 0.4;
const PATROL_SHARE_BLOWS = 0.8;
const PATROL_AFTER = 3;
/** The officer has a word this long, s. */
const WORD = 4;
/** Walking back to the car: given up (in where they are) after this long, s. */
const BACK_FOR = 10;
/** Over whatever's happened after this long, s. */
const MAX_AGE = 90;
/** The chaser, flat out after the other car. */
const CHASE_CRUISE = 18;
const CHASE_TOP = 26;
/** Never rams (0.5 and up would). */
const CHASE_AGGRESSION = 0.3;
/** The city's own service vehicles: theirs to drive, not to row in. */
const SERVICE: ReadonlySet<string> = new Set(['ambulance', 'firetruck', 'tow_truck', 'garbage_truck', 'ice_cream_van', 'bus']);

export interface Rage {
  /** `a` the one in a temper, behind; `b` the one in front. */
  a: Vehicle;
  b: Vehicle;
  /** Their traits (kept for when they drive off). */
  ta: DriverTrait;
  tb: DriverTrait;
  outcome: RageOutcome;
  phase: Phase;
  timer: number;
  age: number;
  /** How long it tailgates before the brake-check or the chase; when it comes to blows; how long the words go on. */
  tail: number;
  blows: number;
  argue: number;
  honkIn: number;
  /** The drivers (a's, b's) once out; null once gone (in the car, knocked out, walked off). */
  drivers: [CrowdPed | null, CrowdPed | null];
  /** Where each gets back in. */
  doors: [{ x: number; z: number }, { x: number; z: number }];
  /** Where they argue (beside where the cars meet, the drivers' side). */
  x: number;
  z: number;
  police: ServiceRun | null;
  called: boolean;
  officer: CrowdPed | null;
  pursuit: PursuitDriver | null;
  chaseFor: number;
  readonly block: LaneBlock;
}

export class RoadRage implements Scene {
  /** Runs on Low Key too. */
  readonly island = true;
  /** Its people-scene id (the TEST menu's force()). */
  readonly kind = 'roadRage';
  readonly list: Rage[] = [];
  /** How each ended (tests, __ub). */
  readonly ended = { argued: 0, fought: 0, chased: 0, called: 0 };
  private scan = 0;
  private readonly wp = { x: 0, z: 0 };
  private readonly target: PursuitTarget = { x: 0, z: 0, vx: 0, vz: 0, heading: 0, inCar: true, seen: true, known: true };

  constructor(private readonly life: SceneCtx) {
    life.clock.define('roadRage', { every: [120, 220], cap: 1, first: 60, range: RANGE[1], hold: BUSY, pace: WANTED_PACE });
  }

  get running(): number {
    return this.list.length;
  }

  step(dt: number): void {
    const life = this.life;
    if ((this.scan -= dt) <= 0) {
      this.scan = 1;
      if (life.due('roadRage', this.list.length) && !incident(life)) {
        if (this.begin()) life.clock.start('roadRage', life.now);
        else life.clock.defer('roadRage', life.now, 5);
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (this.stepOne(this.list[i], dt)) continue;
      this.drop(this.list[i], false);
      this.list.splice(i, 1);
    }
  }

  reset(): void {
    for (const r of this.list) this.drop(r, true);
    this.list.length = 0;
  }

  /** Debug (TEST menu): one now between two cars near the player, whatever holds it off. */
  force(): boolean {
    if (this.list.length > 0) return false;
    return this.begin();
  }

  describe(out: LabelSink): void {
    for (const r of this.list) {
      switch (r.phase) {
        case 'tailgate':
          out.car(r.a, 'ROAD RAGE (tailgating)', 'traffic');
          out.car(r.b, 'TAILGATED', 'traffic');
          break;
        case 'brake':
          out.car(r.a, 'ROAD RAGE', 'traffic');
          out.car(r.b, 'BRAKE-CHECKING', 'traffic');
          break;
        case 'chase':
          out.car(r.a, 'ROAD RAGE (chasing)', 'traffic');
          out.car(r.b, 'FLEEING ROAD RAGE', 'traffic');
          break;
        default: {
          const how = r.phase === 'fight' ? 'DRIVER (fighting)' : r.phase === 'back' ? 'DRIVER (back to the car)' : r.phase === 'sorted' ? 'DRIVER (told off)' : 'DRIVER (road rage)';
          for (const p of r.drivers) if (p) out.ped(p, how, 'people');
          out.car(r.a, 'ROAD RAGE (stopped)', 'traffic');
          out.car(r.b, 'ROAD RAGE (stopped)', 'traffic');
        }
      }
      if (r.officer) out.ped(r.officer, 'COP (road rage)', 'police');
      if (r.police) out.car(r.police.v, 'POLICE (road rage)', 'police');
    }
  }

  /** The tailgater (or the chase), then the row between the cars. */
  subject(out: Subject): boolean {
    for (const r of this.list) {
      const s = r.a.sim;
      if (r.phase === 'tailgate' || r.phase === 'brake' || r.phase === 'chase') return watch(out, s.x, s.z, s.vx, s.vz);
      return watch(out, r.x, r.z);
    }
    return false;
  }

  /** Is `v` one of a row's cars, with its hazards on (stopped, the drivers out)? */
  hazards(v: Vehicle): boolean {
    for (const r of this.list) if ((r.a === v || r.b === v) && r.phase !== 'tailgate' && r.phase !== 'brake' && r.phase !== 'chase') return true;
    return false;
  }

  /** Start one now if two cars near the player will do: false if none. */
  private begin(): boolean {
    const life = this.life;
    const pair = this.findPair();
    if (!pair) return false;
    const [a, b] = pair;
    const rand = life.d.rand;
    a.scene = this.rager;
    b.scene = this.front;
    const ta = a.ai!.trait;
    this.list.push({
      a,
      b,
      ta,
      tb: b.ai!.trait,
      outcome: rageOutcome(ta, rand()),
      phase: 'tailgate',
      timer: 0,
      age: 0,
      tail: TAILGATE[0] + rand() * (TAILGATE[1] - TAILGATE[0]),
      blows: BLOWS[0] + rand() * (BLOWS[1] - BLOWS[0]),
      argue: ARGUE[0] + rand() * (ARGUE[1] - ARGUE[0]),
      honkIn: 0,
      drivers: [null, null],
      doors: [
        { x: 0, z: 0 },
        { x: 0, z: 0 },
      ],
      x: 0,
      z: 0,
      police: null,
      called: false,
      officer: null,
      pursuit: null,
      chaseFor: CHASE_FOR[0] + rand() * (CHASE_FOR[1] - CHASE_FOR[0]),
      block: new LaneBlock(life),
    });
    life.emit('roadRage', a.sim.x, a.sim.z);
    return true;
  }

  /** The best pair: a driver in a temper (on screen if any) with calm traffic just ahead of it in its lane. */
  private findPair(): [Vehicle, Vehicle] | null {
    const life = this.life;
    const vs = life.d.vehicles;
    let best: [Vehicle, Vehicle] | null = null;
    let bestScore = 0;
    for (const a of vs) {
      if (!this.free(a) || forwardSpeed(a.sim) < 3) continue;
      const d = life.distance(a.sim.x, a.sim.z);
      if (d < RANGE[0] || d > RANGE[1] || !life.onRoute(a.sim.x, a.sim.z)) continue;
      const score = rageScore(a.ai!.trait, life.inView(a.sim.x, a.sim.z, 8), life.d.rand());
      if (score <= bestScore) continue;
      for (const b of vs) {
        if (b === a || !this.free(b) || forwardSpeed(b.sim) < 2) continue;
        const gap = laneGapAhead(a.sim, b.sim, PAIR_GAP[1]);
        if (gap < PAIR_GAP[0]) continue;
        const ai = b.ai!;
        if (ai.ix !== a.ai!.ix || ai.iz !== a.ai!.iz || ai.dir !== a.ai!.dir) continue;
        best = [a, b];
        bestScore = score;
        break;
      }
    }
    return best;
  }

  /** Ordinary calm traffic nobody else has a use for. */
  private free(v: Vehicle): boolean {
    const life = this.life;
    const ai = v.ai;
    return (
      ai !== null &&
      ai.mood === 'calm' &&
      ai.phase === 'approach' &&
      !ai.urgent &&
      !v.scene &&
      !v.police &&
      !isPoliceArchetype(v.archetype) &&
      !v.pursuit &&
      !v.ambient &&
      !v.emergency &&
      !v.parked &&
      !isBike(v.archetype) &&
      !SERVICE.has(v.archetype) &&
      !v.damage.burning &&
      v !== life.d.player.driving &&
      !life.keeps(v)
    );
  }

  // --- Driving --------------------------------------------------------------------------

  /** The one in a temper: on the other's bumper (its turns), stopping when it does; chasing it once it runs. */
  readonly rager: SceneDriver = {
    drive: (v: Vehicle, obstacles: Obstacle[], dt: number): VehicleControls | null => {
      const r = this.of(v);
      if (!r || !v.ai) return null;
      const life = this.life;
      if (r.phase === 'chase' && r.pursuit) {
        const t = this.target;
        const s = r.b.sim;
        t.x = s.x;
        t.z = s.z;
        t.vx = s.vx;
        t.vz = s.vz;
        t.heading = s.heading;
        return drivePursuit(r.pursuit, v.sim, t, obstacles, life.d.rand, dt);
      }
      if (r.phase !== 'tailgate' && r.phase !== 'brake') return holdStill(v.sim);
      // Its turns are the other's: it follows it through the junction.
      const ai = v.ai;
      const bi = r.b.ai;
      if (bi && ai.ix === bi.ix && ai.iz === bi.iz && ai.dir === bi.dir) ai.next = bi.next;
      const out = driveAi(ai, v.sim, obstacles, life.d.rand, dt, life.d.signals);
      const gap = laneGapAhead(v.sim, r.b.sim, 40, 2.5);
      const vF = forwardSpeed(v.sim);
      // Lost it round a corner: steer the lanes at the speed traffic would (driveAi's), until it's back ahead.
      if (gap < 0) return out;
      const want = tailWant(gap, Math.max(0, forwardSpeed(r.b.sim)));
      let throttle = Math.max(-1, Math.min(1, (want - vF) * 0.5));
      if (vF < 0.6 && throttle < 0) throttle = 0;
      out.throttle = throttle;
      return out;
    },
  };

  /** The one in front: drives on as traffic (plainly), then brake-checks, then stays put. */
  readonly front: SceneDriver = {
    drive: (v: Vehicle, obstacles: Obstacle[], dt: number): VehicleControls | null => {
      const r = this.of(v);
      if (!r || !v.ai) return null;
      if (r.phase === 'tailgate') return driveAi(v.ai, v.sim, obstacles, this.life.d.rand, dt, this.life.d.signals);
      if (r.phase === 'chase') return null;
      const c = holdStill(v.sim);
      // The brake-check: hard, but not so hard the one on its bumper can't stop.
      if (r.phase === 'brake' && forwardSpeed(v.sim) > 0.25) c.throttle = -0.3;
      return c;
    },
  };

  private of(v: Vehicle): Rage | null {
    for (const r of this.list) if (r.a === v || r.b === v) return r;
    return null;
  }

  // --- Playing out --------------------------------------------------------------------

  /** One row's step; false when it's over (then dropped). */
  private stepOne(r: Rage, dt: number): boolean {
    const life = this.life;
    r.timer += dt;
    r.age += dt;
    if (r.age > MAX_AGE || life.distance(r.a.sim.x, r.a.sim.z) > SCENE_DROP) {
      // A chase that ran off out of range is over all the same.
      if (r.phase === 'chase') this.ended.chased++;
      return false;
    }
    switch (r.phase) {
      case 'tailgate':
        return this.tailgate(r, dt);
      case 'brake':
        if (this.taken(r.a) || this.taken(r.b)) return false;
        this.honk(r, dt);
        if (stopped(r.a.sim, 0.5) && stopped(r.b.sim, 0.5)) this.phase(r, 'stopped');
        else if (r.timer > 6) return false;
        return true;
      case 'chase':
        return this.chase(r, dt);
      case 'stopped':
        if (this.taken(r.a) || this.taken(r.b)) return false;
        if (r.timer > GET_OUT) this.getOut(r);
        return true;
      default:
        return this.row(r, dt);
    }
  }

  /** Taken from the scene: the player in it, rammed into a temper of the player's own (heat), wrecked or burning. */
  private taken(v: Vehicle): boolean {
    return this.life.lost(v) || v.pursuit != null || v.ai!.mood === 'panic';
  }

  /** On the bumper, honking; mid-block after a while, the brake-check (or the chase). */
  private tailgate(r: Rage, dt: number): boolean {
    if (this.taken(r.a) || this.taken(r.b) || r.timer > TAILGATE_GIVE_UP) return false;
    this.honk(r, dt);
    if (r.timer < r.tail) return true;
    const b = r.b.ai!;
    const e = entryPoint(b.ix, b.iz, b.dir, this.wp);
    const room = len2(e.x - r.b.sim.x, e.z - r.b.sim.z);
    const close = laneGapAhead(r.a.sim, r.b.sim, 12, 2.5) >= 0;
    if (r.outcome === 'chase') {
      if (!close) return true;
      // Off it goes in a panic, the other after it.
      scareDriver(b, r.chaseFor + 6);
      r.b.scene = null;
      r.a.ai!.mood = 'rage';
      r.pursuit = createPursuit(r.a.ai!, CHASE_AGGRESSION, CHASE_CRUISE, CHASE_TOP, false);
      r.pursuit.mode = 'chase';
      this.phase(r, 'chase');
      return true;
    }
    if (close && b.phase === 'approach' && room > BRAKE_ROOM) this.phase(r, 'brake');
    return true;
  }

  /** After it, honking; given up once out of time or left behind. */
  private chase(r: Rage, dt: number): boolean {
    const life = this.life;
    if (life.lost(r.a) || r.a.pursuit != null) return false;
    this.honk(r, dt);
    const gap = life.lost(r.b) ? Infinity : len2(r.a.sim.x - r.b.sim.x, r.a.sim.z - r.b.sim.z);
    if (!chaseOver(r.timer, r.chaseFor, gap)) return true;
    this.ended.chased++;
    return false;
  }

  /** Both stopped: hazards on, the drivers out between the cars. */
  private getOut(r: Rage): void {
    const life = this.life;
    const a = r.a.sim;
    const b = r.b.sim;
    // Beside where the cars meet, on the drivers' side (left of travel).
    const fx = Math.sin(b.heading);
    const fz = Math.cos(b.heading);
    r.x = (a.x + b.x) / 2 + fz * 2.5;
    r.z = (a.z + b.z) / 2 - fx * 2.5;
    for (let k = 0; k < 2; k++) {
      const v = k === 0 ? r.a : r.b;
      v.ai = null;
      const door = life.doorOf(v.sim);
      r.doors[k].x = door.x;
      r.doors[k].z = door.z;
      const p = life.addPed(door.x, door.z, v.sim.heading);
      p.agent.street = true;
      r.drivers[k] = p;
    }
    r.block.set(r.a, r.b);
    this.phase(r, 'argue');
  }

  /** The row by the cars, the patrol, the walk back, and off. */
  private row(r: Rage, dt: number): boolean {
    const life = this.life;
    r.block.step(dt);
    // The player drove off in one: its driver's left standing (and the other carries on).
    for (let k = 0; k < 2; k++) {
      const v = k === 0 ? r.a : r.b;
      if (v === life.d.player.driving && v.scene) {
        v.scene = null;
        const p = r.drivers[k];
        if (p) handBack(life, p);
        r.drivers[k] = null;
      }
      const p = r.drivers[k];
      if (p && !this.standing(p)) {
        // Knocked out (by the other, or the player): theirs to lie there for the ambulance; the car's left for a tow.
        handBack(life, p);
        r.drivers[k] = null;
        if (v !== life.d.player.driving && !v.ai) v.towable = true;
      }
    }
    if (!r.called && r.phase !== 'back' && r.timer > PATROL_AFTER) {
      r.called = true;
      if (life.d.rand() < (r.outcome === 'blows' ? PATROL_SHARE_BLOWS : PATROL_SHARE)) {
        r.police = ServiceRun.call(life, PATROL_CALL, r.x, r.z);
        if (r.police) this.ended.called++;
      }
    }
    let onSite = false;
    if (r.police) {
      const p = r.police.step(dt);
      if (p === 'failed' || p === 'done') r.police = null;
      else onSite = p === 'onSite';
    }
    const [p, q] = r.drivers;
    switch (r.phase) {
      case 'argue':
        if (!p || !q) {
          this.phase(r, 'back');
          break;
        }
        this.faceOff(r, p, q);
        if (r.outcome === 'blows' && r.timer > r.blows && !onSite) {
          life.setOn(p, q, false, 12);
          life.setOn(q, p, false, 12);
          life.emit('fight', r.x, r.z);
          this.phase(r, 'fight');
        } else if (r.timer > r.argue && !r.police) this.phase(r, 'back');
        if (onSite) this.officerIn(r);
        break;
      case 'fight':
        if (!p || !q || (life.opponentOf(p) === null && life.opponentOf(q) === null)) this.calmDown(r);
        else if (onSite) this.officerIn(r);
        break;
      case 'sorted': {
        const o = r.officer;
        if (o && this.standing(o)) life.lookAt(o, r.x, r.z);
        if (r.timer > WORD) this.phase(r, 'back');
        break;
      }
      case 'back':
        return this.back(r);
    }
    return true;
  }

  /** Face to face between the cars, a step in now and then. */
  private faceOff(r: Rage, p: CrowdPed, q: CrowdPed): void {
    const life = this.life;
    const fx = Math.sin(r.b.sim.heading) * 0.9;
    const fz = Math.cos(r.b.sim.heading) * 0.9;
    const beat = Math.floor(r.timer / 1.1) % 4;
    life.walkTo(p, r.x - fx * (beat === 1 ? 0.4 : 1), r.z - fz * (beat === 1 ? 0.4 : 1));
    life.walkTo(q, r.x + fx * (beat === 3 ? 0.4 : 1), r.z + fz * (beat === 3 ? 0.4 : 1));
    life.lookAt(p, q.agent.s.x, q.agent.s.z);
    life.lookAt(q, p.agent.s.x, p.agent.s.z);
  }

  /** The officer walks over and breaks it up. */
  private officerIn(r: Rage): void {
    const life = this.life;
    const run = r.police!;
    if (!r.officer) {
      const door = life.doorOf(run.v.sim);
      r.officer = life.addPed(door.x, door.z, run.v.sim.heading, COP_OUTFIT, 'cop');
      r.officer.agent.role = 'cop';
    }
    const o = r.officer;
    if (!this.standing(o)) return;
    life.walkTo(o, r.x, r.z);
    life.lookAt(o, r.x, r.z);
    if (len2(o.agent.s.x - r.x, o.agent.s.z - r.z) < 2.6) this.calmDown(r);
  }

  /** Fists down: they stand and face the officer (if there is one) for a word, else back to their cars. */
  private calmDown(r: Rage): void {
    const life = this.life;
    for (const p of r.drivers) {
      if (!p || !life.present(p)) continue;
      life.unfight(p);
      if (p.agent.mode === 'fight' || p.agent.mode === 'shoot') p.agent.mode = 'arrest';
      if (p.agent.mode !== 'down') life.walkTo(p, p.agent.s.x, p.agent.s.z);
      if (r.officer) life.lookAt(p, r.officer.agent.s.x, r.officer.agent.s.z);
    }
    if (r.outcome === 'blows') this.ended.fought++;
    this.phase(r, r.officer ? 'sorted' : 'back');
  }

  /** Back to the cars, in, and off as traffic; the officer too. Over once nobody's left walking. */
  private back(r: Rage): boolean {
    const life = this.life;
    let busy = false;
    for (let k = 0; k < 2; k++) {
      const p = r.drivers[k];
      if (!p) continue;
      const v = k === 0 ? r.a : r.b;
      const door = r.doors[k];
      life.unfight(p);
      life.walkTo(p, door.x, door.z);
      if (len2(p.agent.s.x - door.x, p.agent.s.z - door.z) > 1.4 && r.timer < BACK_FOR) {
        busy = true;
        continue;
      }
      r.drivers[k] = null;
      if (v === life.d.player.driving || v.damage.wrecked || v.damage.burning || !v.mesh.root.visible) {
        handBack(life, p);
        continue;
      }
      life.removePed(p);
      this.driveOff(v, k === 0 ? r.ta : r.tb);
    }
    const o = r.officer;
    if (o && life.present(o) && r.police) {
      const door = life.doorOf(r.police.v.sim);
      life.walkTo(o, door.x, door.z);
      if (len2(o.agent.s.x - door.x, o.agent.s.z - door.z) > 1.6 && r.timer < BACK_FOR) busy = true;
      else {
        life.removePed(o);
        r.officer = null;
        r.police.leave();
        r.police = null;
      }
    }
    if (busy) return true;
    if (r.outcome !== 'blows') this.ended.argued++;
    return false;
  }

  /** Back in and away: a driver again (the same one), routed from where it stands. */
  private driveOff(v: Vehicle, trait: DriverTrait): void {
    v.ai = driverFor(v.sim, this.life.d.rand);
    v.ai.trait = trait;
    v.towable = false;
    v.scene = null;
  }

  private honk(r: Rage, dt: number): void {
    if ((r.honkIn -= dt) > 0) return;
    const life = this.life;
    r.honkIn = HONK_EVERY[0] + life.d.rand() * (HONK_EVERY[1] - HONK_EVERY[0]);
    life.d.bus.emit({ type: 'horn', x: r.a.sim.x, z: r.a.sim.z, duration: 0.3 + life.d.rand() * 0.5 });
  }

  private phase(r: Rage, phase: Phase): void {
    r.phase = phase;
    r.timer = 0;
  }

  private standing(p: CrowdPed): boolean {
    return this.life.present(p) && !(p.agent.mode === 'down' && p.agent.ko);
  }

  /** Hand everything back (`now`: a fresh run, people off the street at once). */
  private drop(r: Rage, now: boolean): void {
    const life = this.life;
    r.block.clear();
    for (let k = 0; k < 2; k++) {
      const v = k === 0 ? r.a : r.b;
      const p = r.drivers[k];
      r.drivers[k] = null;
      if (p && life.present(p)) {
        if (now) life.removePed(p);
        else if (v.ai === null && v !== life.d.player.driving && this.standing(p) && !v.damage.wrecked && v.mesh.root.visible) {
          // Still out when it ended (old age, far off): back in it.
          life.removePed(p);
          this.driveOff(v, k === 0 ? r.ta : r.tb);
          continue;
        } else handBack(life, p);
      }
      if (v.scene === this.rager || v.scene === this.front) {
        // A temper of the player's own (heat's road rage, a panic): leave it be; else back to plain traffic.
        if (v.pursuit || v.ai?.mood === 'panic') v.scene = null;
        else life.release(v);
      }
    }
    if (r.officer && life.present(r.officer)) life.removePed(r.officer);
    r.officer = null;
    r.police?.end();
    r.police = null;
    r.pursuit = null;
  }
}
