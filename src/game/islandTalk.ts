/**
 * Talk-to on Low Key (docs/LOW_KEY.md, *Talking*): on foot next to an
 * islander, the action button (E / Y / the touch door button) says TALK;
 * pressing it opens a Conversation (game/talk.ts) on the talk panel
 * (ui/talkPanel.ts). While it's open they stand and face the player; it
 * closes when either walks off, they're knocked down or start running, or
 * the player gets in a car. A tip costs the player TIP; a threat is a
 * mugging to the police (`mugging` event) whatever comes of it: cash
 * handed over (then they hurry off), a fight, or they run. A fan opens with
 * a gift of cash, once a game day each. At the hospital's doors the action
 * button visits a patient instead (`visitable`, `visit`): the same panel,
 * no threats, the first visit of a stay counting for something.
 */
import { Conversation, TIP, type TalkChoice, type TalkShared, type TalkTurn } from './talk';
import { LineMemory } from './lineMemory';
import type { TownNews } from './townNews';
import type { PromptBank } from './playerLines';
import type { Islander, Place } from './islanders';
import type { TalkBank } from './talkTypes';
import type { CrowdPed } from './population';
import type { Barks } from './barks';
import type { EventBus } from '../core/events';
import { DELTA, F_HOSPITAL, F_ROBBED, F_THREATENED, F_TIPPED, type IslanderMemory } from './islanderMemory';
import { scare } from '../systems/crowd';

/** Talk to someone this close, m. */
export const TALK_RANGE = 2.4;
/** Further apart than this and the conversation's over, m. */
const LEAVE_RANGE = 4.5;
/** Someone who won't hand it over squares up this long, s. */
const REFUSE_FIGHT = 10;
/** Visit from this close to the hospital's doors, m; further than VISIT_LEAVE and the visit's over. */
export const VISIT_RANGE = 3.5;
const VISIT_LEAVE = 7;
/** A last line (bye, a threat's answer) stays up this long before the panel closes, s. */
const LAST_WORD = 2.6;

export interface TalkView {
  /**
   * Open (or refresh) the panel: who, the line (and `turn.said`, what the player said), whether a tip is
   * affordable; `visiting`: in hospital (no threats); `labels`: the player's words for each choice now.
   */
  show(who: Islander, turn: TalkTurn, canTip: boolean, ended: boolean, visiting?: boolean, labels?: Readonly<Record<TalkChoice, string>>): void;
  hide(): void;
}

export interface IslandTalkDeps {
  crowd: readonly CrowdPed[];
  people: readonly Islander[];
  places: readonly Place[];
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
  /** Give the player `amount` (with a notice): a mugging's take or a fan's gift. */
  earn(amount: number, why: 'mugging' | 'gift'): void;
  /** The hospital's doors (visiting), or null. */
  hospital?: { x: number; z: number } | null;
  /** Who's in hospital now, and when each gets out (game hours). */
  patients?: () => readonly number[];
  stayOf?: (id: number) => number;
  /** Is `id` afraid of the player just now, and give them a fright (game/islandMemoryHooks.ts)? */
  afraid?: (id: number) => boolean;
  scare?: (id: number) => void;
  /** The town's news, passed on when asked how it's going or what's good. */
  news?: TownNews | null;
  /** The player's words for the choices (game/playerLines.ts), the map's; Low Key's if not given. */
  prompts?: PromptBank;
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
  /** The patient being visited in hospital (no CrowdPed: they're in bed), or -1. */
  visiting = -1;
  /** Per patient, the stay (its discharge) the player last visited them in: the first visit of a stay counts. */
  private readonly visited = new Map<number, number>();
  /** What every conversation shares: what the player has heard lately (so answers don't come round again), the news. */
  private readonly shared: TalkShared;

  constructor(private readonly d: IslandTalkDeps) {
    this.shared = { heard: new LineMemory(), news: d.news ?? null, prompts: d.prompts };
  }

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
    const remembered = { mood: m.mood(who.id, hour), flags: m.flags[who.id], afraid: this.d.afraid?.(who.id) ?? false };
    this.conversation = new Conversation(this.d.bank, this.d.people, this.d.places, who, this.d.rand, remembered, this.shared);
    this.closing = 0;
    this.after = 'none';
    this.count++;
    this.d.barks.hush(who.id);
    this.hold();
    const canGift = this.gifted.get(who.id) !== m.day;
    const opening = this.conversation.open(hour, canGift);
    if (opening.effect === 'gift') {
      this.gifted.set(who.id, m.day);
      this.d.earn(opening.cash, 'gift');
    }
    // Talking counts for something, unless they won't.
    if (!this.conversation.ended) m.talked(who.id, hour);
    else this.closing = LAST_WORD;
    // Too scared to stop: they're off at once, the line left hanging.
    if (opening.effect === 'flee') {
      this.after = 'flee';
      const pl = this.d.player();
      this.release(pl.x, pl.z);
    }
    this.d.view.show(who, opening, this.d.cash() >= TIP, this.conversation.ended, false, this.conversation.labels);
  }

  /**
   * At the hospital's doors on foot: the patient the action button would
   * visit (the one the player put there first, then whoever likes them
   * best), or -1.
   */
  visitable(): number {
    const h = this.d.hospital;
    const pl = this.d.player();
    if (!h || !pl.free || !this.d.patients || (h.x - pl.x) ** 2 + (h.z - pl.z) ** 2 > VISIT_RANGE * VISIT_RANGE) return -1;
    const m = this.d.memory;
    const hour = this.d.hour();
    let best = -1;
    let bestScore = -Infinity;
    for (const id of this.d.patients()) {
      const score = (m.has(id, F_HOSPITAL) ? 1000 : 0) + m.attitudeOf(id, hour);
      if (score > bestScore) ((bestScore = score), (best = id));
    }
    return best;
  }

  /** Visit patient `id` in hospital. */
  visit(id: number): void {
    this.end();
    const who = this.d.people[id];
    const hour = this.d.hour();
    const m = this.d.memory;
    this.conversation = new Conversation(this.d.bank, this.d.people, this.d.places, who, this.d.rand, { mood: m.mood(id, hour), flags: m.flags[id] }, this.shared);
    this.visiting = id;
    this.closing = 0;
    this.after = 'none';
    this.count++;
    const opening = this.conversation.openVisit(hour);
    if (!this.conversation.ended) {
      m.talked(id, hour);
      const stay = this.d.stayOf?.(id) ?? 0;
      if (this.visited.get(id) !== stay) {
        this.visited.set(id, stay);
        m.note(id, DELTA.visit, 0, hour);
      }
    } else this.closing = LAST_WORD;
    this.d.view.show(who, opening, this.d.cash() >= TIP, this.conversation.ended, true, this.conversation.labels);
  }

  /** The player picked `choice` on the panel. */
  choose(choice: TalkChoice): void {
    const conv = this.conversation;
    const c = this.target;
    const visiting = this.visiting >= 0;
    if (!conv || (!c && !visiting) || this.closing > 0) return;
    // No threats at a hospital bed (the panel greys it out).
    if (visiting && choice === 'threaten') return;
    const turn = conv.choose(choice, this.d.hour(), this.d.cash());
    const pl = this.d.player();
    switch (turn.effect) {
      case 'tipped':
        if (!this.d.spend(TIP)) return;
        this.d.memory.note(conv.who.id, DELTA.tip, F_TIPPED, this.d.hour());
        break;
      case 'robbed':
        this.d.earn(turn.cash, 'mugging');
        this.d.memory.note(conv.who.id, DELTA.robbed, F_ROBBED, this.d.hour(), true);
        this.d.bus.emit({ type: 'mugging', x: c!.agent.s.x, z: c!.agent.s.z, robbed: true });
        this.after = 'flee';
        break;
      case 'flee':
        this.d.memory.note(conv.who.id, DELTA.threatened, F_THREATENED, this.d.hour(), true);
        this.d.bus.emit({ type: 'mugging', x: c!.agent.s.x, z: c!.agent.s.z, robbed: false });
        this.after = 'flee';
        break;
      case 'fight':
        this.d.memory.note(conv.who.id, DELTA.threatened, F_THREATENED, this.d.hour(), true);
        this.d.bus.emit({ type: 'mugging', x: c!.agent.s.x, z: c!.agent.s.z, robbed: false });
        this.after = 'fight';
        break;
    }
    if (conv.ended) this.closing = LAST_WORD;
    // Threatened: afraid of the player for a while after (they won't stop to talk again).
    if (turn.effect === 'robbed' || turn.effect === 'flee' || turn.effect === 'fight') this.d.scare?.(conv.who.id);
    // Runners and fighters don't wait for the panel: they go now, the line stays up a moment.
    if (this.after !== 'none') this.release(pl.x, pl.z);
    this.d.view.show(conv.who, turn, this.d.cash() >= TIP, conv.ended, visiting, conv.labels);
  }

  /** The action button while talking: goodbye. */
  bye(): void {
    if (this.closing > 0) this.end();
    else this.choose('bye');
  }

  update(dt: number): void {
    const c = this.target;
    if (!this.conversation) return;
    if (this.closing > 0) {
      this.closing -= dt;
      if (this.closing <= 0) this.end();
      else if (this.after === 'none' && c) this.hold();
      return;
    }
    const pl = this.d.player();
    if (this.visiting >= 0) {
      const h = this.d.hospital;
      if (!pl.free || !h || (h.x - pl.x) ** 2 + (h.z - pl.z) ** 2 > VISIT_LEAVE * VISIT_LEAVE) this.end();
      return;
    }
    if (!c) return;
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
    this.visiting = -1;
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
