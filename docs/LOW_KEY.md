# Low Key: the island map, and roads of any shape

The owner asked for a second map (2026-12-08): an island town in the
Florida Keys mood (low pastel shops with big signs, palms and flame trees,
car lots, a marina, a beach, pier lamps pooling teal on the water at
night), merged with Curbside's own look (neon, headlights, the chaos, the
HUD), seen top-down or from the angled view, with a sky and a horizon,
no pixel-art filter. The owner named it **Low Key**. It's a second map
chosen on the title screen; the grid city stays as it is.

The owner also chose **curved roads** for the long run: straight grid
streets feel unnatural. So Low Key is built on a general road graph, and the
grid city's systems move onto it over time (stages below).

How it's built (files, APIs, budget, the gaps): [systems/low-key.md](systems/low-key.md).

## Stages

1. **Free roam on the island** (done, branch `claude/low-key`): drive and
   walk the island, the car park cars to steal, combat, the HUD and audio;
   no traffic, crowds or city scenes yet (they route on the grid:
   `trafficScale` and `crowdScale` are 0 there). Water: cars sink, the
   player swims back. Title-screen choice and a Settings toggle for the
   view.
2. **Traffic on the graph**: AI drivers following `lanePose`/`turnPose`,
   junction rules from `turnKind` (lights at `signal` nodes, give way
   elsewhere), the same pure-pursuit controller and reactions as
   `systems/traffic.ts`.
3. **People on the sidewalks**: walkers along the sidewalks' ribbons,
   crossing at junctions.
4. **Police and heat** on the graph (`stepToward` for pursuits, roadblocks on
   edges).
5. **Scenes and modes** on the island (races as lane lists, packages,
   payphones, its own story).
6. **The grid city on the graph**: build the city's roads as a RoadGraph
   (straight edges, right angles) and retire the `Dir`-based router, so one
   road engine runs both maps. See the grid-dependency inventory below.

## The grid's reach (for stage 6)

About 75 files depend on the grid beyond types. Routing: `world/roads.ts`,
`roadRules.ts`, `signals.ts`, `systems/traffic.ts`, `pursuit.ts`,
`police.ts`, `trafficScenes.ts`, `smoke.ts`, `routeAhead.ts`, `crowd.ts`,
`dogs.ts`, `pigeons.ts`, `game/population.ts` and the scenes that put
vehicles in lanes. Placement: `city.ts`, `streetProps.ts`, `kerbs.ts`,
`streetSpots.ts`, `streetStops.ts`, `roadworks.ts`, `ramps.ts`,
`streetLamps.ts`. Drawing: `world/ground.ts` (all analytic GLSL),
`shaderLib.ts` (`UB_BLOCK`), `ui/cityMap.ts`. Content: races, missions,
packages, taxi fares, places. Queries duplicated round the code
(`blockAt`, `roadAt`, `onRoad`, `snapToLane`, `kerbOf`, `districtAt`)
want one interface that both maps implement.
