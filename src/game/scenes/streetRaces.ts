/**
 * Street races between NPCs, mostly at night. Now and then (not during a
 * timed race or a mission that asks; less often while the player is
 * wanted, and then sometimes on the road ahead of them) three to
 * five fast cars line up nose to tail on a lane off-screen near the player
 * and race to a line across a road 280–520 m on (finishLine) flat out:
 * overtaking, running the lights, cornering hard, a flare of nitro on the
 * straights. The first over the line wins (a long blast on the horn);
 * then they slow back down into traffic and go their ways. Sometimes the
 * police turn up and one of them is chased (scenes/chases.ts pursue()).
 * Crashes are real: a racer that wrecks is out.
 *
 * RACE CRASHER (V2-12; rules in systems/raceCrasher.ts): pull onto the
 * race's line at speed beside its racers and you're in it. Nobody slows
 * for you or lets you catch up; over the line first and you've won: the
 * RACE CRASHER award
 * (and stamp), and the leader of the rest pulls up and its driver hands
 * it over (`prize`: no carjack, kept from the city until you take it).
 *
 * How often: a due race goes ahead with raceOdds(hour) (every one in the
 * dead of night, a quarter by day), else it's put off.
 */
import { CRUISE_SPEED, TURN_SPEED, aimLanes, driveAi, type Obstacle } from '../../systems/traffic';
import { inLane, kerbGraph, newKerb } from '../../world/kerbside';
import type { Pose as GraphPose, RoadGraph } from '../../world/roadGraph';
import { BUSY, WANTED_PACE } from '../../systems/cityScenes';
import { NITRO_CHANCE, NITRO_FROM, NITRO_SECONDS, RACE_CHASED, raceOdds } from '../../systems/trafficScenes';
import { forwardSpeed, wrapAngle, type VehicleArchetype, type VehicleControls } from '../../entities/vehicle';
import type { SceneDriver, Vehicle } from '../population';
import { SCENE_DROP, watch, type Scene, type SceneCtx, type Subject } from '../cityLife';
import { incident, type Chases } from './chases';
import { raceRank, racing, type LabelSink } from '../debugLabels';
import { JOIN_ANGLE, JOIN_LEGS_LEFT, PRIZE_FINISH, PRIZE_KEEP, PRIZE_OUT, PRIZE_STUCK, joinsRace } from '../../systems/raceCrasher';
import { holdStill, stopped } from './service';
import { streetBody } from './people';

/** Racers: how many, how fast (cruise on the straights / through corners), m/s. */
const RACERS = [3, 5] as const;
const RACE_CRUISE = 29;
const RACE_TURN = 11;
/** Gap between cars on the grid, m. */
const GRID_GAP = 10;
/** A race not finished by now is over, s. */
const RACE_TIMEOUT = 90;
/** The police turn up this far into a race they're coming to, s. */
const POLICE_AFTER = [7, 14] as const;
/** The race is to a line across a road this far on (as the crow flies, the leader's way), m, on a stretch at least this long. */
const GRAPH_FINISH = [280, 520] as const;
const FINISH_ROAD = 50;
/** Over the line: within this of it along the road (a step's travel at a racer's top speed and then some), m. */
const LINE_DEPTH = 2.5;
/** RACE CRASHER: joining with at least this far still to go to the line, m. */
const GRAPH_JOIN_LEFT = 120;
/** One model (the sports car) in the racers' own paint: at most one draw call (and its shadow) for the pack. */
const RACE_CARS: readonly VehicleArchetype[] = ['sports'];
const RACE_PAINTS = ['#ff2e88', '#2ee6ff', '#c6ff3a', '#ff8a1a', '#a64dff', '#f2f2f2', '#ffd23f'];
/**
 * Race odds × this: the nightlife where the player is (game/cityMood.ts nightlifeAt: 0 by day, up to 1 in
 * the Neon Mile at night), so races cluster round the nightlife: 0.75× by day or in a quiet district, 1.5× at its height.
 */
const nightlife = (life: SceneCtx): number => {
  const mood = life.d.mood;
  if (!mood) return 1;
  const at = life.d.player.position;
  return 0.75 + 0.75 * mood.nightlifeAt(at.x, at.z);
};

export interface Racer {
  v: Vehicle;
  /** How far on it is (0: the races run to a line, not legs; debugLabels' raceRank reads it). */
  leg: number;
  done: boolean;
  /** Seconds of nitro left (the look draws the flare). */
  nitro: number;
}

export interface StreetRace {
  racers: Racer[];
  age: number;
  winner: Vehicle | null;
  /** Seconds until the police turn up (Infinity: they won't). */
  police: number;
  /** The player, once they've pulled onto its line. */
  crasher: { out: boolean; won: boolean } | null;
  /** The line across a road they race to (the first over it wins). */
  finish: FinishLine;
}

/** A finish line across a road: its middle, the road's way there, and half its width (a little over the road's). */
export interface FinishLine {
  x: number;
  z: number;
  tx: number;
  tz: number;
  half: number;
}

/** Is (x, z) over the line (on it, the depth of a step either side, within the road)? */
export function overLine(f: FinishLine, x: number, z: number): boolean {
  const dx = x - f.x, dz = z - f.z;
  return Math.abs(dx * f.tx + dz * f.tz) < LINE_DEPTH && Math.abs(dx * f.tz - dz * f.tx) < f.half;
}

/** The race car handed over to the player who won (RACE CRASHER). */
export interface Prize {
  v: Vehicle;
  /** Seconds since it was won; stood still (for the driver getting out). */
  age: number;
  still: number;
  /** Still racing to the line (it pulls up past it). */
  finishing: boolean;
  /** Its driver's out: it's the player's to take. */
  handed: boolean;
}

export class StreetRaces implements Scene {
  /** Runs on Low Key too. */
  readonly island = true;
  readonly races: StreetRace[] = [];
  private scan = 0;
  /** The racer subject() is on. */
  private watched: Vehicle | null = null;
  private readonly out: VehicleControls = { throttle: 0, steer: 0, handbrake: false, boost: false };
  private readonly kerb = newKerb();
  /** The car the player won, waiting for them (kept from the city: CityLife.keeps). */
  prize: Prize | null = null;
  /** Races the player joined / won (diagnostics, tests). */
  readonly crashed = { joined: 0, won: 0, lost: 0 };

  constructor(
    private readonly life: SceneCtx,
    private readonly chases: Chases,
  ) {
    life.clock.define('race', { every: [90, 170], cap: 1, first: 50, range: 150, hold: BUSY, pace: WANTED_PACE, ahead: true });
  }

  get running(): number {
    return this.races.length;
  }

  step(dt: number): void {
    const life = this.life;
    if ((this.scan -= dt) <= 0) {
      this.scan = 1;
      if (life.due('race', this.races.length) && !incident(life)) {
        // By day most are put off; deep in the night every one goes ahead.
        if (life.d.rand() < raceOdds(life.d.hour?.() ?? 12, nightlife(life))) this.begin();
        else life.clock.defer('race', life.now, 20 + life.d.rand() * 25);
      }
    }
    for (let i = this.races.length - 1; i >= 0; i--) {
      const r = this.races[i];
      r.age += dt;
      let left = 0;
      let lead: Vehicle | null = null;
      for (const racer of r.racers) {
        if (racer.done) continue;
        const v = racer.v;
        if (life.lost(v) || v.scene !== this.driver) {
          racer.done = true;
          if (v.scene === this.driver) life.release(v);
          continue;
        }
        if (racer.nitro > 0) racer.nitro -= dt;
        else if (forwardSpeed(v.sim) > NITRO_FROM && v.ai && !v.ai.lanes?.turning && life.d.rand() < NITRO_CHANCE * dt) racer.nitro = NITRO_SECONDS;
        left++;
        if (!lead || racer.leg > 0) lead = v;
      }
      if (left > 0 && (r.police -= dt) <= 0) this.callPolice(r);
      const racing = this.crash(r);
      // The player still in it keeps it going (they may have left the rest behind, or seen them all crash out); so does their prize on its way to the line.
      const prizeDue = this.prize !== null && this.prize.finishing && this.prize.v.scene === this.driver;
      const far = !racing && !prizeDue && (!lead || (life.distance(lead.sim.x, lead.sim.z) > SCENE_DROP && !life.inView(lead.sim.x, lead.sim.z, 4)));
      if ((left === 0 && !racing) || r.age > RACE_TIMEOUT || far) {
        if (r.crasher && !r.crasher.out) this.crasherOut(r, false);
        for (const racer of r.racers) this.letGo(racer);
        this.races.splice(i, 1);
      }
    }
    if (this.prize) this.stepPrize(this.prize, dt);
  }

  reset(): void {
    for (const r of this.races) for (const racer of r.racers) this.letGo(racer);
    this.races.length = 0;
    this.dropPrize();
  }

  /** Is `v` the car won off the racers, waiting for the player (no scene may take it)? */
  prized(v: Vehicle): boolean {
    return this.prize !== null && this.prize.v === v;
  }

  /** The player in a race, if they're in one: the race. */
  get crashing(): StreetRace | null {
    for (const r of this.races) if (r.crasher && !r.crasher.out) return r;
    return null;
  }

  describe(out: LabelSink): void {
    for (const r of this.races) {
      const n = racing(r.racers);
      for (let i = 0; i < r.racers.length; i++) {
        const v = r.racers[i].v;
        if (r.racers[i].done) {
          if (v === r.winner) out.car(v, 'RACE WINNER', 'traffic');
        } else if (out.wants(v.sim.x, v.sim.z)) out.car(v, `RACER ${raceRank(r.racers, i)}/${n}`, 'traffic');
      }
      const c = r.crasher;
      const pv = this.life.d.player.driving;
      if (c && !c.out && pv) out.car(pv, `RACE CRASHER → ${Math.round(Math.hypot(r.finish.x - pv.sim.x, r.finish.z - pv.sim.z))} M`, 'mission');
    }
    if (this.prize) out.car(this.prize.v, this.prize.handed ? 'YOUR PRIZE' : 'PRIZE (pulling up)', 'mission');
  }

  /** The leader (kept while it's in the top two, so an overtake doesn't swing the view), then the winner. */
  subject(out: Subject): boolean {
    const r = this.races[0];
    if (!r) return false;
    let v = r.winner;
    let kept = -1;
    for (let i = 0; i < r.racers.length; i++) if (r.racers[i].v === this.watched) kept = i;
    if (!v && kept >= 0 && !r.racers[kept].done && raceRank(r.racers, kept) <= 2) v = this.watched;
    for (let i = 0; i < r.racers.length && !v; i++) if (raceRank(r.racers, i) === 1) v = r.racers[i].v;
    this.watched = v;
    if (!v) return false;
    const s = v.sim;
    return watch(out, s.x, s.z, s.vx, s.vz);
  }

  /** Line one up now (tests, __ub): false if there was nowhere to. */
  begin(): boolean {
    const life = this.life;
    const rand = life.d.rand;
    if (this.races.length > 0) return false;
    const lead = life.spawnCar(RACE_CARS[Math.floor(rand() * RACE_CARS.length)], RACE_PAINTS[Math.floor(rand() * RACE_PAINTS.length)], 0.8);
    if (!lead || !lead.ai) {
      life.clock.defer('race', life.now, 5);
      return false;
    }
    const ai = lead.ai;
    const g = kerbGraph();
    const finish = finishLine(g, lead.sim.x, lead.sim.z, lead.sim.heading);
    if (!finish) {
      life.retire(lead);
      life.clock.defer('race', life.now, 5);
      return false;
    }
    life.clock.start('race', life.now);
    const race: StreetRace = { racers: [], age: 0, winner: null, police: Infinity, crasher: null, finish };
    this.enter(race, lead);
    // The rest of the grid, nose to tail behind the leader, out of view.
    const n = RACERS[0] + Math.floor(rand() * (RACERS[1] - RACERS[0] + 1));
    const s = lead.sim;
    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    const lanes = ai.lanes;
    for (let i = 1; i < n; i++) {
      const back = GRID_GAP * i;
      let x = s.x - fx * back;
      let z = s.z - fz * back;
      let h = s.heading;
      if (lanes && !lanes.turning) {
        // Back down the leader's lane, round its bends (not back past the junction behind).
        if (lanes.s - back < g.laneStart(lanes.lane)) break;
        const p = inLane(g, lanes.lane, lanes.s - back, (lanes.k + i) % 2, this.kerb);
        x = p.x;
        z = p.z;
        h = p.heading;
      }
      if (life.crowded(x, z, 3.5) || life.inView(x, z, 4)) continue;
      const v = life.placeCar(RACE_CARS[Math.floor(rand() * RACE_CARS.length)], RACE_PAINTS[Math.floor(rand() * RACE_PAINTS.length)], x, z, h);
      this.enter(race, v);
    }
    if (rand() < RACE_CHASED) race.police = POLICE_AFTER[0] + rand() * (POLICE_AFTER[1] - POLICE_AFTER[0]);
    this.races.push(race);
    life.emit('race', s.x, s.z);
    return true;
  }

  private enter(race: StreetRace, v: Vehicle): void {
    const ai = v.ai!;
    ai.cruise = RACE_CRUISE * (0.93 + this.life.d.rand() * 0.1);
    ai.turnSpeed = RACE_TURN;
    ai.urgent = true;
    v.scene = this.driver;
    race.racers.push({ v, leg: 0, done: false, nitro: 0 });
    // Rolling start.
    v.sim.vx = Math.sin(v.sim.heading) * 12;
    v.sim.vz = Math.cos(v.sim.heading) * 12;
  }

  /** The racers' driving: urgent traffic (overtaking, through the lights) the roads to the line, nitro on. */
  readonly driver: SceneDriver = {
    drive: (v: Vehicle, obstacles: Obstacle[], dt: number): VehicleControls | null => {
      if (v.pursuit || !v.ai) return null;
      const life = this.life;
      for (const r of this.races) {
        for (const racer of r.racers) {
          if (racer.v !== v || racer.done) continue;
          const ai = v.ai;
          // The roads to the line, over it first wins.
          const f = r.finish;
          aimLanes(ai, f.x, f.z);
          if (overLine(f, v.sim.x, v.sim.z)) this.finish(r, racer);
          const c = driveAi(ai, v.sim, obstacles, life.d.rand, dt);
          // Copied out: driveAi's controls are shared, and only this car boosts.
          const out = this.out;
          out.throttle = c.throttle;
          out.steer = c.steer;
          out.handbrake = c.handbrake;
          out.boost = racer.nitro > 0 && c.throttle > 0;
          return out;
        }
      }
      return null;
    },
  };

  /** The police turn up: one racer (the back marker) is chased; the rest race on. */
  private callPolice(r: StreetRace): void {
    r.police = Infinity;
    let back: Racer | null = null;
    for (const racer of r.racers) if (!racer.done && (!back || racer.leg <= back.leg)) back = racer;
    if (!back) return;
    const v = back.v;
    if (this.chases.pursue(v)) back.done = true;
    else this.letGo(back);
  }

  /** Over the line: the first one wins; everyone across slows down into traffic. */
  private finish(r: StreetRace, racer: Racer): void {
    const life = this.life;
    const v = racer.v;
    // The prize, over the line behind the player: it pulls up there.
    const pz = this.prize;
    if (pz && pz.finishing && pz.v === v) {
      racer.done = true;
      racer.nitro = 0;
      pz.finishing = false;
      v.scene = this.conceder;
      return;
    }
    if (!r.winner) {
      r.winner = v;
      life.emit('raceWon', v.sim.x, v.sim.z);
      life.d.bus.emit({ type: 'horn', x: v.sim.x, z: v.sim.z, duration: 1.4 });
      // Beaten to it.
      if (r.crasher && !r.crasher.out) this.crasherOut(r, false);
    }
    this.letGo(racer);
  }

  // --- RACE CRASHER (V2-12) ---------------------------------------------------------

  /**
   * The player and race `r` this step: in by driving alongside the pack
   * the way a racer's going (joinsRace's speed and gap, GRAPH_JOIN_LEFT
   * still to go to the line); over the line first wins. True while
   * they're racing.
   */
  private crash(r: StreetRace): boolean {
    const life = this.life;
    const p = life.d.player;
    const v = p.driving;
    const c = r.crasher;
    if (c?.out) return false;
    if (!v || !p.alive || p.arrested || !life.d.playing()) {
      if (c) this.crasherOut(r, false);
      return false;
    }
    const f = r.finish;
    const s = v.sim;
    if (!c) {
      if (this.crashing || r.winner) return false;
      if (Math.hypot(f.x - s.x, f.z - s.z) < GRAPH_JOIN_LEFT) return false;
      let gap = Infinity;
      for (const racer of r.racers) {
        if (racer.done) continue;
        const rs = racer.v.sim;
        const d = Math.hypot(rs.x - s.x, rs.z - s.z);
        if (d < gap && Math.abs(wrapAngle(rs.heading - s.heading)) < JOIN_ANGLE) gap = d;
      }
      // joinsRace's speed and gap (and nobody's won); the legs check stands in for the distance left.
      if (!joinsRace({ leg: 0, legs: JOIN_LEGS_LEFT, speed: Math.hypot(s.vx, s.vz), gap, won: false })) return false;
      r.crasher = { out: false, won: false };
      this.crashed.joined++;
      life.emit('raceJoin', s.x, s.z);
      return true;
    }
    if (!overLine(f, s.x, s.z)) return true;
    if (r.winner) {
      this.crasherOut(r, false);
      return false;
    }
    r.winner = v;
    c.won = true;
    this.crasherOut(r, true);
    this.crashed.won++;
    life.emit('raceCrasher', s.x, s.z);
    life.d.award?.('raceCrasher');
    this.handOver(r);
    return false;
  }

  private crasherOut(r: StreetRace, won: boolean): void {
    const c = r.crasher;
    if (!c || c.out) return;
    c.out = true;
    if (!won) this.crashed.lost++;
  }

  /** The leader of the rest (nearest the line) finishes and pulls up for the player. */
  private handOver(r: StreetRace): void {
    let best: Racer | null = null;
    let bestD = Infinity;
    for (const racer of r.racers) {
      const v = racer.v;
      if (racer.done || this.life.lost(v) || v.pursuit || v.scene !== this.driver) continue;
      const d = Math.hypot(r.finish.x - v.sim.x, r.finish.z - v.sim.z);
      if (best && d >= bestD) continue;
      best = racer;
      bestD = d;
    }
    if (!best) return;
    // The last one's still waiting: it goes back to the city.
    this.dropPrize();
    this.prize = { v: best.v, age: 0, still: 0, finishing: true, handed: false };
  }

  /** The prize: braked to a stop, its driver out and off; kept for the player until they take it or PRIZE_KEEP runs out. */
  private stepPrize(pz: Prize, dt: number): void {
    const life = this.life;
    const v = pz.v;
    pz.age += dt;
    if (life.d.player.driving === v || !v.mesh.root.visible || v.damage.wrecked || pz.age > PRIZE_KEEP) {
      this.dropPrize();
      return;
    }
    if (pz.handed) return;
    if (pz.finishing) {
      // Held up short of the line (the player's car across the junction, say): it pulls up there.
      // Lost its way (off the route after a botched turn), or taking too long about it: the same.
      pz.still = v.scene === this.driver && stopped(v.sim, 1) ? pz.still + dt : 0;
      if (v.scene === this.driver && pz.still < PRIZE_STUCK && pz.age < PRIZE_FINISH) return;
      pz.still = 0;
      // Let go before the line (the race called off): it pulls up where it is.
      pz.finishing = false;
      if (v.ai && (!v.scene || v.scene === this.driver) && !life.lost(v)) v.scene = this.conceder;
    }
    if (v.scene !== this.conceder) {
      // Another scene's now (the police after it), or wrecked on the way: no prize. Nobody in it: it's waiting all the same.
      if (v.ai || life.lost(v)) this.dropPrize();
      else pz.handed = true;
      return;
    }
    if (!v.ai) {
      // Its driver's gone already (dragged out): it's waiting.
      v.scene = null;
      pz.handed = true;
      return;
    }
    pz.still = stopped(v.sim, 0.5) ? pz.still + dt : 0;
    if (pz.still < PRIZE_OUT) return;
    // The driver gets out and walks off; the car's nobody's, so the player takes it without a carjack.
    const door = life.doorOf(v.sim);
    const d = life.addPed(door.x, door.z, v.sim.heading, undefined, streetBody(life));
    d.agent.street = true;
    d.model.hail(1.5);
    life.giveBack(d);
    v.ai = null;
    v.scene = null;
    // Off the director's list (it's not to be retired) but still `ambient` (Population won't recycle it) while it waits.
    const i = life.owned.indexOf(v);
    if (i >= 0) life.owned.splice(i, 1);
    pz.handed = true;
  }

  /** The prize is taken (or given up on): an ordinary car from here (Population's, if nobody's in it). */
  private dropPrize(): void {
    const pz = this.prize;
    if (!pz) return;
    this.prize = null;
    const v = pz.v;
    if (v.scene === this.conceder) this.life.release(v);
    if (pz.handed) v.ambient = false;
  }

  /** The prize's driving: brake to a stop where it is. */
  private readonly conceder: SceneDriver = {
    drive: (v: Vehicle): VehicleControls | null => (v.ai ? holdStill(v.sim) : null),
  };

  /** Out of the race: an ordinary driver again. */
  private letGo(racer: Racer): void {
    racer.done = true;
    racer.nitro = 0;
    const v = racer.v;
    if (v.scene !== this.driver) return;
    v.scene = null;
    if (v.ai) {
      v.ai.cruise = CRUISE_SPEED;
      v.ai.turnSpeed = TURN_SPEED;
      v.ai.urgent = false;
      v.ai.overtaking = 0;
    }
  }
}

/**
 * On a road graph, where a race from (x, z) heading `heading` finishes: a
 * line across the middle of a stretch of road at least FINISH_ROAD long,
 * GRAPH_FINISH m off, that lies most the leader's way (not back behind
 * it); or none.
 */
export function finishLine(g: RoadGraph, x: number, z: number, heading: number): FinishLine | undefined {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  let best: FinishLine | undefined;
  let bestAhead = 0;
  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    // Not on a road the racers can't drive (closed, or a pedestrian street).
    if (E.length < FINISH_ROAD || E.access !== 'open') continue;
    g.centre(e, E.length / 2, MID);
    const d = Math.hypot(MID.x - x, MID.z - z);
    if (d < GRAPH_FINISH[0] || d > GRAPH_FINISH[1]) continue;
    const along = ((MID.x - x) * fx + (MID.z - z) * fz) / d;
    if (along > bestAhead) {
      bestAhead = along;
      best = { x: MID.x, z: MID.z, tx: MID.tx, tz: MID.tz, half: E.width / 2 + 1.5 };
    }
  }
  return best;
}

const MID: GraphPose = { x: 0, z: 0, tx: 0, tz: 1 };
