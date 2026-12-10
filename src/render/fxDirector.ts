/**
 * The juice: turns what the simulation reports (crashes, shots, explosions,
 * knockouts, pickups, combos) into effects, camera jolts, hit-stop and flashes,
 * and runs the per-frame driving effects, body motion and weather. main.ts
 * creates one, calls simScale() to slow the sim on big moments, and update()
 * once per frame; everything else arrives over the event bus.
 *
 * Budget: all of it draws in 5 calls at most (fire, smoke, debris, ground
 * marks, rain), fake lights go into the shared glow mesh, and nothing here
 * allocates per frame.
 */
import { Vector2, type Scene, type WebGLRenderer } from 'three';
import type { EventBus, EventOf } from '../core/events';
import type { VehicleControls } from '../entities/vehicle';
import type { CrowdPed, Vehicle } from '../game/population';
import { MAX_COMBO } from '../systems/score';
import { STAMPS, type StampTone } from '../systems/stamps';
import type { WeaponKind } from '../systems/weapons';
import type { City, Rect } from '../world/city';
import type { PickupKind } from '../world/pickups';
import { FxOverlay } from '../ui/fxOverlay';
import { LEAD_CAR, LEAD_FOOT, type CameraRig } from './cameraRig';
import type { Effects, Rgb, TracerKind } from './effects';
import { DrivingFx } from './fxDriving';
import { HitStop } from './fxMotion';
import { Rain, WeatherCycle } from './fxWeather';
import { GLOW, type GlowSprites } from './glowSprites';
import { heliAltitude, overGround } from './heliModel';
import type { Look } from './look';
import { getDevice, getQuality } from './quality';
import { worldUniforms } from './shaderLib';
import { len2 } from '../core/len';

/** Matches main.ts: cars and people inside this take blast damage. */
const BLAST_RADIUS = 9;
/** On foot with a gun out, the camera rises this much to show more of the fight, m (more on a 16:9 desktop). */
const ARMED_LIFT = getDevice().handheld ? 5 : 7;
/** Shot at or punched recently: lift a little even with bare fists. */
const FIGHT_LIFT = 3.5;
const FIGHT_SECONDS = 4;
/** Smoke over the player on foot thins within about this radius, m. */
const SEE_THROUGH = 2.8;
/** Where crash sparks, flares and chips start, m: just over a car's roof. */
const CRASH_Y = 1.6;
/** A taser's wires show this long on a hit (crackling while the current runs), on a miss just a flick, s. */
const TASER_WIRE_SECONDS = 0.8;
const TASER_WIRE_MISS = 0.25;

/** What the director needs from the player (the game's Player fits). */
export interface FxPlayer {
  driving: Vehicle | null;
  readonly ped: { x: number; z: number; heading: number };
  readonly arsenal: { current: WeaponKind | null };
  readonly alive: boolean;
}

export interface FxDeps {
  bus: EventBus;
  effects: Effects;
  rig: CameraRig;
  look: Look;
  renderer: WebGLRenderer;
  scene: Scene;
  vehicles: ReadonlyArray<Vehicle>;
  crowd: ReadonlyArray<CrowdPed>;
  player: FxPlayer;
  playerModel: { flash(seconds?: number): void };
  score: { driftPoints: number };
  city: City;
  overlayParent: HTMLElement;
  audio?: { setRain(amount: number): void };
  /**
   * Where a shot's muzzle really is (the end of the barrel in the shooter's
   * hand, `out` in world space), or false to keep the shot's own point
   * (taser darts too).
   */
  muzzle?: (e: Pick<EventOf<'shot'>, 'x' | 'z' | 'dirX' | 'dirZ' | 'driveBy'>, out: { x: number; y: number; z: number }) => boolean;
  /**
   * The colour (linear, into `out`) of the wall a carless blast is about to
   * breach (the destruction test), or false: it throws lumps of that wall
   * instead of car panels.
   */
  blastPaint?: (e: EventOf<'explosion'>, out: Rgb) => boolean;
}

/** A stamp's edge flash, by its ink (ui/stamp.css). */
const STAMP_FLASH: Record<StampTone, string> = {
  mayhem: 'rgb(255 77 58 / 0.75)',
  hero: 'rgb(46 230 255 / 0.7)',
  law: 'rgb(127 168 255 / 0.7)',
};
/** The beat the stamp lands on: the sim freezes while it slams down (its CSS hits full size at ~0.17 s). */
const STAMP_FREEZE = 0.12;

const PICKUP_COLOUR: Record<PickupKind, Rgb> = {
  health: { r: 0.35, g: 1, b: 0.45 },
  armour: { r: 0.3, g: 0.8, b: 1 },
  ammo: { r: 1, g: 0.85, b: 0.3 },
  pistol: { r: 1, g: 0.78, b: 0.3 },
  smg: { r: 1, g: 0.65, b: 0.2 },
  shotgun: { r: 1, g: 0.5, b: 0.2 },
  grenade: { r: 0.6, g: 1, b: 0.35 },
  molotov: { r: 1, g: 0.5, b: 0.15 },
  rocket: { r: 0.9, g: 0.35, b: 1 },
  horn: { r: 1, g: 0.4, b: 0.75 },
  taser: { r: 0.5, g: 0.55, b: 1 },
  stinger: { r: 0.8, g: 0.88, b: 1 },
  smoke: { r: 0.75, g: 0.82, b: 0.88 },
  charge: { r: 1, g: 0.23, b: 0.18 },
};

export class FxDirector {
  readonly driving: DrivingFx;
  readonly weather = new WeatherCycle();
  readonly rain = new Rain();
  readonly hitStop = new HitStop();
  readonly overlay: FxOverlay;
  /** Exposure flash above 1 (explosions), decays in ~120 ms. */
  private flash = 0;
  private playing = false;
  private realTime = 0;
  private lastCombat = -Infinity;
  private lastBoomKick = -Infinity;
  private lastShot: TracerKind = 'pistol';
  /** The last shot's muzzle, moved to the barrel in hand: its tracers start there too. */
  private readonly muzzleAt = { x: 0, y: 0, z: 0 };
  private readonly shotFrom = { x: NaN, z: NaN };
  /** Real seconds until a big jump's slow motion starts (near the top of the arc). */
  private slowMoIn = 0;
  private slowMoFor = 0;
  /** The player's nitro is burning (exhaust flames each frame). */
  private boosting = false;
  private exhaustDebt = 0;
  private readonly paint: Rgb = { r: 0, g: 0, b: 0 };
  private readonly view: Rect = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
  private readonly size = new Vector2();
  private readonly reduced: MediaQueryList | null;

  constructor(private readonly d: FxDeps) {
    this.driving = new DrivingFx(d.effects);
    this.overlay = new FxOverlay(d.overlayParent);
    d.scene.add(this.rain.mesh);
    d.look.addGlowSource((glows, view) => this.drawGlows(glows, view));
    // Respect "reduce motion": a gentler camera.
    this.reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    const applyReduced = () => (d.rig.reducedMotion = this.reduced?.matches ?? false);
    applyReduced();
    this.reduced?.addEventListener?.('change', applyReduced);

    const bus = d.bus;
    bus.on('crash', (e) => this.onCrash(e));
    bus.on('explosion', (e) => this.onExplosion(e));
    bus.on('shot', (e) => this.onShot(e));
    bus.on('airHorn', (e) => this.onAirHorn(e));
    bus.on('taser', (e) => this.onTaser(e));
    bus.on('stinger', (e) => this.onStinger(e));
    bus.on('tyresBurst', (e) => this.onTyresBurst(e));
    bus.on('bulletHit', (e) => this.onBulletHit(e));
    bus.on('punch', (e) => this.onPunch(e));
    bus.on('pedDown', (e) => this.onPedDown(e));
    bus.on('animal', (e) => e.what === 'hit' && this.onAnimalHit(e));
    bus.on('pickup', (e) => {
      const c = PICKUP_COLOUR[e.kind];
      this.d.effects.burst(e.x, e.z, c.r, c.g, c.b, Math.round(14 * this.d.effects.scale), 2.6);
    });
    bus.on('award', (e) => this.onAward(e));
    bus.on('ignite', (e) => this.onIgnite(e));
    bus.on('jump', (e) => this.onJump(e));
    bus.on('land', (e) => this.onLand(e));
    bus.on('stunt', (e) => this.onStunt(e));
    bus.on('boost', (e) => {
      this.boosting = e.on;
      if (!e.on || !this.playing) return;
      // The kick of it lighting: the view widens and jolts back.
      this.d.rig.punchFov(-5);
      this.d.rig.addTrauma(0.18);
      const car = this.d.player.driving;
      if (car) this.d.rig.kick(-car.sim.vx, -car.sim.vz, 0.5);
    });
    bus.on('playerHurt', (e) => {
      this.d.rig.addTrauma(0.2 + Math.min(0.4, e.amount / 50));
      this.d.playerModel.flash(0.1);
      this.lastCombat = this.realTime;
    });
    bus.on('playerDied', () => this.d.rig.addTrauma(0.5));
    // Named mayhem (game/stamps.ts): the world holds still as the stamp lands.
    bus.on('stamp', (e) => {
      if (!this.playing) return;
      this.hitStop.hit(STAMP_FREEZE, 0.1);
      this.overlay.edgeFlash(STAMP_FLASH[STAMPS[e.id].tone], 0.7);
      this.d.rig.addTrauma(0.15);
    });
    bus.on('respawn', () => {
      this.boosting = false;
      this.slowMoIn = 0;
      this.flash = 0;
      this.hitStop.reset();
      this.driving.reset();
    });
  }

  /**
   * Time scale for the simulation this frame (hit-stop), advanced by real
   * seconds. Call once per frame and multiply what you feed the fixed-step
   * loop by it; the camera keeps real time.
   */
  simScale(realDt: number): number {
    return this.hitStop.step(realDt);
  }

  /**
   * Per frame, after the cars and people have been placed for this frame:
   * body motion, tyre marks and smoke, burning cars, weather, particles.
   * `controls` are the player's car controls (null on foot); focus is where
   * the action is; `playing` is false behind the title.
   */
  update(realDt: number, controls: VehicleControls | null, focusX: number, focusZ: number, playing: boolean): void {
    const d = this.d;
    this.playing = playing;
    this.realTime += realDt;
    const dt = realDt * this.hitStop.scale;

    // A big jump: slow motion as the car nears the top of its arc.
    if (this.slowMoIn > 0 && (this.slowMoIn -= realDt) <= 0) this.hitStop.hit(this.slowMoFor, 0.3);

    // Camera framing: lead for driving, a nudge on foot, lift when armed or fighting.
    // During hit-stop the follow slows with the sim, so the view freezes with the action.
    d.rig.timeScale = this.hitStop.scale;
    const driving = playing ? d.player.driving : null;
    // Behind the title the title camera sets its own (ui/titleCamera.ts LEAD_ATTRACT).
    if (playing) d.rig.setLead(driving ? LEAD_CAR : LEAD_FOOT);
    let lift = 0;
    if (playing && !driving && d.player.alive) {
      if (d.player.arsenal.current) lift = ARMED_LIFT;
      if (this.realTime - this.lastCombat < FIGHT_SECONDS) lift = Math.max(lift, FIGHT_LIFT);
    }
    d.rig.lift = lift;
    // On foot the player is small: smoke thins over them, so a blast (your own
    // car's included) never hides your character. A car is big enough to read.
    const p = d.player.ped;
    d.effects.seeThrough(p.x, 0.9, p.z, playing && !driving ? SEE_THROUGH : 0);

    // Flash and weather.
    this.flash *= Math.exp(-realDt / 0.065);
    this.weather.step(realDt);
    const rain = this.weather.rain;
    const snow = this.weather.snow;
    worldUniforms.uWetness.value = this.weather.wetness;
    worldUniforms.uRain.value = rain;
    worldUniforms.uSnow.value = this.weather.cover;
    d.look.exposureBoost = (1 + this.flash) * (1 - 0.1 * rain - 0.06 * snow);
    d.audio?.setRain(playing ? rain : rain * 0.5);
    d.renderer.getDrawingBufferSize(this.size);
    const tier = getQuality();
    // Rain and snow share the one draw: whichever is falling harder (they only overlap in a ramp).
    const flakes = snow > rain;
    const rainShown = Math.max(rain, snow) * (tier.name === 'low' ? 0.45 : 1) * Math.max(0.6, tier.particleScale);
    this.rain.update(realDt, rainShown, d.rig.visibleGround(this.view), d.rig.currentHeight, this.size.x, this.size.y, worldUniforms.uNight.value, flakes);

    this.driving.update(dt, d.vehicles, driving, controls, d.score.driftPoints, focusX, focusZ);
    if (this.boosting && driving) this.exhaust(driving, dt);
    d.effects.update(dt, this.view, d.rig.currentHeight);
  }

  /** Start or stop a rain shower now (debug, missions). */
  setRain(on: boolean, seconds?: number): void {
    this.weather.set(on, seconds, false);
  }

  /** Start or stop a snow shower now (debug; settles only where the map has snow, Northridge). */
  setSnow(on: boolean, seconds?: number): void {
    this.weather.set(on, seconds, true);
  }

  // --- Events -----------------------------------------------------------------

  private onCrash(e: EventOf<'crash'>): void {
    const fx = this.d.effects;
    const scale = fx.scale;
    const hit = this.driving.crash(this.d.vehicles, e.x, e.z, e.impact);
    const sparks = Math.round(Math.min(26, Math.max(3, (e.impact - 2) * 1.1)) * scale);
    // Born just above roof height: lower, the near-overhead camera would see the
    // contact's first frames (hit-stop included) hidden inside the two bodies.
    fx.sparks(e.x, CRASH_Y, e.z, sparks, 4, 8 + e.impact * 0.6, 0, 0);
    if (e.impact > 7) fx.flare(e.x, CRASH_Y + 0.2, e.z, 0.6 + e.impact * 0.05, 0.07, 2.4, 2.1, 1.6);
    if (e.impact > 5) fx.puff(e.x, CRASH_Y - 0.3, e.z, 0.5, 0.6, 1.6 + e.impact * 0.05, 0.35);
    if (e.impact > 12) {
      fx.glass(e.x, CRASH_Y - 0.1, e.z, Math.round((3 + e.impact / 4) * scale), 3 + e.impact * 0.2);
      if (hit) {
        const p = hit.mesh.paint;
        for (let k = Math.round(2 + e.impact / 10); k > 0; k--) {
          const a = Math.random() * Math.PI * 2;
          const sp = 2 + Math.random() * 4;
          fx.debris.throw(e.x, CRASH_Y - 0.2, e.z, Math.cos(a) * sp, 3 + Math.random() * 4, Math.sin(a) * sp, 0.18 + Math.random() * 0.2, 0.03, 0.14 + Math.random() * 0.2, p.r, p.g, p.b, 4, 10);
        }
      }
    }
    if (!e.involvesPlayer || !this.playing) return;
    const rig = this.d.rig;
    rig.addTrauma(Math.min(0.8, Math.max(0, (e.impact - 3) / 24)));
    const car = this.d.player.driving;
    if (car) rig.kick(car.sim.x - e.x, car.sim.z - e.z, Math.min(1.3, e.impact * 0.045));
    if (e.impact > 14) rig.punchFov(Math.min(4, (e.impact - 10) * 0.25));
    if (e.impact > 16) this.hitStop.hit(Math.min(0.08, 0.035 + e.impact * 0.0015), 0.1);
  }

  private onExplosion(e: EventOf<'explosion'>): void {
    const source = this.vehicleAt(e.x, e.z);
    const p = source ? source.mesh.paint : null;
    const wall = !p && this.d.blastPaint?.(e, this.paint) === true;
    if (!wall) {
      this.paint.r = p ? p.r : 0.05;
      this.paint.g = p ? p.g : 0.045;
      this.paint.b = p ? p.b : 0.04;
    }
    this.d.effects.explode(e.x, e.z, this.paint, wall);
    this.driving.blast(this.d.vehicles, e.x, e.z, BLAST_RADIUS + 3);

    const close = e.ownCar ? 1 : Math.max(0, 1 - e.distance / 55);
    const rig = this.d.rig;
    // A blast out of sight doesn't flash the screen; reduced motion keeps flashes soft.
    if (close > 0) this.flash = Math.max(this.flash, (0.12 + 0.75 * close) * (rig.reducedMotion ? 0.4 : 1));
    // Behind the title the attract camera stays steady.
    if (!this.playing) return;
    rig.addTrauma(close > 0 ? 0.2 + 0.75 * close : 0.08);
    // A chain reaction going off in one frame jolts the view once, not five times over.
    if (this.realTime - this.lastBoomKick > 0.15) {
      this.lastBoomKick = this.realTime;
      if (close > 0.05) rig.kick(rig.focusX - e.x, rig.focusZ - e.z, 1.6 * close);
      if (close > 0.35) rig.punchFov(5 * close);
    }
    if (e.byPlayer || e.ownCar ? close > 0.25 : close > 0.6) this.hitStop.hit(0.075, 0.06);
  }

  /** The air horn: pale shock rings rolling out down the cone (Effects' pooled fake lights) and a jolt. */
  private onAirHorn(e: EventOf<'airHorn'>): void {
    const fx = this.d.effects;
    for (let k = 0; k < 3; k++) {
      const at = 1 + k * 2.6;
      fx.light(e.x + e.dirX * at, 0.1, e.z + e.dirZ * at, 0.4 + k * 0.6, 1.6 + k * 1.4, 0.55, 0.6, 0.7, 0.28 + k * 0.08, GLOW.ring);
    }
    if (this.playing && e.byPlayer) this.d.rig.addTrauma(0.08);
  }

  /**
   * The taser: two wires from the one in hand to the darts (Effects.wire,
   * streaks in the hot batch), a blue pop at the nose and, on a hit, sparks
   * and a cold flicker on the ground (pooled fake lights, no real light).
   */
  private onTaser(e: EventOf<'taser'>): void {
    const fx = this.d.effects;
    const m = this.muzzleAt;
    const inHand = this.d.muzzle?.(e, m) ?? false;
    const x = inHand ? m.x : e.x;
    const z = inHand ? m.z : e.z;
    fx.wire(x, z, e.toX, e.toZ, e.hit ? TASER_WIRE_SECONDS : TASER_WIRE_MISS);
    fx.flare(x, inHand ? m.y : 1.15, z, 0.5, 0.07, 1.4, 1.7, 2.6);
    if (e.hit) {
      fx.sparks(e.toX, 1, e.toZ, Math.max(3, Math.round(8 * fx.scale)), 2, 5, 0, 0);
      fx.light(e.toX, 0.1, e.toZ, 0.4, 1.4, 0.3, 0.42, 1, 0.45, GLOW.disc);
      fx.light(e.toX, 0.1, e.toZ, 0.3, 1.1, 0.25, 0.35, 0.9, TASER_WIRE_SECONDS, GLOW.ring);
    }
    if (this.playing && e.byPlayer) {
      this.lastCombat = this.realTime;
      this.d.rig.addTrauma(0.05);
    }
  }

  /** A stinger going down: grit kicked up along it as it unrolls. */
  private onStinger(e: EventOf<'stinger'>): void {
    const fx = this.d.effects;
    const n = Math.max(2, Math.round(5 * fx.scale));
    for (let k = 0; k < n; k++) {
      const u = (k / (n - 1) - 0.5) * e.length;
      fx.puff(e.x + e.ax * u, 0.15, e.z + e.az * u, 0.55, 0.3, 1.1, 0.3, 0, 0.3, 0, 0.6);
    }
  }

  /** Tyres burst on a stinger: sparks off the rims, shreds of rubber flung out, a puff of dust; a jolt in your own car. */
  private onTyresBurst(e: EventOf<'tyresBurst'>): void {
    const fx = this.d.effects;
    const scale = fx.scale;
    fx.sparks(e.x, 0.35, e.z, Math.round((6 + Math.min(10, e.speed * 0.4)) * scale), 3, 6 + e.speed * 0.3, 0, 0);
    fx.puff(e.x, 0.3, e.z, 0.3, 0.6, 2 + e.speed * 0.05, 0.4);
    for (let k = Math.round(3 + Math.min(4, e.speed / 6)); k > 0; k--) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 3;
      fx.debris.throw(e.x, 0.3, e.z, Math.cos(a) * sp, 2 + Math.random() * 3, Math.sin(a) * sp, 0.12 + Math.random() * 0.14, 0.03, 0.08 + Math.random() * 0.1, 0.05, 0.05, 0.055, 6, 8);
    }
    if (!e.own || !this.playing) return;
    this.d.rig.addTrauma(0.3);
    this.hitStop.hit(0.04, 0.08);
  }

  private onShot(e: EventOf<'shot'>): void {
    const rocket = e.weapon === 'rocket';
    const power = rocket ? 1.9 : e.weapon === 'shotgun' ? 1.6 : e.weapon === 'smg' ? 0.85 : e.weapon ? 1 : 0.65;
    const fx = this.d.effects;
    const m = this.muzzleAt;
    if (e.heli) {
      // The door gun: flashes up at the helicopter (on screen over its ground point), the tracers drop from under it.
      const c = this.d.rig.camera.position;
      overGround(e.x, e.z, heliAltitude(c.y) - 1, c.x, c.y, c.z, m);
      this.shotFrom.x = this.shotFrom.z = NaN;
      fx.muzzleFlash(m.x, m.z, e.dirX, e.dirZ, 1.2, m.y);
      this.lastShot = 'npc';
      this.lastCombat = this.realTime;
      return;
    }
    if (this.d.muzzle?.(e, m)) {
      this.shotFrom.x = e.x;
      this.shotFrom.z = e.z;
      fx.muzzleFlash(m.x, m.z, e.dirX, e.dirZ, power, m.y);
    } else {
      this.shotFrom.x = this.shotFrom.z = NaN;
      fx.muzzleFlash(e.x, e.z, e.dirX, e.dirZ, power);
    }
    this.lastShot = e.weapon === 'pistol' || e.weapon === 'smg' || e.weapon === 'shotgun' ? e.weapon : 'npc';
    const p = this.d.player;
    if (rocket) {
      // Backblast: a cone of smoke out of the back of the tube.
      for (let k = 0; k < 7; k++) {
        const sp = 3 + Math.random() * 5;
        fx.puff(e.x - e.dirX * 1.3, 1.2, e.z - e.dirZ * 1.3, 0.72, 0.5, 2.4, 0.6, -e.dirX * sp + (Math.random() - 0.5) * 2, 0.6, -e.dirZ * sp + (Math.random() - 0.5) * 2, 1.2);
      }
      if (this.playing && e.byPlayer) {
        this.d.rig.addTrauma(0.3);
        this.d.rig.kick(-e.dirX, -e.dirZ, 0.7);
        this.lastCombat = this.realTime;
      }
      return;
    }
    if (e.byPlayer) {
      this.lastCombat = this.realTime;
      // Spent casing out of the right side of the gun (the right is (-dirZ, dirX)).
      const shell = e.weapon === 'shotgun';
      const rx = -e.dirZ;
      const rz = e.dirX;
      const sp = 1.8 + Math.random() * 1.4;
      fx.debris.throw(
        e.x - e.dirX * 0.4 + rx * 0.15,
        1.15,
        e.z - e.dirZ * 0.4 + rz * 0.15,
        rx * sp - e.dirX * 0.6,
        2.8 + Math.random() * 1.5,
        rz * sp - e.dirZ * 0.6,
        shell ? 0.07 : 0.045,
        shell ? 0.07 : 0.045,
        shell ? 0.17 : 0.1,
        shell ? 0.75 : 0.85,
        shell ? 0.08 : 0.55,
        shell ? 0.05 : 0.14,
        2.2,
        28,
        0.45,
      );
      if (this.playing) {
        const rig = this.d.rig;
        rig.addTrauma(shell ? 0.14 : 0.045);
        rig.kick(-e.dirX, -e.dirZ, shell ? 0.4 : 0.14);
      }
    } else if (!p.driving && len2(p.ped.x - e.x, p.ped.z - e.z) < 26) {
      this.lastCombat = this.realTime;
    }
  }

  private onBulletHit(e: EventOf<'bulletHit'>): void {
    const fx = this.d.effects;
    const fromX = e.fromX ?? e.x;
    const fromZ = e.fromZ ?? e.z;
    // From the barrel in hand when this is the shot just fired (each shotgun pellet too).
    const fromHand = fromX === this.shotFrom.x && fromZ === this.shotFrom.z;
    fx.tracer(fromHand ? this.muzzleAt.x : fromX, fromHand ? this.muzzleAt.z : fromZ, e.x, e.z, e.byPlayer ? this.lastShot : 'npc');
    fx.impact(e.x, e.z, e.target, fromX, fromZ);
    if (e.target === 'ped') this.pedAt(e.x, e.z, 1.2)?.model.flash(0.12);
    else if (e.target === 'player') {
      this.lastCombat = this.realTime;
      this.d.rig.kick(e.x - fromX, e.z - fromZ, 0.35);
    }
  }

  private onPunch(e: EventOf<'punch'>): void {
    const fx = this.d.effects;
    if (e.hit) {
      fx.flare(e.x, 1.15, e.z, 1.1, 0.09, 2.6, 2.5, 2.2);
      fx.light(e.x, 0.1, e.z, 0.3, 1.6, 0.9, 0.85, 0.75, 0.18, GLOW.ring);
      for (let k = 0; k < 3; k++) fx.puff(e.x, 0.9, e.z, 0.62, 0.3, 0.9, 0.35, (Math.random() - 0.5) * 2, 0.6, (Math.random() - 0.5) * 2, 0.5);
      if (this.playing) {
        this.d.rig.addTrauma(0.13);
        if (e.byPlayer) this.hitStop.hit(0.045, 0.12);
        else this.lastCombat = this.realTime;
      }
    } else {
      fx.puff(e.x, 1, e.z, 0.7, 0.2, 0.7, 0.18, 0, 0.2, 0, 0.35);
    }
  }

  /** An animal knocked over (Northridge's wildlife): a puff of dust where it goes down; the player's car feels a deer, more an elk. */
  private onAnimalHit(e: EventOf<'animal'>): void {
    const fx = this.d.effects;
    const big = e.kind === 'elk' || e.kind === 'moose' || e.kind === 'bear';
    const small = e.kind === 'rabbit' || e.kind === 'raccoon' || e.kind === 'owl';
    fx.dustRing(e.x, e.z, Math.max(3, Math.round((small ? 4 : 8) * fx.scale)), small ? 0.25 : 0.6, small ? 1.6 : 2.6);
    if (!this.playing || !e.byPlayer || small) return;
    this.d.rig.addTrauma(big ? 0.3 : 0.16);
    this.hitStop.hit(0.04, big ? 0.2 : 0.12);
  }

  private onPedDown(e: EventOf<'pedDown'>): void {
    const fx = this.d.effects;
    fx.dustRing(e.x, e.z, Math.max(3, Math.round(6 * fx.scale)), 0.35, 2.2);
    if (!e.isPlayer && e.cause !== 'blast') this.pedAt(e.x, e.z, 1.3)?.model.flash(0.1);
    if (!this.playing || !e.byPlayer || e.isPlayer) return;
    if (e.cause === 'vehicle') {
      this.d.rig.addTrauma(0.14);
      this.hitStop.hit(0.04, 0.15);
    } else if (e.cause === 'shot' || e.cause === 'punch' || e.cause === 'taser') {
      this.hitStop.hit(0.045, 0.12);
    }
  }

  /** Off a ramp: dust off the lip, and for the player's big jumps a beat of slow motion. */
  private onJump(e: EventOf<'jump'>): void {
    this.d.effects.dustRing(e.x, e.z, Math.max(3, Math.round(6 * this.d.effects.scale)), 0.8, 2.5);
    if (!e.involvesPlayer || !this.playing) return;
    this.d.rig.punchFov(3);
    if (e.airtime >= 0.9) {
      this.slowMoIn = e.airtime * 0.3;
      this.slowMoFor = Math.min(0.55, 0.25 + (e.airtime - 0.9) * 0.4);
    }
  }

  /** Coming down: the body slams and bounces, dust flies, the camera thumps. */
  private onLand(e: EventOf<'land'>): void {
    const fx = this.d.effects;
    const car = this.vehicleNear(e.x, e.z);
    if (car) this.driving.body(car).land(e.impact);
    fx.dustRing(e.x, e.z, Math.max(4, Math.round((5 + e.impact * 0.6) * fx.scale)), 1.2, 2 + e.impact * 0.25);
    if (e.impact > 10) fx.sparks(e.x, 0.3, e.z, Math.round(8 * fx.scale), 3, 9, 0, 0);
    if (!e.involvesPlayer || !this.playing) return;
    this.slowMoIn = 0;
    this.d.rig.addTrauma(Math.min(0.6, 0.1 + e.impact / 30));
    this.d.rig.kick(0, -1, Math.min(0.8, e.impact * 0.05));
  }

  /** A STUNT award: a burst over the car, and an edge flash for a really big one. */
  private onStunt(e: EventOf<'stunt'>): void {
    if (!this.playing) return;
    const big = e.points >= 3500;
    this.d.effects.burst(e.x, e.z, 0.3, 0.9, 1, Math.round((big ? 28 : 16) * this.d.effects.scale), big ? 6 : 4);
    if (big) this.overlay.edgeFlash('rgb(46 230 255 / 0.75)', 0.8);
  }

  /** Nitro burning: blue-white flames out of the exhaust, the odd puff of smoke. */
  private exhaust(car: Vehicle, dt: number): void {
    const fx = this.d.effects;
    const s = car.sim;
    const root = car.mesh.root.position;
    const fx0 = Math.sin(s.heading);
    const fz0 = Math.cos(s.heading);
    const bx = root.x - fx0 * 2.5;
    const bz = root.z - fz0 * 2.5;
    this.exhaustDebt += dt * 70;
    while (this.exhaustDebt >= 1) {
      this.exhaustDebt -= 1;
      const side = Math.random() < 0.5 ? 0.45 : -0.45;
      const x = bx + Math.cos(s.heading) * side;
      const z = bz - Math.sin(s.heading) * side;
      if (Math.random() < 0.75) fx.flare(x, 0.55 + root.y, z, 0.45 + Math.random() * 0.35, 0.06, 1.4, 1.9, 3);
      else fx.flare(x - fx0 * 0.5, 0.6 + root.y, z - fz0 * 0.5, 0.6, 0.08, 2.8, 1.5, 0.6);
    }
    if (Math.random() < dt * 10) fx.puff(bx, 0.6, bz, 0.7, 0.4, 1.6, 0.35, -s.vx * 0.1, 0.4, -s.vz * 0.1, 0.8);
  }

  /** A molotov bursting: a whoosh of flame, glass and a flash of light on the ground. */
  private onIgnite(e: EventOf<'ignite'>): void {
    const fx = this.d.effects;
    fx.flare(e.x, 0.8, e.z, 2.2, 0.12, 2.8, 1.6, 0.6);
    fx.light(e.x, 0.1, e.z, 1, e.radius * 1.8, 1.8, 0.9, 0.3, 0.45, GLOW.disc);
    for (let k = Math.round(14 * fx.scale); k > 0; k--) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * e.radius * 0.8;
      fx.emitFire(e.x + Math.cos(a) * d, e.z + Math.sin(a) * d, 0.2);
    }
    fx.glass(e.x, 0.4, e.z, Math.round(6 * fx.scale), 4);
    if (this.playing && len2(this.d.rig.focusX - e.x, this.d.rig.focusZ - e.z) < 30) this.d.rig.addTrauma(0.15);
  }

  private onAward(e: EventOf<'award'>): void {
    if (!this.playing) return;
    const a = e.award;
    const car = this.d.player.driving;
    const at = car ? car.mesh.root.position : this.d.player.ped;
    if (a.kind === 'nearMiss' && car) {
      // A whoosh: streaks along both flanks, a quick widen of the view.
      const s = car.sim;
      const sp = len2(s.vx, s.vz) || 1;
      const dx = s.vx / sp;
      const dz = s.vz / sp;
      for (let k = 0; k < 10; k++) {
        const side = k % 2 ? 1 : -1;
        const off = side * (1.6 + Math.random() * 1.6);
        const ahead = -3 + Math.random() * 10;
        this.d.effects.streak(at.x + dx * ahead - dz * off, 0.8 + Math.random() * 1.4, at.z + dz * ahead + dx * off, dx, dz, 4 + Math.random() * 4, 0.6, 0.32, 0.2);
      }
      this.d.rig.punchFov(-2);
    }
    // Combo milestones: the multiplier just reached ×5 or ×10.
    const reached = Math.min(MAX_COMBO, a.multiplier + 1);
    if (reached !== a.multiplier && (reached === 5 || reached === MAX_COMBO)) {
      const top = reached === MAX_COMBO;
      this.overlay.edgeFlash(top ? 'rgb(255 70 170 / 0.8)' : 'rgb(255 196 64 / 0.75)', top ? 1 : 0.6);
      if (top) this.d.effects.burst(at.x, at.z, 1, 0.3, 0.75, Math.round(26 * this.d.effects.scale), 5);
      else this.d.effects.burst(at.x, at.z, 1, 0.75, 0.25, Math.round(18 * this.d.effects.scale), 4.5);
      this.d.rig.addTrauma(top ? 0.25 : 0.12);
    }
  }

  // --- Helpers --------------------------------------------------------------

  /** Fake lights and burning-car glows, drawn with the rest of the glows. */
  private drawGlows(glows: GlowSprites, view: Rect): void {
    this.d.effects.drawLights(glows, view);
    const f = this.driving.fires;
    const night = worldUniforms.uNight.value;
    const strength = 0.4 + 0.75 * night;
    for (let i = 0; i < f.count; i++) {
      const x = f.x[i];
      const z = f.z[i];
      if (x < view.minX - 8 || x > view.maxX + 8 || z < view.minZ - 8 || z > view.maxZ + 8) continue;
      const k = f.k[i] * strength;
      glows.addFlat(x, 0.09, z, 0, 11, 11, 1.0 * k, 0.42 * k, 0.1 * k, GLOW.disc);
      glows.addFlat(x, 1.9, z, 0, 3.4, 3.4, 1.2 * k, 0.6 * k, 0.16 * k, GLOW.disc);
    }
  }

  /** The car closest to (x, z) within 3 m (who just landed there). */
  private vehicleNear(x: number, z: number): Vehicle | null {
    let best: Vehicle | null = null;
    let bestD = 3;
    for (const v of this.d.vehicles) {
      const d = len2(v.sim.x - x, v.sim.z - z);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  private vehicleAt(x: number, z: number): Vehicle | null {
    const list = this.d.vehicles;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (Math.abs(v.sim.x - x) < 0.01 && Math.abs(v.sim.z - z) < 0.01) return v;
    }
    return null;
  }

  private pedAt(x: number, z: number, within: number): CrowdPed | null {
    let best: CrowdPed | null = null;
    let bestD = within;
    const list = this.d.crowd;
    for (let i = 0; i < list.length; i++) {
      const s = list[i].agent.s;
      const dd = len2(s.x - x, s.z - z);
      if (dd < bestD) {
        bestD = dd;
        best = list[i];
      }
    }
    return best;
  }
}
