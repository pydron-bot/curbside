import { describe, expect, it } from 'vitest';
import { CrasherBlips } from '../src/game/crasherBlips';
import type { StreetRaces } from '../src/game/scenes/streetRaces';
import type { BlipOptions } from '../src/ui/radar';

function sink() {
  const blips = new Map<string, BlipOptions>();
  return { blips, setBlip: (id: string, o: BlipOptions) => blips.set(id, { ...o }), removeBlip: (id: string) => blips.delete(id) };
}

describe('CrasherBlips on a road graph', () => {
  it('pins the finish line while the player races to it, and drops it after', () => {
    const s = sink();
    const race = { route: [], finish: { x: 120, z: -40, tx: 1, tz: 0, half: 7 }, crasher: { next: 0, out: false, won: false } };
    const races = { crashing: race as unknown, prize: null } as unknown as StreetRaces;
    const b = new CrasherBlips(s, races);
    b.update();
    expect(s.blips.get('raceNext')).toMatchObject({ x: 120, z: -40 });
    (races as unknown as { crashing: unknown }).crashing = null;
    b.update();
    expect(s.blips.has('raceNext')).toBe(false);
  });
});
