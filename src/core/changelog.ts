/**
 * The game's version and what each release brought, newest first. The
 * version is Major.Minor.Patch: a minor step per feature release, a patch
 * for fixes. Shown on the title screen and in Settings → Version history;
 * package.json's version must match (tests/changelog.test.ts). Add an entry
 * at the top with each release to main.
 */
export interface Release {
  version: string;
  /** YYYY-MM-DD. */
  date: string;
  title: string;
  notes: readonly string[];
}

export const CHANGELOG: readonly Release[] = [
  {
    version: '0.74.2',
    date: '2026-12-13',
    title: 'Clean Paintwork',
    notes: [
      'Cars no longer look grainy: the speckle of tiny white dots over their paint, worst on fire engines and police cars and in the rain, is gone.',
    ],
  },
  {
    version: '0.74.1',
    date: '2026-12-11',
    title: 'Lighter on its Feet',
    notes: [
      'Ground and road shaders run much faster across all three maps (texture-backed noise and skipped off-road/idle shader work) with the same look.',
      'Faster loading and lower memory: only the map and dialogue you are playing load on boot, rare story character models load when needed, and boot shadow baking uses a quarter of the temporary memory.',
      'Lighter traffic and crowd simulation: cached road lookups for buses, deliveries, crowds and loose-ground checks, faster road-graph routing and zero-allocation nearest-road queries.',
    ],
  },
  {
    version: '0.74.0',
    date: '2026-12-10',
    title: 'Up the Valley',
    notes: [
      'New places in Northridge: a ski lodge with a chairlift up the slope, a covered bridge over a creek, a scenic overlook, a fire lookout tower over the campground, a drive-in that shows films from sunset, a quarry with ramps, an old mine (look inside) and a closed tunnel through the ridge.',
      'New vehicles in the valley: logging trucks, station wagons, RVs, quad bikes, a snowplough that comes out when it snows, and snowmobiles at the lodge, quick on snow and slow off it.',
      'Hunters in orange in the woods in season (distant shots scatter the animals), water-bombers among the planes overhead, morning fog in the valley, and more kinds of tree in the forest.',
      'Something big has been seen at the forest edge at dusk. Get close enough for a SIGHTING.',
      'Trees near you no longer shrink and grow as you move: the leaves over you fade out instead, and every tree keeps its size as the camera zooms.',
    ],
  },
  {
    version: '0.73.0',
    date: '2026-12-10',
    title: 'Wild Country',
    notes: [
      'Northridge has wildlife: deer and elk grazing the meadows, the odd moose and bear, raccoons by the bins at night, rabbits on the verges, crows on the fields and an owl after dark. Herds cross the roads, and traffic stops for them.',
      'At night a deer can freeze in your headlights, eyes shining, before it bolts. Hit one and it\'s knocked down, then gets up and runs off; no police take an interest.',
      'Snow showers now and then in Northridge: flakes, a white cover over the ground, roofs and trees that builds and melts, slush on the roads, and less grip until it goes.',
    ],
  },
  {
    version: '0.72.0',
    date: '2026-12-10',
    title: 'Busy Streets',
    notes: [
      'A QUIET PLEASE march walks the City\'s streets behind a police escort, placards up and traffic stuck behind it. Drive through and they scatter; honk and they jeer.',
      'Roadworks close a lane with cones, barriers and temporary lights; cars take turns past the crew. Scatter the cones for a DIVERSION bonus.',
      'Bin day: a bin lorry works the side streets with its crew. Borrowed Blues has a fourth tool, the lorry\'s TIP: dump rubbish in the road and watch cars skid (FLY-TIPPING).',
      'Couriers double-park and dash parcels to doorsteps. Grab one on foot for some cash (PORCH PIRATE), if you don\'t mind being shouted at.',
    ],
  },
  {
    version: '0.71.0',
    date: '2026-12-10',
    title: 'Straight In',
    notes: [
      'Picking LOW KEY, NORTHRIDGE or THE CITY on the title, or PLAY on one of MY MAPS, now drops you straight into a run there instead of that map\'s title.',
      'MY MAPS is on the title from the very first play.',
      'OBSERVE says what you\'ll watch: the city, the island or the valley.',
    ],
  },
  {
    version: '0.70.1',
    date: '2026-12-10',
    title: 'Back on the Road',
    notes: [
      'Fixed the game failing to load on some Windows PCs ("Reloading graphics…" for good): the road and ground drawing is back to a size every graphics card takes.',
    ],
  },
  {
    version: '0.70.0',
    date: '2026-12-10',
    title: 'The Road to the Mountains',
    notes: [
      'Northridge is on the title: NORTHRIDGE, beside LOW KEY. Or drive there: Low Key\'s east causeway now runs into the mountain fog and comes out on Route 9, and the road back works too.',
      'The real models are in: firs, spruces and pines, rocks and logs, a junkyard, a sawmill, farms, a gas station, a church, a water tower, a campground, and cliffs at the mountains\' foot.',
      'Northridge has its own town: log-sided shops with porches and false fronts, a mountain welcome sign, pickups on the roads, trailhead boards, and locals with their own things to say.',
      'A starter set of things to do there: Mavis on the payphones with three jobs, frenzies, hidden packages, and two races, one of them on the gravel.',
    ],
  },
  {
    version: '0.69.0',
    date: '2026-12-10',
    title: 'Into the Woods',
    notes: [
      'A first look at Northridge, the third map: a forested mountain valley with a town on Route 9, homes and businesses out along gravel and dirt roads, and a ring of mountains all round. Not on the title yet: open it by adding ?world=northridge to the address.',
      'Gravel and dirt drive differently: less grip, kicked-up dust, ruts and a crunch under the tyres, and mud in the rain.',
      'Its trees, rocks and buildings are stand-ins for now; the real models, wildlife, its own people and jobs, and the road from Low Key are on the way.',
    ],
  },
  {
    version: '0.68.1',
    date: '2026-12-10',
    title: 'Open Road',
    notes: [
      'The bridge between Low Key and the City now just keeps going: no barrier at the end, and the road runs on well past the mist, so you never see it stop before the other side loads.',
      'No police roadblocks on that bridge.',
      'In the middle of a job, race or fare the mist turns you back towards land instead of a barrier stopping you.',
    ],
  },
  {
    version: '0.68.0',
    date: '2026-12-10',
    title: 'Over the Water',
    notes: [
      'Low Key and the City are joined: drive west off Low Key over its causeway, or east off the City over its new bridge, into the sea mist and come out on the other side. Your car, its paint and damage, your health, weapons, cash, time of day and weather all come with you.',
      'One wallet: cash, the shop\'s upgrades and CRED are now shared by every map. Your existing saves are combined the first time you load: their cash added up, any upgrade either bought, and the higher CRED.',
      'Each map keeps its own packages, jobs and 100%.',
      'The cops follow you over the bridge: the other side\'s police pick up the chase with one star fewer (one star stays one).',
      'You can\'t cross in the middle of a job, race or fare: finish it first.',
      'Low Key\'s islanders know the City bridge is open again. The east bridge is still out.',
      'Fixed: cars no longer park on causeways.',
    ],
  },
  {
    version: '0.67.1',
    date: '2026-12-10',
    title: 'Smoother',
    notes: [
      'Smoother frame rate on the iPhone, most of all on Low Key and in the City at night: the streets were being drawn twice over since 0.65.0, now once, with no change to how they look.',
      'A few fewer draw calls everywhere: things with nothing to show no longer cost a draw.',
      'Diagnostics → GPU BREAKDOWN now counts the streets and pavements as "ground and roads".',
    ],
  },
  {
    version: '0.67.0',
    date: '2026-12-10',
    title: 'Road Manners',
    notes: [
      'Drivers have their personalities back, on every map: speeders tailgate, run ambers and overtake on long roads; Sunday drivers dawdle and pull away late at a green; hotheads lean on the horn; phone drivers weave and miss the light changing.',
      'Queues at a green light now pull away one car after another instead of all at once.',
      'Blast a driver with the air horn and they honk back. Panicking drivers sound their horns again.',
    ],
  },
  {
    version: '0.66.2',
    date: '2026-12-10',
    title: 'Spring Clean',
    notes: [
      'Behind the scenes: the City\'s old street-grid code is gone, so every world, the City included, now runs on the same map engine. The game is a little smaller to download; nothing should look or play differently.',
      'Delivery riders now check the traffic light on their own street before deciding to hurry.',
    ],
  },
  {
    version: '0.66.1',
    date: '2026-12-10',
    title: 'Fountains',
    notes: [
      'Fixed: the City\'s plaza fountains stopped spraying and the park sprinklers vanished in 0.65.0. They\'re back, day and night.',
      'Fixed, also since 0.65.0: pigeons land in parks and plazas again, park lawns throw up dust, buskers play in the parks, ice cream vans stop by them, and basketball courts are back in the right parks.',
      'The map editor\'s PLACE menu can put a fountain in a plaza and lawn sprinklers anywhere.',
    ],
  },
  {
    version: '0.66.0',
    date: '2026-12-10',
    title: 'My Maps',
    notes: [
      'MY MAPS on the title screen lists the maps kept on this device: play, rename, export or delete them. IMPORT a map file someone shared (or drop it on the window on a computer); a broken file tells you what\'s wrong with it.',
      'Maps are made in the MAP EDITOR on a computer; on a phone you can import and play them.',
      'Taxi fares and the Chaos Run now count towards 100% on every map, Low Key and your own maps included. Each map keeps its own progress, and PROGRESS shows what counts on the map you\'re on.',
    ],
  },
  {
    version: '0.65.0',
    date: '2026-12-10',
    title: 'One City',
    notes: [
      'The City now runs on the same map engine as Low Key and the map editor. It should look and play as before, and your progress carries over.',
      'Taxi fares, the Chaos Run, road works, police stingers and fleeing suspects now work on Low Key and on maps you make, not just the City.',
      'The map editor now opens the City too, so you can edit it like any other map.',
    ],
  },
  {
    version: '0.64.0',
    date: '2026-12-09',
    title: 'Full Map',
    notes: [
      'MAP in the pause menu opens a full map of wherever you are: named areas, your position, the safehouse, payphones, jobs, races and your route. Drag or pinch to look around; tap the target to jump back to yourself.',
      'The pause menu\'s TEST button no longer sits on top of the PAUSED title.',
      'The map editor is quiet while you work: no more sound on every edit.',
      'The title screen\'s tour now plays one scene at a time, and a burst hydrant is set up out of sight before the camera arrives.',
    ],
  },
  {
    version: '0.63.1',
    date: '2026-12-09',
    title: 'Smooth Cuts',
    notes: [
      'Fixed: Low Key froze about a minute into play (and on the title screen) when a gang turf war tried to start on an island with no turf.',
      'The title screen\'s tour no longer shows scenes popping into view: each one is set up out of sight and already under way when the camera cuts to it.',
    ],
  },
  {
    version: '0.63.0',
    date: '2026-12-09',
    title: 'Map Maker',
    notes: [
      'A new map editor (desktop, TEST → MAP → MAP EDITOR on Low Key): lay roads with curves, junctions, lights and stop signs, one-way and main roads, and bridges; paint land, sand, water and named areas; place buildings, props, parking, payphones, races, frenzies, packages and the safehouse.',
      'Start a NEW MAP up to 2 × 2 km, as land or an island, and PLAY ON it straight away. Your maps are kept on this device; EXPORT and IMPORT them as files to share.',
      'CHECKS lists anything wrong with a map, like roads that cross with no junction or a payphone far from the road; click one to jump to it.',
    ],
  },
  {
    version: '0.62.0',
    date: '2026-12-09',
    title: 'Odd Jobs',
    notes: [
      'Low Key has things to do: a safehouse with the shop, four payphones, two street races (NORTH SHORE RUN and SEAGRAPE LOOP), four frenzies and ten hidden packages.',
      'A new caller, RICO, rings Low Key\'s payphones with three jobs: SHORE LEAVE, HOT WHEELS and NOISE COMPLAINT.',
      'The tow job on Low Key now has its own yard at the marina instead of pointing at the City\'s docks.',
      'Missions, races and the rest of the City\'s content are now map data, so new maps can bring their own. The City plays the same as before.',
    ],
  },
  {
    version: '0.61.0',
    date: '2026-12-09',
    title: 'Overpass',
    notes: [
      'Maps can now have bridges and overpasses: raised roads with ramps, solid sides and columns, traffic over and under them, and the water still under a bridge. Drive under one and a window opens in the deck so you can see your car. Low Key has none yet; they\'re ready for the map editor.',
    ],
  },
  {
    version: '0.60.0',
    date: '2026-12-09',
    title: 'Door Gunner',
    notes: [
      'At 5 stars the police helicopter opens fire: a red ring closes on you while the gunner takes aim, then bursts from the door. Keep moving fast; it hits a parked car or someone standing still far more often.',
      'Drive into a street lamp or a traffic-light pole fast enough and it comes down, and its light goes out. Hit it slowly and you just bump it. They stand back up a minute after you\'ve gone.',
      'Fixed: god mode stayed on after a reload, so you took no damage and the police couldn\'t arrest you. It now switches off whenever the game reloads.',
    ],
  },
  {
    version: '0.59.0',
    date: '2026-12-09',
    title: 'One Map Engine',
    notes: [
      'Maps can now have lakes and sandy shores, one-way streets, closed and pedestrian streets, stop signs and main roads that side streets give way to. None of Low Key\'s roads use the new kinds yet; they\'re ready for the map editor.',
      'Low Key\'s radar and teleport map now show the whole island; its far ends were cut off before. OBSERVE can fly over all of it too.',
      'Area names on the area card, the police scanner and OBSERVE now come from the map, so a new map can name its own neighbourhoods.',
    ],
  },
  {
    version: '0.58.0',
    date: '2026-12-09',
    title: 'Map Files',
    notes: [
      'Low Key now loads from a map file: the first step towards making your own maps and sharing them.',
      'The palms down the boulevard\'s middle are solid now, like every other tree, and the island\'s junk lands in slightly different places.',
    ],
  },
  {
    version: '0.57.1',
    date: '2026-12-09',
    title: 'Island Time',
    notes: [
      'Low Key no longer runs the City\'s story, payphones, safehouse, races, frenzies, packages, gang turf, exports, taxi fares or Chaos Run: they were placed for the City\'s streets and turned up in the sea. The island gets its own with the new map files.',
      'On Low Key, OBSERVE and the title\'s extras are open from the start (there\'s no getaway to get through first), and PROGRESS shows only what the island has.',
    ],
  },
  {
    version: '0.57.0',
    date: '2026-12-09',
    title: 'Search Area',
    notes: [
      'The police search an area round where they last saw you, shown on the radar. Inside it your stars won\'t drop, seen or not; get out of it and stay unseen and they start to fall.',
      'Patrol cars passing by join in when you\'re wanted, and a police chase that comes near you drops its suspect and comes after you.',
      'No hiding in the sea: you can shoot and be cuffed in the shallows, officers get out and come for you when their car can\'t get any closer, and they step round walls instead of running into them.',
      'Tow trucks come more often and take abandoned cars off the verges and lawns too, big vehicles included.',
      'More junk about: old tyres, mattresses, crates, sofas, fridges and scattered rubbish.',
      'The City\'s lawns are proper grass (mown stripes, clover, daisies), and trees and bushes on both maps have leafy crowns.',
    ],
  },
  {
    version: '0.56.0',
    date: '2026-12-09',
    title: 'Small Talk',
    notes: [
      'You don\'t ask everyone the same seven things any more: what you say changes with who you\'re talking to, the time of day and how they feel about you.',
      'Ask again and you follow up ("Who else?", "Have another $20"); when something\'s happened in town you can ask for the news; someone with a grudge gets an "Are we good?"',
      'The talk panel shows what you just said above their answer.',
    ],
  },
  {
    version: '0.55.0',
    date: '2026-12-09',
    title: 'Word Gets Around',
    notes: [
      'Low Key\'s buildings get a proper finish: hip and gable roofs in shingles or tin with ridge caps, solar panels, AC units and skylights on the flat roofs, a helipad on the hospital.',
      'Siding, trim and lattice on the houses, stucco on the shops and motel, and windows with frames, sills, shutters, blinds and curtains, lit warm (or TV blue) at night.',
      'People don\'t repeat themselves so much: what you\'ve heard lately stays fresh in their minds, and there are hundreds of new lines.',
      'Word gets around: people gossip about what just happened and where. The explosion on the Strip, the shark at Sunset Beach, that chase through Glass Heights.',
    ],
  },
  {
    version: '0.54.0',
    date: '2026-12-09',
    title: 'Lived In',
    notes: [
      'Both maps look lived in: shrubs, flowering bushes and clipped hedges in the City\'s parks, potted plants on the plazas and outside shops, bin bags and boxes by the dumpsters, junk on the waste lots.',
      'Low Key\'s yards have palmettos, agaves, pink flamingos, lawn chairs and bikes; kayaks and surfboards by the houses near the water; lobster traps round the boathouses; coolers under the beach umbrellas.',
      'Stop signs at the junctions without lights and street-name posts at the ones with, on both maps.',
      'Low Key homes get mailboxes by the driveway, and some yards garden gnomes, bird baths, a wishing well or a FOR SALE sign.',
      'Drive through the pots, bags, boxes, pallets, flamingos, coolers, chairs, bikes, signs and gnomes and they go flying.',
      'Fixed a pile of identical parked cars building up in front of a Low Key shop.',
    ],
  },
  {
    version: '0.53.0',
    date: '2026-12-09',
    title: 'Long Memories',
    notes: [
      'Shoot at someone and they remember it, even if you missed. Punches count too, and so does a bullet flying close by.',
      'Anyone you\'ve shot at, hit or threatened stays scared of you for a few minutes. They run again when you come near, won\'t stop to talk, and won\'t wave, help or ask you for a lift.',
    ],
  },
  {
    version: '0.52.0',
    date: '2026-12-09',
    title: 'Welcome to Low Key',
    notes: [
      'Start a run on Low Key and a sunset welcome sign greets you, with the island\'s population on it.',
      'Low Key is busier: more people, more traffic, anglers and beachgoers. Islanders dress for the beach, with visors, bucket hats, bandanas, sunglasses and loud shirts.',
      'Boats put in and out of the marina. Buoys bob on the swell, and the shark rears up with its jaws open.',
      'Races on the island finish over a chequered line, and RACE CRASHER comes to Low Key: join the pack and be first over the line to win the leader\'s car.',
      'Traffic changes lanes round slow cars and signals its turns, and walkers read the indicators. More crossings, ramps on the straights, food carts down THE STRIP and pigeons on the car parks.',
      'Visit patients at the hospital\'s doors, on both maps. People just out of hospital come out by its doors and say so.',
      'Tow trucks winch parked cars out of car parks and driveways. Pick talk choices with a gamepad.',
    ],
  },
  {
    version: '0.51.0',
    date: '2026-12-09',
    title: 'Ride Along',
    notes: [
      'People who like you sometimes wave your car down for a lift home. Stop beside them, follow the radar to their door and they\'ll tip you. Get chased or crash about and they jump out.',
      'Wanted? People who don\'t like you shout for the police when they\'re nearby, so they know where you are. Your friends point the police the wrong way instead.',
    ],
  },
  {
    version: '0.50.0',
    date: '2026-12-09',
    title: 'Good Neighbours',
    notes: [
      'People who like you wave as you go by, and cheer when you land a stunt near them. People who don\'t tut.',
      'Your biggest fans sometimes walk up and press a few dollars into your hand.',
      'Leave your car parked near someone who\'s gone off you and they may phone for a tow truck. Get back in before it arrives.',
      'Put someone in hospital and they may come looking for you once they\'re out, with their family close behind.',
    ],
  },
  {
    version: '0.49.0',
    date: '2026-12-09',
    title: 'Blues and Twos',
    notes: [
      'The city\'s police station and hospital are proper buildings now, like Low Key\'s: white walls with a blue or red band, a lit sign over the doors, and a forecourt where the cruisers and ambulances park. Look for the red cross on the hospital roof.',
      'Ambulances come out of the hospital for anyone knocked down nearby, and drive back in with them, on both maps.',
      'The city\'s people have been re-registered: what they remembered about you starts fresh.',
    ],
  },
  {
    version: '0.48.0',
    date: '2026-12-09',
    title: 'Hands Off',
    notes: [
      'Hit someone\'s car and stop, and they may catch you up, get out and drag you from your seat. Then they square up, shout, or drive off in your car. Floor it while they run for the door and you\'re away.',
      'People with a grudge do the same: sit still in traffic near someone who hates you and they may storm over.',
      'Your fans help you up when you\'re knocked down, tell you when the police are coming (a blip on the radar), and see nothing when you start trouble.',
      'Your enemies phone the police when they see you, and kick your car in if you leave it parked near them.',
      'Knock someone down and their family or workmates may wade in.',
      'Pickpockets: a stranger brushes past and runs off with some of your cash. Floor them before they get away to get it back.',
    ],
  },
  {
    version: '0.47.0',
    date: '2026-12-09',
    title: 'The People of the City',
    notes: [
      'Everyone on the city\'s pavements is someone now: about 3,000 people, each with a name, a flat, a job and their own hours. Bakers are up before dawn, the bars on Neon Mile fill at night, and Glass Heights empties after the office crowd goes home.',
      'Hotel guests wander about with their maps, the shops and cafés have names and staff, and the police station, fire station and hospital have their own crews.',
      'City folk talk: hellos and grumbles about the Quiet Streets Act, the rain and the roadworks, and shouts when you speed past, nearly run them over or start trouble.',
      'Walk up to anyone in the city and press TALK: ask how they are, what\'s good round here, who they know, or what they do. Tip them, or demand their cash.',
      'City folk remember you too: who you helped, robbed or put in hospital, and word gets round their family and workmates. Saved separately from Low Key.',
      'People nearby no longer all say the same line in a row.',
    ],
  },
  {
    version: '0.46.0',
    date: '2026-12-09',
    title: 'The People of Low Key',
    notes: [
      'Everyone on Low Key is someone: 438 islanders, each with a name, a home, a job and shifts, a temper and their own look. Tourists dress louder, shop staff wear their shop\'s colours, and the same people are out at the same times every game.',
      'Islanders talk: hellos and small talk when you stop by, and shouts when you speed past, nearly run them over, bump into them, start shooting or steal a car.',
      'Walk up to someone and press TALK: ask how they\'re doing, what\'s good on the island, who they know (their real neighbours, coworkers and family), or what they do. Tip them $20, or demand their cash and see if they pay, fight or run.',
      'Low Key has a hospital. Ambulances take the knocked-out there, and islanders stay in for a while before they\'re back on the street. Two ambulances wait in its car park.',
      'Islanders remember you: who you helped, who you robbed, who you put in hospital. Word spreads to their family and coworkers, they greet you (or don\'t) accordingly, and grudges fade over a few days. It\'s saved.',
    ],
  },
  {
    version: '0.45.1',
    date: '2026-12-09',
    title: 'Fixes',
    notes: [
      'Fixed: on Low Key the grass flickered through the roads, and your marker ring still vanished in junctions, on the iPhone.',
      'Cars that drive out onto a causeway turn round at the barrier and come back, instead of nosing into it (a fire truck rammed it).',
      'Fire trucks drive back to the fire station when they\'re done, and wait outside until you look away.',
    ],
  },
  {
    version: '0.45.0',
    date: '2026-12-08',
    title: 'Low Key comes alive',
    notes: [
      'Low Key\'s streets come alive: chats, arguments, joggers, buskers, food carts, shoplifters, muggers, kebab nights, congas, stray dogs, jaywalkers and people sheltering in shop doorways from the rain.',
      'On its roads too: breakdowns, accidents, road rage, tow trucks, delivery vans, a cash van, the ice cream van, film shoots, funerals, street races, turf wars and buses running between new bus shelters.',
      'People wait at the kerb and cross on zebra crossings at Low Key\'s junctions, on their green or in a gap, and drivers stop for them.',
      'The seaside: people fishing off the piers, beachgoers by the umbrellas wading into the shallows, and boats cruising offshore with their lights on at night.',
      'People stand up on the pier decks and wade into the sea, instead of walking at ground level.',
      'Fixed: on Low Key your marker ring, tyre marks and shadows disappeared on junctions and roads.',
    ],
  },
  {
    version: '0.44.0',
    date: '2026-12-08',
    title: 'Street Detail',
    notes: [
      'Rooftops are busier: stair housings and hatches, ducts snaking from the air-con, vent stacks and fans, pipe runs, skylights that glow at night, paver paths and safety rails on the tall downtown roofs.',
      'Roads get lane arrows and painted words before the junctions (STOP, SLOW, BUS, ONLY, XING), oil streaks, patched trenches and tar-sealed cracks.',
      'Shop awnings show what the shop is (cafés, pawn shops, laundromats, record stores, sushi bars…), some in stripes.',
      'People on the street vary: crops, afros, buns and long hair, beanies, ball caps and sun hats, backpacks and shoulder bags, striped tops, open jackets and hi-vis vests.',
      'Cars show their age, from a little road grime to rusting beaters, and pick up scrapes and dents as they take damage.',
    ],
  },
  {
    version: '0.43.0',
    date: '2026-12-08',
    title: 'Stations',
    notes: [
      'A fire station in The City and on Low Key: fire trucks pull out of it with the siren going, and its engines wait in the bays.',
      'The police drive out of the police station now, with cruisers parked out front. Stay near it and they\'re on you fast; get far away and they take longer.',
      'Low Key gets its police station, and its fires get fire trucks.',
      'Fire trucks on Low Key take the right street to the fire instead of driving past it.',
      'Umbrellas, awnings and other props cast their full shadow, not just a pole.',
      'Rain clouds dim the sun and soften the shadows.',
    ],
  },
  {
    version: '0.42.0',
    date: '2026-12-08',
    title: 'Coachwork II',
    notes: [
      'Every car is rebuilt like the sedan: real bonnets, boots, wheel arches and bumpers, pillars, mirrors and silver rims. The compact is a hatchback, the sports car a low wedge with a wing, the muscle car has a scoop and racing stripes, the van is a proper panel van and the pickup has an open bed.',
      'Painted-on detail everywhere: door lines and handles, grilles, plates, wipers and sunroofs.',
      'Liveries: black-and-white police cruisers with a unit number on the roof, a police SUV with a blue band, a checkered taxi, and lettering on the ambulance, fire engine, SWAT truck, tow truck, ice cream van, bus and garbage truck.',
      'Trucks get raked windscreens, mirrors, rims and dark wheel wells.',
      'Sloping glass no longer flares white from above.',
    ],
  },
  {
    version: '0.41.0',
    date: '2026-12-08',
    title: 'Seaside',
    notes: [
      'Hear the sea on Low Key: surf rolling in louder as you near the shore, and gulls crying overhead.',
      'Seagulls wheel round the island\'s piers by day.',
      'The bridges off the island end at a line of barriers with flashing lamps.',
      'The buoys along the causeways float with a ring on the water, so they don\'t look like stray cones.',
    ],
  },
  {
    version: '0.40.1',
    date: '2026-12-08',
    title: 'Dry Feet',
    notes: [
      'You walk on top of Low Key\'s piers now, not through them.',
      'Boats are solid: you swim or drive round them.',
      'Swimming sounds like swimming, not footsteps.',
      'Pigeons land on the island\'s sidewalks, not out on the open water.',
    ],
  },
  {
    version: '0.40.0',
    date: '2026-12-08',
    title: 'Coachwork',
    notes: [
      'The sedan is rebuilt with real shape: sloped bonnet and boot, wheel arches, bumpers, rounded shoulders, pillars, mirrors and silver rims.',
      'It wears painted-on detail too: door seams and handles, a grille, number plates, wipers and a sunroof.',
    ],
  },
  {
    version: '0.39.1',
    date: '2026-12-08',
    title: 'Paddling',
    notes: ['Cars drive through Low Key\'s shallows now, and only go under where the water gets deep.'],
  },
  {
    version: '0.39.0',
    date: '2026-12-08',
    title: 'Surf\'s Up',
    notes: [
      'Waves run up Low Key\'s beach and slide back, leaving foam and wet sand; breakers roll in over the shallows.',
      'Clearer water: sand ripples, seagrass and light dancing on the bottom, and the sun sparkling on the sea.',
      'Real boats in the marina and at the piers, buoys along the causeways, and a proper lighthouse.',
      'Umbrellas, sun loungers and lifeguard towers on the beach; flame trees in the yards and down the boulevard.',
      'Traffic lights hang over the island\'s junctions; lamps on the piers; pennants over the used-car lot.',
      'The shark has a body now, and its tail swishes as it closes in.',
    ],
  },
  {
    version: '0.38.0',
    date: '2026-12-08',
    title: 'Island Life',
    notes: [
      'People walk the sidewalks of Low Key and cross at the junctions.',
      'Weapon crates round the island, with a pistol, grenades and armour by where you start.',
      'Stunt ramps and kickers on the island\'s straight roads, and one on the end of a pier that launches you into the sea.',
      'A respray shop on the boulevard, west of where you start: drive in to lose the police.',
      'Power lines strung down the island\'s streets.',
    ],
  },
  {
    version: '0.37.0',
    date: '2026-12-08',
    title: 'Low Key',
    notes: [
      'A second map: Low Key, an island town on winding roads, with palms, piers, a marina, a lighthouse and a beach. Pick LOW KEY on the title screen (THE CITY takes you back); each keeps its own save.',
      'Traffic follows the curves and stops at the island\'s traffic lights, and pulls over for sirens. The police chase you along the roads and set up roadblocks ahead of you.',
      'Drive into the sea and your car sinks: swim back to shore. Swim too far out and a shark comes for you.',
      'Settings → View: Top-down, or Angled to see the sides of buildings, cars and people (buildings between you and the camera are cut away).',
    ],
  },
  {
    version: '0.36.2',
    date: '2026-12-08',
    title: 'See-Through (try-out)',
    notes: [
      'In the try-out tilted view (?view=tilt), buildings, rooftops and trees between the camera and you are cut away round you, so a tall block never hides you or the street you\'re on. The normal view is unchanged.',
    ],
  },
  {
    version: '0.36.1',
    date: '2026-12-08',
    title: 'Tilted View (try-out)',
    notes: [
      'A try-out camera that looks at the city from an angle, so you see the sides of buildings, cars and people. Add ?view=tilt to the address to try it (50°), or ?view=tilt&pitch=45 for another angle (0–75°). The normal view is unchanged.',
    ],
  },
  {
    version: '0.36.0',
    date: '2026-12-07',
    title: 'Walk Signal',
    notes: [
      'People wait at the kerb to cross at corners: for their green at traffic lights, for a gap in traffic everywhere else. A crowd at the corner steps off one after another, not all at once.',
      'Drivers wait for people in the road instead of eventually ploughing on through them, and give anyone crossing a wider berth.',
      'Queues pull away from a green in a ripple: every driver takes their own moment to react, not just the Sunday drivers.',
      'The bolder pedestrians lose patience at a red and cross anyway when it looks clear. People also stop now and then to look in a shop window.',
    ],
  },
  {
    version: '0.35.0',
    date: '2026-12-07',
    title: 'Busy Streets',
    notes: [
      'Drivers have personalities. Speeders overtake and run ambers, Sunday drivers dawdle and pull off late, hotheads tailgate and lean on the horn (and are the likeliest to come after you if you hit them), and some are on their phones: late off the line, wandering in the lane, now and then into the back of someone. Turn on the playtest labels (Shift+L) to see who\'s who.',
      'Road rage that isn\'t yours: a hothead rides someone\'s bumper, then they stop and have it out, come to blows, or one chases the other off. Cars break down too, steaming in the lane while the driver waves traffic round and waits for the tow.',
      'The pavements are busier. People stop to chat, argue (and sometimes fight), jog, walk their dogs and walk into lampposts looking at their phones. Jaywalkers cross mid-block and slap the bonnet of anyone who brakes late. Bump someone and they shove back, and people stop to photograph a flash car parked at the kerb.',
      'New things to get stuck into: a shoplifter legging it from a guard (trip them and hand the goods back for $40), a dog off its lead (catch it and walk it home for $25), and at lunch and dinner the delivery riders. Knock one off for DINNER\'S RUINED, or take their moped and deliver the order yourself for a tip.',
      'PITs spin cars less easily: an off-centre shunt, a car stood at the lights or a light lean on a back corner no longer sends it round. Steer properly into the rear quarter and it still spins.',
    ],
  },
  {
    version: '0.34.0',
    date: '2026-12-06',
    title: 'Tail Out',
    notes: [
      'PIT manoeuvres work: nudge the back corner of a moving car sideways and its rear tyres let go, so it spins round instead of just sliding over. Spin one out properly for PIT MANOEUVRE (250, and 250 more for a police car).',
      'From 3 stars the police PIT you too, and now it lands: get tapped on a back corner and your car slews round for a second or so before the tyres bite again. Keep your rear quarters away from them.',
      'Car-on-car hits off a car\'s middle now turn it, so T-bones and side-swipes push cars round as well as along.',
    ],
  },
  {
    version: '0.33.0',
    date: '2026-11-10',
    title: 'Kerb Removal Order',
    notes: [
      'KEEP IT LOUD, chapter 2: six new story jobs once QUIETEST CITY is done. Lull blames the goat on "the Curbside" and orders the kerbs dug up. Wreck her diggers, steal back a kebab spit before it goes cold, keep her wardens off Lionel\'s comeback gig, give her consultant a lift, wire up the Mayor\'s own street, and see her out of town. It ends on STORY COMPLETE.',
      'New faces: Manny of the kebab shop, and Todd, Lull\'s consultant, who talks the whole way to the ring road. His lines come up where the police scanner\'s do, and the scanner waits for him.',
      'QUIETEST CITY now closes chapter 1. The story\'s share of completion is spread over all twelve jobs, so a finished chapter 1 counts for half of it.',
    ],
  },
  {
    version: '0.32.3',
    date: '2026-11-06',
    title: 'Travelling light',
    notes: [
      'The game starts with less code to read: the map editor, the TEST menu, the LOOK panel and this version history now load the first time they\'re opened (they still work offline).',
    ],
  },
  {
    version: '0.32.2',
    date: '2026-11-06',
    title: 'Back on your feet',
    notes: [
      'Thrown off a motorbike or scooter, you no longer get up tilted, lying flat or facing the wrong way: the bike\'s lean and tilt stayed on your body after the fall.',
    ],
  },
  {
    version: '0.32.1',
    date: '2026-11-05',
    title: 'Which way up',
    notes: [
      'Bug reports now say what the player\'s body is doing on foot (knocked down or up, the animation playing, which way up it stands), to track down a player seen lying flat while aiming.',
    ],
  },
  {
    version: '0.32.0',
    date: '2026-11-04',
    title: 'Power cut',
    notes: [
      'Diagnostics: LOW POWER TESTS, three switches for hunting down what slows the game in Low Power Mode: one simulation step a frame (slow motion below 60 fps), half the street crowd, half the traffic. They stay on until switched off.',
    ],
  },
  {
    version: '0.31.1',
    date: '2026-11-04',
    title: 'Mind the bollards',
    notes: [
      'Map editor: after VIEW IN 3D, a car that had already planned to turn into a street you\'d just made pedestrian (or removed) now picks another way, instead of driving down it.',
    ],
  },
  {
    version: '0.31.0',
    date: '2026-11-04',
    title: 'Under the bonnet',
    notes: [
      'Diagnostics: GPU BREAKDOWN. Pause on a busy moment and press RUN: for about 15 seconds the paused scene is redrawn with one part left out at a time (shadows, buildings, glows, people, smoke…), and the report shows what each one costs the phone\'s graphics chip.',
    ],
  },
  {
    version: '0.30.1',
    date: '2026-11-04',
    title: 'Sun through the leaves',
    notes: [
      'Tree shadows: dappled light is now round flecks of sun inside the shadow, which keeps its shape. Before, the shadow broke up into blobs and at the slider\'s top end almost vanished.',
      'Low Power Mode on iPhone: the automatic graphics setting no longer drops to low (losing the shadows) when that doesn\'t make the game any smoother. A drop now has to prove it helps over several seconds, and is checked again after it\'s kept.',
      'Perf overlay and Diagnostics: a "tail" figure, the browser\'s own time after each frame, so a report shows where slow frames go.',
    ],
  },
  {
    version: '0.30.0',
    date: '2026-11-04',
    title: 'Open files',
    notes: [
      'Map editor: IMPORT loads a city.json (or drop the file onto the editor). It replaces your local edits as one step, so UNDO brings them back; anything in the file the game can\'t read is listed and skipped.',
    ],
  },
  {
    version: '0.29.0',
    date: '2026-11-04',
    title: 'Street plans',
    notes: [
      'Map editor: a street can be paved over as a pedestrian street (bollards at each end, benches and planters down the middle, people strolling on it, no traffic) or removed outright, merging the blocks either side into one bigger block. A merged block\'s panel lists the roads removed inside it, each with PUT BACK.',
      'Add payphones and choose which phone each story job rings from; any payphone, the original four too, can be removed once no job rings from it.',
      'Make your own frenzies: pick the goal, the target, the time limit and a gift weapon. They count toward 100%.',
      'Story jobs\' spots, drive routes and race steps can be moved; so can the docks yard, the Pay \'n\' Spray bays, the police station and the hospital, and pickups can be moved, removed or added.',
      'The editor shows shop doors and road works up close, and lists which street scenes a block or road can host.',
      'VIEW IN 3D now rebuilds everything, jobs, frenzies, gangs, buses and all, so you can carry on playing on your edits with no reload.',
    ],
  },
  {
    version: '0.28.0',
    date: '2026-11-03',
    title: 'Map makers',
    notes: [
      'Map editor: PLACE now adds new stunt ramps, kickers, gang hangouts and hidden packages, not just street props.',
      'Hidden packages stay put: they no longer shift when a block is edited, and the editor can move, remove or add them (the map wants 40).',
      'A block can be cleared to an empty lot (waste ground with dumped junk), or given another district\'s building style while keeping its own district.',
      'VIEW IN 3D rebuilds the city in place, with no reload, and drops you into observe mode over your edit. PLAY ON EDITS restarts the game on them.',
      'Click again on a spot in the editor to step through everything stacked there.',
    ],
  },
  {
    version: '0.27.0',
    date: '2026-11-03',
    title: 'Look book',
    notes: [
      'TEST → LOOK: a slim panel down the edge of the screen with about fifty sliders over the look (sky and light by time of day, the colour grade, neon and night, the daytime effects), applied live while you play and kept on this device.',
      'Each slider shows how far it is from the shipped look, with a reset per slider and RESET ALL; the clock can be held at any hour while you tune.',
      'EXPORT downloads look.json, to hand over and ship as the game\'s look.',
      'The panel folds to a tab on the edge, and moves to the other side of the screen.',
    ],
  },
  {
    version: '0.26.0',
    date: '2026-11-03',
    title: 'Day out',
    notes: [
      'Trees sway in the wind, harder when it rains, with sunlight dappling through their leaves onto the grass.',
      'Plaza fountains spray, lit cyan at night, with a faint rainbow in the spray on sunny days.',
      'Sprinklers sweep the lawns of the parks, most in the suburbs and the old town.',
      'Morning mist drifts through the old town and the suburbs at dawn and burns off as the sun climbs.',
      'Billboards: most of downtown\'s roof signs show painted adverts by day and switch to neon at night.',
      'Seagulls wheel over the docks\' shore, their shadows sweeping the quay.',
      'The street art is toned down: fewer, more faded painted crossings, roof murals, logos and bay numbers, and fewer basketball courts.',
    ],
  },
  {
    version: '0.25.0',
    date: '2026-11-03',
    title: 'Sunny side',
    notes: [
      'Cloud shadows drift across the city on sunny days.',
      'Rooftop pools: turquoise water with sunlight rippling on it, and underwater lights at night.',
      'The sun glints off cars as they turn, off metal roofs and skylights, and off the pools.',
      'Each part of town paints its crossings its own way: rainbow in the arts quarter, white and cyan downtown, hazard stripes at the docks, brick red in the old town, pastel blue in the suburbs.',
      'Seen from above: murals on arts-quarter roofs, company logos on downtown\'s, giant bay numbers on the docks\' sheds, and basketball courts in the parks.',
      'Now and then a plane or a blimp passes over, its shadow sweeping across the streets.',
    ],
  },
  {
    version: '0.24.0',
    date: '2026-11-03',
    title: 'After hours',
    notes: [
      'The city goes to bed: windows go dark one by one as the night wears on, TVs flicker blue in some, and flats in the arts quarter glow pink and cyan.',
      'Better rain: drops ripple across the puddles, cars throw spray off their tyres, and wet cars gleam.',
      'Fireworks over downtown at midnight, their colours lighting up the streets below.',
      'Explosions send a bright shockwave racing across the ground and flash the walls around them.',
      'When you\'re wanted, red and blue light pulses at the edges of the screen, faster with every star.',
      'WASTED and BUSTED now glow in the title screen\'s neon, with a VHS glitch.',
    ],
  },
  {
    version: '0.23.0',
    date: '2026-11-03',
    title: 'Neon nights',
    notes: [
      'Neon and traffic lights now shine in the wet road at night: every shopfront tube, rooftop sign and signal streaks across the asphalt in its own colour, more so in the rain.',
      'Police light bars wash the buildings and the street around them red and blue.',
      'String lights hang across the arts quarter\'s streets: rows of warm and coloured bulbs over the traffic.',
      'Rooftop neon signs come alive: some cycle through colours, some run chase lights, some light up along their length and go out again.',
      'Searchlights sweep the night sky from downtown\'s tallest roofs.',
      'Steam drifts up from vents in the road at night, lit pink, cyan or warm by the lights around it.',
    ],
  },
  {
    version: '0.22.1',
    date: '2026-11-03',
    title: 'Fixes',
    notes: ['The street lamps\' reflections on the road at night no longer break up into cut-off wedges in the middle of junctions.'],
  },
  {
    version: '0.22.0',
    date: '2026-11-03',
    title: 'Neon city',
    notes: [
      'The city now looks like the title screen: a new colour grade with violet shadows and warm pink highlights, a pink-and-magenta sunset into a violet dusk, and nights under a cyan moon.',
      'Neon on the rooftops: glowing tubes along the roof edges and down the corners of buildings, and lit signs leaning over the roofs, most of all in the arts quarter and downtown. A few of them flicker.',
      'Wet-look streets at night: the roads take on a damp sheen, street lamps streak across the asphalt, and tail lights smear red behind the traffic.',
      'Sports cars come with neon underglow in pink, cyan, violet or green, and now and then other cars do too. Fast cars leave light trails at night.',
      'Headlights no longer throw extra beams out to the sides: each beam now starts at the car\'s own lamps.',
      'The HUD matches the logo: a neon rim on the radar, a hot-pink health bar and a cyan car-health ring.',
      'New in Settings → Extras: Neon filter, the title screen\'s tint and scanlines over the game (off by default).',
      'Downtown picks up some Art Deco pastels: aqua, periwinkle and lilac.',
    ],
  },
  {
    version: '0.21.2',
    date: '2026-11-03',
    title: 'Sticky charge models',
    notes: [
      'The sticky charge has a proper model, in your hand and stuck to a car: a taped brick with a red detonator box and a stubby aerial. The blinking light now sits on the detonator.',
      'Car panels thrown out of explosions have a folded edge, so they read as bits of car rather than flat chips (and show up better at night).',
      'Deacon Pike\'s long coat now moves with his legs, so it no longer hangs through the seat when he rides a bike.',
    ],
  },
  {
    version: '0.21.1',
    date: '2026-11-03',
    title: 'Fixes',
    notes: [
      'Driving fast north or south, the camera no longer pushes your car up under the job card and the stars, or down under the scanner\'s subtitle: it keeps you in the clear middle of the screen and climbs a little to show the road ahead.',
      'The white van (the one parked by the safehouse) no longer looks like it is going backwards: its bonnet is now at the front.',
      'The wanted stars should no longer leave a stray star beside or between them on iPhone.',
    ],
  },
  {
    version: '0.21.0',
    date: '2026-11-03',
    title: 'Map editor',
    notes: [
      'A map editor, for testing on a desktop (TEST → MAP → MAP EDITOR, with Test tools on): the whole city from above. Change a block (buildings, park, plaza or car park, its district, its layout and how tall it builds), close a road or make it one-way, move the safehouse, payphones, frenzy tokens, gang hangouts and ramps, and place or remove street furniture. Select a road, block or crossing to see everything that relies on it, races and story jobs included; anything an edit breaks shows in red. VIEW IN 3D plays your edits; EXPORT writes the map file that ships.',
      'Closed roads in a shipped map get barriers at both ends, and traffic, the police, buses and story drivers keep off them (and keep to one-way streets).',
      'The street furniture, bus stops, food carts and shopfronts have been laid out afresh (same streets, a new arrangement), so editing one block never moves anything in another. The opening scene now plays at a bus shelter closer to the safehouse.',
    ],
  },
  {
    version: '0.20.0',
    date: '2026-11-02',
    title: 'Sticky charge',
    notes: [
      'New weapon, the STICKY CHARGE: throw it and it sticks to the first car it hits, then rides along wherever that car goes. Set it off when you choose with BOOM (on touch; the button shows while a charge is out), G on the keyboard or D-pad down on a controller, on foot or from your own car. Every charge you have out goes at once; three at most. A throw that misses lies on the road and still goes off.',
      'Lionel hands you two in RIBBON CUTTING. Pass that job and STICKY CHARGES are on the safehouse shelf: two for $700.',
      'New stamp, PARTING GIFT: set off a charge on a car someone else is driving while you are 30 m away or more, or on the cash van or the Mayor\'s limo from anywhere.',
    ],
  },
  {
    version: '0.19.1',
    date: '2026-11-02',
    title: 'New weapon models',
    notes: [
      'The air horn, taser, stinger and smoke grenade now show in your hand, and each has its own crate in the street with the weapon on the lid.',
    ],
  },
  {
    version: '0.19.0',
    date: '2026-11-02',
    title: 'Room to grow',
    notes: [
      'Groundwork for a bigger city. Nothing moves in the city you know: a test build can now add a ring of new streets round it (add ?city=24 or ?city=32 to the address), with its own save so your real one is untouched. The new streets are blank for now; their districts and things to do come next.',
      'Smoke costs less to draw: the buildings that hide it are only drawn near the camera.',
    ],
  },
  {
    version: '0.18.0',
    date: '2026-11-02',
    title: 'Taser, stinger and smoke',
    notes: [
      'New weapon, the TASER: two darts that drop one person for a few seconds without hurting them. Stop a mugger or a fleeing suspect and it is HAVE-A-GO HERO; a tased runner gives up, and when the police cuff them it is your CITIZEN\'S ARREST. Tasing a police officer is still a crime. Look for electric-blue-ringed crates.',
      'New weapon, the STINGER: a spike strip you throw across the road on foot or drop out of the back of your car. Anything that drives over it bursts its tyres, slews and limps on its rims, police included, so it shakes a chase without a shot (SPIKED). Look for steel-ringed crates.',
      'New weapon, the SMOKE GRENADE: a thick cloud for about ten seconds that the police cannot see into, out of or through, and nor can the helicopter\'s spotlight. Police cars that drive into it get lost: some crawl to a stop, some stop dead with their hazards on, some take a wrong turn. Officers cough, people walk out of it and traffic brakes hard. Look for pale-grey-ringed crates.',
      'The shop sells all four new-wave weapons: the AIR HORN, TASER, STINGERS and SMOKE GRENADES.',
    ],
  },
  {
    version: '0.17.0',
    date: '2026-11-02',
    title: 'Air horn',
    notes: [
      'New weapon, the AIR HORN: a deafening blast that makes people cover their ears and scatter, startles drivers into braking and swerving, and sets off car alarms (DOMINO pays). It is a nuisance, not assault: a whole canister never earns a star. Look for pink-ringed crates in the street.',
      'Observe mode\'s START SOMETHING list now scrolls on phones, so every scene can be reached.',
    ],
  },
  {
    version: '0.16.0',
    date: '2026-11-02',
    title: 'Race crasher',
    notes: [
      'Gatecrash a street race: pull onto its route going its way and you are in. Win and the leader\'s car is yours (RACE CRASHER).',
      'Drive off in the ice cream van while people are queueing and the queue comes after you on foot (VAN NICKED).',
      'Your best moment: the best stamp of each life is photographed as it lands and shown on WASTED and BUSTED with its name, place and time. SHARE sends the picture.',
      'A cleaner start for new players: the title shows PLAY and SETTINGS, and OBSERVE, CHARACTER and HOW TO PLAY appear after the opening. PROGRESS lists what is still to come and when it opens.',
      'Fixed thin black lines that flickered across the road at the end of headlight beams.',
    ],
  },
  {
    version: '0.15.0',
    date: '2026-11-02',
    title: 'Wrong stop',
    notes: [
      "A new game now opens in the street: you're waiting at a bus stop when a police chase's getaway car crashes at the kerb in front of you. Get in and lose the heat. It plays once; Settings → REPLAY OPENING plays it again. Chaos Run, frenzies, races, exports and taxi fares open up after the second story job.",
      'KEEP IT LOUD chapter 1 is complete: take Doreen\'s van back off a tow truck without a scratch, wreck the Mayor\'s limo at a ribbon cutting, and cause chaos round the judges\' coach for the finale.',
      'Borrowed Blues: steal a fire truck and hose people flat or put out fires, an ice cream van and play the chime to pull a queue, or a tow truck and winch wrecks to the docks yard for cash. After dark Vex rings with tow contracts.',
      'OBSERVE, on the title and the pause menu: a free camera over the living city with no player and no HUD. Pan, zoom and rotate, follow any car or person, jump to the next incident, start any street scene, and change the time and the weather.',
      "Your mess becomes the city's problem: crash into someone and they get out to argue, then a patrol takes a statement and a tow truck clears up. Gunfire sets off car alarms and someone calls it in. Each link in the chain you started pays a DOMINO bonus.",
      'A police scanner calls out what is happening round the city and marks it on the radar, and names your car and district when you are wanted. It can be turned off in Settings.',
      'On phones, long stamp names no longer cover the NOS button in a Chaos Run.',
    ],
  },
  {
    version: '0.14.0',
    date: '2026-11-02',
    title: "The city doesn't stop for you",
    notes: [
      "Being wanted no longer clears the streets: street races, fights, muggings, turf wars, accidents and police chases keep happening while the cops are after you, a little less often the more stars you have. Some turn up on the road ahead, so your chase runs straight through them.",
      "Join in a police chase: steal the getaway car and its cops are yours (TAKE THE HEAT, 2 stars). Ram the getaway to a stop by a patrol for a CITIZEN'S ARREST and a reward with no heat. Flooring a fleeing suspect or a mugger is a HAVE-A-GO HERO, not an assault.",
      'Big stamps name your best mayhem (BARBECUE SEASON, BANK HOLIDAY and more), and people nearby get their phones out to film it.',
      'Six new things happen in the city: a cash-in-transit van on its rounds, kebab-shop chucking-out time, a funeral procession, burst hydrants, hen and stag congas, and a film shoot in Glass Heights. Each one can be joined in or wrecked.',
      "A new main story begins, KEEP IT LOUD: Mayor Lull wants the quietest city in the country, and the street's traders want you to keep it loud. Jobs 2 and 3 are in; the opening and the rest come next.",
      "The Graveyard Shift's thirteen jobs are now the Night Shift side story: they ring after dark from the docks phone. Progress is kept, but the PROGRESS page counts story completion from the new main story, so it starts at 0% again.",
      'Chaos Run gets the living city too.',
    ],
  },
  {
    version: '0.13.1',
    date: '2026-11-02',
    title: 'No more black screen on High',
    notes: [
      'On the High graphics setting, part of the screen could turn black and stay black, mostly with cars driving in view. The glow effect could pick up one bad pixel and smear it across the screen; it now ignores bad pixels and caps extreme brightness.',
    ],
  },
  {
    version: '0.13.0',
    date: '2026-11-02',
    title: 'Real street furniture',
    notes: [
      'Road works, food carts, bus shelters and the rest of the new kerbside furniture are proper models now instead of boxes: barrels and barriers with blinking lamps, a mini digger, skips, a hot-dog cart under its umbrella, a coffee cart, fruit stands, bike racks, café tables and more.',
      "Café umbrellas are red and cream instead of plain white.",
    ],
  },
  {
    version: '0.12.2',
    date: '2026-11-02',
    title: 'Better performance reports',
    notes: [
      'Coming back to the game after switching apps no longer shows up as a slow moment in the performance log.',
      'The performance log looks closer at the first 30 seconds after the game starts, and notes when each model finishes loading.',
      'The game no longer lowers its graphics settings while models are still loading.',
    ],
  },
  {
    version: '0.12.1',
    date: '2026-11-02',
    title: 'Lighter smoke',
    notes: [
      'Big explosions and fires keep their frame rate better on phones: thick smoke is drawn at half resolution, with the same look.',
    ],
  },
  {
    version: '0.12.0',
    date: '2026-11-02',
    title: 'Smoother city, livelier title',
    notes: [
      'The title camera keeps the action in the open space right of the menu.',
      'After a while the title screen cuts to something happening in the city (a police chase, a street race, a fire, a turf war, the ice cream van...) and follows it, with a caption.',
      'Street props draw only their own shapes: 3–9× fewer triangles per frame, same look.',
      'Small props and rubble are lit by just the street lamps that reach them at night.',
      'People, traffic and dogs far off screen think less often; anything near you or in a fight stays at full speed.',
      'TEST → Scenes: dogs chase a runner.',
    ],
  },
  {
    version: '0.11.0',
    date: '2026-11-01',
    title: 'Version numbers, bug reports and smoother mayhem',
    notes: [
      'The version shows on the title screen.',
      'Settings → Version history lists every release.',
      'REPORT BUG (the bug on the pause card, with test tools or the perf overlay on): a screenshot, where you are and what just happened, shared from your phone with a note.',
      'The performance log notes what was on screen (particles, fires, glows, people, cars, scenes) and catches every slow stretch.',
      'Heavy mayhem keeps its frame rate better on phones: smoke thins sooner when the screen fills, and many fires share their flames.',
      'Settings → Test tools adds TEST to the pause menu for playtesting: god mode, weapons, wanted level, spawn any vehicle, time of day, rain, slow motion, teleport from the city map, start any street scene, and save tools (CRED, cash, story jobs, tutorial, reset, export and import). God mode moved there; any of it marks the life (no CRED, bests or medals).',
      'For playtesting: labels over the people and cars doing something (medics, chases, queues, gangs...); Shift+L on a keyboard.',
    ],
  },
  {
    version: '0.10.0',
    date: '2026-11-01',
    title: 'The living city',
    notes: [
      'The knocked out stay down; an ambulance takes them to the new hospital.',
      'Fires after explosions bring out fire trucks; tow trucks clear wrecks, crashes and the odd parked car.',
      'Parked cars at the kerb and in car parks, with alarms when hit.',
      'Anyone armed who is knocked out drops their gun.',
      'Street props: road works, food carts, bus shelters, café tables, planters and more.',
      'Buses stop for riders; the ice cream van and food carts get queues; buskers draw crowds.',
      'Fights between people, muggings to stop, and witnesses who phone in your crimes.',
      'Crowds follow the hour and the rain (umbrellas, nightlife in the Neon Mile); stray dogs; pigeons land again.',
      'Gang turf fights, police chases you are not in, night street races, accidents and double-parked trucks.',
    ],
  },
  {
    version: '0.9.1',
    date: '2026-11-01',
    title: 'CRED pacing and god mode',
    notes: [
      'Banked chains no longer count three times toward CRED: levels come at a steadier pace.',
      "God mode for testing (Settings → Controls): you can't die or be busted; no CRED or bests.",
    ],
  },
  {
    version: '0.9.0',
    date: '2026-11-01',
    title: 'CRED and perks',
    notes: ['Every life earns CRED; each level is a pick of three perks that last for good.', 'PROGRESS shows your level and every rank.'],
  },
  {
    version: '0.8.0',
    date: '2026-11-01',
    title: 'The Ledger and the music',
    notes: [
      'Story chapter 2, The Ledger: five jobs against Commissioner Clamp.',
      'Four radio stations, a title theme, stings, chase music and music on foot.',
    ],
  },
  {
    version: '0.7.0',
    date: '2026-10-31',
    title: 'Turf and replays',
    notes: [
      'District names and an area card; the VIPERS hold the Neon Mile, with respect to earn.',
      'A female player body, picked on the title screen.',
      'Mission cars you drive, and REPEAT JOB replays after the story.',
      'A rendered drum kit and four songs per station, with titles on the radio card.',
      'An INSTALL button and a home-screen icon.',
    ],
  },
  {
    version: '0.6.0',
    date: '2026-10-31',
    title: 'Tuned for the phone',
    notes: [
      'A perf overlay and a Diagnostics sheet with Share / Copy.',
      'Fast cars no longer pass through walls; furniture is solid.',
      'Traffic gives way at junctions; race gold is in reach in any car.',
      'Live touch tuning and a destruction test.',
    ],
  },
  {
    version: '0.5.0',
    date: '2026-10-30',
    title: 'Real models, online',
    notes: [
      'Characters, cars, a police helicopter, scooters and motorbikes, weapons, props and landmarks from Blender.',
      'Story characters on the street; pigeons on the plazas.',
      'Playable at deeek.org/curbside.',
    ],
  },
  {
    version: '0.4.0',
    date: '2026-10-30',
    title: 'Heat and chaos',
    notes: [
      "Wanted stars, police pursuits, BUSTED and Pay 'n' Spray.",
      'Cash, chaos chains to bank, the Chaos Run and activities.',
      'New handling, damage, weapons, drive-bys and stunt ramps.',
      'Explosions, tyre smoke, rain and camera shake.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-10-30',
    title: 'Sound, look and menus',
    notes: ['Synthesised sound and adaptive music.', 'Day, golden hour and night lighting.', 'Title screen, menus, touch controls, HUD and radar.'],
  },
  {
    version: '0.2.0',
    date: '2026-10-30',
    title: 'Solid ground',
    notes: ['Quality tiers and dynamic resolution.', 'Smarter traffic and a busier street.', 'Updates wait for a good moment; recovery from a lost display.'],
  },
  {
    version: '0.1.0',
    date: '2026-10-29',
    title: 'First playable',
    notes: ['Drive, steal and fight in a top-down city.', 'Weapons, people who fight back, health, a taxi and pickups.'],
  },
];

/** The running version, e.g. "0.11.0". */
export const VERSION: string = CHANGELOG[0].version;

/** Compare two Major.Minor.Patch versions: < 0 if a is older. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}
