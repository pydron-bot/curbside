/**
 * Talk-to on Low Key (docs/LOW_KEY.md, *Talking*): on foot next to an
 * islander, the action button (E / Y / the touch door button) says TALK;
 * pressing it opens a Conversation (game/talk.ts) on the talk panel
 * (ui/talkPanel.ts). While it's open they stand and face the player; it
 * closes when either walks off, they're knocked down or start running, or
 * the player gets in a car. A tip costs the player TIP; a threat is a
 * mugging to the police (`mugging` event) whatever comes of it: cash
 * handed over (then they hurry off), a fight, or they run. A fan opens with
 * a gift of cash, once a game day each.
 */
import { Conversation, TIP, type TalkChoice, type TalkTurn } from './talk';
import type { Islander } from './islanders';
import type { TalkBank } from './talkTypes';
import type { CrowdPed } from './population';
import type { Barks } from './barks';
import type { EventBus } from '../core/events';
import type { Lot } from '../world/lowKey';
import { DELTA, F_ROBBED, F_THREATENED, F_TIPPED, type IslanderMemory } from './islanderMemory';
import { scare } from '../systems/crowd';

/** Talk to someone this close, m. */
export const TALK_RANGE = 2.4;
/** Further apart than this and the conversation's over, m. */
const LEAVE_RANGE = 4.5;
/** Someone who won't hand it over squares up this long, s. */
const REFUSE_FIGHT = 10;
/** A last line (bye, a threat's answer) stays up this long before the panel closes, s. */
const LAST_WORD = 2.6;

export interface TalkView {
  /** Open (or refresh) the panel: who, the line, and whether a tip is affordable. */
  show(who: Islander, turn: TalkTurn, canTip: boolean, ended: boolean): void;
  hide(): void;
}

export interface IslandTalkDeps {
  crowd: readonly CrowdPed[];
  people: readonly Islander[];
  lots: readonly Lot[];
  bank: TalkBank;
  barks: Barks;
  /** What they remember of the player (read at the start, written by what happens). */
  memory: IslanderMemory;
  bus: EventBus;
  view: TalkView;
  /** The player: on foot and free to act (not driving, down, arrested, swimming). */
  player(): { x: number; z: number; free: boolean };
  hour(): number;
  cash(): number;
  /** Take `amount` from the player (false if they can't). */
  spend(amount: number): boolean;
  /** Give the player `amount` (with a notice). */
  earn(amount: number): void;
  rand: () => number;
}

export class IslandTalk {
  /** The conversation open, and who with. */
  conversation: Conversation | null = null;
  target: CrowdPed | null = null;
  /** Counting down the last word before the panel closes, s (0: not closing). */
  private closing = 0;
  /** What happens to them once the panel's closed (a threat's outcome). */
  private after: 'none' | 'flee' | 'fight' = 'none';
  /** Conversations had, for tuning. */
  count = 0;
  /** The game day each fan last gave the player something (once a day each). */
  private readonly gifted = new Map<number, number>();

  constructor(private readonly d: IslandTalkDeps) {}

  /** The islander the action button would talk to now, or null. */
  nearest(): CrowdPed | null {
    const pl = this.d.player();
    if (!pl.free) return null;
    let best: CrowdPed | null = null;
    let bestD = TALK_RANGE * TALK_RANGE;
    for (const c of this.d.crowd) {
      if (c.islander === undefined || c.agent.mode !== 'walk' || c.agent.scene || !c.model.root.visible) continue;
      const d = (c.agent.s.x - pl.x) ** 2 + (c.agent.s.z - pl.z) ** 2;
      if (d < bestD) ((bestD = d), (best = c));
    }
    return best;
  }

  /** Distance to `c`, m. */
  distanceTo(c: CrowdPed): number {
    const pl = this.d.player();
    return Math.hypot(c.agent.s.x - pl.x, c.agent.s.z - pl.z);
  }

  get open(): boolean {
    return this.conversation !== null;
  }

  /** Start talking to `c`. */
  start(c: CrowdPed): void {
    if (c.islander === undefined) return;
    this.end();
    const who = this.d.people[c.islander];
    this.target = c;
    const hour = this.d.hour();
    const m = this.d.memory;
    const remembered = { mood: m.mood(who.id, hour), flags: m.flags[who.id] };
    this.conversation = new Conversation(this.d.bank, this.d.people, this.d.lots, who, this.d.rand, remembered);
    this.closing = 0;
    this.after = 'none';
    this.count++;
    this.d.barks.hush(who.id);
    this.hold();
    const canGift = this.gifted.get(who.id) !== m.day;
    const opening = this.conversation.open(hour, canGift);
    if (opening.effect === 'gift') {
      this.gifted.set(who.id, m.day);
      this.d.earn(opening.cash);
    }
    // Talking counts for something, unless they won't.
    if (!this.conversation.ended) m.talked(who.id, hour);
    else this.closing = LAST_WORD;
    this.d.view.show(who, opening, this.d.cash() >= TIP, this.conversation.ended);
  }

  /** The player picked `choice` on the panel. */
  choose(choice: TalkChoice): void {
    const conv = this.conversation;
    const c = this.target;
    if (!conv || !c || this.closing > 0) return;
    const turn = conv.choose(choice, this.d.hour(), this.d.cash());
    const pl = this.d.player();
    switch (turn.effect) {
      case 'tipped':
        if (!this.d.spend(TIP)) return;
        this.d.memory.note(conv.who.id, DELTA.tip, F_TIPPED, this.d.hour());
        break;
      case 'robbed':
        this.d.earn(turn.cash);
        this.d.memory.note(conv.who.id, DELTA.robbed, F_ROBBED, this.d.hour(), true);
        this.d.bus.emit({ type: 'mugging', x: c.agent.s.x, z: c.agent.s.z, robbed: true });
        this.after = 'flee';
        break;
      case 'flee':
        this.d.memory.note(conv.who.id, DELTA.threatened, F_THREATENED, this.d.hour(), true);
        this.d.bus.emit({ type: 'mugging', x: c.agent.s.x, z: c.agent.s.z, robbed: false });
        this.after = 'flee';
        break;
      case 'fight':
        this.d.memory.note(conv.who.id, DELTA.threatened, F_THREATENED, this.d.hour(), true);
        this.d.bus.emit({ type: 'mugging', x: c.agent.s.x, z: c.agent.s.z, robbed: false });
        this.after = 'fight';
        break;
    }
    if (conv.ended) this.closing = LAST_WORD;
    // Runners and fighters don't wait for the panel: they go now, the line stays up a moment.
    if (this.after !== 'none') this.release(pl.x, pl.z);
    this.d.view.show(conv.who, turn, this.d.cash() >= TIP, conv.ended);
  }

  /** The action button while talking: goodbye. */
  bye(): void {
    if (this.closing > 0) this.end();
    else this.choose('bye');
  }

  update(dt: number): void {
    const c = this.target;
    if (!this.conversation || !c) return;
    if (this.closing > 0) {
      this.closing -= dt;
      if (this.closing <= 0) this.end();
      else if (this.after === 'none') this.hold();
      return;
    }
    const pl = this.d.player();
    const a = c.agent;
    const gone = !c.model.root.visible || a.mode !== 'walk' || a.scene || !pl.free || this.distanceTo(c) > LEAVE_RANGE;
    if (gone) this.end();
    else this.hold();
  }

  /** Close the panel and let them go about their day. */
  end(): void {
    const c = this.target;
    if (c && this.after === 'none') c.agent.pause = 0;
    this.conversation = null;
    this.target = null;
    this.closing = 0;
    this.d.view.hide();
  }

  /** Stand still, facing the player. */
  private hold(): void {
    const c = this.target!;
    const pl = this.d.player();
    const a = c.agent;
    a.pause = 0.5;
    a.s.heading = Math.atan2(pl.x - a.s.x, pl.z - a.s.z);
  }

  /** A threat's outcome, acted out: they run, or they come at the player. */
  private release(px: number, pz: number): void {
    const a = this.target!.agent;
    a.pause = 0;
    if (this.after === 'flee') scare(a, px, pz, 6);
    else {
      // They said they'd fight: they do, whatever their street temper (provoke would have the calm run).
      a.cower = 0;
      a.mode = 'fight';
      a.timer = REFUSE_FIGHT;
    }
  }
}
