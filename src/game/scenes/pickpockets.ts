/**
 * A pickpocket (docs/systems/npc-actions.md). Every few minutes, with the
 * player on foot and some cash on them, a passer-by who's no friend of theirs
 * strolls up, brushes past and lifts a little (systems/npcActs.ts
 * pickpocketTake), then runs. Someone nearby who saw it calls it out (the
 * `pickpocketed` bark). Floor the thief within PICKPOCKET_CATCH and the cash
 * comes back (nobody calls that in: Witnesses asks isThief); let them go and
 * it's gone. Knock them down or get in a car before they reach you and
 * nothing's taken.
 */
import { LOUD } from '../../systems/cityScenes';
import { scare } from '../../systems/crowd';
import { PICKPOCKET_CATCH, pickpocketTake } from '../../systems/npcActs';
import type { CrowdPed } from '../population';
import type { Scene, SceneCtx } from '../cityLife';
import type { LabelSink } from '../debugLabels';
import { handBack } from './people';
import { passer } from './passersBy';
import { len2 } from '../../core/len';

/** The thief starts this far from the player, m. */
const START = [6, 25] as const;
/** Close enough to lift it, m. */
const LIFT_AT = 1.1;
/** Never got close (the player kept moving): given up after this long, s. */
const APPROACH_FOR = 15;
/** Someone who saw it calls out from within this far, m. */
const CALL_OUT = 14;

interface Lift {
  thief: CrowdPed;
  phase: 'approach' | 'run';
  timer: number;
  /** What they took. */
  amount: number;
  /** The player knocked them down. */
  caught: boolean;
}

export class Pickpockets implements Scene {
  /** Runs on Low Key too. */
  readonly island = true;
  readonly kind = 'pickpocket';
  /** How each ended (tests, __ub). */
  readonly ended = { lifted: 0, caught: 0, foiled: 0 };
  lift: Lift | null = null;
  private scan = 0;

  constructor(private readonly life: SceneCtx) {
    life.clock.define('pickpocket', { every: [180, 360], cap: 1, first: 150, hold: LOUD });
    life.d.bus.on('pedDown', (e) => {
      if (e.byPlayer && !e.isPlayer && this.isThief(e.x, e.z)) this.lift!.caught = true;
    });
  }

  get running(): number {
    return this.lift ? 1 : 0;
  }

  step(dt: number): void {
    const life = this.life;
    const l = this.lift;
    if (l) {
      l.timer += dt;
      if (!this.stepLift(l)) this.end(l);
      return;
    }
    if ((this.scan -= dt) > 0) return;
    this.scan = 1;
    if (!life.due('pickpocket', 0)) return;
    if (this.begin()) life.clock.start('pickpocket', life.now);
    else life.clock.defer('pickpocket', life.now, 10);
  }

  /** Is the one knocked down at (x, z) a pickpocket on the run (nobody calls that in)? */
  isThief(x: number, z: number): boolean {
    const l = this.lift;
    if (!l || l.phase !== 'run') return false;
    const s = l.thief.agent.s;
    return len2(s.x - x, s.z - z) < 2.5;
  }

  /** Debug (__ub, TEST menu): one now, if anyone's about. */
  force(): boolean {
    return !this.lift && this.begin();
  }

  private begin(): boolean {
    const life = this.life;
    const d = life.d;
    const p = d.player;
    if (p.driving || !p.ready || p.arrested || !d.cash || !d.spend || d.cash() < 15) return false;
    const folk = d.folk;
    const at = p.ped;
    for (const c of d.population.crowd) {
      if (!passer(c)) continue;
      const r = len2(c.agent.s.x - at.x, c.agent.s.z - at.z);
      if (r < START[0] || r > START[1]) continue;
      // Not one of the player's friends.
      const mood = folk?.mood(c) ?? null;
      if (mood === 'warm' || mood === 'fan') continue;
      life.borrow(c);
      c.agent.march = true;
      this.lift = { thief: c, phase: 'approach', timer: 0, amount: 0, caught: false };
      return true;
    }
    return false;
  }

  /** One step; false once it's over. */
  private stepLift(l: Lift): boolean {
    const life = this.life;
    const d = life.d;
    const p = d.player;
    const c = l.thief;
    const a = c.agent;
    if (!life.present(c)) return false;
    if (l.phase === 'approach') {
      if (a.mode === 'down' || a.mode === 'flee' || a.mode === 'fight' || !a.scene) {
        this.ended.foiled++;
        return false;
      }
      if (p.driving || !p.alive || p.arrested || l.timer > APPROACH_FOR) return false;
      life.walkTo(c, p.ped.x, p.ped.z);
      if (len2(p.ped.x - a.s.x, p.ped.z - a.s.z) > LIFT_AT) return true;
      // Brushed past: lifted.
      const amount = pickpocketTake(d.cash!(), d.rand);
      if (amount <= 0 || !d.spend!(amount, 'PICKPOCKETED')) return false;
      l.amount = amount;
      l.phase = 'run';
      l.timer = 0;
      a.march = false;
      life.unfight(c);
      a.mode = 'walk';
      scare(a, p.ped.x, p.ped.z, PICKPOCKET_CATCH);
      d.bus.emit({ type: 'pickpocketed', x: a.s.x, z: a.s.z, amount, back: false });
      this.ended.lifted++;
      this.callOut(c);
      return true;
    }
    // On the run: floored by the player, the cash comes back.
    if (a.mode === 'down') {
      if (l.caught) {
        d.reward?.(l.amount, 'POCKET BACK');
        d.bus.emit({ type: 'pickpocketed', x: a.s.x, z: a.s.z, amount: l.amount, back: true });
        this.ended.caught++;
      }
      return false;
    }
    return l.timer < PICKPOCKET_CATCH && a.mode === 'flee';
  }

  /** Someone who saw it shouts after them. */
  private callOut(thief: CrowdPed): void {
    const folk = this.life.d.folk;
    if (!folk) return;
    const s = thief.agent.s;
    for (const c of this.life.d.population.crowd) {
      if (c === thief || c.islander === undefined || !passer(c)) continue;
      if (len2(c.agent.s.x - s.x, c.agent.s.z - s.z) > CALL_OUT) continue;
      if (folk.say(c, 'pickpocketed', true)) return;
    }
  }

  private end(l: Lift): void {
    this.lift = null;
    l.thief.agent.march = false;
    handBack(this.life, l.thief);
  }

  reset(): void {
    if (this.lift) this.end(this.lift);
  }

  describe(out: LabelSink): void {
    const l = this.lift;
    if (!l || !this.life.present(l.thief)) return;
    out.ped(l.thief, l.phase === 'approach' ? 'PICKPOCKET (closing in)' : `PICKPOCKET ($${l.amount}, running)`, 'people');
  }
}
