# UI

Plain DOM over the canvas, one stylesheet per area (`tokens.css` for the
shared palette and safe-area edges, `title.css`, `menu.css`, `hud.css`,
`radar.css`, `touch.css`). `FrontDoor` (`src/ui/frontDoor.ts`) owns the
flow between title, pause, settings, how-to, rotate and countdown and
routes keyboard / gamepad navigation (`Input.consumeNav`) to whichever
screen is on top; `main.ts` hands it a few hooks. The HUD only writes to
the DOM what changed since the last frame; nothing in the per-frame paths
allocates.

Buttons act on taps, not clicks. A browser only makes a click from a lone
finger, and in play a thumb is nearly always on the stick or the pedals, so
`onTap(el, fn)` (`src/ui/tap.ts`; the decision, `tapTracker.ts`, is
unit-tested) judges touch and pen presses from pointer events: lifted within
14 px of where it landed, within 1.5 s, still over the button, its list not
scrolling (nor flung just before). `fn` runs in the touchend that follows (a
user gesture on every engine) and that touchend is cancelled, so no click
acts twice or lands on whatever the tap uncovered. With several fingers on
buttons the first to lift as a tap acts and the rest lift as nothing; a lone
finger held longer than 1.5 s is left to the browser's click, as before.
Mouse, keyboard and VoiceOver still arrive as click. `onTap` drops focus
before `fn` (so Enter can't click a mouse-focused button as well).
`MenuNav.add` uses it for every item; a new one-off button should too, never
a bare `click` listener.

**The title's map picks.** The other shipped maps sit under PLAY
(`titleWorlds` in `world/mapChoice.ts`: name, "To the island", icon);
picking one, or PLAY on a map in MY MAPS, reloads into it with
`switchWorld(id, { play: true })`, which leaves a mark in sessionStorage
(`curbside.playOnLoad`: the world and the time, read once by
`takePlayOnLoad`, good for 60 s), so that page goes straight into a run,
no title (a fresh City save into the cold open). The crossing's hand-off
(`curbside.crossing`) wins over it. With no tap on a title there, sound
starts on the first touch, click or key in play: `GameAudio` already
unlocks on any gesture (capture listeners on window, so no control can
swallow it; on iOS a touch counts as it lifts), and main.ts adds a one-off
`audio.unlock()` on the first `pointerdown` / `touchend` / `keydown`, as
for a crossing. The buttons under PLAY pair up two to a row; the last one
shown, if it's an odd one out, takes the whole row (`TitleScreen`'s
`title-wide`, set whenever a button comes or goes, so a hidden OBSERVE
leaves MY MAPS full width rather than beside a gap). Checked at 852×340
and 852×393 on each map, fresh and past the cold open.

Safe areas come from `env(safe-area-inset-*)` through `--safe-t/r/b/l` on
`:root`; a test can override those to emulate a notched phone
(`safeArea.ts` reads them back for JS layout). The touch layout is checked
at 852×393 and 852×340 (Safari's toolbar showing).

API for other systems:

```ts
// Look
look.time.set(22); look.time.speed = 0   // pin the clock (missions); speed is game hours per second
look.time.hour                           // current hour, 0..24
look.cars.setSiren(vehicle, on)          // police light bar + red/blue wash on the road
look.lighting.sky                        // current SkyState (night, exposure, ...)
worldUniforms.uWetness.value = 0..1      // wet roads (shaderLib.ts)
look.exposureBoost = 1.8                 // flash multiplier on the sky's exposure (ease it back to 1 yourself)
look.addGlowSource((glows, view) => …)   // add faked lights each frame: glows.addFlat / addUpright (glowSprites.ts)

// UI
frontDoor.title.addMode({ id, label, sub?, onSelect })   // a mode under PLAY (e.g. CHAOS RUN); removeMode(id).
                                                         // Picking it starts a fresh run like PLAY, then calls
                                                         // onSelect() to set the mode up on top of it.
frontDoor.play(mode?)                                    // the PLAY path itself (closes the title, fresh run)
onTap(el, fn, { clickOnly? })                            // a button that works with a thumb on the stick (tap.ts)
radar.setBlip(id, { x, z, kind?, colour?, icon?, pulse?, edgeArrow?, size? })
radar.removeBlip(id)
radar.setWaypoint(x, z) / radar.clearWaypoint()          // route along the roads + rim arrow when off-radar
radar.allBlips / radar.waypointAt / radar.mapImage()     // read only: what the pause menu's MAP draws
hud.score.notice(text, kind?)                            // a feed line without points
scanner.setEnabled(on)                                   // the police scanner's lines and pings (City life, Police scanner)
haptics.pulse(strength0to1, ms)                          // also fired by crash / explosion / shot / hurt events;
                                                         // haptics.enabled is off behind the title
```

Kinds: `objective`, `enemy`, `police`, `pickup`, `friend`, `shop`, `race`,
`marker` (each has a default colour).

## MY MAPS

The title's MY MAPS (`ui/myMaps.ts`, styles `myMaps.css`; the pure parts
in `ui/myMapsModel.ts`, tested in `tests/myMaps.test.ts`; wired by
`mountMyMaps` from main.ts) lists the player's maps kept on this device
(`world/customMaps.ts`, [map-editor.md](map-editor.md) *Keeping, playing
and the files*). The entry (under the other maps, `title-my-maps`) is on
every map's title from the start, a fresh save's too. A sheet on FrontDoor's stack;
its sounds are the menus' (click, confirm, back; success or fail on an
import).

- **The list:** the map being played first, then by name; each row its
  name (PLAYING, or YOUR LOW KEY for a kept copy of a shipped map), size
  (m), roads, author and bytes, or why it won't read or play, and PLAY,
  RENAME, EXPORT, DELETE. None kept: how to get one (the editor on a
  desktop, or IMPORT a shared file).
- **PLAY** reloads into `custom:<id>` (`switchWorld`, the save written
  first) straight into a run there (*The title's map picks*); on the map
  already in play (and unchanged since load) it starts the run.
- **RENAME:** a text field (16 px: iOS doesn't zoom), Enter saves, Esc
  cancels; the id and so the save stay. Typing doesn't reach the game's
  keys.
- **EXPORT:** `<id>.json`, canonical; a desktop downloads it, a phone hands
  it to the share sheet (Files, AirDrop) when it can, else downloads.
- **DELETE** asks first. With a save on this device: DELETE MAP (its
  progress stays, and comes back if the map is imported again under its
  id) or DELETE BOTH. Deleting the map being played goes back to the City
  (with BOTH, `Progress.stopSaving()` first so the page doesn't write it
  back).
- **IMPORT** (the file picker; on a desktop also a file dropped on the
  title or the sheet) reads it with `parseMapFile`. Refused: NOT IMPORTED
  with the reasons. Read with entries dropped: kept, and the reasons listed
  (`problemLines`: the same reason on many entries once with a count, six
  lines at most), with PLAY IT. The very same map already kept: said so.
  A taken id (`planImport`): a kept map's (REPLACE IT, its progress stays;
  KEEP BOTH under `<id>-2`, an id with neither a map nor a save; CANCEL)
  or a shipped map's (keep it as your copy of that map, which the map
  editor opens for it, or KEEP BOTH). Kept canonical; a browser that won't
  keep it says so.
- **MAP EDITOR** (header, a fine pointer only: hidden on touch screens)
  opens the editor over the title; the list refreshes when it closes.

Checked at 1280×720, 852×393 and 852×340 with the iPhone's safe areas
(three maps and a long name fit unscrolled at 340). Touch, mouse,
keyboard (arrows / WASD, Enter, Esc or Backspace: a question first, then
the sheet) and pad as every menu.

```ts
__ub.myMaps.open()                       // the sheet: kept(), importText(text, fileName)
__ub.myMaps.sheet                        // null until first opened
```

## The pause menu

`PauseOverlay` (`ui/pauseOverlay.ts`, styles in `menu.css`): the title
row, RESUME, a grid of buttons three to a row (SETTINGS, HOW TO PLAY,
MAP, then other systems' `addButton`s: DIAGNOSTICS, PROGRESS, SHOP,
OBSERVE), and RESTART / QUIT TO TITLE on a row of their own. A short last
row's buttons share it (flex-wrap); under 560 px wide, two to a row. The
card is 540 px wide at most. The title row is a three-column grid: the
title in the middle, the corner's buttons (`addCorner` TEST,
`addCornerButton` REPORT BUG) in the right-hand column, whose minimum is
their width; the left column gives way first, so the title moves over
instead of being covered. Checked at 1280×720, 852×393 and 852×340 with
the safe areas (four rows of buttons with everything on still fit at
852×340).

**MAP** (`ui/fullMap.ts`; the pure parts, `ui/fullMapModel.ts`, tested in
`tests/fullMapModel.test.ts`; `mountFullMap` wires it from `main.ts`): the
whole map as a sheet over the pause menu, the size of the safe area. It
draws the radar's own picture of the map (`Radar.mapImage()`: the City's
grid from `cityMap.ts`, a graph map's from `islandMap.ts` through
`useMapPainter`), the areas' names (a map file's areas at the inside point
furthest from their edges, `polyLabelSpot`; the City's districts by
sampling `areaNameAt`, `sampledLabels`), every radar blip (`Radar.allBlips`,
drawn with the radar's `blipMark`), the waypoint and its route along the
roads, the police's search area, and the player's arrow. A 2D canvas,
drawn only when the view changes (the game is paused): no draw calls,
nothing per frame. It opens centred on the player, 380 m across the
shorter side (`OPEN_SPAN`; no further out than 1 px per m, so a phone opens
closer), and zooms from the whole map (`scaleLimits`) to 6 px per m. Along
a side where the whole map fits, it's centred. KEY lists what's on the map
now (`mapKey`: you, the waypoint, then each kind of marker once, in
`RADAR_LEGEND`'s order; a letter with two meanings is told apart by kind
or colour); it starts open on screens 1000 px wide or more. Not a
teleport: a tap does nothing. Silent but for opening (`click`) and
closing (`back`), like the other sheets.

| | Mouse & keyboard | Touch | Gamepad |
|---|---|---|---|
| Move | drag, arrows / WASD | one-finger drag | stick / d-pad |
| Zoom | wheel, + / −, the buttons | pinch, the buttons | A: closer, then the whole map |
| Back to you | 0 or C, the target button | the target button | |
| Close | Esc, Backspace, × | × | B or Start |

```ts
__ub.fullMap.isOpen / .state            // the view: cx, cz (m), scale (CSS px per m), width, height
```

## Title highlights

**Title highlights** (`game/attractHighlights.ts`; when and which is
`ui/attractShow.ts`, pure and tested; the camera is `ui/titleCamera.ts`).
Behind the title the camera cruises after traffic (`ui/attract.ts`); after
10–14 s, then every 15–25 s of cruising, it cuts to something happening:
a police chase (the getaway; a scooter one in four), a street race (the
leader, then the winner), a car fire and its truck (framed together as the
truck comes in), a turf war, an accident and the argument, the ice cream
van and its queue, a bus pulling in at a stop, a busker and the crowd, a
mugging (the mugger), stray dogs after a runner. A shuffled round, never the
same twice running. **Nothing appears or vanishes on screen:** the scene
is set up out of view first, round a staging spot (`stagingSpot`, pure:
where a car of traffic or a passer-by is, at least `STAGE_MARGIN` 45 m
outside the ground in view and within `STAGE_REACH` 120 m of the camera;
none: it's skipped). While it's cued, `CityLife.stage` stands in for the
focus (`d.focus()`), so the TEST menu's `SceneStarter` and the scene's own
picks (the nearest corner, kerb, stop, door) land round there; `inView`
stays the camera's (staged, a dog chase takes a runner out of view and a
bus a stop whose riders and bus are out of sight). `CityLife.featured`
lifts its holds (the title, the cold open) and its people gather
(`lively`); every other scene stays held. The show steps before the sim
(`TitleCamera.step`), so what a start puts down is drawn where it is, not
for a frame wherever its pooled model was. The camera goes once the scene
has had something to show for 2 s (`preroll`: it arrives mid-action);
it's followed through its `subject()` until that says it's over (then 3 s
more) or for 25–40 s; one with nothing to show 8 s after starting, or that
won't start, is skipped for the next (four refusals in a row: cruise
again). Close by and on screen (the camera wandered over) it glides there;
otherwise the city fades out over 0.3 s (`.title-fade`, under the menu),
the camera jumps and the streets are filled round it, and it fades back in
over 0.5 s. A caption fades in for ~4.5 s under the version, top right
(`POLICE CHASE` / `NEON MILE`: the district). A highlight the show moved
on from before it was over, and any other the show set off (a race's
police chase; not the City's own buses and ice cream van), is ended (`Leftovers`, pure) at once if nothing of it (its
subject, its fire, any scene person or car) is in view, else as soon as
that's so or in the dark of the cut to the next (which fades rather than
glides while one is kept), so two never play on screen at once and
nothing vanishes in view: most are reset; the turf war and the runaway dog
are called off (`callOff`: the crews walk off, the walker goes; their
scenes are more than the highlight); the stray dogs' runner is done by
then. The burst main bursts the hydrant nearest the staging spot that's
at least 16 m outside the view (`Knockables.nearest`'s `skip`, via
`CityLife.inSight`), else a water main out of view, else it's skipped.
Highlights start only with the title open
(not under Settings or How to play). PLAY stops the show, clears `featured` and resets every scene with
the run (no title actors, no stars).
**Framing:** what the camera follows sits in the middle of the free area
right of the menu column, not the screen centre: `TitleScreen.menuRight`
(`.title-main`'s right edge in px, measured by a ResizeObserver, never per
frame) → half of it in px (`freeCentreOffsetPx`, capped at 70% of the width)
→ ground metres through the rig's camera (`groundPerPx`: height, tilt, FOV,
aspect; exact on the ground line through the look point, checked against the
projection at 852×393, 852×340, 1280×720 and 1920×1080) taken off the
camera's x, eased (`TitleFraming`, 2.5/s) as the layout changes or the
title closes. A gentler look-ahead behind the title (`LEAD_ATTRACT`; FxDirector
only sets the lead in play) and no lead of the attract camera's own on a
highlight keep a racer at 30 m/s in that area on a 340 px-high screen; in
play the rig is as before.

```ts
__ub.highlights.show.phase / .current   // 'cruise' | 'cue' | 'watch' | 'linger'; the highlight id
__ub.highlights.show.timing             // SHOW_TIMING: cruise, first, settle, preroll, watch, linger, tries (mutable for a test)
__ub.cityLife.stage                     // where a cued highlight is being set up (null otherwise)
```

## Observe mode

OBSERVE (`ui/observeMode.ts`; the pure logic is `game/observe.ts`, tested
in `tests/observe.test.ts`) hands you the camera over the live city with
no player: no HUD, radar, score, stars or touch controls
(`body[data-scene='observe']`). It's on the title beside CHAOS RUN
(`TitleScreen.addEntry`: laid out like a mode, starts no run) and in the
pause menu (`PauseOverlay.addButton`), both once the cold open has run or
whenever Test tools are on (`ObserveDeps.offered`, from
`ProgressDirector.offer`). Its line on the title names the map's place
(`watchLine(WORLD_ENTRY)`, from `WorldEntry.place` in
`world/mapChoice.ts`): "Watch the city", "Watch the island" (Low Key),
"Watch the valley" (Northridge), "Watch your map" (a player's own; their
copy of a shipped map keeps that map's); the unlock notice and PROGRESS's
STILL TO COME say the same.

| | Keyboard & mouse | Touch | Gamepad |
|---|---|---|---|
| Pan | WASD / arrows, or drag | one-finger drag | left stick |
| Zoom | wheel, Z / X (or + / −) | pinch | right stick up / down |
| Rotate | Q / E | two-finger twist | right stick left / right |
| Follow a car or person | click it; F or Enter: what's in the middle | tap it | A: what's in the middle |
| Next incident / start one / time / rain | N / I / T / U | the strip | Y / X / RB / LB |
| Leave | Esc, or EXIT | EXIT | B or Start |

**Camera.** `ObserveCamera` holds where it looks, its height and its yaw
(`CameraRig.yaw` turns the view; 0, as in play, keeps screen-up along
world −Z). A held pan eases to a speed of 0.9 m/s per m of height, at most
70 m/s (the streets fill round the camera at that pace); a drag keeps the
ground under the finger (`groundPerPx`); wheel and pinch zoom by a factor.
Every frame it's clamped: the focus stays over the city (±`HALF_EXTENT`),
the height between 12 m over open street and the tier's cap, and 8 m over
the tallest roof within 14 m of where the camera itself is (behind the
look point by its tilt, a little ahead of a pan: `roofFloor`). The rig
eases to it with no look-ahead and a quicker zoom (7/s); over 46 m
`Look.fogPush` pushes the fog out by the difference so the streets stay as
clear as from play height.

**Zoom-out per tier** (`OBSERVE_MAX_HEIGHT`): high 150 m, medium 130 m, low
100 m. Draw calls grow slowly with height; what bounds it is the streets
(the crowd lives within 60 m of the focus, traffic within 160 m) and the
phone's fill. Measured (SwiftShader, a fire and a chase on, worst of noon,
22:00 and 03:00, rotated 0° and 45°): `medium` at 852×393 peaks at 84 draw
calls at 130 m (81 at 110 m), `high` at 1280×720 at 108 at 150 m. The
smoke test checks the widest zoom, turned 45°, on every profile.

**The city lives with nobody playing.** The attract camera stands in as the
focus (`attract.active`: heat, combat, the crowd's target, stamps and the
marker all see "not playing") and is moved with this camera
(`attract.jump`), so Population, the scenes, `simLod`, the sound and the
pigeons work round where you look. `CityLifeDeps.observing` makes
`CityLife.live` true: no title, tutorial or activity holds, nor stars, and
people gather (`lively`) and fights, muggings, the food carts' rushes and
the ambulances' patients start as in play; anything that waits on the
player (`d.playing()`: handing a bag back, the film shoot made real, turf
on you) stays off. Over 64 m, `Population.maintain` keeps its spawns out
of a view shrunk about the focus to what 64 m sees (`spawnShield`,
`MaintainContext.spawnView`), not all of it: from high up the spawn rings
lie inside the view and the streets would empty (someone may appear at the
far edge, a few pixels tall). Nothing vanishes inside the real view. After
a long pan (over 110 m), once the camera slows, the streets are filled
round it (`maintainPopulation(true)`).

**Follow.** A tap or click (under 10 px and 450 ms) picks the car or person
under it (`pickFollow`: footprint plus a slop that grows with the zoom,
nearest edge first, a person over a car about as near); the camera rides
along (velocity fed forward, the gap closed, up to 80 m/s) until you pan
or drag, or it's recycled. NEXT INCIDENT visits the running scenes with a
`subject()` in turn (`nextLive`) and follows it: close and on screen it
glides, otherwise it fades across like the title's cut (0.3 s out, jump,
streets filled, 0.5 s in) with a caption (`POLICE CHASE` / `NEON MILE`).
Nothing on: it starts one of the title's highlights near the camera (its
hours kept), as the show would.

**Start.** START opens a palette of every city scene (the TEST menu's
`SCENES` but rain, the V2 incidents included), started round the camera
with `SceneStarter.start` like the TEST menu but with no test tools and no
taint. A scene with a subject is followed into view (one that has nothing
to show yet, a turf war gathering or a fight squaring up, is waited on for
up to 10 s); the ambulance, the alarm and the food carts happen round the
point. Some need the spot (an accident wants two cars close, a bus a
shelter near), as in the TEST menu. TIME moves the day on to the next of
dawn, noon, golden hour, dusk, night and the small hours (`nextHour`);
RAIN starts or stops a shower at once (for 10 minutes, then the weather's
own cycle).

**No UI in the way.** One strip (EXIT, NEXT INCIDENT, FOLLOW / LET GO,
START, TIME, RAIN), key or pad hints under it, a result line over it; it
fades after 4 s without input (`IdleFade`; not while the palette is open)
and comes back on any key, mouse move, touch or stick. The district's
name shows top right as you cross into it. Labels hide under 700 px wide,
the hints at 340 px high.

**Leaving** (EXIT, Esc, Start or B: `ObserveMode` is a sheet on FrontDoor's
stack, the palette over it) restores what you came from. From the title:
its camera and show start again where you are, its menu opens. From a
paused run: the run was held all along. `holdsRun` makes main.ts skip
heat, score, stunts, nitro, the activity's clocks (`progress.step`,
`simScale`) and the player's own step and collisions, and treat the
player's car, the activity's cars, the police units' cars and any road
rager after the player as held (`held(v)`): not driven, not hit, not hurt,
put back where they were each step. On the way out each held car's state
and damage, the player on foot, the hour and the weather are put back as
they were on the way in, the streets are filled round the player, the
camera snaps back to its spot and height, and the pause menu is up again.
An app switch while observing doesn't pause (nothing to lose; from the
title it's also a safe point for an app update).

```ts
__ub.observe.enterFromTitle() / .enterFromRun() / .exit()
__ub.observe.cam                          // ObserveCamera: x, z, height, yaw (clamped every frame)
__ub.observe.next() / .spawn(sceneId) / .nudgeTime() / .toggleRain()
__ub.observe.active / .holdsRun / .held(vehicle)
```
