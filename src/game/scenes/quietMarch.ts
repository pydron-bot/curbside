/**
 * The QUIET PLEASE march (W3-C; rules in systems/streetScenes.ts). By day
 * in Glass Heights and Cobble Row, a pro-Mayor rally with placards walks
 * down a traffic lane three abreast, two or three blocks straight on,
 * behind a police car at walking pace with its lights going (a rolling
 * roadblock: it doesn't stop for the lights, and cross traffic stops for
 * it). The traffic behind is held up by the marchers themselves (people in
 * the road are in every driver's way) and leans on the horn; the oncoming
 * lane goes by. The traders' counter-protest waits on the corner at the
 * far end with placards of their own; the two face off a while, then
 * everyone goes home.
 *
 * Joining in: a car coming at them fast scatters those in its way (and
 * the rest with them); they get back in line, unless too few are left on
 * their feet. Knock two of them down and that's DISPERSED (deps.award
 * 'dispersed'). The player's air horn gets a jeer (fists at you) and a
 * cheer from the traders; named passers-by watching tut at the march
 * going by and cheer the horn (the barks). Holds: BUSY, fewer while
 * wanted.
 */
import { BUSY, WANTED_PACE } from '../../systems/cityScenes';
import { scare } from '../../systems/crowd';
import {
  CHANT_EVERY,
  DISPERSE_KNOCKS,
  ESCORT_AHEAD,
  FACE_OFF,
  JEER_EXTRA,
  MARCH_CLOCK,
  MARCH_COLS,
  MARCH_MAX,
  MARCH_MIN,
  MARCH_PACE,
  MARCH_ROW,
  MARCH_SIZE,
  RoadPath,
  SCATTER_SECONDS,
  TRADERS,
  inCarsWay,
  laneRun,
  marchSlot,
  marchTime,
  plainStreet,
} from '../../systems/streetScenes';
import { districtAt } from '../../world/districts';
import { kerbGraph, kerbPose, newKerb } from '../../world/kerbside';
import { laneOf, type Pose } from '../../world/roadGraph';
import type { VehicleControls } from '../../entities/vehicle';
import type { Obstacle } from '../../systems/traffic';
import type { CrowdPed, SceneDriver, Vehicle } from '../population';
import { SCENE_DROP, watch, type Scene, type SceneCtx, type Subject } from '../cityLife';
import { secs, type LabelSink } from '../debugLabels';
import { cityStreets, handBack, PEOPLE_CAP, roomFor, streetBody } from './people';
import { holdStill, pullIn } from './service';
import { len2 } from '../../core/len';

/** The front row starts this far from the player (out of view), m. */
const PICK = [45, 120] as const;
/** Blocks walked. */
const BLOCKS = 3;
const POLICE_PAINT = '#f2f2f2';
/** The rally's colours (the Mayor's navy and white); the traders' are their own shirts. */
const MARCHER = { shirt: '#24365e', pants: '#2a2c33' };
const MARCHER_ALT = { shirt: '#eef0f4', pants: '#2a2c33' };
/** Bystanders within this of the march tut at it, at most one every this long, m, s. */
const TUT_NEAR = 14;
const TUT_EVERY = 7;
/** A queued car behind them honks now and then: looked for this far back, m. */
const QUEUE_BACK = 24;
/** A marcher this far from their place (run off and kept going) drops out, m. */
const LOST = 22;

export type MarchPhase = 'march' | 'faceOff';

export interface March {
  readonly path: RoadPath;
  /** The front row's distance along the path, m. */
  d: number;
  phase: MarchPhase;
  marchers: CrowdPed[];
  /** Each marcher's place in the block (marchSlot), by index in `marchers` when it started. */
  slots: number[];
  traders: CrowdPed[];
  /** The traders' corner (on the pavement at the far end) and the way they face; placed once it's out of view. */
  cornerX: number;
  cornerZ: number;
  cornerH: number;
  tradersIn: boolean;
  escort: Vehicle | null;
  age: number;
  /** Scattered: seconds before they get back in line. */
  scatter: number;
  /** Jeering: seconds stood still shaking fists. */
  jeer: number;
  /** Knocked down by the player. */
  knocked: number;
  paid: boolean;
  chantIn: number;
  faceT: number;
}

export class QuietMarches implements Scene {
  /** Stepped on every map (main.ts), but only the City's streets have one (cityStreets). */
  readonly island = true;
  readonly mountain = false;
  readonly kind = 'march';
  readonly list: March[] = [];
  /** Counts (tests, __ub). */
  readonly counts = { started: 0, scattered: 0, jeered: 0, dispersed: 0, facedOff: 0 };
  private scan = 0;
  private react = 0;
  private tutAt = -Infinity;
  private readonly path = new RoadPath();
  private readonly P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  private readonly Q: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  private readonly slot = { back: 0, side: 0 };
  private readonly kerb = newKerb();
  private readonly left = { m: 0 };
  private readonly driver: SceneDriver;

  constructor(private readonly life: SceneCtx) {
    life.clock.define('march', { ...MARCH_CLOCK, hold: BUSY, pace: WANTED_PACE });
    this.driver = { drive: (v, obstacles) => this.drive(v, obstacles) };
    const bus = life.d.bus;
    bus.on('pedDown', (e) => {
      if (!e.byPlayer || e.isPlayer) return;
      for (const m of this.list) {
        for (const c of m.marchers) {
          if (c.agent.mode !== 'down' || len2(c.agent.s.x - e.x, c.agent.s.z - e.z) > 1.5) continue;
          m.knocked++;
          if (m.knocked >= DISPERSE_KNOCKS && !m.paid && life.d.playing()) {
            m.paid = true;
            this.counts.dispersed++;
            life.d.award?.('dispersed');
          }
          return;
        }
      }
    });
    bus.on('airHorn', (e) => {
      if (e.byPlayer) this.horn(e.x, e.z, e.reach);
    });
  }

  get running(): number {
    return this.list.length;
  }

  step(dt: number): void {
    const life = this.life;
    if ((this.scan -= dt) <= 0) {
      this.scan = 2;
      if (life.due('march', this.list.length)) this.look();
    }
    const react = (this.react -= dt) <= 0;
    if (react) this.react = 0.2;
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (this.stepOne(this.list[i], dt, react)) continue;
      this.end(this.list[i]);
      this.list.splice(i, 1);
    }
  }

  reset(): void {
    for (const m of this.list) this.end(m);
    this.list.length = 0;
  }

  describe(out: LabelSink): void {
    for (const m of this.list) {
      const what = m.phase === 'faceOff' ? 'MARCHER (facing off)' : m.scatter > 0 ? 'MARCHER (scattered)' : m.jeer > 0 ? 'MARCHER (jeering)' : 'MARCHER (QUIET PLEASE)';
      for (const c of m.marchers) if (out.wants(c.agent.s.x, c.agent.s.z)) out.ped(c, what, 'people');
      for (const c of m.traders) out.ped(c, 'TRADER (counter-protest)', 'people');
      if (m.escort) out.car(m.escort, `ESCORT ${secs(MARCH_MAX - m.age)}`, 'police');
    }
  }

  /** The middle of the march. */
  subject(out: Subject): boolean {
    const m = this.list[0];
    if (!m || m.marchers.length === 0) return false;
    const s = m.marchers[m.marchers.length >> 1].agent.s;
    return watch(out, s.x, s.z, s.vx, s.vz);
  }

  /** Debug (TEST menu) and the title's show: a march down the nearest street that will take one, any hour, any district. */
  force(): boolean {
    if (!cityStreets(this.life)) return false;
    if (this.list.length > 0) return false;
    return this.startNear(true);
  }

  // --- Internals ---

  private look(): void {
    const life = this.life;
    if (!cityStreets(life)) {
      life.clock.defer('march', life.now, 600);
      return;
    }
    const at = life.d.focus();
    const hour = life.d.hour?.() ?? life.d.mood?.hour ?? 13;
    if (!marchTime(hour, districtAt(at.x, at.z)) || !roomFor(life, MARCH_SIZE[0] + TRADERS[0])) {
      life.clock.defer('march', life.now, 20);
      return;
    }
    if (!this.startNear(false)) life.clock.defer('march', life.now, 8);
  }

  /** A street three blocks straight on, starting in the ring round the player and out of view (forced: the nearest out of sight). */
  private startNear(forced: boolean): boolean {
    const life = this.life;
    const g = kerbGraph();
    const n = g.edges.length;
    const from = Math.floor(life.d.rand() * n);
    const rows = Math.ceil(MARCH_SIZE[1] / MARCH_COLS);
    const back = rows * MARCH_ROW;
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < n; k++) {
      const e = (from + k) % n;
      for (const b of [0, 1] as const) {
        const lane = laneOf(e, b);
        if (!plainStreet(g, lane) || g.edges[e].major) continue;
        g.lanePose(lane, g.laneStart(lane) + back, g.laneOffset(e), this.P);
        const d = life.distance(this.P.x, this.P.z);
        if (forced) {
          if (d < 25 || d > 140 || d >= bestD || life.inSight(this.P.x, this.P.z, 14)) continue;
        } else if (d < PICK[0] || d > PICK[1] || life.inView(this.P.x, this.P.z, 16) || !marchTime(13, districtAt(this.P.x, this.P.z))) continue;
        if (laneRun(g, lane, g.laneStart(lane), BLOCKS, 0, this.path) < 2) continue;
        if (!forced) return this.start();
        best = lane;
        bestD = d;
      }
    }
    if (best < 0) return false;
    laneRun(g, best, g.laneStart(best), BLOCKS, 0, this.path);
    return this.start();
  }

  /** Off it goes from the start of `this.path` (just laid). */
  private start(): boolean {
    const life = this.life;
    const rand = life.d.rand;
    const g = kerbGraph();
    life.clock.start('march', life.now);
    const path = new RoadPath(this.path.n + 2);
    for (let i = 0; i < this.path.n; i++) path.push(this.path.xs[i], this.path.zs[i]);
    path.lanes.push(...this.path.lanes);
    path.laneFrom.push(...this.path.laneFrom);
    path.laneTo.push(...this.path.laneTo);
    const room = Math.max(0, PEOPLE_CAP - life.people.length - TRADERS[0]);
    const n = Math.max(MARCH_MIN + 2, Math.min(MARCH_SIZE[0] + Math.floor(rand() * (MARCH_SIZE[1] - MARCH_SIZE[0] + 1)), room));
    const rows = Math.ceil(n / MARCH_COLS);
    const d = rows * MARCH_ROW + 0.5;
    // The traders' corner: on the pavement at the far end, facing across the road.
    const last = path.lanes[path.lanes.length - 1];
    kerbPose(g, last, g.laneEnd(last) - 3, 1.4, this.kerb);
    const m: March = {
      path,
      d,
      phase: 'march',
      marchers: [],
      slots: [],
      traders: [],
      cornerX: this.kerb.x,
      cornerZ: this.kerb.z,
      cornerH: this.kerb.heading + Math.PI / 2,
      tradersIn: false,
      escort: null,
      age: 0,
      scatter: 0,
      jeer: 0,
      knocked: 0,
      paid: false,
      chantIn: 1,
      faceT: 0,
    };
    for (let i = 0; i < n; i++) {
      marchSlot(i, this.slot);
      const p = path.at(d - this.slot.back, this.slot.side, this.P);
      const c = life.addPed(p.x, p.z, Math.atan2(p.tx, p.tz), i % 3 === 1 ? MARCHER_ALT : MARCHER, streetBody(life, false));
      c.agent.street = true;
      c.agent.march = true;
      m.marchers.push(c);
      m.slots.push(i);
    }
    // The escort ahead, lights going (no siren: it's no emergency).
    const e = path.at(d + ESCORT_AHEAD, 0, this.P);
    const v = life.placeCar('police', POLICE_PAINT, e.x, e.z, Math.atan2(e.tx, e.tz));
    v.scene = this.driver;
    v.mesh.siren = true;
    m.escort = v;
    this.list.push(m);
    this.counts.started++;
    life.emit('march', e.x, e.z);
    return true;
  }

  /** One march's step; false once it's over. */
  private stepOne(m: March, dt: number, react: boolean): boolean {
    const life = this.life;
    m.age += dt;
    this.dropOuts(m);
    if (m.marchers.length === 0 || m.age > MARCH_MAX) return false;
    const mid = m.marchers[m.marchers.length >> 1].agent.s;
    if (life.distance(mid.x, mid.z) > SCENE_DROP && !life.inView(mid.x, mid.z, 6)) return false;
    if (!m.tradersIn) this.placeTraders(m);
    const esc = m.escort;
    if (esc && (life.lost(esc) || esc.scene !== this.driver)) {
      // Taken (or wrecked): they march on without it.
      if (esc.scene === this.driver) esc.scene = null;
      m.escort = null;
    }
    if (react) this.reactions(m);
    if (m.scatter > 0) {
      m.scatter -= dt;
      if (m.scatter <= 0) {
        let standing = 0;
        for (const c of m.marchers) if (c.agent.mode !== 'down') standing++;
        // Too few left: it breaks up.
        if (standing < MARCH_MIN) return false;
      }
      return true;
    }
    if (m.phase === 'faceOff') {
      m.faceT += dt;
      this.hold(m);
      this.chant(m, dt);
      for (const t of m.traders) if (life.d.rand() < dt * 0.4) t.model.cheer(1.5);
      return m.faceT < FACE_OFF;
    }
    if (m.jeer > 0) {
      m.jeer -= dt;
      this.hold(m);
      return true;
    }
    // On down the road at a walk: held back by the escort (stuck in traffic) and by anyone dropping behind.
    let pace = MARCH_PACE;
    // Near the end the escort's job's done: off it goes (the rolling roadblock lifts).
    if (m.escort && m.d > m.path.length - ESCORT_AHEAD - 4) {
      life.release(m.escort);
      m.escort = null;
    }
    if (m.escort) {
      const esc = m.escort;
      const along = m.path.project(esc.sim.x, esc.sim.z, m.d + ESCORT_AHEAD);
      pace *= Math.max(0, Math.min(1, (along - m.d - ESCORT_AHEAD + 3) / 3));
    }
    const lag = this.lag(m);
    pace *= Math.max(0, Math.min(1, 1 - (lag - 1.5) / 2));
    m.d += pace * dt;
    this.place(m);
    this.chant(m, dt);
    if (m.d >= m.path.length - 1) {
      m.phase = 'faceOff';
      m.faceT = 0;
      this.counts.facedOff++;
      // The escort's job's done: off it goes.
      if (m.escort) {
        life.release(m.escort);
        m.escort = null;
      }
      life.emit('jeer', m.cornerX, m.cornerZ);
    }
    return true;
  }

  /** Everyone to their place in the block. */
  private place(m: March): void {
    const life = this.life;
    for (let i = 0; i < m.marchers.length; i++) {
      const c = m.marchers[i];
      marchSlot(m.slots[i], this.slot);
      const p = m.path.at(m.d - this.slot.back, this.slot.side, this.P);
      // A step ahead of the slot, so they walk rather than stand and shuffle.
      life.walkTo(c, p.x + p.tx * 0.6, p.z + p.tz * 0.6);
    }
  }

  /** Stood where they are (jeering, facing off), facing the player or across at the traders. */
  private hold(m: March): void {
    const life = this.life;
    for (const c of m.marchers) {
      const s = c.agent.s;
      life.walkTo(c, s.x, s.z);
      if (m.phase === 'faceOff') life.lookAt(c, m.cornerX, m.cornerZ);
    }
  }

  /** How far the furthest-behind marcher is from their place, m. */
  private lag(m: March): number {
    let worst = 0;
    for (let i = 0; i < m.marchers.length; i++) {
      const s = m.marchers[i].agent.s;
      marchSlot(m.slots[i], this.slot);
      const p = m.path.at(m.d - this.slot.back, this.slot.side, this.Q);
      worst = Math.max(worst, len2(s.x - p.x, s.z - p.z));
    }
    return worst;
  }

  private chant(m: March, dt: number): void {
    if ((m.chantIn -= dt) > 0) return;
    m.chantIn = CHANT_EVERY;
    const s = m.marchers[0].agent.s;
    this.life.emit('march', s.x, s.z);
  }

  /** A car bearing down on them; the queue behind them honking; bystanders tutting. */
  private reactions(m: March): void {
    const life = this.life;
    const car = life.d.player.driving;
    if (car && m.scatter <= 0) {
      const v = car.sim;
      let hit = false;
      for (const c of m.marchers) {
        const s = c.agent.s;
        if (c.agent.mode === 'down' || !inCarsWay(v.x, v.z, v.vx, v.vz, s.x, s.z)) continue;
        hit = true;
        break;
      }
      if (hit) {
        // They all scatter, away from the car.
        for (const c of m.marchers) if (len2(c.agent.s.x - v.x, c.agent.s.z - v.z) < 16) scare(c.agent, v.x, v.z, SCATTER_SECONDS * (0.7 + 0.5 * life.d.rand()));
        for (const t of m.traders) t.model.cheer(2);
        m.scatter = SCATTER_SECONDS + 0.6;
        m.jeer = 0;
        this.counts.scattered++;
        life.emit('scatter', v.x, v.z);
        this.bystanders(m, 'tut', true);
        return;
      }
    }
    const rand = life.d.rand;
    if (m.phase === 'march' && rand() < 0.06) this.honkBehind(m);
    if (life.now - this.tutAt > TUT_EVERY && rand() < 0.15) this.bystanders(m, 'tut', false);
  }

  /** A car stopped behind the back row leans on the horn. */
  private honkBehind(m: March): void {
    const life = this.life;
    const rows = Math.ceil(m.marchers.length / MARCH_COLS);
    const p = m.path.at(m.d - rows * MARCH_ROW, 0, this.P);
    for (const v of life.d.vehicles) {
      if (!v.ai || v.scene || v === life.d.player.driving) continue;
      const rx = v.sim.x - p.x;
      const rz = v.sim.z - p.z;
      const along = -(rx * p.tx + rz * p.tz);
      if (along < 2 || along > QUEUE_BACK || Math.abs(rx * p.tz - rz * p.tx) > 2.5 || len2(v.sim.vx, v.sim.vz) > 1) continue;
      life.d.bus.emit({ type: 'horn', x: v.sim.x, z: v.sim.z, duration: 0.3 + life.d.rand() * 0.6 });
      return;
    }
  }

  /** A named passer-by watching says their piece (the barks: a tut at the march, a cheer for the horn). */
  private bystanders(m: March, cue: 'tut' | 'cheer', urgent: boolean): void {
    const life = this.life;
    const folk = life.d.folk;
    if (!folk) return;
    const s = m.marchers[0].agent.s;
    for (const c of life.d.population.crowd) {
      if (c.agent.scene || !c.agent.street || c.islander === undefined || c.agent.mode === 'down') continue;
      if (len2(c.agent.s.x - s.x, c.agent.s.z - s.z) > TUT_NEAR + 6) continue;
      if (!folk.say(c, cue, urgent)) continue;
      life.lookAt(c, s.x, s.z);
      this.tutAt = life.now;
      return;
    }
  }

  /** The player's air horn within reach: a jeer from the march, a cheer from the traders and the street. */
  private horn(x: number, z: number, reach: number): void {
    const life = this.life;
    for (const m of this.list) {
      const s = m.marchers[m.marchers.length >> 1]?.agent.s;
      if (!s || len2(s.x - x, s.z - z) > reach + JEER_EXTRA) continue;
      m.jeer = Math.max(m.jeer, 2.2);
      for (const c of m.marchers) {
        if (c.agent.mode === 'down' || c.agent.mode === 'flee') continue;
        life.lookAt(c, x, z);
        c.agent.s.heading = Math.atan2(x - c.agent.s.x, z - c.agent.s.z);
        c.model.punch(0);
      }
      for (const t of m.traders) t.model.cheer(2.5);
      this.counts.jeered++;
      life.emit('jeer', s.x, s.z);
      this.bystanders(m, 'cheer', true);
    }
  }

  /** The traders on their corner, once it's out of view (and room for them). */
  private placeTraders(m: March): void {
    const life = this.life;
    if (life.inView(m.cornerX, m.cornerZ, 8)) return;
    m.tradersIn = true;
    const rand = life.d.rand;
    const n = Math.min(TRADERS[0] + Math.floor(rand() * (TRADERS[1] - TRADERS[0] + 1)), Math.max(0, PEOPLE_CAP - life.people.length));
    const fx = Math.sin(m.cornerH - Math.PI / 2);
    const fz = Math.cos(m.cornerH - Math.PI / 2);
    for (let i = 0; i < n; i++) {
      // In a loose line along the kerb, back from the corner.
      const along = -i * 1.3 - rand() * 0.4;
      const x = m.cornerX + fx * along;
      const z = m.cornerZ + fz * along;
      const c = life.addPed(x, z, m.cornerH, undefined, streetBody(life, false));
      c.agent.street = true;
      c.agent.march = true;
      life.walkTo(c, x, z);
      m.traders.push(c);
    }
  }

  /** Anyone knocked down, gone, set on someone, or left far behind drops out (handed back to the street). */
  private dropOuts(m: March): void {
    const life = this.life;
    for (let i = m.marchers.length - 1; i >= 0; i--) {
      const c = m.marchers[i];
      const a = c.agent;
      if (life.present(c) && a.scene && a.mode !== 'down' && a.mode !== 'fight' && a.mode !== 'shoot') {
        marchSlot(m.slots[i], this.slot);
        const p = m.path.at(m.d - this.slot.back, this.slot.side, this.Q);
        if (len2(a.s.x - p.x, a.s.z - p.z) < LOST) continue;
      }
      a.march = false;
      handBack(life, c);
      m.marchers.splice(i, 1);
      m.slots.splice(i, 1);
    }
    for (let i = m.traders.length - 1; i >= 0; i--) {
      const c = m.traders[i];
      if (life.present(c) && c.agent.scene && c.agent.mode !== 'down' && c.agent.mode !== 'fight' && c.agent.mode !== 'shoot') continue;
      c.agent.march = false;
      handBack(life, c);
      m.traders.splice(i, 1);
    }
  }

  /** The escort: at a walk, ESCORT_AHEAD in front of the march, stopping when it stops. */
  private drive(v: Vehicle, obstacles: Obstacle[]): VehicleControls | null {
    for (const m of this.list) {
      if (m.escort !== v) continue;
      if (m.scatter > 0 || m.jeer > 0) return holdStill(v.sim);
      const p = m.path.at(m.d + ESCORT_AHEAD + 2.5, 0, this.Q);
      return pullIn(v.sim, p.x, p.z, Math.atan2(p.tx, p.tz), MARCH_PACE * 2.2, obstacles, this.left);
    }
    return null;
  }

  private end(m: March): void {
    const life = this.life;
    for (const c of m.marchers) {
      c.agent.march = false;
      handBack(life, c);
    }
    for (const c of m.traders) {
      c.agent.march = false;
      handBack(life, c);
    }
    m.marchers.length = 0;
    m.traders.length = 0;
    if (m.escort && m.escort.scene === this.driver) life.release(m.escort);
    m.escort = null;
  }
}
