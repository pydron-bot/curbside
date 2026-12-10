/**
 * The story jobs, built for play from the map's content (game/content.ts:
 * the City's in maps/cityContent.json, a map file's its own). The City's
 * are two arcs: the main story, KEEP IT LOUD (Mayor Lull's Quiet Streets
 * Act against DOREEN, LIONEL and the sacked alarm fitter), by day from the
 * city's phones, and the Night Shift (VEX's tow crew, the old Graveyard
 * Shift jobs m1-m13, ids kept so saves keep their progress) after dark
 * from the docks-yard phone; s1, WRONG STOP, is the cold open's and rings
 * no phone. The script and the cast are in docs/STORY.md.
 *
 * Points a job takes from a place (`at`) follow it: the export bay and the
 * safehouse are passed in.
 */
import type { MissionDef } from './missions';
import { content, placeJobs } from '../game/content';

type Point = { x: number; z: number };

/** The jobs on the map this page plays. */
export function buildMissions(docks: (Point & { heading?: number }) | null, safehouse: Point | null): MissionDef[] {
  return placeJobs(content(), { docks: docks ?? undefined, safehouse: safehouse ?? undefined });
}
