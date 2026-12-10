/**
 * Roadworks (W3-C; rules in systems/streetScenes.ts). By day a crew
 * closes one lane of a two-way street for a stretch: a ROAD WORK sign, a
 * taper of cones, a line of barrels and barriers, a trench and a steel
 * plate, their works pickup inside, and temporary lights at each end
 * (ShuttleLights). The closed side's traffic queues at its light and, on
 * its green, goes round the works in the other lane (the drivers' own
 * overtaking, switched on: systems/laneDriver.ts passWant); the other side
 * waits at its light, well back, so nobody meets anyone head-on. Now and
 * then the front of the closed side's queue jumps the red as the other
 * side's turn comes; that side sits and honks till it's through.
 *
 * One digs at the trench, one fetches from the pickup, one watches the
 * lights and waves the traffic through. Plough the cones and barrels (the
 * player's car: four in three seconds is DIVERSION, deps.award) and they
 * fly; the crew scatter and a passer-by tuts. Not on a street with fixed
 * road works (world/roadworks.ts), a bus stop or a landmark. The site
 * stays WORKS_FOR, then goes once it's out of view. Holds: the title and
 * activities (it's no incident).
 */
import { IN_PLAY } from '../../systems/cityScenes';
import { scare } from '../../systems/crowd';
import { clearOf } from '../../systems/trafficScenes';
import {
  ConeField,
  DIVERSION_KNOCKS,
  DIVERSION_WINDOW,
  JUMP_SHARE,
  STOP_BEFORE,
  STOP_PAST,
  ShuttleLights,
  WORKS_CLOCK,
  WORKS_FOR,
  WORKS_FROM,
  WORKS_HOURS,
  WORKS_LENGTH,
  plainStreet,
} from '../../systems/streetScenes';
import { inHours } from '../../systems/incidents';
import type { VehicleControls } from '../../entities/vehicle';
import { kerbGraph, kerbOffset, kerbPose, newKerb, type KerbSpot } from '../../world/kerbside';
import { laneEdge, laneOf, type RoadGraph } from '../../world/roadGraph';
import type { CrowdPed, SceneDriver, Vehicle } from '../population';
import { SCENE_DROP, watch, type Scene, type SceneCtx, type Subject } from '../cityLife';
import { secs, type LabelSink } from '../debugLabels';
import { cityStreets, handBack, roomFor, streetBody } from './people';
import { holdStill } from './service';
import { len2 } from '../../core/len';

/** The site is this far from the player (out of view), m. */
const PICK = [50, 130] as const;
const TRUCK_PAINT = '#e8e6df';
/** Hi-vis: a dark shirt under the vest's stripes, a cap for a hard hat. */
const CREW = { shirt: '#2a3340', pants: '#2a3340', accent: '#ffd21a', look: { hair: 0, hat: 2, back: 3, pattern: 4 } };
/** Closed-side cars within this far before the works are sent round on its green, m. */
const COMMIT_BACK = 16;
/** A jumper's let through for at most this long, s. */
const JUMP_MAX = 12;
/** Cone obstacles along the closed lane, this far apart, m. */
const CONE_STEP = 2.5;

export type WorksJob = 'dig' | 'fetch' | 'lights';

export interface Worker {
  ped: CrowdPed;
  job: WorksJob;
  timer: number;
  /** The fetcher: on the way to the pickup (else back to the trench). */
  out: boolean;
}

export interface Works {
  /** The closed lane (its kerb side), the other way's lane, and the stretch along the closed one, m. */
  lane: number;
  other: number;
  a: number;
  b: number;
  /** The closed lane's length (s on the other lane = length − s). */
  len: number;
  /** The middle of the site and the closed lane's way there. */
  x: number;
  z: number;
  heading: number;
  readonly lights: ShuttleLights;
  readonly cones: ConeField;
  /** Where the temporary lights stand (the closed side's, then the other's), and each one's facing. */
  readonly poles: KerbSpot[];
  truck: Vehicle | null;
  crew: Worker[];
  age: number;
  life: number;
  /** Cars sent round (each until it's past). */
  readonly round: Vehicle[];
  /** The front of the queue jumping the red, and how long it's been at it. */
  jumper: Vehicle | null;
  jumpT: number;
  /** Times of the player's last cone knocks (DIVERSION); paid once. */
  knocks: number[];
  paid: boolean;
  /** Fixed places (from the closed lane): the trench, the steel plate, the sign. */
  trenchX: number;
  trenchZ: number;
}

export class RoadCrews implements Scene {
  /** Stepped on every map (main.ts), but only the City's streets have one (cityStreets). */
  readonly island = true;
  readonly mountain = false;
  readonly kind = 'roadworks';
  readonly sites: Works[] = [];
  /** Counts (tests, __ub). */
  readonly counts = { sites: 0, sentRound: 0, jumped: 0, knocked: 0, diversions: 0, phases: 0 };
  private scan = 0;
  private tutAt = -Infinity;
  private readonly k = newKerb();
  private readonly driver: SceneDriver = { drive: (v): VehicleControls => holdStill(v.sim) };

  constructor(private readonly life: SceneCtx) {
    life.clock.define('roadworks', { ...WORKS_CLOCK, hold: [...IN_PLAY, 'activity'] });
  }

  get running(): number {
    return this.sites.length;
  }

  step(dt: number): void {
    const life = this.life;
    if ((this.scan -= dt) <= 0) {
      this.scan = 2;
      if (life.due('roadworks', this.sites.length)) this.look();
    }
    for (let i = this.sites.length - 1; i >= 0; i--) {
      if (this.stepSite(this.sites[i], dt)) continue;
      this.end(this.sites[i]);
      this.sites.splice(i, 1);
    }
  }

  reset(): void {
    for (const w of this.sites) this.end(w);
    this.sites.length = 0;
  }

  describe(out: LabelSink): void {
    for (const w of this.sites) {
      if (out.wants(w.x, w.z)) out.spot(w, `ROADWORKS ${w.lights.phase === 'closedGo' ? 'GO ROUND' : w.lights.phase === 'openGo' ? 'OTHER WAY' : 'ALL RED'} ${secs(w.life - w.age)}`, 'traffic');
      for (const c of w.crew) out.ped(c.ped, c.job === 'dig' ? 'WORKER (digging)' : c.job === 'fetch' ? 'WORKER (fetching)' : 'WORKER (lights)', 'people');
      for (const v of w.round) out.car(v, 'ROUND THE WORKS', 'traffic');
      if (w.jumper) out.car(w.jumper, 'JUMPED THE RED', 'traffic');
    }
  }

  /** The site. */
  subject(out: Subject): boolean {
    const w = this.sites[0];
    return w ? watch(out, w.x, w.z) : false;
  }

  /** Debug (TEST menu) and the title's show: a site on the nearest street that takes one, any hour. */
  force(): boolean {
    if (!cityStreets(this.life)) return false;
    if (this.sites.length > 0) return false;
    return this.pick(true);
  }

  /**
   * The drivers' obstacles (main.ts, every step, with everyone's): the
   * closed lane's cones, and each side's light while it's red.
   */
  obstacles(add: (x: number, z: number, halfWidth: number) => void): void {
    const g = this.graph();
    if (!g) return;
    const k = this.k;
    for (const w of this.sites) {
      const off = g.laneOffset(laneEdge(w.lane)) - kerbOffset(g, w.lane);
      for (let s = w.a; s <= w.b; s += CONE_STEP) {
        kerbPose(g, w.lane, s, off, k);
        add(k.x, k.z, 1);
      }
      // The closed side's red (not while a jumper's still behind it); the other side's (while the jumper's through, too).
      if (!w.lights.go(true) && !(w.jumper && this.before(w, w.jumper))) {
        kerbPose(g, w.lane, w.a - STOP_BEFORE, off, k);
        add(k.x, k.z, 1.2);
      }
      if (!w.lights.go(false) || w.jumper) {
        kerbPose(g, w.other, w.len - (w.b + STOP_PAST), off, k);
        add(k.x, k.z, 1.2);
      }
    }
  }

  // --- Internals ---

  private graph(): RoadGraph | null {
    return this.sites.length ? kerbGraph() : null;
  }

  private look(): void {
    const life = this.life;
    if (!cityStreets(life)) {
      life.clock.defer('roadworks', life.now, 600);
      return;
    }
    const hour = life.d.hour?.() ?? life.d.mood?.hour ?? 13;
    if (!inHours(hour, WORKS_HOURS) || !roomFor(life, 3)) {
      life.clock.defer('roadworks', life.now, 30);
      return;
    }
    if (!this.pick(false)) life.clock.defer('roadworks', life.now, 10);
  }

  /** A lane that takes a site, in the ring round the player and out of view (forced: the nearest out of sight). */
  private pick(forced: boolean): boolean {
    const life = this.life;
    const g = kerbGraph();
    const n = g.edges.length;
    const from = Math.floor(life.d.rand() * n);
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const e = (from + i) % n;
      if (g.edges[e].major) continue;
      for (const back of [0, 1] as const) {
        const lane = laneOf(e, back);
        const d = this.fits(g, lane, forced);
        if (d < 0) continue;
        if (!forced) return this.start(lane);
        if (d < bestD) {
          bestD = d;
          best = lane;
        }
      }
    }
    return best >= 0 && this.start(best);
  }

  /** Can `lane` take a site (and how far is it from the player), else -1. */
  private fits(g: RoadGraph, lane: number, forced: boolean): number {
    const life = this.life;
    if (!plainStreet(g, lane)) return -1;
    const other = lane ^ 1;
    if (life.d.signals.kerbWorks(lane) || life.d.signals.kerbWorks(other)) return -1;
    const a = g.laneStart(lane) + WORKS_FROM;
    const b = a + WORKS_LENGTH;
    if (b + STOP_PAST > g.laneEnd(lane) + 0.5) return -1;
    const k = kerbPose(g, lane, (a + b) / 2, -2, this.k);
    const d = life.distance(k.x, k.z);
    if (forced) {
      if (d < 22 || d > 150 || life.inSight(k.x, k.z, 18)) return -1;
    } else if (d < PICK[0] || d > PICK[1] || life.inView(k.x, k.z, 22)) return -1;
    if (!clearOf(k.x, k.z, life.d.avoid)) return -1;
    for (const s of life.stops) if (len2(s.x - k.x, s.z - k.z) < 30) return -1;
    // Nothing standing in the closed lane.
    for (const v of life.d.vehicles) if (len2(v.sim.x - k.x, v.sim.z - k.z) < 12 && v.mesh.root.visible) return -1;
    return d;
  }

  private start(lane: number): boolean {
    const life = this.life;
    const g = kerbGraph();
    const rand = life.d.rand;
    const a = g.laneStart(lane) + WORKS_FROM;
    const b = a + WORKS_LENGTH;
    const len = g.laneLength(lane);
    const other = lane ^ 1;
    const kerb = kerbOffset(g, lane);
    const off = g.laneOffset(laneEdge(lane)) - kerb;
    // The lane's inner edge (toward the middle of the road): where the barrels stand.
    const edge = off - 1.55;
    const mid = kerbPose(g, lane, (a + b) / 2, off, newKerb());
    const w: Works = {
      lane,
      other,
      a,
      b,
      len,
      x: mid.x,
      z: mid.z,
      heading: mid.heading,
      lights: new ShuttleLights(),
      cones: new ConeField(20),
      poles: [kerbPose(g, lane, a - STOP_BEFORE - 0.5, 0.35, newKerb()), kerbPose(g, other, len - (b + STOP_PAST) - 0.5, 0.35, newKerb())],
      truck: null,
      crew: [],
      age: 0,
      life: WORKS_FOR[0] + rand() * (WORKS_FOR[1] - WORKS_FOR[0]),
      round: [],
      jumper: null,
      jumpT: 0,
      knocks: [],
      paid: false,
      trenchX: 0,
      trenchZ: 0,
    };
    // The taper from the kerb out to the lane's edge, the barrels along it, two cones closing the far end.
    const k = this.k;
    for (let i = 0; i < 4; i++) {
      kerbPose(g, lane, a + i, -0.8 + (edge + 0.8) * (i / 3), k);
      w.cones.add(k.x, k.z, rand() * 6);
    }
    for (let s = a + 3; s <= b - 0.5; s += 2.6) {
      kerbPose(g, lane, s, edge, k);
      w.cones.add(k.x, k.z, k.heading, true);
    }
    for (const x of [edge + 0.5, -1.2]) {
      kerbPose(g, lane, b + 0.4, x, k);
      w.cones.add(k.x, k.z, rand() * 6);
    }
    kerbPose(g, lane, a + 6, off + 0.3, k);
    w.trenchX = k.x;
    w.trenchZ = k.z;
    // Their pickup inside the far end.
    kerbPose(g, lane, b - 3, off + 0.4, k);
    const truck = life.placeCar('pickup', TRUCK_PAINT, k.x, k.z, k.heading);
    truck.scene = this.driver;
    w.truck = truck;
    // The crew: one digging, one fetching, one on the lights (on the pavement by the closed side's).
    const jobs: WorksJob[] = ['dig', 'fetch', 'lights'];
    for (const job of jobs) {
      if (!roomFor(life)) break;
      const at = job === 'lights' ? kerbPose(g, lane, a - STOP_BEFORE - 1.5, 1.2, newKerb()) : kerbPose(g, lane, job === 'dig' ? a + 6 : b - 6, off + (job === 'dig' ? 1.6 : 0), newKerb());
      const ped = life.addPed(at.x, at.z, at.heading, CREW, streetBody(life, false));
      ped.agent.march = true;
      w.crew.push({ ped, job, timer: rand() * 2, out: true });
    }
    life.clock.start('roadworks', life.now);
    this.sites.push(w);
    this.counts.sites++;
    life.emit('roadworks', w.x, w.z);
    return true;
  }

  private stepSite(w: Works, dt: number): boolean {
    const life = this.life;
    w.age += dt;
    const out = !life.inView(w.x, w.z, 14);
    if (w.age > w.life && out) return false;
    if (life.distance(w.x, w.z) > SCENE_DROP && out) return false;
    if (w.truck && (life.lost(w.truck) || w.truck.scene !== this.driver)) {
      if (w.truck.scene === this.driver) w.truck.scene = null;
      w.truck = null;
    }
    w.cones.step(dt);
    this.knock(w);
    if (w.lights.step(dt, this.clear(w))) {
      this.counts.phases++;
      if (w.lights.phase === 'openGo') this.maybeJump(w);
    }
    this.traffic(w, dt);
    this.work(w, dt);
    return true;
  }

  /** Is anyone still in the stretch going the way that just had its green? */
  private clear(w: Works): boolean {
    const phase = w.lights.phase;
    if (phase !== 'clearA' && phase !== 'clearB') return true;
    if (phase === 'clearA') {
      for (const v of w.round) if (this.before(w, v, w.b + 3)) return false;
      return w.jumper === null;
    }
    // The other side: anyone between its light and the far end of the works.
    for (const v of this.life.d.vehicles) {
      const r = v.ai?.lanes;
      if (!r || r.turning || r.lane !== w.other) continue;
      if (r.s > w.len - (w.b + STOP_PAST) - 1 && r.s < w.len - w.a + 4) return false;
    }
    return true;
  }

  /** Is `v` still on the closed lane, short of `upTo` m along it (default: the closed side's light)? */
  private before(w: Works, v: Vehicle, upTo = w.a - STOP_BEFORE): boolean {
    const r = v.ai?.lanes;
    return !!r && !r.turning && r.lane === w.lane && r.s < upTo && v.mesh.root.visible && !v.damage.wrecked;
  }

  /** As the other side's turn comes: now and then the front of the closed side's queue goes anyway. */
  private maybeJump(w: Works): void {
    const life = this.life;
    if (life.d.rand() >= JUMP_SHARE) return;
    let front: Vehicle | null = null;
    let bestS = -Infinity;
    for (const v of life.d.vehicles) {
      const r = v.ai?.lanes;
      if (!r || v.scene || v.pursuit || v.police || v === life.d.player.driving || !this.before(w, v)) continue;
      if (r.s > bestS && r.s > w.a - STOP_BEFORE - 9 && len2(v.sim.vx, v.sim.vz) < 0.5) {
        bestS = r.s;
        front = v;
      }
    }
    if (!front) return;
    w.jumper = front;
    w.jumpT = 0;
    this.sendRound(w, front);
    this.counts.jumped++;
  }

  /** The closed side's cars on its green, sent round; queues held from going round by themselves; the jumper. */
  private traffic(w: Works, dt: number): void {
    const life = this.life;
    for (let i = w.round.length - 1; i >= 0; i--) {
      const v = w.round[i];
      const r = v.ai?.lanes;
      if (!r || r.lane !== w.lane || r.turning || r.s > w.b + 4 || !v.mesh.root.visible) {
        w.round.splice(i, 1);
        continue;
      }
      // Pulled back in early (someone in the way out there): out again once it can.
      if (r.passWant === 0 && r.s > w.a - 2) {
        r.passWant = 1;
        r.passUntil = r.odo + (w.b - r.s) + 4;
      }
    }
    if (w.jumper) {
      w.jumpT += dt;
      const jr = w.jumper.ai?.lanes;
      if (!jr || jr.lane !== w.lane || jr.turning || jr.s > w.b + 3 || w.jumpT > JUMP_MAX || !w.jumper.mesh.root.visible) w.jumper = null;
      else if (w.jumpT > 1.5 && life.d.rand() < dt * 0.8) this.honkOther(w);
    }
    const go = w.lights.go(true);
    for (const v of life.d.vehicles) {
      const ai = v.ai;
      const r = ai?.lanes;
      if (!ai || !r || r.turning || v.scene || v.pursuit || v === life.d.player.driving) continue;
      if (r.lane === w.lane) {
        if (r.s < w.a - COMMIT_BACK || r.s > w.b) continue;
        if (go && r.passWant === 0 && r.s < w.a && !w.round.includes(v)) this.sendRound(w, v);
        // Queued at the red: no going round by themselves.
        else if (!w.round.includes(v)) ai.held = 0;
      } else if (r.lane === w.other) {
        const stop = w.len - (w.b + STOP_PAST);
        if (r.s > stop - COMMIT_BACK && r.s < stop) ai.held = 0;
      }
    }
  }

  /** Out round the works in the other lane, back in past them (the driver's own overtake). */
  private sendRound(w: Works, v: Vehicle): void {
    const r = v.ai!.lanes!;
    r.passWant = 1;
    r.passFast = false;
    r.passUntil = r.odo + (w.b - r.s) + 4;
    v.ai!.held = 0;
    w.round.push(v);
    this.counts.sentRound++;
  }

  /** The other side's front car honks at the jumper. */
  private honkOther(w: Works): void {
    const life = this.life;
    const stop = w.len - (w.b + STOP_PAST);
    for (const v of life.d.vehicles) {
      const r = v.ai?.lanes;
      if (!r || r.lane !== w.other || r.s < stop - 10 || r.s > stop) continue;
      life.d.bus.emit({ type: 'horn', x: v.sim.x, z: v.sim.z, duration: 0.6 + life.d.rand() * 0.6 });
      return;
    }
  }

  /** The player's car through the cones: they fly; enough of them and it's DIVERSION, the crew scatter. */
  private knock(w: Works): void {
    const life = this.life;
    const car = life.d.player.driving;
    if (!car) return;
    const s = car.sim;
    if (Math.abs(s.x - w.x) > 16 || Math.abs(s.z - w.z) > 16) return;
    const n = w.cones.hit(s.x, s.z, (s.body?.halfWidth ?? 1) + 0.3, s.vx, s.vz, life.d.rand);
    if (n === 0) return;
    this.counts.knocked += n;
    const now = life.now;
    for (let i = 0; i < n; i++) w.knocks.push(now);
    while (w.knocks.length && now - w.knocks[0] > DIVERSION_WINDOW) w.knocks.shift();
    life.emit('cones', s.x, s.z);
    for (const c of w.crew) if (len2(c.ped.agent.s.x - s.x, c.ped.agent.s.z - s.z) < 14) scare(c.ped.agent, s.x, s.z, 3);
    if (!w.paid && w.knocks.length >= DIVERSION_KNOCKS && life.d.playing()) {
      w.paid = true;
      this.counts.diversions++;
      life.d.award?.('diversion');
      this.tut(w.x, w.z, true);
    }
  }

  /** The crew at it. */
  private work(w: Works, dt: number): void {
    const life = this.life;
    for (let i = w.crew.length - 1; i >= 0; i--) {
      const c = w.crew[i];
      const a = c.ped.agent;
      if (!life.present(c.ped) || !a.scene || a.mode === 'down' || a.mode === 'fight' || a.mode === 'shoot') {
        a.march = false;
        handBack(life, c.ped);
        w.crew.splice(i, 1);
        continue;
      }
      if (a.mode === 'flee') continue;
      c.timer -= dt;
      switch (c.job) {
        case 'dig': {
          // Beside the trench, swinging the pick at it.
          life.walkTo(c.ped, w.trenchX + Math.cos(w.heading) * 1.4, w.trenchZ - Math.sin(w.heading) * 1.4);
          life.lookAt(c.ped, w.trenchX, w.trenchZ);
          if (c.timer <= 0 && len2(a.s.x - w.trenchX, a.s.z - w.trenchZ) < 2.2) {
            c.timer = 1.1 + life.d.rand() * 0.6;
            a.s.heading = Math.atan2(w.trenchX - a.s.x, w.trenchZ - a.s.z);
            c.ped.model.punch(0);
          }
          break;
        }
        case 'fetch': {
          // From the pickup's tailgate to the trench and back.
          const t = w.truck;
          const tx = t ? t.sim.x - Math.sin(t.sim.heading) * 3.2 : w.x;
          const tz = t ? t.sim.z - Math.cos(t.sim.heading) * 3.2 : w.z;
          const gx = c.out ? tx : w.trenchX + Math.sin(w.heading) * 2.2;
          const gz = c.out ? tz : w.trenchZ + Math.cos(w.heading) * 2.2;
          life.walkTo(c.ped, gx, gz);
          if (len2(a.s.x - gx, a.s.z - gz) < 1 && c.timer <= 0) {
            c.out = !c.out;
            c.timer = 2 + life.d.rand() * 2;
          }
          break;
        }
        case 'lights': {
          // On the pavement by the closed side's light, waving them through on its green.
          const p = w.poles[0];
          life.walkTo(c.ped, p.x + Math.cos(p.heading) * 0.2 - Math.sin(p.heading) * 1.2, p.z - Math.sin(p.heading) * 0.2 - Math.cos(p.heading) * 1.2);
          life.lookAt(c.ped, w.x, w.z);
          if (w.lights.go(true) && c.timer <= 0) {
            c.timer = 2.5;
            c.ped.model.hail(1.5);
          }
          break;
        }
      }
    }
    if (life.now - this.tutAt > 20 && life.d.rand() < dt * 0.05) this.tut(w.x, w.z, false);
  }

  /** A named passer-by near the site says their piece (the barks' tut). */
  private tut(x: number, z: number, urgent: boolean): void {
    const life = this.life;
    const folk = life.d.folk;
    if (!folk) return;
    for (const c of life.d.population.crowd) {
      if (c.agent.scene || !c.agent.street || c.islander === undefined || c.agent.mode === 'down') continue;
      if (len2(c.agent.s.x - x, c.agent.s.z - z) > 24) continue;
      if (!folk.say(c, 'tut', urgent)) continue;
      life.lookAt(c, x, z);
      this.tutAt = life.now;
      return;
    }
  }

  private end(w: Works): void {
    const life = this.life;
    for (const c of w.crew) {
      c.ped.agent.march = false;
      handBack(life, c.ped);
    }
    w.crew.length = 0;
    w.round.length = 0;
    w.jumper = null;
    if (w.truck && w.truck.scene === this.driver) life.release(w.truck);
    w.truck = null;
  }
}
