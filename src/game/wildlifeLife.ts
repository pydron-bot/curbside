/**
 * Northridge's wildlife in the game (rules in systems/wildlife.ts; drawn by
 * render/wildlifeLook.ts): each step it hands the herds what might scare
 * or hit them (cars, people on foot, the player), and the scares the bus
 * reports (gunfire, horns, blasts, crashes, punches); a hit emits an
 * `animal` event and takes a little speed off the car (a moose a lot).
 * Traffic stops for an animal on the road (`obstacles`). No heat, ever:
 * nothing here touches the police, and the `animal` event is no crime.
 */
import type { EventBus } from '../core/events';
import type { Rect } from '../world/city';
import type { HabitatSampler } from '../world/wildHabitat';
import { KINDS, Wildlife, type Animal, type WildSpots, type WildThreat, type WildWorld } from '../systems/wildlife';
import type { VehicleState } from '../entities/vehicle';

/** What scares them from how far, m: a gunshot, a blast, a hard crash, a horn, the air horn. */
const SHOT_REACH = 70;
/** A hunter's shot far off in the woods (game/northridgeScenes.ts): everything round it bolts, m. */
const HUNT_REACH = 60;
const BLAST_REACH = 100;
const CRASH_REACH = 35;
const HORN_REACH = 30;
/** A blast knocks over whatever's this close; a punch, this close, m. */
const BLAST_KNOCK = 8;
const PUNCH_KNOCK = 1.4;
/** Threats further than this from the action don't matter, m. */
const CARE = 130;

interface CarLike {
  sim: VehicleState;
  mesh: { root: { visible: boolean } };
}
interface WalkerLike {
  agent: { mode: string; s: { x: number; z: number; vx: number; vz: number } };
}
interface PlayerLike {
  alive: boolean;
  driving: { sim: VehicleState } | null;
  ped: { x: number; z: number; vx: number; vz: number };
}

export interface WildlifeDeps {
  bus: EventBus;
  rand: () => number;
  habitat: HabitatSampler;
  spots: WildSpots;
  blocked(x: number, z: number, r: number): boolean;
  vehicles: readonly CarLike[];
  crowd: readonly WalkerLike[];
  player: PlayerLike;
  /** A run is on (the player counts as a threat; the title's camera has no player). */
  playing(): boolean;
  /** The centre of the action. */
  focus(): { x: number; z: number };
  hour(): number;
  night(): number;
}

export class WildlifeLife {
  readonly wild: Wildlife;
  private readonly threats: WildThreat[] = [];
  private readonly pool: WildThreat[] = [];
  private readonly world: WildWorld;

  constructor(private readonly d: WildlifeDeps) {
    const bus = d.bus;
    this.wild = new Wildlife(
      d.rand,
      {
        hit: (a, impact, by, byPlayer) => {
          this.emit(a, 'hit', impact, byPlayer);
          // The car comes off worse the bigger the animal (a moose is nearly a wall).
          const car = (by?.ref as CarLike | undefined)?.sim;
          if (car) {
            const k = 1 - KINDS[a.kind].mass;
            car.vx *= k;
            car.vz *= k;
          }
        },
        flee: (a) => this.emit(a, 'flee', 0, false),
      },
      d.spots,
    );
    this.world = {
      view: { minX: 0, minZ: 0, maxX: 0, maxZ: 0 },
      x: 0,
      z: 0,
      hour: 12,
      night: 0,
      threats: this.threats,
      blocked: d.blocked,
      habitat: d.habitat.habitat,
      road: d.habitat.road,
    };
    const wild = this.wild;
    bus.on('shot', (e) => wild.startle(e.x, e.z, SHOT_REACH));
    bus.on('huntShot', (e) => wild.startle(e.x, e.z, HUNT_REACH));
    bus.on('airHorn', (e) => wild.startle(e.x, e.z, SHOT_REACH));
    bus.on('horn', (e) => wild.startle(e.x, e.z, HORN_REACH));
    bus.on('crash', (e) => e.impact > 6 && wild.startle(e.x, e.z, CRASH_REACH));
    bus.on('ignite', (e) => wild.startle(e.x, e.z, CRASH_REACH));
    bus.on('explosion', (e) => {
      wild.knock(e.x, e.z, BLAST_KNOCK, false);
      wild.startle(e.x, e.z, BLAST_REACH);
    });
    bus.on('punch', (e) => {
      if (e.byPlayer) wild.knock(e.x, e.z, PUNCH_KNOCK, true);
    });
  }

  /** One step: gather what's moving round the action, then the herds' step. `view` is the ground in view. */
  step(dt: number, view: Rect): void {
    const d = this.d;
    const at = d.focus();
    const w = this.world;
    w.view = view;
    w.x = at.x;
    w.z = at.z;
    w.hour = d.hour();
    w.night = d.night();
    this.threats.length = 0;
    const p = d.player;
    const playing = d.playing();
    for (let i = 0; i < d.vehicles.length; i++) {
      const v = d.vehicles[i];
      const s = v.sim;
      if (!v.mesh.root.visible || Math.abs(s.x - at.x) > CARE || Math.abs(s.z - at.z) > CARE) continue;
      if (s.vx * s.vx + s.vz * s.vz < 1) continue;
      this.threat(s.x, s.z, s.vx, s.vz, true, playing && p.driving?.sim === s, s.body?.reach ?? 2.3, s.body?.halfWidth ?? 1, v);
    }
    for (let i = 0; i < d.crowd.length; i++) {
      const s = d.crowd[i].agent.s;
      // Only runners matter (a walker on a verge doesn't scatter a herd).
      if (s.vx * s.vx + s.vz * s.vz < 9 || Math.abs(s.x - at.x) > CARE || Math.abs(s.z - at.z) > CARE) continue;
      this.threat(s.x, s.z, s.vx, s.vz, false, false, 0, 0, null);
    }
    if (playing && p.alive && !p.driving) this.threat(p.ped.x, p.ped.z, p.ped.vx, p.ped.vz, false, true, 0, 0, p);
    this.wild.step(dt, w);
  }

  /** Traffic's obstacles: each animal on the carriageway. */
  obstacles(add: (x: number, z: number, halfWidth: number) => void): void {
    this.wild.obstacles(add);
  }

  /** Drop every animal (a fresh run). */
  reset(): void {
    this.wild.clear();
  }

  private threat(x: number, z: number, vx: number, vz: number, car: boolean, player: boolean, reach: number, half: number, ref: unknown): void {
    const i = this.threats.length;
    const t = this.pool[i] ?? (this.pool[i] = { x: 0, z: 0, vx: 0, vz: 0, car: false, player: false, reach: 0, half: 0, ref: null });
    t.x = x;
    t.z = z;
    t.vx = vx;
    t.vz = vz;
    t.car = car;
    t.player = player;
    t.reach = reach;
    t.half = half;
    t.ref = ref;
    this.threats.push(t);
  }

  private emit(a: Animal, what: 'hit' | 'flee', impact: number, byPlayer: boolean): void {
    this.d.bus.emit({ type: 'animal', what, kind: a.kind, x: a.x, z: a.z, impact, byPlayer });
  }
}
