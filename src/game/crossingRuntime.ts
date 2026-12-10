/**
 * The crossing, wired to the game (rules in game/crossing.ts,
 * docs/systems/crossing.md). Each frame, on a linked road's last stretch:
 * the mist by how near the end the player is; through it (free roam, alive,
 * on the road) the player is written into the hand-off, the mist closes
 * with LEAVING <here> and the page reloads into the other world. At boot,
 * a waiting hand-off for this world starts play straight away on the far
 * road, ARRIVE_AT in from its end, in the same car (archetype, paint,
 * damage, speed and heading against the road), with the same health,
 * armour, weapons, score, nitro, hour and weather, and the wanted level a
 * star down with units coming in off the bridge behind. The world holds
 * still under the mist until the far map's models are in, then the mist
 * thins as they drive out of it. Mid-job the same mist turns them round
 * instead: they come out of it heading back in.
 */
import { Color, type ColorRepresentation } from 'three';
import { VEHICLE_SPECS, createVehicleState, forwardSpeed, type VehicleArchetype } from '../entities/vehicle';
import type { WeatherCycle } from '../render/fxWeather';
import type { TimeOfDay } from '../render/timeOfDay';
import type { Score } from '../systems/score';
import { WEAPONS, type WeaponKind } from '../systems/weapons';
import type { CrossingMist } from '../ui/crossingMist';
import type { Rect } from '../world/city';
import type { WorldId } from '../world/mapChoice';
import {
  ARRIVE_AT,
  CROSS_AT,
  HANDOFF_VERSION,
  mistAt,
  onRoad,
  pointIn,
  readHandoff,
  starsAfterCrossing,
  storeHandoff,
  takeHandoff,
  turnFromRoad,
  type CrossingRoad,
  type Handoff,
  type HandoffStores,
  type RoadSpot,
} from './crossing';
import type { Heat } from './heat';
import type { Nitro } from './nitro';
import type { Player } from './player';
import type { Population } from './population';
import type { ProgressDirector } from './progressDirector';

/** The mist closes this fast before the reload, s. */
const CLOSE_TIME = 0.35;
/** ...and the card holds this long on it before the page goes, s. */
const LEAVE_AFTER = 0.55;
/** On arrival: the mist holds at least this long, and at most this long waiting for the models, s. */
const HOLD_MIN = 0.6;
const HOLD_MAX = 4;
/** Then thins to the bank's level over this, s. */
const OPEN_TIME = 0.9;
/** Police come in off the bridge (not the station) this long after arriving, s, while the mist hides it or it's off screen. */
const ENTRY_FOR = 24;
/** Where they come in: these far in from the cut, a little in from the centreline (the lane in), m. Tried in turn: traffic coming in can block one. */
const ENTRY_AT = [12, 18, 24, 30] as const;
/** Not on top of the player (stopped on the bridge, or back toward the end): this far off at least, m. */
const ENTRY_CLEAR = 22;
/** The "finish the job" line once per approach, within this of the cut, m. */
const BUSY_NOTICE_AT = 70;

export interface CrossingDeps {
  world: WorldId;
  roads: CrossingRoad[];
  /** A world's name on the cards (THE CITY, LOW KEY). */
  name(w: WorldId): string;
  player: Player;
  population: Population;
  heat: Heat;
  score: Score;
  nitro: Nitro;
  time: TimeOfDay;
  weather: WeatherCycle;
  /** Night 0..1 (the mist's colour). */
  night(): number;
  progress: ProgressDirector;
  mist: CrossingMist;
  /** In a run (not the title, observe or paused). */
  playing(): boolean;
  swimming(): boolean;
  /** The ground in view (police coming in off the bridge stay out of it once the mist's gone). */
  view(): Rect;
  /** The models (props) are in: the arrival's mist can lift. */
  loaded(): boolean;
  /** Start a run (frontDoor.play()). */
  play(): void;
  snapCamera(x: number, z: number): void;
  /** Refill traffic and the crowd round the player now. */
  refill(): void;
  /** Save, then reload into `to` (mapChoice.ts switchWorld). */
  leave(to: WorldId): void;
  notice(text: string): void;
  stores: HandoffStores;
}

const ARCHETYPES = new Set(Object.keys(VEHICLE_SPECS));
const KNOWN = { archetype: (a: string) => ARCHETYPES.has(a), weapon: (w: string) => w in WEAPONS };

/** A hand-off waiting for this world (read once and cleared), or null: boot as usual. */
export function waitingHandoff(world: WorldId, stores: HandoffStores, now = Date.now()): Handoff | null {
  return readHandoff(takeHandoff(stores), world, now, KNOWN);
}

type Phase = 'roam' | 'leaving' | 'holding' | 'opening';

export class Crossing {
  private phase: Phase = 'roam';
  /** Seconds in the phase. */
  private t = 0;
  /** Seconds since the arrival's mist lifted (police off the bridge until ENTRY_FOR). */
  private sinceArrival = Infinity;
  /** Where units come in off the bridge after arriving wanted (empty once that's over), and the one offered next. */
  private entries: Array<{ x: number; z: number; heading: number }> = [];
  private nextEntry = 0;
  private to: WorldId | null = null;
  private level = 0;
  private told = false;
  private frames = 0;
  private readonly at: RoadSpot = { d: 0, lateral: 0, ox: 0, oz: 0 };

  constructor(private readonly d: CrossingDeps) {}

  /** Crossing or arriving right now (the mist's up and the world's held). */
  get busy(): boolean {
    return this.phase !== 'roam';
  }

  /** Per frame, real time. */
  update(dt: number): void {
    const d = this.d;
    this.t += dt;
    if (this.phase === 'leaving') {
      this.level = Math.min(1, this.level + dt / CLOSE_TIME);
      d.mist.set(this.level);
      if (this.t >= LEAVE_AFTER && this.to) {
        const to = this.to;
        this.to = null;
        d.leave(to);
      }
      return;
    }
    if (this.phase === 'holding') {
      this.frames++;
      d.mist.set(1);
      if ((this.t >= HOLD_MIN && this.frames > 3 && d.loaded()) || this.t >= HOLD_MAX) {
        this.phase = 'opening';
        this.t = 0;
        d.progress.frozen = false;
        d.mist.card(null);
        this.sinceArrival = 0;
      }
      return;
    }
    this.sinceArrival += dt;
    this.policeEntry();
    const want = this.bank();
    if (this.phase === 'opening') {
      // Thin from solid down to the bank's level where they are.
      const k = Math.min(1, this.t / OPEN_TIME);
      this.level = 1 + (want - 1) * k * k;
      if (k >= 1) this.phase = 'roam';
    } else this.level = want;
    d.mist.set(this.level);
  }

  /**
   * The mist where the player is (0 off every linked road), and through it
   * the crossing. Not while something's on (a job, a race, a fare): the
   * bridge waits, with a line saying so, and the mist turns them round.
   */
  private bank(): number {
    const d = this.d;
    const p = d.player;
    if (!d.playing() || !p.alive || p.arrested || d.swimming()) return 0;
    const at = p.driving ? p.driving.sim : p.ped;
    for (const road of d.roads) {
      const s = onRoad(road, at.x, at.z, this.at);
      if (!s) continue;
      d.mist.setNight(d.night());
      const free = d.progress.freeRoam && !d.progress.busy;
      if (!free && s.d < BUSY_NOTICE_AT && !this.told) {
        this.told = true;
        d.notice(`THE ${road.bridge ? 'BRIDGE' : 'ROAD'} TO ${d.name(road.to)} CAN WAIT · FINISH THIS FIRST`);
      }
      if (s.d <= CROSS_AT && this.phase === 'roam') {
        if (free) this.cross(road, s);
        else this.turnBack(road, s);
      }
      return mistAt(s.d);
    }
    this.told = false;
    return 0;
  }

  /** Through the mist: hand the player over, close it, and go. */
  private cross(road: CrossingRoad, s: RoadSpot): void {
    const d = this.d;
    const p = d.player;
    const v = p.driving;
    const heading = v ? v.sim.heading : p.ped.heading;
    // An open chain is banked now: its cash crosses, the chain can't.
    d.progress.bankChain();
    const h: Handoff = {
      v: HANDOFF_VERSION,
      at: Date.now(),
      from: d.world,
      to: road.to,
      toName: d.name(road.to),
      fromName: d.name(d.world),
      lateral: s.lateral,
      turn: turnFromRoad(heading, s.ox, s.oz),
      car: v
        ? {
            archetype: v.archetype,
            paint: paintHex(v.paint),
            health: v.damage.health,
            maxHealth: v.damage.maxHealth,
            burning: v.damage.burning,
            speed: forwardSpeed(v.sim),
            ...(v.damage.flat !== undefined ? { flat: v.damage.flat } : {}),
            ...(v.damage.pull !== undefined ? { pull: v.damage.pull } : {}),
          }
        : null,
      footSpeed: Math.hypot(p.ped.vx, p.ped.vz),
      health: p.health,
      armour: p.armour,
      ammo: [...p.arsenal.ammo].filter(([, n]) => n > 0),
      weapon: p.arsenal.current,
      stars: d.heat.wanted.level,
      score: d.score.total,
      nitro: d.nitro.charge,
      hour: d.time.hour,
      weather: d.weather.save(),
      night: d.night(),
    };
    if (!storeHandoff(h, d.stores)) {
      d.notice('THE MIST WON’T LET YOU THROUGH (STORAGE BLOCKED)');
      return;
    }
    this.phase = 'leaving';
    this.t = 0;
    this.to = road.to;
    d.progress.frozen = true;
    d.mist.setNight(d.night());
    d.mist.card(`LEAVING ${d.name(d.world)}`, d.name(road.to));
  }

  /**
   * Busy, through the mist: turned round out of sight, they come out of it
   * ARRIVE_AT in, heading back in at the same speed (a U-turn into the
   * other lane), and the mist thins as on arriving.
   */
  private turnBack(road: CrossingRoad, s: RoadSpot): void {
    const d = this.d;
    const p = d.player;
    const v = p.driving;
    const spot = pointIn(road, ARRIVE_AT, s.lateral);
    const heading = spot.heading + turnFromRoad(v ? v.sim.heading : p.ped.heading, s.ox, s.oz);
    if (v) {
      const speed = Math.abs(forwardSpeed(v.sim));
      Object.assign(v.sim, createVehicleState(spot.x, spot.z, heading));
      v.sim.vx = Math.sin(heading) * speed;
      v.sim.vz = Math.cos(heading) * speed;
      Object.assign(v.prev, v.sim);
      p.ped.x = spot.x;
      p.ped.z = spot.z;
    } else {
      const speed = Math.hypot(p.ped.vx, p.ped.vz);
      Object.assign(p.ped, { x: spot.x, z: spot.z, heading, vx: Math.sin(heading) * speed, vz: Math.cos(heading) * speed });
      Object.assign(p.prev, p.ped);
    }
    this.phase = 'opening';
    this.t = 0;
    d.snapCamera(spot.x, spot.z);
    d.notice('THE MIST TURNS YOU BACK');
  }

  /**
   * Come out on this map's road from `h.from`: play starts at once, on the
   * far road, with everything they brought. False (boot as usual) when this
   * map has no road back to where they came from.
   */
  arrive(h: Handoff): boolean {
    const d = this.d;
    const road = d.roads.find((r) => r.to === h.from);
    if (!road) return false;
    d.progress.opening.waive();
    d.play();
    d.progress.frozen = true;
    this.phase = 'holding';
    this.t = 0;
    this.frames = 0;
    this.entries = ENTRY_AT.map((at) => pointIn(road, at, 2));
    d.mist.setNight(h.night);
    d.mist.set(1);
    // The card index.html put up over the reload, until the mist lifts.
    d.mist.card(`LEAVING ${h.fromName}`, d.name(d.world));
    d.time.set(h.hour);
    d.weather.restore(h.weather);

    const spot = pointIn(road, ARRIVE_AT, h.lateral);
    const heading = spot.heading + h.turn;
    const p = d.player;
    if (h.car) {
      const v = d.population.takeVehicle(h.car.archetype as VehicleArchetype, h.car.paint);
      // Lent by the police pool's helper, but it's the player's car.
      v.police = false;
      v.ai = null;
      v.parked = false;
      Object.assign(v.sim, createVehicleState(spot.x, spot.z, heading));
      v.sim.vx = Math.sin(heading) * h.car.speed;
      v.sim.vz = Math.cos(heading) * h.car.speed;
      Object.assign(v.prev, v.sim);
      const dmg = v.damage;
      dmg.maxHealth = h.car.maxHealth;
      dmg.health = h.car.health;
      dmg.burning = h.car.burning;
      dmg.wrecked = false;
      if (h.car.flat !== undefined) dmg.flat = h.car.flat;
      if (h.car.pull !== undefined) dmg.pull = h.car.pull;
      p.ped.x = spot.x;
      p.ped.z = spot.z;
      p.enter(v);
    } else {
      Object.assign(p.ped, { x: spot.x, z: spot.z, heading, vx: Math.sin(heading) * h.footSpeed, vz: Math.cos(heading) * h.footSpeed });
      Object.assign(p.prev, p.ped);
    }
    p.health = h.health;
    p.armour = h.armour;
    const a = p.arsenal;
    a.clear();
    for (const [k, n] of h.ammo) a.ammo.set(k as WeaponKind, Math.min(n, WEAPONS[k as WeaponKind].maxAmmo));
    a.current = h.weapon as WeaponKind | null;
    d.score.total = h.score;
    d.nitro.charge = h.nitro;

    const stars = starsAfterCrossing(h.stars);
    if (stars > 0) {
      d.heat.wanted.force(stars);
      d.notice(stars < h.stars ? `${d.name(d.world)}’S POLICE PICK UP THE CHASE` : `THE CHASE CARRIES ON INTO ${d.name(d.world)}`);
    }
    d.snapCamera(spot.x, spot.z);
    d.refill();
    return true;
  }

  /** After arriving wanted, units come in off the bridge behind, while that can't be seen. */
  private policeEntry(): void {
    const d = this.d;
    if (!this.entries.length || this.sinceArrival > ENTRY_FOR || d.heat.wanted.level === 0) {
      if (d.heat.entry) d.heat.entry = null;
      if (this.sinceArrival > ENTRY_FOR) this.entries.length = 0;
      return;
    }
    const e = this.entries[this.nextEntry++ % this.entries.length];
    const v = d.view();
    const seen = e.x > v.minX - 8 && e.x < v.maxX + 8 && e.z > v.minZ - 8 && e.z < v.maxZ + 8;
    const p = d.player.driving ? d.player.driving.sim : d.player.ped;
    const close = (p.x - e.x) * (p.x - e.x) + (p.z - e.z) * (p.z - e.z) < ENTRY_CLEAR * ENTRY_CLEAR;
    d.heat.entry = close || (seen && this.level < 0.35) ? null : e;
  }
}

/** A car's paint as 0xrrggbb. */
function paintHex(paint: ColorRepresentation): number {
  try {
    return new Color(paint).getHex();
  } catch {
    return 0xcccccc;
  }
}
