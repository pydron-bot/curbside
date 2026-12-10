/**
 * Dog walkers and the runaway dog (rules in systems/dogWalks.ts). Some
 * passers-by walk a dog on a lead: borrowed out of view 25–90 m off, more
 * in the suburbs and by the parks, mornings and evenings (walkersWanted),
 * the dog trotting at heel in the stray dogs' pack (systems/dogs.ts, the
 * 'led' mode: drawn by render/atmosphereLook.ts, knocked over by cars as
 * the strays are) and the lead a thin line in the props' `things` family
 * (render/cityEventsLook.ts). Up to WALK_MAX, the strays making room so
 * there are never more than DOGS_TOTAL dogs about.
 *
 * Now and then (one at a time, on screen) a dog slips its lead (`dogLoose`;
 * gunfire close by does it too): it bolts for 15–30 s in legs, across the
 * road and all (traffic brakes for it: obstacles()), its owner running
 * after it calling, then stops to sniff about. Walk up to it on foot
 * (within CATCH) and it follows you (`dogCaught`); bring it to its owner
 * (or let them reach you) and they cheer: GOOD BOY, DOG_REWARD cash through
 * deps.reward (`dogHome`). The owner catching it first, or giving up after
 * RUNAWAY_MAX (it's a stray now), ends it too. Run it over and it yelps
 * and gets up as the strays do.
 */
import { BUSY } from '../../systems/cityScenes';
import { blockAt, resumeWalking } from '../../systems/crowd';
import type { Dog } from '../../systems/dogs';
import {
  BOLT_CLOCK,
  BOLT_RING,
  BOLT_SPEED,
  BOLT_TIME,
  DOGS_TOTAL,
  DOG_REWARD,
  FOLLOW_SPEED,
  LOOSE_WANDER,
  WALK_CLOCK,
  WALK_DROP,
  WALK_RING,
  boltLeg,
  heelSpeed,
  heelSpot,
  stepRunaway,
  walkersWanted,
  type RunawayState,
} from '../../systems/dogWalks';
import { BLOCKS_PER_SIDE } from '../../world/city';
import { districtAt } from '../../world/districts';
import { DOG_COATS } from './strayDogs';
import type { CrowdPed } from '../population';
import { watch, type Scene, type SceneCtx, type Subject } from '../cityLife';
import { secs, type LabelSink } from '../debugLabels';
import { ambientRoom, handBack } from './people';
import { len2 } from '../../core/len';

/** A map's parks (world/cityLots.ts nearGround) in place of the grid's park blocks: is (x, z) by one? */
let parkNear: ((x: number, z: number) => boolean) | null = null;
export function useParkNear(near: ((x: number, z: number) => boolean) | null): void {
  parkNear = near;
}

/** How often the walkers are topped up, s. */
const MAINTAIN_EVERY = 2;
/** The owner calls after a runaway this often, s; it barks this often while it bolts. */
const CALL_EVERY = 1.3;
const BARK_EVERY = 1.6;
/** Loose, it trots to a new spot to sniff this often, s, at this pace, m/s. */
const WANDER_EVERY = [3, 6] as const;
const WANDER_PACE = 1.4;
/** Following the player, it keeps this far behind them, m. */
const FOLLOW_GAP = 1.2;

export interface Walker {
  owner: CrowdPed;
  dog: Dog;
  /** Which side of them it trots (+1 right, -1 left). */
  side: number;
}

export interface Runaway extends RunawayState {
  w: Walker;
  /** The leg it's bolting along (end point and way). */
  readonly leg: { x: number; z: number; ux: number; uz: number };
  callIn: number;
  barkIn: number;
  wanderIn: number;
  /** It's been told it's caught (the player has it). */
  caught: boolean;
}

export class DogWalkers implements Scene {
  /** Runs on Low Key too. */
  readonly island = true;
  readonly kind = 'dogWalk';
  readonly walkers: Walker[] = [];
  runaway: Runaway | null = null;
  /** Counts (tests, __ub): slipped, brought back by the player, by the owner, lost. */
  readonly counts = { slipped: 0, returned: 0, owner: 0, lost: 0 };
  private maintainIn = 1;
  private scan = 0;
  private readonly heel = { x: 0, z: 0 };
  /** Per block (bx * BLOCKS_PER_SIDE + bz): a park (more walkers by it). */
  private parks = new Uint8Array(0);

  constructor(private readonly life: SceneCtx) {
    life.clock.define('dogWalk', { ...WALK_CLOCK });
    life.clock.define('dogBolt', { ...BOLT_CLOCK, hold: BUSY });
    this.place();
  }

  /** Its places on the city. */
  private place(): void {
    this.parks = new Uint8Array(BLOCKS_PER_SIDE * BLOCKS_PER_SIDE);
    for (const b of this.life.d.city.blocks) if (b.kind === 'park') this.parks[b.bx * BLOCKS_PER_SIDE + b.bz] = 1;
  }

  get running(): number {
    return this.walkers.length;
  }

  step(dt: number): void {
    const life = this.life;
    if ((this.maintainIn -= dt) <= 0) {
      this.maintainIn = MAINTAIN_EVERY;
      this.maintain();
    }
    if ((this.scan -= dt) <= 0) {
      this.scan = 1;
      if (!this.runaway && life.live && life.due('dogBolt', 0)) this.lookToBolt();
    }
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i];
      if (!this.stepWalker(w, dt)) this.walkers.splice(i, 1);
    }
  }

  reset(): void {
    this.runaway = null;
    for (const w of this.walkers) this.drop(w, true);
    this.walkers.length = 0;
  }

  /** The title's show is done with the runaway (out of sight): its owner walks on, the dog off the street with them (the other walkers carry on). */
  callOff(): void {
    const r = this.runaway;
    if (!r) return;
    this.drop(r.w, true);
    const i = this.walkers.indexOf(r.w);
    if (i >= 0) this.walkers.splice(i, 1);
  }

  /** Traffic sees a dog loose in the road (main.ts adds these to the drivers' obstacles). */
  obstacles(add: (x: number, z: number, halfWidth: number) => void): void {
    const r = this.runaway;
    if (r && r.phase !== 'follow') add(r.w.dog.x, r.w.dog.z, 0.4);
  }

  describe(out: LabelSink): void {
    const r = this.runaway;
    for (const w of this.walkers) {
      if (r && r.w === w) {
        const d = w.dog;
        if (out.wants(d.x, d.z)) {
          const what = d.mode === 'down' ? 'DOG (knocked over)' : r.phase === 'bolt' ? 'DOG (bolting)' : r.phase === 'follow' ? 'DOG (following you)' : `DOG (loose ${secs(r.age)})`;
          out.spot(d, what, 'people');
        }
        out.ped(w.owner, 'OWNER (calling)', 'people');
        continue;
      }
      out.spot(w.dog, 'DOG (on lead)', 'people');
      out.ped(w.owner, 'DOG WALKER', 'people');
    }
  }

  /** The runaway dog. */
  subject(out: Subject): boolean {
    const r = this.runaway;
    if (!r) return false;
    const d = r.w.dog;
    return watch(out, d.x, d.z, Math.sin(d.heading) * d.speed, Math.cos(d.heading) * d.speed);
  }

  /** Debug (TEST menu): the nearest passer-by within 40 m takes a dog for a walk, the dog put down beside them. */
  force(): boolean {
    return this.recruit(0, 40, true) !== null;
  }

  /** Debug (TEST menu) and the title's show: a dog near the player slips its lead now (a walker found for one if need be). */
  bolt(): boolean {
    if (this.runaway) return false;
    const at = this.life.d.focus();
    let best: Walker | null = null;
    let bestD = 50;
    for (const w of this.walkers) {
      const d = len2(w.dog.x - at.x, w.dog.z - at.z);
      if (d < bestD && w.owner.agent.mode === 'walk' && !this.life.inSight(w.dog.x, w.dog.z)) {
        bestD = d;
        best = w;
      }
    }
    best ??= this.recruit(0, 40, true);
    if (!best) return false;
    this.slip(best);
    this.life.clock.start('dogBolt', this.life.now);
    return true;
  }

  // --- Internals ---

  /** Top up the walkers round the player (by the area, the hour, a park close by). */
  private maintain(): void {
    const life = this.life;
    if (!life.lively('dogWalk')) return;
    const at = life.d.focus();
    const hour = life.d.hour?.() ?? life.d.mood?.hour ?? 13;
    const want = walkersWanted(districtAt(at.x, at.z), hour, this.byPark(at.x, at.z));
    if (this.walkers.length >= want || this.life.dogs.pack.dogs.length >= DOGS_TOTAL) return;
    if (!life.due('dogWalk', this.walkers.length) || !ambientRoom(life, 1)) return;
    if (this.recruit(WALK_RING[0], WALK_RING[1], false)) life.clock.start('dogWalk', life.now);
    else life.clock.defer('dogWalk', life.now, 3);
  }

  /** Is (x, z) beside a park block (or in one)? */
  private byPark(x: number, z: number): boolean {
    if (parkNear) return parkNear(x, z);
    const { bx, bz } = blockAt(x, z);
    return this.parks[bx * BLOCKS_PER_SIDE + bz] === 1;
  }

  /** A passer-by `lo`–`hi` m off (out of view unless `seen`) takes a dog out. */
  private recruit(lo: number, hi: number, seen: boolean): Walker | null {
    const life = this.life;
    const pack = life.dogs.pack;
    if (pack.dogs.length >= DOGS_TOTAL || !ambientRoom(life, 1)) return null;
    const at = life.d.focus();
    let pick: CrowdPed | null = null;
    let pickD = Infinity;
    for (const c of life.d.population.crowd) {
      const a = c.agent;
      if (!a.street || a.scene || a.role !== 'civilian' || a.mode !== 'walk' || a.temper !== 'calm' || a.injured || a.burning > 0) continue;
      const d = len2(a.s.x - at.x, a.s.z - at.z);
      if (d < lo || d > hi || (!seen && life.inView(a.s.x, a.s.z, 4)) || life.inSight(a.s.x, a.s.z, 10)) continue;
      // Forced: the nearest; else the first that fits.
      if (!seen) {
        pick = c;
        break;
      }
      if (d < pickD) {
        pickD = d;
        pick = c;
      }
    }
    if (!pick) return null;
    life.borrow(pick);
    const s = pick.agent.s;
    const side = life.d.rand() < 0.5 ? 1 : -1;
    const h = heelSpot(s.x, s.z, s.heading, side, this.heel);
    const { bx, bz } = blockAt(h.x, h.z);
    const dog = pack.add(h.x, h.z, bx, bz, 0, Math.floor(life.d.rand() * DOG_COATS));
    dog.walked = true;
    dog.mode = 'led';
    dog.heading = s.heading;
    dog.goalX = h.x;
    dog.goalZ = h.z;
    const w: Walker = { owner: pick, dog, side };
    this.walkers.push(w);
    return w;
  }

  /** One walker; false when they're done (handed back). */
  private stepWalker(w: Walker, dt: number): boolean {
    const life = this.life;
    const o = w.owner;
    const a = o.agent;
    const d = w.dog;
    if (!life.dogs.pack.dogs.includes(d) || !d.walked) {
      // The dog's gone (a fresh run cleared the pack): the owner walks on.
      if (this.runaway?.w === w) this.runaway = null;
      this.release(o);
      return false;
    }
    // Knocked out: the street's (the ambulance comes); the dog's let off the lead.
    if (!life.present(o) || !a.scene || (a.mode === 'down' && a.ko)) {
      this.drop(w, false);
      return false;
    }
    const at = life.d.focus();
    if (len2(a.s.x - at.x, a.s.z - at.z) > WALK_DROP && !life.inView(a.s.x, a.s.z, 4) && !life.inView(d.x, d.z, 4)) {
      this.drop(w, true);
      return false;
    }
    const r = this.runaway;
    if (r && r.w === w) return this.stepRunaway(r, dt);
    // Knocked over or bolting from gunfire: lying there, or slipped.
    if (d.mode === 'down') return true;
    if (d.mode === 'flee') {
      if (life.live && a.mode === 'walk') this.slip(w);
      return true;
    }
    d.mode = 'led';
    d.nose = false;
    if (a.mode !== 'walk') {
      // The owner's stopped (scared, down, in a scuffle): the dog stands by.
      d.goalX = d.x;
      d.goalZ = d.z;
      return true;
    }
    const h = heelSpot(a.s.x, a.s.z, a.s.heading, w.side, this.heel);
    d.goalX = h.x;
    d.goalZ = h.z;
    d.goalSpeed = heelSpeed(len2(h.x - d.x, h.z - d.z), len2(a.s.vx, a.s.vz));
    return true;
  }

  /** On screen, one walking near the player: their dog slips its lead. */
  private lookToBolt(): void {
    const life = this.life;
    for (const w of this.walkers) {
      const d = w.dog;
      const dist = life.distance(d.x, d.z);
      if (w.owner.agent.mode !== 'walk' || d.mode !== 'led' || dist < BOLT_RING[0] || dist > BOLT_RING[1]) continue;
      if (!life.inView(d.x, d.z, -2)) continue;
      this.slip(w);
      life.clock.start('dogBolt', life.now);
      return;
    }
    life.clock.defer('dogBolt', life.now, 8);
  }

  /** Off the lead and away, the owner after it. */
  private slip(w: Walker): void {
    const life = this.life;
    if (this.runaway) return;
    const rand = life.d.rand;
    const a = w.owner.agent;
    const r: Runaway = {
      w,
      phase: 'bolt',
      age: 0,
      bolt: BOLT_TIME[0] + rand() * (BOLT_TIME[1] - BOLT_TIME[0]),
      byPlayer: false,
      leg: { x: 0, z: 0, ux: 0, uz: 0 },
      callIn: 0.4,
      barkIn: 0,
      wanderIn: 0,
      caught: false,
    };
    // Off sideways from its owner's way (out across the road, as often as not), then on in legs.
    const h = a.s.heading;
    const side = rand() < 0.65 ? w.side : -w.side;
    boltLeg(w.dog.x, w.dog.z, -Math.cos(h) * side, Math.sin(h) * side, rand(), rand(), r.leg);
    this.runaway = r;
    w.dog.mode = 'led';
    w.dog.nose = false;
    this.counts.slipped++;
    life.emit('dogLoose', w.dog.x, w.dog.z);
  }

  /** The runaway's step; false when the walker's done. */
  private stepRunaway(r: Runaway, dt: number): boolean {
    const life = this.life;
    const w = r.w;
    const d = w.dog;
    const o = w.owner;
    const a = o.agent;
    const p = life.d.player;
    const onFoot = life.d.playing() && p.alive && !p.arrested && !p.driving && !p.down;
    const ownerUp = a.mode !== 'down';
    const sense = this.sense;
    sense.playerToDog = onFoot ? len2(p.ped.x - d.x, p.ped.z - d.z) : Infinity;
    sense.ownerToDog = ownerUp ? len2(a.s.x - d.x, a.s.z - d.z) : Infinity;
    sense.ownerToPlayer = ownerUp && onFoot ? len2(a.s.x - p.ped.x, a.s.z - p.ped.z) : Infinity;
    // Knocked over (run over, say): it's the pack's until it's up.
    const free = d.mode !== 'down' && d.mode !== 'flee';
    const phase = free ? stepRunaway(r, dt, sense) : r.phase;
    if (phase === 'home') {
      this.home(r);
      return true;
    }
    if (phase === 'lost') {
      this.counts.lost++;
      this.runaway = null;
      this.drop(w, false);
      return false;
    }
    if (free) {
      d.mode = 'led';
      if (phase === 'bolt') {
        d.nose = false;
        if (len2(r.leg.x - d.x, r.leg.z - d.z) < 1.5) boltLeg(d.x, d.z, r.leg.ux, r.leg.uz, life.d.rand(), life.d.rand(), r.leg);
        d.goalX = r.leg.x;
        d.goalZ = r.leg.z;
        d.goalSpeed = BOLT_SPEED;
        if ((r.barkIn -= dt) <= 0) {
          r.barkIn = BARK_EVERY;
          life.emit('bark', d.x, d.z);
        }
      } else if (phase === 'loose') {
        if ((r.wanderIn -= dt) <= 0) {
          const rand = life.d.rand;
          r.wanderIn = WANDER_EVERY[0] + rand() * (WANDER_EVERY[1] - WANDER_EVERY[0]);
          const ang = rand() * Math.PI * 2;
          d.goalX = d.x + Math.sin(ang) * LOOSE_WANDER;
          d.goalZ = d.z + Math.cos(ang) * LOOSE_WANDER;
          d.goalSpeed = WANDER_PACE;
        }
        d.nose = d.speed < 0.1;
      } else {
        // Following the player: a step behind them.
        d.nose = false;
        if (!r.caught) {
          r.caught = true;
          life.emit('dogCaught', d.x, d.z);
        }
        const h = p.ped.heading;
        d.goalX = p.ped.x - Math.sin(h) * FOLLOW_GAP;
        d.goalZ = p.ped.z - Math.cos(h) * FOLLOW_GAP;
        d.goalSpeed = Math.min(FOLLOW_SPEED, heelSpeed(len2(d.goalX - d.x, d.goalZ - d.z), len2(p.ped.vx, p.ped.vz)));
      }
    }
    // The owner runs after it (or to the player who has it), calling.
    if (ownerUp && a.mode !== 'fight' && a.mode !== 'shoot') {
      // Flat out while it bolts; then a walk, calling (out of puff: the player's chance to catch it first).
      a.march = phase !== 'bolt';
      if (phase === 'follow') life.walkTo(o, p.ped.x, p.ped.z);
      else life.walkTo(o, d.x, d.z);
      if ((r.callIn -= dt) <= 0) {
        r.callIn = CALL_EVERY;
        o.model.hail(0.8);
      }
    }
    return true;
  }

  private readonly sense = { playerToDog: Infinity, ownerToDog: Infinity, ownerToPlayer: Infinity };

  /** Back on its lead: GOOD BOY if the player brought it; they walk on. */
  private home(r: Runaway): void {
    const life = this.life;
    const w = r.w;
    const d = w.dog;
    this.runaway = null;
    d.mode = 'led';
    d.nose = false;
    if (r.byPlayer) {
      this.counts.returned++;
      life.emit('dogHome', d.x, d.z);
      life.d.reward?.(DOG_REWARD, 'GOOD BOY');
      w.owner.model.cheer(2);
    } else {
      this.counts.owner++;
      w.owner.model.hail(1);
    }
    const a = w.owner.agent;
    if (a.mode === 'arrest') {
      a.march = false;
      resumeWalking(a);
    }
  }

  /**
   * Let a walker go: the owner walks on (or lies there); the dog off the
   * street with them if `gone` (far off, a fresh run), else it's a stray now.
   */
  private drop(w: Walker, gone: boolean): void {
    const life = this.life;
    if (this.runaway?.w === w) this.runaway = null;
    this.release(w.owner);
    const d = w.dog;
    const pack = life.dogs.pack;
    if (!pack.dogs.includes(d)) return;
    if (gone || !life.inView(d.x, d.z, 4)) {
      pack.remove(d);
      return;
    }
    // A stray from here: a moment's bolt, and it finds its own pavement (DogPack.resume).
    d.walked = false;
    d.nose = false;
    d.mode = 'flee';
    d.timer = 0.01;
    d.awayX = Math.sin(d.heading);
    d.awayZ = Math.cos(d.heading);
  }

  private release(o: CrowdPed): void {
    o.agent.march = false;
    handBack(this.life, o);
  }
}
