import { BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { standInGeometry } from './propStandIns';
import { surfaceFor, type PropModels } from './propModels';
import { COUNTRY_SOLIDS } from '../world/countryProps';

/**
 * Stand-ins for Northridge's trees, undergrowth and rocks until forest.glb
 * has them (docs/BLENDER_TODO.md §17): props.glb's `tree_tall` scaled to
 * each conifer's size (a stand as five of them), `tree_round` for the aspen,
 * `palmetto`, `shrub` and `shrub_flower` for the undergrowth, boxes for the
 * logs, stumps and rocks, and the `_far` trees built here as cones. Each is
 * added only when no model of its root name is in, so the real ones swap in
 * by name. Crowns stay green-dominant (PropBatch finds leaves by colour).
 * If forest.glb fails, its solid pieces stand in as boxes.
 */

/** Recolour: material name → linear RGB (a crown darker or bluer, a trunk orange). */
type Paint = Readonly<Record<string, readonly [number, number, number]>>;

const FIR: Paint = {};
const SPRUCE: Paint = { leaf_dark: [0.016, 0.092, 0.06] };
const PINE: Paint = { leaf_dark: [0.035, 0.12, 0.03], trunk: [0.28, 0.1, 0.035] };
const YOUNG: Paint = { leaf_dark: [0.04, 0.17, 0.05] };
const ASPEN: Paint = { leaf: [0.13, 0.27, 0.035], trunk: [0.62, 0.6, 0.52] };
const CEDAR: Paint = { leaf: [0.1, 0.21, 0.035], leaf_light: [0.21, 0.35, 0.06], leaf_dark: [0.05, 0.12, 0.025], trunk: [0.25, 0.09, 0.04] };
const STRAW: Paint = { leaf: [0.42, 0.36, 0.13], leaf_light: [0.55, 0.47, 0.2], leaf_dark: [0.3, 0.27, 0.1] };

/** A stand's firs: x, z, height (of the stand-in's ×1.7), across. On one ~10 m footprint, crowns overlapping. */
const STAND: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 0, 1, 1],
  [2.1, 0.9, 0.78, 0.85],
  [-1.6, 1.5, 0.9, 0.9],
  [0.6, -2.1, 0.7, 0.8],
  [-1.5, -1.3, 0.84, 0.88],
];

export function addForestModels(models: PropModels): void {
  const tall = models.geometry('tree_tall');
  const round = models.geometry('tree_round');
  const add = (name: string, make: () => BufferGeometry | null) => {
    if (models.has(name)) return;
    const g = make();
    if (g) models.addGeometry(name, g);
  };
  if (tall) {
    add('fir', () => scaled(tall, 1.55, 1.7, FIR));
    add('spruce', () => scaled(tall, 0.95, 1.43, SPRUCE));
    add('pine', () => scaled(tall, 1.65, 1.8, PINE));
    add('fir_young', () => scaled(tall, 0.67, 0.63, YOUNG));
    add('fir_stand', () => mergeGeometries(STAND.map(([x, z, h, s]) => scaled(tall, 1.55 * s, 1.7 * h, FIR, x, z))));
    add('cedar', () => scaled(tall, 1.7, 1.6, CEDAR));
    add('fir_tall', () => scaled(tall, 1.8, 2.1, FIR));
    add('pine_stand', () => mergeGeometries(STAND.slice(0, 4).map(([x, z, h, s]) => scaled(tall, 1.65 * s, 1.8 * h, PINE, x * 1.3, z * 1.3))));
    add('spruce_stand', () => mergeGeometries(STAND.map(([x, z, h, s]) => scaled(tall, 0.95 * s, 1.43 * h, SPRUCE, x, z))));
  }
  // A snag: a bare grey trunk.
  add('snag', () => standInGeometry('snag', [['trunk', '#8a8a84', 0, 0, 0, 0.5, 8, 0.5]]));
  if (round) add('aspen', () => scaled(round, 1.3, 1.4, ASPEN));
  // The far trees: a double cone each (the stand's five), its trunk a stub.
  add('fir_far', () => farTree([[0, 0, 1, 1]], 0.016, 0.1, 0.035));
  add('pine_far', () => farTree([[0, 0, 1.06, 1.06]], 0.035, 0.12, 0.03));
  add('stand_far', () => farTree(STAND, 0.016, 0.1, 0.035));
  const palmetto = models.geometry('palmetto');
  const shrub = models.geometry('shrub');
  const flower = models.geometry('shrub_flower');
  if (palmetto) add('fern', () => scaled(palmetto, 0.65, 0.55, {}));
  if (shrub) {
    add('salal', () => scaled(shrub, 1.05, 0.85, { leaf: [0.02, 0.1, 0.035], leaf_light: [0.05, 0.17, 0.05] }));
    add('tall_grass', () => scaled(shrub, 0.7, 0.8, STRAW));
  }
  if (flower) add('wildflowers', () => scaled(flower, 1.3, 0.5, {}));
  add('log_fallen', () =>
    standInGeometry('log_fallen', [
      ['wood', '#4a3424', 0, 0, 0, 0.7, 0.62, 8],
      ['moss', '#3f5a22', 0, 0.62, -0.6, 0.5, 0.08, 5.6],
      ['wood', '#3a281b', 0, 0, 3.9, 1.6, 1.2, 0.5],
    ]),
  );
  add('log_short', () =>
    standInGeometry('log_short', [
      ['wood', '#5a4230', 0, 0, 0, 0.5, 0.48, 4],
      ['wood', '#c8a878', 0, 0, 2.01, 0.42, 0.42, 0.02],
      ['wood', '#c8a878', 0, 0, -2.01, 0.42, 0.42, 0.02],
    ]),
  );
  add('stump', () => standInGeometry('stump', [['wood', '#4f3825', 0, 0, 0, 0.9, 0.6, 0.9], ['wood', '#a88660', 0, 0.6, 0, 0.7, 0.02, 0.7]]));
  // forest.glb's solid pieces, if it didn't load: their solid boxes, in a colour and to a height (world/countryProps.ts).
  for (const [kind, boxes] of Object.entries(COUNTRY_SOLIDS)) {
    const [hex, h] = PIECE[kind] ?? ['#7a6a5a', 2];
    add(kind, () => standInGeometry(kind, boxes!.map(([x, z, hx, hz]) => ['paint', hex, x, 0, z, hx * 2, h, hz * 2] as const)));
  }
  add('boulder_s', () => standInGeometry('boulder_s', [['rock', '#77797a', 0, 0, 0, 0.9, 0.55, 0.8], ['rock', '#9a9b98', 0.05, 0.55, 0, 0.6, 0.12, 0.55]]));
  add('boulder_m', () =>
    standInGeometry('boulder_m', [
      ['rock', '#6e7071', 0, 0, 0, 1.8, 1.0, 1.5],
      ['rock', '#929390', 0.1, 1.0, -0.05, 1.3, 0.25, 1.1],
      ['moss', '#56652e', -0.2, 1.25, 0.1, 0.6, 0.04, 0.5],
    ]),
  );
}

/** The solid pieces' stand-ins: colour and height, m. */
const PIECE: Readonly<Record<string, readonly [string, number]>> = {
  car_stack: ['#7a6a5a', 2.2],
  car_wreck: ['#6a4a3a', 1.2],
  car_crusher: ['#d8b020', 3],
  scrap_pile: ['#6a4a3a', 2],
  chainlink_fence: ['#8a8c8e', 2.2],
  guard_rail: ['#a0a4a8', 0.8],
  barn: ['#9a2a22', 8],
  silo: ['#a0a4a8', 10],
  church_steeple: ['#e8e4dc', 10],
  water_tower: ['#8a8c8e', 10],
  wigwam_burner: ['#6a3a22', 10],
  sawmill: ['#5a4a3a', 6],
  gas_canopy: ['#e8e8e8', 4.6],
  welcome_sign: ['#8a7a6a', 1.2],
  boulder_l: ['#77797a', 2.6],
  rock_cluster: ['#77797a', 2.2],
  crag: ['#77797a', 8],
  lookout_tower: ['#6a5238', 12],
  tunnel_portal: ['#a8a49a', 9],
  mine_entrance: ['#6e6a64', 4],
  drive_in_screen: ['#d8d8d0', 12],
  ski_lodge: ['#8a5a3a', 9],
  chairlift_tower: ['#8a8c8e', 10],
  covered_bridge: ['#9a2a22', 5],
  quarry_crusher: ['#d8b020', 5],
  carving_shop_sign: ['#7a5a3a', 2.5],
};

const m = new Matrix4();

/** A copy of `geo` scaled (across, up), moved to (x, z), its parts recoloured by material. */
function scaled(geo: BufferGeometry, across: number, up: number, paint: Paint, x = 0, z = 0): BufferGeometry {
  const g = geo.clone();
  g.applyMatrix4(m.makeScale(across, up, across).premultiply(new Matrix4().makeTranslation(x, 0, z)));
  const entries = Object.entries(paint);
  if (!entries.length) return g;
  // The GLB's surfaces don't keep their material names; match the colours they came with.
  const col = g.getAttribute('aColor') as BufferAttribute;
  const from = entries.map(([name]) => ORIGINAL[name]);
  for (let i = 0; i < col.count; i++) {
    for (let k = 0; k < entries.length; k++) {
      const o = from[k];
      if (!o || Math.abs(col.getX(i) - o[0]) > 0.004 || Math.abs(col.getY(i) - o[1]) > 0.004 || Math.abs(col.getZ(i) - o[2]) > 0.004) continue;
      const to = entries[k][1];
      col.setXYZ(i, to[0], to[1], to[2]);
      break;
    }
  }
  return g;
}

/** props.glb's foliage and trunk colours (linear), as the GLB has them. */
const ORIGINAL: Readonly<Record<string, readonly [number, number, number]>> = {
  leaf: [0.045, 0.223, 0.045],
  leaf_light: [0.138, 0.361, 0.065],
  leaf_dark: [0.018, 0.117, 0.034],
  trunk: [0.107, 0.051, 0.023],
};

/** Eight-sided double cones (x, z, height, across of a ~9.5 m fir), with a trunk stub each: a far tree or stand. */
function farTree(trees: ReadonlyArray<readonly [number, number, number, number]>, r: number, g: number, b: number): BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const cone = (x: number, z: number, y0: number, y1: number, rad: number, k: number) => {
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
      // Counter-clockwise from outside: rim, apex, next rim.
      pos.push(x + Math.sin(a0) * rad, y0, z + Math.cos(a0) * rad, x + Math.sin(a1) * rad, y0, z + Math.cos(a1) * rad, x, y1, z);
      for (let v = 0; v < 3; v++) col.push(r * k, g * k, b * k);
    }
  };
  for (const [x, z, h, s] of trees) {
    cone(x, z, 1.4 * h, 6.6 * h, 2.5 * s, 1);
    cone(x, z, 5.2 * h, 9.5 * h, 1.7 * s, 1.35);
  }
  const g2 = new BufferGeometry();
  g2.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g2.computeVertexNormals();
  g2.setAttribute('aColor', new BufferAttribute(new Float32Array(col), 3));
  g2.setAttribute('aSurf', new BufferAttribute(new Float32Array(pos.length / 3).fill(surfaceFor('leaf', 'fir_far')), 1));
  const stub = standInGeometry('fir_far', trees.map(([x, z]) => ['trunk', '#5a3a26', x, 0, z, 0.3, 1.5, 0.3] as const));
  return mergeGeometries([g2, stub]) ?? g2;
}
