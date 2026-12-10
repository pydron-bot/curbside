import { describe, expect, it } from 'vitest';
import { BLOCK_SIZE, ROAD_WIDTH } from '../src/world/city';
import { MAX_NODE } from '../src/world/roads';
import { SIGNAL_CYCLE, hasSignals, signalAt, signalPoles } from '../src/world/signals';


describe('the signal cycle', () => {
  it('gives each road green, amber, then red, and never both green', () => {
    const seen = new Set<string>();
    for (let t = 0; t < SIGNAL_CYCLE * 2; t += 0.1) {
      const ns = signalAt(false, t);
      const ew = signalAt(true, t);
      seen.add(`${ns}/${ew}`);
      expect(ns === 'red' || ew === 'red').toBe(true);
    }
    expect(seen).toContain('green/red');
    expect(seen).toContain('red/green');
    expect(seen).toContain('amber/red');
    // A moment of all-red between them.
    expect(seen).toContain('red/red');
    expect(signalAt(false, 1)).toBe('green');
    expect(signalAt(false, 10)).toBe('amber');
    expect(signalAt(true, 13)).toBe('green');
  });

  it('puts a pole on the kerb before every approach of a signalled junction, facing the traffic', () => {
    const poles = signalPoles();
    expect(poles.length).toBeGreaterThan(300);
    for (const p of poles) {
      const ix = Math.round(p.x / BLOCK_SIZE);
      const iz = Math.round(p.z / BLOCK_SIZE);
      expect(hasSignals(ix, iz)).toBe(true);
      // On the pavement beside the road, never in a lane or on the junction.
      const across = Math.min(Math.abs(p.x - ix * BLOCK_SIZE), Math.abs(p.z - iz * BLOCK_SIZE));
      expect(across).toBeGreaterThan(ROAD_WIDTH / 2);
      // Facing back along the road toward the oncoming cars (away from the junction).
      const away = Math.atan2(p.x - ix * BLOCK_SIZE, p.z - iz * BLOCK_SIZE);
      expect(Math.cos(away - p.heading)).toBeGreaterThan(0.5);
    }
    // The outer ring is left to give way.
    expect(hasSignals(MAX_NODE, 0)).toBe(false);
  });
});
