/**
 * Jaywalkers (rules in systems/passersBy.ts): now and then a passer-by near
 * the player steps off the pavement mid-block and crosses straight over
 * instead of walking to the corner. A beat at the kerb looking for a gap
 * (a chancer doesn't wait), then over at a walk, hurrying when a car comes.
 * Traffic sees them as it sees anyone (main.ts puts every person in the
 * drivers' obstacles: they brake for them in their lane), and a car bearing
 * down honks (`horn`). A near miss (a car flashing past within a metre and
 * a half) or a car stamping on its brakes for them gets a reaction: a slap
 * on the bonnet of the car stopped in front of them (`slap`, a thud: no
 * damage) or a fist shaken after the one that went by (`shout`). On the far
 * side they rejoin that block's loop going the way they were. A car through
 * them is a knock-down like any other (the ambulance comes).
 */
import { CAR_BODY, speed } from '../../entities/vehicle';
import { cornerPoint } from '../../systems/crowd';
import { hardStop, islandCrossing, jaywalkTarget, nearMiss, threatIn, type Crossing } from '../../systems/passersBy';
import { HALF_EXTENT, ROAD_WIDTH, SIDEWALK } from '../../world/city';
import type { CrowdPed, Vehicle } from '../population';
import type { Scene, SceneCtx } from '../cityLife';
import type { LabelSink } from '../debugLabels';
import { ambientRoom } from './people';
import { heading, passer, rejoin, standAt, walkOff } from './passersBy';
import { len2 } from '../../core/len';

/** The walking line is this far in from a road's centreline (as crowd.ts). */
const WALK_INSET = ROAD_WIDTH / 2 + SIDEWALK / 2;
/** Jaywalkers at once, and how far from the player they start, m. */
export const MAX_JAYWALKERS = 2;
const RANGE = [8, 55] as const;
/** Out of view, only this close (they'll walk into it), m. */
const UNSEEN_RANGE = 30;
/** A beat at the kerb, s; a careful one waits up to this long for a gap. */
const KERB = [0.6, 1.4] as const;
const KERB_WAIT = 5;
/** Share who step out whatever's coming. */
const CHANCERS = 0.35;
/** A car this many seconds off: wait (at the kerb), hurry (in the road), honk. */
const GAP_SECONDS = 2.2;
const HURRY_SECONDS = 3;
const HONK_SECONDS = 2.2;
/** Share of drivers who honk at one. */
const HONKS = 0.7;
/** A slap on the bonnet of a car stopped with its middle this close (a step to it first, this long), else a fist shaken, m, s. */
const SLAP_REACH = 6.5;
const SLAP_AT = 0.7;
/** A reaction holds them this long, s. */
const REACT = 1.3;
/** Given up on (stuck, pushed about) after this long, s. */
const TIMEOUT = 25;
/** There: this close to the far walking line, m. */
const ARRIVED = 0.3;

type Phase = 'kerb' | 'cross' | 'react';

interface Jaywalker {
  c: CrowdPed;
  /** The way they were walking along the pavement (unit): they carry on that way on the far side. */
  dirX: number;
  dirZ: number;
  to: Crossing;
  phase: Phase;
  timer: number;
  age: number;
  wait: number;
  chancer: boolean;
  hurry: boolean;
  /** The car coming at them and the fastest it was seen going, m/s. */
  threat: Vehicle | null;
  seen: number;
  honked: boolean;
  reacted: 'none' | 'fist' | 'slap';
  car: Vehicle | null;
  /** The car they leapt clear of (crowd.ts dodge): a fist after it once they land. */
  dodged: Vehicle | null;
  /** Over a median road: on the median now (the far carriageway to go). */
  halfway: boolean;
}

/** Where a jaywalker is making for: the median first if there is one, then the far side. */
function goalX(j: Jaywalker): number {
  return j.to.refuge && !j.halfway ? j.to.mx! : j.to.x;
}
function goalZ(j: Jaywalker): number {
  return j.to.refuge && !j.halfway ? j.to.mz! : j.to.z;
}

/** A beat on the median, s (a careful one waits up to KERB_WAIT for a gap, as at the kerb). */
const MEDIAN = [0.3, 1] as const;

export class Jaywalkers implements Scene {
  /** Runs on Low Key too: over a street mid-block (useCrossings). */
  readonly island = true;
  readonly kind = 'jaywalkers';
  readonly walkers: Jaywalker[] = [];
  private readonly pool: Jaywalker[] = [];
  private scan = 0;
  private readonly nw = { x: 0, z: 0 };
  private readonly se = { x: 0, z: 0 };
  private readonly dir = { x: 0, z: 0 };
  private readonly cross: Crossing = { x: 0, z: 0, nx: 0, nz: 0 };

  constructor(private readonly life: SceneCtx) {
    // Not into the road in a timed race, a quiet mission or the cold open (running one down would be the player's crime).
    life.clock.define('jaywalk', { every: [9, 20], cap: MAX_JAYWALKERS, first: 10, range: RANGE[1], hold: ['activity', 'opening'] });
  }

  get running(): number {
    return this.walkers.length;
  }

  step(dt: number): void {
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const j = this.walkers[i];
      if (this.stepWalker(j, dt)) continue;
      this.walkers.splice(i, 1);
      j.threat = j.car = null;
      this.pool.push(j);
    }
    if ((this.scan -= dt) > 0) return;
    this.scan = 0.5;
    if (this.life.due('jaywalk', this.walkers.length) && ambientRoom(this.life)) this.pick(false);
  }

  reset(): void {
    for (const j of this.walkers) {
      walkOff(this.life, j.c, null);
      j.threat = j.car = null;
      this.pool.push(j);
    }
    this.walkers.length = 0;
  }

  describe(out: LabelSink): void {
    for (const j of this.walkers) {
      const text = j.phase === 'react' ? (j.reacted === 'slap' ? 'JAYWALKER (slap)' : 'JAYWALKER (fist)') : j.hurry && j.phase === 'cross' ? 'JAYWALKING (hurrying)' : 'JAYWALKING';
      out.ped(j.c, text, 'people');
    }
  }

  /** Debug (__ub): the nearest passer-by mid-block steps out (a chancer). */
  force(): boolean {
    return ambientRoom(this.life) && this.pick(true);
  }

  /** Someone near the player (in view, or close) mid-block steps out. */
  private pick(force: boolean): boolean {
    const life = this.life;
    let best: CrowdPed | null = null;
    let bestD = Infinity;
    for (const c of life.d.population.crowd) {
      if (!passer(c)) continue;
      const s = c.agent.s;
      const d = life.distance(s.x, s.z);
      if ((!force && d < RANGE[0]) || d > RANGE[1]) continue;
      // Rather someone seen; out of view only close by.
      const seen = life.inView(s.x, s.z, -2);
      const score = seen ? d : d > UNSEEN_RANGE ? Infinity : d + 100;
      if (score >= bestD || !this.crossing(c)) continue;
      best = c;
      bestD = score;
      if (!force && seen) break;
    }
    if (!best || bestD === Infinity) {
      if (!force) life.clock.defer('jaywalk', life.now, 2);
      return false;
    }
    this.crossing(best);
    this.start(best, force);
    return true;
  }

  /** Where `c` would cross to, into this.cross; false if not mid-block on a road. */
  private crossing(c: CrowdPed): boolean {
    const a = c.agent;
    this.cross.refuge = false;
    // On the island: over a street mid-block, to the sidewalk opposite.
    const island = islandCrossing(a.s.x, a.s.z, this.cross);
    if (island !== null) return island;
    cornerPoint(a.bx, a.bz, 0, this.nw);
    cornerPoint(a.bx, a.bz, 2, this.se);
    if (!jaywalkTarget(a.s.x, a.s.z, this.nw.x, this.nw.z, this.se.x, this.se.z, WALK_INSET, this.cross)) return false;
    const lim = HALF_EXTENT - WALK_INSET;
    return Math.abs(this.cross.x) < lim && Math.abs(this.cross.z) < lim;
  }

  private start(c: CrowdPed, chancer: boolean): void {
    const life = this.life;
    const rand = life.d.rand;
    life.clock.start('jaywalk', life.now);
    heading(c.agent, this.dir);
    const j =
      this.pool.pop() ??
      ({
        c,
        dirX: 0,
        dirZ: 0,
        to: { x: 0, z: 0, nx: 0, nz: 0 },
        phase: 'kerb',
        timer: 0,
        age: 0,
        wait: 0,
        chancer: false,
        hurry: false,
        threat: null,
        seen: 0,
        honked: false,
        reacted: 'none',
        car: null,
        dodged: null,
        halfway: false,
      } satisfies Jaywalker);
    j.c = c;
    j.dirX = this.dir.x;
    j.dirZ = this.dir.z;
    Object.assign(j.to, this.cross);
    j.phase = 'kerb';
    j.timer = 0;
    j.age = 0;
    j.wait = KERB[0] + rand() * (KERB[1] - KERB[0]);
    j.chancer = chancer || rand() < CHANCERS;
    j.hurry = false;
    j.threat = null;
    j.seen = 0;
    j.honked = false;
    j.reacted = 'none';
    j.car = null;
    j.dodged = null;
    j.halfway = false;
    life.borrow(c);
    c.agent.march = true;
    this.walkers.push(j);
  }

  /** One jaywalker's step; false when they're over (or out of it). */
  private stepWalker(j: Jaywalker, dt: number): boolean {
    const life = this.life;
    const c = j.c;
    const a = c.agent;
    const s = a.s;
    j.timer += dt;
    j.age += dt;
    if (!life.present(c) || !a.scene || a.mode === 'down' || a.mode === 'fight' || a.mode === 'shoot') {
      walkOff(life, c, null);
      return false;
    }
    if (j.age > TIMEOUT) {
      rejoin(life, c, j.dirX, j.dirZ);
      return false;
    }
    const soonest = this.threats(j);
    // Leapt clear of a car (crowd.ts dodge; Reactions clears the mark later in the
    // step): let them land, then a fist after it and on over.
    if (a.mode === 'flee') {
      if (a.dodged && !j.dodged && j.reacted === 'none') j.dodged = this.vehicleOf(a.dodged);
      return true;
    }
    if (j.dodged && j.phase === 'cross') {
      this.react(j, j.dodged, 'fist');
      j.dodged = null;
    }
    switch (j.phase) {
      case 'kerb':
        life.walkTo(c, s.x, s.z);
        life.lookAt(c, j.to.x, j.to.z);
        // A gap, or a chancer, or waited long enough.
        if (j.timer < j.wait || (!j.chancer && soonest < GAP_SECONDS && j.timer < KERB_WAIT)) return true;
        j.phase = 'cross';
        j.timer = 0;
        return true;
      case 'react': {
        const car = j.car!.sim;
        if (j.reacted === 'slap' && j.timer < SLAP_AT) {
          // A step to the bonnet of the car that stopped for them...
          const b = (car.body ?? CAR_BODY).reach + 0.45;
          life.walkTo(c, car.x + Math.sin(car.heading) * b, car.z + Math.cos(car.heading) * b);
        } else life.walkTo(c, s.x, s.z);
        life.lookAt(c, car.x, car.z);
        const was = j.timer - dt;
        if (j.reacted === 'slap' && j.timer >= SLAP_AT && was < SLAP_AT) {
          // ...and a flat hand on it.
          c.model.punch(1);
          life.emit('slap', s.x, s.z);
        } else if (j.reacted === 'fist' && j.timer >= 0.45 && was < 0.45) c.model.punch(0);
        if (j.timer < REACT + (j.reacted === 'slap' ? SLAP_AT : 0)) return true;
        j.phase = 'cross';
        j.timer = 0;
        j.hurry = true;
        return true;
      }
      case 'cross': {
        if (soonest < HURRY_SECONDS) j.hurry = true;
        a.march = !j.hurry;
        const gx = goalX(j), gz = goalZ(j);
        if (standAt(life, c, gx, gz) || len2(s.x - gx, s.z - gz) < ARRIVED) {
          if (j.to.refuge && !j.halfway) {
            // On the median: a beat (and a look for a gap) before the far side.
            j.halfway = true;
            j.phase = 'kerb';
            j.timer = 0;
            j.wait = MEDIAN[0] + life.d.rand() * (MEDIAN[1] - MEDIAN[0]);
            j.hurry = false;
            j.threat = null;
            j.honked = false;
            return true;
          }
          rejoin(life, c, j.dirX, j.dirZ);
          return false;
        }
        this.nearMisses(j);
        return true;
      }
    }
  }

  /** The car coming at them soonest (s; Infinity: none), tracked; a honk from it if it's close. */
  private threats(j: Jaywalker): number {
    const life = this.life;
    const s = j.c.agent.s;
    let soonest = Infinity;
    let car: Vehicle | null = null;
    // The road still to cross.
    const span = Math.max(0, (goalX(j) - s.x) * j.to.nx + (goalZ(j) - s.z) * j.to.nz);
    for (const v of life.d.vehicles) {
      if (!v.mesh.root.visible || v.damage.wrecked) continue;
      const t = threatIn(s.x, s.z, v.sim.x, v.sim.z, v.sim.vx, v.sim.vz, (v.sim.body ?? CAR_BODY).halfWidth, j.to.nx, j.to.nz, span);
      if (t < soonest) {
        soonest = t;
        car = v;
      }
    }
    if (car && car !== j.threat) {
      j.threat = car;
      j.seen = 0;
    }
    const v = j.threat;
    if (v) {
      j.seen = Math.max(j.seen, speed(v.sim));
      // Out in the road with a car bearing down: a honk (not from the player's car: that's theirs to do).
      if (j.phase !== 'kerb' && !j.honked && soonest < HONK_SECONDS && v !== life.d.player.driving && v.ai) {
        j.honked = true;
        if (life.d.rand() < HONKS) life.d.bus.emit({ type: 'horn', x: v.sim.x, z: v.sim.z, duration: 0.3 + life.d.rand() * 0.5 });
      }
    }
    return soonest;
  }

  /** A car flashing past them, or one that stamped on its brakes for them: a fist or a slap (once a crossing). */
  private nearMisses(j: Jaywalker): void {
    if (j.reacted !== 'none') return;
    const life = this.life;
    const s = j.c.agent.s;
    const t = j.threat;
    if (t) {
      const d = len2(t.sim.x - s.x, t.sim.z - s.z);
      if (hardStop(j.seen, speed(t.sim), d)) {
        this.react(j, t, d < SLAP_REACH + (t.sim.body ?? CAR_BODY).reach - CAR_BODY.reach ? 'slap' : 'fist');
        return;
      }
    }
    for (const v of life.d.vehicles) {
      if (!v.mesh.root.visible || v.damage.wrecked) continue;
      const b = v.sim.body ?? CAR_BODY;
      if (nearMiss(s.x, s.z, v.sim.x, v.sim.z, v.sim.vx, v.sim.vz, b.reach, b.halfWidth)) {
        this.react(j, v, 'fist');
        return;
      }
    }
  }

  private vehicleOf(sim: Vehicle['sim']): Vehicle | null {
    for (const v of this.life.d.vehicles) if (v.sim === sim) return v;
    return null;
  }

  private react(j: Jaywalker, car: Vehicle, how: 'fist' | 'slap'): void {
    const c = j.c;
    const s = c.agent.s;
    j.reacted = how;
    j.car = car;
    j.phase = 'react';
    j.timer = 0;
    this.life.lookAt(c, car.sim.x, car.sim.z);
    if (how === 'fist') {
      c.model.hail(REACT);
      this.life.emit('shout', s.x, s.z);
    }
  }
}
