import {
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector4,
  AddEquation,
  CustomBlending,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Color,
} from 'three';
import type { Rect } from '../world/city';

/**
 * Rain spells: a slow pure state machine (dry for a few minutes, then a
 * shower of a minute or two) that eases the rain in and out and lets the
 * roads get wet behind it and dry off slowly after. The game reads `rain`
 * (0..1, how hard it's falling) and `wetness` (0..1, for worldUniforms.uWetness).
 *
 * Where `snowShare` > 0 (Northridge) that share of the showers fall as snow
 * instead: `snow` eases in and out like `rain` (which stays 0 meanwhile), and
 * `cover` (worldUniforms.uSnow) builds on the ground while it falls and melts
 * slowly after, leaving the roads damp.
 */
export class WeatherCycle {
  /** How hard it's raining right now, 0..1 (eased). */
  rain = 0;
  /** How wet the streets are, 0..1: lags the rain, dries slowly. */
  wetness = 0;
  /** How hard it's snowing right now, 0..1 (eased). */
  snow = 0;
  /** Snow lying on the ground, 0..1: lags the snow, melts slowly. */
  cover = 0;
  /** Share of the showers that fall as snow (0: never; the map sets it). */
  snowShare = 0;
  private target = 0;
  private raining = false;
  private snowing = false;
  private timer: number;

  constructor(
    private readonly rand: () => number = Math.random,
    readonly opts = {
      /** Seconds before the first shower (a new session starts dry). */
      firstDry: [110, 210] as const,
      dry: [170, 340] as const,
      wet: [55, 115] as const,
      /** Seconds to reach full rain / to stop. */
      rampIn: 7,
      rampOut: 12,
      /** Wetting time constant (s) and drying rate (per s). */
      wetTime: 9,
      dryRate: 1 / 70,
      /** Settling time constant (s) and melting rate (per s) of the snow on the ground. */
      coverTime: 30,
      meltRate: 1 / 110,
    },
  ) {
    this.timer = this.between(opts.firstDry);
  }

  /** True during a rain shower (including its ramp in). */
  get isRaining(): boolean {
    return this.raining && !this.snowing;
  }

  /** True during a snow shower (including its ramp in). */
  get isSnowing(): boolean {
    return this.raining && this.snowing;
  }

  step(dt: number): void {
    if (dt <= 0) return;
    this.timer -= dt;
    if (this.timer <= 0) this.set(!this.raining);
    const o = this.opts;
    this.rain = ease(this.rain, this.snowing ? 0 : this.target, dt, o.rampIn, o.rampOut);
    this.snow = ease(this.snow, this.snowing ? this.target : 0, dt, o.rampIn, o.rampOut);
    if (this.rain > 0.05) {
      const want = Math.min(1, this.rain * 1.25);
      if (want > this.wetness) this.wetness += (want - this.wetness) * (1 - Math.exp(-dt / o.wetTime));
    } else {
      this.wetness = Math.max(0, this.wetness - dt * o.dryRate);
    }
    if (this.snow > 0.05 && this.snowShare > 0) {
      const want = Math.min(1, this.snow * 1.2);
      if (want > this.cover) this.cover += (want - this.cover) * (1 - Math.exp(-dt / o.coverTime));
    } else if (this.cover > 0) {
      this.cover = Math.max(0, this.cover - dt * o.meltRate);
      // Melting snow leaves the road damp.
      this.wetness = Math.max(this.wetness, Math.min(0.6, this.cover));
    }
  }

  /**
   * Start (or stop) a shower now; `seconds` overrides how long it lasts and
   * `snow` whether it falls as snow (else snowShare picks).
   */
  set(raining: boolean, seconds?: number, snow?: boolean): void {
    this.raining = raining;
    if (raining) this.snowing = snow ?? (this.snowShare > 0 && this.rand() < this.snowShare);
    this.target = raining ? 0.55 + this.rand() * 0.45 : 0;
    this.timer = seconds ?? this.between(raining ? this.opts.wet : this.opts.dry);
  }

  /** The state as it is (a crossing carries it to the other map: game/crossing.ts). */
  save(): WeatherState {
    return {
      raining: this.raining,
      rain: this.rain,
      wetness: this.wetness,
      target: this.target,
      timer: this.timer,
      snowing: this.snowing,
      snow: this.snow,
      cover: this.cover,
    };
  }

  /** Pick up where `save()` left off (snow turns to rain, and melts, where it never snows). */
  restore(w: WeatherState): void {
    this.raining = w.raining;
    this.rain = w.rain;
    this.wetness = w.wetness;
    this.target = w.target;
    this.timer = w.timer;
    const snowy = this.snowShare > 0;
    this.snowing = snowy && (w.snowing ?? false);
    this.snow = snowy ? (w.snow ?? 0) : 0;
    this.cover = snowy ? (w.cover ?? 0) : 0;
    if (!snowy) {
      this.rain = Math.max(this.rain, w.snow ?? 0);
      this.wetness = Math.max(this.wetness, Math.min(0.6, w.cover ?? 0));
    }
  }

  private between([lo, hi]: readonly [number, number]): number {
    return lo + this.rand() * (hi - lo);
  }
}

/** Northridge's share of showers that fall as snow ("sometimes"). */
export const SNOW_SHARE = 0.35;

/** WeatherCycle.save()'s record (the snow fields are missing from older ones). */
export interface WeatherState {
  raining: boolean;
  rain: number;
  wetness: number;
  target: number;
  timer: number;
  snowing?: boolean;
  snow?: number;
  cover?: number;
}

function ease(v: number, to: number, dt: number, rampIn: number, rampOut: number): number {
  const d = to - v;
  return v + (d > 0 ? Math.min(d, dt / rampIn) : Math.max(d, -dt / rampOut));
}

/** Most drops (streaks and splashes) drawn at full rain. */
const DROPS = 900;
/** Share of the instances that are splash rings on the ground. */
const SPLASH_SHARE = 0.1;
const FALL_SPEED = 26;
/** Snowflakes' fall, m/s. */
const FLAKE_SPEED = 1.8;

/**
 * Rain as one instanced draw call, animated entirely in the vertex shader
 * (no per-frame CPU work beyond a few uniforms): streaks falling through a
 * box that follows the visible ground (world-anchored, so they don't swim as
 * the camera moves), drawn as thin screen-space lines from each drop's head
 * to where it was a moment ago (perspective makes them fan out from the
 * centre of the view, as rain does seen from above), plus little splash
 * rings popping on the ground. Hidden when dry.
 */
export class Rain {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly geo: InstancedBufferGeometry;
  private time = 0;

  constructor() {
    const plane = new PlaneGeometry(1, 1);
    const geo = (this.geo = new InstancedBufferGeometry());
    geo.index = plane.index;
    geo.setAttribute('position', plane.getAttribute('position'));
    geo.setAttribute('uv', plane.getAttribute('uv'));
    const seeds = new Float32Array(DROPS * 4);
    for (let i = 0; i < DROPS; i++) {
      seeds[i * 4] = Math.random();
      seeds[i * 4 + 1] = Math.random();
      seeds[i * 4 + 2] = Math.random();
      // Spread the visibility thresholds evenly so intensity scales the count smoothly.
      seeds[i * 4 + 3] = (i + 0.5) / DROPS;
    }
    geo.setAttribute('iSeed', new InstancedBufferAttribute(seeds, 4));
    geo.instanceCount = DROPS;
    this.material = new ShaderMaterial({
      uniforms: {
        uRainTime: { value: 0 },
        uBox: { value: new Vector4(0, 0, 100, 100) },
        uTop: { value: 18 },
        uIntensity: { value: 0 },
        uWind: { value: new Vector2(3.5, 2) },
        uRes: { value: new Vector2(1280, 720) },
        uRainColor: { value: new Color(0.7, 0.76, 0.86) },
        uFlake: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 iSeed;
        uniform float uRainTime;
        uniform vec4 uBox;
        uniform float uTop;
        uniform float uIntensity;
        uniform vec2 uWind;
        uniform vec2 uRes;
        uniform float uFlake;
        varying vec2 vUv;
        varying float vSplash;
        varying float vFade;
        float h(float n) { return fract(sin(n) * 43758.5453); }
        void main() {
          vUv = uv;
          vSplash = 0.0;
          vFade = 1.0;
          // Drops beyond the current intensity aren't drawn.
          if (iSeed.w > uIntensity) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          if (uFlake > 0.5) {
            // Snow: every instance a flake drifting down slowly, swaying, a soft round dot.
            float fall = uTop / ${FLAKE_SPEED.toFixed(1)} * (0.8 + iSeed.z * 0.4);
            float phase = fract(uRainTime / fall + iSeed.z * 9.7);
            float air = phase * fall;
            float sway = sin(uRainTime * (0.9 + iSeed.y) + iSeed.x * 40.0) * 0.7;
            float wx = iSeed.x * uBox.z + uWind.x * 0.35 * air + sway;
            float wz = iSeed.y * uBox.w + uWind.y * 0.35 * air + sway * 0.5;
            float x = uBox.x + mod(wx - uBox.x, uBox.z);
            float z = uBox.y + mod(wz - uBox.y, uBox.w);
            vec4 c = projectionMatrix * viewMatrix * vec4(x, uTop * (1.0 - phase), z, 1.0);
            // (Not under ~2 px however small the buffer: dynamic resolution, a small window.)
            float r = (1.6 + 2.2 * iSeed.y) * max(uRes.y, 620.0) / 720.0;
            c.xy += position.xy * 2.0 * r / (uRes * 0.5) * c.w;
            vSplash = 2.0;
            vFade = smoothstep(0.0, 0.06, phase) * (1.0 - smoothstep(0.94, 1.0, phase)) * (0.6 + 0.4 * iSeed.x);
            gl_Position = c;
            return;
          }
          bool splash = fract(iSeed.w * 7.31) < ${SPLASH_SHARE.toFixed(2)};
          if (splash) {
            // A ring that pops somewhere new every cycle.
            float period = 0.32 + iSeed.z * 0.25;
            float t = uRainTime / period + iSeed.x * 17.0;
            float cycle = mod(floor(t), 997.0); // keeps the hash's argument small (mobile precision)
            float k = fract(t);
            float sx = h(cycle * 12.9898 + iSeed.y * 78.233);
            float sz = h(cycle * 39.3468 + iSeed.x * 11.135);
            vec3 c = vec3(uBox.x + sx * uBox.z, 0.06, uBox.y + sz * uBox.w);
            // Small and faint: big white rings read as bubbles (or snow) at night.
            float r = 0.06 + k * 0.21;
            vec3 p = c + vec3(position.x * 2.0 * r, 0.0, -position.y * 2.0 * r);
            vSplash = 1.0;
            vFade = 1.0 - k;
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
            return;
          }
          float fall = uTop / ${FALL_SPEED.toFixed(1)} * (0.85 + iSeed.z * 0.3);
          float phase = fract(uRainTime / fall + iSeed.z * 9.7);
          float air = phase * fall;
          // World-anchored column, wrapped into the box around the view.
          float wx = iSeed.x * uBox.z + uWind.x * air;
          float wz = iSeed.y * uBox.w + uWind.y * air;
          float x = uBox.x + mod(wx - uBox.x, uBox.z);
          float z = uBox.y + mod(wz - uBox.y, uBox.w);
          vec3 head = vec3(x, uTop * (1.0 - phase), z);
          vec3 tail = head - vec3(uWind.x, -${FALL_SPEED.toFixed(1)}, uWind.y) * 0.05;
          vec4 hc = projectionMatrix * viewMatrix * vec4(head, 1.0);
          vec4 tc = projectionMatrix * viewMatrix * vec4(tail, 1.0);
          vec2 hs = hc.xy / hc.w;
          vec2 ts = tc.xy / tc.w;
          vec2 d = (hs - ts) * uRes * 0.5;
          float len = length(d);
          vec2 dir = len > 1e-3 ? d / len : vec2(0.0, 1.0);
          // At least a few pixels long even straight under the camera.
          if (len < 7.0) ts = hs - dir * 7.0 / (uRes * 0.5);
          // Clockwise of dir, so the quad stays counter-clockwise (front-facing).
          vec2 across = vec2(dir.y, -dir.x) * (1.1 / (uRes * 0.5)) * (1.0 + iSeed.x);
          float along = position.y + 0.5;
          vec2 p = mix(ts, hs, along) + across * position.x * 2.0;
          float z01 = mix(tc.z / tc.w, hc.z / hc.w, along);
          vFade = smoothstep(0.0, 0.08, phase) * (0.55 + 0.45 * iSeed.y);
          gl_Position = vec4(p, z01, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uRainColor;
        varying vec2 vUv;
        varying float vSplash;
        varying float vFade;
        void main() {
          float a;
          if (vSplash > 1.5) {
            float r = length(vUv * 2.0 - 1.0);
            a = (1.0 - smoothstep(0.35, 1.0, r)) * vFade * 0.85;
          } else if (vSplash > 0.5) {
            float r = length(vUv * 2.0 - 1.0);
            // t*t, not pow(t, 2.0): pow of a negative base is undefined in GLSL (NaN on some GPUs).
            float t = (r - 0.75) * 9.0;
            a = exp(-t * t) * vFade * 0.33;
          } else {
            float across = abs(vUv.x * 2.0 - 1.0);
            a = (1.0 - across) * vUv.y * vFade * 0.75;
          }
          if (a < 0.004) discard;
          gl_FragColor = vec4(uRainColor * a, a * 0.7);
        }`,
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
    });
    this.mesh = new Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
    this.mesh.name = 'rain';
  }

  /**
   * Per frame: `intensity` 0..1 (times the tier's particle scale), the visible
   * ground, the camera height (drops start below it), drawing-buffer size and
   * how dark it is (rain catches the lamps at night); `flakes` draws snow
   * instead (the same program: a uniform picks).
   */
  update(dt: number, intensity: number, view: Rect, cameraHeight: number, width: number, height: number, night: number, flakes = false): void {
    const u = this.material.uniforms;
    this.time += dt;
    u.uRainTime.value = this.time;
    u.uIntensity.value = intensity;
    this.mesh.visible = intensity > 0.01;
    if (!this.mesh.visible) return;
    const margin = 6;
    (u.uBox.value as Vector4).set(view.minX - margin, view.minZ - margin, view.maxX - view.minX + margin * 2, view.maxZ - view.minZ + margin * 2);
    u.uTop.value = Math.max(6, Math.min(26, cameraHeight - 4));
    (u.uRes.value as Vector2).set(width, height);
    u.uFlake.value = flakes ? 1 : 0;
    const k = flakes ? 0.95 - 0.35 * night : 0.62 - 0.3 * night;
    if (flakes) (u.uRainColor.value as Color).setRGB(k, k * 1.02, k * 1.06);
    else (u.uRainColor.value as Color).setRGB(k, k * 1.06, k * 1.18);
    // Fewer instances when light: the shader drops the rest anyway.
    this.geo.instanceCount = Math.min(DROPS, Math.ceil(intensity * DROPS));
  }
}
