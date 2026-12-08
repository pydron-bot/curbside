import {
  AmbientLight,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  SRGBColorSpace,
  Vector3,
  type Scene,
} from 'three';
import { look } from './lookLive';
import { setExposure } from './post';
import { worldUniforms } from './shaderLib';
import { createSkyState, morningMist, sampleSky, type SkyState } from './timeOfDay';

/**
 * The scene's lights, fog and exposure, driven by the time of day. One sun
 * (moon at night) DirectionalLight, one hemisphere fill and a faint ambient —
 * created once and never added or removed, so lit materials never recompile;
 * everything else that glows is faked (see shaderLib, GlowSprites).
 */
/** How far into the night an hour is: 0 until 20:00, 1 by 04:00, 0 again from 06:00 (living windows, cityMesh). */
export function lateness(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 20) return (h - 20) / 8;
  if (h < 4) return (h + 4) / 8;
  if (h < 6) return 1 - (h - 4) / 2;
  return 0;
}

/** At full rain the cloud takes this share of the sun (moon) off, and the sky's fill gains this much... */
export const RAIN_SUN_CUT = 0.55;
const RAIN_FILL_GAIN = 0.2;
/** ...and the shadows keep this share of their darkness: soft, not the hard ones of a clear day. */
export const RAIN_SHADOW_KEEP = 0.35;

/** How much of the clear sky's direct light gets through rain falling at `rain` (0..1). */
export function rainSun(rain: number): number {
  return 1 - RAIN_SUN_CUT * Math.min(1, Math.max(0, rain));
}

/** How dark shadows are in rain, as a share of the clear sky's. */
export function rainShadow(rain: number): number {
  return 1 - (1 - RAIN_SHADOW_KEEP) * Math.min(1, Math.max(0, rain));
}

export class SceneLighting {
  readonly sun = new DirectionalLight('#ffffff', 2);
  readonly hemi = new HemisphereLight('#bcd2ff', '#6b5a48', 0.9);
  private readonly ambient = new AmbientLight('#8090b0', 0.12);
  readonly fog = new Fog('#9fb4cc', 120, 340);
  readonly sky: SkyState = createSkyState();
  /** Unit vector toward the light, for the shadow fit. */
  readonly toLight = new Vector3(0, 1, 0);
  private readonly background = new Color();

  constructor(scene: Scene) {
    scene.add(this.sun, this.sun.target, this.hemi, this.ambient);
    scene.fog = this.fog;
    scene.background = this.background;
  }

  /** Apply the sky at `hour`, overcast by `rain` (0..1, how hard it's falling). */
  apply(hour: number, rain = 0): SkyState {
    const s = sampleSky(hour, this.sky);
    this.toLight.set(s.lightDir[0], s.lightDir[1], s.lightDir[2]);
    worldUniforms.uSunDir.value.copy(this.toLight);
    this.sun.color.setRGB(s.lightColor[0], s.lightColor[1], s.lightColor[2], SRGBColorSpace);
    // Rain comes with cloud: no hard sunshine through a downpour.
    this.sun.intensity = s.lightIntensity * rainSun(rain);
    this.hemi.color.setRGB(s.skyColor[0], s.skyColor[1], s.skyColor[2], SRGBColorSpace);
    this.hemi.groundColor.setRGB(s.groundColor[0], s.groundColor[1], s.groundColor[2], SRGBColorSpace);
    this.hemi.intensity = s.hemiIntensity * (1 + RAIN_FILL_GAIN * Math.min(1, Math.max(0, rain)));
    this.fog.color.setRGB(s.fogColor[0], s.fogColor[1], s.fogColor[2], SRGBColorSpace);
    this.fog.near = s.fogNear;
    this.fog.far = s.fogFar;
    this.background.copy(this.fog.color);
    setExposure(s.exposure * look.exposure);
    worldUniforms.uNight.value = s.night;
    worldUniforms.uLate.value = lateness(s.hour);
    worldUniforms.uMist.value = morningMist(s.hour) * look.mist;
    worldUniforms.uSkyTint.value.setRGB(s.skyColor[0], s.skyColor[1], s.skyColor[2], SRGBColorSpace);
    return s;
  }
}
