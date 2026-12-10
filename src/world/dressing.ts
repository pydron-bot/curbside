/**
 * A map's dressing: the landmark models and the street furniture together
 * (world/islandWorld.ts builds it). main.ts adds `solids` to the collision
 * grid and hands the rest to the renderer (render/worldProps.ts), the
 * knockables to systems/knockables.ts and the poles to systems/poles.ts.
 * Pure data.
 */
import type { Rect } from './city';
import type { Landmarks } from './landmarkProps';
import type { KnockableItem } from '../systems/knockables';
import type { PoleItem } from '../systems/poles';
import type { StreetProps } from './streetProps';

export interface Dressing {
  street: StreetProps;
  landmarks: Landmarks;
  /** Everything solid, for the collision grid. */
  solids: Rect[];
  /** What a car knocks flying (ids: street props by index, landmark props from LANDMARK_KNOCK_ID up). */
  knockables: KnockableItem[];
  /** What a car at speed knocks down (lamp posts, signal poles; their boxes are among `solids`). */
  poles: PoleItem[];
}

/** Knockable ids of landmark props start here (street props use their own index). */
export const LANDMARK_KNOCK_ID = 1 << 20;
