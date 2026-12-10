/**
 * Northridge's own scenes (docs/systems/northridge.md *The picks*): the
 * snowplough out on the roads while it snows and after (its beacons are
 * render/northridgeLook.ts's), and hunters in blaze orange in the woods in
 * season, a shot far off now and then (`huntShot`: the wildlife scatters,
 * GameAudio plays it). They never shoot at anyone. Added to CityLife on a
 * country map only (main.ts).
 */
import { IN_PLAY } from '../systems/cityScenes';
import { DayCount, huntersOut, ploughWanted } from '../systems/northridgePicks';
import { SCENE_RANGE, type Scene, type SceneCtx } from './cityLife';
import type { CrowdPed } from './population';
import { labelMembers, type LabelSink } from './debugLabels';
import { streetBody } from './scenes/people';
import { standAt } from './scenes/passersBy';

/** The council's orange. */
export const PLOUGH_PAINT = '#e8782a';
/** A plough this near the player counts as the one out, m. */
const PLOUGH_NEAR = 220;

/** The snowplough: one sent out near the player while it snows and till it's cleared (an ordinary driver: it keeps to the roads). */
export class Ploughs implements Scene {
  readonly island = true;
  readonly kind = 'plough';
  private scan = 0;
  private out = 0;

  constructor(
    private readonly life: SceneCtx,
    private readonly weather: { readonly snow: number; readonly cover: number },
  ) {
    life.clock.define('plough', { every: [25, 50], cap: 1, first: 8, hold: IN_PLAY });
  }

  get running(): number {
    return this.out;
  }

  step(dt: number): void {
    if ((this.scan -= dt) > 0) return;
    this.scan = 2;
    const life = this.life;
    this.out = 0;
    for (const v of life.d.vehicles) if (v.archetype === 'snowplough' && !v.damage.wrecked && life.distance(v.sim.x, v.sim.z) < PLOUGH_NEAR) this.out++;
    if (this.out > 0 || !ploughWanted(this.weather.snow, this.weather.cover) || !life.due('plough', 0)) return;
    if (life.spawnCar('snowplough', PLOUGH_PAINT, 0.5)) life.clock.start('plough', life.now);
    else life.clock.defer('plough', life.now, 6);
  }

  reset(): void {
    this.out = 0;
  }
}

/** Hunters' clothes: olive, a blaze-orange cap and vest (crowdLook: the ball cap and the hi-vis vest in the accent). */
const HUNTER = { shirt: '#4f5a36', pants: '#3a3a2c', accent: '#ff6a10', look: { hair: 0, hat: 2, back: 0, pattern: 4 } };
/** A party of this many, out this long, s. */
const PARTY = [2, 3] as const;
const OUT_FOR = 150;
/** Put down this far from the player (out of view), m; they stroll a few metres now and then. */
const PUT_AT = [28, 44] as const;
const STROLL = 7;
/** A shot far off every this many seconds while they're out, this far from the player, m. */
const SHOT_EVERY = [14, 40] as const;
const SHOT_AT = [70, 120] as const;

interface Hunter {
  c: CrowdPed;
  x: number;
  z: number;
  next: number;
}

export interface HuntDeps {
  /** The game's hour. */
  hour(): number;
  /** Woods a hunter can stand in at (x, z) (the forest's ground, clear of trunks). */
  woods(x: number, z: number): boolean;
}

/** Hunters in the woods in season, by day: a party near the player for a while; distant shots. */
export class Hunters implements Scene {
  readonly island = true;
  readonly kind = 'hunters';
  readonly party: Hunter[] = [];
  private readonly days = new DayCount();
  private until = 0;
  private shotIn = 20;

  constructor(
    private readonly life: SceneCtx,
    private readonly deps: HuntDeps,
  ) {
    life.clock.define('hunters', { every: [60, 140], cap: 1, first: 20, hold: IN_PLAY });
  }

  get running(): number {
    return this.party.length ? 1 : 0;
  }

  /** In season right now (the TEST menu shows it)? */
  get inSeason(): boolean {
    return huntersOut(this.days.day, this.deps.hour());
  }

  step(dt: number): void {
    const life = this.life;
    const open = huntersOut(this.days.step(this.deps.hour()), this.deps.hour());
    if (open && (this.shotIn -= dt) <= 0) {
      const r = life.d.rand;
      this.shotIn = SHOT_EVERY[0] + r() * (SHOT_EVERY[1] - SHOT_EVERY[0]);
      const p = life.d.focus();
      const a = r() * Math.PI * 2, d = SHOT_AT[0] + r() * (SHOT_AT[1] - SHOT_AT[0]);
      life.d.bus.emit({ type: 'huntShot', x: p.x + Math.sin(a) * d, z: p.z + Math.cos(a) * d });
    }
    if (this.party.length) {
      const done = !open || life.now > this.until;
      for (let i = this.party.length - 1; i >= 0; i--) {
        const h = this.party[i];
        const s = h.c.agent.s;
        if (!life.present(h.c)) {
          this.party.splice(i, 1);
          continue;
        }
        // Gone once they're done and out of sight, or left far behind.
        if ((done && !life.inSight(s.x, s.z, 6)) || life.distance(s.x, s.z) > SCENE_RANGE + 30) {
          life.removePed(h.c);
          this.party.splice(i, 1);
          continue;
        }
        if (h.c.agent.mode === 'down' || h.c.agent.mode === 'fight') continue;
        if (life.now > h.next) this.stroll(h);
        standAt(life, h.c, h.x, h.z);
      }
      return;
    }
    if (open && life.due('hunters', 0)) this.start();
  }

  reset(): void {
    for (const h of this.party) if (this.life.present(h.c)) this.life.removePed(h.c);
    this.party.length = 0;
  }

  describe(out: LabelSink): void {
    labelMembers(
      out,
      this.party.map((h) => h.c),
      'HUNTER',
      true,
    );
  }

  /** A party in the woods near the player, out of view; false with no woods there. */
  start(): boolean {
    const life = this.life;
    const r = life.d.rand;
    const p = life.d.focus();
    for (let k = 0; k < 16; k++) {
      const a = r() * Math.PI * 2, d = PUT_AT[0] + r() * (PUT_AT[1] - PUT_AT[0]);
      const x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d;
      if (life.inSight(x, z, 4) || !this.deps.woods(x, z)) continue;
      const n = PARTY[0] + Math.floor(r() * (PARTY[1] - PARTY[0] + 1));
      for (let i = 0; i < n; i++) {
        const hx = x + (r() - 0.5) * 8, hz = z + (r() - 0.5) * 8;
        if (!this.deps.woods(hx, hz)) continue;
        const c = life.addPed(hx, hz, r() * Math.PI * 2, HUNTER, streetBody(life));
        this.party.push({ c, x: hx, z: hz, next: life.now + 4 + r() * 10 });
      }
      if (!this.party.length) continue;
      this.until = life.now + OUT_FOR;
      life.clock.start('hunters', life.now);
      return true;
    }
    life.clock.defer('hunters', life.now, 10);
    return false;
  }

  private stroll(h: Hunter): void {
    const r = this.life.d.rand;
    h.next = this.life.now + 8 + r() * 14;
    const x = h.x + (r() - 0.5) * STROLL * 2, z = h.z + (r() - 0.5) * STROLL * 2;
    if (!this.deps.woods(x, z)) return;
    h.x = x;
    h.z = z;
  }
}

