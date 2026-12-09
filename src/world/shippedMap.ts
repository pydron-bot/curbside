/**
 * The map edits the game boots with (W3-D).
 *
 * SHIPPED_MAP is src/world/maps/city.json, bundled (it's small, the boot is
 * synchronous, and an offline PWA has it with the code). Anything malformed
 * in it is dropped; the tests fail on any problem, so a broken file can't
 * reach main.
 *
 * ACTIVE_MAP is what this page plays: the shipped map.
 */
import raw from './maps/city.json';
import { parseMapEdits, type MapEdits } from './mapEdits';

const parsed = parseMapEdits(raw);
export const SHIPPED_MAP = parsed.edits;
/** What parseMapEdits dropped from the committed file (tests require none). */
export const SHIPPED_MAP_PROBLEMS: readonly string[] = parsed.problems;

/** The map this page plays (the shipped one: the grid editor that previewed local edits went with the grid City). */
export const ACTIVE_MAP: MapEdits = SHIPPED_MAP;
