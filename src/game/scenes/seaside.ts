/**
 * Low Key's seaside (island only; places from world/seaside.ts):
 *
 *  - Anglers on the piers: standing at the rail facing out, a rod and line
 *    over the water (render/island/seasideLook.ts). Now and then a bite: the
 *    float goes under, they cheer and reel in, and cast again. Out from
 *    dawn to late; after dark only under a pier lamp.
 *  - Beachgoers by the umbrellas, one or two to a spot, looking out to sea
 *    or turned to each other; every so often one walks down into the
 *    shallows, stands about in the water a while and comes back. By day,
 *    and not in the rain.
 *
 * People are put down out of view near the player and taken off once
 * they're far and unseen, so the seaside near you is always peopled. Gunfire
 * and cars scare them off like anyone (the crowd's own fleeing); a spot
 * left that way rests a while. Shares the scenes' people cap.
 */
import type { CrowdPed } from '../population';
import type { Scene, SceneCtx } from '../cityLife';
import type { LabelSink } from '../debugLabels';
import { labelMembers } from '../debugLabels';
import { ambientRoom, handBack, streetBody } from './people';
import { standAt } from './passersBy';
import type { BeachSpot, SeaSpot, SeasidePlan } from '../../world/seaside';

/** Spots this near the player are peopled (when out of view), nearest first, m... */
const SHOW_RANGE = 110;
/** ...and their people taken off past this (when out of view), m. */
const DROP_RANGE = 130;
/** At most this many anglers and beach spots at once. */
const MAX_ANGLERS = 8;
const MAX_GROUPS = 6;
/** Anglers' hours (lit spots only outside the day's), beachgoers'. */
const ANGLER_DAY = [5.5, 20] as const;
const ANGLER_NIGHT_END = 1;
const BEACH_HOURS = [8, 19.5] as const;
/** The beach empties in rain heavier than this. */
const BEACH_RAIN = 0.25;
/** A bite this often, s; reeling in this long, s. */
const BITE_EVERY = [25, 70] as const;
export const REEL_SECONDS = 1.8;
/** A swim this often per spot, s; in the water this long, s. */
const SWIM_EVERY = [20, 55] as const;
const SWIM_STAY = [12, 30] as const;
/** A spot left (scared off, someone taken) rests this long, s. */
const REST = 90;
/** Two to a beach spot this often. */
const PAIR_CHANCE = 0.7;

const BEACH_OUTFITS = [
  { shirt: '#f2c94c', pants: '#2d9cdb' },
  { shirt: '#ffffff', pants: '#eb5757' },
  { shirt: '#56ccf2', pants: '#f2994a' },
  { shirt: '#f78fb3', pants: '#ffffff' },
  { shirt: '#6fcf97', pants: '#333333' },
];
const ANGLER_OUTFITS = [
  { shirt: '#c9b98a', pants: '#4a5a3a' },
  { shirt: '#8aa1b1', pants: '#3a3a3a' },
  { shirt: '#d9d0c1', pants: '#5a4632' },
];

export interface Angler {
  spot: SeaSpot;
  ped: CrowdPed | null;
  /** To the next bite, s. */
  biteIn: number;
  /** Reeling in, s left (0: line in the water). */
  reel: number;
  /** Resting after being left, s. */
  rest: number;
}

interface Group {
  spot: BeachSpot;
  peds: CrowdPed[];
  /** Who's in the water (an index into peds), −1 nobody. */
  swimmer: number;
  /** Where they swim to. */
  wx: number;
  wz: number;
  /** To the next swim, or left in the water, s. */
  timer: number;
  rest: number;
}

export class Seaside implements Scene {
  /** Runs on Low Key (only there: it's made only there). */
  readonly island = true;
  readonly mountain = false;
  readonly kind = 'seaside';
  readonly anglers: Angler[];
  private readonly groups: Group[];
  private scan = 0;

  constructor(
    private readonly life: SceneCtx,
    plan: SeasidePlan,
  ) {
    const rand = life.d.rand;
    this.anglers = plan.anglers.map((spot) => ({ spot, ped: null, biteIn: between(rand, BITE_EVERY), reel: 0, rest: 0 }));
    this.groups = plan.beach.map((spot) => ({ spot, peds: [], swimmer: -1, wx: 0, wz: 0, timer: between(rand, SWIM_EVERY), rest: 0 }));
  }

  get running(): number {
    let n = 0;
    for (const a of this.anglers) if (a.ped) n++;
    for (const g of this.groups) n += g.peds.length;
    return n;
  }

  step(dt: number): void {
    const tick = (this.scan -= dt) <= 0;
    if (tick) this.scan = 0.5;
    const hour = this.life.d.hour?.() ?? 13;
    const rain = this.life.d.mood?.rain ?? 0;
    const day = hour >= ANGLER_DAY[0] && hour < ANGLER_DAY[1];
    const late = !day && (hour >= ANGLER_DAY[1] || hour < ANGLER_NIGHT_END);
    let anglers = 0;
    for (const a of this.anglers) {
      a.rest = Math.max(0, a.rest - dt);
      if (a.ped) this.fish(a, dt);
      if (a.ped) anglers++;
    }
    let groups = 0;
    for (const g of this.groups) {
      g.rest = Math.max(0, g.rest - dt);
      if (g.peds.length) this.bathe(g, dt);
      if (g.peds.length) groups++;
    }
    if (!tick) return;
    const beachOpen = hour >= BEACH_HOURS[0] && hour < BEACH_HOURS[1] && rain < BEACH_RAIN;
    for (const a of this.anglers) {
      const open = day || (late && a.spot.lit === true);
      if (a.ped && this.goneBy(a.spot.x, a.spot.z, open)) this.dropAngler(a);
    }
    for (const g of this.groups) if (g.peds.length && this.goneBy(g.spot.a.x, g.spot.a.z, beachOpen)) this.dropGroup(g);
    // The nearest free spots first, one of each a tick.
    if (anglers < MAX_ANGLERS && ambientRoom(this.life)) {
      let best: Angler | null = null;
      for (const a of this.anglers) {
        if (a.ped || a.rest > 0 || !(day || (late && a.spot.lit === true)) || !this.fresh(a.spot.x, a.spot.z)) continue;
        if (!best || this.life.distance(a.spot.x, a.spot.z) < this.life.distance(best.spot.x, best.spot.z)) best = a;
      }
      if (best) this.startAngler(best);
    }
    if (beachOpen && groups < MAX_GROUPS && ambientRoom(this.life, 2)) {
      let best: Group | null = null;
      for (const g of this.groups) {
        const s = g.spot.a;
        if (g.peds.length || g.rest > 0 || !this.fresh(s.x, s.z)) continue;
        if (!best || this.life.distance(s.x, s.z) < this.life.distance(best.spot.a.x, best.spot.a.z)) best = g;
      }
      if (best) this.startGroup(best);
    }
  }

  reset(): void {
    for (const a of this.anglers) {
      if (a.ped) this.dropAngler(a);
      a.rest = 0;
    }
    for (const g of this.groups) {
      if (g.peds.length) this.dropGroup(g);
      g.rest = 0;
    }
  }

  describe(out: LabelSink): void {
    for (const a of this.anglers) if (a.ped && out.wants(a.ped.agent.s.x, a.ped.agent.s.z)) out.ped(a.ped, a.reel > 0 ? 'ANGLER BITE' : 'ANGLER', 'people');
    for (const g of this.groups) labelMembers(out, g.peds, 'BEACH', false);
  }

  /** A spot to people now: near enough to matter, out of view so nobody pops in. */
  private fresh(x: number, z: number): boolean {
    return this.life.distance(x, z) < SHOW_RANGE && !this.life.inView(x, z, 6);
  }

  /** Time to take a spot's people off: closed or far, and unseen. */
  private goneBy(x: number, z: number, open: boolean): boolean {
    if (this.life.inView(x, z, 6)) return false;
    return !open || this.life.distance(x, z) > DROP_RANGE;
  }

  private startAngler(a: Angler): void {
    const life = this.life;
    const s = a.spot;
    const outfit = ANGLER_OUTFITS[Math.floor(life.d.rand() * ANGLER_OUTFITS.length)];
    a.ped = life.addPed(s.x, s.z, s.heading, outfit, streetBody(life));
    a.biteIn = between(life.d.rand, BITE_EVERY);
    a.reel = 0;
  }

  private fish(a: Angler, dt: number): void {
    const c = a.ped!;
    if (!this.holds(c)) {
      // Scared off or knocked down: let go; the spot rests.
      this.letGo(c);
      a.ped = null;
      a.reel = 0;
      a.rest = REST;
      return;
    }
    const s = a.spot;
    this.life.walkTo(c, s.x, s.z);
    this.life.lookAt(c, s.x + Math.sin(s.heading) * 4, s.z + Math.cos(s.heading) * 4);
    if (a.reel > 0) {
      a.reel = Math.max(0, a.reel - dt);
      return;
    }
    if ((a.biteIn -= dt) > 0) return;
    // A bite: reel it in (a cheer), then cast again.
    a.reel = REEL_SECONDS;
    a.biteIn = between(this.life.d.rand, BITE_EVERY);
    c.model.cheer(REEL_SECONDS);
  }

  private dropAngler(a: Angler): void {
    if (a.ped) this.takeOff(a.ped);
    a.ped = null;
    a.reel = 0;
  }

  private startGroup(g: Group): void {
    const life = this.life;
    const rand = life.d.rand;
    const n = rand() < PAIR_CHANCE ? 2 : 1;
    const body = streetBody(life);
    for (let i = 0; i < n; i++) {
      const s = i === 0 ? g.spot.a : g.spot.b;
      g.peds.push(life.addPed(s.x, s.z, s.heading, BEACH_OUTFITS[Math.floor(rand() * BEACH_OUTFITS.length)], body));
    }
    g.swimmer = -1;
    g.timer = between(rand, SWIM_EVERY);
  }

  private bathe(g: Group, dt: number): void {
    const life = this.life;
    for (let i = g.peds.length - 1; i >= 0; i--) {
      if (this.holds(g.peds[i])) continue;
      this.letGo(g.peds[i]);
      g.peds.splice(i, 1);
      if (g.swimmer === i) g.swimmer = -1;
      else if (g.swimmer > i) g.swimmer--;
      g.rest = REST;
    }
    if (!g.peds.length) return;
    const rand = life.d.rand;
    g.timer -= dt;
    if (g.swimmer < 0 && g.timer <= 0) {
      // Down for a swim, a little along the shore from straight out.
      g.swimmer = Math.floor(rand() * g.peds.length);
      const w = g.spot.wade;
      const along = (rand() - 0.5) * 6;
      g.wx = w.x + Math.cos(w.heading) * along;
      g.wz = w.z - Math.sin(w.heading) * along;
      g.timer = between(rand, SWIM_STAY);
    } else if (g.swimmer >= 0 && g.timer <= 0) {
      g.swimmer = -1;
      g.timer = between(rand, SWIM_EVERY);
    }
    for (let i = 0; i < g.peds.length; i++) {
      const c = g.peds[i];
      if (i === g.swimmer) {
        standAt(life, c, g.wx, g.wz);
        // Looking back at the beach once out there.
        life.lookAt(c, g.spot.a.x, g.spot.a.z);
        continue;
      }
      const s = i === 0 ? g.spot.a : g.spot.b;
      standAt(life, c, s.x, s.z);
      // Alone: out to sea; two: turned a little to each other (the spot's headings).
      const h = g.peds.length === 1 ? g.spot.wade.heading : s.heading;
      life.lookAt(c, s.x + Math.sin(h) * 4, s.z + Math.cos(h) * 4);
    }
  }

  private dropGroup(g: Group): void {
    for (const c of g.peds) this.takeOff(c);
    g.peds.length = 0;
    g.swimmer = -1;
  }

  /** Still standing where the scene put them (not scared, down, fighting or taken by another scene)? */
  private holds(c: CrowdPed): boolean {
    const a = c.agent;
    return this.life.present(c) && a.scene === true && a.mode !== 'down' && a.mode !== 'flee' && a.mode !== 'fight' && a.mode !== 'shoot';
  }

  /** Scared off or down: on as a passer-by (fleeing first), or left lying for the ambulance. */
  private letGo(c: CrowdPed): void {
    if (!this.life.present(c) || !c.agent.scene) return;
    c.agent.street = true;
    handBack(this.life, c);
  }

  /** Off the street (out of view: they just aren't there any more). */
  private takeOff(c: CrowdPed): void {
    if (this.life.present(c) && c.agent.scene) this.life.removePed(c);
  }
}

function between(rand: () => number, r: readonly [number, number]): number {
  return r[0] + rand() * (r[1] - r[0]);
}
