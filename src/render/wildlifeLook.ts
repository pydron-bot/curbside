/**
 * Northridge's wildlife on screen (systems/wildlife.ts): each animal one
 * instance in the props' `things` family (forest.glb's rigid poses, §17.8:
 * standing, mid-stride, grazing, a bear up on its hind legs, a rabbit
 * mid-hop, the owl perched or flying), no draw call or program of its own.
 * Swaps the standing and stride poses for a gait, rolls a knocked animal
 * onto its side, and shines its eyes at night while a car's lights are on
 * it (two dots in the shared glow batch). Until forest.glb is in (or if
 * it fails) the dog stands in, scaled and tinted. Nothing allocates per
 * frame.
 */
import { Color, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { ANIMAL_KINDS, type Animal, type AnimalKind, type Wildlife } from '../systems/wildlife';
import type { Rect } from '../world/city';
import { GLOW, type GlowSprites } from './glowSprites';
import { worldUniforms } from './shaderLib';
import type { WorldProps } from './worldProps';

/** Each kind's roots: standing, stride, grazing (or the standing one), up (bear_up, rabbit_hop, owl_fly; or the stride). */
const POSES: Readonly<Record<AnimalKind, readonly [string, string, string, string]>> = {
  deer: ['deer', 'deer_stride', 'deer_graze', 'deer_stride'],
  buck: ['buck', 'buck_stride', 'buck_graze', 'buck_stride'],
  elk: ['elk', 'elk_stride', 'elk_graze', 'elk_stride'],
  moose: ['moose', 'moose_stride', 'moose', 'moose_stride'],
  bear: ['bear', 'bear_stride', 'bear', 'bear_up'],
  raccoon: ['raccoon', 'raccoon_stride', 'raccoon', 'raccoon_stride'],
  rabbit: ['rabbit', 'rabbit_hop', 'rabbit', 'rabbit_hop'],
  owl: ['owl', 'owl_fly', 'owl', 'owl_fly'],
};
/** Every animal root, for the `things` family. */
export const WILDLIFE_ROOTS: readonly string[] = [...new Set(ANIMAL_KINDS.flatMap((k) => POSES[k]))];

/** Coats (§17.8's tints, sRGB) and how much bigger than life each is drawn so it reads from the street camera. */
const COAT: Readonly<Record<AnimalKind, string>> = {
  deer: '#966e46',
  buck: '#8a6440',
  elk: '#966e46',
  moose: '#32241c',
  bear: '#1c1816',
  raccoon: '#82807c',
  rabbit: '#82705c',
  owl: '#785a3c',
};
const SIZE: Readonly<Record<AnimalKind, number>> = { deer: 1.25, buck: 1.25, elk: 1.15, moose: 1.1, bear: 1.25, raccoon: 1.5, rabbit: 1.7, owl: 1.6 };
/** Lying on its side, its middle is this far up (half its body's width), m at life size. */
const HALF: Readonly<Record<AnimalKind, number>> = { deer: 0.22, buck: 0.24, elk: 0.32, moose: 0.38, bear: 0.36, raccoon: 0.12, rabbit: 0.1, owl: 0.1 };
/** The dog stand-in's size for each (a deer is a dog at ×2.2). */
const STAND_IN: Readonly<Record<AnimalKind, number>> = { deer: 2.2, buck: 2.3, elk: 2.9, moose: 3.4, bear: 2.1, raccoon: 0.9, rabbit: 0.5, owl: 0.5 };
/** Eyes: ahead of the origin, up (head raised), apart, m at life size; and their shine (linear RGB). */
const EYES: Readonly<Record<AnimalKind, readonly [number, number, number]>> = {
  deer: [0.72, 1.3, 0.09],
  buck: [0.74, 1.35, 0.09],
  elk: [1.05, 1.95, 0.11],
  moose: [1.35, 1.9, 0.12],
  bear: [0.85, 0.72, 0.08],
  raccoon: [0.34, 0.22, 0.04],
  rabbit: [0.17, 0.22, 0.03],
  owl: [0.07, 0.45, 0.05],
};
const SHINE: Readonly<Record<AnimalKind, readonly [number, number, number]>> = {
  deer: [0.7, 1, 0.65],
  buck: [0.7, 1, 0.65],
  elk: [0.75, 1, 0.6],
  moose: [1, 0.55, 0.3],
  bear: [1, 0.6, 0.25],
  raccoon: [1, 0.9, 0.45],
  rabbit: [1, 0.45, 0.3],
  owl: [1, 0.85, 0.2],
};

const tints = Object.fromEntries(ANIMAL_KINDS.map((k) => [k, new Color(COAT[k])])) as Record<AnimalKind, Color>;

export class WildlifeLook {
  private readonly list: Animal[] = [];
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler(0, 0, 0, 'YXZ');
  private readonly p = new Vector3();
  private readonly s = new Vector3();

  constructor(
    private readonly wild: Wildlife,
    private readonly props: WorldProps,
  ) {}

  /** Add every animal in view to `things`, and the eyes that shine (a glow source: call between props.begin and end). */
  draw(glows: GlowSprites, view: Rect): void {
    const props = this.props;
    if (!props.loaded) return;
    const models = props.models!;
    const night = worldUniforms.uNight.value;
    const animals = this.wild.collect(this.list);
    for (let i = 0; i < animals.length; i++) {
      const a = animals[i];
      if (a.scale <= 0.01 || a.x < view.minX - 4 || a.x > view.maxX + 4 || a.z < view.minZ - 4 || a.z > view.maxZ + 4) continue;
      const k = a.kind;
      const poses = POSES[k];
      const moving = a.speed > 0.15;
      let pose =
        a.mode === 'rear' || a.mode === 'fly'
          ? poses[3]
          : a.mode === 'graze'
            ? poses[2]
            : moving && a.stride < 0.5
              ? poses[1]
              : poses[0];
      let size = SIZE[k] * a.scale;
      let pitch = 0;
      if (!models.has(pose)) {
        // forest.glb isn't in: the dog, at the animal's size (nose down to graze).
        pose = moving && a.stride < 0.5 ? 'dog_stride' : 'dog';
        size = STAND_IN[k] * a.scale;
        if (a.mode === 'graze') pitch = 0.22;
      }
      // A gait's bob, a rabbit's hop; a knocked animal on its side.
      const hop = moving ? Math.abs(Math.sin(a.stride * Math.PI * 2)) * (k === 'rabbit' ? 0.14 : 0.03) : 0;
      const t = a.tumble;
      this.e.set(pitch, a.heading, t * a.side * (Math.PI / 2));
      this.q.setFromEuler(this.e);
      this.p.set(a.x, a.y + hop + t * HALF[k] * size, a.z);
      this.s.setScalar(size);
      this.m.compose(this.p, this.q, this.s);
      const c = tints[k];
      const sh = a.shade;
      // Caught in the beams at night: lit up by them (the props' glow share; there are no real lights).
      props.things.addMatrix(pose, this.m, 0, a.shine * night * BEAM_LIT, c.r * sh, c.g * sh, c.b * sh);
      // Eyes in the headlights at night (not while it's lying down or grazing head down).
      if (a.shine > 0.05 && night > 0.2 && t < 0.3 && a.mode !== 'graze') this.eyes(glows, a, size, a.shine * night);
    }
  }

  private eyes(glows: GlowSprites, a: Animal, size: number, k: number): void {
    const [fwd, up, apart] = EYES[a.kind];
    const [r, g, b] = SHINE[a.kind];
    const fx = Math.sin(a.heading);
    const fz = Math.cos(a.heading);
    const x = a.x + fx * fwd * size;
    const z = a.z + fz * fwd * size;
    const y = a.y + up * size;
    const w = 0.16 * Math.max(1, size);
    const lum = 1.6 * k;
    for (const side of SIDES) {
      const sx = fz * apart * size * side;
      const sz = -fx * apart * size * side;
      glows.addFlat(x + sx, y, z + sz, a.heading, w, w, r * lum, g * lum, b * lum, GLOW.disc);
    }
  }
}

const SIDES = [-1, 1] as const;
/** How bright an animal in the headlights is lit (a share of its colour, as glow). */
const BEAM_LIT = 0.8;
