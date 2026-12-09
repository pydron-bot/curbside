/**
 * Low Key's shark: swim too far from the island and a fin comes for you.
 * Out past SHARK_WATERS a menace builds (faster the further out); the fin
 * shows up and circles, tightening, then charges and bites. Back toward the
 * shore the menace ebbs and the fin swims off. Pure: main.ts says where the
 * swimmer is and how far offshore; the hooks raise the events and the bite.
 */

/** Offshore past this, m, the shark takes an interest. */
export const SHARK_WATERS = 45;
/** Back inside this (offshore, m) the menace ebbs. */
const SAFE_WATERS = SHARK_WATERS - 8;
/** The menace at which the fin shows up and starts circling. */
const SHOW_AT = 0.15;
/** Menace per second just past SHARK_WATERS, and extra per metre beyond. */
const MENACE_RATE = 0.12;
const MENACE_PER_METRE = 0.01;
/** Menace lost per second in safe water (or out of the water). */
const EBB_RATE = 0.3;
/** The circle's radius when it shows up and just before it charges, m. */
const CIRCLE_FAR = 16;
const CIRCLE_NEAR = 6;
/** Speeds, m/s. */
const CIRCLE_SPEED = 8;
const CHARGE_SPEED = 13;
const LEAVE_SPEED = 7;
/** Close enough to bite, m. */
const BITE_RANGE = 1.5;
/** Leaving: gone (hidden, reset) after this, s. */
const LEAVE_SECONDS = 4;

export type SharkState = 'away' | 'circling' | 'charging' | 'leaving';

export interface SharkHooks {
  /** It showed up and started circling (a sting, a warning). */
  circling(x: number, z: number): void;
  /** It turned in to attack. */
  charge(x: number, z: number): void;
  /** It caught the swimmer. */
  bite(x: number, z: number): void;
}

export class Shark {
  x = 0;
  z = 0;
  heading = 0;
  state: SharkState = 'away';
  /** 0 calm .. 1 it charges. */
  menace = 0;
  /** How far the fin is up out of the water, 0..1 (drawn by its height). */
  show = 0;
  /** Charging: how far it still has to go, m (Infinity otherwise): the lunge is drawn from it. */
  gap = Infinity;
  /** 1 at the bite, easing back to 0 (the jaws snapping shut, the lunge sinking back). */
  chomp = 0;
  private angle = 0;
  private leaving = 0;

  /**
   * One step. `swimmer` is null when nobody is in the water (driving, ashore,
   * dead); `offshore` is how far out they are, m (≤ 0 on land).
   */
  step(swimmer: { x: number; z: number } | null, offshore: number, dt: number, rand: () => number, hooks: SharkHooks): void {
    const out = swimmer !== null && offshore > SHARK_WATERS;
    if (out) this.menace = Math.min(1, this.menace + dt * (MENACE_RATE + (offshore - SHARK_WATERS) * MENACE_PER_METRE));
    else if (swimmer === null || offshore < SAFE_WATERS) this.menace = Math.max(0, this.menace - dt * EBB_RATE);

    switch (this.state) {
      case 'away':
        if (swimmer && this.menace >= SHOW_AT) {
          this.angle = rand() * Math.PI * 2;
          this.x = swimmer.x + Math.sin(this.angle) * CIRCLE_FAR;
          this.z = swimmer.z + Math.cos(this.angle) * CIRCLE_FAR;
          this.state = 'circling';
          hooks.circling(this.x, this.z);
        }
        break;
      case 'circling': {
        if (!swimmer || this.menace <= 0) {
          this.leave();
          break;
        }
        if (this.menace >= 1) {
          this.state = 'charging';
          hooks.charge(this.x, this.z);
          break;
        }
        const k = (this.menace - SHOW_AT) / (1 - SHOW_AT);
        const r = CIRCLE_FAR + (CIRCLE_NEAR - CIRCLE_FAR) * Math.max(0, k);
        this.angle += (dt * CIRCLE_SPEED) / r;
        this.swimTo(swimmer.x + Math.sin(this.angle) * r, swimmer.z + Math.cos(this.angle) * r, CIRCLE_SPEED * 1.4, dt);
        break;
      }
      case 'charging':
        if (!swimmer) {
          this.leave();
          break;
        }
        this.swimTo(swimmer.x, swimmer.z, CHARGE_SPEED, dt);
        this.gap = Math.hypot(swimmer.x - this.x, swimmer.z - this.z);
        if (this.gap <= BITE_RANGE) {
          this.gap = Infinity;
          this.chomp = 1;
          hooks.bite(this.x, this.z);
          this.menace = 0;
          this.leave();
        }
        break;
      case 'leaving':
        this.leaving -= dt;
        this.x += Math.sin(this.heading) * LEAVE_SPEED * dt;
        this.z += Math.cos(this.heading) * LEAVE_SPEED * dt;
        if (this.leaving <= 0) this.state = 'away';
        break;
    }
    if (this.state !== 'charging') this.gap = Infinity;
    this.chomp = Math.max(0, this.chomp - dt * 1.4);
    const up = this.state === 'circling' || this.state === 'charging' ? 1 : 0;
    this.show += Math.sign(up - this.show) * Math.min(Math.abs(up - this.show), dt * (up ? 1.2 : 0.4));
  }

  private leave(): void {
    this.state = 'leaving';
    this.leaving = LEAVE_SECONDS;
  }

  /** Head for (tx, tz) at up to `speed`, turning the fin to face the way it moves. */
  private swimTo(tx: number, tz: number, speed: number, dt: number): void {
    const dx = tx - this.x;
    const dz = tz - this.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return;
    const step = Math.min(d, speed * dt);
    this.x += (dx / d) * step;
    this.z += (dz / d) * step;
    this.heading = Math.atan2(dx, dz);
  }
}
