/**
 * Dragged out of the car (docs/systems/npc-actions.md). The player's car is
 * stood still (or near enough: systems/npcActs.ts DOOR_STILL) and someone
 * with a reason comes for the driver's door:
 *
 * - **A road-rager** (heat's: a driver the player hit, chasing them down)
 *   catches up, stops behind, gets out and runs over: most hotheads do,
 *   few of the cautious (rageGoesForDoor).
 * - **Someone on the pavement with a grudge** (the roster's memory: hostile,
 *   or cold and grumpy) storms over from a few metres off. Not while the
 *   player's wanted or on an activity; one try a person in a while.
 *
 * At the door a beat (YANK_AFTER) to floor it and get away, then the yank:
 * the player's thrown out on the ground (Player.draggedOut), and the one who
 * did it drives off in their car, squares up to them, or shouts and goes
 * (dragOutcome). A rager walks back to their own car and drives off (left
 * in the road if they took the player's). Knock them down first, drive
 * off, get out: it's off.
 */
import { DOOR_STILL, DRAG_FIGHT, DRAG_RELIEF, DRAG_STUN, DRAG_THROW, STOPPED_FOR, YANK_AFTER, dragOutcome, grudgeDragChance, grudgeOdds, rageGoesForDoor, rageOdds, type DragOutcome, type DragSource } from '../../systems/npcActs';
import { driverFor, scareDriver, type AiDriver } from '../../systems/traffic';
import { isBike, isPoliceArchetype, speed } from '../../entities/vehicle';
import type { DriverTrait } from '../../systems/driverTraits';
import type { CrowdPed, SceneDriver, Vehicle } from '../population';
import type { Scene, SceneCtx } from '../cityLife';
import { holdStill } from './service';
import { handBack, letGo } from './people';
import { passer } from './passersBy';
import { len2 } from '../../core/len';
import type { LabelSink } from '../debugLabels';

type Phase = 'stop' | 'run' | 'door' | 'after' | 'back';

/** A road-rager goes for the door from within this far of the player's car, m. */
const RAGE_REACH = 16;
/** A rager that let it go (or was let go) may try again after this long, s (longer than a rage lasts: it's the next one). */
const RAGE_RETRY = 20;
/** A rager's car pulls up within this long, s (stopped or not, they get out). */
const STOP_FOR = 2.5;
/** People with a grudge come from within this far, m. */
const GRUDGE_REACH = 10;
/** After any drag, nobody with a grudge comes for this long, s. */
const GRUDGE_GAP = 45;
/** One try a person per this long, s (whatever the roll). */
const GRUDGE_RETRY = 600;
/** Looked for this often, s. */
const SCAN = 0.5;
/** At the door within this, m. */
const AT_DOOR = 1.1;
/** Never got there (blocked, the long way round): given up after this long, s. */
const RUN_FOR = 9;
/** Shouts this long after the yank (or after giving up) before going, s. */
const SHOUT_FOR = 1.6;
/** Walking back to their own car: in wherever they've got to after this long, s. */
const BACK_FOR = 12;
/** A thief floors it out of there: panicking this long, s. */
const GETAWAY = 6;

interface Drag {
  who: CrowdPed;
  source: DragSource;
  /** A rager's own car, and their trait (for driving off again). */
  own: Vehicle | null;
  trait: DriverTrait;
  /** The car they're after. */
  car: Vehicle;
  outcome: DragOutcome;
  phase: Phase;
  timer: number;
}

export class DraggedOut implements Scene {
  /** Runs on Low Key too. */
  readonly island = true;
  /** How each ended (tests, __ub). */
  readonly ended = { stolen: 0, fought: 0, shouted: 0, gaveUp: 0 };
  drag: Drag | null = null;
  private scan = 0;
  /** The player's car has been still this long, s. */
  private still = 0;
  /** Sim time a grudge may next come. */
  private grudgeAt = 0;
  private readonly tried = new WeakMap<AiDriver, number>();
  private readonly triedFolk = new Map<number, number>();
  private readonly door = { x: 0, z: 0 };
  /** Holds a rager's car where it stopped while they're out. */
  private readonly hold: SceneDriver = { drive: (v) => holdStill(v.sim) };

  constructor(private readonly life: SceneCtx) {}

  get running(): number {
    return this.drag ? 1 : 0;
  }

  step(dt: number): void {
    const life = this.life;
    const d = life.d;
    const car = d.player.driving;
    this.still = car && speed(car.sim) < DOOR_STILL ? this.still + dt : 0;
    if (this.drag) {
      if (!this.stepDrag(this.drag, dt)) this.finish(this.drag, false);
      return;
    }
    if ((this.scan -= dt) > 0) return;
    this.scan = SCAN;
    if (!car || !d.playing() || d.opening() || d.activity() || !d.player.alive || d.player.arrested) return;
    if (this.still <= 0 || car.police || isPoliceArchetype(car.archetype)) return;
    if (this.rager(car)) return;
    if (this.still >= STOPPED_FOR && d.stars() === 0 && life.now >= this.grudgeAt) this.grudge(car);
  }

  /** A road-rager close behind a stopped player: maybe they get out. */
  private rager(car: Vehicle): boolean {
    const life = this.life;
    const now = life.now;
    for (const v of life.d.vehicles) {
      const ai = v.ai;
      if (!ai || !v.pursuit || ai.mood !== 'rage' || v.police || v.scene || v === car || v.damage.wrecked || isBike(v.archetype)) continue;
      if (len2(v.sim.x - car.sim.x, v.sim.z - car.sim.z) > RAGE_REACH) continue;
      if (now < (this.tried.get(ai) ?? -Infinity)) continue;
      this.tried.set(ai, now + RAGE_RETRY);
      if (!rageGoesForDoor(ai.trait, life.d.rand)) continue;
      // Pull up and get out: the chase is over, the car held where it stops.
      v.pursuit = null;
      v.scene = this.hold;
      const outcome = dragOutcome(rageOdds(ai.trait), true, life.d.rand);
      this.drag = { who: null!, source: 'rage', own: v, trait: ai.trait, car, outcome, phase: 'stop', timer: 0 };
      return true;
    }
    return false;
  }

  /** Someone on the pavement who has it in for the player storms over. */
  private grudge(car: Vehicle): void {
    const life = this.life;
    const folk = life.d.folk;
    if (!folk) return;
    const now = life.now;
    for (const c of life.d.population.crowd) {
      const id = c.islander;
      if (id === undefined || !passer(c)) continue;
      const s = c.agent.s;
      if (len2(s.x - car.sim.x, s.z - car.sim.z) > GRUDGE_REACH) continue;
      if (now < (this.triedFolk.get(id) ?? -Infinity)) continue;
      this.triedFolk.set(id, now + GRUDGE_RETRY);
      const temper = folk.temper(c);
      // Shot at or hurt by the player lately: they keep clear of them.
      if (folk.afraid?.(c) || life.d.rand() >= grudgeDragChance(folk.mood(c), temper)) continue;
      life.borrow(c);
      const outcome = dragOutcome(grudgeOdds(temper!), true, life.d.rand);
      this.drag = { who: c, source: 'grudge', own: null, trait: 'normal', car, outcome, phase: 'run', timer: 0 };
      folk.say(c, 'dragOut', true);
      return;
    }
  }

  /** One step of a drag; false once it's over. */
  private stepDrag(g: Drag, dt: number): boolean {
    const life = this.life;
    const p = life.d.player;
    g.timer += dt;
    if (!p.alive || p.arrested || !life.d.playing()) return false;
    if (g.phase === 'stop') {
      const own = g.own!;
      if (own === p.driving || own.damage.wrecked || !own.mesh.root.visible || p.driving !== g.car) return false;
      if (speed(own.sim) > 1 && g.timer < STOP_FOR) return true;
      // Out of their car and over.
      own.ai = null;
      const at = life.doorOf(own.sim);
      g.who = life.addPed(at.x, at.z, own.sim.heading);
      g.who.agent.street = true;
      life.emit('shout', at.x, at.z);
      this.phase(g, 'run');
      return true;
    }
    const c = g.who;
    if (!life.present(c) || c.agent.mode === 'down') return this.thwarted(g);
    const a = c.agent;
    if (g.phase === 'run' || g.phase === 'door') {
      // Drove off, or got out to face them: it's off (on foot, a fighter still comes).
      if (p.driving !== g.car) {
        if (!p.driving && g.outcome !== 'shout') {
          g.outcome = 'fight';
          return this.after(g);
        }
        return this.giveUp(g);
      }
      if (speed(g.car.sim) > DOOR_STILL) return this.giveUp(g);
      this.doorAt(g.car);
      const dist = len2(this.door.x - a.s.x, this.door.z - a.s.z);
      if (g.phase === 'run') {
        if (g.timer > RUN_FOR) return this.giveUp(g);
        life.walkTo(c, this.door.x, this.door.z);
        if (dist < AT_DOOR) this.phase(g, 'door');
        return true;
      }
      life.walkTo(c, this.door.x, this.door.z);
      life.lookAt(c, g.car.sim.x, g.car.sim.z);
      if (g.timer < YANK_AFTER) return true;
      this.yank(g);
      return true;
    }
    if (g.phase === 'after') {
      if (g.outcome === 'fight' && a.mode === 'fight' && g.timer < DRAG_FIGHT + 2) return true;
      if (g.outcome !== 'fight' && g.timer < SHOUT_FOR) return true;
      return this.goBack(g);
    }
    // 'back': a rager to their own car.
    const own = g.own!;
    if (own === p.driving || own.damage.wrecked || !own.mesh.root.visible) {
      handBack(life, c);
      return false;
    }
    const at = life.doorOf(own.sim);
    if (len2(at.x - a.s.x, at.z - a.s.z) < AT_DOOR + 0.4 || g.timer > BACK_FOR) {
      life.removePed(c);
      this.driveOff(own, g.trait);
      g.own = null;
      return false;
    }
    life.walkTo(c, at.x, at.z);
    return true;
  }

  /** Hauled out. */
  private yank(g: Drag): void {
    const life = this.life;
    const d = life.d;
    const c = g.who;
    const car = d.player.draggedOut(DRAG_THROW, DRAG_STUN);
    if (!car) {
      this.giveUp(g);
      return;
    }
    if (g.source === 'grudge') d.folk?.feel(c, DRAG_RELIEF);
    d.folk?.say(c, 'dragOut', true);
    const s = c.agent.s;
    if (g.outcome === 'steal' && (life.keeps(car) || car.damage.wrecked || car.damage.burning || isBike(car.archetype) || car.police || isPoliceArchetype(car.archetype))) g.outcome = 'fight';
    d.bus.emit({ type: 'draggedOut', x: s.x, z: s.z, stolen: g.outcome === 'steal' });
    if (g.outcome === 'steal') {
      // In and away: the player's car is traffic now (in a hurry).
      life.removePed(c);
      car.scene = null;
      car.ai = driverFor(car.sim, d.rand);
      scareDriver(car.ai, GETAWAY);
      this.ended.stolen++;
      if (g.own) {
        // Theirs is left in the road where they stopped it.
        g.own.scene = null;
        g.own.towable = true;
        g.own = null;
      }
      this.drag = null;
      this.grudgeAt = life.now + GRUDGE_GAP;
      return;
    }
    this.after(g);
  }

  /** Square up (fight) or shout, then go. */
  private after(g: Drag): boolean {
    const life = this.life;
    const a = g.who.agent;
    if (g.outcome === 'fight') {
      life.unfight(g.who);
      a.cower = 0;
      a.mode = 'fight';
      a.timer = DRAG_FIGHT;
      a.attackCooldown = 0.6;
      this.ended.fought++;
    } else {
      life.emit('shout', a.s.x, a.s.z);
      life.lookAt(g.who, life.d.player.ped.x, life.d.player.ped.z);
      this.ended.shouted++;
    }
    this.phase(g, 'after');
    return true;
  }

  /** Got away (or stood up to): a shout, then back. */
  private giveUp(g: Drag): boolean {
    const life = this.life;
    const s = g.who.agent.s;
    life.emit('shout', s.x, s.z);
    life.lookAt(g.who, g.car.sim.x, g.car.sim.z);
    this.ended.gaveUp++;
    g.outcome = 'shout';
    this.phase(g, 'after');
    return true;
  }

  /** Knocked down (or gone) before they could: it's over, their car left where it is. */
  private thwarted(g: Drag): boolean {
    this.ended.gaveUp++;
    if (g.own) {
      g.own.scene = null;
      g.own.towable = true;
      g.own = null;
    }
    return false;
  }

  /** The row's over: a rager walks back to their car (done swinging); someone from the pavement goes on their way (still swinging if they are). */
  private goBack(g: Drag): boolean {
    const life = this.life;
    if (!g.own) return false;
    life.unfight(g.who);
    g.who.agent.mode = 'arrest';
    this.phase(g, 'back');
    return true;
  }

  /** Back in and away: a driver again (the same one), routed from where it stands. */
  private driveOff(v: Vehicle, trait: DriverTrait): void {
    v.ai = driverFor(v.sim, this.life.d.rand);
    v.ai.trait = trait;
    v.scene = null;
  }

  /** The player's car's driver's door into this.door (no allocation). */
  private doorAt(v: Vehicle): void {
    const s = v.sim;
    const off = (s.body?.halfWidth ?? 0.95) + 0.62;
    this.door.x = s.x + Math.cos(s.heading) * off + Math.sin(s.heading) * 0.3;
    this.door.z = s.z - Math.sin(s.heading) * off + Math.cos(s.heading) * 0.3;
  }

  private phase(g: Drag, phase: Phase): void {
    g.phase = phase;
    g.timer = 0;
  }

  /** Hand back what it holds (`now`: a fresh run, people off at once). */
  private finish(g: Drag, now: boolean): void {
    const life = this.life;
    this.drag = null;
    this.grudgeAt = life.now + GRUDGE_GAP;
    const c = g.who as CrowdPed | null;
    const held = c !== null && life.present(c) && c.agent.scene === true;
    const own = g.own;
    g.own = null;
    if (own && own.scene === this.hold) {
      own.scene = null;
      const theirs = own !== life.d.player.driving && !own.damage.wrecked && own.mesh.root.visible;
      if (own.ai) {
        // Never got out: drive on, calmed down.
        if (theirs) this.driveOff(own, g.trait);
      } else if (theirs && held && !now && c!.agent.mode !== 'down') {
        // Still out when it ended: back in it.
        life.removePed(c!);
        this.driveOff(own, g.trait);
        return;
      } else if (theirs) own.towable = true;
    }
    if (!held) return;
    if (now) life.removePed(c!);
    else if (g.source === 'rage') handBack(life, c!);
    else letGo(life, c!);
  }

  reset(): void {
    if (this.drag) this.finish(this.drag, true);
    this.drag = null;
    this.still = 0;
    this.scan = 0;
    this.grudgeAt = 0;
    this.triedFolk.clear();
  }

  describe(out: LabelSink): void {
    const g = this.drag;
    if (!g) return;
    const what = g.phase === 'stop' ? 'PULLING UP' : g.phase === 'run' ? 'FOR THE DOOR' : g.phase === 'door' ? 'AT THE DOOR' : g.phase === 'after' ? (g.outcome === 'fight' ? 'SQUARING UP' : 'SHOUTING') : 'BACK TO THE CAR';
    if (g.who && this.life.present(g.who)) out.ped(g.who, `DRAG OUT: ${what} (${g.source})`, 'people');
    else if (g.own) out.car(g.own, `DRAG OUT: ${what}`, 'traffic');
  }
}
