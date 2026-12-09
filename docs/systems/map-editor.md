# The map editor (map files)

The editor for map files ([map-files.md](map-files.md)): Low Key, the test
lake, a player's map, or a NEW MAP. Stage 4 of the overhaul
([MAP_FORMAT.md](../MAP_FORMAT.md)). The grid City keeps its own editor
([world.md](world.md) *Map editor*) until stage 5.

## Opening it

TEST → MAP → MAP EDITOR on a graph world (desktop) opens this editor;
on the City the same button opens the grid one (`main.ts openMapEditor`
picks by `GRAPH_WORLD`; the button's sub label says which). Its code
loads the first time (`ui/graphEditor` and its `game/` modules are in
`LAZY_SRC`), so `await __ub.mapEditor.open()` before reading
`__ub.mapEditor.editor`. It opens the map this page plays, preferring a
kept copy of it (below). The side panel's tabs: THIS MAP (name, author,
seed, selection, CHECKS, CHANGES), NEW MAP (name, width and depth
200–2000 m, LAND or ISLAND) and OPEN (the shipped maps and the ones kept
here, with DELETE for a kept one).

## Files

| File | What |
|---|---|
| `game/graphEditor.ts` | The edits, pure: each takes a `MapFile` and returns a new one (structural sharing; nothing mutates), or `{ error }` with why it was refused. New maps, roads, shapes, items, places, races, selections, fills |
| `game/graphEditorPick.ts` | Geometry: sampled curves (`CurveCache`), what's under a point (`picksAt`, top first; `nextPick` goes down the stack), handles and "+" handles (`ghostsOf`), `groundAt`, `RoadIndex` (a 32 m grid of road samples) |
| `game/graphEditorChecks.ts` | `checkMap` (CHECKS), `mapChanges` / `revertChange` (CHANGES), `roundTrips` |
| `game/editHistory.ts` | `History<T>`: undo and redo over snapshots, shared with the grid editor (`EditHistory`) |
| `game/mapView.ts` | The pan and zoom maths, shared with the grid editor and the pause menu's MAP (so it is in the app chunk, not lazy) |
| `ui/graphEditor.ts`, `ui/graphEditor.css` | The panel: draws on a 2D canvas, wires the tools (reuses `mapEditor.css`) |
| `world/customMaps.ts` | Maps kept on this device: text in and out, a leaf module |
| `world/worldMap.ts` | `mapForWorld`, `worldMap()`: the map file this page plays |

Tests: `tests/graphEditor.test.ts`.

## Tools and controls

Toolbar over the map (keys 1–5): **SELECT** (click selects, drag moves;
click again in the same place for what's under it), **ROAD** (click lays
junctions joined by road in the style chosen; click a junction to join
it; click on a road to put a junction there; Esc ends the chain),
**SHAPE** (land, sand or water: click corners, Enter or the first corner
closes), **AREA** (a named area's outline), **RACE** (the start, then
checkpoints; Enter finishes). **PLACE** (header) puts down content
(payphone, frenzy, package, a place or the safehouse / tow yard / export
bay), buildings (lots by kind, pads, piers, boats, parking) and the
props; click the map to put it there.

- Drag a junction onto another to merge them. Select a road to see its
  "+" handles: drag one to bend the road (a curve handle, `via`); drag a
  handle to move it, Del removes it. Shapes and races have "+" handles
  for corners and checkpoints the same way. Shift+drag moves a whole
  shape.
- R / Shift+R turns the selection by 22.5°. Del or Backspace deletes it
  (or the last draft point). Esc steps back: draft, chain, PLACE, tool,
  selection, then closes. Ctrl+Z / Ctrl+Shift+Z (or Y) undo and redo.
  WASD or arrows pan, wheel or +/− zoom, 0 fits the map.
- **Junction panel:** control (none: give way to main roads; LIGHTS;
  STOP), a dead end's BARRIER. **Road panel:** style (boulevard, street, lane,
  causeway: each a preset of width, median, lanes, speed, main road),
  width, median, lanes each way or one way (FLIP), access (open, closed,
  pedestrian), MAIN ROAD, limit, LEVEL (a bridge or overpass: a `deck`; see
  [decks.md](decks.md); height and ramps), STRAIGHTEN. **Shape panel:** kind, order (later
  shapes draw over earlier ones), FILL with a prop kind at a spacing
  (keeps clear of roads and lots) and CLEAR. **Item panels:** a lot's kind, size,
  walls and roof; a pad's bays; a pier's length and lamp; a prop's kind
  and scale; a frenzy's goal, target and time; a race's name and par. The spawn and the police, fire and hospital stations
  move and turn with their bays; a station can be removed, not added.
- A payphone or place that a job, arc or another place uses won't
  delete (`usersOf`); a pier takes its slips with it.

**Sound.** Editing is silent: placing, moving, drawing, selecting, the
tools, the panels, undo and redo, IMPORT / EXPORT and refused edits make
no sound (the status line says what happened). Only leaving makes one,
as every sheet does: closing the editor (`back`) and PLAY ON / VIEW IN 3D
(`confirm`). The grid City's editor (`ui/mapEditor.ts`) is the same.

## CHECKS and CHANGES

`checkMap` runs 250 ms after the last edit (about 100 ms on Low Key) and
lists, errors first, each clickable to jump to it: what the reader
(`parseMapFile`) would drop or refuse, mapped to the entry; no drivable
road; junctions with no roads; groups of junctions cut off from the rest;
traffic trapped by one-way streets (a strongly connected component with
no way out); roads that cross with no junction; roads into the water
that aren't a causeway or a bridge; the spawn or a station in the water
or far from a road; content over 40 m from a road; packages in the
water; checkpoints off the road; lots on a road or in the water. Low Key
and the test lake report nothing.

CHANGES lists what's different from the map as opened (a junction
MOVED, a road BENT or REJOINED, props by count), each with REVERT;
RESET ALL goes back to the map as opened.

## Keeping, playing and the files

- **Kept maps.** Every edit saves the map's text to
  `localStorage['curbside.mapfile.<id>']` (`world/customMaps.ts`). A
  shipped map edited is kept under its own id (`lowkey`); put back as
  shipped, its copy goes. The world `custom:<id>` plays a kept map
  (`mapChoice.worldEntry` builds its entry, hidden, with the map's name);
  its save is `curbside.save.custom:<id>` (`worldSaveKey`), apart from the
  shipped map's. A kept map that no longer reads plays Low Key.
- **PLAY ON** reloads into `?world=custom:<id>` (or the shipped id when
  nothing changed). Refused when the map doesn't read, has no open road,
  or the browser won't keep it (then EXPORT).
  **VIEW IN 3D** does the same with `edit=1&look=x,z`: the game opens in
  observe over the selection (`game/editorLook.ts`), and the URL is
  tidied.
- **EXPORT** downloads `<id>.json` (canonical, `serializeMapFile`) and
  copies it. **IMPORT** (or a file dropped on the editor) reads one: the
  same id is one undo step on the open map, another id opens as its own
  map; entries the reader skipped are listed. Export then import gives
  the same bytes. To change a shipped map, export it and commit it as
  `src/world/maps/<id>.json`.
- Jobs, gangs and arcs aren't edited here: they go out and come back in
  the file.

## Budget

The editor is a 2D canvas over the paused game: no draw calls of its own.
Curves are sampled once per edge object (`CurveCache`, a WeakMap); props
draw only zoomed in (`PROPS_FROM_SCALE`). The games it plays drew 50
calls (Low Key edited) and 43 (a small new map) at 1280×720.

## Gaps

Jobs' steps, gangs and arcs edit as file text only; no adding a police,
fire or hospital station; slips move and go but aren't added; VIEW IN 3D
reloads rather than rebuilding live; MY MAPS on the title is stage 6.
