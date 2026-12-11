import { DefaultLoadingManager, Scene, type ColorRepresentation } from 'three';
import { onSettingsChange, settings } from './core/settings';
import { playerBody } from './game/bodies';
import { registerSW } from 'virtual:pwa-register';
import { events } from './core/events';
import { BUILD_ID } from './core/build';
import { PlayLog, browserStorage } from './game/playLog';
import { Input } from './core/input';
import { FixedStep } from './core/loop';
import { SectionTimes } from './core/sectionTimes';
import { FrameSystems, type FrameContext } from './core/frameSystems';
import { expose, exposeGetter, installDebugHandle } from './core/debugHandle';
import { UpdateGate } from './core/updateGate';
import { PLAYER_ON_FOOT, copyPedState, stepPedestrian } from './entities/pedestrian';
import { SWIM, SWIM_DEPTH, Sinking, WADE, standHeight, swimsAt, type SinkHooks } from './systems/water';
import { DECK_TOP } from './world/islandWater';
import { Shark, type SharkHooks } from './systems/shark';
import { SharkFin } from './render/island/sharkFin';
import { rippleGlows, type Ripple } from './render/island/ripples';
import {
  CAR_BODY,
  GRAVITY,
  VEHICLE_BODIES,
  VEHICLE_HEALTH,
  VEHICLE_SPECS,
  COUNTRY_ARCHETYPES,
  copyVehicleState,
  createVehicleState,
  bikeThrows,
  driverDoorPosition,
  forwardSpeed,
  isBike,
  isPoliceArchetype,
  lateralSpeed,
  lerpAngle,
  slideOnSide,
  speed,
  stepVehicle,
  type VehicleArchetype,
  type VehicleControls,
} from './entities/vehicle';
import { Combat, type AimInput } from './game/combat';
import { SmokeClouds } from './systems/smoke';
import { Heat } from './game/heat';
import { NITRO_DRIFT, NITRO_MIN, NITRO_NEAR_MISS, NITRO_STUNT, Nitro } from './game/nitro';
import { HeatPresenter } from './game/heatPresenter';
import { Player } from './game/player';
import { ProgressDirector } from './game/progressDirector';
import { COUNTRY_TRAFFIC_MIX, CROWD_DESPAWN, Population, type CrowdPed, type ParkingSpot, type Vehicle } from './game/population';
import { Effects } from './render/effects';
import { FxDirector } from './render/fxDirector';
import { IslanderRoster, buildIslanders, islandPlaces } from './game/islanders';
import { Barks } from './game/barks';
import { IslandBarks } from './game/islandBarks';
import { TownNews, watchNews } from './game/townNews';
import { NEWS_LINES } from './game/newsLines';
import { WelcomeSign } from './ui/welcomeSign';
import { SpeechOverlay } from './ui/speechOverlay';
import { TalkPanel } from './ui/talkPanel';
import { IslandTalk } from './game/islandTalk';
import { CITY_PROMPTS, KEY_PROMPTS, RIDGE_PROMPTS } from './game/playerLines';
import { buildCitizens } from './game/citizens';
import { TownsfolkView } from './game/townsfolk';
import { IslanderMemory } from './game/islanderMemory';
import { FEAR, IslandMemoryHooks } from './game/islandMemoryHooks';
import { flashCar } from './systems/passersBy';
import { useWetGround } from './render/fxDriving';
import { viewAngle } from './render/viewAngle';
import { CameraRig } from './render/cameraRig';
import { DynamicResolution } from './render/dynamicResolution';
import { GpuLayers } from './render/gpuLayers';
import { crowdTestScale, loadPerfTests, perfTests, perfTestsLabel, simStepCap, trafficTestScale } from './core/perfTests';
import { emptySummary, FrameStats, formatFps, formatFrameStats } from './core/frameStats';
import { Look, type PlayerView } from './render/look';
import { addHeatLook } from './render/heatLook';
import { CombatLook } from './render/combatLook';
import { StingerLook } from './render/stingerLook';
import { ChargeLook } from './render/chargeLook';
import { SteamLook } from './render/steamLook';
import { GullLook } from './render/gullMesh';
import { WaterLook } from './render/waterLook';
import { Fireworks } from './render/fireworks';
import { planSteamVents } from './world/steamVents';
import { canDetonate, detonateHint } from './systems/charges';
import { SmokeLook } from './render/smokeLook';
import { PeoplePose } from './render/peoplePose';
import { PigeonLook } from './render/pigeonMesh';
import { createRenderer } from './render/post';
import { getQuality, setQualityTier } from './render/quality';
import { VehicleModels } from './render/vehicleModels';
import { charVehicle, restoreVehicleLook } from './render/vehicleLooks';
import { fullRatePed, knockDown, pedObstacleWidth, provoke, resumeWalking, scare, newPed, stepCrowdPed, type Target } from './systems/crowd';
import { SimLod } from './systems/simLod';
import { holdsFire } from './systems/police';
import { WEAPONS, WEAPON_ORDER, type WeaponKind } from './systems/weapons';
import { toolFor } from './systems/serviceTools';
import { PICKUP_RESPAWN, pickupAt, respawnPickups } from './world/pickups';
import {
  PLAYER_CRASH_SHARE,
  applyDamage,
  createDamage,
  FIRE_AT,
  crashDamage,
  damageStage,
  impactDamage,
  landingDamage,
  markPlayerHit,
  stepDamage,
} from './systems/damage';
import { StuntTracker } from './systems/stunts';
import { enteringRamp, rampSolids, rideRamps } from './world/ramps';
import { RampMesh } from './render/rampMesh';
import {
  bodiesMayTouch,
  bodyDistance,
  bodyOf,
  collidePedStatic,
  collidePedVehicle,
  collideVehicleStatic,
  collideVehicles,
  type CarContact,
} from './systems/physics';
import { Score, rammed, smashCredit, type Award } from './systems/score';
import { PIT_COP_BONUS, PIT_MIN_SPIN, PitCredit } from './systems/pit';
import { vehicleObstacles, type Obstacle } from './systems/traffic';
import type { PauseReason } from './ui/pauseOverlay';
import { loadBest } from './ui/scoreHud';
import { StampHud } from './ui/stampHud';
import { MomentCard } from './ui/momentCard';
import { Stamps } from './game/stamps';
import { Scanner } from './game/scanner';
import { ScannerHud } from './ui/scannerHud';
import type { StampId } from './systems/stamps';
import { mountTouchControls } from './ui/touchControls';
import { mountCarButtons } from './ui/carButtons';
import { CombatHud } from './ui/combatHud';
import { AIM_TURN_RATE, aimHeading, approachAngle } from './core/aim';
import { getDevice } from './render/quality';
import { AttractCamera, LEAD_ATTRACT } from './ui/attract';
import { TitleCamera } from './ui/titleCamera';
import { AttractHighlights } from './game/attractHighlights';
import { storyScenes } from './game/sceneStarter';
import { dominoAward } from './systems/mess';
import { FrontDoor } from './ui/frontDoor';
import { finePointer, mountMyMaps } from './ui/myMaps';
import { addDiagnosticsButton, Diagnostics } from './ui/diagnostics';
import { blockBrowserGestures } from './ui/gestures';
import { Haptics } from './ui/haptics';
import { Hud, createHudFrame, gaugeTopSpeed, type CarHud } from './ui/hud';
import { mouseGround, updateMouseAim } from './ui/mouseAim';
import { Radar } from './ui/radar';
import { mountFullMap } from './ui/fullMap';
import { ThreatIndicators } from './ui/threats';
import { enterGameMode } from './ui/titleScreen';
import { WantedHud } from './ui/wantedHud';
import { ScreenAwake } from './ui/wakeLock';
import { type Rect } from './world/city';
import { RURAL, ruralAt } from './world/islandField';
import { StaticGrid } from './world/collision';
import { Decks, floorOf, sameLevel, upOnDeck } from './world/decks';
import { mulberry32 } from './world/random';
import { Knockables, type KnockableItem } from './systems/knockables';
import { KnockFx } from './render/knockFx';
import { Poles, poleDamage, type PoleItem } from './systems/poles';
import { PoleFx } from './render/poleFx';
import { WORLD, WORLD_ENTRY, switchWorld, takePlayOnLoad, titleWorlds, worldEntry } from './world/mapChoice';
import { worldMap } from './world/worldMap';
import { useGraphWorld } from './game/graphWorldHooks';
import { buildIslandWorld } from './world/islandWorld';
import { signalGlows } from './render/island/signalGlows';
import { GameAudio, createAudioFrame, createCarSound, describeCar } from './audio/gameAudio';
import { StreetLife } from './game/streetLife';
import { CityLife, type Scene as CityScene } from './game/cityLife';
import { Medics } from './game/scenes/medics';
import { Reactions } from './game/scenes/reactions';
import { Seaside } from './game/scenes/seaside';
import { Boats } from './systems/boats';
import { SeasideLook } from './render/island/seasideLook';
import { CrasherBlips } from './game/crasherBlips';
import { TipOffBlip } from './game/tipOffBlip';
import { activityHolds } from './systems/cityScenes';
import { openingStage } from './game/modes/openingMode';
import { CityLifeLook } from './render/cityLifeLook';
import { incidentsLook } from './render/incidentsLook';
import { driversLook } from './render/driversLook';
import { cityEventsLook } from './render/cityEventsLook';
import { streetScenesLook } from './render/streetScenesLook';
import { CityMood } from './game/cityMood';
import { atmosphereLook } from './render/atmosphereLook';
import { peopleLook } from './render/peopleLook';
import { alarmLook, fireLook, toolsLook, towLook } from './render/emergencyLook';
import { RaceLook, RoadsideLook } from './render/trafficLook';
import { mountRadioToast } from './ui/radioToast';
import { publicUrl } from './core/paths';
import { BreachSystem, Breaches, blastKindOf } from './systems/breaches';
import { Destruction } from './render/destruction';
import { BlowWall } from './ui/blowWall';
import { len2 } from './core/len';
import { TestTools } from './game/testTools';
import { mountTestCorner } from './ui/testCorner';
import type { TestMenu } from './ui/testMenu';
import { LabelsOverlay, toggleLabels } from './ui/labelsOverlay';
import { describeWorld, type LabelWorld } from './game/debugLabels';
import { emptyCounts, formatCounts } from './core/sceneCounts';
import { EventTrail } from './core/eventTrail';
import { SceneCensus } from './render/sceneCensus';
import { snapshotView } from './render/snapshot';
import { enableSeeThrough, worldUniforms } from './render/shaderLib';
import { addBugReportButton, BugReportSheet } from './ui/bugReport';
import { ObserveMode } from './ui/observeMode';
import type { GraphEditor } from './ui/graphEditor';
import type { LookPanel } from './ui/lookPanel';
import { lookTuning } from './render/lookLive';
import { LOOK_SPECS } from './render/lookTuning';
import { editorLookAt } from './game/editorLook';
import { DISTRICT_NAMES, districtAt } from './world/districts';
import { crossingRoads } from './game/crossing';
import { Crossing, waitingHandoff } from './game/crossingRuntime';
import { CrossingMist } from './ui/crossingMist';
import { crunchOf, rideGrip, surfaceSampler, type Surface } from './world/looseGround';
import { useLooseGround } from './render/fxDriving';
import { walkerShare } from './systems/countryWalkers';
import { activeWalks } from './systems/crowd';
import { SNOW_SHARE } from './render/fxWeather';
import { WildlifeLife } from './game/wildlifeLife';
import { Hunters, Ploughs } from './game/northridgeScenes';
import { NorthridgeLook } from './render/northridgeLook';
import { Bigfoot, DayCount, WATER_BOMBERS, forestEdge } from './systems/northridgePicks';
import { WildlifeLook } from './render/wildlifeLook';
import { crowSpots, habitatSampler, wildSpots } from './world/wildHabitat';
import { Pigeons, usePigeonSpots } from './systems/pigeons';

const app = document.getElementById('app')!;

/** How close (m, centre to centre) you must be to get into a car. */
const ENTER_RANGE = 4;
/** Cars moving faster than this can't be boarded. */
const ENTER_MAX_SPEED = 6;
/** Beside a long body, the reach counts from its side (a sedan's door is ~0.6 m from its body, 1.6 m from its centre). */
const ENTER_BODY_SLACK = 1;
/**
 * On foot: tuned for a landscape phone; a 16:9 desktop sees less across at
 * the same height, so it sits higher (~42 × 23 m on screen) to keep NPC
 * gunfights (22–24 m) and the pistol's 32 m in view.
 */
const CAMERA_FOOT: readonly [number, number] = getDevice().handheld ? [20, 24] : [27, 31];
/** Mouse aim leads the view toward the cursor by this share of its ground offset, at most this far (m). */
const MOUSE_LEAD = 0.3;
const MOUSE_LEAD_MAX = 8;
const CAMERA_CAR = [26, 64] as const;
/** The title screen's slow cruise over traffic. */
const CAMERA_ATTRACT = [34, 46] as const;
/** Passing this close (centre to centre) at speed without touching is a near miss. */
const NEAR_MISS_DIST = 3.4;
const NEAR_MISS_SPEED = 10;
/** The map this page plays (The City, Low Key, Northridge, a map file: docs/MAP_FORMAT.md), built into its world. */
const world = buildIslandWorld(worldMap());
/** Its traffic lights: its drivers, walkers and scenes run on its road graph (game/graphWorldHooks.ts). */
const signals = useGraphWorld(world);
/** Low Key's share of the city's traffic (a small town, but a busy one). */
const ISLAND_TRAFFIC = 0.75;
/** A small resort town in season: about as busy as the old town (the owner wanted it busier than 0.8). */
const ISLAND_CROWD = 1.05;
/** Northridge: the crowd by the roads (town streets full, a walker now and then on the country roads); null elsewhere. */
const walkersAt = walkerShare(activeWalks(), world.island.graph);
const SPAWN_POINT = { x: world.island.spawn.x, z: world.island.spawn.z };
/** Crashes slower than this (m/s closing speed) aren't worth an event. */
const CRASH_EVENT_MIN = 2.5;

// --- Renderer ---
const renderer = createRenderer();
expose('renderer', renderer);
app.append(renderer.domElement);
const resolution = new DynamicResolution(renderer);
expose('resolution', resolution);
const frameStats = new FrameStats();
const frameSummary = emptySummary();
/** JS ms per frame by system, for harnesses (__ub.simProfile; off unless started). */
const prof = new SectionTimes([
  'sim', 'obstacles', 'drive', 'physics', 'crowd', 'collide', 'carPairs', 'pedCollide',
  'scenes', 'heat', 'combat', 'maintain', 'people', 'pigeons', 'frame',
]);
const [P_SIM, P_OBSTACLES, P_DRIVE, P_PHYSICS, P_CROWD, P_COLLIDE, P_CARPAIRS, P_PEDCOLLIDE] = [0, 1, 2, 3, 4, 5, 6, 7];
const [P_SCENES, P_HEAT, P_COMBAT, P_MAINTAIN, P_PEOPLE, P_PIGEONS, P_FRAME] = [8, 9, 10, 11, 12, 13, 14];
/** Looks and overlays updated every frame, in the order added (core/frameSystems.ts): add a new one where it's made. */
const frameSystems = new FrameSystems();

// --- Scene ---
const scene = new Scene();
const city = world.city;
/** A map with the City's buildings (world/cityLots.ts) lives as the City does: its people, their lines, its density and kerbside parking. */
const cityWays = city.buildings.length > 0;
/** A mountain map (Northridge: a forest or rural grounds) speaks and looks like a mountain town. */
const ridgeWays = !cityWays && (world.forest !== null || world.field.rural !== null);
// Fetch only this map's dialogue chunk before scheduling any rAF callbacks (so main.ts runs synchronously thereafter).
const dialogueLines = await (cityWays
  ? Promise.all([import('./game/cityBarkLines'), import('./game/cityTalkLines')]).then(([b, t]) => ({ barks: b.CITY_BARK_LINES, talk: t.CITY_TALK_LINES }))
  : ridgeWays
    ? import('./game/ridgeLines').then((m) => ({ barks: m.RIDGE_BARK_LINES, talk: m.RIDGE_TALK_LINES }))
    : Promise.all([import('./game/barkLines'), import('./game/talkLines')]).then(([b, t]) => ({ barks: b.BARK_LINES, talk: t.TALK_LINES })));
expose('city', city);
expose('world', world);
const pickups = world.extras.pickups;
/** Stunt ramps and kickers: their sides and backs are solid. */
const ramps = world.extras.ramps;
expose('ramps', ramps);
/** Street furniture and landmark models: lamp posts, signal poles, bollards, booth walls... collide. */
const dressing = world.dressing;
expose('dressing', dressing);
const collision = new StaticGrid([...city.obstacles, ...dressing.solids]);
// A forest's trunks are circles in their own grid (world/forest.ts), not 25,000 boxes.
collision.circles = world.forest?.trunks ?? null;
// The country's loose ground under the tyres (world/looseGround.ts): grip, dust and ruts, the crunch. Null on paved maps.
const groundAt = surfaceSampler(world.island.graph, world.field);
useLooseGround(groundAt);
/** Bridges and overpasses (world/decks.ts): who's on which floor, the parapets up on a deck, the ramps the crowd keeps off. */
const decks = new Decks(world.island.graph, world.island.decks);
expose('decks', decks);
const rand = mulberry32(Date.now() >>> 0);
const rig = new CameraRig(1);
rig.angled = viewAngle(settings.view, location.search);
if (rig.angled) enableSeeThrough();
expose('rig', rig);
// Lights, time of day, ground, city, props, and the batched people/car/glow renderers.
const look = new Look(renderer, scene, city, rig, pickups, app, dressing.street, world);
expose('look', look);
look.props.setLandmarks(dressing.landmarks);
/** The destruction test's craters (systems/breaches.ts): building faces found through the collision grid, awnings from the city's plans. */
const breaches = new Breaches(
  city.buildings,
  collision,
  new Map<Rect, number>(city.buildings.map((b, i) => [b, i])),
  look.plans.map((p) => p.shopfronts.filter((s) => s.awning !== null)),
);
expose('breaches', breaches);
const effects = new Effects(scene);
expose('effects', effects);
look.useLowResFx(effects.lowRes);
/** Hydrants, bins, benches, cones: a car knocks them flying (they're back a minute later). */
const knockables = new Knockables(dressing.knockables);
expose('knockables', knockables);
const knockFx = new KnockFx(look.props, effects);
look.addGlowSource((_g, view) => knockFx.update(view));
/** Lamp posts and signal poles: solid, but a car at speed knocks them down, lights out (they're back a minute later). */
const poles = new Poles(dressing.poles, collision);
expose('poles', poles);
const poleFx = new PoleFx(look.props, effects);
look.addGlowSource((_g, view) => poleFx.update(view));
// Blown-up cars shed debris.glb's parts once it's in.
look.props.onLoaded(() => (effects.debris.parts = look.props.debris));
look.addGlowSource(() => effects.debris.drawParts());
const rampGrid = new StaticGrid(rampSolids(ramps));
scene.add(new RampMesh(ramps, look).mesh);
const stunts = new StuntTracker();
expose('stunts', stunts);
/** Northridge's wildlife lives here (world/wildHabitat.ts): the ground as habitats, the nearest road; null elsewhere. */
const wildHabitat = ridgeWays ? habitatSampler(world.island.graph, world.field, walkersAt) : null;
// On a mountain map the flocks are crows (crow.glb), warier, on the verges and fields as well as the town's pavements.
if (wildHabitat) usePigeonSpots(crowSpots(wildHabitat, Pigeons.spots()));
/** Pigeon flocks on plazas, parks and pavements that scatter at cars, runners and gunfire (one draw call). */
const pigeons = new PigeonLook(scene, look, collision, events, mulberry32((Date.now() ^ 0x5eed) >>> 0), publicUrl(ridgeWays ? 'assets/crow.glb' : 'assets/pigeon.glb'), ridgeWays ? 3 : 1);
expose('pigeons', pigeons);
/** Seagulls wheeling over the docks' shore (Low Key's piers) by day (one draw call while any is in view). */
const gulls = new GullLook(scene, look, city.seed, world.gulls);
expose('gulls', gulls);
/** Traffic lights: their clock runs with the sim; traffic stops on red, the lenses show it. */
expose('signals', signals);
look.props.signals = signals;
// Drivers pulling over for a siren stay in lane past road works at the kerb.
signals.setRoadworks(dressing.street.roadworks);

// --- Vehicles ---
const vehicles: Vehicle[] = [];
expose('vehicles', vehicles);
/** Off screen, the street's drivers, walkers and dogs think less often (systems/simLod.ts). */
const simLod = new SimLod();
/** The sim's level of detail (systems/simLod.ts): enabled = false runs everything every step. */
expose('simLod', simLod);
const lodView: Rect = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };

function createVehicle(archetype: VehicleArchetype, paint: ColorRepresentation): Vehicle {
  const sim = createVehicleState(0, 0, 0);
  sim.body = VEHICLE_BODIES[archetype];
  const mesh = look.cars.create(archetype, paint);
  scene.add(mesh.root);
  return {
    archetype,
    paint,
    sim,
    prev: { ...sim },
    mesh,
    ai: null,
    damage: createDamage(VEHICLE_HEALTH[archetype]),
    wreckAge: 0,
    charred: false,
  };
}

/** The map's parked cars (world/islandWorld.ts), put back on every respawn. */
const PARKED: ParkingSpot[] = world.parked;

/** Ready a recycled car for traffic: full health, and its proper look if it was a wreck or restyled. */
function resetVehicle(v: Vehicle, restyled: boolean) {
  v.damage = createDamage(VEHICLE_HEALTH[v.archetype]);
  v.sim.body = v.prev.body = VEHICLE_BODIES[v.archetype];
  v.wreckAge = 0;
  if (v.charred || restyled) restoreVehicleLook(v, look.cars);
}

const population = new Population(
  vehicles,
  {
    createVehicle,
    resetVehicle,
    createPedModel: (outfit, body) => {
      const model = look.characters.create(outfit, body);
      scene.add(model.root);
      return model;
    },
  },
  rand,
);
if (ridgeWays) population.trafficMix = COUNTRY_TRAFFIC_MIX;
expose('population', population);
/** The townsfolk: Low Key's islanders (game/islanders.ts) or the city's people (game/citizens.ts); the crowd is them. */
const islanders = !cityWays ? new IslanderRoster(buildIslanders(world.island), islandPlaces(world.island), world.island.hospital) : cityRoster();
/** A city's people (a map's city buildings: world/cityLots.ts). */
function cityRoster(): IslanderRoster {
  const town = buildCitizens(city, look.plans);
  return new IslanderRoster(town.people, town.places, city.hospital ?? null);
}
population.useRoster(islanders);
expose('islanders', islanders);
// The map's welcome sign (ui/welcomeSign.ts), up the first time a run starts on it.
const welcomeSign = !cityWays ? new WelcomeSign(document.body, WORLD_ENTRY.name, islanders.people.length, ridgeWays ? 'mountain' : 'beach') : null;
expose('welcomeSign', welcomeSign);
/** What the islanders remember of the player (game/islanderMemory.ts); loaded from the save once Progress is up. */
const townMemory = islanders ? new IslanderMemory(islanders) : null;
expose('townMemory', townMemory);

// Placeholder boxes show until the Blender-built models arrive; the country's vehicles are built only on a country map.
VehicleModels.load(publicUrl('assets/vehicles.glb'), publicUrl('assets/vehicle_decals.png'), (root) => ridgeWays || !COUNTRY_ARCHETYPES.has(root as VehicleArchetype)).then(
  (models) => {
    look.cars.setModels(models);
    resolution.holdOff(2); // new geometry uploads
    // Behind the title: compile the new car materials before anyone plays.
    requestAnimationFrame(() => warmShaders());
  },
  (err) => console.error('Failed to load vehicles.glb', err),
);

// --- Player ---
const player = new Player(events, SPAWN_POINT.x, SPAWN_POINT.z);
expose('player', player);
// The body picked on the title screen (CHARACTER), and a new pick at once.
const playerModel = look.characters.create({}, playerBody(settings.character));
expose('playerModel', playerModel);
scene.add(playerModel.root);
onSettingsChange((s) => look.characters.setBody(playerModel, playerBody(s.character)));
// God mode (TEST menu), for mayhem testing.
player.invulnerable = settings.godMode;
onSettingsChange((s) => (player.invulnerable = s.godMode));
// Settings → Neon filter: the title's tint and scanlines over the game.
const showNeonFilter = (s: { screenFilter: boolean }) => (look.neonFilter.hidden = !s.screenFilter);
onSettingsChange(showNeonFilter);
showNeonFilter(settings);

let viewW = 0;
let viewH = 0;
/**
 * Match the drawing buffer to #app's laid-out size. Checked every frame rather
 * than on 'resize': iOS home-screen apps fire resize before the rotated
 * dimensions are available, which left the canvas stuck at portrait size.
 * Returns true when the size changed (the buffer is cleared and must be redrawn).
 */
function fitToScreen(): boolean {
  const w = app.clientWidth;
  const h = app.clientHeight;
  if (w === viewW && h === viewH) return false;
  if (w === 0 || h === 0) return false;
  viewW = w;
  viewH = h;
  renderer.setSize(w, h, false); // CSS sizes the canvas; only set the buffer
  rig.resize(w / h);
  return true;
}
fitToScreen();
rig.setHeights(...CAMERA_FOOT);
look.props.setTreeEye(CAMERA_FOOT[0]);
rig.snapTo(player.ped.x, player.ped.z);

const viewRect: Rect = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
/** Observe mode (ui/observeMode.ts): a free camera over the city, no player; created with the menus, below. */
let observe: ObserveMode | null = null;
/** Attract mode: the sim runs behind the title with the camera cruising over traffic. */
const attract = new AttractCamera(rand);
expose('attract', attract);
attract.start(SPAWN_POINT.x, SPAWN_POINT.z);
const keepVehicles: Array<Vehicle | null> = [null, null];
/** Cars an activity needs kept (a mission's target, the Chaos Run car): filled by the progress director. */
const activityCars: Vehicle[] = [];
/** The hour and the rain for the crowd (game/cityMood.ts): busier nightlife, thinner rainy streets. */
const cityMood = new CityMood();
/**
 * Recycle and top up traffic and crowd; `seed` fills the streets from scratch
 * and puts the spawn point's parked cars back.
 */
// Diagnostics → LOW POWER TESTS (core/perfTests.ts), saved from the last session: before the first
// street is filled, so CROWD ½ / TRAFFIC ½ start a fresh launch thinned.
try {
  loadPerfTests(localStorage);
} catch {
  // Blocked storage: all off.
}
function maintainPopulation(seed = false, parked = seed) {
  // Behind the title the streets follow the attract camera instead.
  const at = attract.active ? attract : player.position;
  keepVehicles[0] = player.driving;
  keepVehicles[1] = player.lastDriven;
  keepVehicles.length = 2;
  // The car on a borrowed tow truck's hook isn't upkeep's to recycle.
  const hooked = towHooked();
  if (hooked) keepVehicles.push(hooked);
  for (const v of activityCars) keepVehicles.push(v);
  // A car with a sticky charge on it stays until the charge goes off (MAX_CHARGES cars at most).
  chargedCars(keepVehicles);
  // A held run's cars (Observe from the pause menu) wait where they are.
  if (observe?.holdsRun) for (const v of observe.heldCars) keepVehicles.push(v);
  population.maintain({
    x: at.x,
    z: at.z,
    vx: at.vx,
    vz: at.vz,
    view: rig.visibleGround(viewRect),
    // Observe's wide zoom: spawns kept out of a smaller patch round the camera.
    spawnView: observe?.spawnView(viewRect),
    keep: keepVehicles,
    // Low Key: a smaller town's traffic and crowd, on its road graph and sidewalks.
    trafficScale: getQuality().trafficScale * trafficTestScale() * (cityWays ? 1 : ISLAND_TRAFFIC),
    crowdScale: getQuality().crowdScale * crowdTestScale() * (cityWays ? cityMood.densityAt(at.x, at.z) : ISLAND_CROWD * (walkersAt ? walkersAt(at.x, at.z) : 1)),
    spawnWeight: walkersAt ? crowdWeight : cityMood.weight,
    seed,
    hour: look.time.hour,
    parked: parked ? PARKED : undefined,
  });
  maintainCity(seed);
  // Knocked-over furniture is back once nobody's looking.
  knockables.restore(viewRect, restoreProp);
  poles.restore(viewRect, liftPole);
}
const restoreProp = (k: KnockableItem) => look.props.restore(k.id);
const liftPole = (k: PoleItem) => poleFx.lift(k);
/** Where the crowd spawns: the city's mood, thinned on Northridge's country roads. */
const crowdWeight = (x: number, z: number) => cityMood.weight(x, z) * (walkersAt ? walkersAt(x, z) : 1);
/** The city's parked cars are topped up with the rest (set once CityLife exists, below). */
let maintainCity: (seed: boolean) => void = () => {};
/** The car on a borrowed tow truck's hook (set once CityLife exists, below). */
let towHooked: () => Vehicle | null = () => null;
/** Push the cars carrying a sticky charge (set once Combat exists, below). */
let chargedCars: (out: Array<Vehicle | null>) => void = () => {};
maintainPopulation(true);

// --- Score ---
const score = new Score(loadBest());
expose('score', score);
/** Every score award goes out as an event; the HUD (and audio, etc.) listen. */
const award = (a: Award | null) => {
  if (a) events.emit({ type: 'award', award: a });
};
/** Sim time each vehicle last earned a near miss, so one pass scores once. */
const nearMissAt = new Map<Vehicle, number>();
const pitCredit = new PitCredit<Vehicle>();
const pitSpun: Vehicle[] = [];
const simOf = (v: Vehicle) => v.sim;
let simTime = 0;

// Smoke grenades' clouds: Combat pours them, the police can't see through them.
const smoke = new SmokeClouds();

// --- Heat: wanted level, police, arrests, Pay 'n' Spray, traffic reactions ---
const heatView: Rect = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
const heat = new Heat({
  bus: events,
  city,
  grid: collision,
  vehicles,
  population,
  player,
  score,
  rand,
  view: () => rig.visibleGround(heatView),
  playing: () => !attract.active,
  award,
  ejectDriver,
  npcShoot,
  heliShoot: (hx, hz, x, z) => combat.heliShoot(hx, hz, x, z),
  repaint: (v) => look.cars.restyle(v.mesh, v.archetype, v.paint),
  // Resprays cost cash (the progress director sets the price and can refuse).
  pay: (cost) => progress.payRespray(cost),
  // A race or Chaos Run 3-2-1 holds the car: no bust while it can't move.
  held: () => progress.holdControls,
  bustFine: () => progress.bustShare(),
  witnesses: (crime, x, z) => cityLife.witnesses.report(crime, x, z),
  rammedSceneCop: (v) => cityLife.chases.rammed(v),
  adoptCrash: (v, impact) => cityLife.accidents.adopt(v, impact),
  smoke,
});
expose('heat', heat);
addHeatLook(look, heat, {
  scene,
  camera: () => rig.camera.position,
  playerCar: () => player.driving?.sim ?? null,
  knock: (kind, x, z, vx, vz) => knockFx.hit(kind, x, z, vx, vz),
});

// --- Combat: guns, fists, throws, rockets, drive-bys, blasts, fire ---
const combat = new Combat({
  bus: events,
  player,
  vehicles,
  crowd: population.crowd,
  grid: collision,
  rand,
  score,
  award,
  ejectDriver,
  now: () => simTime,
  playing: () => !attract.active,
  focus: () => ({ x: rig.focusX, z: rig.focusZ }),
  stars: () => heat.wanted.level,
  smoke,
  pose: playerModel,
});
expose('combat', combat);
const combatLook = new CombatLook(scene, look, effects, combat, population.crowd, player);
frameSystems.add('combatLook', 'world', (dt) => combatLook.update(dt));
const stingerLook = new StingerLook(scene, look, combat);
frameSystems.add('stingerLook', 'real', () => stingerLook.update());
const chargeLook = new ChargeLook(scene, look, combat);
frameSystems.add('chargeLook', 'real', () => chargeLook.update());
chargedCars = (out) => combat.charges.cars(out as Vehicle[]);
const smokeLook = new SmokeLook(look, effects, smoke, heat.police.units);
frameSystems.add('smokeLook', 'world', (dt) => smokeLook.update(dt));
// Steam from the road vents at night (render/steamLook.ts).
const steamLook = new SteamLook(effects, planSteamVents(city.seed));
frameSystems.add('steamLook', 'world', (dt, f) => steamLook.update(dt, f.view));
// Fountains in the plazas and sprinklers in the parks (render/waterLook.ts).
const parkWater = world.parkWater;
/** Park water (render/waterLook.ts): fountains, sprinklers, and the look that sprays them. */
expose('parkWater', parkWater);
const waterLook = new WaterLook(effects, parkWater.fountains, parkWater.sprinklers);
expose('waterLook', waterLook);
frameSystems.add('waterLook', 'world', (dt, f) => waterLook.update(dt, f.view));
// Midnight fireworks over downtown (render/fireworks.ts).
const fireworks = new Fireworks(effects);
look.addGlowSource((g) => fireworks.drawGlows(g));
frameSystems.add('fireworks', 'world', (dt, f) => fireworks.update(dt, look.time.hour, f.view));

// --- The city's own life (game/cityLife.ts): ambient scenes, parking, dropped guns ---
/** Where the city's life parks nothing: landmarks, ramps, spray bays, the spawn corner's cars, road works, bus stops. */
function cityAvoid() {
  return [
    ...dressing.landmarks.props.map((p) => ({ x: p.x, z: p.z, r: 11 })),
    ...ramps.map((r) => ({ x: r.x, z: r.z, r: 9 })),
    ...heat.shops.map((sh) => ({ x: sh.x, z: sh.z, r: 13 })),
    ...PARKED.map((p) => ({ x: p.x, z: p.z, r: 8 })),
    // Road works close the kerb strip, and a bus pulls in at a shelter: no parking in either.
    ...dressing.street.roadworks.map(({ area: a }) => ({ x: (a.minX + a.maxX) / 2, z: (a.minZ + a.maxZ) / 2, r: Math.hypot(a.maxX - a.minX, a.maxZ - a.minZ) / 2 + 4 })),
    ...dressing.street.busStops.map((b) => ({ x: b.stopX, z: b.stopZ, r: 13 })),
  ];
}
const cityLife = new CityLife({
  bus: events,
  vehicles,
  population,
  player,
  city,
  signals,
  rand,
  now: () => simTime,
  view: (out) => rig.visibleGround(out),
  playing: () => !attract.active,
  observing: () => observe?.active ?? false,
  lod: simLod,
  // Only a timed race or a mission that asks holds the busy scenes off; Chaos Run, fares and frenzies get the city.
  activity: () => activityHolds(progress.busy, progress.missions.quiet),
  tier: () => getQuality().name,
  stars: () => heat.wanted.level,
  opening: () => progress.opening.holding,
  keep: (v) => activityCars.includes(v) || (observe?.held(v) ?? false) || combat.charges.carries(v),
  avoid: cityAvoid(),
  busStops: dressing.street.busStops,
  vendors: dressing.street.vendors,
  trafficScale: () => getQuality().trafficScale * trafficTestScale(),
  npcShoot: (x, z, dx, dz) => npcShoot(x, z, dx, dz),
  collect: (kind) => combat.collect(kind),
  focus: () => (attract.active ? attract : player.position),
  mood: cityMood,
  hour: () => look.time.hour,
  reward: (cash, label) => progress.pay(cash, 'street', label),
  cash: () => progress.progress.cash,
  spend: (amount, label) => {
    if (!progress.progress.spend(amount, 'pickpocket')) return false;
    progress.notice(`${label} -$${amount}`, 'lost');
    return true;
  },
  callIn: (crime) => heat.called(crime),
  pointedOut: () => heat.pointedOut(),
  misdirect: (x, z) => heat.misdirect(x, z),
  enlist: (officer) => heat.police.strays.push(officer),
  log: (kind, detail) => logEvent(kind, detail),
  adopt: (v, aboard) => heat.adopt(v, aboard),
  award: (kind) => award(score.award(kind)),
  throwRider: (v) => throwRider(v, 8),
  solid: (x, z, r) => collision.touches(x, z, r),
  // A scene's consequence started through the TEST menu's starter (V2-10: a crash's tow, the alarm by the shots).
  follow: (id, x, z, cause) => testTools.starter.follow(id, x, z, cause),
  knockHydrant: (x, z, range, skip) => {
    const k = look.props.loaded ? knockables.nearest('hydrant', x, z, range, skip) : null;
    if (!k || !knockables.knock(k)) return null;
    knockProp(k, null);
    return k;
  },
});
/** The city's own life (game/cityLife.ts): clock, scenes, medics, drops, people, owned, hospital, bays. */
expose('cityLife', cityLife);
/** How much of the city the player has seen (systems/inViewMeter.ts): per-kind seconds in view, starts, seen, unseen. */
expose('inView', () => cityLife.inViewMeter.report());
// The City keeps its kerbs parked up; every map tops up its own PARKED spots out of view and stocks the stations' bays.
maintainCity = (seed) => {
  if (cityWays) cityLife.maintain(seed);
  if (!seed) cityLife.maintainSpots(PARKED);
  cityLife.maintainBays();
};
// Low Key's seaside: anglers on the piers, people on the beach (game/scenes/seaside.ts), boats under way (systems/boats.ts).
let boats: Boats | null = null;
/** Seconds before a boat can knock the swimmer again. */
let hullKnockIn = 0;
{
  const seaside = cityLife.add(new Seaside(cityLife, world.seaside), 'seaside');
  const boats_ = (boats = new Boats(world.seaside.loops, cityLife.d.rand));
  const seasideLook = new SeasideLook(scene, boats_, seaside.anglers, look.props);
  const inWater = (i: number, out: { x: number; z: number }): boolean => {
    if (i === 0 && !player.driving && world.water.wet(player.ped.x, player.ped.z)) {
      out.x = player.ped.x;
      out.z = player.ped.z;
      return true;
    }
    return false;
  };
  frameSystems.add('seaside', 'sim', (dt) => {
    boats_.step(dt, inWater);
    seasideLook.update(dt);
    // The nearest boat under way's outboard (one at a time; moored ones are off).
    const at = attract.active ? attract : player.position;
    let near: (typeof boats_.list)[number] | null = null;
    let nd = 130;
    for (const b of boats_.list) {
      const d = Math.hypot(b.x - at.x, b.z - at.z);
      if (b.mode !== 'moored' && d < nd) (near = b), (nd = d);
    }
    if (near) audio.outboard(near.x, near.z, near.speed / 6.5);
  });
  look.addGlowSource((g, view) => seasideLook.glows(g, view));
  expose('boats', boats_);
}
// Northridge's picks alive (docs/systems/northridge.md *The picks*): the plough and the hunters (game/northridgeScenes.ts),
// the drive-in's film, the plough's beacons and Bigfoot (render/northridgeLook.ts), the water-bomber going over.
const northridge = ridgeWays
  ? (() => {
      const ploughs = cityLife.add(new Ploughs(cityLife, { get snow() { return fx.weather.snow; }, get cover() { return fx.weather.cover; } }), 'plough');
      const trees = world.forest?.trunks ?? null;
      const woods = (x: number, z: number) => {
        const k = ruralAt(world.field, x, z);
        return (k === RURAL.forest || k === RURAL.woods) && !collision.touches(x, z, 0.8);
      };
      const hunters = cityLife.add(new Hunters(cityLife, { hour: () => look.time.hour, woods }), 'hunters');
      const bigfoot = new Bigfoot(mulberry32((Date.now() ^ 0xb16f) >>> 0));
      const days = new DayCount();
      const screens = dressing.street.props.filter((p) => p.kind === 'drive_in_screen').map((p) => ({ x: p.x, z: p.z, heading: p.heading }));
      const nrLook = new NorthridgeLook(screens, vehicles, bigfoot, () => look.time.hour);
      look.addGlowSource((g, view) => nrLook.draw(g, view, look.props));
      const edge = { x: 0, z: 0, heading: 0 };
      let view: Rect | null = null;
      // Made once: Bigfoot looks for an edge every frame of its window.
      const open = (x: number, z: number) => woods(x, z) && !trees!.touches(x, z, 2);
      const treesAt = (x: number, z: number) => trees!.touches(x, z, 3);
      const inView = (x: number, z: number) => x > view!.minX + 3 && x < view!.maxX - 3 && z > view!.minZ + 3 && z < view!.maxZ - 3;
      const finder = (px: number, pz: number, out: typeof edge) =>
        trees !== null && view !== null && forestEdge(px, pz, cityLife.d.rand, open, treesAt, inView, out);
      frameSystems.add('northridge', 'sim', (dt, f) => {
        nrLook.update(dt);
        view = f.view;
        const p = player.position;
        const day = days.step(look.time.hour);
        const outside = !player.driving || Math.hypot(player.driving.sim.vx, player.driving.sim.vz) < 12;
        if (bigfoot.step(dt, day, look.time.hour, p.x, p.z, finder, outside && !attract.active) && player.alive && !player.arrested) award(score.award('sighting'));
        // The water-bomber's engines while it's over.
        const fly = look.flyovers.current;
        if (fly?.kind === 'bomber') audio.planeDrone(look.flyovers.position.x, look.flyovers.position.z);
      });
      look.flyovers.bombers = WATER_BOMBERS;
      return {
        ploughs,
        hunters,
        bigfoot,
        /** TEST: Bigfoot at the forest's edge in view now (false: no edge here). */
        bigfootNow: () => {
          const p = player.position;
          if (!finder(p.x, p.z, edge)) return false;
          bigfoot.show(edge.x, edge.z, edge.heading, p.x, p.z);
          return true;
        },
        /** TEST: the water-bomber over the player now. */
        bomberNow: () => look.flyovers.sendNow('bomber', player.position.x, player.position.z, Math.PI / 3, 60),
      };
    })()
  : null;
expose('northridge', northridge);
/** Low Key runs the city's scenes that find their places on the island (Scene.island), Northridge those that suit a mountain town too; `?islandscenes=all` tries every one. */
const islandScenes: ReadonlySet<CityScene> | null =
  !location.search.includes('islandscenes=all') ? new Set<CityScene>(cityLife.scenes.filter((s) => s.island && (!ridgeWays || s.mountain !== false))) : null;
// An islander or citizen the ambulance takes is in hospital for a while (game/islanders.ts admit), off the street.
const memoryHooks = townMemory ? new IslandMemoryHooks(events, population.crowd, townMemory, () => look.time.hour, () => simTime) : null;
expose('memoryHooks', memoryHooks);
// Fans never phone the police on the player: they film it instead.
if (islanders)
  Medics.of(cityLife)!.admitted = (ped) => {
    if (ped.islander === undefined) return;
    islanders.admit(ped.islander, look.time.hour);
    memoryHooks?.admitted(ped.islander);
    // Saved with the rest of the town (who's in, till when).
    townMemory?.onChange();
  };
// A chain the player set off in the city pays DOMINO ×N (systems/mess.ts).
events.on('domino', (e) => {
  if (player.alive && !player.arrested) award(dominoAward(score, e));
});
towHooked = () => cityLife.tools.hooked;
const cityLook = new CityLifeLook(cityLife, effects, look.props);
look.addGlowSource((g, view) => cityLook.draw(g, view));
cityLook.add(atmosphereLook(cityLife));
cityLook.add(peopleLook(cityLife));
cityLook.add(fireLook(cityLife));
cityLook.add(towLook(cityLife));
cityLook.add(alarmLook(cityLife));
cityLook.add(toolsLook(cityLife));
cityLook.add(new RaceLook(cityLife.races));
cityLook.add(new RoadsideLook(cityLife.accidents, cityLife.doubleParking));
cityLook.add(incidentsLook(cityLife));
cityLook.add(driversLook(cityLife));
cityLook.add(cityEventsLook(cityLife));
cityLook.add(streetScenesLook(cityLife));
// The city scenes' particles, on the sim's clock.
frameSystems.add('cityLook', 'sim', (dt, f) => cityLook.update(dt, f.view));
// Everyone's place, pose and clip each frame (and the player ducking into cars, cheering wins).
const people = new PeoplePose({
  bus: events,
  player,
  model: playerModel,
  crowd: population.crowd,
  locked: () => combat.lock !== null,
  playing: () => !attract.active,
  view: (out) => rig.visibleGround(out),
  // Wading in deeper by the metre, then swimming low in it.
  standY: () => (playerSwimming() ? -SWIM_DEPTH : !player.driving ? standHeight(world.water, DECK_TOP, player.ped.x, player.ped.z, player.ped.floor) : 0),
  groundY: (x, z) => standHeight(world.water, DECK_TOP, x, z),
});
expose('people', people);

// --- Audio (unlocks on the first tap / click / key) ---
const audio = new GameAudio({ best: score.best });
expose('audio', audio);
const audioFrame = createAudioFrame(vehicles);
// Shopfronts that play music on foot, picked from the city's plans once.
audio.streetShops(city.buildings, look.plans);
const audioCar = createCarSound();
// A gull near the listener cries now and then (by day; they roost at night).
const gullAt = { x: 0, z: 0 };
let gullCryIn = 2;
frameSystems.add('gullCries', 'real', (dt) => {
  if ((gullCryIn -= dt) > 0) return;
  gullCryIn = GULL_CRY_EVERY[0] + Math.random() * (GULL_CRY_EVERY[1] - GULL_CRY_EVERY[0]);
  const at = attract.active ? attract : player.position;
  if (gulls.nearest(at.x, at.z, GULL_CRY_REACH, gullAt)) audio.gullCry(gullAt.x, gullAt.z);
});
// Northridge's woods: a songbird now and then by day, an owl at night, off in the trees (out of town).
let forestCallIn = 3;
if (ridgeWays && walkersAt)
  frameSystems.add('forestCalls', 'real', (dt) => {
    if ((forestCallIn -= dt) > 0) return;
    const night = look.time.hour < 5.5 || look.time.hour > 20.5;
    forestCallIn = night ? 9 + Math.random() * 14 : 3 + Math.random() * 6;
    const at = attract.active ? attract : player.position;
    // Quiet in the wet and while it snows.
    if (walkersAt(at.x, at.z) >= 0.5 || fx.weather.wetness > 0.5 || fx.weather.snow > 0.2) return;
    const a = Math.random() * Math.PI * 2;
    const r = 18 + Math.random() * 30;
    audio.forestCall(at.x + Math.sin(a) * r, at.z + Math.cos(a) * r, night);
  });
/** Northridge's deer, elk, moose, bear, raccoons, rabbits and owl (game/wildlifeLife.ts), in `things` (render/wildlifeLook.ts); null elsewhere. */
const wildlife = wildHabitat
  ? new WildlifeLife({
      bus: events,
      rand: mulberry32((Date.now() ^ 0xdee5) >>> 0),
      habitat: wildHabitat,
      spots: wildSpots(dressing.street.props),
      blocked: (x, z, r) => collision.touches(x, z, r),
      vehicles,
      crowd: population.crowd,
      player,
      playing: () => !attract.active,
      focus: () => (attract.active ? attract : player.position),
      hour: () => look.time.hour,
      night: () => worldUniforms.uNight.value,
    })
  : null;
if (wildlife) {
  const wildLook = new WildlifeLook(wildlife.wild, look.props);
  look.addGlowSource((g, view) => wildLook.draw(g, view));
  frameSystems.add('wildlife', 'sim', (dt, f) => wildlife.step(dt, f.view));
}
expose('wildlife', wildlife);
mountRadioToast(document.body, audio);
const streetLife = new StreetLife({
  vehicles,
  player,
  playerModel,
  police: heat.police,
  cars: look.cars,
  createRider: (outfit) => {
    const model = look.characters.create(outfit);
    scene.add(model.root);
    return model;
  },
  audio,
});
// Bikes lean and carry their riders; emergency sirens and the ice cream chime.
frameSystems.add('streetLife', 'real', (dt) => {
  const focus = attract.active ? attract : player.position;
  streetLife.update(dt, focus.x, focus.z, !attract.active);
});

// --- Input ---
const input = new Input();
expose('input', input);
// Results, races and chases kept locally for tuning (localStorage 'curbside.playlog').
const playLog = new PlayLog({ storage: browserStorage(), build: BUILD_ID, device: () => input.lastDevice, tier: () => getQuality().name, now: () => simTime });
expose('playLog', playLog);
playLog.attach(events);
input.attachMouse(renderer.domElement);
const haptics = new Haptics(input, events);
expose('haptics', haptics);
// Screen on while a run is played and not paused (controller-only play never touches it).
const screenAwake = new ScreenAwake();
const touch = mountTouchControls(document.body, input.touch, haptics);
expose('touch', touch);
input.addResetHook(() => touch.reset());
const carButtons = mountCarButtons(touch.layer, input.touch, haptics);
input.addResetHook(() => carButtons.reset());
/** The player's nitro tank (fills by drifting, near misses and stunts). */
const nitro = new Nitro(events);
expose('nitro', nitro);
blockBrowserGestures([renderer.domElement, touch.layer]);
/** World heading the player is aiming this frame (stick, mouse or pad), or null. */
let aimHeadingNow: number | null = null;
const NO_CONTROLS: VehicleControls = { throttle: 0, steer: 0, handbrake: false };
const NO_MOVE = { x: 0, y: 0, sprint: false };

// --- Presentation: react to what the simulation reports ---
// Effects, camera feel, hit-stop, body motion and weather (all bus-driven).
const fx = new FxDirector({
  bus: events,
  effects,
  rig,
  look,
  renderer,
  scene,
  vehicles,
  crowd: population.crowd,
  player,
  playerModel,
  score,
  city,
  overlayParent: app,
  audio,
  // Muzzle flashes at the end of the barrel in the shooter's hand.
  muzzle: (e, out) => look.characters.placeShot(e, out),
  // A blast about to breach a wall throws wall-coloured panels (the destruction test).
  blastPaint: (e, out) => !attract.active && destruction.blastPaint(blastKindOf(e.source), e.x, e.z, out),
});
expose('fx', fx);
// Northridge's showers fall as snow now and then (before a crossing restores the weather).
if (ridgeWays) fx.weather.snowShare = SNOW_SHARE;
// Named mayhem (game/stamps.ts): the player's big moments get a stamp, and passers-by in view film them.
const stamps = new Stamps({
  bus: events,
  now: () => simTime,
  live: () => !attract.active && player.alive && !player.arrested,
  driving: () => player.driving?.archetype ?? null,
  position: () => player.position,
});
/** Named mayhem: detector, arbiter, show(id) (cooldown applies), force(id). */
expose('stamps', stamps);
/** Slam a stamp on now (smoke test, playtests): an id from STAMPS ('barbecueSeason', 'takeTheHeat', …). */
expose('stamp', (id: StampId) => stamps.force(id));
frameSystems.add('stamps', 'real', () => stamps.step());
events.on('stamp', (e) => cityLife.witnesses.film(e.x, e.z));
// The destruction test (off by default): blasts near a wall breach it; dust, rubble and its physics.
const destruction = new Destruction({
  bus: events,
  scene,
  effects,
  breaches,
  vehicles,
  playerCar: () => player.driving,
  holdOff: (s) => resolution.holdOff(s),
  setBreaches: (on) => look.setBreaches(on),
  // Switched on or off from the paused Diagnostics sheet: the other city variant compiles and links behind the card.
  warmShaders: () => {
    logEvent('warm', `${Math.round(warmShaders())} ms`);
    redrawPaused = true;
  },
  quiet: () => paused || attract.active,
  log: (kind, detail) => logEvent(kind, detail),
  contactShadows: look.contactShadows,
  carDims: (a) => look.cars.dims(a),
});
/** The destruction test: stats(), setMode(m), whenReady(), settle(s), clear(), batch, poses, lastBreach. */
expose('destruction', destruction);
look.addGlowSource((_g, view) => destruction.draw(view));
// What is on screen, for the perf overlay, the session log and bug reports (render/sceneCensus.ts).
const census = new SceneCensus({
  effects,
  look,
  life: cityLife,
  vehicles,
  bus: events,
  rubble: () => destruction.stats(),
  now: () => performance.now() / 1000,
});
expose('census', census);
const censusOut = emptyCounts();
// The last moments of game events, for bug reports (on the sim clock: a pause doesn't age them).
const trail = new EventTrail();
expose('trail', trail);
events.onAny((e) => trail.record(simTime, e));
new BreachSystem(events, breaches, { enabled: () => destruction.mode !== 'off', playing: () => !attract.active });
events.on('enterVehicle', () => {
  // PeoplePose hides the body once it has ducked into the car.
  rig.setHeights(...CAMERA_CAR);
  input.setDriving(true);
  input.resetActions();
});
events.on('exitVehicle', () => {
  playerModel.root.visible = true;
  rig.setHeights(...CAMERA_FOOT);
  input.setDriving(false);
  input.resetActions();
});
// Nobody keeps fighting a dead man.
events.on('playerDied', () => calmHostiles());

/** Everyone fighting or shooting the player goes back to walking (death, a fresh run, the title). */
function calmHostiles() {
  for (const c of population.crowd) {
    c.agent.provoked = false;
    if (c.agent.mode === 'fight' || c.agent.mode === 'shoot') resumeWalking(c.agent);
  }
}

/** Announce weapon changes from any cause (switch, pickup, running dry, death). */
let shownWeapon: WeaponKind | null = null;
function syncWeapon() {
  const w = player.arsenal.current;
  if (w === shownWeapon) return;
  shownWeapon = w;
  events.emit({ type: 'weaponSwitch', weapon: w });
}

function nearestEnterable(): Vehicle | null {
  if (!player.canEnter) return null;
  let best: Vehicle | null = null;
  let bestD2 = ENTER_RANGE * ENTER_RANGE;
  for (const v of vehicles) {
    const dx = v.sim.x - player.ped.x;
    const dz = v.sim.z - player.ped.z;
    // Runs every frame over every car: skip the far ones before the body scan.
    const far = ENTER_RANGE + bodyOf(v.sim).reach;
    if (dx * dx + dz * dz > far * far) continue;
    // Long vehicles: anywhere along the body counts (the bus's door is 4 m from its middle).
    const d2 = Math.min(dx * dx + dz * dz, (bodyDistance(v.sim, player.ped.x, player.ped.z) + ENTER_BODY_SLACK) ** 2);
    const sv = v.sim;
    if (d2 < bestD2 && sv.vx * sv.vx + sv.vz * sv.vz < ENTER_MAX_SPEED * ENTER_MAX_SPEED && !v.damage.wrecked && !v.exported && !sinking?.sinking(v)) {
      best = v;
      bestD2 = d2;
    }
  }
  return best;
}

/** The NPC driver gets out on the driver's side and runs from (fromX, fromZ). */
function ejectDriver(v: Vehicle, fromX: number, fromZ: number) {
  v.ai = null;
  // Far from the player nobody would see them, and Population would just recycle them.
  const at = player.position;
  if (len2(v.sim.x - at.x, v.sim.z - at.z) > CROWD_DESPAWN) return;
  const door = driverDoorPosition(v.sim);
  const agent = newPed(0, 0, rand);
  Object.assign(agent.s, { x: door.x, z: door.z, vx: 0, vz: 0, heading: v.sim.heading });
  agent.street = true;
  scare(agent, fromX, fromZ, 5);
  population.addPed(agent);
}

/** Get in; if someone's driving, throw them out first (carjack). */
function boardVehicle(v: Vehicle) {
  if (!player.canEnter) return;
  if (v.ai) {
    ejectDriver(v, player.ped.x, player.ped.z);
    events.emit({ type: 'carjack', x: v.sim.x, z: v.sim.z });
    award(score.award('carjack'));
  }
  // A bike on its side is stood back up; an ambulance or fire truck taken off its call goes dark.
  v.tipped = false;
  v.parked = false;
  if (v.emergency) {
    v.emergency = false;
    look.cars.setSiren(v, false);
  }
  player.enter(v);
}

/** Step out of the car; a slide in progress is banked. Not in mid-air. */
function leaveVehicle() {
  if (!player.driving || player.driving.sim.airborne) return;
  award(score.endDrift(true));
  stunts.cancel();
  player.exit();
}

function respawnPlayer() {
  score.resetRun();
  // A new run (or the title) starts with nobody after you.
  calmHostiles();
  heat.reset();
  combat.reset();
  nitro.reset();
  stunts.cancel();
  // A fresh run starts empty-handed (perks re-arm on the respawn event).
  player.arsenal.clear();
  player.respawn(SPAWN_POINT.x, SPAWN_POINT.z);
  rig.snapTo(player.ped.x, player.ped.z);
  knockables.reset(restoreProp);
  knockFx.clear();
  poles.reset(liftPole);
  breaches.reset();
  destruction.clear();
  cityLife.reset();
  wildlife?.reset();
  maintainPopulation(true);
  // The run is over anyway: a good moment to pick up a waiting app update.
  updates.atSafePoint();
}

/** Out of custody after a bust: on the police station's steps, score (minus the fine) kept. */
function releasePlayer() {
  calmHostiles();
  heat.police.reset();
  const st = heat.station;
  player.respawn(st.x, st.z, st.heading);
  rig.snapTo(player.ped.x, player.ped.z);
  maintainPopulation(true, false);
  // Not a safe point for app updates: the run (score, car, stars) carries on.
}

// --- Simulation ---
const obstacles: Obstacle[] = [];
/** Obstacle records reused every step (one per car and ped). */
const obstaclePool: Obstacle[] = [];
function addObstacle(x: number, z: number, halfWidth: number, isPlayer = false, owner: Vehicle['sim'] | null = null, floor = owner ? floorOf(owner) : 0) {
  const o = obstaclePool[obstacles.length] ?? (obstaclePool[obstacles.length] = { x: 0, z: 0, halfWidth: 0, player: false, owner: null, floor: 0 });
  o.x = x;
  o.z = z;
  o.halfWidth = halfWidth;
  o.player = isPlayer;
  o.owner = owner;
  o.floor = floor;
  obstacles.push(o);
}
const vehicleStates: Array<Vehicle['sim']> = [];
const contact: CarContact = { x: 0, z: 0, nx: 0, nz: 0, closingA: 0, closingB: 0 };

// Indexed loops throughout: simulate is too big for V8 to inline every array
// iterator into, and each one it doesn't allocates a result per element.
/** Low Key: cars that run into the sea sink (systems/water.ts); their driver swims back. */
// Cars drive through the shallows and go under where it's deep.
const sinking = new Sinking<Vehicle>({ wet: (x, z) => world.water.deep(x, z) });
useWetGround((x, z) => world.water.wet(x, z));
expose('sinking', sinking);
let wasSwimming = false;
const sinkHooks: SinkHooks<Vehicle> = {
  splash(v) {
    // Out of play from here: nobody drives it off, and nearestEnterable skips it.
    v.ai = null;
    events.emit({ type: 'splash', x: v.sim.x, z: v.sim.z, car: true, byPlayer: v === player.driving });
  },
  bail(v) {
    if (v === player.driving) player.exit(v.sim.vx * 0.3, v.sim.vz * 0.3);
  },
  gone(v) {
    if (player.lastDriven === v) player.lastDriven = null;
    population.retireVehicle(v);
  },
};
look.addGlowSource(signalGlows(world.island.graph, signals));
// Rings on the water round the swimming player, the cars going down and the buoys.
const ripples: Ripple[] = [];
const buoys = world.island.props.filter((p) => p.kind === 'buoy');
look.addGlowSource(
  rippleGlows(() => {
    ripples.length = 0;
    if (!player.driving && world.water.wet(player.ped.x, player.ped.z)) ripples.push(swimRipple(player.ped.x, player.ped.z, 1));
    for (const v of vehicles) if (sinking.sinking(v)) ripples.push(swimRipple(v.sim.x, v.sim.z, 3));
    if (shark.show > 0.3) ripples.push(swimRipple(shark.x, shark.z, 1.4));
    // The buoys float: from overhead, without a ring they read as cones on the water.
    for (let i = 0; i < buoys.length; i++) ripples.push(swimRipple(buoys[i].x, buoys[i].z, 0.7));
    return ripples;
  }),
);
/** Pooled ripples: the list is rebuilt every frame. */
const ripplePool: Ripple[] = [];
function swimRipple(x: number, z: number, size: number): Ripple {
  const r = ripplePool[ripples.length] ?? (ripplePool[ripples.length] = { x: 0, z: 0, size: 0 });
  r.x = x;
  r.z = z;
  r.size = size;
  return r;
}
/** A boat going faster than this knocks a swimmer it hits, for this much health per m/s. */
const HULL_KNOCK_SPEED = 2.5;
const HULL_KNOCK_HURT = 3;
/** Swim too far out and the shark comes (systems/shark.ts): island.glb's shark, its fin cutting the water. */
const shark = new Shark();
expose('shark', shark);
{
  const fin = new SharkFin(shark, publicUrl('assets/island.glb'));
  scene.add(fin.mesh);
  look.addGlowSource(() => fin.drawShadow(look.contactShadows));
  frameSystems.add('sharkFin', 'world', (dt) => fin.update(dt));
}
const sharkHooks: SharkHooks = {
  circling: (x, z) => events.emit({ type: 'shark', x, z, phase: 'circling' }),
  charge: (x, z) => events.emit({ type: 'shark', x, z, phase: 'charge' }),
  bite(x, z) {
    events.emit({ type: 'shark', x, z, phase: 'bite' });
    player.hurt(1e6);
  },
};
/** On foot out of their depth in Low Key's sea: no aiming, shooting or punching there (wading in the shallows is fine). */
function playerSwimming(): boolean {
  return !player.driving && swimsAt(world.water, player.ped.x, player.ped.z, player.ped.floor);
}
/** In the water but on their feet (the shallows): slowed, still armed. */
function playerWading(): boolean {
  const { x, z, floor } = player.ped;
  return !player.driving && world.water.wet(x, z, floor) && !swimsAt(world.water, x, z, floor);
}
/** The surf is heard this far inland, m; a nearby gull cries every few seconds (s), heard this far off (m). */
const SURF_REACH = 70;
const GULL_CRY_EVERY = [3, 9] as const;
const GULL_CRY_REACH = 60;
/** Past the shark (god mode): the current carries a swimmer back toward the island, off the map's edge. */
const OPEN_SEA = -120;
function keepNearShore(p: { x: number; z: number; vx: number; vz: number }): void {
  if (world.water.shore(p.x, p.z) > OPEN_SEA) return;
  const dx = SPAWN_POINT.x - p.x;
  const dz = SPAWN_POINT.z - p.z;
  const d = Math.hypot(dx, dz) || 1;
  p.x += (dx / d) * 0.05;
  p.z += (dz / d) * 0.05;
}

/** Cached loose-ground lookup per vehicle (avoids RoadGraph.nearest every step for parked or barely-moved cars). */
function vehicleSurface(v: Vehicle): Surface {
  const s = v.sim;
  const y = s.floor ?? 0;
  if (v.surface !== undefined && v.surfaceY === y) {
    const dx = s.x - (v.surfaceX ?? 0);
    const dz = s.z - (v.surfaceZ ?? 0);
    if (dx * dx + dz * dz < 0.0625) return v.surface;
  }
  const surf = groundAt!(s.x, s.z, y);
  v.surface = surf;
  v.surfaceX = s.x;
  v.surfaceZ = s.z;
  v.surfaceY = y;
  return surf;
}

function simulate(dt: number) {
  // Observing from a paused run: the run waits (the player, their car, the police on them, heat, score, the activity).
  const hold = observe?.holdsRun ?? false;
  const driving = hold ? null : player.driving;
  // A race or Chaos Run 3-2-1 holds the car on the line.
  const playerControls = driving && !progress.holdControls ? input.readVehicle(driving.sim, dt) : NO_CONTROLS;
  // Towing on a borrowed tow truck: held to the tow speed, no nitro.
  if (playerControls !== NO_CONTROLS) cityLife.tools.limit(playerControls);
  // Nitro burns only while held, lit and in the tank.
  const boosting = hold ? false : nitro.step(dt, driving !== null && playerControls.boost === true && !attract.active, driving ? driving.sim : null);
  // NO_CONTROLS is shared: only the frame's own read gets the boost flag.
  if (playerControls !== NO_CONTROLS) playerControls.boost = boosting;

  prof.begin(P_SIM);
  const focus = attract.active ? attract : player.position;
  simLod.begin(focus.x, focus.z, rig.visibleGround(lodView));
  // What AI drivers need to avoid this step.
  prof.begin(P_OBSTACLES);
  obstacles.length = 0;
  // Cars as their middle, long vehicles as a point per body circle (so queues stop at a bus's tail).
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    vehicleObstacles(v.sim, v === driving, addObstacle);
  }
  if (!driving && !attract.active) addObstacle(player.ped.x, player.ped.z, 0.4, true, null, floorOf(player.ped));
  for (let i = 0; i < population.crowd.length; i++) {
    const c = population.crowd[i];
    addObstacle(c.agent.s.x, c.agent.s.z, pedObstacleWidth(c.agent));
  }
  cityLife.obstacles(addObstacle);
  wildlife?.obstacles(addObstacle);
  prof.end(P_OBSTACLES);

  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    // A held car stays put: any shove last step is undone.
    if (hold && observe!.held(v)) {
      copyVehicleState(v.sim, v.prev);
      continue;
    }
    copyVehicleState(v.prev, v.sim);
    let controls = NO_CONTROLS;
    if (v.damage.wrecked) controls = NO_CONTROLS;
    else if (v.tipped) slideOnSide(v.sim, dt);
    else if (sinking?.sinking(v)) controls = NO_CONTROLS;
    else if (v === driving) controls = playerControls;
    // Traffic, police and road ragers, or a city scene's driver. (A car's own entry sits at distance 0, which clearDistance ignores.)
    else if (v.ai || v.pursuit) {
      prof.begin(P_DRIVE);
      controls = driveCar(v, dt);
      prof.end(P_DRIVE);
    }
    prof.begin(P_PHYSICS);
    // Rubbish tipped from a borrowed bin lorry beats the ground's own grip.
    const ground = cityLife.tools.gripAt(v.sim.x, v.sim.z) ?? (groundAt ? rideGrip(v.archetype === 'snowmobile' ? 'sled' : v.archetype === 'atv' ? 'quad' : 'tyres', vehicleSurface(v), fx.weather.wetness, fx.weather.cover) : undefined);
    const landed = stepVehicle(v.sim, controls, VEHICLE_SPECS[v.archetype], dt, v.damage, ground);
    prof.end(P_PHYSICS);
    if (landed > 0) carLanded(v, landed, v === driving);
    if (rideRamps(v.sim, ramps) === 'launch') carJumped(v, v === driving);
  }

  if (sinking) sinking.step(vehicles, dt, sinkHooks);

  copyPedState(player.prev, player.ped);
  const swimming = !driving && !hold && playerSwimming();
  if (!driving && !hold) {
    if (swimming && !wasSwimming && !attract.active) events.emit({ type: 'splash', x: player.ped.x, z: player.ped.z, car: false, byPlayer: true });
    wasSwimming = swimming;
    stepPedestrian(player.ped, player.down || attract.active ? NO_MOVE : input.readMove(), swimming ? SWIM : playerWading() ? WADE : PLAYER_ON_FOOT, dt);
    if (swimming) keepNearShore(player.ped);
    // Twin-stick: face the lock-on or the aim while walking (strafe), not the way you walk.
    const face = combat.lockHeading() ?? aimHeadingNow;
    // A swimmer faces the way they swim (no strafing, no aiming in the water).
    if (face !== null && !player.down && !swimming) {
      player.ped.heading = approachAngle(player.ped.heading, face, AIM_TURN_RATE * dt);
    }
  }
  const swimmer = swimming && player.alive && !attract.active ? player.ped : null;
  shark.step(swimmer, swimmer ? world.water.offshore(swimmer.x, swimmer.z) : 0, dt, rand, sharkHooks);
  // A swimmer can't go through a boat's hull: shoved off it, and knocked about by one going at a lick.
  hullKnockIn = Math.max(0, hullKnockIn - dt);
  if (boats && swimming && !attract.active) {
    for (const b of boats.list) {
      if (!Boats.shove(b, player.ped, 0.4)) continue;
      if (b.speed > HULL_KNOCK_SPEED && hullKnockIn <= 0 && player.alive) {
        hullKnockIn = 1.5;
        player.hurt(b.speed * HULL_KNOCK_HURT);
        audio.hullKnock(player.ped.x, player.ped.z);
        events.emit({ type: 'splash', x: player.ped.x, z: player.ped.z, car: false, byPlayer: false });
      }
    }
  }

  // Cars flying over people don't touch them (nor do cars up on a deck: the crowd and the furniture are on the ground).
  vehicleStates.length = 0;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (v.sim.y < 0.8 && !upOnDeck(floorOf(v.sim))) vehicleStates.push(v.sim);
  }
  const target = playerTarget();
  // Only once the furniture is drawn (props.glb in): nothing invisible to knock.
  if (look.props.loaded) knockables.step(vehicleStates, dt, knockProp);
  // Before the static collision: a pole snapped now lets the car through.
  if (look.props.loaded) poles.step(vehicleStates, dt, knockPole, notBike);
  prof.begin(P_CROWD);
  for (let i = 0; i < population.crowd.length; i++) {
    const c = population.crowd[i];
    copyPedState(c.prev, c.agent.s);
    // Off screen, on their own tick with all the time since the last (their collisions below wait for it too).
    const s = c.agent.s;
    const pedDt = c.lod ? simLod.due(c.lod, simLod.tier(s.x, s.z), dt, fullRatePed(c.agent)) : dt;
    if (pedDt === 0) continue;
    // Someone a city scene set on someone else (a scuffle, a suspect and the officers) fights them, not the player.
    const own = cityLife.targetFor(c);
    const event = stepCrowdPed(c.agent, vehicleStates, rand, pedDt, own ?? target);
    if (event?.kind === 'struck') pedHitByCar(c, driving !== null && event.car === driving.sim ? driving : null);
    else if (event?.kind === 'punch') {
      if (own) cityLife.punch(c);
      else combat.npcPunch(c);
    } else if (event?.kind === 'shoot') {
      if (own) cityLife.shoot(c, event.dirX, event.dirZ);
      else if (!holdsFire(c.agent.role, heat.wanted.level)) {
        c.model.shoot();
        npcShoot(c.agent.s.x, c.agent.s.z, event.dirX, event.dirZ);
      }
    }
  }
  prof.end(P_CROWD);

  // --- Collisions ---
  prof.begin(P_COLLIDE);
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (hold && observe!.held(v)) continue;
    // Up on a deck only its parapets are solid; below, the ground's walls (and the decks' low sides and columns).
    const up = decks !== null && upOnDeck(floorOf(v.sim));
    let impact = collideVehicleStatic(v.sim, up ? decks.deckGrid : collision, contact, v.prev);
    // A ramp's sides and back are solid to anything not riding up it.
    if (!up && !v.sim.airborne && v.sim.y <= 0 && !enteringRamp(v.sim, ramps)) impact = Math.max(impact, collideVehicleStatic(v.sim, rampGrid, contact, v.prev));
    if (impact <= 0) continue;
    const hit = impactDamage(impact) * (v === driving ? PLAYER_CRASH_SHARE : 1);
    applyDamage(v.damage, hit);
    if (v === driving && hit > 0) markPlayerHit(v.damage, simTime);
    if (impact > CRASH_EVENT_MIN) {
      events.emit({ type: 'crash', x: contact.x, z: contact.z, impact, against: 'static', involvesPlayer: v === driving });
    }
    if (isBike(v.archetype) && bikeThrows(impact)) throwRider(v, impact);
  }
  // Floors follow the road under each car (up and down the decks' ramps), now it's where the walls leave it.
  if (decks?.any) for (let i = 0; i < vehicles.length; i++) decks.ride(vehicles[i].sim);
  prof.begin(P_CARPAIRS);
  for (let i = 0; i < vehicles.length; i++) {
    for (let j = i + 1; j < vehicles.length; j++) {
      const a = vehicles[i];
      const b = vehicles[j];
      // Most pairs are far apart: reject before passing (boxed) masses to the call.
      if (!bodiesMayTouch(a.sim, b.sim)) continue;
      const ma = VEHICLE_SPECS[a.archetype].mass;
      const mb = VEHICLE_SPECS[b.archetype].mass;
      const impact = collideVehicles(a.sim, b.sim, contact, ma, mb);
      if (impact <= 0) continue;
      // The rammer takes less than the car it hits, the heavier car less than the lighter.
      // A held car takes nothing (it's put back where it was next step).
      const hitA = hold && observe!.held(a) ? 0 : crashDamage(impact, contact.closingA, contact.closingB, ma, mb) * (a === driving ? PLAYER_CRASH_SHARE : 1);
      const hitB = hold && observe!.held(b) ? 0 : crashDamage(impact, contact.closingB, contact.closingA, mb, ma) * (b === driving ? PLAYER_CRASH_SHARE : 1);
      applyDamage(a.damage, hitA);
      applyDamage(b.damage, hitB);
      // A hard hit throws a bike's rider off (whichever of the two is a bike);
      // it's the player's doing only if the player's car did the ramming.
      if (isBike(a.archetype) && bikeThrows(impact) && !(hold && observe!.held(a))) throwRider(a, impact, b === driving && rammed(contact.closingB, contact.closingA));
      if (isBike(b.archetype) && bikeThrows(impact) && !(hold && observe!.held(b))) throwRider(b, impact, a === driving && rammed(contact.closingA, contact.closingB));
      const involvesPlayer = driving !== null && (a === driving || b === driving);
      if (involvesPlayer && hitA + hitB > 0) {
        markPlayerHit(a.damage, simTime);
        markPlayerHit(b.damage, simTime);
      }
      if (impact > CRASH_EVENT_MIN) {
        events.emit({ type: 'crash', x: contact.x, z: contact.z, impact, against: 'vehicle', involvesPlayer });
      }
      if (involvesPlayer && impact > 6) {
        // SMASH only for ramming, not for being rammed.
        const own = a === driving ? contact.closingA : contact.closingB;
        const other = a === driving ? contact.closingB : contact.closingA;
        if (smashCredit(impact, own, other)) award(score.award('smash', Math.round(impact * 4)));
        // Ramming a cop is a crime; an ordinary driver may panic, rage or bail.
        heat.playerCrash(a === driving ? b : a, impact);
        // A hit isn't a near miss.
        nearMissAt.set(a === driving ? b : a, simTime);
      }
      if (involvesPlayer) {
        // A PIT: the player's car knocked the other's tail loose at speed; or a police car's PIT spun the player.
        const other = a === driving ? b : a;
        const otherSpin = (a === driving ? contact.spinB : contact.spinA) ?? 0;
        const ownSpin = (a === driving ? contact.spinA : contact.spinB) ?? 0;
        pitCredit.hit(other, other.sim, otherSpin, forwardSpeed(other.sim), speed(driving!.sim), simTime);
        if (ownSpin >= PIT_MIN_SPIN && other.pursuit?.mode === 'pit' && (other.police || isPoliceArchetype(other.archetype))) {
          events.emit({ type: 'street', what: 'pitted', x: contact.x, z: contact.z });
        }
      }
    }
  }
  prof.end(P_CARPAIRS);
  prof.end(P_COLLIDE);

  // --- Stunt scoring ---
  simTime += dt;
  // A car the player PIT-ed that has now spun round: PIT MANOEUVRE (more for a police car).
  if (!hold) {
    for (const v of pitCredit.step(simOf, simTime, pitSpun)) {
      const cop = v.police || isPoliceArchetype(v.archetype);
      award(score.award('pit', cop ? PIT_COP_BONUS : 0));
      if (cop) events.emit({ type: 'street', what: 'pit', x: v.sim.x, z: v.sim.z });
    }
  }
  signals.step(dt);
  if (!hold) score.step(dt);
  if (driving) {
    const stunt = stunts.step(driving.sim, dt);
    if (stunt && !driving.damage.wrecked) {
      const a = score.award('stunt', stunt.points);
      a.label = stunt.label;
      award(a);
      nitro.add(NITRO_STUNT);
      const ds = driving.sim;
      events.emit({ type: 'stunt', x: ds.x, z: ds.z, airtime: stunt.airtime, distance: stunt.distance, spin: stunt.spin, points: a.points, label: stunt.label });
    }
  } else if (!hold) stunts.cancel(); // thrown out mid-air (the car blew up): that jump is void (held: it waits in the air)
  if (driving && !driving.damage.wrecked && !driving.sim.airborne) {
    const ds = driving.sim;
    // Spun out by a hit (a PIT) isn't a drift.
    const slip = ds.spin > 0 ? 0 : Math.abs(lateralSpeed(ds));
    award(score.drift(slip, speed(ds), dt));
    if (slip > 3.5 && speed(ds) > 8) nitro.add(NITRO_DRIFT * dt);
    if (speed(ds) > NEAR_MISS_SPEED) {
      for (let i = 0; i < vehicles.length; i++) {
        const v = vehicles[i];
        if (v === driving || v.damage.wrecked) continue;
        const dx = v.sim.x - ds.x;
        const dz = v.sim.z - ds.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > NEAR_MISS_DIST * NEAR_MISS_DIST || d2 < 2.05 * 2.05) continue;
        if (len2(v.sim.vx - ds.vx, v.sim.vz - ds.vz) < NEAR_MISS_SPEED) continue;
        if (simTime - (nearMissAt.get(v) ?? -99) < 2.5) continue;
        nearMissAt.set(v, simTime);
        award(score.award('nearMiss'));
        nitro.add(NITRO_NEAR_MISS);
      }
    }
  }

  // --- Pickups ---
  respawnPickups(pickups, simTime);
  if (!driving && player.alive && !attract.active) {
    const pk = pickupAt(pickups, player.ped.x, player.ped.z);
    // A crate you can't use (full health, armour or ammo) stays for later.
    if (pk && combat.collect(pk.kind)) {
      pk.respawnAt = simTime + PICKUP_RESPAWN;
      events.emit({ type: 'pickup', kind: pk.kind, x: pk.x, z: pk.z });
    }
  }
  prof.begin(P_HEAT);
  if (!hold) heat.step(dt);
  prof.end(P_HEAT);
  prof.begin(P_COMBAT);
  combat.step(dt);
  prof.end(P_COMBAT);
  prof.begin(P_SCENES);
  // Low Key's scenes come with its traffic and crowds (docs/LOW_KEY.md stages 2–5).
  cityLife.step(dt, islandScenes);
  prof.end(P_SCENES);
  // Cash, the Chaos Run clock and the free-roam activities.
  if (!hold) progress.step(dt);
  // Back on your feet: after dying a fresh run; after a bust, released at the station.
  const held = player.arrested;
  if (!hold && player.step(dt)) {
    if (held) releasePlayer();
    else respawnPlayer();
  }

  // --- Fire and explosions ---
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (hold && observe!.held(v)) continue;
    // NPC drivers bail out of burning cars.
    if (v.ai && v.damage.burning) ejectDriver(v, v.sim.x, v.sim.z);
    if (stepDamage(v.damage, dt)) explode(v);
  }
  if (!player.driving && !hold) {
    const floor = floorOf(player.ped);
    for (let i = 0; i < vehicles.length; i++) {
      const s = vehicles[i].sim;
      if (s.y < 0.8 && sameLevel(floorOf(s), floor)) collidePedVehicle(player.ped, s);
    }
    // Static last so a car can't shove the player into a wall (or a ramp).
    if (decks && upOnDeck(floor)) collidePedStatic(player.ped, decks.deckGrid);
    else {
      collidePedStatic(player.ped, collision);
      collidePedStatic(player.ped, rampGrid);
      if (look.props.loaded) knockables.collidePed(player.ped);
    }
    decks?.stand(player.ped);
  }
  prof.begin(P_COLLIDE);
  prof.begin(P_PEDCOLLIDE);
  for (let i = 0; i < population.crowd.length; i++) {
    const c = population.crowd[i];
    if (c.lod && c.lod.dt === 0) continue;
    if (c.agent.mode !== 'down') {
      for (let j = 0; j < vehicleStates.length; j++) {
        const s = vehicleStates[j];
        collidePedVehicle(c.agent.s, s);
      }
    }
    collidePedStatic(c.agent.s, collision);
    collidePedStatic(c.agent.s, rampGrid);
    // The crowd keeps to the ground: off the decks' ramps.
    if (decks?.any) collidePedStatic(c.agent.s, decks.rampGrid);
    if (look.props.loaded) knockables.collidePed(c.agent.s);
  }
  prof.end(P_PEDCOLLIDE);
  prof.end(P_COLLIDE);
  syncWeapon();
  prof.end(P_SIM);
}

/** A driven car's controls this step (every driver thinks every step: the lanes carry no decision between ticks). */
function driveCar(v: Vehicle, dt: number): VehicleControls {
  return (v.scene ? v.scene.drive(v, obstacles, dt) : null) ?? heat.drive(v, obstacles, dt);
}

/** A car (or a scene: null) knocked street furniture flying: it's gone from its spot, a copy tumbles away, and the hit is heard. */
function knockProp(k: KnockableItem, car: Vehicle['sim'] | null) {
  look.props.knock(k.id);
  knockFx.hit(k.kind, k.x, k.z, car?.vx ?? 0, car?.vz ?? 0);
  const impact = car ? Math.min(7, Math.max(3, speed(car) * 0.3)) : 3;
  events.emit({ type: 'crash', x: k.x, z: k.z, impact, against: 'static', involvesPlayer: car !== null && player.driving !== null && player.driving.sim === car, prop: k.kind });
}

/** A car snapped a lamp post or signal pole: it topples, the light goes out, the car takes a knock and the crash is heard. */
function knockPole(k: PoleItem, car: Vehicle['sim'], dirX: number, dirZ: number, closing: number) {
  poleFx.topple(k, dirX, dirZ);
  const v = vehicleOf(car);
  const mine = v !== null && v === player.driving;
  if (v) {
    const hit = poleDamage(closing) * (mine ? PLAYER_CRASH_SHARE : 1);
    applyDamage(v.damage, hit);
    if (mine && hit > 0) markPlayerHit(v.damage, simTime);
  }
  events.emit({ type: 'crash', x: k.x, z: k.z, impact: closing, against: 'static', involvesPlayer: mine, prop: k.kind });
}

/** The vehicle driving `sim`, or null. */
function vehicleOf(sim: Vehicle['sim']): Vehicle | null {
  for (let i = 0; i < vehicles.length; i++) if (vehicles[i].sim === sim) return vehicles[i];
  return null;
}

/** A bike bounces off a pole (and throws its rider) rather than snapping it. */
const notBike = (sim: Vehicle['sim']) => {
  const v = vehicleOf(sim);
  return v === null || !isBike(v.archetype);
};

/** Off a bike in a hard crash: knocked flat this long (the player), s; hurt by this much per m/s of impact. */
const BIKE_THROW_STUN = 1.6;
const BIKE_THROW_HURT = 1.4;

/**
 * A bike crashed hard: the rider is thrown off over the bars and knocked
 * flat (hurt, if it's the player), and the bike is left on its side. A
 * police bike's officer is thrown by the police (they see `tipped`).
 * `byPlayer`: the player's car rammed it (scored and reported like any
 * hit-and-run).
 */
function throwRider(v: Vehicle, impact: number, byPlayer = false) {
  if (v.tipped) return;
  v.tipped = true;
  const s = v.sim;
  // Flung on along the way the bike was going.
  const fromX = s.x - s.vx;
  const fromZ = s.z - s.vz;
  const push = Math.min(9, 3 + impact * 0.4);
  if (v === player.driving) {
    player.exit(s.vx * 0.5, s.vz * 0.5);
    player.knockDown(fromX, fromZ, push, BIKE_THROW_STUN, 'vehicle', false);
    player.hurt(impact * BIKE_THROW_HURT);
    stunts.cancel();
    return;
  }
  if (!v.ai) return;
  v.ai = null;
  const at = player.position;
  if (len2(s.x - at.x, s.z - at.z) > CROWD_DESPAWN) return;
  const door = driverDoorPosition(s);
  const agent = newPed(0, 0, rand);
  Object.assign(agent.s, { x: door.x, z: door.z, vx: 0, vz: 0, heading: s.heading });
  agent.street = true;
  knockDown(agent, fromX, fromZ, push, 2.5);
  population.addPed(agent);
  // Rammed off by the player: a hit-and-run like any other.
  events.emit({ type: 'pedDown', x: door.x, z: door.z, cause: 'vehicle', byPlayer, suspect: cityLife.chases.isGetaway(v) });
  if (byPlayer && player.driving) {
    award(score.award('hitAndRun'));
    provoke(agent, player.driving.sim.x, player.driving.sim.z);
  }
}

/** A car came off a ramp: report the take-off and the flight time to expect. */
function carJumped(v: Vehicle, isPlayer: boolean) {
  const s = v.sim;
  // Off the lip at its height (s.y): a ramp's 1.6 m, a kicker's 0.6 m.
  const airtime = (s.vy + Math.sqrt(s.vy * s.vy + 2 * GRAVITY * Math.max(0, s.y))) / GRAVITY;
  events.emit({ type: 'jump', x: s.x, z: s.z, speed: speed(s), airtime, involvesPlayer: isPlayer });
}

/** A car came down from a jump at `impact` m/s: hard landings hurt it. */
function carLanded(v: Vehicle, impact: number, isPlayer: boolean) {
  applyDamage(v.damage, landingDamage(impact));
  if (impact > 3) events.emit({ type: 'land', x: v.sim.x, z: v.sim.z, impact, involvesPlayer: isPlayer });
}

/**
 * A ped was knocked over by a car this step; `playerCar` is set only when it
 * was the player's car that hit them (a police car running down its own
 * officer beside you isn't your hit and run).
 */
function pedHitByCar(c: CrowdPed, playerCar: Vehicle | null) {
  const s = c.agent.s;
  events.emit({ type: 'pedDown', x: s.x, z: s.z, cause: 'vehicle', byPlayer: playerCar !== null, cop: c.agent.role === 'cop', gang: c.agent.gang, suspect: c.agent.suspect });
  if (playerCar) {
    award(score.award('hitAndRun'));
    provoke(c.agent, playerCar.sim.x, playerCar.sim.z);
  }
}

/** A car blew up: char it, then the blast (Combat) does the rest. */
function explode(source: Vehicle) {
  charVehicle(source);
  source.wreckAge = 0;
  combat.vehicleExploded(source);
}
expose('explode', explode);

/** Reused every step; the crowd reads it during the step and never keeps it. */
const targetScratch: Target = { x: 0, z: 0, inCar: false, alive: false };

function playerTarget(): Target {
  const at = player.position;
  targetScratch.x = at.x;
  targetScratch.z = at.z;
  targetScratch.inCar = player.driving !== null;
  // Behind the title the player is hidden and out of play: nobody comes for them.
  targetScratch.alive = player.alive && !player.arrested && !attract.active;
  return targetScratch;
}

/** An NPC (an armed ped, the police) shot from (sx, sz) along unit (dirX, dirZ). */
function npcShoot(sx: number, sz: number, dirX: number, dirZ: number) {
  combat.npcShoot(sx, sz, dirX, dirZ);
}

// --- Loop ---
const loop = new FixedStep(1 / 60);
// The browser's work after each frame's JS (FrameStats tail): Low Power Mode reports showed slow frames with little JS.
const tailChannel = new MessageChannel();
const tailPort = tailChannel.port2;
let tailFrom = 0;
tailChannel.port1.onmessage = () => frameStats.sampleTail(performance.now() - tailFrom);
let last = performance.now();
let paused = false;
let maintainTimer = 0;
/** The page was hidden since the last frame: the next interval spans the absence, not a frame (kept out of the stats and dips). */
let spannedHidden = false;

function frame(now: number) {
  const t0 = performance.now();
  requestAnimationFrame(frame);
  // Layout is clean at the start of a frame, so reading sizes here is free
  // (after this frame's DOM writes it would force a synchronous layout).
  const resized = fitToScreen();
  // Real time since the last frame; the sim never takes more than 0.25 s of it.
  const elapsed = (now - last) / 1000;
  // Never negative: a frame's timestamp can predate `last` when RESUME / PLAY
  // reset it mid-frame on a busy main thread, and easing, springs and clips
  // stepped backwards blow up (the camera once ended up under the street).
  const frameSeconds = Math.min(0.25, Math.max(0, elapsed));
  last = now;
  input.pollGamepad();
  // The pad's Select / View tunes the radio anywhere, like R or tapping the radio card.
  if (input.consumeStation()) audio.nextStation();
  // Menus first: they take keyboard / pad navigation and pause toggles.
  frontDoor.update();
  if (paused) {
    // Resizing clears the canvas (rotating the phone while paused): redraw the
    // frozen scene behind the pause card.
    if ((resized || redrawPaused) && !contextLost) {
      redrawPaused = false;
      look.render(rig.camera);
    }
    return;
  }

  // Aim: the mouse needs the camera to find the ground under the cursor.
  const me = player.position;
  updateMouseAim(input, rig.camera, me.x, me.z, viewW, viewH);
  const aim = input.readAim();
  const playing = !attract.active;
  // On foot with the mouse: see what you shoot at (the view leans toward the cursor).
  if (playing && !player.driving && mouseGround.valid) {
    const dx = (mouseGround.x - me.x) * MOUSE_LEAD;
    const dz = (mouseGround.z - me.z) * MOUSE_LEAD;
    const k = Math.min(1, MOUSE_LEAD_MAX / (len2(dx, dz) || 1));
    rig.aimAt(dx * k, dz * k);
  } else rig.aimAt(0, 0);
  // A card over the game (results, a phone call, the shop) takes the input.
  const control = playing && !progress.blocksInput;
  const aiming = control && player.ready && aim.active ? aimHeading(aim.x, aim.y) : null;
  aimHeadingNow = player.driving ? null : aiming;
  const pressed = input.consumePunch();
  const cycle = input.consumeCycle();
  const acted = input.consumeAction();
  // DETONATE (G, D-pad down, BOOM): drained every frame, acted on only in play (systems/charges.ts canDetonate).
  if (
    input.consumeDetonate() &&
    canDetonate({ paused, title: attract.active || frontDoor.inTitle, observing: observe?.active ?? false, menu: frontDoor.menuUp, blocked: progress.blocksInput || (islandTalk?.open ?? false), alive: player.alive && !player.arrested })
  )
    combat.detonate();
  // A borrowed service vehicle's tool takes the fire slot (hose, chime, winch).
  const tool = control && player.driving ? toolFor(player.driving.archetype) : null;
  cityLife.tools.control(tool !== null && pressed, tool !== null && input.fireHeld, tool !== null ? aiming : null);
  if (control) {
    // In a car, only what fires out of a window is on offer.
    if (cycle !== 0) player.arsenal.cycle(cycle, player.driving ? driveByOnly : undefined);
    const gun = player.arsenal.current;
    if (player.driving) {
      const auto = gun !== null && WEAPONS[gun].driveBy && WEAPONS[gun].automatic;
      if (!tool && (pressed || (auto && input.fireHeld))) combat.driveBy(aiming);
      combat.updateAim(false, aimInput);
    } else if (player.ready && !playerSwimming()) {
      aimInput.heading = aimHeadingNow;
      aimInput.reach = aim.active ? Math.min(1, len2(aim.x, aim.y)) : 0;
      aimInput.ground = input.mouseAimLive() && mouseGround.valid ? mouseGround : null;
      combat.updateAim(pressed || aim.fire || input.fireHeld, aimInput);
      if (gun) {
        // Throwables go when the aim stick is let go (once), never on a held push.
        const stick = WEAPONS[gun].mode === 'throw' ? aim.release : aim.fire;
        if (pressed || stick || (WEAPONS[gun].automatic && input.fireHeld)) combat.fire(aimInput);
      } else if (pressed || aim.fire) combat.punch(aimHeadingNow);
    } else combat.updateAim(false, aimInput);
    if (acted && player.ready) {
      if (player.driving) leaveVehicle();
      else if (islandTalk?.open) islandTalk.bye();
      else {
        const v = nearestEnterable();
        // Low Key: an islander closer than any car to get into gets talked to instead.
        const who = islandTalk?.nearest() ?? null;
        // At the hospital's doors: visit a patient.
        const patient = who ? -1 : (islandTalk?.visitable() ?? -1);
        if (who && (!v || islandTalk!.distanceTo(who) < len2(v.sim.x - player.ped.x, v.sim.z - player.ped.z))) islandTalk!.start(who);
        else if (patient >= 0) islandTalk!.visit(patient);
        else if (v) boardVehicle(v);
      }
    }
  }
  syncWeapon();

  if ((maintainTimer -= frameSeconds) <= 0) {
    maintainTimer = 0.25;
    prof.begin(P_MAINTAIN);
    maintainPopulation();
    prof.end(P_MAINTAIN);
  }

  // Hit-stop slows the sim on big moments; the camera keeps real time.
  // Cards freeze it; the end of a Chaos Run slows it to a stop.
  // BLOW A WALL from the Diagnostics sheet goes off now that play has resumed (sound, hit-stop and all).
  blowWall.update();
  // Computed once: fx.simScale advances the hit-stop.
  // TEST's slow motion scales it like a hit-stop (people, pigeons and combat effects too, below).
  const slow = testTools.timeScale;
  // The best-moment picture's share sheet holds WASTED, like a card.
  const simDt = frameSeconds * fx.simScale(frameSeconds) * (observe?.holdsRun ? 1 : progress.simScale()) * slow * moment.simScale();
  // The title's show ahead of the sim, so whatever a highlight puts down is drawn where it is.
  if (attract.active && !observe?.active) titleCam.step(frameSeconds);
  loop.maxStepsPerFrame = simStepCap(5);
  const alpha = loop.advance(simDt, simulate);

  // Interpolate render state between the last two sim steps.
  // Read once per frame: the wheel steer and the engine sound share it.
  const controls = player.driving && !attract.active ? input.readVehicle(player.driving.sim) : null;
  const steer = controls ? controls.steer : 0;
  for (const v of vehicles) {
    // Drawn at its height over the road, on the road's floor (a deck's).
    v.mesh.floor = lerp(floorOf(v.prev), floorOf(v.sim), alpha);
    v.mesh.root.position.set(lerp(v.prev.x, v.sim.x, alpha), v.mesh.floor + lerp(v.prev.y, v.sim.y, alpha), lerp(v.prev.z, v.sim.z, alpha));
    if (sinking) v.mesh.root.position.y -= sinking.depth(v);
    v.mesh.root.rotation.y = lerpAngle(v.prev.heading, v.sim.heading, alpha);
    for (const w of v.mesh.frontWheels) w.rotation.y = v === player.driving ? -steer * 0.5 : 0;
    // Dents and scratches as it takes damage, at their worst as it catches fire (a repair or a respray's fresh DamageState clears them).
    v.mesh.damage = Math.min(1, Math.max(0, (1 - v.damage.health / v.damage.maxHealth) / (1 - FIRE_AT)));
  }
  // People: placed, holding what they hold, playing the clip for what they're doing (hit-stop freezes them too).
  prof.begin(P_PEOPLE);
  people.update(frameSeconds * fx.hitStop.scale * slow, alpha, aimHeadingNow);
  prof.end(P_PEOPLE);
  const ped = player.ped;
  const prev = player.prev;
  const px = lerp(prev.x, ped.x, alpha);
  const pz = lerp(prev.z, ped.z, alpha);

  // Body motion, tyre marks, damaged-car smoke and fire, weather, particles.
  const focus = attract.active ? attract : player.position;
  prof.begin(P_PIGEONS);
  pigeons.update(frameSeconds * fx.hitStop.scale * slow, focus.x, focus.z, rig, vehicles, population.crowd, attract.active ? null : player);
  prof.end(P_PIGEONS);
  fx.update(frameSeconds, controls, focus.x, focus.z, !attract.active);
  cityMood.set(look.time.hour, fx.weather.rain);
  // Rubble on the sim's clock: frozen by pause, cards and hit-stop like the world.
  destruction.update(simDt);
  // The registered looks and overlays (frameSystems), with the ground in view worked out once for all of them.
  frameNow.real = frameSeconds;
  frameNow.world = frameSeconds * fx.hitStop.scale * slow;
  frameNow.sim = simDt;
  rig.visibleGround(frameNow.view);
  frameSystems.run(frameNow);
  updateHud(frameSeconds);
  progress.update(frameSeconds);
  heatPresenter.update(frameSeconds, focus.x, focus.z, playing);

  // Up on a bridge or an overpass, the view rises with the player.
  rig.floor = observe?.active || attract.active ? 0 : player.floor;
  if (observe?.active) observe.update(frameSeconds);
  else if (attract.active) titleCam.update(frameSeconds, viewW);
  else if (player.driving) {
    const v = player.driving;
    rig.update(frameSeconds, v.mesh.root.position.x, v.mesh.root.position.z, v.sim.vx, v.sim.vz);
  } else {
    rig.update(frameSeconds, px, pz, ped.vx, ped.vz);
  }
  audioFrame.x = focus.x;
  audioFrame.z = focus.z;
  audioFrame.car = player.driving && controls ? describeCar(audioCar, player.driving.sim, controls, player.driving.archetype, groundAt ? crunchOf(groundAt(player.driving.sim.x, player.driving.sim.z, player.driving.sim.floor)) : 0) : null;
  audioFrame.footSpeed = player.driving || attract.active ? 0 : len2(ped.vx, ped.vz);
  audioFrame.swimming = playerSwimming();
  // Low Key's surf: loudest at the water's edge (or in it), gone SURF_REACH m inland.
  audio.setSea(1 - Math.min(1, Math.max(0, world.water.shore(focus.x, focus.z)) / SURF_REACH));
  audioFrame.health = player.health;
  audioFrame.playerCar = player.driving;
  audioFrame.lastCar = player.lastDriven;
  audio.update(frameSeconds, audioFrame);

  const at = player.position;
  radar.searchArea = heat.searchArea;
  radar.update(frameSeconds, at.x, at.z, player.driving ? player.driving.sim.heading : ped.heading, len2(at.vx, at.vz), player.driving);
  threats.update(rig.camera, population.crowd, at.x, at.z, viewW, viewH, playing && player.alive);

  look.update(frameSeconds, viewOfPlayer());
  look.render(rig.camera);
  // Copied in the same task as the draw, only on the frame a life's better stamp lands.
  moment.afterRender();
  labels.update(frameSeconds, viewW, viewH, playing);
  speech?.update(viewW, viewH, playing);
  resolution.sample(elapsed);
  const jsMs = performance.now() - t0;
  if (!spannedHidden) {
    frameStats.sample(elapsed * 1000, jsMs);
    diagnostics.frame(elapsed * 1000, jsMs);
    // A task posted now runs once the browser has finished this frame (style, layout, the commit).
    tailFrom = performance.now();
    tailPort.postMessage(null);
  }
  spannedHidden = false;
  prof.add(P_FRAME, performance.now() - t0);
  prof.endFrame();
}

/** This frame's clocks and view, for the frame systems (reused). */
const frameNow: FrameContext = { real: 0, world: 0, sim: 0, view: { minX: 0, minZ: 0, maxX: 0, maxZ: 0 } };
/** This frame's aim, for Combat (reused). */
const aimInput: AimInput = { heading: null, reach: 0, ground: null };
const driveByOnly = (k: WeaponKind) => WEAPONS[k].driveBy;

const playerView: PlayerView = { x: 0, z: 0, heading: 0, driving: false, speed: 0, alive: true, reach: 0, y: 0 };
/** Where the player marker goes this frame (the interpolated positions just set). */
function viewOfPlayer(): PlayerView {
  const v = player.driving;
  const o = v ? v.mesh.root : playerModel.root;
  playerView.x = o.position.x;
  playerView.z = o.position.z;
  playerView.heading = o.rotation.y;
  playerView.driving = v !== null;
  playerView.speed = v ? speed(v.sim) : len2(player.ped.vx, player.ped.vz);
  playerView.alive = player.alive && !attract.active; // no marker over the title
  playerView.reach = v ? (v.sim.body ?? CAR_BODY).reach : 0;
  // On a pier's deck the ring goes on the deck (in the water it stays on the surface); driving, on the road's floor (a bridge's),
  // a little over it on a deck so a ramp's slope doesn't cut it.
  const floor = player.floor;
  playerView.y = (v ? (v.mesh.floor ?? 0) : Math.max(0, o.position.y)) + (floor > 0.05 ? 0.25 : 0);
  playerView.under = decks !== null && decks.over(o.position.x, o.position.z, floor);
  return playerView;
}

const hudFrame = createHudFrame();
const hudCar: CarHud = { kmh: 0, maxKmh: 100, health: 1, burning: false };
/** Fill this frame's HUD snapshot; the HUD writes to the DOM only what changed. */
function updateHud(frameSeconds: number) {
  const gun = player.arsenal.current;
  const v = player.driving;
  // The bar shows the share of this life's maximum (TOUGH SKIN raises it).
  hudFrame.health = (player.health * 100) / player.maxHealth;
  hudFrame.weapon = gun;
  hudFrame.ammo = gun ? (player.arsenal.ammo.get(gun) ?? 0) : 0;
  hudFrame.device = input.lastDevice;
  if (v) {
    hudCar.kmh = Math.abs(forwardSpeed(v.sim)) * 3.6;
    hudCar.maxKmh = gaugeTopSpeed(VEHICLE_SPECS[v.archetype]) * 3.6;
    hudCar.health = v.damage.health / v.damage.maxHealth;
    hudCar.burning = damageStage(v.damage) === 'burning';
  }
  hudFrame.car = v ? hudCar : null;
  const nearCar = v || attract.active || progress.blocksInput ? null : nearestEnterable();
  hudFrame.nearCar = nearCar ? (nearCar.ai ? 'jack' : 'enter') : null;
  hudFrame.nearBike = nearCar !== null && isBike(nearCar.archetype);
  const talkTo = v || !islandTalk || progress.blocksInput ? null : islandTalk.open ? null : islandTalk.nearest();
  hudFrame.nearTalk = talkTo && (!nearCar || islandTalk!.distanceTo(talkTo) < len2(nearCar.sim.x - player.ped.x, nearCar.sim.z - player.ped.z)) ? islanders!.people[talkTo.islander!].first : null;
  const visitNow = !hudFrame.nearTalk && islandTalk && !islandTalk.open && !v && !progress.blocksInput ? islandTalk.visitable() : -1;
  if (visitNow >= 0) hudFrame.nearTalk = islanders!.people[visitNow].first;
  hudFrame.talkVerb = visitNow >= 0 ? 'VISIT' : 'TALK TO';
  hudFrame.mouseAim = !v && !attract.active && input.mouseAimLive();
  const tool = v ? toolFor(v.archetype) : null;
  hudFrame.driveBy = v !== null && tool === null && gun !== null && WEAPONS[gun].driveBy;
  hudFrame.cheated = player.tainted;
  hud.update(frameSeconds, hudFrame);
  scanner.step(frameSeconds);
  scannerHud.update(frameSeconds);
  combatHud.update(player.armour, nitro.charge, nitro.boosting, nitro.charge >= NITRO_MIN);
  carButtons.update(v ? (gun && WEAPONS[gun].driveBy ? gun : player.arsenal.driveByGun()) : null, nitro.charge, nitro.charge >= NITRO_MIN || nitro.boosting, tool);
  touch.setWeapon(gun, gun !== null || ownsGun());
  touch.setDetonate(combat.charges.live && !attract.active);
  touch.setMode(v ? 'car' : 'foot', nearCar !== null || hudFrame.nearTalk !== null || (islandTalk?.open ?? false), hudFrame.nearTalk ? (visitNow >= 0 ? 'VISIT' : 'TALK') : islandTalk?.open ? 'BYE' : undefined);
}
requestAnimationFrame(frame);

/** Any gun with ammo left, i.e. something for the swap button to switch to. */
function ownsGun(): boolean {
  for (const k of WEAPON_ORDER) if ((player.arsenal.ammo.get(k) ?? 0) > 0) return true;
  return false;
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

// --- Front door: HUD, radar, menus, title / attract ---
const hud = new Hud(document.body, score, events, {
  onPause: () => frontDoor.openPause(),
  debugText: (full) => {
    const f = frameStats.summarize(frameSummary);
    const head = full ? `${formatFrameStats(f)}\n` : `${formatFps(f.fps)} fps · `;
    const tests = perfTestsLabel(perfTests);
    const line = `${head}${resolution.summary()} · ${viewW}×${viewH} · ${renderer.info.render.calls} dc${full ? destruction.overlayText() : ''}${tests ? ` · TEST ${tests}` : ''}`;
    return full ? `${line}\n${formatCounts(census.fill(censusOut))}` : line;
  },
});
expose('hud', hud);
const combatHud = new CombatHud(document.getElementById('hud')!);
// Sticky charges: how to set the first one off on this device, and a refused fourth throw.
events.on('charge', (e) => {
  if (!e.byPlayer) return;
  if (e.what === 'full') hud.score.notice('CHARGES OUT · SET THEM OFF', 'weapon');
  else if (combat.charges.count === 1) hud.score.notice(detonateHint(input.lastDevice), 'weapon');
});
new StampHud(document.getElementById('hud')!, events);
// The life's best stamped moment, photographed as it lands and shown on WASTED / BUSTED (ui/momentCard.ts).
const moment = new MomentCard(document.getElementById('wasted')!, {
  bus: events,
  source: renderer.domElement,
  lost: () => contextLost,
  hour: () => look.time.hour,
  log: (kind, detail) => logEvent(kind, detail),
});
/** The best-moment picture: best (the life's stamp), picture, copyMs, encodeMs, holding. */
expose('moment', moment);
const radar = new Radar(document.body, { vehicles, pickups, crowd: population.crowd });
expose('radar', radar);
// Where the ambulances go.
radar.setBlip('hospital', { x: cityLife.hospital.x, z: cityLife.hospital.z, kind: 'friend', icon: '+', size: 6 });
// RACE CRASHER's next junction and prize on the radar (V2-12).
const crasherBlips = new CrasherBlips(radar, cityLife.races);
frameSystems.add('crasherBlips', 'real', () => crasherBlips.update());
// A friend's tip-off that the police are coming (game/scenes/townsfolkActs.ts): where they are, for a few seconds.
const tipOffBlip = new TipOffBlip(radar, events);
frameSystems.add('tipOffBlip', 'world', (dt) => tipOffBlip.update(dt));
// The police scanner (game/scanner.ts): dispatcher lines along the bottom and radar pings on the incidents.
const scannerHud = new ScannerHud(document.getElementById('hud')!, events);
expose('scannerHud', scannerHud);
const scanner = new Scanner({
  bus: events,
  now: () => simTime,
  // Off behind the title and while observing (no HUD then).
  live: () => !attract.active && !(observe?.active ?? false),
  position: () => player.position,
  driving: () => player.driving,
  stars: () => heat.wanted.level,
  city: cityLife,
  radar,
  clear: () => scannerHud.clear(),
  busy: () => scannerHud.speaking,
  log: (kind, detail) => logEvent(kind, detail),
});
/** The police scanner: say(topic) (now, at the player's), setEnabled(on), feed (pings, stars, said). */
expose('scanner', scanner);
const wantedHud = new WantedHud(document.body, events);
const heatPresenter = new HeatPresenter(heat, audio, radar, wantedHud, hud.score, events);
const threats = new ThreatIndicators(document.body);
// Playtest labels (settings.debugLabels, Shift+L): what the people and cars round the player are up to.
const labelWorld: LabelWorld = { crowd: population.crowd, vehicles, police: heat.police, drops: cityLife.drops.list, now: 0, driving: null, lastDriven: null, pinned: activityCars };
const labels = new LabelsOverlay(app, {
  camera: () => rig.camera,
  focus: () => player.position,
  view: (out) => rig.visibleGround(out),
  collect: (board) => {
    progress.missions.describe(board);
    progress.taxi.describe(board);
    progress.service.describe(board);
    cityLife.describe(board);
    labelWorld.now = simTime;
    labelWorld.driving = player.driving;
    labelWorld.lastDriven = player.lastDriven;
    describeWorld(board, labelWorld);
  },
});
/** Playtest labels: toggle(on?), list() (nearest first), stats() (JS ms per frame), resetStats(). */
expose('labels', {
  toggle: (on?: boolean) => toggleLabels(on),
  list: () => labels.list(),
  stats: () => ({ ...labels.stats }),
  resetStats: () => labels.resetStats(),
  overlay: labels,
});
labels.bindKey(window);
// The townsfolk's barks (game/islandBarks.ts; the city's or the island's lines) and their speech bubbles (ui/speechOverlay.ts).
const barks = islanders ? new Barks(dialogueLines.barks, islanders.people, rand) : null;
// What the town's talking about (game/townNews.ts): passed on in small talk and conversation.
const townNews = barks ? new TownNews(NEWS_LINES, (x, z) => DISTRICT_NAMES[districtAt(x, z)]) : null;
// Northridge: no town talk out on the country roads.
if (barks && walkersAt) barks.country = (x, z) => walkersAt(x, z) < 0.5;
if (townNews && barks) {
  barks.news = townNews;
  watchNews(events, townNews, () => player.position, () => !attract.active);
  frameSystems.add('townNews', 'sim', (dt) => !attract.active && townNews.step(dt));
  expose('townNews', townNews);
}
const islandBarks = barks
  ? new IslandBarks({
      crowd: population.crowd,
      barks,
      bus: events,
      player: () => {
        const at = player.position;
        return { x: at.x, z: at.z, vx: at.vx, vz: at.vz, driving: player.driving, wanted: heat.wanted.level };
      },
      hour: () => look.time.hour,
      raining: () => fx.weather.isRaining,
      flash: (v) => flashCar(v.archetype),
      memory: townMemory ?? undefined,
      people: islanders?.people,
      // The one being talked to answers on the talk panel, not in a bubble.
      quiet: () => islandTalk?.target?.islander ?? -1,
      afraid: (id) => memoryHooks?.afraid(id) ?? false,
      justOut: (id) => (islanders!.justOut(id, look.time.hour) ? islanders!.dischargeAt[id] : 0),
      rand,
    })
  : null;
const speech = barks && islanders ? new SpeechOverlay(app, { camera: () => rig.camera, barks, people: islanders.people, crowd: population.crowd }) : null;
if (islandBarks) frameSystems.add('islandBarks', 'sim', (dt) => !attract.active && islandBarks.update(dt));
// Near misses: Reactions reads crowd.ts `dodged` (a fist shaken) and hands islanders on to their barks.
if (islandBarks) Reactions.of(cityLife)!.onDodge = (c) => islandBarks.nearMiss(c);
expose('barks', barks);
// Talking to the townsfolk (game/islandTalk.ts) on the talk panel (ui/talkPanel.ts).
const talkPanel = islanders ? new TalkPanel(document.body) : null;
const islandTalk =
  islanders && barks && talkPanel
    ? new IslandTalk({
        crowd: population.crowd,
        people: islanders.people,
        places: islanders.places,
        bank: dialogueLines.talk,
        barks,
        memory: townMemory!,
        bus: events,
        view: talkPanel,
        player: () => ({ x: player.ped.x, z: player.ped.z, free: player.ready && !player.driving && !player.arrested && !playerSwimming() && !attract.active }),
        hour: () => look.time.hour,
        cash: () => progress.progress.cash,
        spend: (amount) => progress.progress.spend(amount, 'tip'),
        earn: (amount, why) => void (why === 'gift' ? progress.pay(amount, 'gift', 'A GIFT') : progress.pay(amount, 'mugging', 'MUGGED')),
        hospital: cityLife.hospitalDoor,
        patients: () => islanders.patients(look.time.hour),
        stayOf: (id) => islanders.dischargeAt[id],
        afraid: (id) => memoryHooks?.afraid(id) ?? false,
        scare: (id) => memoryHooks?.scare(id, FEAR),
        news: townNews,
        prompts: cityWays ? CITY_PROMPTS : ridgeWays ? RIDGE_PROMPTS : KEY_PROMPTS,
        rand,
      })
    : null;
if (islandTalk && talkPanel) {
  talkPanel.onChoose = (choice) => islandTalk.choose(choice);
  frameSystems.add('islandTalk', 'sim', (dt) => islandTalk.update(dt));
}
expose('talk', islandTalk);
// The scenes' view of the townsfolk (game/townsfolk.ts): who drags the player out, helps, warns or grasses.
if (barks && townMemory) cityLife.d.folk = new TownsfolkView(islanders.people, townMemory, barks, () => look.time.hour, islanders.places, (id) => memoryHooks?.afraid(id) ?? false);
const frontDoor = new FrontDoor(document.body, document.getElementById('paused')!, input, audio, {
  startGame,
  enterTitle,
  // A Chaos Run starts over as a fresh run; free roam respawns.
  restart: () => {
    if (!progress.restart()) respawnPlayer();
  },
  setPaused: (p, reason) => setPaused(p, reason),
  isPaused: () => paused,
  pauseReason: () => pauseReason,
  applyUpdate: () => updates.atSafePoint(),
});
expose('frontDoor', frontDoor);
// The pad picks talk choices with the D-pad and A (menu commands, otherwise dropped in play).
if (talkPanel) frontDoor.playNav = (cmd) => talkPanel.nav(cmd);
// The other maps: a reload into one (each map builds its world at boot, and saves apart), straight into a run there.
for (const w of titleWorlds(WORLD)) frontDoor.title.addEntry(w.name, w.sub, w.icon, 'title-world', () => switchWorld(w.id, { play: true }));
// Cash, saves, Chaos Run, activities and missions (adds CHAOS RUN to the title, PROGRESS / SHOP to the pause menu).
const progress = new ProgressDirector({
  bus: events,
  player,
  vehicles,
  population,
  heat,
  score,
  city,
  rand,
  look,
  rig,
  radar,
  hud,
  audio,
  frontDoor,
  input,
  nitro,
  haptics,
  scene,
  pinned: activityCars,
  tools: cityLife.tools,
  deliveries: cityLife.deliveries,
  folk: () => cityLife.d.folk ?? null,
  playing: () => !attract.active,
  enterTitle: () => enterTitle(),
});
expose('progress', progress);
// MY MAPS on the title: the player's maps kept here (play, rename, export, delete, import); on a fresh save too.
const myMaps = mountMyMaps(
  frontDoor.title,
  frontDoor,
  {
    audio,
    world: WORLD,
    switchTo: (w, play) => (progress.progress.flush(), switchWorld(w, { play })),
    playHere: () => frontDoor.play(),
    openEditor: (closed) => void openMapEditor(closed),
    editorHere: finePointer,
    forgetSave: () => progress.progress.stopSaving(),
    showFocus: () => input.lastDevice !== 'touch',
  },
);
/** MY MAPS: open() (resolves the sheet: kept(), importText(text, name)), sheet (null until first opened). */
expose('myMaps', myMaps);
// The bridge to the other map (game/crossingRuntime.ts): the mist at a linked road's end, the reload, and arriving.
const handoffStores = {
  session: (() => {
    try {
      return window.sessionStorage;
    } catch {
      return null;
    }
  })(),
  local: (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })(),
};
const crossingView: Rect = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
const crossing = new Crossing({
  world: WORLD,
  roads: crossingRoads(worldMap(), world.island.graph),
  name: (w) => worldEntry(w)?.name ?? w.toUpperCase(),
  player,
  population,
  heat,
  score,
  nitro,
  time: look.time,
  weather: fx.weather,
  night: () => worldUniforms.uNight.value,
  progress,
  mist: new CrossingMist(document.body, ridgeWays ? 'mountain' : 'sea'),
  playing: () => !attract.active && !paused && !(observe?.active ?? false),
  swimming: () => playerSwimming(),
  view: () => rig.visibleGround(crossingView),
  loaded: () => look.props.loaded,
  play: () => frontDoor.play(),
  snapCamera: (x, z) => rig.snapTo(x, z),
  refill: () => maintainPopulation(true),
  leave: (to) => {
    progress.progress.flush();
    switchWorld(to);
  },
  notice: (text) => progress.notice(text),
  stores: handoffStores,
});
frameSystems.add('crossing', 'real', (dt) => crossing.update(dt));
expose('crossing', crossing);
/** A crossing from the other map waiting for this page (read once): play starts on the bridge instead of the title. */
const arrival = waitingHandoff(WORLD, handoffStores);
/** This map was picked on the other map's title or in MY MAPS (read once): straight into a run, no title. */
const playOnLoad = takePlayOnLoad(WORLD, handoffStores.session) && !arrival;
events.on('draggedOut', (e) => progress.notice(e.stolen ? 'DRAGGED OUT · CAR STOLEN' : 'DRAGGED OUT', 'lost'));
// The townsfolk remember the player across sessions (SaveData.town; each map saves apart).
if (townMemory) {
  townMemory.load(progress.progress.data.town);
  townMemory.onChange = () => {
    progress.progress.data.town = townMemory.toSave();
    progress.progress.markDirty();
  };
}

/**
 * Compile every material in the scene now (behind the title) rather than on
 * first draw mid-play. precompile targets the pass actually used (the HDR
 * target on desktop), which renderer.compile on the canvas would miss.
 */
function warmShaders(): number {
  const t0 = performance.now();
  try {
    look.precompile(rig.camera);
    resolution.holdOff(1);
  } catch {
    // A lost context mid-compile: the first frames compile instead.
  }
  return performance.now() - t0;
}

/** PLAY: from the attract city to a fresh run at the spawn corner. */
function startGame() {
  progress.startRun();
  titleCam.stop();
  hud.setScene('play');
  radar.visible = true;
  haptics.enabled = true;
  playerModel.root.visible = true;
  rig.setHeights(...CAMERA_FOOT);
  respawnPlayer();
  input.resetAll();
  audio.setMusicMode('game');
  resolution.holdOff();
  screenAwake.set(true);
  enterGameMode(getDevice().handheld);
  welcomeSign?.show();
}

/** Quit to title: drop the run, hide the player, cruise over traffic. */
function enterTitle() {
  progress.enterTitle();
  screenAwake.set(false);
  respawnPlayer();
  playerModel.root.visible = false;
  titleCam.start(rig.focusX, rig.focusZ);
  rig.setHeights(...CAMERA_ATTRACT);
  hud.setScene('title');
  radar.visible = false;
  haptics.enabled = false;
  audio.setMusicMode('menu');
  frontDoor.showTitle(score.best);
}
expose('enterTitle', enterTitle);

// Boot into the title over attract mode.
playerModel.root.visible = false;
rig.setHeights(...CAMERA_ATTRACT);
rig.setLead(LEAD_ATTRACT);
hud.setScene('title');
radar.visible = false;
haptics.enabled = false;
audio.setMusicMode('menu');
if (arrival || playOnLoad) {
  // Over the bridge, or a map picked to play: straight into play once the rest of this file has run (a run touches all of it).
  queueMicrotask(() => {
    const crossed = arrival !== null && crossing.arrive(arrival);
    if (!crossed) document.getElementById('crossing-mist')?.setAttribute('hidden', '');
    if (crossed || playOnLoad) {
      if (!crossed) frontDoor.play();
      // No title tap to unlock sound (iOS needs a gesture): the first touch, click or key in play does.
      for (const type of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(type, () => audio.unlock(), { capture: true, once: true });
    } else frontDoor.showTitle(score.best);
    // After the run starts: held upright, it pauses for the rotate (PLAY would undo a pause from before).
    frontDoor.rotate.check();
  });
} else {
  document.getElementById('crossing-mist')?.setAttribute('hidden', '');
  frontDoor.showTitle(score.best);
  frontDoor.rotate.check();
}
// Behind the title: compile everything, and load the destruction test's physics if it is on.
requestAnimationFrame(() => {
  logEvent('warm', `${Math.round(warmShaders())} ms boot`);
  destruction.preload();
});

/** The destruction test's BLOW A WALL (the Diagnostics sheet and __ub.blowWall()). */
const blowWall = new BlowWall({
  events,
  breaches,
  player,
  rig,
  attract: () => attract.active,
  stats: () => destruction.stats(),
  log: (kind, detail) => logEvent(kind, detail),
  setPaused: (p) => setPaused(p),
});
expose('blowWall', () => blowWall.fire());

// --- Lifecycle ---
// App updates wait for a moment when reloading costs nothing (see UpdateGate).
let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null;
const updates = new UpdateGate(
  () => {
    void applyUpdate?.(true);
    // If the new worker never takes control, reload anyway.
    setTimeout(() => location.reload(), 4000);
  },
  () => frontDoor.pause.setUpdateReady(true),
);
expose('updates', updates);
applyUpdate = registerSW({ immediate: true, onNeedRefresh: () => updates.markReady() });

/** True while the WebGL context is gone: nothing can resume until it's back. */
let contextLost = false;
/** Draw one frame behind the pause card (the GL context came back while paused). */
let redrawPaused = false;
/** No restore this long after a lost context: offer a reload, ms. */
const RELOAD_OFFER_MS = 6000;
let reloadOfferTimer = 0;
/** Paused only because the context was lost (so resume when it's restored). */
let pausedForContext = false;
/** Why the game is paused, while it is. */
let pauseReason: PauseReason = 'paused';

function setPaused(p: boolean, reason: PauseReason = 'paused') {
  if (!p && contextLost) return;
  if (p) {
    pauseReason = reason;
    frontDoor.showPause(reason);
  } else frontDoor.hidePause();
  if (p === paused) return;
  paused = p;
  screenAwake.set(!p && !frontDoor.inTitle);
  // Nothing held or queued while paused may leak into play on resume.
  input.resetAll();
  audio.setPaused(p);
  if (!p) {
    last = performance.now();
    loop.reset();
    resolution.holdOff();
  }
  events.emit({ type: 'pause', paused: p });
}
expose('setPaused', setPaused);
document.addEventListener('visibilitychange', () => {
  // Both ways: a frame may still run between 'hidden' and the page stopping.
  spannedHidden = true;
  // A waiting update goes in behind the title, or on return after a long absence; never on a plain app switch mid-run.
  if (!document.hidden) {
    updates.pageShown(Date.now());
    return;
  }
  // Wall clock: performance.now() can stall while an iPhone sleeps, hiding a long absence.
  updates.pageHidden(Date.now(), frontDoor.inTitle || (observe?.atTitle ?? false));
  // Observing holds nothing that an app switch could cost.
  if (frontDoor.inTitle || observe?.active) return;
  pausedForContext = false;
  setPaused(true);
});

/** A line in the Diagnostics session log (shader warm-ups, the destruction test's loading and blasts). */
function logEvent(kind: string, detail?: string) {
  diagnostics.log.addEvent(performance.now(), kind, detail);
}

// Session perf log and the Diagnostics sheet (pause card, Perf overlay on).
// GPU BREAKDOWN (Diagnostics): parts of the paused scene left out one at a time (render/gpuLayers.ts).
const gpuLayers = new GpuLayers(scene, renderer, (k) => resolution.probeScale(k), { particles: [effects.lowRes.offscreen] });
const gl = renderer.getContext();
const gpuPixel = new Uint8Array(4);
const diagnostics = new Diagnostics(document.body, {
  frame: (out) => frameStats.summarize(out),
  ratio: () => resolution.pixelRatio,
  drawCalls: () => renderer.info.render.calls,
  audioState: () => audio.state,
  paused: () => paused,
  canvas: renderer.domElement,
  haptics,
  destruction: {
    stats: (out) => destruction.stats(out),
    setMode: (m) => destruction.setMode(m),
    tier: () => getQuality().name,
    // Checked now (paused); it goes off as play resumes, which closes the sheet.
    blowWall: () => blowWall.request(),
  },
  counts: (out) => census.fill(out),
  reportBug: () => openBugReport(),
  gpu: {
    blocker: () => (contextLost ? 'The graphics context is lost' : paused ? null : 'Pause the game first'),
    setLayer: (key) => gpuLayers.set(key),
    frame: (out) => {
      const t0 = performance.now();
      look.render(rig.camera);
      const t1 = performance.now();
      // Reading a pixel back waits for the GPU to finish the frame (Safari has no GPU timer).
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, gpuPixel);
      out.cpu = t1 - t0;
      out.total = performance.now() - t0;
    },
    info: () => ({ tier: getQuality().name, ratio: resolution.pixelRatio, dc: renderer.info.render.calls }),
  },
});
expose('diagnostics', diagnostics);
// Each model file as it arrives (start-up dips in the log line up with these), and
// its geometry uploads and first draws aren't slow frames to dynamic resolution.
const assetsSeen = new Set<string>();
DefaultLoadingManager.onProgress = (url) => {
  // Twice a file: fetched (FileLoader), then parsed (GLTFLoader).
  if (!assetsSeen.has(url)) logEvent('asset', url.slice(url.lastIndexOf('/') + 1));
  assetsSeen.add(url);
  resolution.holdOff(2);
};
addDiagnosticsButton(diagnostics, frontDoor, () => input.lastDevice !== 'touch');
// MAP in the pause menu (ui/fullMap.ts): the whole map, its names and the radar's markers.
const fullMap = mountFullMap(frontDoor, audio, radar, world.island.areas, () => {
  const at = player.position;
  return { x: at.x, z: at.z, heading: player.driving ? player.driving.sim.heading : player.ped.heading };
}, () => input.lastDevice);
expose('fullMap', fullMap);

/** The player was put somewhere new (TEST teleports, the cold open): like a release from custody, the camera there, the streets filled round it. */
function playerMoved() {
  rig.snapTo(player.position.x, player.position.z);
  maintainPopulation(true, false);
}

// TEST in the pause menu (Settings → Test tools): cheats, spawns, teleports, scenes and save tools for playtesting.
const testTools = new TestTools({
  bus: events,
  player,
  vehicles,
  population,
  heat,
  cityLife,
  progress,
  city,
  time: look.time,
  weather: fx.weather,
  grids: [collision, rampGrid],
  rand,
  explode,
  repair: (v) => resetVehicle(v, false),
  moved: playerMoved,
  reload: () => location.reload(),
});
/** The TEST menu's actions (game/testTools.ts): scene(id), spawn(archetype), teleport(x, z), timeScale... */
expose('testTools', testTools);
// The title's highlights: now and then the camera leaves traffic for a scene (started like the TEST menu's).
const highlights = new AttractHighlights({ life: cityLife, starter: testTools.starter, rand, ready: () => frontDoor.inTitle, hour: () => look.time.hour });
/** The title's highlights (game/attractHighlights.ts): show (phase, current), subject, caption, step(dt). */
expose('highlights', highlights);
// A story job's scenes (its 'scene' action) start the same way, featured while it runs.
progress.missions.useScenes(storyScenes(cityLife, testTools.starter));
// The cold open (PLAY on a fresh save): a bus shelter, a getaway crashing at the kerb (game/modes/openingMode.ts).
progress.opening.useStage(openingStage(cityLife, population, dressing.street.busStops, playerMoved));
const titleCam = new TitleCamera({
  attract,
  highlights,
  rig,
  title: frontDoor.title,
  vehicles,
  moved: () => maintainPopulation(true, false),
});
// MAP EDITOR (TEST → MAP, desktop): the map file top-down, its roads, shapes, lots, props and content (ui/graphEditor.ts).
// Loaded the first time it's opened (desktop only, behind TEST), so its code isn't parsed at boot.
let graphEditor: GraphEditor | null = null;
let graphEditorLoad: Promise<GraphEditor> | null = null;
const loadGraphEditor = (): Promise<GraphEditor> =>
  (graphEditorLoad ??= import('./ui/graphEditor')
    .then(({ GraphEditor }) => (graphEditor = new GraphEditor(document.body, { audio, world: WORLD, navigate: (url) => (progress.progress.flush(), (location.href = url)) })))
    .catch((err: unknown) => {
      graphEditorLoad = null;
      hud.score.notice("MAP EDITOR DIDN'T LOAD", 'progress');
      throw err;
    }));
async function openMapEditor(closed?: () => void): Promise<void> {
  const editor = await loadGraphEditor().catch(() => null);
  if (!editor || editor.isOpen) return;
  // In play the run waits; over the title (MY MAPS) the attract city carries on behind it.
  if (!paused && !frontDoor.inTitle) setPaused(true);
  frontDoor.openPanel(editor);
  editor.open(() => {
    frontDoor.closePanel(editor);
    closed?.();
  });
}
// LOOK panel (TEST → LOOK): sliders over the look, down one edge of live play (ui/lookPanel.ts, render/lookTuning.ts).
let lookStore: Storage | null = null;
try {
  lookStore = localStorage;
} catch {
  // Storage blocked: the panel's changes last this session.
}
lookTuning.load(lookStore);
// Made the first time it's opened, like the TEST sheet below.
let lookPanel: LookPanel | null = null;
let lookPanelLoad: Promise<LookPanel> | null = null;
async function openLookPanel(): Promise<void> {
  lookPanelLoad ??= import('./ui/lookPanel').then(
    ({ LookPanel }) =>
      (lookPanel = new LookPanel(document.body, lookTuning, audio, {
        hour: () => testTools.hour,
        holdClock: (hour) => testTools.holdClock(hour),
        held: () => testTools.frozen,
      })),
  );
  const panel = await lookPanelLoad.catch(() => ((lookPanelLoad = null), null));
  panel?.open();
}
/** TEST → LOOK: the panel (open(), close(); null until first opened) and the live look (set(key, v), resetAll(), look). */
exposeGetter('lookPanel', () => lookPanel);
expose('lookSpecs', LOOK_SPECS);
const syncLook = () => {
  lookTuning.setEnabled(settings.testTools);
  if (!settings.testTools) lookPanel?.close();
};
syncLook();
onSettingsChange(syncLook);
// Settings → View: the menu is open (paused or on the title), so the cut's programs compile behind it.
let viewNow = settings.view;
onSettingsChange((s) => {
  if (s.view === viewNow) return;
  viewNow = s.view;
  rig.angled = viewAngle(s.view, location.search);
  look.setSeeThrough(rig.angled !== null);
  warmShaders();
});
// TEST in the pause corner; the sheet and its teleport map load on the first tap (ui/testCorner.ts).
let testMenuLoad: Promise<TestMenu> | null = null;
mountTestCorner(
  frontDoor,
  audio,
  () =>
    (testMenuLoad ??= import('./ui/testMenu').then(({ buildTestMenu }) =>
      buildTestMenu(testTools, frontDoor, audio, {
        resume: () => setPaused(false),
        showFocus: () => input.lastDevice !== 'touch',
        at: () => player.position,
        notice: (text) => hud.score.notice(text, 'progress'),
        openEditor: () => void openMapEditor(),
        openLook: () => {
          setPaused(false);
          void openLookPanel();
        },
      }),
    )).catch((err: unknown) => {
      testMenuLoad = null;
      throw err;
    }),
  () => input.lastDevice !== 'touch',
);
// OBSERVE (title and pause menu): a free camera over the live city, no player, no HUD; incidents on demand.
observe = new ObserveMode({
  parent: document.body,
  canvas: renderer.domElement,
  rig,
  attract,
  titleCam,
  frontDoor,
  input,
  audio,
  hud,
  radar,
  haptics,
  screenAwake,
  life: cityLife,
  starter: testTools.starter,
  vehicles,
  crowd: population.crowd,
  buildings: city.buildings,
  player,
  playerModel,
  police: heat.police,
  activityCars,
  time: look.time,
  weather: fx.weather,
  look,
  tier: () => getQuality().name,
  heights: { title: CAMERA_ATTRACT, foot: CAMERA_FOOT, car: CAMERA_CAR },
  best: () => score.best,
  setPaused: (p) => setPaused(p),
  moved: () => maintainPopulation(true, false),
  offered: () => progress.offer.observe,
});
// The map editor's VIEW IN 3D reloads on ?edit=1&look=x,z: observe mode over that spot once the title is up.
const editorLook = editorLookAt(location.search);
if (editorLook) {
  let tries = 0;
  const land = () => {
    if (!frontDoor.inTitle || !observe) {
      if (++tries < 240) window.setTimeout(land, 250);
      return;
    }
    rig.snapTo(editorLook.x, editorLook.z);
    observe.enterFromTitle();
    // The graph editor's link lands once (a reload then plays the map from its spawn).
    try {
      const url = new URL(location.href);
      if (url.searchParams.get('edit') === '1') {
        url.searchParams.delete('edit');
        url.searchParams.delete('look');
        history.replaceState(history.state, '', url.toString());
      }
    } catch {
      // No history: a reload lands here again.
    }
  };
  land();
}
// REPORT BUG (pause card corner and the Diagnostics sheet, with test tools or the perf overlay on).
const bugReport = new BugReportSheet(document.body, {
  snapshot: (maxWidth) => snapshotView(look, rig.camera, renderer.domElement, renderer.getContext(), maxWidth),
  state: () => {
    const v = player.driving;
    const at = player.position;
    const h = v ? v.sim.heading : player.ped.heading;
    return {
      x: at.x,
      z: at.z,
      heading: (((h * 180) / Math.PI) % 360 + 360) % 360,
      vehicle: v ? v.archetype : null,
      health: player.health,
      alive: player.alive,
      wanted: heat.wanted.level,
      hour: look.time.hour,
      night: worldUniforms.uNight.value,
      rain: fx.weather.rain,
      wetness: fx.weather.wetness,
      tier: getQuality().name,
      ratio: resolution.pixelRatio,
      activity: progress.busy ?? (progress.chaos.active ? 'chaos' : attract.active ? 'title' : null),
      simTime,
      pose: v ? undefined : `${player.down ? 'down' : 'up'} stun ${player.stunned.toFixed(2)} · ${playerModel.debugPose()}`,
    };
  },
  events: () => trail.entries(simTime),
  diagnostics: () => diagnostics.reportData(),
  counts: () => ({ ...census.fill(censusOut) }),
});
expose('bugReport', bugReport);
const openBugReport = addBugReportButton(bugReport, frontDoor, () => input.lastDevice !== 'touch');

// iOS drops the GL context of backgrounded or memory-starved pages. Say so,
// hold the game, and carry on once three.js has rebuilt its GPU resources.
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault(); // allows the browser to restore it
  contextLost = true;
  pausedForContext = !paused;
  setPaused(true, 'contextLost');
  // A restore that never comes would leave the card up for good: offer a reload (the save is flushed first).
  window.clearTimeout(reloadOfferTimer);
  reloadOfferTimer = window.setTimeout(() => {
    if (!contextLost) return;
    frontDoor.pause.offerReload(() => {
      progress.progress.flush();
      location.reload();
    });
  }, RELOAD_OFFER_MS);
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  contextLost = false;
  window.clearTimeout(reloadOfferTimer);
  frontDoor.pause.offerReload(null);
  resolution.holdOff();
  if (pausedForContext) setPaused(false);
  else if (paused) {
    // Back to the pause menu: draw the city behind it again now (and compile
    // every program while still paused, not on the RESUME frame).
    setPaused(true, 'paused');
    redrawPaused = true;
  }
  pausedForContext = false;
});

// Debug hook for poking at the sim from the console / automated checks.
// Harness controls and live values (the rest of __ub is exposed where each system is made).
expose('lookTuning', lookTuning);
expose('events', events);
expose('setQualityTier', setQualityTier);
/** Observe mode: enterFromTitle(), enterFromRun(), exit(), cam (height, yaw…), next(), spawn(id), held(v). */
exposeGetter('observe', () => observe);
/** The map editor (TEST → MAP): open() pauses and opens it; editor (null until first opened: open() resolves once it is). */
expose('mapEditor', {
  get editor() {
    return graphEditor;
  },
  open: openMapEditor,
});
/** The PLAY button: closes the title and starts a fresh run. */
expose('startGame', () => frontDoor.play());
exposeGetter('paused', () => paused);
exposeGetter('simTime', () => simTime);
/** JS ms per frame by system: start(), then summary() (mean, p95, max per section). */
expose('simProfile', prof);
/** One whole frame (sim, effects, render) `ms` after the last: for harnesses that stub requestAnimationFrame. */
expose('stepFrame', (ms = 1000 / 60) => {
  frame(last + ms);
});
/**
 * Run the simulation `seconds` ahead in fixed steps without rendering, for
 * automated checks on slow (software) GPUs where frames take seconds.
 */
expose('fastForward', (seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    simulate(1 / 60);
    destruction.update(1 / 60);
    if ((maintainTimer -= 1 / 60) <= 0) {
      maintainTimer = 0.25;
      maintainPopulation();
    }
  }
});
installDebugHandle();
