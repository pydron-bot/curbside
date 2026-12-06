/**
 * PIT credit: the player's car shoved another car's rear quarter hard enough
 * to knock its tyres loose (physics.ts collideVehicles reports the spin on
 * the contact), at speed, and the car then really slewed round: PIT_TURN
 * off the way it was pointing before its tyres bit again. Pays once a car
 * per PIT_REPEAT s (a PIT is a few touches in a row); more for a police car.
 * Pure logic, no three.js.
 */
import { wrapAngle } from '../entities/vehicle';

/** The hit knocked the victim at least this loose (VehicleState.spin)... */
export const PIT_MIN_SPIN = 0.5;
/** ...while it was rolling forward at least this fast, m/s (a parked car shunted round is a SMASH, not a PIT)... */
export const PIT_MIN_SPEED = 8;
/** ...and the player's own car this fast, m/s... */
export const PIT_MIN_OWN_SPEED = 8;
/** ...and it turned at least this far (rad, ~70°) while spun out. */
export const PIT_TURN = 1.2;
/** One PIT per car this often, s. */
export const PIT_REPEAT = 4;
/** Extra points for spinning out a police car. */
export const PIT_COP_BONUS = 250;
/** At most this many spins watched at once (a pile-up's extra ones go unpaid). */
const MAX_WATCHED = 4;

/** What PitCredit needs of a car: where it points and how loose its tyres are. */
export interface Spinnable {
  heading: number;
  spin: number;
}

interface Watch<T> {
  car: T;
  /** How far it has turned since (unwrapped), and its heading last step. */
  turned: number;
  last: number;
}

export class PitCredit<T extends object> {
  private readonly paid = new WeakMap<T, number>();
  private readonly watching: Watch<T>[] = [];

  /**
   * A hit by the player's car knocked `victim` loose by `spin` (the
   * contact's report for it): start watching it if it's a PIT in the making.
   */
  hit(victim: T, sim: Spinnable, spin: number, victimSpeed: number, ownSpeed: number, time: number): void {
    if (spin < PIT_MIN_SPIN || victimSpeed < PIT_MIN_SPEED || ownSpeed < PIT_MIN_OWN_SPEED) return;
    if (time - (this.paid.get(victim) ?? -Infinity) < PIT_REPEAT) return;
    if (this.watching.length >= MAX_WATCHED) return;
    for (const w of this.watching) if (w.car === victim) return;
    this.watching.push({ car: victim, turned: 0, last: sim.heading });
  }

  /**
   * Once a step: the cars that have now spun round far enough (each paid
   * once, written to `out`); a car whose tyres bit before it turned is
   * dropped. `simOf` gives a watched car's state.
   */
  step(simOf: (car: T) => Spinnable, time: number, out: T[]): T[] {
    out.length = 0;
    for (let i = this.watching.length - 1; i >= 0; i--) {
      const w = this.watching[i];
      const s = simOf(w.car);
      w.turned += wrapAngle(s.heading - w.last);
      w.last = s.heading;
      if (Math.abs(w.turned) >= PIT_TURN) {
        this.paid.set(w.car, time);
        out.push(w.car);
      } else if (s.spin > 0) continue;
      this.watching.splice(i, 1);
    }
    return out;
  }
}

