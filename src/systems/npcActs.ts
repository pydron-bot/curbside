/**
 * The rules of what the townsfolk do to (and for) the player
 * (docs/systems/npc-actions.md): who drags the player out of their car and
 * what they do next, who helps, warns, grasses or kicks the car in, and
 * what a pickpocket takes. Pure, tested in tests/npcActs.test.ts; the
 * scenes (game/scenes/draggedOut.ts, townsfolkActs.ts, pickpockets.ts) act
 * them out.
 */
import type { DriverTrait } from './driverTraits';
import type { Temper } from '../game/islanders';
import type { Mood } from '../game/islanderMemory';

/** The player's car is this slow (m/s) for someone to reach in through the door; faster and they let go. */
export const DOOR_STILL = 2.2;
/** Stopped this long (s) before someone on the pavement with a grudge makes their move. */
export const STOPPED_FOR = 1.2;
/** At the door this long (s) before the yank: the beat to floor it and get away. */
export const YANK_AFTER = 0.7;

export type DragSource = 'rage' | 'grudge';
/** After the yank: drive off in the player's car, square up to them, or shout and leave. */
export type DragOutcome = 'steal' | 'fight' | 'shout';

/** [steal, fight] odds (the rest shout), a road-rager by trait, someone with a grudge by temper. */
const RAGE: Record<DriverTrait, readonly [number, number]> = {
  hothead: [0.35, 0.45],
  speeder: [0.4, 0.25],
  normal: [0.2, 0.35],
  cautious: [0.05, 0.15],
  distracted: [0.15, 0.25],
};
const GRUDGE: Record<Temper, readonly [number, number]> = {
  grumpy: [0.12, 0.6],
  chatty: [0.05, 0.35],
  friendly: [0.03, 0.25],
  laidback: [0.08, 0.2],
  nervous: [0.02, 0.1],
};

export function dragOutcome(odds: readonly [number, number], canSteal: boolean, rand: () => number): DragOutcome {
  const r = rand();
  if (r < odds[0]) return canSteal ? 'steal' : 'fight';
  return r < odds[0] + odds[1] ? 'fight' : 'shout';
}
export const rageOdds = (trait: DriverTrait): readonly [number, number] => RAGE[trait];
export const grudgeOdds = (temper: Temper): readonly [number, number] => GRUDGE[temper];

/**
 * Does a road-rager who's caught up go for the door? Most do when the
 * player's car is stood still; the cautious and the distracted mostly sit
 * on the horn instead.
 */
const RAGE_DOOR: Record<DriverTrait, number> = { hothead: 0.9, speeder: 0.7, normal: 0.55, cautious: 0.15, distracted: 0.3 };
export const rageGoesForDoor = (trait: DriverTrait, rand: () => number): boolean => rand() < RAGE_DOOR[trait];

/** Someone on the pavement who sees the player stopped: how likely they storm over (by mood and temper; nobody friendly does). */
export function grudgeDragChance(mood: Mood | null, temper: Temper | null): number {
  if (!temper || (mood !== 'hostile' && mood !== 'cold')) return 0;
  const base = { grumpy: 0.7, chatty: 0.35, laidback: 0.25, friendly: 0.15, nervous: 0 }[temper];
  return mood === 'hostile' ? base : base * 0.3;
}

/** Thrown out of the car this fast (m/s), and down this long (s). */
export const DRAG_THROW = 3.2;
export const DRAG_STUN = 1.8;
/** After a fight's begun: swinging this long (s). */
export const DRAG_FIGHT = 10;
/** Got it out of their system: a grudge eases by this. */
export const DRAG_RELIEF = 12;

// --- The good and the bad on the pavement ---------------------------------------

/** Who comes to help the player up: fans and the fond always, the friendly sometimes (a chance), the rest never. */
export function helpChance(mood: Mood | null, temper: Temper | null): number {
  if (mood === 'fan' || mood === 'warm') return 1;
  if (mood === 'hostile' || mood === 'cold') return 0;
  return temper === 'friendly' ? 0.35 : temper === 'chatty' ? 0.15 : 0;
}
/** Health a helping hand gives back, and how short it makes the time on the ground (s at most left). */
export const HELP_HEAL = 12;
export const HELP_UP_IN = 0.3;

/** Warns the player the police are coming: fans and the fond. */
export const warns = (mood: Mood | null): boolean => mood === 'fan' || mood === 'warm';
/** Won't phone in what they saw the player do. */
export const keepsQuiet = (mood: Mood | null): boolean => mood === 'fan' || mood === 'warm';

/** Phones the police on the player on sight: hostile, with something real to report (the flags are checked by the caller), not the nervous. */
export const grasses = (mood: Mood | null, temper: Temper | null): boolean => mood === 'hostile' && temper !== null && temper !== 'nervous';
/** A call takes this long (s) to get through; stop them (knock them down, scare them off) before it does. */
export const GRASS_CALL = [3.5, 5.5] as const;

/** Kicks the player's parked car in: hostile, or cold and grumpy. */
export const vandal = (mood: Mood | null, temper: Temper | null): boolean => mood === 'hostile' || (mood === 'cold' && temper === 'grumpy');
/** Kicks (one a beat), and the damage each does (the car's own hit points). */
export const VANDAL_KICKS = 3;
export const VANDAL_DAMAGE = 7;

/** Joins a fight against the player when it's family or a workmate on the line: everyone bar the nervous, and the fond think twice. */
export function joinsFight(mood: Mood | null, temper: Temper | null): boolean {
  if (temper === null || temper === 'nervous') return false;
  return mood !== 'fan' && mood !== 'warm';
}

/** What a pickpocket lifts: a quarter of the player's cash at most, $15–$80. */
export function pickpocketTake(cash: number, rand: () => number): number {
  if (cash < 15) return 0;
  const most = Math.min(80, Math.max(15, Math.floor(cash * 0.25)));
  return Math.min(cash, Math.round(15 + rand() * (most - 15)));
}
/** Floor the pickpocket within this long (s) and the cash comes back. */
export const PICKPOCKET_CATCH = 25;

// --- More of the same: waves, cheers, gifts, tow calls, payback -------------------

/** Waves at the player going by: fans mostly, the fond now and then. */
export function waveChance(mood: Mood | null): number {
  return mood === 'fan' ? 0.7 : mood === 'warm' ? 0.35 : 0;
}

/** A stunt nearby: cheered by the fond and some easy-going sorts, tutted at by the cold and hostile (most of them). */
export function stuntReaction(mood: Mood | null, temper: Temper | null, rand: () => number): 'cheer' | 'tut' | null {
  if (temper === null) return null;
  const r = rand();
  if (mood === 'fan' || mood === 'warm') return r < 0.85 ? 'cheer' : null;
  if (mood === 'hostile' || mood === 'cold') return r < (temper === 'nervous' ? 0.3 : 0.6) ? 'tut' : null;
  const cheers = { chatty: 0.45, friendly: 0.4, laidback: 0.35, grumpy: 0.05, nervous: 0.15 }[temper];
  if (r < cheers) return 'cheer';
  return r < cheers + (temper === 'grumpy' ? 0.4 : 0.1) ? 'tut' : null;
}

/** Presses a little cash on the player: only fans, and only some of the time. */
export const GIFT_ODDS = 0.35;
export const gives = (mood: Mood | null): boolean => mood === 'fan';
/** What a fan hands over, $10–40. */
export const giftAmount = (rand: () => number): number => 10 + Math.round(rand() * 6) * 5;

/** Has the player's parked car towed: someone cold toward them but not grumpy enough to put the boot in (the hostile kick it). */
export const callsTow = (mood: Mood | null, temper: Temper | null): boolean =>
  temper !== null && (mood === 'hostile' || mood === 'cold') && !vandal(mood, temper);
/** Spent on the phone before the tow truck's sent, s. */
export const TOW_CALL = 4;

/** Out of hospital and after the player who put them there: hostile and not the timid or the kindly (those phone the police). */
export const paysBack = (mood: Mood | null, temper: Temper | null): boolean =>
  mood === 'hostile' && (temper === 'grumpy' || temper === 'chatty' || temper === 'laidback');
/** Swinging this long, s. */
export const PAYBACK_FIGHT = 14;

/** Wanted, with the police about: foes shout them over (a sighting), friends send them the wrong way. */
export const pointsOut = (mood: Mood | null): boolean => mood === 'hostile' || mood === 'cold';
export const misleads = (mood: Mood | null): boolean => mood === 'fan' || mood === 'warm';
