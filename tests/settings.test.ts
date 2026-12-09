import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/core/settings';

describe('settings: sanitising what was stored', () => {
  it('anything that is not an object gives the defaults', () => {
    for (const raw of [null, undefined, 42, 'quality', [1, 2, 3], true, NaN]) {
      expect(sanitizeSettings(raw)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('the result is a copy, never the defaults themselves', () => {
    const s = sanitizeSettings(null);
    s.masterVolume = 0;
    expect(DEFAULT_SETTINGS.masterVolume).toBe(0.8);
  });

  it('valid settings come through unchanged', () => {
    const stored = {
      masterVolume: 0,
      sfxVolume: 1,
      musicVolume: 0.25,
      ignoreSilentSwitch: false,
      quality: 'low',
      steering: 'classic',
      leftHanded: true,
      haptics: false,
      perfOverlay: 'full',
      destruction: 'desktop',
      character: 'female',
      godMode: false,
      testTools: true,
      debugLabels: true,
      scanner: false,
      screenFilter: true,
      view: 'angled',
    };
    expect(sanitizeSettings(stored)).toEqual(stored);
  });

  it('an unknown view falls back to the overhead one', () => {
    expect(sanitizeSettings({ view: 'sideways' }).view).toBe('overhead');
  });

  it('unknown preset and steering names fall back to the defaults', () => {
    const s = sanitizeSettings({ quality: 'ultra', steering: 'tank', leftHanded: true });
    expect(s.quality).toBe('auto');
    expect(s.steering).toBe('directional');
    expect(s.leftHanded).toBe(true);
    for (const bad of [null, 3, {}, ['low'], 'toString', '__proto__']) {
      expect(sanitizeSettings({ quality: bad }).quality).toBe('auto');
      expect(sanitizeSettings({ steering: bad }).steering).toBe('directional');
    }
  });

  it('volumes must be finite numbers and are clamped to 0..1', () => {
    const s = sanitizeSettings({ masterVolume: NaN, sfxVolume: '0.3', musicVolume: Infinity });
    expect(s.masterVolume).toBe(DEFAULT_SETTINGS.masterVolume);
    expect(s.sfxVolume).toBe(DEFAULT_SETTINGS.sfxVolume);
    expect(s.musicVolume).toBe(DEFAULT_SETTINGS.musicVolume);
    const c = sanitizeSettings({ masterVolume: 2, sfxVolume: -1, musicVolume: null });
    expect(c.masterVolume).toBe(1);
    expect(c.sfxVolume).toBe(0);
    expect(c.musicVolume).toBe(DEFAULT_SETTINGS.musicVolume);
  });

  it('test tools and debug labels are off by default and must be booleans', () => {
    expect(DEFAULT_SETTINGS.testTools).toBe(false);
    expect(DEFAULT_SETTINGS.debugLabels).toBe(false);
    for (const bad of ['true', 1, null, {}]) {
      expect(sanitizeSettings({ testTools: bad }).testTools).toBe(false);
      expect(sanitizeSettings({ debugLabels: bad }).debugLabels).toBe(false);
    }
    expect(sanitizeSettings({ debugLabels: true }).debugLabels).toBe(true);
  });

  it('the neon filter is off by default and must be a boolean', () => {
    expect(DEFAULT_SETTINGS.screenFilter).toBe(false);
    for (const bad of ['true', 1, null, {}]) expect(sanitizeSettings({ screenFilter: bad }).screenFilter).toBe(false);
    expect(sanitizeSettings({ screenFilter: true }).screenFilter).toBe(true);
  });

  it('the police scanner is on by default and must be a boolean', () => {
    expect(DEFAULT_SETTINGS.scanner).toBe(true);
    for (const bad of ['false', 0, null, {}]) expect(sanitizeSettings({ scanner: bad }).scanner).toBe(true);
    expect(sanitizeSettings({ scanner: false }).scanner).toBe(false);
  });

  it('god mode is never read back: saved on, the next launch takes damage and can be busted', () => {
    // The owner's report: god mode left on from an earlier session, "no damage" and "can't arrest me".
    expect(sanitizeSettings({ godMode: true, testTools: true }).godMode).toBe(false);
    expect(sanitizeSettings({ godMode: true, testTools: false }).godMode).toBe(false);
    expect(sanitizeSettings({ godMode: true }).godMode).toBe(false);
    // The TEST menu stays as the player chose (god mode alone no longer turns it on).
    expect(sanitizeSettings({ godMode: true, testTools: true }).testTools).toBe(true);
    expect(sanitizeSettings({ godMode: true }).testTools).toBe(false);
  });

  it('switches must be booleans', () => {
    const s = sanitizeSettings({ haptics: 'false', leftHanded: null, ignoreSilentSwitch: false, testTools: 1 });
    expect(s.haptics).toBe(true);
    expect(s.testTools).toBe(false);
    expect(s.leftHanded).toBe(false);
    expect(s.ignoreSilentSwitch).toBe(false);
    expect(sanitizeSettings({ debugLabels: 'on' }).debugLabels).toBe(false);
    expect(sanitizeSettings({ debugLabels: true }).debugLabels).toBe(true);
  });

  it("garbage JSON's values all fall back, one field at a time", () => {
    const s = sanitizeSettings(JSON.parse('{"masterVolume":"loud","quality":7,"steering":true,"haptics":0,"sfxVolume":0.4}'));
    expect(s).toEqual({ ...DEFAULT_SETTINGS, sfxVolume: 0.4 });
  });

  it("a newer build's unknown keys are carried through, so writing back keeps them", () => {
    const s = sanitizeSettings({ quality: 'medium', subtitles: true, hud: { scale: 1.2 } });
    expect(s.quality).toBe('medium');
    expect(JSON.parse(JSON.stringify(s))).toMatchObject({ subtitles: true, hud: { scale: 1.2 } });
  });

  it('a key that names something on Object.prototype is not carried into it', () => {
    const s = sanitizeSettings(JSON.parse('{"__proto__":{"polluted":true},"constructor":1}'));
    expect(Object.getPrototypeOf(s)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(s).toEqual(DEFAULT_SETTINGS);
  });

  it('the perf overlay must be a known mode', () => {
    for (const mode of ['off', 'fps', 'full'] as const) expect(sanitizeSettings({ perfOverlay: mode }).perfOverlay).toBe(mode);
    for (const bad of [true, 1, 'FULL', 'debug', null, {}]) expect(sanitizeSettings({ perfOverlay: bad }).perfOverlay).toBe('off');
  });

  it('the destruction test must be a known mode, and is off by default', () => {
    expect(DEFAULT_SETTINGS.destruction).toBe('off');
    for (const mode of ['off', 'auto', 'phone', 'desktop'] as const) expect(sanitizeSettings({ destruction: mode }).destruction).toBe(mode);
    for (const bad of [true, 1, 'DESKTOP', 'tablet', null, {}, undefined]) expect(sanitizeSettings({ destruction: bad }).destruction).toBe('off');
    expect(sanitizeSettings({ quality: 'low' }).destruction).toBe('off');
  });

  it('the old Show FPS switch becomes the one-line overlay', () => {
    expect(sanitizeSettings({ showFps: true }).perfOverlay).toBe('fps');
    expect(sanitizeSettings({ showFps: false }).perfOverlay).toBe('off');
    expect(sanitizeSettings({ showFps: 1 }).perfOverlay).toBe('off');
    // Once a mode is saved it wins over the legacy switch that is carried along.
    expect(sanitizeSettings({ showFps: true, perfOverlay: 'off' }).perfOverlay).toBe('off');
    expect(sanitizeSettings({ showFps: true, perfOverlay: 'full' }).perfOverlay).toBe('full');
    // A bad mode still falls back to what the legacy switch said.
    expect(sanitizeSettings({ showFps: true, perfOverlay: 'huge' }).perfOverlay).toBe('fps');
  });

  it('settings from before steering and left-handed play fill in the defaults', () => {
    const s = sanitizeSettings({ masterVolume: 0.6, sfxVolume: 0.7, musicVolume: 0.1, quality: 'high', haptics: false });
    expect(s).toEqual({
      ...DEFAULT_SETTINGS,
      masterVolume: 0.6,
      sfxVolume: 0.7,
      musicVolume: 0.1,
      quality: 'high',
      haptics: false,
    });
  });
});
