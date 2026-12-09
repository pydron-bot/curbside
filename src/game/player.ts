/**
 * The player's state and every transition between on foot, driving and dead,
 * in one place. These used to be loose functions in main.ts that called each
 * other mid-change (explode → hurt → die → exit, then exit again), which is
 * how a car blowing up under a wounded player threw a TypeError, and how a
 * dead player could climb into a car and respawn in it.
 *
 * Rules kept here: you can only get in while alive and on your feet; getting
 * out is a no-op on foot; dying gets you out of the car first; a knock-down
 * never shortens a stun (or death) already running; respawn always lands you
 * on foot. An arrest drags you out of the car and holds you, cuffed on the
 * ground, until release. Each transition emits its GameEvent. Pure logic,
 * no three.js.
 */
import type { EventBus } from '../core/events';
import { createPedState, type PedState } from '../entities/pedestrian';
import { driverDoorPosition, isPoliceArchetype } from '../entities/vehicle';
import { Arsenal } from '../systems/weapons';
import type { Vehicle } from './population';
import { len2 } from '../core/len';

export const MAX_HEALTH = 100;
/** Body armour soaks up damage before health does, up to this much. */
export const MAX_ARMOUR = 100;
/** Out of the fight this long (s), health creeps back up to REGEN_TO at REGEN_RATE per second. */
export const REGEN_DELAY = 6;
export const REGEN_TO = 40;
const REGEN_RATE = 4;
/** Seconds lying "wasted" before respawning. */
export const RESPAWN_SECONDS = 3;
/** Seconds held after an arrest before release at the police station. */
export const BUSTED_SECONDS = 3.5;
/** Your own car blowing up under you: thrown clear, hurt and dazed (once, not also hit by the blast). */
export const OWN_CAR_BLAST_DAMAGE = 35;
const OWN_CAR_THROW_SPEED = 4;
const OWN_CAR_STUN = 2.5;

export type KnockCause = 'vehicle' | 'punch' | 'shot' | 'blast' | 'fire';

export class Player {
  readonly ped: PedState;
  /** Last sim step's ped state, for render interpolation. */
  readonly prev: PedState;
  /** Vehicle being driven, or null when on foot. */
  driving: Vehicle | null = null;
  /** The car last got out of: Population keeps it around rather than recycling it. */
  lastDriven: Vehicle | null = null;
  /** lastDriven was already on fire when they got out: its blast is still their own car going up. */
  leftBurning = false;
  /** Seconds left lying on the ground. */
  stunned = 0;
  punchCooldown = 0;
  health = MAX_HEALTH;
  /** God mode (settings, for testing): hurt() never takes health, the police can't cuff. */
  invulnerable = false;
  /**
   * This life used a cheat (god mode, or anything from the TEST menu): like
   * god mode it earns no CRED and sets no bests or medals. Reset on respawn
   * (to god mode's state: left on, it taints the next life too).
   */
  cheated = false;
  /** Health a life starts with (raised by the shop's TOUGH SKIN upgrade). */
  maxHealth = MAX_HEALTH;
  /** Body armour, 0..MAX_ARMOUR: takes every hit first. Lost on death. */
  armour = 0;
  /** Seconds since the last hit (for the slow regen). */
  sinceHurt = Infinity;
  /** Seconds until respawn while "wasted"; 0 when alive. */
  dead = 0;
  /** Seconds left in custody after an arrest; 0 when free. */
  custody = 0;
  readonly arsenal = new Arsenal();

  constructor(
    private readonly bus: EventBus,
    x: number,
    z: number,
    heading = Math.PI,
  ) {
    this.ped = createPedState(x, z, heading);
    this.prev = { ...this.ped };
  }

  get alive(): boolean {
    return this.dead <= 0;
  }

  /** God mode now, or any cheat earlier this life: the life earns no CRED, bests or medals. */
  get tainted(): boolean {
    return this.cheated || this.invulnerable;
  }

  /** A TEST-menu cheat was used: the rest of this life counts for nothing. */
  markCheated(): void {
    this.cheated = true;
  }

  /** Busted and being held (lying cuffed until release). */
  get arrested(): boolean {
    return this.custody > 0;
  }

  /** Alive and on their feet: free to punch, shoot, get in or out. */
  get ready(): boolean {
    return this.alive && this.stunned <= 0;
  }

  /** Lying on the ground (stunned or dead). */
  get down(): boolean {
    return this.stunned > 0 || this.dead > 0;
  }

  /** Where the player is: their car while driving. */
  get position(): { x: number; z: number; vx: number; vz: number } {
    return this.driving ? this.driving.sim : this.ped;
  }

  /** The floor they're on (a deck's height, else 0), in a car or on foot. */
  get floor(): number {
    return (this.driving ? this.driving.sim.floor : this.ped.floor) ?? 0;
  }

  /** Could they get into a car right now (range and speed are the caller's call)? */
  get canEnter(): boolean {
    return this.ready && this.driving === null;
  }

  /** Get in. Refused while dead, stunned or already driving, or if it's a wreck. */
  enter(v: Vehicle): boolean {
    if (!this.canEnter || v.damage.wrecked) return false;
    this.driving = v;
    this.bus.emit({ type: 'enterVehicle', archetype: v.archetype, police: isPoliceArchetype(v.archetype) || v.police === true });
    return true;
  }

  /**
   * Get out beside the driver's door, moving at (vx, vz) (thrown clear).
   * A no-op on foot. Returns the car left.
   */
  exit(vx = 0, vz = 0): Vehicle | null {
    const v = this.driving;
    if (!v) return null;
    const door = driverDoorPosition(v.sim);
    Object.assign(this.ped, { x: door.x, z: door.z, heading: v.sim.heading, vx, vz, floor: v.sim.floor ?? 0 });
    Object.assign(this.prev, this.ped);
    this.driving = null;
    this.lastDriven = v;
    this.leftBurning = v.damage.burning;
    this.bus.emit({ type: 'exitVehicle', archetype: v.archetype });
    return v;
  }

  /**
   * Put on body armour (a pickup; a shop later). Returns how much was taken,
   * 0 when already full, so a pickup can stay put for later.
   */
  addArmour(amount: number): number {
    const added = Math.max(0, Math.min(amount, MAX_ARMOUR - this.armour));
    this.armour += added;
    return added;
  }

  /**
   * Take damage (not while in custody); armour soaks it up first. Returns
   * true if it killed.
   */
  hurt(amount: number): boolean {
    if (!this.alive || this.arrested || amount <= 0) return false;
    if (this.invulnerable) {
      // God mode: the hit still lands (flash, knockback, regen pause), the health doesn't move.
      this.sinceHurt = 0;
      this.bus.emit({ type: 'playerHurt', amount, health: this.health, armour: this.armour, absorbed: 0 });
      return false;
    }
    const absorbed = Math.min(this.armour, amount);
    this.armour -= absorbed;
    this.health = Math.max(0, this.health - (amount - absorbed));
    this.sinceHurt = 0;
    this.bus.emit({ type: 'playerHurt', amount, health: this.health, armour: this.armour, absorbed });
    if (this.health > 0) return false;
    this.die();
    return true;
  }

  /**
   * Knocked flat for `seconds`, sliding at `push` m/s away from (fromX, fromZ).
   * Never shortens a stun or death already running.
   */
  knockDown(fromX: number, fromZ: number, push: number, seconds: number, cause: KnockCause, byPlayer: boolean): void {
    const wasDown = this.down;
    this.stunned = Math.max(this.stunned, seconds);
    if (this.driving) return;
    const dx = this.ped.x - fromX;
    const dz = this.ped.z - fromZ;
    const d = len2(dx, dz) || 1;
    this.ped.vx = (dx / d) * push;
    this.ped.vz = (dz / d) * push;
    // Bowled over backwards, facing whatever did it (the fall clip lands them on their back);
    // already lying there, they don't spin round.
    if (push > 0 && !wasDown) this.ped.heading = Math.atan2(-dx, -dz);
    this.bus.emit({ type: 'pedDown', x: this.ped.x, z: this.ped.z, cause, byPlayer, isPlayer: true });
  }

  /**
   * The car they're in blew up: thrown clear out of the driver's side, hurt
   * and dazed. The caller skips the ordinary blast damage for them.
   */
  ownCarExploded(): void {
    const v = this.driving;
    if (!v) return;
    // Out first, so dying from the damage below doesn't try to get out again.
    const side = v.sim.heading + Math.PI / 2;
    this.exit(Math.sin(side) * OWN_CAR_THROW_SPEED, Math.cos(side) * OWN_CAR_THROW_SPEED);
    // Thrown clear on their back, facing the car.
    this.ped.heading = side + Math.PI;
    this.prev.heading = this.ped.heading;
    this.stunned = Math.max(this.stunned, OWN_CAR_STUN);
    this.bus.emit({ type: 'pedDown', x: this.ped.x, z: this.ped.z, cause: 'blast', byPlayer: true, isPlayer: true });
    this.hurt(OWN_CAR_BLAST_DAMAGE);
  }

  /**
   * Somebody at the driver's door hauled them out (game/scenes/draggedOut.ts):
   * thrown on the ground beside the car, dazed for `stun` seconds, no harm
   * done. Not while dead or held. Returns the car they lost.
   */
  /**
   * A passer-by gave them a hand up (game/scenes/townsfolkActs.ts): up in
   * `upIn` s at most, `heal` health back. Not when dead, in custody or at
   * the wheel.
   */
  helpedUp(heal: number, upIn: number): void {
    if (!this.alive || this.arrested || this.driving) return;
    if (this.stunned > upIn) this.stunned = upIn;
    this.health = Math.min(this.maxHealth, this.health + heal);
  }

  draggedOut(throwSpeed: number, stun: number): Vehicle | null {
    const v = this.driving;
    if (!v || !this.alive || this.arrested) return null;
    const side = v.sim.heading + Math.PI / 2;
    this.exit(Math.sin(side) * throwSpeed, Math.cos(side) * throwSpeed);
    // On their back, facing the car.
    this.ped.heading = side + Math.PI;
    this.prev.heading = this.ped.heading;
    this.stunned = Math.max(this.stunned, stun);
    this.bus.emit({ type: 'pedDown', x: this.ped.x, z: this.ped.z, cause: 'punch', byPlayer: false, isPlayer: true });
    return v;
  }

  /**
   * Busted: dragged out of the car, weapons taken, held on the ground for
   * BUSTED_SECONDS. Refused while dead or already held. `fine` is the points
   * the run lost, passed on in the 'busted' event.
   */
  arrest(fine = 0): boolean {
    if (!this.alive || this.arrested) return false;
    this.exit();
    this.custody = BUSTED_SECONDS;
    this.stunned = Math.max(this.stunned, BUSTED_SECONDS);
    this.ped.vx = this.ped.vz = 0;
    this.arsenal.clear();
    this.bus.emit({ type: 'busted', fine });
    return true;
  }

  /**
   * Advance timers one sim step. Returns true when it's time to respawn
   * (after dying) or be released (after an arrest; check `arrested` first).
   */
  step(dt: number): boolean {
    // God mode on at any point taints the life, even once it's off again.
    if (this.invulnerable) this.cheated = true;
    this.punchCooldown = Math.max(0, this.punchCooldown - dt);
    // Left alone for a while, a wounded player gets back on their feet a little.
    this.sinceHurt += dt;
    if (this.alive && this.sinceHurt > REGEN_DELAY && this.health < REGEN_TO) {
      this.health = Math.min(REGEN_TO, this.health + REGEN_RATE * dt);
    }
    // Stuns wear off on foot (nobody is stunned at the wheel).
    if (!this.driving && this.stunned > 0) this.stunned = Math.max(0, this.stunned - dt);
    this.arsenal.step(dt);
    if (this.custody > 0) {
      this.custody = Math.max(0, this.custody - dt);
      return this.custody === 0;
    }
    return this.dead > 0 && (this.dead -= dt) <= 0;
  }

  /** Back on your feet at (x, z) with full health (maxHealth) and no armour. Always on foot. */
  respawn(x: number, z: number, heading = Math.PI): void {
    // Restarting (or quitting to the title) at the wheel: get out properly, so
    // everything that follows enter/exit (camera, controls, the body) hears it.
    this.exit();
    this.dead = 0;
    this.custody = 0;
    this.stunned = 0;
    this.punchCooldown = 0;
    this.health = this.maxHealth;
    this.armour = 0;
    this.sinceHurt = Infinity;
    this.cheated = this.invulnerable;
    Object.assign(this.ped, { x, z, vx: 0, vz: 0, heading });
    Object.assign(this.prev, this.ped);
    this.bus.emit({ type: 'respawn' });
  }

  private die(): void {
    this.exit();
    this.dead = RESPAWN_SECONDS;
    this.stunned = Math.max(this.stunned, RESPAWN_SECONDS);
    this.arsenal.clear();
    this.bus.emit({ type: 'playerDied' });
  }
}
