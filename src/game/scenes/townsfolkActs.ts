/**
 * The townsfolk doing the player a good or a bad turn, by what they think
 * of them (deps.folk: the roster's memory; the rules are systems/npcActs.ts,
 * docs/systems/npc-actions.md):
 *
 * - **A hand up**: knocked down on foot, someone fond of the player (or a
 *   friendly sort, sometimes) runs over and helps them up: up at once, a
 *   little health back.
 * - **A tip-off**: wanted, with a police car coming out of view, a fan or a
 *   friend nearby calls it out (`tipOff`: a blip on the radar).
 * - **A grass**: someone hostile the player robbed, threatened or hurt sees
 *   them about and phones the police (a star, via deps.callIn) unless
 *   they're knocked down or scared off first, or the player's well away.
 * - **A kicking**: someone hostile (or cold and grumpy) finds the player's
 *   car parked up and kicks it in a few times; come back and they're off.
 * - **Family sticks together**: knock someone down and their family or
 *   workmates nearby (the roster's circles) wade in.
 * - **A wave**: someone fond of the player stops and waves as they go by.
 * - **Cheers and tuts**: land a stunt and the fond (and some easy-going
 *   sorts) cheer; the cold and hostile tut.
 * - **A gift**: a fan walks up and presses a little cash on the player.
 * - **A tow call**: someone cold toward the player but not one to kick the
 *   car in phones for a tow truck instead (scenes/tows.ts).
 * - **Payback**: someone the player put in hospital, out again, comes for
 *   them on foot, and their family and workmates nearby pile in.
 * - **Pointed out**: wanted, a foe with a police car close by shouts that
 *   the player's here (deps.pointedOut: a sighting).
 * - **The wrong way**: wanted, a fan with a police car close by sends it
 *   off the other way (deps.misdirect: a head start on losing them).
 *
 * Only in play, never while an activity holds the street; each act has its
 * gap and each person their turn. No new people: they're all passers-by.
 */
import { F_HOSPITAL, F_HURT, F_ROBBED, F_THREATENED } from '../islanderMemory';
import {
  GIFT_ODDS,
  GRASS_CALL,
  HELP_HEAL,
  HELP_UP_IN,
  PAYBACK_FIGHT,
  TOW_CALL,
  VANDAL_DAMAGE,
  VANDAL_KICKS,
  callsTow,
  giftAmount,
  gives,
  grasses,
  helpChance,
  joinsFight,
  misleads,
  paysBack,
  pointsOut,
  stuntReaction,
  vandal,
  warns,
  waveChance,
} from '../../systems/npcActs';
import { applyDamage } from '../../systems/damage';
import { speed } from '../../entities/vehicle';
import type { CrowdPed, Vehicle } from '../population';
import type { Scene, SceneCtx } from '../cityLife';
import type { LabelSink } from '../debugLabels';
import { handBack } from './people';
import { passer } from './passersBy';
import { len2 } from '../../core/len';
import { Tows } from './tows';

type Act = 'help' | 'grass' | 'vandal' | 'wave' | 'point' | 'gift' | 'tow' | 'payback';

interface Doing {
  c: CrowdPed;
  act: Act;
  timer: number;
  /** Kicks landed; a call through; a payback's reached the player. */
  n: number;
}

/** Looked for this often, s. */
const SCAN = 0.5;
/** A helper comes from within this far, m, for this long after the player goes down, s. */
const HELP_REACH = 14;
const HELP_LOOK = 6;
/** Close enough to give a hand, m; given up after this long, s. */
const HELP_AT = 1.3;
const HELP_FOR = 8;
/** A tip-off: someone within this far of the player, about a police car within this far (out of view), m; one per this long, s. */
const WARN_REACH = 16;
const WARN_COPS = 90;
const WARN_GAP = 25;
/** A grass sees the player within this far, m; at most one every this long, s; a person once per this long, s; this share do. */
const GRASS_REACH = 20;
const GRASS_GAP = 90;
const GRASS_RETRY = 900;
const GRASS_ODDS = 0.5;
/** The call drops if the player gets this far away, m (as a witness's). */
const GRASS_RANGE = 60;
/** What they had to report on: something done to them. */
const GRASS_FLAGS = F_ROBBED | F_THREATENED | F_HURT | F_HOSPITAL;
/** A vandal finds the car within this far, m, with the player at least this far off, m; one every this long, s. */
const VANDAL_REACH = 14;
const VANDAL_CLEAR = 8;
const VANDAL_GAP = 60;
const VANDAL_RETRY = 600;
const VANDAL_ODDS = 0.6;
/** A kick every this long, s; the player back within this, m, and they're off. */
const KICK_EVERY = 0.8;
const VANDAL_SCARED = 4;
/** Given up getting to the car after this long, s. */
const VANDAL_FOR = 10;
/** Family and workmates wade in from within this far, m; at most this many; swinging this long, s. */
const JOIN_REACH = 18;
const JOIN_MAX = 2;
const JOIN_FIGHT = 12;
/** A wave: the player within this far on foot, or this far driving this slow (m, m/s); stood waving this long, s. */
const WAVE_FOOT = 9;
const WAVE_CAR = 14;
const WAVE_SLOW = 9;
const WAVE_FOR = 1.6;
/** A wave at most every this long, s; a person once per this long, s. */
const WAVE_GAP = 6;
const WAVE_RETRY = 300;
/** A stunt is seen from within this far, m, by this many at most (cheering: held, waving). */
const STUNT_SEEN = 40;
const STUNT_CHEERS = 2;
/** A gift: a fan within this far, m; one every this long, s; a fan once per this long, s; given up after this long, s. */
const GIFT_REACH = 16;
const GIFT_GAP = 150;
const GIFT_RETRY = 1800;
const GIFT_FOR = 10;
/** A tow call at most every this long, s. */
const TOW_GAP = 240;
/** Payback: someone they put in hospital within this far, m (on foot); one every this long, s; a person once per this long, s. */
const PAYBACK_REACH = 22;
const PAYBACK_GAP = 120;
const PAYBACK_RETRY = 1800;
const PAYBACK_ODDS = 0.7;
/** Close enough to swing, m; given up marching after this long, s. */
const PAYBACK_AT = 2.2;
const PAYBACK_FOR = 12;
/** Pointed out: a foe within this far of the player, a police car within this far of them, m; one every this long, s; a person once per this long, s. */
const POINT_REACH = 20;
const POINT_COPS = 70;
const POINT_GAP = 20;
const POINT_RETRY = 300;
const POINT_ODDS = 0.5;
/** The wrong way: a fan within this far of the player, a police car within this far of the fan, m; sent this far off the other way, m; one every this long, s. */
const MISLEAD_REACH = 25;
const MISLEAD_COPS = 50;
const MISLEAD_SEND = 80;
const MISLEAD_GAP = 30;
const MISLEAD_RETRY = 300;
/** At most this many acts at once (passers-by held). */
const MAX_DOING = 3;

export class TownsfolkActs implements Scene {
  /** Runs on Low Key too. */
  readonly island = true;
  readonly doing: Doing[] = [];
  /** What's been done (tests, __ub). */
  readonly done = { helped: 0, warned: 0, grassed: 0, kicked: 0, joined: 0, waved: 0, pointed: 0, misled: 0, cheered: 0, tutted: 0, gifted: 0, towCalled: 0, paidBack: 0 };
  private scan = 0;
  /** Sim time the player last went down (-∞: not lately). */
  private downAt = -Infinity;
  private warnAt = 0;
  private grassAt = 0;
  private vandalAt = 0;
  private waveAt = 0;
  private giftAt = 0;
  private pointAt = 0;
  private misleadAt = 0;
  /** Where a pointing arm points (a wave or a point: at the player; the wrong way: off at the decoy). */
  private readonly aim = new Map<CrowdPed, { x: number; z: number }>();
  private towAt = 0;
  private paybackAt = 0;
  private readonly tried = new Map<number, number>();
  private readonly helpTried = new Set<CrowdPed>();
  private readonly door = { x: 0, z: 0 };

  constructor(private readonly life: SceneCtx) {
    life.d.bus.on('pedDown', (e) => {
      if (!life.d.playing()) return;
      if (e.isPlayer) {
        this.downAt = life.now;
        this.helpTried.clear();
      } else if (e.byPlayer) this.wadeIn(e.x, e.z);
    });
    life.d.bus.on('stunt', (e) => this.stunt(e.x, e.z));
  }

  get running(): number {
    return this.doing.length;
  }

  step(dt: number): void {
    for (let i = this.doing.length - 1; i >= 0; i--) {
      const g = this.doing[i];
      g.timer += dt;
      if (this.stepOne(g)) continue;
      this.letGo(g);
      this.doing.splice(i, 1);
    }
    if ((this.scan -= dt) > 0) return;
    this.scan = SCAN;
    const d = this.life.d;
    if (!d.folk || !d.playing() || d.opening() || d.activity() || !d.player.alive || d.player.arrested) return;
    this.warn();
    if (this.doing.length >= MAX_DOING) return;
    if (d.stars() > 0) {
      this.pointOut();
      this.wrongWay();
    }
    if (this.life.now - this.downAt < HELP_LOOK && !d.player.driving) this.help();
    if (d.stars() === 0) {
      this.payback();
      this.grass();
    }
    this.kick();
    this.gift();
    this.wave();
  }

  // --- Starting ---------------------------------------------------------------------

  /** Knocked down: someone who likes them comes over. */
  private help(): void {
    if (this.doing.some((g) => g.act === 'help')) return;
    const life = this.life;
    const folk = life.d.folk!;
    const at = life.d.player.ped;
    for (const c of life.d.population.crowd) {
      if (c.islander === undefined || !this.calm(c) || this.helpTried.has(c)) continue;
      if (len2(c.agent.s.x - at.x, c.agent.s.z - at.z) > HELP_REACH) continue;
      this.helpTried.add(c);
      if (life.d.rand() >= helpChance(folk.mood(c), folk.temper(c))) continue;
      this.start(c, 'help');
      return;
    }
  }

  /** Wanted, the police coming: a friend calls it out. */
  private warn(): void {
    const life = this.life;
    const d = life.d;
    if (d.stars() === 0 || life.now < this.warnAt) return;
    const at = d.player.position;
    let cop: Vehicle | null = null;
    for (const v of d.vehicles) {
      if (!v.police || v.damage.wrecked || !v.mesh.root.visible) continue;
      if (len2(v.sim.x - at.x, v.sim.z - at.z) > WARN_COPS || life.inView(v.sim.x, v.sim.z)) continue;
      cop = v;
      break;
    }
    if (!cop) return;
    const folk = d.folk!;
    for (const c of d.population.crowd) {
      if (c.islander === undefined || !this.calm(c)) continue;
      if (len2(c.agent.s.x - at.x, c.agent.s.z - at.z) > WARN_REACH || !warns(folk.mood(c))) continue;
      if (!folk.say(c, 'warnCops', true)) continue;
      this.warnAt = life.now + WARN_GAP;
      d.bus.emit({ type: 'tipOff', x: cop.sim.x, z: cop.sim.z });
      this.done.warned++;
      return;
    }
  }

  /** Free to act and not afraid of the player just now (shot at or hurt lately: they keep clear, whatever their mood). */
  private calm(c: CrowdPed): boolean {
    return passer(c) && !(this.life.d.folk?.afraid?.(c) ?? false);
  }

  /** Someone with a score to settle sees the player and gets their phone out. */
  private grass(): void {
    const life = this.life;
    if (life.now < this.grassAt || !life.d.callIn) return;
    const folk = life.d.folk!;
    const at = life.d.player.position;
    for (const c of life.d.population.crowd) {
      const id = c.islander;
      if (id === undefined || !passer(c) || !folk.has(c, GRASS_FLAGS)) continue;
      if (len2(c.agent.s.x - at.x, c.agent.s.z - at.z) > GRASS_REACH) continue;
      if (!grasses(folk.mood(c), folk.temper(c)) || !this.turn(id, GRASS_RETRY)) continue;
      if (life.d.rand() >= GRASS_ODDS) continue;
      this.grassAt = life.now + GRASS_GAP;
      const g = this.start(c, 'grass');
      c.phone = true;
      g.timer = -(GRASS_CALL[0] + life.d.rand() * (GRASS_CALL[1] - GRASS_CALL[0]));
      folk.say(c, 'snitch', true);
      return;
    }
  }

  /** The player's car left parked up, someone who has it in for them about. */
  private kick(): void {
    const life = this.life;
    const d = life.d;
    const v = d.player.lastDriven;
    if (!v || v === d.player.driving || life.now < this.vandalAt) return;
    if (v.damage.wrecked || !v.mesh.root.visible || v.ai || speed(v.sim) > 0.5) return;
    const at = d.player.position;
    if (len2(v.sim.x - at.x, v.sim.z - at.z) < VANDAL_CLEAR) return;
    const folk = d.folk!;
    for (const c of d.population.crowd) {
      const id = c.islander;
      if (id === undefined || !this.calm(c)) continue;
      if (len2(c.agent.s.x - v.sim.x, c.agent.s.z - v.sim.z) > VANDAL_REACH) continue;
      const mood = folk.mood(c);
      const temper = folk.temper(c);
      if (vandal(mood, temper)) {
        if (!this.turn(id, VANDAL_RETRY) || d.rand() >= VANDAL_ODDS) continue;
        this.vandalAt = life.now + VANDAL_GAP;
        this.start(c, 'vandal').c.agent.march = true;
        return;
      }
      // Not one to put the boot in: a call to have it towed instead.
      if (!callsTow(mood, temper) || life.now < this.towAt || !(Tows.of(life)?.canTow(v) ?? false)) continue;
      if (!this.turn(id, VANDAL_RETRY) || d.rand() >= VANDAL_ODDS) continue;
      this.towAt = life.now + TOW_GAP;
      const g = this.start(c, 'tow');
      c.phone = true;
      g.timer = -TOW_CALL;
      folk.say(c, 'towCall', true);
      return;
    }
  }

  /** The player knocked someone down at (x, z): their family and workmates nearby come for them. */
  private wadeIn(x: number, z: number): void {
    const life = this.life;
    const folk = life.d.folk;
    if (!folk || life.d.activity()) return;
    let victim: CrowdPed | null = null;
    let best = 1.5;
    for (const c of life.d.population.crowd) {
      if (c.islander === undefined || c.agent.mode !== 'down') continue;
      const dd = len2(c.agent.s.x - x, c.agent.s.z - z);
      if (dd < best) {
        best = dd;
        victim = c;
      }
    }
    if (!victim) return;
    let n = 0;
    for (const c of life.d.population.crowd) {
      if (n >= JOIN_MAX) break;
      if (!passer(c) || !folk.related(c, victim)) continue;
      if (len2(c.agent.s.x - x, c.agent.s.z - z) > JOIN_REACH || !joinsFight(folk.mood(c), folk.temper(c))) continue;
      const a = c.agent;
      a.cower = 0;
      a.mode = 'fight';
      a.timer = JOIN_FIGHT;
      a.attackCooldown = 0.5;
      folk.say(c, 'joinFight', true);
      n++;
      this.done.joined++;
    }
  }

  /** Someone fond of the player sees them go by, slowly enough, and waves. */
  private wave(): void {
    const life = this.life;
    const d = life.d;
    if (life.now < this.waveAt || this.doing.length >= MAX_DOING) return;
    const car = d.player.driving;
    if (car && speed(car.sim) > WAVE_SLOW) return;
    const reach = car ? WAVE_CAR : WAVE_FOOT;
    const at = d.player.position;
    const folk = d.folk!;
    for (const c of d.population.crowd) {
      const id = c.islander;
      if (id === undefined || !this.calm(c)) continue;
      if (len2(c.agent.s.x - at.x, c.agent.s.z - at.z) > reach) continue;
      const odds = waveChance(folk.mood(c));
      if (odds <= 0 || !this.turn(id, WAVE_RETRY) || d.rand() >= odds) continue;
      this.waveAt = life.now + WAVE_GAP;
      this.cheer(c, 'wave');
      this.done.waved++;
      return;
    }
  }

  /** The nearest police car to (x, z) within `range`, or null. */
  private copNear(x: number, z: number, range: number): Vehicle | null {
    let best: Vehicle | null = null;
    let bestD = range;
    for (const v of this.life.d.vehicles) {
      if (!v.police || v.damage.wrecked || !v.mesh.root.visible) continue;
      const dd = len2(v.sim.x - x, v.sim.z - z);
      if (dd < bestD) {
        bestD = dd;
        best = v;
      }
    }
    return best;
  }

  /** Wanted, a police car about: a foe shouts that the player's here. */
  private pointOut(): void {
    const life = this.life;
    const d = life.d;
    if (life.now < this.pointAt || !d.pointedOut) return;
    const at = d.player.position;
    if (!this.copNear(at.x, at.z, POINT_COPS)) return;
    const folk = d.folk!;
    for (const c of d.population.crowd) {
      const id = c.islander;
      if (id === undefined || !passer(c)) continue;
      if (len2(c.agent.s.x - at.x, c.agent.s.z - at.z) > POINT_REACH || !pointsOut(folk.mood(c))) continue;
      if (!this.turn(id, POINT_RETRY) || d.rand() >= POINT_ODDS) continue;
      this.pointAt = life.now + POINT_GAP;
      if (!d.pointedOut()) return;
      this.start(c, 'point');
      c.model.hail(WAVE_FOR);
      folk.say(c, 'pointOut', true);
      life.emit('shout', c.agent.s.x, c.agent.s.z);
      this.done.pointed++;
      return;
    }
  }

  /** Wanted, a police car by a fan: they send it off the other way. */
  private wrongWay(): void {
    const life = this.life;
    const d = life.d;
    if (life.now < this.misleadAt || !d.misdirect) return;
    const at = d.player.position;
    const folk = d.folk!;
    for (const c of d.population.crowd) {
      const id = c.islander;
      if (id === undefined || !this.calm(c) || !misleads(folk.mood(c))) continue;
      const s = c.agent.s;
      const dist = len2(s.x - at.x, s.z - at.z);
      if (dist > MISLEAD_REACH || !this.copNear(s.x, s.z, MISLEAD_COPS) || !this.turn(id, MISLEAD_RETRY)) continue;
      // Off the other way: from the player through them, on.
      const k = MISLEAD_SEND / Math.max(dist, 1);
      const x = s.x + (s.x - at.x) * k;
      const z = s.z + (s.z - at.z) * k;
      this.misleadAt = life.now + MISLEAD_GAP;
      if (!d.misdirect(x, z)) return;
      this.start(c, 'point');
      this.aim.set(c, { x, z });
      c.model.hail(WAVE_FOR);
      folk.say(c, 'wrongWay', true);
      this.done.misled++;
      return;
    }
  }

  /** The player landed a stunt at (x, z): those who saw it cheer or tut. */
  private stunt(x: number, z: number): void {
    const life = this.life;
    const d = life.d;
    const folk = d.folk;
    if (!folk || !d.playing() || d.opening()) return;
    let cheers = 0;
    let tutted = false;
    for (const c of d.population.crowd) {
      if (c.islander === undefined || !this.calm(c)) continue;
      if (len2(c.agent.s.x - x, c.agent.s.z - z) > STUNT_SEEN) continue;
      const r = stuntReaction(folk.mood(c), folk.temper(c), d.rand);
      if (r === 'cheer' && cheers < STUNT_CHEERS && this.doing.length < MAX_DOING) {
        this.cheer(c, 'cheer');
        cheers++;
        this.done.cheered++;
      } else if (r === 'tut' && !tutted && folk.say(c, 'tut')) {
        tutted = true;
        this.done.tutted++;
      }
      if (cheers >= STUNT_CHEERS && tutted) return;
    }
  }

  /** Stood still a moment, facing the player, an arm up, saying `cue` (a wave, a cheer). */
  private cheer(c: CrowdPed, cue: 'wave' | 'cheer'): void {
    this.start(c, 'wave');
    c.model.hail(WAVE_FOR);
    this.life.d.folk?.say(c, cue);
  }

  /** A fan sees the player about and comes over with a little something. */
  private gift(): void {
    const life = this.life;
    const d = life.d;
    if (life.now < this.giftAt || !d.reward || d.player.driving || d.stars() > 0 || this.doing.length >= MAX_DOING) return;
    const at = d.player.ped;
    const folk = d.folk!;
    for (const c of d.population.crowd) {
      const id = c.islander;
      if (id === undefined || !this.calm(c) || !gives(folk.mood(c))) continue;
      if (len2(c.agent.s.x - at.x, c.agent.s.z - at.z) > GIFT_REACH || !this.turn(id, GIFT_RETRY)) continue;
      if (d.rand() >= GIFT_ODDS) continue;
      this.giftAt = life.now + GIFT_GAP;
      this.start(c, 'gift');
      return;
    }
  }

  /** Someone the player put in hospital, out again, spots them on foot and comes for them. */
  private payback(): void {
    const life = this.life;
    const d = life.d;
    if (life.now < this.paybackAt || d.player.driving || this.doing.length >= MAX_DOING) return;
    const at = d.player.ped;
    const folk = d.folk!;
    for (const c of d.population.crowd) {
      const id = c.islander;
      if (id === undefined || !this.calm(c) || !folk.has(c, F_HOSPITAL)) continue;
      if (len2(c.agent.s.x - at.x, c.agent.s.z - at.z) > PAYBACK_REACH) continue;
      if (!paysBack(folk.mood(c), folk.temper(c)) || !this.turn(id, PAYBACK_RETRY)) continue;
      if (d.rand() >= PAYBACK_ODDS) continue;
      this.paybackAt = life.now + PAYBACK_GAP;
      this.start(c, 'payback').c.agent.march = true;
      folk.say(c, 'payback', true);
      return;
    }
  }

  // --- Acting it out ------------------------------------------------------------------

  private start(c: CrowdPed, act: Act): Doing {
    this.life.borrow(c);
    const g: Doing = { c, act, timer: 0, n: 0 };
    this.doing.push(g);
    return g;
  }

  /** One step; false once it's over. */
  private stepOne(g: Doing): boolean {
    const life = this.life;
    const p = life.d.player;
    const c = g.c;
    const a = c.agent;
    if (!life.present(c) || !a.scene || a.mode === 'down' || a.mode === 'flee' || a.mode === 'fight' || a.mode === 'shoot') return false;
    if (!p.alive || p.arrested || !life.d.playing()) return false;
    if (g.act === 'help') {
      if (p.driving || g.timer > HELP_FOR) return false;
      const at = p.ped;
      life.walkTo(c, at.x, at.z);
      life.lookAt(c, at.x, at.z);
      if (len2(at.x - a.s.x, at.z - a.s.z) > HELP_AT) return true;
      p.helpedUp(HELP_HEAL, HELP_UP_IN);
      life.d.folk?.say(c, 'helpUp', true);
      this.done.helped++;
      return false;
    }
    if (g.act === 'wave' || g.act === 'point') {
      // Stood still, an arm up: facing the player (a wave, pointing them out), or the way they sent the police.
      const at = this.aim.get(c) ?? p.position;
      life.walkTo(c, a.s.x, a.s.z);
      life.lookAt(c, at.x, at.z);
      return g.timer < WAVE_FOR;
    }
    if (g.act === 'gift') {
      if (p.driving || g.timer > GIFT_FOR) return false;
      const at = p.ped;
      life.walkTo(c, at.x, at.z);
      life.lookAt(c, at.x, at.z);
      if (len2(at.x - a.s.x, at.z - a.s.z) > HELP_AT) return true;
      life.d.reward?.(giftAmount(life.d.rand), 'A GIFT');
      life.d.folk?.say(c, 'gift', true);
      c.model.hail(0.8);
      this.done.gifted++;
      return false;
    }
    if (g.act === 'tow') {
      // On the phone by the car; the truck's sent once the call's through. Back in it first and it's off.
      const v = p.lastDriven;
      if (!v || v === p.driving || v.damage.wrecked) return false;
      life.walkTo(c, a.s.x, a.s.z);
      life.lookAt(c, v.sim.x, v.sim.z);
      if (g.timer < 0) return true;
      if (g.n === 0) {
        g.n = 1;
        if (Tows.of(life)?.force(p.lastDriven)) this.done.towCalled++;
      }
      return g.timer < 1.5;
    }
    if (g.act === 'payback') {
      // March up to them; in reach, the fists come out (in letGo, once they're back on the street).
      if (p.driving || g.timer > PAYBACK_FOR) return false;
      const at = p.ped;
      life.walkTo(c, at.x, at.z);
      life.lookAt(c, at.x, at.z);
      if (len2(at.x - a.s.x, at.z - a.s.z) > PAYBACK_AT) return true;
      g.n = 1;
      return false;
    }
    if (g.act === 'grass') {
      // Stood still on the phone, watching the player.
      const at = p.position;
      life.walkTo(c, a.s.x, a.s.z);
      life.lookAt(c, at.x, at.z);
      if (g.n === 0) {
        if (len2(at.x - a.s.x, at.z - a.s.z) > GRASS_RANGE) return false;
        if (g.timer < 0) return true;
        g.n = 1;
        life.d.callIn?.('assault');
        life.emit('witnessCall', a.s.x, a.s.z);
        this.done.grassed++;
      }
      return g.timer < 1.5;
    }
    // Vandal: to the car's side, then the boot goes in.
    const v = p.lastDriven;
    if (!v || v === p.driving || v.damage.wrecked || g.timer > VANDAL_FOR + VANDAL_KICKS * KICK_EVERY) return false;
    const me = p.position;
    if (len2(me.x - a.s.x, me.z - a.s.z) < VANDAL_SCARED) {
      life.emit('shout', a.s.x, a.s.z);
      return false;
    }
    this.sideOf(v.sim.x, v.sim.z, v.sim.heading, a.s.x, a.s.z);
    life.walkTo(c, this.door.x, this.door.z);
    life.lookAt(c, v.sim.x, v.sim.z);
    if (len2(this.door.x - a.s.x, this.door.z - a.s.z) > 1) {
      if (g.n === 0 && g.timer > VANDAL_FOR) return false;
      return true;
    }
    if (g.timer < KICK_EVERY) return true;
    g.timer = 0;
    if (g.n === 0) life.d.folk?.say(c, 'vandal', true);
    applyDamage(v.damage, VANDAL_DAMAGE);
    c.model.punch();
    life.emit('slap', v.sim.x, v.sim.z);
    g.n++;
    if (g.n === 1) this.done.kicked++;
    return g.n < VANDAL_KICKS;
  }

  /** The point beside a car nearest (fromX, fromZ): its left or right flank, into this.door. */
  private sideOf(x: number, z: number, heading: number, fromX: number, fromZ: number): void {
    const lx = Math.cos(heading);
    const lz = -Math.sin(heading);
    const side = (fromX - x) * lx + (fromZ - z) * lz >= 0 ? 1.7 : -1.7;
    this.door.x = x + lx * side;
    this.door.z = z + lz * side;
  }

  /** Is it person `id`'s turn (and take it: none for `retry` s)? */
  private turn(id: number, retry: number): boolean {
    const now = this.life.now;
    if (now < (this.tried.get(id) ?? -Infinity)) return false;
    this.tried.set(id, now + retry);
    return true;
  }

  private letGo(g: Doing): void {
    this.aim.delete(g.c);
    g.c.agent.march = false;
    g.c.phone = false;
    handBack(this.life, g.c);
    if (g.act === 'payback' && g.n === 1 && this.life.present(g.c)) this.fight(g.c);
  }

  /** `c` squares up to the player, and their family and workmates nearby pile in. */
  private fight(c: CrowdPed): void {
    const life = this.life;
    const folk = life.d.folk;
    const a = c.agent;
    if (a.mode !== 'walk') return;
    a.cower = 0;
    a.mode = 'fight';
    a.timer = PAYBACK_FIGHT;
    a.attackCooldown = 0.3;
    this.done.paidBack++;
    if (!folk) return;
    let n = 0;
    for (const o of life.d.population.crowd) {
      if (n >= JOIN_MAX) break;
      if (!passer(o) || !folk.related(o, c)) continue;
      if (len2(o.agent.s.x - a.s.x, o.agent.s.z - a.s.z) > JOIN_REACH || !joinsFight(folk.mood(o), folk.temper(o))) continue;
      o.agent.cower = 0;
      o.agent.mode = 'fight';
      o.agent.timer = JOIN_FIGHT;
      o.agent.attackCooldown = 0.5;
      folk.say(o, 'joinFight', true);
      n++;
      this.done.joined++;
    }
  }

  reset(): void {
    for (const g of this.doing) this.letGo(g);
    this.doing.length = 0;
    this.downAt = -Infinity;
    this.warnAt = this.grassAt = this.vandalAt = this.waveAt = this.giftAt = this.towAt = this.paybackAt = this.pointAt = this.misleadAt = 0;
    this.aim.clear();
    this.tried.clear();
    this.helpTried.clear();
  }

  describe(out: LabelSink): void {
    for (const g of this.doing) {
      const s = g.c.agent.s;
      if (!out.wants(s.x, s.z)) continue;
      out.ped(g.c, LABEL[g.act] ?? (g.n ? 'GRASSED' : 'GRASSING'), 'people');
    }
  }
}

const LABEL: Partial<Record<Act, string>> = {
  help: 'HELPING UP',
  vandal: 'KICKING THE CAR IN',
  wave: 'WAVING',
  point: 'POINTING',
  gift: 'A GIFT',
  tow: 'CALLING A TOW',
  payback: 'PAYBACK',
};
