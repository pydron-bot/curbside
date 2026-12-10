/**
 * A sky dome that follows the camera: blue by day, warm round the sun when
 * it's low (the sunset over the water), stars at night, soft clouds
 * drifting across. Its horizon is the fog's colour, so the sea fades into
 * it with no seam. Only seen from low views (the title's cruise, Observe):
 * play's steep camera looks down past it. One draw, no depth writes.
 */
import { BackSide, Color, Mesh, PerspectiveCamera, ShaderMaterial, SphereGeometry, Vector3, type Camera, type Fog } from 'three';
import { UB_COMMON, useWorldUniforms } from '../shaderLib';

export interface Sky {
  mesh: Mesh;
  /** Centre on the camera and take the fog's colour; call before rendering. */
  update(camera: Camera, fog: Fog): void;
}

export function createSky(radius = 380): Sky {
  const horizon = { value: new Color() };
  const mat = new ShaderMaterial({
    uniforms: { uHorizon: horizon },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uHorizon;
      ${UB_COMMON}
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float up = max(d.y, 0.0);
        vec3 sun = normalize(uSunDir);
        float sunUp = sun.y;
        // Day: deepening blue overhead. Night: navy.
        vec3 zenith = mix(vec3(0.07, 0.24, 0.62), vec3(0.004, 0.008, 0.03), uNight);
        vec3 c = mix(uHorizon, zenith, pow(up, 0.55));
        // Low sun: an orange band along the horizon, brightest toward the sun, purple above it.
        float low = (1.0 - smoothstep(0.05, 0.45, abs(sunUp))) * (1.0 - uNight * 0.85);
        float toward = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(sun.x, 0.0, sun.z))), 0.0);
        float band = exp(-up * 7.0);
        c = mix(c, vec3(1.0, 0.42, 0.12), low * band * (0.35 + 0.65 * toward * toward));
        c = mix(c, vec3(0.45, 0.2, 0.42), low * (1.0 - band) * 0.35 * (1.0 - up));
        // The sun (the moon at night, smaller and pale).
        float sd = max(dot(d, sun), 0.0);
        vec3 disc = mix(vec3(1.0, 0.85, 0.55), vec3(0.8, 0.85, 1.0), uNight);
        c += disc * (smoothstep(0.9993, 0.9997, sd) * 3.0 + pow(sd, 60.0) * 0.5 * (1.0 - uNight * 0.7));
        // Stars.
        vec2 sp = d.xz / (d.y + 0.3) * 160.0;
        float star = step(0.9975, ubHash(floor(sp))) * smoothstep(0.0, 0.25, up);
        c += vec3(0.85, 0.9, 1.0) * star * uNight * (0.5 + 0.5 * sin(uTime * 2.0 + ubHash(floor(sp) + 3.0) * 30.0));
        // Clouds on a plane overhead, drifting.
        vec2 cp = d.xz / (d.y + 0.08) * 2.2 + vec2(uTime * 0.012, uTime * 0.004);
        float cloud = smoothstep(0.55, 0.85, ubFbm(cp)) * smoothstep(0.0, 0.18, d.y);
        vec3 cloudCol = mix(vec3(0.96, 0.95, 0.94), vec3(0.18, 0.18, 0.28), uNight);
        cloudCol = mix(cloudCol, vec3(0.55, 0.3, 0.45), low * 0.8);
        cloudCol = mix(cloudCol, vec3(1.0, 0.6, 0.3), low * toward * band * 1.2);
        c = mix(c, cloudCol, cloud * 0.8);
        // Below the horizon: the fog colour (the sea's far edge).
        c = mix(uHorizon, c, smoothstep(-0.02, 0.01, d.y));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
    side: BackSide,
    depthWrite: false,
    fog: false,
  });
  mat.onBeforeCompile = (shader) => useWorldUniforms(shader);
  const mesh = new Mesh(new SphereGeometry(radius, 32, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.name = 'sky';
  return {
    mesh,
    update(camera, fog) {
      // Looking down so steeply that every corner of the view meets the ground well short of the horizon: not drawn
      // (it's a full-screen pass, all of it hidden under the ground).
      mesh.visible = !(camera instanceof PerspectiveCamera) || topOfView(camera) > HIDDEN_BELOW;
      camera.getWorldPosition(mesh.position);
      // The fog colour is sRGB-set on a linear Color; the shader writes linear and converts on output.
      horizon.value.copy(fog.color);
    },
  };
}

/** The view's highest ray points down at least this steeply (y of a unit ray): the sky can't show. */
const HIDDEN_BELOW = -0.1;
const FWD = new Vector3();
const UP = new Vector3();
const RIGHT = new Vector3();

/** The y of the highest of the view's corner rays (unit length). */
function topOfView(camera: PerspectiveCamera): number {
  const e = camera.matrixWorld.elements;
  RIGHT.set(e[0], e[1], e[2]).normalize();
  UP.set(e[4], e[5], e[6]).normalize();
  FWD.set(-e[8], -e[9], -e[10]).normalize();
  const ty = Math.tan(((camera.fov / camera.zoom) * Math.PI) / 360);
  const tx = ty * camera.aspect;
  let top = -1;
  for (const sy of [-1, 1]) {
    for (const sx of [-1, 1]) {
      const x = FWD.x + UP.x * ty * sy + RIGHT.x * tx * sx;
      const y = FWD.y + UP.y * ty * sy + RIGHT.y * tx * sx;
      const z = FWD.z + UP.z * ty * sy + RIGHT.z * tx * sx;
      top = Math.max(top, y / Math.hypot(x, y, z));
    }
  }
  return top;
}
