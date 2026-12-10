/**
 * The shape of Low Key's barks (game/barks.ts): the one-liners islanders say
 * over their heads. The words are in game/barkLines.ts.
 */
import type { IslanderRole, Temper } from './islanders';

/**
 * What prompted a bark.
 * - hello: the player, on foot, stops near them (a greeting, by time of day).
 * - smalltalk: the same, when they've already said hello (island life, their job, the bridges).
 * - speeding: the player's car tears past close by.
 * - nearMiss: they had to leap clear of the player's car.
 * - bumped: the player walked into them.
 * - wanted: the player has police after them and walks past.
 * - gunfire: shots nearby.
 * - carjack: they saw the player pull someone out of a car.
 * - hurt: getting up after the player knocked them down.
 * - fleeing: running from danger.
 * - rain: it's raining and the player stops near them.
 * - admire: the player drives up in a flash car (sports, muscle, limo).
 * Remembering the player (game/islanderMemory.ts), when they see them again:
 * - grudge: they don't like the player (heard about them, saw them at it, were threatened).
 * - fond: they like the player (tipped, chatted, friendly).
 * - robbedBy: the player mugged them.
 * - hospitalBy: the player put them in hospital.
 * Acting on it (scenes/townsfolkActs.ts and scenes/draggedOut.ts):
 * - dragOut: yanking the player out of their own car at a light (road rage, a grudge).
 * - joinFight: piling in because the player is fighting their family or workmate.
 * - helpUp: helping the player up after they were knocked down (kindly, or fond of them).
 * - warnCops: tipping the player off that police are close while they're wanted (fond).
 * - snitch: on the phone to the police about the player, loud enough to hear (grudge).
 * - vandal: kicking or keying the player's parked car (grudge).
 * - pickpocketed: calling out a stranger who just lifted the player's cash.
 * - wave: waving at the player as they pass (fond).
 * - cheer / tut: the player pulled off a stunt nearby (fond or neutral cheer; cold or hostile tut).
 * - gift: pressing a little cash on the player (a fan).
 * - towCall: on the phone to have the player's parked car towed (a grudge, too timid to kick it in).
 * - payback: out of hospital and coming for the player who put them there.
 * - liftAsk / liftThanks: a fan waving the player's car down for a lift home, and paying for it (modes/liftMode.ts).
 * - pointOut: the player's wanted and a foe shouts for the police nearby (a sighting).
 * - wrongWay: the player's wanted and a fan sends the police off the other way.
 * - discharged: just out of hospital (anyone sent there), seeing the player; hospitalBy instead if it was the player's doing.
 */
export type BarkCue = 'hello' | 'smalltalk' | 'speeding' | 'nearMiss' | 'bumped' | 'wanted' | 'gunfire' | 'carjack' | 'hurt' | 'fleeing' | 'rain' | 'admire' | 'grudge' | 'fond' | 'robbedBy' | 'hospitalBy' | 'dragOut' | 'joinFight' | 'helpUp' | 'warnCops' | 'snitch' | 'vandal' | 'pickpocketed' | 'wave' | 'cheer' | 'tut' | 'gift' | 'towCall' | 'payback' | 'liftAsk' | 'liftThanks' | 'pointOut' | 'wrongWay' | 'discharged';

export const BARK_CUES: readonly BarkCue[] = ['hello', 'smalltalk', 'speeding', 'nearMiss', 'bumped', 'wanted', 'gunfire', 'carjack', 'hurt', 'fleeing', 'rain', 'admire', 'grudge', 'fond', 'robbedBy', 'hospitalBy', 'dragOut', 'joinFight', 'helpUp', 'warnCops', 'snitch', 'vandal', 'pickpocketed', 'wave', 'cheer', 'tut', 'gift', 'towCall', 'payback', 'liftAsk', 'liftThanks', 'pointOut', 'wrongWay', 'discharged'];

/**
 * One line. Left out, `temper` and `role` mean anyone may say it; `hours`
 * limits it to a part of the day ([from, to), may run past 24).
 *
 * Fill-ins: {first} the speaker's first name, {job} their job title alone
 * ("Bartender", "Retired", "On holiday"), {place} where they work ("LOW TIDE
 * BAR", "the marina"; only use it on lines with `worker: true`), {time}
 * "morning" / "afternoon" / "evening" / "night".
 */
export interface BarkLine {
  text: string;
  temper?: Temper;
  role?: IslanderRole;
  hours?: readonly [number, number];
  /** Only someone with a job says it (it uses {place}, or talks about work). */
  worker?: boolean;
  /** Only said out in the country (`Barks.country`): Northridge's hikers and verge walkers. */
  country?: boolean;
}

export type BarkBank = Record<BarkCue, readonly BarkLine[]>;
