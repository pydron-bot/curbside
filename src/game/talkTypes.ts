/**
 * The shape of Low Key's conversations (game/talk.ts): what an islander
 * says when the player talks to them. The words are in game/talkLines.ts.
 */
import type { BarkLine } from './barkTypes';

/**
 * What the line answers.
 * - greet: the player walks up and talks to them (opening line).
 * - chat: the player asks how they're doing.
 * - island: the player asks about the island (a tip, gossip, local lore; may name {spot}).
 * - about: the player asks who they know; they talk about {name2} (filtered by `rel`).
 * - work: the player asks about their work (only people with a job: `worker: true` lines).
 * - idle: the same question to someone without a job (retired, between jobs, a tourist on holiday).
 * - tipped: the player gives them $20.
 * - comply: the player threatens them and they hand over {cash}.
 * - refuse: threatened, they square up for a fight.
 * - flee: threatened, they back off and run (maybe to call the cops).
 * - bye: the player ends the conversation.
 * Opening lines that remember the player (game/islanderMemory.ts), in place of greet:
 * - greetAgain: they've talked before; neutral.
 * - greetFond: they like the player (tipped them, friendly chats).
 * - greetGrudge: they don't (mugged, threatened, hurt by them, or heard about it from family or coworkers) but will still talk.
 * - refuseTalk: they really don't: one line and they walk off (the conversation ends).
 * - scared: the player shot at them, hurt or threatened them minutes ago; one panicked line and they run.
 * - complyAgain: threatened by the player who robbed them before, they hand over {cash} again, bitterly.
 * Visiting someone in hospital (the player at its doors):
 * - visit: the patient's opening, glad of the company (or just bored).
 * - visitGrudge: the patient the player put there, cold about it ("come to finish the job?").
 * - gift: a fan's opening, once a game day: they press {cash} on the player (a drink, a tip, "for luck").
 */
export type TalkCue = 'greet' | 'chat' | 'island' | 'about' | 'work' | 'idle' | 'tipped' | 'comply' | 'refuse' | 'flee' | 'bye' | 'greetAgain' | 'greetFond' | 'greetGrudge' | 'refuseTalk' | 'complyAgain' | 'gift' | 'visit' | 'visitGrudge' | 'scared';

export const TALK_CUES: readonly TalkCue[] = ['greet', 'chat', 'island', 'about', 'work', 'idle', 'tipped', 'comply', 'refuse', 'flee', 'bye', 'greetAgain', 'greetFond', 'greetGrudge', 'refuseTalk', 'complyAgain', 'gift', 'visit', 'visitGrudge', 'scared'];

/** How the speaker knows the person they talk about. */
export type TalkRel = 'family' | 'coworker' | 'neighbor';

/**
 * A line: a bark line (temper, role, hours, worker; fill-ins {first},
 * {job}, {place}, {time}) plus, for `about`, the relation it fits. More
 * fill-ins here: {spot} a place on the island ("SHRIMP HUT", "the marina"),
 * {name2} the other person's first name, {job2} their job title alone,
 * {cash} the dollars handed over ("$35").
 */
export interface TalkLine extends BarkLine {
  rel?: TalkRel;
}

export type TalkBank = Record<TalkCue, readonly TalkLine[]>;
