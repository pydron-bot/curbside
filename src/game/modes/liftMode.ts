/**
 * A lift on the screen (rules in lift.ts): driving about, someone fond of
 * the player waves them down from the pavement ahead (an arm up under a
 * marker, a `liftAsk` line). Stop beside them and they get in, off the
 * street (Population.pickUp, so the roster keeps them out); the radar
 * routes to their front door (home, or work) and a clock runs. There, they
 * get out as themselves, say `liftThanks`, tip and like the player more;
 * a trip gone wrong (the police, the car knocked about, too slow, the
 * player out of the car) and they get out where they are, less fond.
 * Both maps: the door is the island's lot door, or in the city the
 * pavement outside their building.
 */
import { driverDoorPosition, isBike, isPoliceArchetype, speed, type VehicleArchetype } from '../../entities/vehicle';
import type { GlowSprites } from '../../render/glowSprites';
import { MARK, beacon, groundRing, nearView, type ProgressProps } from '../../render/progressLook';
import { resumeWalking, scare, spawnPed } from '../../systems/crowd';
import type { BlipOptions } from '../../ui/radar';
import { fmt } from '../../ui/scoreHud';
import type { Rect } from '../../world/city';
import { kerbGraph, nearestDoor } from '../../world/kerbside';
import { snapOnFoot } from '../testSpots';
import type { CrowdPed, Vehicle } from '../population';
import { KeyedText, type Mode, type ModeCtx } from './context';
import { LIFT_FOND, LIFT_SOUR, LIFT_TRIP, LiftDuty, asksForLift, liftTip, type LiftInput } from './lift';
import { passer } from '../scenes/passersBy';
import { pastOpening } from '../opening';
import { len2 } from '../../core/len';
import type { LabelSink } from '../debugLabels';

/** Someone asks from this far ahead of the car, m, roughly ahead (cosine off the nose)... */
const ASK_RANGE = [14, 55] as const;
const ASK_AHEAD = 0.2;
/** ...while it's going no faster than this, m/s. */
const ASK_SPEED = 14;
/** The one asking waves this often, s. */
const WAVE_EVERY = 0.75;
/** No lifts in these. */
const NO_LIFTS: readonly VehicleArchetype[] = ['taxi', 'bus', 'ambulance', 'firetruck', 'tow_truck', 'ice_cream_van', 'garbage_truck', 'swat'];

export class LiftMode implements Mode {
  readonly duty: LiftDuty;
  private readonly input: LiftInput = { able: false, x: 0, z: 0, speed: 0, health: 1, stars: 0, asker: null };
  private readonly askerAt = { x: 0, z: 0 };
  /** Waving the car down. */
  asker: CrowdPed | null = null;
  /** In the car: their roster id, and where they're going. */
  private rider: number | undefined;
  private riding = false;
  private car: Vehicle | null = null;
  private wave = 0;
  private readonly goal = new KeyedText();
  private readonly askBlip: BlipOptions = { x: 0, z: 0, kind: 'objective', icon: '?', size: 5, pulse: true, edgeArrow: false };
  private readonly next = { x: 0, z: 0, dist: 0 };

  constructor(private readonly ctx: ModeCtx) {
    this.duty = new LiftDuty(ctx.deps.rand);
  }

  step(dt: number): void {
    const ctx = this.ctx;
    const deps = ctx.deps;
    const car = deps.player.driving;
    const i = this.input;
    const folk = deps.folk?.() ?? null;
    i.able = !!folk && ctx.live && ctx.freeRoam && pastOpening(ctx.progress.data) && !!car && canLift(car) && (ctx.busy === null || ctx.busy === 'lift');
    // Once they're in, the trip is in this car.
    if (this.riding && car !== this.car) i.able = false;
    if (car && i.able) {
      i.x = car.sim.x;
      i.z = car.sim.z;
      i.speed = speed(car.sim);
      i.health = car.damage.health / car.damage.maxHealth;
    }
    i.stars = deps.heat.wanted.level;
    const a = this.asker;
    const there = a !== null && deps.population.crowd.includes(a) && a.agent.mode === 'arrest';
    i.asker = there ? ((this.askerAt.x = a.agent.s.x), (this.askerAt.z = a.agent.s.z), this.askerAt) : null;
    if (there) {
      this.askBlip.x = a.agent.s.x;
      this.askBlip.z = a.agent.s.z;
      ctx.blip('lift', this.askBlip);
      if ((this.wave -= dt) <= 0) {
        this.wave = WAVE_EVERY;
        a.model.hail(WAVE_EVERY + 0.3);
        a.agent.s.heading = Math.atan2(i.x - a.agent.s.x, i.z - a.agent.s.z);
      }
    }
    const r = this.duty.step(dt, i);
    if (!r) return;
    switch (r) {
      case 'wantAsk':
        return this.ask();
      case 'lapsed':
        return this.dropAsk();
      case 'board':
        return this.board();
      case 'arrived':
        return this.alight(true, false);
      default:
        return this.alight(false, r === 'bailed');
    }
  }

  /** Someone fond of the player on the pavement ahead, going somewhere a drive away, waves the car down. */
  private ask(): void {
    const { deps } = this.ctx;
    const car = deps.player.driving;
    const folk = deps.folk?.();
    if (!car || !folk || speed(car.sim) > ASK_SPEED) return;
    const fx = Math.sin(car.sim.heading);
    const fz = Math.cos(car.sim.heading);
    for (const c of deps.population.crowd) {
      if (c.islander === undefined || !passer(c)) continue;
      const s = c.agent.s;
      const dx = s.x - car.sim.x;
      const dz = s.z - car.sim.z;
      const d = len2(dx, dz);
      if (d < ASK_RANGE[0] || d > ASK_RANGE[1] || (dx * fx + dz * fz) / d < ASK_AHEAD) continue;
      if (folk.afraid?.(c) || deps.rand() >= asksForLift(folk.mood(c)) || !this.destination(c)) continue;
      // Stood at the kerb, waving (an officer's "stand here", at their own spot).
      c.agent.mode = 'arrest';
      c.agent.goalX = s.x;
      c.agent.goalZ = s.z;
      this.asker = c;
      this.wave = 0;
      this.duty.asked();
      folk.say(c, 'liftAsk', true);
      this.ctx.notice('A LIFT? STOP BESIDE THEM', 'progress');
      return;
    }
  }

  /** Their door: home, or work if home's no drive away; into this.next. False if neither is. */
  private destination(c: CrowdPed): boolean {
    const folk = this.ctx.deps.folk?.();
    const s = c.agent.s;
    for (const which of ['home', 'work'] as const) {
      const p = folk?.placeOf(c, which);
      if (!p) continue;
      const door = doorOf(p.x, p.z);
      const dist = len2(door.x - s.x, door.z - s.z);
      if (dist < LIFT_TRIP[0] || dist > LIFT_TRIP[1]) continue;
      this.next.x = door.x;
      this.next.z = door.z;
      this.next.dist = dist;
      return true;
    }
    return false;
  }

  private dropAsk(): void {
    const a = this.asker;
    this.asker = null;
    this.ctx.unblip('lift');
    if (a && a.agent.mode === 'arrest') resumeWalking(a.agent);
  }

  private board(): void {
    const ctx = this.ctx;
    const deps = ctx.deps;
    const a = this.asker!;
    const car = deps.player.driving!;
    this.asker = null;
    ctx.unblip('lift');
    this.rider = deps.population.pickUp(a);
    this.riding = true;
    this.car = car;
    const n = this.next;
    this.duty.startTrip(n.x, n.z, n.dist, car.damage.health / car.damage.maxHealth);
    ctx.busy = 'lift';
    deps.radar.setWaypoint(n.x, n.z);
    ctx.blip('lift', { x: n.x, z: n.z, kind: 'objective', icon: 'L', size: 6, pulse: true, edgeArrow: true });
    ctx.notice(`A LIFT · ${Math.round(n.dist)} M`, 'progress');
    deps.audio.ui('confirm');
  }

  /** Out of the car as themselves: there (thanks and a tip), or not (walking off, or running if it went badly). */
  private alight(arrived: boolean, scared: boolean): void {
    const ctx = this.ctx;
    const deps = ctx.deps;
    const car = this.car;
    this.riding = false;
    this.car = null;
    if (ctx.busy === 'lift') ctx.busy = null;
    deps.radar.clearWaypoint();
    ctx.unblip('lift');
    if (!car) return deps.population.letOut(this.rider);
    const door = driverDoorPosition(car.sim);
    const agent = spawnPed(0, 0, 0, 0, deps.rand);
    agent.temper = 'calm';
    agent.street = true;
    Object.assign(agent.s, { x: door.x, z: door.z, vx: 0, vz: 0, heading: car.sim.heading });
    if (scared) scare(agent, car.sim.x, car.sim.z, 5);
    else resumeWalking(agent);
    const ped = deps.population.dropOff(agent, this.rider, deps.look.time.hour);
    this.rider = undefined;
    const folk = deps.folk?.();
    if (!arrived) {
      folk?.feel(ped, LIFT_SOUR);
      if (ctx.live) ctx.notice(scared ? 'THEY JUMPED OUT' : 'THEY GOT OUT', 'lost');
      return;
    }
    folk?.feel(ped, LIFT_FOND);
    folk?.say(ped, 'liftThanks', true);
    ped.model.hail(1.4);
    ctx.pay(liftTip(this.duty.dist), 'lift', 'A LIFT');
  }

  hud(): boolean {
    const d = this.duty;
    if (d.phase !== 'trip') return false;
    const ui = this.ctx.ui;
    ui.activity('A LIFT');
    ui.timer(d.timeLeft, d.timeLeft <= 10, 0);
    const at = this.ctx.deps.player.position;
    const left = Math.round(len2(d.dest.x - at.x, d.dest.z - at.z) / 10) * 10;
    if (this.goal.stale(left)) this.goal.text = `DROP-OFF ${fmt(left)} M`;
    ui.goal(this.goal.text);
    return true;
  }

  prompt(): string | null {
    return null;
  }

  glow(g: GlowSprites, _props: ProgressProps, view: Rect, t: number): void {
    const d = this.duty;
    if (this.asker && this.input.asker) {
      const { x, z } = this.input.asker;
      if (nearView(x, z, view)) groundRing(g, x, z, 2.6 + 0.4 * Math.sin(t * 6), MARK.taxi, 1, t);
    } else if (d.phase === 'trip' && nearView(d.dest.x, d.dest.z, view, 10)) {
      groundRing(g, d.dest.x, d.dest.z, 9, MARK.taxi, 0.7 + 0.3 * Math.sin(t * 4), t * 0.6);
      beacon(g, d.dest.x, d.dest.z, 1.6, 14, MARK.taxi, 0.6);
    }
  }

  reset(): void {
    if (this.asker) this.dropAsk();
    if (this.riding) {
      this.ctx.deps.population.letOut(this.rider);
      this.ctx.deps.radar.clearWaypoint();
      this.ctx.unblip('lift');
      if (this.ctx.busy === 'lift') this.ctx.busy = null;
    }
    this.riding = false;
    this.rider = undefined;
    this.car = null;
    this.duty.phase = 'idle';
  }

  describe(out: LabelSink): void {
    if (this.asker) out.ped(this.asker, 'WANTS A LIFT', 'mission');
  }
}

/** A car a lift can be given in: not a bike, a police car or a working vehicle. */
function canLift(v: Vehicle): boolean {
  return !isBike(v.archetype) && !v.police && !isPoliceArchetype(v.archetype) && !NO_LIFTS.includes(v.archetype) && !v.damage.wrecked;
}

const doorSpot = { x: 0, z: 0, heading: 0 };
/** The pavement outside the building at (x, z): the island's lot door, or the city's nearest pavement. */
function doorOf(x: number, z: number): { x: number; z: number } {
  if (kerbGraph()) {
    const d = nearestDoor(x, z, 40);
    if (d) return d;
    return { x, z };
  }
  const s = snapOnFoot(x, z, () => true, doorSpot);
  return s ? { x: s.x, z: s.z } : { x, z };
}
