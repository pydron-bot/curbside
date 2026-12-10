import { describe, expect, it } from 'vitest';
import { GANGS } from '../src/game/gangs';
import {
  FLEE_HP,
  RIVALS,
  SKIRMISH_TIME,
  createSkirmish,
  crewOn,
  friendly,
  isGang,
  outcome,
  over,
  playerStrikes,
  runsFor,
} from '../src/systems/turfWar';

describe('turf war: crews and borders', () => {
  it('every district round the gangs\' turf has a crew; the gangs own theirs', () => {
    expect(crewOn('arts')?.id).toBe('vipers');
    expect(isGang(crewOn('arts')!)).toBe(true);
    for (const r of RIVALS) {
      expect(crewOn(r.turf)).toBe(r);
      expect(isGang(r)).toBe(false);
      expect(GANGS.some((g) => g.turf === r.turf)).toBe(false);
    }
    expect(crewOn('residential')).toBe(null);
  });
});

describe('turf war: a skirmish', () => {
  it('the side the player hits turns on them; the other stands with them', () => {
    const s = createSkirmish();
    expect(friendly(s, 0)).toBe(false);
    expect(friendly(s, 1)).toBe(false);
    expect(playerStrikes(s, 0)).toBe(true);
    expect(s.foe).toEqual([true, false]);
    expect(friendly(s, 1)).toBe(true);
    expect(friendly(s, 0)).toBe(false);
    expect(playerStrikes(s, 0)).toBe(false);
    // Hit both and nobody's your friend.
    expect(playerStrikes(s, 1)).toBe(true);
    expect(friendly(s, 1)).toBe(false);
  });

  it('is won by the side left standing', () => {
    expect(outcome(2, 3)).toBe(null);
    expect(outcome(0, 1)).toBe(1);
    expect(outcome(2, 0)).toBe(0);
    expect(outcome(0, 0)).toBe('none');
  });

  it('is over when one side is out, unless the winners have the player to settle with', () => {
    const s = createSkirmish();
    expect(over(s, 2, 2, true, 10)).toBe(false);
    expect(over(s, 2, 0, true, 10)).toBe(true);
    playerStrikes(s, 0);
    // Side 0 won but turned on the player, who's still close: not over yet.
    expect(over(s, 2, 0, true, 10)).toBe(false);
    expect(over(s, 2, 0, false, 10)).toBe(true);
    // The player's side won: over.
    expect(over(s, 0, 2, true, 10)).toBe(true);
    expect(over(s, 0, 0, true, 10)).toBe(true);
    // Called off after its time, whatever.
    expect(over(s, 3, 3, true, SKIRMISH_TIME + 1)).toBe(true);
  });

  it('only the badly hurt run for it', () => {
    expect(runsFor(100, 0)).toBe(false);
    expect(runsFor(FLEE_HP + 1, 0)).toBe(false);
    expect(runsFor(FLEE_HP - 1, 0.1)).toBe(true);
    expect(runsFor(FLEE_HP - 1, 0.9)).toBe(false);
  });
});
