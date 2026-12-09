/**
 * What islanders see the player do, into their memory (game/islanderMemory.ts):
 * knocked down by the player (`pedDown`), the nearest few seeing them shoot
 * or carjack, and taken to hospital soon after the player knocked them out
 * (Medics' `admitted`, through `admitted` here). Talk-to notes its own
 * (game/islandTalk.ts). One witness note per person per WITNESS_GAP, so a
 * long burst of fire doesn't pile it on.
 */
import type { EventBus } from '../core/events';
import type { CrowdPed } from './population';
import { DELTA, F_HOSPITAL, F_HURT, F_WITNESS, type IslanderMemory } from './islanderMemory';

/** The knocked-down islander is found within this of the event, m. */
const DOWN_MATCH = 2.5;
/** Witnesses within this, m, the nearest WITNESSES of them. */
const WITNESS_RANGE = 25;
const WITNESSES = 3;
/** The same person notes what they saw at most this often, s. */
const WITNESS_GAP = 20;
/** Taken in within this long of the player knocking them down: the player put them there, s. */
const HOSPITAL_LINK = 240;

export class IslandMemoryHooks {
  /** Sim time each islander was last knocked down by the player, and last noted as a witness. */
  private readonly hurtAt: Float64Array;
  private readonly sawAt: Float64Array;
  private readonly near: CrowdPed[] = [];

  constructor(
    bus: EventBus,
    private readonly crowd: readonly CrowdPed[],
    private readonly memory: IslanderMemory,
    private readonly hour: () => number,
    private readonly now: () => number,
  ) {
    const n = memory.flags.length;
    this.hurtAt = new Float64Array(n).fill(-Infinity);
    this.sawAt = new Float64Array(n).fill(-Infinity);
    bus.on('pedDown', (e) => {
      if (!e.byPlayer || e.isPlayer) return;
      const c = this.downAt(e.x, e.z);
      if (!c) return;
      this.hurtAt[c.islander!] = this.now();
      memory.note(c.islander!, DELTA.hurt, F_HURT, this.hour(), true);
    });
    bus.on('shot', (e) => {
      if (e.byPlayer) this.witness(e.x, e.z);
    });
    bus.on('carjack', (e) => this.witness(e.x, e.z));
  }

  /** Medics took `id` to hospital: the player's doing if they knocked them down lately. */
  admitted(id: number): void {
    if (this.now() - this.hurtAt[id] < HOSPITAL_LINK) this.memory.note(id, DELTA.hospital, F_HOSPITAL, this.hour(), true);
  }

  private downAt(x: number, z: number): CrowdPed | null {
    let best: CrowdPed | null = null;
    let bestD = DOWN_MATCH * DOWN_MATCH;
    for (const c of this.crowd) {
      if (c.islander === undefined || c.agent.mode !== 'down') continue;
      const d = (c.agent.s.x - x) ** 2 + (c.agent.s.z - z) ** 2;
      if (d < bestD) ((bestD = d), (best = c));
    }
    return best;
  }

  private witness(x: number, z: number): void {
    const near = this.near;
    near.length = 0;
    for (const c of this.crowd) {
      if (c.islander === undefined || c.agent.mode === 'down') continue;
      if ((c.agent.s.x - x) ** 2 + (c.agent.s.z - z) ** 2 < WITNESS_RANGE * WITNESS_RANGE) near.push(c);
    }
    near.sort((a, b) => (a.agent.s.x - x) ** 2 + (a.agent.s.z - z) ** 2 - ((b.agent.s.x - x) ** 2 + (b.agent.s.z - z) ** 2));
    const t = this.now();
    for (let i = 0; i < Math.min(WITNESSES, near.length); i++) {
      const id = near[i].islander!;
      if (t - this.sawAt[id] < WITNESS_GAP) continue;
      this.sawAt[id] = t;
      this.memory.note(id, DELTA.witness, F_WITNESS, this.hour());
    }
  }
}
