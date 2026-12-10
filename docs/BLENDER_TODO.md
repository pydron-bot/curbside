# Blender work list (for the session with Blender)

_Written 2026-10-30 alongside the game overhaul on branch `claude/game-overhaul`._

The code side of the overhaul (rendering, audio, UI, police, missions) is
being done without Blender, so the art is still the original placeholder
GLBs. This is the asset work that would lift the game most, in priority
order, with the exact contracts the game code now relies on. Everything
stays procedural in `blender/generators/` and is rebuilt with
`npm run assets`.

**Without the Blender app** (a cloud container), the pip `bpy` module
(Blender 5.2 LTS as a Python module, about 400 MB) builds the same GLBs, to
within 1 ULP. Keep the venv outside the repo:

```sh
python3 -m venv /tmp/bpy && /tmp/bpy/bin/pip install bpy==5.2.3   # Python 3.13
/tmp/bpy/bin/python blender/build_assets.py -- --out public/assets
python3 blender/check_assets.py
```

`--thumbs` doesn't work there (EEVEE needs libEGL); check the look in the
game instead (Playwright + SwiftShader).

**Please work on your own branch off `claude/game-overhaul`** (e.g.
`blender/assets`) and keep to `blender/`, `public/assets/` and this file, so
the code streams and the asset work merge without conflicts. Note anything the
game needs to wire up (new clip names, new GLBs) at the bottom of this
file; the code side will pick it up.

## How the game uses the GLBs now (read before changing anything)

The new renderer batches everything, which turns some names into hard
contracts:

- **Characters (`player.glb`)** are not drawn as separate meshes any more.
  At load, `src/render/characterModel.ts` merges the rigid body parts into
  ONE geometry, skinned to their parent bone, and draws every person in the
  city as one GPU-skinned `InstancedMesh` (one draw call, up to 80 people).
  - Parts stay **rigid meshes parented to bones** (no vertex weights). Each
    vertex follows the bone its mesh hangs off.
  - Bone names: `root`, `hips`, `chest`, `head`, `arm.L/R`, `leg.L/R`.
    You can add bones, but keep the total ≤ 12: each bone costs 4 texels
    per person per frame.
  - Outfit colours come from the **material name suffix**: `*_skin`,
    `*_hair`, `*_shirt`, `*_pants`, `*_shoes`. The game recolours per person
    through a palette, so any new part must use one of these five suffixes.
    Untextured, flat colour only: UVs and other attributes are stripped.
  - Clips are looked up **by name**: `Idle` (2 s loop) and `Walk` (1 s loop,
    matched to 1.6 m/s) today.
- **Vehicles (`vehicles.glb`)**: one root node per archetype, named exactly
  as the archetype key (`sedan`, `compact`, `sports`, `van`, `police`,
  `taxi`, `pickup`). At load, `src/render/vehicleModels.ts` merges all of an
  archetype's parts into one geometry. Each vertex is tagged with its part
  kind from the **material name**: `paint` (tinted per car), `glass`,
  `headlight`, `taillight` (lit as brake lights), `tyre`, `trim`,
  `siren_red`, `siren_blue` (flash when the police light bar is on).
  Anything else counts as "other" (fixed colour).
  - Front wheels are named `<arch>_wheel_FL` / `_FR`, with their origin at
    the hub; they steer about that origin in the shader. A wheel may mix
    materials (every car's and truck's tyre, `chrome` rim and `trim` hub are one object).
  - **Decals** (every car and truck; not the bikes): a root with the custom
    property `decals` = 1 keeps its `paint` faces' UVs, which sample
    `public/assets/vehicle_decals.png`, one 2048×1536 atlas shared by every
    vehicle (RGB = marking colour, alpha = how much it covers the paint).
    `blender/lib/decals.py` gives each vehicle five regions (both sides,
    top, front, rear; 64 px/m for cars, 40 for trucks, shrunk together if
    the atlas overflows), projects faces into them by normal, and draws in
    the vehicle's own metres (rects, discs, a 5×7 pixel font; side text
    reads the right way round on both sides). The painters are
    `paint_car` / `paint_truck` in `vehicles.py`. Other roots' UVs are
    ignored. Liveries assume the spawn paint (police and police_suv white,
    taxi yellow, and so on, see `LIVERY` in `src/game/population.ts`).
  - Every car of one archetype is one instanced draw call (up to 48).
- **Units and axes**: 1 unit = 1 m, glTF Y-up, models face Blender −Y (game
  +Z), origin at ground centre. Flat-shaded low-poly; colour comes from
  material base colours (no textures, except the car decal atlas above).
- **Budgets** (iPhone 15 Pro target): ≤ 700 tris per person as shown, ≤ 1,500
  per car, ≤ 300 per small prop. Everything is instanced, so triangle count
  matters more than object count.
- **Crowd variants** (0.43.0): the crowd bodies (player, player_f, ped_*)
  carry extra hair, hats and bags, each part tagged `variant` = group × 256
  + a mask of the options it shows in (group 0 hair: 0 own, 1 crop, 2 afro,
  3 bun, 4 bald, 5 long; 1 hat: 0 none, 1 beanie, 2 ball cap, 3 sun hat,
  4 visor, 5 bucket hat, 6 bandana; 2 back: 0 own, 1 backpack, 2 shoulder
  bag, 3 none; 3 face: 0 none, 1 sunglasses). Each person shows one
  option per group (characterModel.ts folds the rest away in the vertex
  shader), so the budget counts the most one person can show. Hats and bags
  use the `accent` palette slot; sunglasses the fixed-colour `*_lens` slot
  (the coat body's `*_badge` is its collar).

## 1. Character animation clips (highest value)

The on-foot game is all running, punching and shooting, but the only clips
are Idle and Walk; the game fakes the rest (tipping the whole body over when
knocked down, swinging one arm for a punch). Add these to `player.glb`, on
the same armature, using these exact names:

| Clip | Length | Notes |
|---|---|---|
| `Run` | 0.6 s loop | Sprint stride for ~5.5 m/s. Arms pump, slight forward lean. |
| `Punch` | 0.35 s one-shot | Right jab: wind-up, extend, recover. |
| `Aim` | 0.3 s loop or hold pose | Right arm (or both arms for SMG/shotgun) raised forward, holding a gun. |
| `Shoot` | 0.12 s one-shot | Small recoil kick on top of `Aim`. |
| `Fall` | 0.5 s one-shot | Knocked backwards onto the ground; ends lying flat. |
| `Down` | 1 s loop | Lying on the ground (tiny breathing motion). |
| `GetUp` | 0.9 s one-shot | From `Down` back to standing. |
| `EnterCar` | 0.5 s one-shot (optional) | Reach forward and duck; the game hides the body at the end. |

The code side will play these by name when present and fall back to the
current fakes otherwise, so they can land in any order.

## 2. Character variety

Every pedestrian is currently the same body with a different palette.

- **2–3 body variants** (e.g. slim, stocky, a longer coat or dress
  silhouette) as **separate root objects** in `player.glb`, named `ped_*`,
  each its own armature with the same bone names and clips. The game can
  batch each variant as one more draw call. Keep the outfit material suffixes.
- **A police officer** (`cop`): peaked cap, short-sleeved shirt, belt with
  holster, built from the same rig. Cops on foot are coming with the wanted
  level. The game will colour them navy via the palette, so the cap and
  badge can use `*_hair` / `*_shoes`, or a fixed-colour material for the
  badge.
- Optional accessories that work through the palette: cap, backpack,
  sunglasses (fixed colour).

## 3. Props (new `props.glb`, one root per prop)

The city's street furniture is shader paint or boxes today. Low-poly props
that the game will instance by root name, each with its origin at the ground
contact point:

- `streetlamp`: replaces today's five boxes. ~6 m pole, arm over the road,
  lamp head. The light pool on the ground is shader-faked; the head material
  should be called `lamp` so it can glow at night.
- `traffic_light`: pole and head with `light_red` / `light_amber` /
  `light_green` materials (for future working lights).
- `hydrant`, `bench`, `trash_bin`, `dumpster`, `bollard`, `newspaper_box`,
  `mailbox`.
- `payphone`: mission givers in M7 need these. Make it visible from 20–50 m
  up: a coloured hood or sign on top.
- Rooftop set (seen from above all the time): `ac_unit`, `vent`, `water_tank`
  (on legs), `satellite_dish`, `rooftop_door`, `antenna`.
- `tree_round`, `tree_tall`, `palm`: canopies readable from directly above.
- `ramp`: for stunt jumps, 6 m long, 1.6 m high at the lip, plus a smaller
  `kicker`.

## 4. Pickups and weapons

- In-hand guns (`pistol`, `smg`, `shotgun`), parented to `arm.R`, or as
  loose models the game attaches at the hand.
- Pickup props seen from above: weapon crates (one per gun, with a coloured
  stripe), `health_kit` (white box, red cross), `package` (hidden-package
  collectible), `cash` (bundle of notes).

## 5. More vehicles

The new archetypes need code too (handling specs, spawn mix); the code side
will add them once the models exist. Follow the existing contract (root name
= archetype key, material names, wheel names):

- `bus` (12 m), `ambulance` (`siren_red` / `siren_blue` bar), `firetruck`,
  `garbage_truck`, `police_suv`, `muscle` (classic muscle car), `limo`.
- A small `cop_bike` or scooter is fun but needs different physics; lowest
  priority.

## 6. Debris for explosions (nice to have)

`debris.glb`: a few car-part chunks (`door`, `hood`, `bumper`, `wheel`, two
or three twisted panels), ≤ 80 tris each, using the `paint` / `trim` / `tyre`
materials so they pick up the exploding car's colour. The effects code will
throw them out of explosions as instanced debris.

## 7. Police (requested by the heat stream)

The wanted level and police are in (`src/systems/police.ts`, README
*Heat*). Today they make do with stand-ins; these would lift them most:

- **`heli`** (police helicopter, new root in `vehicles.glb` or its own
  `heli.glb`): ~12 m long, dark blue/white, seen from directly above, so
  the silhouette and the rotor disc matter most. Put the main rotor and
  tail rotor on separate nodes named `heli_rotor_main` / `heli_rotor_tail`
  (origin at the hub, spinning about local Y / X) so the game can spin
  them; a `searchlight` material on the nose lamp. ≤ 1,500 tris. The game
  currently draws only its shadow and searchlight pool (`render/heatLook.ts`).
- **`swat`** van archetype (same contract as the other vehicles): a boxy
  armoured van, dark paint, push bar, roof light bar using `siren_red` /
  `siren_blue`. Today SWAT units are the `van` model painted dark, with
  the light-bar glow faked on the roof.
- **`cop`** character (already in §2): officers are the player model in
  navy through the palette; a peaked cap (`*_hair`) and a holster would
  sell it. Clips that would help: `Aim` (pistol raised, from §1),
  `Arrested` (kneeling, hands behind the head, ~1 s loop) for the BUSTED
  moment.
- Props in `props.glb`: `barrier` (police sawhorse with stripes, for
  roadblocks beside the cars), `spray_booth` (an open-fronted garage shell
  ~6 × 9 m, its mouth facing local −Z, for the Pay 'n' Spray bays, which
  are only glowing floor markings now) and `police_sign` (a blue lamp or
  sign over the station door).

## 8. Second round (for features added since §1–7)

The game gained new weapons, combat moves and activities after the first
list; these still use stand-ins. Same contracts as above (material
suffixes on bodies, fixed colours elsewhere, origins on the ground, game +Z
forward). In priority order:

1. **New weapons** (`weapons.glb`, same grip/`muzzle` contract):
   `grenade`, `molotov` (bottle with a rag), `rocket_launcher` (shoulder
   tube, `muzzle` at the front), plus a `rocket` projectile root (≤ 60
   tris, nose +Z) that the game flies.
2. **Pickup crates** (`pickups.glb`) for the new pickup kinds: `crate_grenade`,
   `crate_molotov`, `crate_rocket` (same crate as the guns, with their own
   stripe colours), `armour` (a folded vest), `ammo_box`. Today these reuse
   the gun crate.
3. **Clips** (every character GLB, same rules as §1):

| Clip | Length | Notes |
|---|---|---|
| `Throw` | 0.4 s one-shot | overhand throw (grenade, molotov); release at ~25% (the game throws on the press) |
| `GetUpFast` | 0.5 s one-shot | GetUp compressed, for short knock-downs (the game picks it when GetUp would be rushed past 1.2×) |
| `AimRocket` / `ShootRocket` | 0.3 s loop / 0.2 s | launcher on the right shoulder; a bigger kick |
| `Punch2`, `Uppercut` | 0.33 s / 0.4 s | the second (left hook) and third hit of the 3-punch combo (`Punch` is the first) |
| `Stagger` | 0.3 s one-shot | rocked back by a hit, back to neutral |
| `Hail` | 1 s loop | arm raised to wave down a taxi (taxi fares) |
| `Cower` | 1 s loop | crouched, arms over the head (panicking bystanders) |
| `Cheer` | 1 s loop (optional) | for mission end cards / the title attract |

4. **Story characters** for the payphone missions (a tow crew, Vex and Lil'
   Tuna, against Deacon Pike), as separate body GLBs like §2: `vex`
   (overalls, tool belt, short hair), `tuna` (hoodie, big headphones, short
   and wide), `pike` (long coat over a suit, slicked hair). They only need to
   read as different silhouettes from 20–50 m up.
5. **Vehicles** (`vehicles.glb`, car contract): `tow_truck` (the crew's
   truck: boom and hook at the back, `amber` beacon) and `ice_cream_van`
   (a big roof cone, pastel `paint`, for fun).
6. **Activity props** (`props.glb`):
   - `start_gantry`: a chequered start/finish arch, ~12 m wide over the road
     (races).
   - `export_bay`: an open garage with a big '$' sign readable from above
     (car exports at the docks).
   - `safehouse_door`: a garage door with a light over it (the shop).
   - `frenzy_token`: a chunky floating '!' gem, ≤ 120 tris, origin at its
     centre (it spins and bobs).
   - `traffic_cone` and `road_barrier_long` (a 4 m concrete jersey
     barrier), for dressing roadblocks and races.
7. **Ambient life (optional, fun):** `pigeon` (≤ 40 tris, one rigid body,
   plus a `Flap` clip on a 2-bone rig) for flocks that scatter when a car
   comes through.
8. **Stray dog and umbrella** (`props.glb`, drawn in the props' `things`
   family; today stand-ins built in code, `src/render/critterModels.ts`,
   which a root of the same name replaces):
   - `dog` (standing) and `dog_stride` (mid-trot: diagonal leg pairs swung
     ~30° apart; the game swaps the two every half stride for the gait):
     a medium mongrel ~0.65 m long, ~0.75 m to the ear tips, origin on the
     ground between its feet, game +Z forward (the nose), ≤ 150 tris each,
     rigid (no rig: the game tilts it to sniff and lays it on its side when
     it's knocked over). The coat's material is `paint` (the game tints it
     per dog: tan, dark brown, brown, grey, cream); nose and eyes in a fixed
     dark colour. A readable silhouette from 20–50 m up: ears and a raised
     tail. Drawn at 1.3× (the game's DOG_SCALE), so model it life size.
   - `umbrella`: open, canopy ~1.15 m across (8–10 panels, `paint`, tinted
     per walker), its rim ~2.0 m up and a short stick down to ~1.15 m (a
     fixed dark colour), origin on the ground under the stick, ≤ 60 tris.
   - `dog_lead`: a dog lead's strap, ~3.5 cm square, 1 m long from the
     origin along +Z (the game stretches Z from the walker's hand to the
     collar), `paint` (tinted dark), ≤ 12 tris.

The code side will wire these in by name when they land, falling back to
today's stand-ins until then. Badge on the cop: the code side will add a
sixth fixed-colour slot so `*_badge` works; until then leave it out.

## 9. Two-wheelers (code side adds the physics)

The code side is adding bike handling (lean into turns, quick acceleration,
low health, rider thrown off in a hard crash), so the models can be built
now against this contract:

- **`scooter`** (civilian, ~1.8 m long, 0.7 m wide) and **`cop_bike`** (police
  motorbike, ~2.2 m, `siren_red` / `siren_blue` lights front and back) as new
  roots in `vehicles.glb`, with the usual car contract (`paint`, `trim`,
  `tyre`, `headlight`, `taillight` material names; origin on the ground at the
  centre; nose toward game +Z). ≤ 600 tris each.
- **Wheels:** name the front wheel `<arch>_wheel_FL` (one wheel on the centre
  line; the existing loader already steers anything matching `_wheel_F[LR]`)
  and the rear `<arch>_wheel_RL`. Origins at the hubs.
- **No rider in the model.** The rider is a normal character from the
  character batch, placed on the seat by the game. Add an empty named
  `<arch>_seat` at the hips position so the game knows where to put them.
- **Clip `Ride`** (1 s loop, in every character GLB): seated with the hips at
  the seat height of a scooter (~0.75 m), hands forward on the bars, feet on
  the deck. Barely moving, a slight sway is enough. The game leans the whole
  bike and rider together by rolling the root, so don't lean in the clip.
- Optional: `cop_bike` saddlebags in `trim`, and a windscreen in `glass`.

## 10. Street props, round 2 (`props.glb`, requested 2026-11-01)

**Done 2026-11-02** (local Blender 5.2.3, `npm run assets`): all twenty roots below are in
props.glb within their budgets (`check_assets.py` now enforces them); notes at the end of this file.

Road works, food carts, bus shelters and more kerbside furniture are in the
game ([*World*](systems/world.md)), drawn as box stand-ins (`src/render/propStandIns.ts`,
which is also the best picture of each: sizes, colours, material names)
until `props.glb` has a root of the same name; the loader swaps them in by
name with no code change. Same contract as §3: one root per prop, origin on
the ground at the middle of the footprint, game +Z is the **front** (the
side named below), Y up, metres, flat colours, no textures.

**Triangle budget.** All of these join the `street` family (one draw call
for every kerbside model). Each instance runs only its own model's
vertices (rounded up to the family's chunk of 126; [*Families*](systems/world.md)), so a
root's triangles cost once per copy in view: the small, frequent ones
(meters, bins, cones, barrels) add up most. Please keep each root to the
budget below (≤ 60 for the small, frequent ones) and leave out faces
nobody sees (undersides, the inside of a skip).

Material names: any name works for a fixed colour; these get special
shading (`src/render/propModels.ts` `surfaceFor`): `barrier_orange`,
`cone_orange`, `hazard`, `roadwork_sign` (catch the light at night),
`blink_amber` (a warning lamp that blinks; the game staggers them along a
row), `ad_panel`, `screen`, `stripe_*` (always a little self-lit, more at
night), `lamp` (glows at night), `paint` (takes the instance's colour:
the game tints vending machines red, blue, green or orange).

| Root | Footprint W × D × H (m) | Front (+Z) | Notes | Tris |
|---|---|---|---|---|
| `traffic_barrel` | 0.6 × 0.6 × 1.0 | any | orange drum (`barrier_orange`), two white reflective bands, a `blink_amber` lamp on top (reads from above) | ≤ 60 |
| `work_barrier` | 1.8 × 0.2 × 0.9 | across its face | plastic panel barrier, long side along X; `barrier_orange` with a white band, two feet, a `blink_amber` lamp at one end | ≤ 60 |
| `roadwork_sign` | 1.1 × 0.6 × 1.2 | the face | A-frame ROAD WORK sign: front panel `roadwork_sign` (amber, a black figure or band), back panel dark. From above it's two slivers, so make the top edge bold | ≤ 60 |
| `steel_plate` | 1.6 × 2.4 × 0.04 | along Z | road plate over a trench, lying flat; drawn only (cars drive over it) | ≤ 12 |
| `work_trench` | 1.6 × 3.6 × 0.35 | along Z | a dark cut in the road (+X side) and a spoil heap (−X side) | ≤ 40 |
| `skip` | 1.6 × 2.6 × 1.0 | along Z | builder's skip, yellow, rubble showing on top | ≤ 80 |
| `mini_digger` | 1.5 × 2.8 × 2.1 | the boom | tracks, yellow body and cab roof (`digger_paint`), boom and bucket down in front at −X; reads from above as yellow with an arm | ≤ 150 |
| `portable_toilet` | 1.1 × 1.1 × 2.3 | the door | blue box, light roof (the roof is what you see) | ≤ 40 |
| `food_cart_hotdog` | 1.6 × 0.8 cart, 2.0 umbrella | the serving side | steel cart on two wheels; a red-and-yellow quartered umbrella at ~2 m is what reads from above | ≤ 120 |
| `food_cart_coffee` | 1.5 × 0.8, canopy 1.8 × 1.2 | the serving side | brown cart, a striped green / cream canopy on two posts at the back | ≤ 120 |
| `fruit_stand` | 2.0 × 1.0, awning 2.2 × 0.75 | the customers' side | table of crates (red, orange, yellow, green) at the front, a green-and-white awning over the back half only, so the fruit shows from above | ≤ 120 |
| `bus_shelter` | 3.6 × 0.95 × 2.3 | open side, to the road | glass back wall (Z −0.4) and ends, a bench inside, a light roof with a `stripe_bus` front edge, an `ad_panel` at the +X end, a bus-stop flag on a pole at (+1.95, +0.32). The game's walls: back Z −0.45…−0.33, ends at X ±1.6…±1.72 from Z −0.45 to +0.33; keep the solid parts inside those | ≤ 150 |
| `bike_rack` | 1.8 × 0.25 × 0.8 | either side | rail along X with three hoops (along X), one bike locked to it (any colour) | ≤ 80 |
| `planter` | 1.2 × 0.7 × 0.9 | to the road | concrete trough, a shrub, a patch of flowers | ≤ 50 |
| `parking_meter` | 0.25 × 0.2 × 1.4 | the road | pole and head, a coloured cap so it shows from above | ≤ 40 |
| `recycling_bin` | 0.6 × 0.6 × 1.0 | the pavement | blue bin, lighter lid with a white slot | ≤ 40 |
| `cafe_table` | 1.6 × 0.8 (chairs), 1.7 umbrella | out from the shop | small table, two chairs either side along X, a quartered umbrella at ~2.1 m: two quarters cream, two `paint` (fixed red for now) | ≤ 80 |
| `vending_machine` | 1.0 × 0.8 × 1.9 | the front | body in `paint` (tinted per instance), a lit `ad_panel` front, a white stripe on top | ≤ 40 |
| `atm` | 0.8 × 0.6 × 1.8 | the screen | grey kiosk, `screen`, a lit blue `stripe_atm` band on top | ≤ 40 |
| `shopping_cart` | 0.55 × 0.9 × 1.0 | the handle at −Z | wire basket (a solid box is fine), red handle | ≤ 40 |

Not yet made, if there's appetite: scaffolding against a façade, a
`water_barrier` (the white-and-red plastic kind), a work van.

---

### Notes back to the code side

_Blender session 2026-10-30, branch `blender/assets`. Items 1–9 are all done
(the `cop_bike` from §5 landed with §9); §7, §8 and §9 notes are
at the end. Run
`python3 blender/check_assets.py` after `npm run assets`: it parses every GLB
and checks budgets, material names, bones and clip lengths against this file._

**1. Clips (`player.glb`, and every body below).** All clips key every bone, so
each one can be played or crossfaded on its own. Lengths are whole frames at 24 fps:

| Clip | Length | Notes |
|---|---|---|
| `Idle`, `Walk` | 2 s, 1 s | unchanged look, but see the timing fix below |
| `Run` | 0.625 s loop | authored for 5.5 m/s; exported as `runSpeed` next to `walkSpeed` in the rig's extras |
| `Punch` | 0.333 s | right jab; replaces the `punchArm` fake in `CharacterModel` |
| `Aim` / `AimBoth` | 0.292 s loop | one-handed (pistol) / two-handed (SMG, shotgun) |
| `Shoot` / `ShootBoth` | 0.125 s | full poses (aim + kick), not additive: play over the matching Aim |
| `Fall` | 0.5 s | ends flat on the back, head ~1.7 m behind the feet |
| `Down` | 1 s loop | lying, breathing |
| `GetUp` | 0.917 s | from `Down` back to standing |
| `EnterCar` | 0.5 s | reach and duck; hide the body at the end |

- `Fall` / `Down` / `GetUp` lay the body down with the **root bone** (rotated
  and lifted 0.15 m so the back rests on the ground). When playing them, stop
  tipping `CharacterModel.body` and base `lying` on the clip instead, or the
  body goes over twice.
- **Timing fix:** clips used to start at frame 1, so the exporter put the
  first key at 1/24 s. three.js held that pose for the gap, so every Walk
  cycle froze for a frame and ran 1.042 s instead of 1 s. Clips now key from
  frame 0.

**2. Bodies: one GLB each, not extra roots in `player.glb`.**
`CharacterBatch.useModel` merges every mesh in a file into one person, so
variants inside `player.glb` would all be drawn on top of each other. Each body
is a separate file with the same structure (one rig root, same 8 bones, same
clips), so it works with the existing loader as one more batch:
`new CharacterBatch('assets/cop.glb')`.
- `ped_slim.glb` (taller, narrow, backpack), `ped_stocky.glb` (broad, rounder
  torso, baseball cap), `ped_coat.glb` (knee-length coat/dress, long hair),
  `cop.glb` (peaked cap, short sleeves, duty belt and holster).
- Accessories are baked into the variants because the batch can't toggle
  parts per person. Their slots: backpack = `pants`, ball cap = `hair`.
- Cop: cap crown = `hair` (set it navy); brim, belt and holster =
  `shoes`; the cap band and a chest badge are the fixed-colour silver
  `cop_badge` (SWAT wear cop.glb, so they get it too).
- All bodies are 484–592 tris.

**3. `props.glb`:** roots `streetlamp`, `traffic_light`, `hydrant`, `bench`,
`trash_bin`, `dumpster`, `bollard`, `newspaper_box`, `mailbox`, `payphone`,
`ac_unit`, `vent`, `water_tank`, `satellite_dish`, `rooftop_door`, `antenna`,
`tree_round`, `tree_tall`, `palm`, `ramp`, `kicker` (40–204 tris).
- Origins are at the ground contact point. Roots are laid out side by side in
  the file, so reset `position` on load as `VehicleModels` does.
- `streetlamp`: the arm reaches 1.85 m toward the model's front (game +Z), so
  face +Z at the road. The head's underside uses material `lamp`.
- `traffic_light`: lenses `light_red` / `light_amber` / `light_green` face +Z.
- `ramp` (6 m long, 1.6 m lip, 3.2 m wide) and `kicker` (2.5 m, 0.6 m): the low
  edge is at −Z and the lip at +Z, so a car driving +Z goes up and off.
  The top of the lip uses a `hazard` stripe.
- `payphone`: a blue sign on a yellow hood, readable from above.
- Every material in this file is fixed colour.

**4. `weapons.glb`** (`pistol`, `smg`, `shotgun`; 48–88 tris):
- Origin is at the grip, the barrel points game +Z, and Y is up.
- Each root has a `muzzle` extra: the distance in metres from the grip to the
  muzzle along +Z, for muzzle flashes. The flash's height above the grip is
  read from the `<root>_muzzle` (else `<root>_barrel`) child's Y.

**`pickups.glb`** (`crate_pistol`, `crate_smg`, `crate_shotgun`, `health_kit`,
`package`, `cash`; 36–168 tris): origin is at ground centre. Each crate has the
gun lying on its lid plus a coloured stripe (pistol yellow, SMG orange, shotgun
red).

**5. `vehicles.glb`, new roots:** `police_suv`, `muscle`, `limo` (car builder),
and `bus` (12 m), `ambulance` (6 m), `firetruck` (9.2 m), `garbage_truck`
(8.6 m). All are under 700 tris, and the original seven are unchanged.
- The bodies use `paint`, so pick the colour at spawn: ambulance white, fire
  truck red, police SUV white (its doors/roof are `trim`).
- Siren bars use `siren_red` / `siren_blue` on `police_suv`, `ambulance` (cab
  bar plus two module corner flashers) and `firetruck`.
- New fixed-colour materials: `chrome`, `sign` (bus destination board),
  `amb_red`, `hazard`, `amber` (garbage beacon), `dark`.
- Extra rear axles on the trucks are named `_wheel_RL2` / `_RR2`. They don't
  steer, and the `_F[LR]$` test leaves them alone.

**6. `debris.glb`:** `door`, `hood`, `bumper`, `wheel`, `panel_a/b/c`, all
18–56 tris. Origins are at the chunk centre so they can tumble, and they use
only `paint` / `trim` / `tyre`.

**7. Police (second pass, same day).**
- **`heli.glb`**, its own file, because `VehicleModels` would merge the rotors
  into the body.
  - The root is `heli`: 476 tris, about 12.5 m long, with the nose toward
    game +Z and the origin on the ground under the skids.
  - `heli_rotor_main` (four blades, ~11 m disc) is a child node at the hub
    (0, 3.15, −0.2): spin it about local Y. `heli_rotor_tail` sits at
    (0.32, 2.35, −7.35): spin it about local X. Neither node is rotated, so
    their local axes match the root's.
  - The nose lamp uses material `searchlight`, and the belly strobes use
    `siren_red` / `siren_blue`. Everything else is fixed colour (dark blue,
    white tail boom and roof stripe, and the `glass` / `trim` materials).
- **`swat`** is a new root in `vehicles.glb` with the usual car contract:
  540 tris, 6 m long. It has a slab-sided armoured body with slit windows, a
  push bar, side steps, a roof rack and a cab light bar (`siren_red` /
  `siren_blue`). The body is `paint`, so paint it dark at spawn.
- **`Arrested`** is a 1 s loop in every character GLB: kneeling, with hands
  behind the head. The rig has no knees, so the hips drop 0.56 m and the
  straight legs lie back along the ground. Like `Fall`, it moves the root
  bone, so don't tip `CharacterModel.body` while it plays. The cop's peaked
  cap and holster are already in `cop.glb` (§2).
- **Props** (new roots in `props.glb`):
  - `barrier` (216 tris): a 2.4 m sawhorse with orange/white striped boards,
    facing ±Z.
  - `spray_booth` (120 tris): an open-fronted shell 6 m wide × 9 m deep ×
    4.5 m high, with **its mouth facing game −Z**. It has a magenta
    `spray_sign` over the mouth and on the roof edge (readable from above),
    a rolled-up door and a nozzle bar inside.
  - `police_sign` (72 tris): origin on the ground at the wall face, with a
    blue `police_lamp` at 3.4 m and a POLICE board at 3 m, both sticking out
    toward +Z. Glow `police_lamp` at night, the way `lamp` glows.
  - `fire_station` (418 tris, budget 600; added 0.43.0 in `props.py`):
    origin on the ground at the middle of the building's front face, the
    13 × 11 × 6.2 m firehouse behind it (−Z) and the 9 m concrete apron in
    front (+Z), two red doors 3.2 m either side of the middle with a
    `window_glow` strip and a `lamp` over each (glow), FIRE on the roof in
    white strokes reading from the road side. Placement leans on the
    footprint (`FIREHOUSE_W/D/APRON/DOOR_X` in `world/landmarks.ts`).

**8. Second round (same day).** All seven items are done, pigeon included.
`check_assets.py` knows the new clips, files and budgets.
1. **`weapons.glb`** new roots: `grenade`, `molotov`, `rocket_launcher`,
   `rocket`.
   - `grenade` and `molotov` have their origin in the middle of the fist and
     `muzzle` = 0. The molotov's neck and rag point up (+Y).
   - `rocket_launcher` has its origin at the pistol grip under the 1.1 m
     tube and `muzzle` = 0.76.
   - `rocket` (54 tris) has its origin at its centre with the nose toward
     +Z.
2. **`pickups.glb`** new roots:
   - `crate_grenade` (green stripe), `crate_molotov` (purple) and
     `crate_rocket` (white, and a longer 1.05 m crate so the launcher fits).
   - `armour` (a folded vest) and `ammo_box` (olive, with a yellow stencil
     band).
3. **Clips** in every character GLB (22 clips now):
   - `Throw` is 0.417 s, releasing at frame 2.5 (0.104 s, 25%; was 5.5 / 55% until 2026-10-31).
   - `GetUpFast` (0.5 s, added 2026-10-31) is GetUp compressed.
   - `AimRocket` is a 0.292 s hold with the right hand at the tube's grip
     below the shoulder and the left hand forward on the tube.
     `ShootRocket` (0.208 s) is a full pose with a heavy kick that pushes
     the root back 0.12 m.
   - `Punch2` (0.333 s, left hook) and `Uppercut` (0.417 s, the right hand
     drives up at 0.21 s) both start and end at rest, so the combo
     `Punch` → `Punch2` → `Uppercut` can cross-fade.
   - `Stagger` is 0.292 s.
   - `Hail`, `Cower` and `Cheer` are 1 s loops. `Cower` kneels like
     `Arrested`, dropping the root 0.52 m, so don't tip the body while it
     plays.
4. **Story bodies**, one GLB each with the usual rig and clips:
   - `vex.glb`: overalls, with the bib and straps in the `pants` slot over a
     `shirt` tee, a tool belt with side pouches in `shoes`, and short
     orange `hair`.
   - `tuna.glb`: short and wide, with a hoodie (`shirt`, hood down at the
     back) and big headphones in `shoes`.
   - `pike.glb`: tall, with an ankle-length coat and raised collar
     (`shirt`), the suit in `pants` and slicked-back `hair`.
   - Default colours are set in the GLB. Override them through the
     palette as usual.
5. **`vehicles.glb`** new roots, both with the car contract:
   - `tow_truck` (6.3 m): cab, a low deck with lockers, a yellow `hazard`
     boom angled back with a cable and `chrome` hook, an underlift bar, and
     an `amber` beacon bar on the cab.
   - `ice_cream_van` (5.4 m): a pastel `paint` body. On the +X (left) side
     it has a serving hatch with a pink and white striped awning, and on the
     other side a pink sign band. A wafer cone with two scoops sits on the
     roof. New fixed colours: `wafer`, `scoop_pink`, `scoop_cream`,
     `awning_pink`, `awning_white`.
6. **`props.glb`** new roots:
   - `start_gantry`: a 12.5 m span across X, with a chequered beam at
     5.5–6.5 m that is two blocks deep, so it reads as chequer from the side
     and from above.
   - `export_bay`: an open garage 7 × 10 × 5 m with its **mouth facing game
     −Z** (like the spray booth) and a green `export_sign` lintel. The big
     '$' lies flat on the roof, with the top of the glyph toward −Z.
   - `safehouse_door`: wall-mounted like `police_sign`, with its origin on
     the ground at the wall face. It's a 3.2 × 2.9 m roller door facing
     +Z, with a `lamp` light over it.
   - `frenzy_token` (24 tris): a red `frenzy` '!' with its origin at the
     centre.
   - `traffic_cone`.
   - `road_barrier_long`: a 4 m jersey barrier along X with a hazard band
     on top.
7. **`pigeon.glb`** (34 tris):
   - A rigid body under the armature object, plus bones `wing.L` / `wing.R`
     with one wing each. The rest pose has the wings folded.
   - `Flap` is a 0.25 s loop that spreads the wings and beats them.
   - The origin is on the ground with the beak toward +Z, and every
     material is fixed colour.
- **File sizes:** the character GLBs are ~165 KB each, but only ~70 KB of
  that is animation data. The rest is glTF JSON (an accessor per channel),
  which gzips well over HTTP. I couldn't make the Blender exporter options
  shrink it. If it matters, strip the constant translation/scale tracks at
  load time or with gltf-transform.

**9. Two-wheelers (same day).** `check_assets.py` checks the wheel names and
the `_seat` empty.
- **`scooter`** (208 tris, 1.8 m) and **`cop_bike`** (332 tris, 2.2 m) are new
  roots in `vehicles.glb`.
  - Each has one front wheel `<arch>_wheel_FL` and one rear wheel
    `<arch>_wheel_RL`, both on the centre line with origins at the hubs.
    Wheel radius is 0.22 m (scooter) and 0.32 m (cop bike).
  - Body panels are `paint`, and the seat, bars, forks and engine are
    `trim`.
  - `cop_bike` has `siren_red` / `siren_blue` pairs on the fairing (front)
    and on a mast over the rear rack. It also has a `glass` windscreen,
    `trim` saddlebags and a `chrome` exhaust.
  - The seat cushion mesh is called `<arch>_saddle`, so its name can't
    clash with the empty.
- **`<arch>_seat`** is an empty (a node with no mesh) at the rider's hip
  position:
  - scooter: (0, 0.75, −0.32) in glTF coordinates, i.e. 0.32 m behind the
    centre.
  - cop_bike: (0, 0.86, −0.28).
- **`Ride`** is a 1 s loop in every character GLB. It drops the root so the
  hips sit **0.75 m above the character's root on every body** (short Tuna
  and tall Pike included).
  - **Put the rider's root at the seat position minus 0.75 m in Y**, with
    the same heading as the bike. The feet then land on the scooter's deck,
    and the hands land on the bars of both bikes; I checked this in three.js
    for player, tuna, pike and cop.
  - There's no lean in the clip, only a slight shoulder sway.
- ~~**Known issue:** Pike's ankle-length coat is rigid on the hips, so when
  he's seated it hangs straight down through the bike.~~ Fixed 2026-11-03: the
  coat's skirt is split onto the leg bones (§15 notes).

---

### Code side integrated: people (2026-10-30, branch `stage6/people`)

Wired in ([*Look → People*](systems/look.md) has the details):

- **Clips (§1, §7, §8.3):** all 22, by name, sampled per bone without an
  `AnimationMixer` (`render/characterAnim.ts`). Walk/Run share one gait
  phase at the exported `walkSpeed` / `runSpeed`. Aim / AimBoth / AimRocket
  by weapon with Shoot / ShootBoth / ShootRocket per shot, Punch → Punch2 →
  Uppercut for the combo, Throw, Stagger, Fall → Down → GetUp, Arrested
  (BUSTED), EnterCar (at the driver's door, then the body is hidden),
  Hail (taxi fares, mission characters waiting), Cower (timid bystanders
  beside gunfire), Cheer (mission pass, Chaos Run medal), Ride (API only:
  `model.riding`, root at the seat minus 0.75 m). As the notes asked,
  `CharacterModel.body` is no longer tipped while Fall / Down / GetUp /
  Arrested / Cower play: the root bone lays the body down. The upper-body
  clips are laid over the legs on arm.L/R, chest and head only.
- **Bodies (§2, §8.4):** one batch per GLB. The crowd mixes `player`,
  `ped_slim`, `ped_stocky`, `ped_coat`; officers wear `cop`; Tuna wears
  `tuna`, Vex waits at the docks yard in `vex`, Pike guards his car in LAST
  CALL in `pike`, and the Collector wears `pike` in white.
- **`*_badge`:** the sixth palette slot exists (fixed colour: the GLB's own,
  never an outfit's). A badge mesh on `cop.glb` with a `cop_badge` material
  will just work.
- **Weapons (§4, §8.1):** all six in the right fist (grip origin, barrel +Z),
  one instanced draw call; the `muzzle` extra places muzzle flashes and
  tracer starts. `rocket` isn't used yet (projectiles keep their stand-in).
- **Pigeon (§8.7):** body + `wing.L` / `wing.R` with `Flap` sampled into
  the vertex shader; flocks scatter at cars, runners and gunfire.

What looks off in game, for a future adjustment pass (judged from 20 m up
on the iPhone profile and 27 m on desktop, by day and at night):

1. **Weapons read as thin dark slivers.** From 20–27 m the pistol and
   SMG are a few dark pixels against the arm; the grenade and molotov
   vanish in the fist. **Done 2026-10-31:** held (weapons.glb) guns are
   1.35–1.45× across about the grip with a top accent in the crate's stripe
   colour, the grenade 1.7× and the molotov 1.25× (`held()` in
   pickups.py; crates keep the life-size builds). Chunkier silhouettes (+30–50% across) or a light
   accent (the crate stripe colours: pistol yellow, SMG orange, shotgun
   red) on the top of each gun would make the held weapon readable.
2. **AimRocket holds the tube low.** The right hand sits ~0.33 m below the
   shoulder and the tube only 0.11 m above the grip, so the launcher reads
   as hip-held rather than on the shoulder. Raise arm.R in AimRocket /
   ShootRocket, or move the tube higher over the grip in `rocket_launcher`.
   **Done 2026-10-31:** arm.R −75° (hand ~0.14 m under the shoulder), the
   held tube 0.2 m over the grip and 0.15 m further back (`muzzle` 0.61);
   the game flies rockets at 1.45 m (`ROCKET_HEIGHT`), measured at the tube.
3. ~~**Cops from above.**~~ Done: a silver `cop_badge` cap band and chest
   badge (cop.glb 568 → 580 tris).
4. **Street bodies from 27 m.** The stocky ball cap (the game gives it cap
   colours) and the coat's hem read; the slim body's backpack barely shows
   from above. A bigger, boxier backpack would help. **Done 2026-10-31:**
   an unbevelled 0.42 × 0.24 × 0.46 box (ped_slim 592 → 560 tris).
5. **GetUp is often rushed.** Ordinary knock-downs last 2.5 s and the game
   starts GetUp 0.7 s before the ped may move, playing it up to 2.2× to
   fit. A second, quicker `GetUpFast` (~0.5 s) would look less sped up.
   **Done 2026-10-31:** `GetUpFast` in every body; the game's lead is now
   0.92 s (GetUp at 1× after a full knock-down) and short ones take
   GetUpFast.
6. **Throw releases late for the game.** The game throws on the press (the
   grenade leaves at once), so the clip starts 0.1 s in at 1.6× (release
   ~0.08 s after the press). A clip with its release at ~25% would line up
   without speeding it up. **Done 2026-10-31:** released at frame 2.5; the
   game plays it from 0 at 1×.
7. ~~**Pigeons are hard to see at night.**~~ Done: a paler body and
   near-white `pigeon_wing` wings (still 34 tris, same rig and `Flap`).
8. **Pike at night:** the black coat on dark asphalt nearly disappears; a
   lighter collar or lapels (`badge` or `hair` slot) would help. **Done
   2026-10-31:** the raised collar is `pike_badge`, pale grey. Vex's
   orange hair and Tuna's teal headphones read well from above.

## Code side integrated: world, props and vehicles (stage 6)

props.glb, pickups.glb, debris.glb, heli.glb and the twelve new
`vehicles.glb` roots are now in the game (see [*World*](systems/world.md)). Material
names are the contract: `lamp`, `light_red/amber/green`, `police_lamp`,
`spray_sign` / `export_sign` / `payphone_sign` / `stripe_*`, `hazard` /
`cone_orange` / `barrier_orange`, `ramp`, `frenzy`, `booth_roof`,
`searchlight`, `siren_red/blue` and `paint` get special shading; keep
them. Root names are looked up by name, and the bikes' `<arch>_seat`
empties and the helicopter's `heli_rotor_main` / `heli_rotor_tail` nodes
are used.

Things that look off from the game camera (high, near top-down), for a
future Blender pass. The code works round each one for now:
- ~~**Near-black tops on the rooftop kit.**~~ Done: `rooftop_door_roof`
  is `tar_roof` (tar grey, about 0.12 linear) and `water_tank_roof` is
  `tank_lid` (weathered boards), so the code's `PART_COLOURS` recolour
  is gone.
- ~~**Lamp and signal heads are tiny from above.**~~ Done 2026-10-31: a
  bigger streetlamp head with a `lamp` lens on top too, and three
  top-facing `light_red/amber/green` plates on the traffic light's head
  (lit by the cycle like the lenses; 164 → 200 tris). Was: The `streetlamp` head and
  the `traffic_light` lenses are a few pixels on a phone, and the lenses
  face along the road, so from above you can't see which one is lit. The
  code draws a coloured glow beside the lit lens and a pool on the lanes
  at night. A top-visible hood or backplate in the signal's colour (or a
  slightly bigger head) would help.
- ~~**The police sign and the safehouse door are hard to spot.**~~ Done
  2026-10-31 for the lamps: the dark cap over the police lamp is
  `police_lamp` and the safehouse shade is `lamp`, so both lamps show from
  above (same positions, so the code's halo offsets hold). Was: They're flat
  on a wall and often sit under the building's awnings, so from above the
  door is mostly hidden and the sign is a thin blue line. The code adds a
  night halo for each lamp. A small canopy, or a lamp box that pokes out
  over the pavement, would show from above.
- ~~**The spray booth roof**~~ Done 2026-10-31: `booth_roof` is (140, 144,
  152), shared with the export bay. Was: **(`booth_roof`, 0.08) very dark at night,** so
  only the sign reads. Try a lighter roof or a painted stripe. (The code
  cuts the roof away while the player is inside.)
- ~~**`start_gantry`**~~ Done 2026-10-31: built at 17.2 m (11 squares, a
  white beam with black blocks over it, 192 tris) and drawn at 1:1
  (`GANTRY_MODEL_HALF` 8.6). Was: **12.5 m between pillars, but roads are 16 m wide,** so
  the code stretches it ×1.376 across to put the pillars on the kerbs
  (±8.6 m). Building it at that span would keep the chequers square.
- **The pickups are life-size** (0.3–0.6 m), which is too small at the
  game's zoom. They're drawn ×1.7. Modelling them about 1.5× would let
  the code drop the scale.
- **`heli` is life-size** (about 12 m). It flies under the camera, so
  perspective blows it up, and it's drawn ×0.55. That's fine as it is,
  just don't be surprised.
- ~~**`panel_a`–`panel_c` are `paint` only.**~~ Done 2026-11-03: each has a
  `trim` lip folded up along its longest torn edge (34–38 tris). Was: They tumble as flat chips of
  colour, and at night they're black specks. A `trim` edge would give them
  some shape (the door, hood, bumper and wheel are fine).
- ~~**Bikes:** Pike's coat still passes through the seat when he rides, as
  noted in §9.~~ Done 2026-11-03: the skirt is split onto the legs (§15 notes).

### §10 notes (2026-11-02, street props round 2)

- **All twenty roots are in props.glb**, named as the table; the stand-ins no longer draw.
  Triangles: barrel 58, work barrier 46, roadwork sign 40, steel plate 10, trench 22,
  skip 56, mini digger 100, toilet 40, hot-dog cart 98, coffee cart 108, fruit stand 78,
  bus shelter 120, bike rack 80, planter 26, meter 40, recycling bin 40, café table 68,
  vending machine 40, ATM 40, shopping cart 32. `check_assets.py` checks each against
  its §10 budget.
- **Low-tri helpers** in `blender/lib/common.py`: `open_box` (a box without its bottom,
  10 tris), `prism` (a banded drum, no bottom), `fan` (an umbrella's top in segments) and
  `strips` (a striped canopy, one-sided). Umbrellas and canopies are top faces only:
  the camera never sees under them.
- **Café umbrellas:** the two `paint` quarters take the instance tint, and café tables
  were placed with none (white), so `world/frontages.ts` now gives them a fixed red
  (`CAFE_RED`). Pass another colour there to vary them.
- **Bus shelter:** the solid parts stay inside the game's walls (back y 0.33–0.45,
  ends x ±1.6–1.72); the flag pole is at (+1.95, game +0.32) as asked.
- **Not made:** scaffolding, a water barrier, a work van (the optional extras).


## 11. The air horn (W3-B, requested 2026-11-02)

**Done 2026-11-02** (`blender/generators/pickups.py`; `PICKUP_MODELS` and the `things`
list point at the crates). The brief, as asked:

The air horn weapon is in the game ([*Driving and combat*](systems/driving-and-combat.md), the air
horn) with nothing in the hand and the ammo box standing in for its crate.
The held model swaps in by name; the crate needs a one-line code change:

- **`weapons.glb` root `air_horn`** (same grip/`muzzle` contract as the
  pistol, §1/§8): a red canister ~0.2 m with a flared trumpet ~0.15 m on
  top pointing +Z, held one-handed in the pistol's `Aim` pose; `muzzle`
  at the bell's mouth (the code guesses 0.22 m ahead, 0.06 m up). ≤ 120 tris.
- **`pickups.glb` root `crate_horn`**: the gun crate with an air horn on
  the lid (the game rings it pink, `#ff5fb4`); then point
  `PICKUP_MODELS.horn` (`src/render/pickupMesh.ts`) and the `things`
  family's list (`src/render/worldProps.ts`) at it.

## 12. The taser (W3-B, requested 2026-11-02)

**Done 2026-11-02** (`blender/generators/pickups.py`; `PICKUP_MODELS` and the `things`
list point at the crates). The brief, as asked:

The taser weapon is in the game ([*Driving and combat*](systems/driving-and-combat.md), the taser)
with nothing in the hand and the ammo box standing in for its crate. The
held model swaps in by name; the crate needs a one-line code change:

- **`weapons.glb` root `taser`** (same grip/`muzzle` contract as the
  pistol, §1/§8): a stubby yellow-and-black pistol shape ~0.18 m long,
  a square cartridge on its nose, held one-handed in the pistol's `Aim`
  pose; `muzzle` at the cartridge's face, where the wires leave (the code
  guesses 0.17 m ahead, 0.05 m up). ≤ 120 tris. No wires or darts: the
  game draws those as streaks.
- **`pickups.glb` root `crate_taser`**: the gun crate with a taser on the
  lid (the game rings it electric blue, `#7f8cff`); then point
  `PICKUP_MODELS.taser` (`src/render/pickupMesh.ts`) and the `things`
  family's list (`src/render/worldProps.ts`) at it.

## 13. The stinger (W3-B, requested 2026-11-02)

**Done 2026-11-02** (`blender/generators/pickups.py`; `PICKUP_MODELS` and the `things`
list point at the crates). The brief, as asked:

The stinger is in the game ([*Driving and combat*](systems/driving-and-combat.md), the stinger).
The strip on the road is built in code (`src/render/stingerLook.ts`) and
needs no model; nothing shows in the hand and the ammo box stands in for
its crate:

- **`weapons.glb` root `stinger`**: the strip folded up, a black block
  ~0.3 × 0.1 × 0.1 m with yellow hinge blocks, carried in one hand like the
  grenade (thrown, so no `muzzle`). ≤ 120 tris.
- **`pickups.glb` root `crate_stinger`**: the gun crate with a folded strip
  on the lid (the game rings it steel, `#cfd8e6`); then point
  `PICKUP_MODELS.stinger` (`src/render/pickupMesh.ts`) and the `things`
  family's list (`src/render/worldProps.ts`) at it.

## 14. The smoke grenade (W3-B, requested 2026-11-02)

**Done 2026-11-02** (`blender/generators/pickups.py`; `PICKUP_MODELS` and the `things`
list point at the crates). The brief, as asked:

The smoke grenade is in the game ([*Driving and combat*](systems/driving-and-combat.md), the smoke
grenade) with nothing in the hand and the grenade crate standing in for its
crate. The cloud is particles and needs no model.

- **`weapons.glb` root `smoke_grenade`**: a grey-green cylinder canister
  ~0.15 m tall with a lever and pull ring on top, held like the grenade
  (thrown, so no `muzzle`). ≤ 120 tris.
- **`pickups.glb` root `crate_smoke`**: the grenade crate with a smoke
  canister on the lid (the game rings it pale grey, `#b8c4cc`); then point
  `PICKUP_MODELS.smoke` (`src/render/pickupMesh.ts`) and the `things`
  family's list (`src/render/worldProps.ts`) at it.

## 15. The sticky charge (W3-B, requested 2026-11-02)

**Done 2026-11-03** (`sticky_charge` in `blender/generators/pickups.py`, `charge_stuck` in
`props.py`; `chargeLook.ts` still to switch over, see the §15 notes at the end). The brief, as asked:

The sticky charge is in the game ([*Driving and combat*](systems/driving-and-combat.md), the
sticky charge) with code-built stand-ins: the held brick in
`src/render/heldWeapons.ts` (`STAND_INS`) and the charge stuck to a car or
lying on the road in `src/render/chargeLook.ts`. Both swap for models:

- **`weapons.glb` root `sticky_charge`**: a dark grey brick ~0.16 × 0.07 ×
  0.11 m (long side across, local X), a band of buff tape round it, a small
  red detonator box on top with a stubby aerial, carried in one hand like
  the grenade (thrown, so no `muzzle`). ≤ 120 tris. It replaces the
  stand-in by name; nothing else to change.
- **`props.glb` root `charge_stuck`**: the same charge as it sits on a car,
  flat on its base at y = 0, the red box's top face a separate material
  ending `_glow` (the game blinks a red light over it, so the face only
  needs to read as the lamp), ≤ 80 tris. The game draws it 3× life size
  so it reads on a roof from the camera's height at 852×340; keep the
  silhouette chunky (no thin wires). Code side: draw `chargeLook`'s
  instances from the prop instead of `chargeGeometry()`, keeping one
  instanced mesh.
- **No crate.** The sticky charge is a story reward (RIBBON CUTTING) and a
  shop item, never in the street, so it has no `crate_charge`
  (`PICKUP_MODELS.charge` points at `crate_grenade` only to fill the
  table).

### §15 notes (2026-11-03, the sticky charge, debris panels, Pike's coat)

_Branch `blender/sticky-charge` off main 0.21.1, local Blender 5.2.3. `check_assets.py`
now also fails if `weapons.glb` has no `sticky_charge` root, `props.glb` no `charge_stuck`,
or `charge_stuck` no `*_glow` material. Only weapons.glb, props.glb, debris.glb and pike.glb
were rebuilt; every other root, bone, clip and empty in them is unchanged._

**`weapons.glb` root `sticky_charge`** (48 tris, `muzzle` = 0):
- Built life size and held 1.4× (`HELD_SCALE`, as the grenade is 1.7× and the smoke grenade
  1.6×), so in the hand it's 0.224 across (X) × 0.098 high × 0.154 deep (Z).
- Origin at the brick's centre, the middle of the fist, as `grenade` has it. The buff tape band
  is at x −0.042, the red detonator box at x +0.045 on top (its top 0.091 above the origin), and
  a stubby black aerial at its back corner reaching 0.15 up.
- Materials (all fixed colour): `charge_body` (dark grey, 64/68/72), `tape`, `red`, `black`.
- It replaces the stand-in by name with no code change: checked in game, the held batch's
  charge slot is 144 vertices from the GLB, not the stand-in's 72. `STAND_INS.charge` in
  `heldWeapons.ts` can go.

**`props.glb` root `charge_stuck`** (44 tris), life size, for the game to draw at 3×:
- Origin at the base centre, flat on y = 0, long side across (X), as `chargeGeometry()` was.
  The brick is 0.16 × 0.07 × 0.11 and the tape band sits at x −0.03.
- The red detonator box (`charge_box`) is 0.05 × 0.055, centred at **x +0.032, z 0**, from
  y 0.07 to 0.10. Its top face is the separate material **`charge_glow`** (255/70/50).
  At SCALE 3 that face is at (+0.096, 0.30, 0) in the charge's frame: `drawGlows` puts the
  blinking light at x, z (the centre) and y + 0.3045, so the height is right; offset it +0.096
  along the charge's local X (rotated by its yaw) to sit on the box.
- A chunky `dark` aerial stub (0.014 square) reaches y 0.13 behind the box. No wires.
- The brick and tape keep their undersides because `chargeLook` tumbles the same mesh in
  flight. The detonator and stub have none.
- Other materials: `charge_body`, `charge_tape` (buff), `charge_box` (red), `dark`. All are fixed
  colour, and none of them hits a special case in `surfaceFor`.

**Code side, to use it** (`src/render/chargeLook.ts`):
- Build the `InstancedMesh` from `charge_stuck` instead of `chargeGeometry()`. Merge its
  parts into one geometry with a vertex colour per material, as `heldWeapons` does, taken
  about the root's own origin (roots sit side by side in props.glb). Keep one instanced mesh,
  the stingers' material and `SCALE` 3. Fall back to `chargeGeometry()` until the GLB loads.
- If the `charge_glow` face should be drawn lit rather than flat red, tag its vertices (as
  `aSurf` does for props). The game's blinking glow sprite over it may be enough on its own.
- Don't add `charge_stuck` to any `worldProps` family list: it's only drawn by `chargeLook`.
- `BRICK` (shadow and glow sizing) still matches the model.

**`debris.glb` `panel_a` / `panel_b` / `panel_c`** (34 / 38 / 34 tris, were 18–22):
- Each keeps its torn `paint` sheet. Along the sheet's longest outline edge it now has a `trim`
  lip, 0.1 m high, 0.025 thick and leaning out, like the flange round a wheel arch or door shut.
- They tumble with an L-shaped profile instead of as flat chips, and the dark lip gives the
  chip an edge at night.
- Origins are still at the chunk centre, and the only materials are `paint` and `trim`.

**`pike.glb` coat** (528 → 568 tris, still the 8 bones, no vertex weights):
- Only the coat's top (hip_z − 0.12 to hip_z + 0.11) is still rigid on `hips`.
- The skirt below is split down the middle into `pike_skirt.L` / `pike_skirt.R`, rigid on
  `leg.L` / `leg.R`. Each half is an 8-sided half-frustum from 0.14 m to hip_z − 0.03, closed by
  a flat face at x = 0. They overlap the top by 0.09 m, so no gap opens when a leg swings.
- **Ride:** the skirt now lies forward along the thighs and no longer hangs through the bike.
- **Idle:** the same octagonal ankle-length silhouette from above as before.
- **Walk:** the two halves part with the legs at the contact poses, like coat-tails, which
  makes his outline longer from above rather than less coat-like.
- Run, Fall, Down, Arrested and Cower carry the halves with the legs too. In Arrested and
  Cower they lie back along the ground with the legs, which reads as a coat spread behind him.

### Code side integrated: §15 (0.21.2, 2026-11-03)

`chargeLook.ts` draws `charge_stuck` once props.glb is in (the code brick until then), one
instanced mesh as before, with the blinking light moved 0.096 m along the charge's local X
onto the detonator box (checked in game at headings 0°, 90° and 180°). `charge_glow` is drawn
flat; the blinking sprite over it is the light. `STAND_INS.charge` is gone from
`heldWeapons.ts`. The debris panels and Pike's coat needed no code change.

## 16. Low Key, the island (requested 2026-12-08)

Low Key is the second map ([*Low Key*](systems/low-key.md); chosen on the
title screen, `?world=lowkey` to jump straight in): an island town on
curved roads, Curbside's neon over a Florida Keys palette (pastel walls,
palms, piers, a marina, a lighthouse, sand). Everything on it is drawn in
code today: the buildings, boats and lighthouse are shaded boxes
(`src/render/island/islandBuildings.ts`), the kerbside reuses the city's
`palm` and `streetlamp`, and the shark is one code-built fin
(`src/render/island/sharkFin.ts`). These models are what would lift it
most, in priority order.

Same contract as §3 and §10 unless an entry says otherwise: one root per
model, origin on the ground (or the waterline for anything afloat) at the
middle of the footprint, game +Z is the **front**, Y up, metres, flat
colours, no textures, `_glow` material suffix for faces lit at night.
Kerbside models join the `street` family (`props.glb`), so the §10 budgets
apply: ≤ 60 tris for small, frequent ones.

**Code side.** Unlike §10, most of these have no stand-in of the same name
yet, so a root does not appear in the game by itself: each entry names the
hook the code side will switch over once the model is in. Please add the
roots in any order; the code side picks them up as they land.

Afloat and on the water (`island.glb`, a new file; one root per model):

- **`boat_skiff`**: a 5 m open fishing skiff, white hull with a teal or
  coral stripe (`stripe_*`), outboard at the back (−Z), a centre console.
  Waterline at y = 0, ~0.5 m freeboard. ≤ 300 tris. Replaces the hull and
  cabin boxes for `island.boats` with `length < 7`.
- **`boat_cruiser`**: a 9 m cabin cruiser, white with a dark band of
  windows (`window_glow`), flybridge rail. ≤ 600 tris. `island.boats` with
  `length ≥ 7`.
- **`shark`**: a 3 m reef shark, slate grey above, pale below, mouth shut,
  posed swimming (a gentle S-bend). Origin at the dorsal fin's root, the
  fin breaking the surface at y = 0 (the body below it, under the water).
  ≤ 400 tris. Replaces `SharkFin`'s mesh (`sharkFin.ts`; the game raises and
  lowers it with `show`, so only the fin need clear the water). A bone
  `tail` (root, `spine`, `tail`) if it's cheap; the code can wag it.
- **`buoy`**: a red-and-white channel marker buoy, ~1.4 m above the water,
  a small light on top (`lamp_glow`). ≤ 120 tris. New: dotted along the
  causeways and off the pier ends.

On the shore and the beach (`props.glb`, `street` family):

- **`beach_umbrella`**: a 2.4 m tilted umbrella, striped canopy (`stripe_*`
  in two of: coral, teal, yellow), white pole. ≤ 60 tris.
- **`beach_lounger`**: a 2 m sun lounger, white frame, a coloured cushion.
  ≤ 60 tris.
- **`lifeguard_tower`**: a raised hut on legs, ~4 m to the roof, a ramp
  down the front (+Z), red cross on the side, a flag. ≤ 300 tris. One or
  two on the beach; people will stand on it later.
- **`flame_tree`**: a royal poinciana: a short trunk, a wide flat umbrella
  crown ~7 m across of red-orange blossom (two or three shades), some green
  showing. ≤ 400 tris (it's few and big). New: in house yards and the
  boulevard's median.
- **`power_pole`**: a 9 m wooden utility pole with one crossarm, three
  insulators, and a transformer can on some (`power_pole_transformer` as a
  second root). Origin at the foot; the crossarm across local X. ≤ 120
  tris each. The poles are in the game now with a box stand-in
  (`STAND_INS.power_pole`, `src/render/propStandIns.ts`), so this root
  swaps in by name with no code change. The wires are drawn in code
  (`render/island/powerLines.ts`) from the insulator tips, `WIRES` in
  `world/islandPower.ts` (matched to the model's `wire_*` empties, see the
  §16 notes).
- **`pier_lamp`**: a short nautical lamp post for the pier ends, ~3 m, a
  caged glass head (`lamp_glow`). ≤ 80 tris. Replaces `streetlamp` on the
  piers (the pools of light on the water are already code-drawn).
- **`traffic_signal_island`**: a span-wire signal: a single yellow
  three-light head hanging from a wire, ~5.5 m up, lenses as
  `signal_red_glow`, `signal_amber_glow`, `signal_green_glow` (the code
  lights one at a time). ≤ 120 tris. Low Key's junctions draw only the
  lights' glows today (`src/render/island/signalGlows.ts`).
- **`flag_string`**: a sagging string of triangular used-car-lot pennants,
  10 m long between two short poles, alternating red, yellow, blue.
  ≤ 120 tris. For the USED CARS lot and the respray shop.

Landmarks (`props.glb`, `landmarks` family):

- **`lighthouse`**: a 22 m tapering white tower with a red band, a
  gallery rail at the top and a glass lantern room (`lantern_glow`; the
  code sweeps the beam). Footprint ~6 m. ≤ 800 tris. Replaces the
  lighthouse box (`islandBuildings.ts`, `KIND.lighthouse`).
- **`pier_ramp`**: a wooden stunt ramp for the end of a pier: planks over
  a frame, 6 m long, 3.2 m wide, rising to a 1.6 m lip at the front (+Z),
  the same footprint as `ramp` so it drives the same. ≤ 200 tris. For the
  jump off a pier into the sea.

### §16 notes (2026-12-08, Low Key's models; branch `blender/low-key`)

All fifteen roots are in. `npm run assets` builds them (new generator
`blender/generators/island.py`; the shore and landmark roots are in
`props.py`), and `python3 blender/check_assets.py` now checks their budgets, the
required roots, the `*_glow` faces, the wire anchors and the shark's bones.

| root | file | tris | budget |
|---|---|---|---|
| `boat_skiff` | island.glb | 152 | 300 |
| `boat_cruiser` | island.glb | 224 | 600 |
| `shark` | island.glb | 180 | 400 |
| `buoy` | island.glb | 100 | 120 |
| `beach_umbrella` | props.glb | 28 | 60 |
| `beach_lounger` | props.glb | 50 | 60 |
| `lifeguard_tower` | props.glb | 202 | 300 |
| `flame_tree` | props.glb | 278 | 400 |
| `power_pole` | props.glb | 76 | 120 |
| `power_pole_transformer` | props.glb | 114 | 120 |
| `pier_lamp` | props.glb | 72 | 80 |
| `traffic_signal_island` | props.glb | 92 | 120 |
| `flag_string` | props.glb | 68 | 120 |
| `lighthouse` | props.glb | 440 | 800 |
| `pier_ramp` | props.glb | 166 | 200 |

Things the code side needs to know:

- **New material names** that `surfaceFor` (propModels.ts) doesn't know yet, so
  they draw plain until mapped: `lamp_glow` (buoy, pier lamp), `window_glow`
  (cruiser), `lantern_glow` (lighthouse), `signal_red_glow` /
  `signal_amber_glow` / `signal_green_glow` (the span-wire signal: light one at a
  time). The lit colours are the `lamp` / `light_*` ones, except `window_glow`,
  which is a dark glass blue by day, as asked; give it a warm colour when it's lit.
  `stripe_coral`, `stripe_teal` and `stripe_yellow` already read as `SURF.sign`.
- **Lit faces from above.** The buoy's lantern and the pier lamp have a lit top
  (the camera mostly looks down), like the streetlamp's `toplens`. The
  lighthouse's lantern is under its red cap, so overhead it's the beam that
  reads; the glass shows from the angled view.
- **Power poles.** The empties `wire_l`, `wire_c` and `wire_r` are at the
  insulator tips on both roots (the centre insulator stands on the pole top,
  9.24 m; the outer ones on the crossarm at x ±1.05, 8.68 m). Blender exports a
  second set as `wire_l.001`; `strip_name_suffixes` (blender/lib/common.py)
  renames them back after export, so each root has the plain names. The
  transformer can hangs on the −Z side (game, the back) at ~7 m.
- **Shark.** The root is the armature `shark` (bones `root` > `spine` >
  `tail`, as pigeon.glb's rig does), with rigid parts on the bones: the
  tailstock, the caudal fin and the second dorsal on `tail` (its head is at
  game z −0.85, y −0.25), everything else on `spine`. The S-bend is in the
  mesh, so a wag of ±15° about `tail`'s vertical axis reads well. The dorsal fin
  is the stand-in's: root at the origin, 0.95 m up, raked back. The upper lobe
  of the caudal fin comes up to the waterline.
- **Afloat:** all four have their waterline at y = 0. The skiff and cruiser
  hulls go 0.3 m and 0.7 m under it; the buoy's float 0.3 m.
- **`traffic_signal_island`** has a 4 m stub of wire along X at 6.1 m, with the
  head (0.92 m tall) centred at 5.5 m. Its lenses face the front (+Z), and the
  same three colours are on the head's top for the overhead view. One head faces
  one way: for a junction, use one per approach, or turn it to the axis that's
  green.
- **`pier_ramp`** has `ramp`'s footprint and lip (6 × 3.2 m, 1.6 m at +Z), in
  planks with the top plank in `hazard`. It isn't `ramp` paint, so it draws
  without the deck chevrons.
- **`flame_tree`:** the crown is ~7 m across and tops out at ~4.7 m. Most of
  it sits 3.0–4.0 m up, so it overhangs a sidewalk and the cars under it. It's
  in the `trees` family's spirit, but §16 asked for `street`; either works.
- **`lighthouse`:** 22 m to the vent; the lantern room is at 18.8–20.8 m
  (centre 19.8), so put the beam's height there rather than at the box's
  `h + 0.6`. The plinth is 6 m across, and the door faces +Z.
- **`lifeguard_tower`:** the deck is at 1.8 m. The ramp comes down the front
  on the +X half to y = 0 at z ≈ +5.5 (game). The front rail covers only the
  −X half, so people can walk on from the ramp.

**Code side, 0.39.0:** all fifteen are in the game
([*Low Key*](systems/low-key.md), *Set dressing*): placed by
`world/islandDressing.ts`, the glow materials mapped in `surfaceFor`
(`window_glow` as its own `SURF.window`; the span-wire lenses as
`SURF.lens`, dark glass, lit by glows as the junction runs), the shark's
tail wagging on its bone. Changes to these roots now show up with no code
change, as long as the names, origins and `wire_*` empties stay put.

### Lived-in props (0.54.0, code side; `props.glb`)

Sixteen small roots made by `blender/generators/props.py` for the clutter
pass (docs/systems/world.md *Lived-in clutter*), all in the `street`
family; budgets in `check_assets.py` (`LIVED_IN`). `paint` takes the
instance tint (cooler, surfboards, kayak, bicycle). The kayak lies along
+Y (game −Z), the hedge along X (2.8 m), the bike along Y.

| root | tris | | root | tris |
|---|---|---|---|---|
| `shrub` | 56 | | `pallets` | 90 |
| `shrub_flower` | 138 | | `lawn_flamingo` | 64 |
| `hedge` | 24 | | `cooler` | 30 |
| `palmetto` | 52 | | `surfboards` | 40 |
| `agave` | 42 | | `kayak` | 40 |
| `potted_plant` | 70 | | `lawn_chairs` | 88 |
| `trash_bags` | 76 | | `lobster_traps` | 76 |
| `cardboard_boxes` | 60 | | `bicycle` | 58 |

Seven more for the signs and ornaments (`SIGNS_AND_ORNAMENTS`), facing −Y
(game +Z, toward the road): `stop_sign` 54 (plate leant back 55°, no
blades), `street_sign` 36 (two name blades crossed on a 3.1 m pole),
`mailbox_post` 58 (box and roof are `paint`), `yard_sign` 40 (leant back
40°), `garden_gnome` 62, `bird_bath` 99, `wishing_well` 76.

## 17. Northridge, the forest (requested 2026-12-10)

Northridge is the third map ([NORTHRIDGE.md](NORTHRIDGE.md)): a mountain
valley about 2 × 2 km, evergreen forest with homes and businesses spread
along gravel and dirt roads, a small town on the highway, a ring of
mountains all round and a bridge north over a gorge. The look is a
Pacific Northwest logging town under Curbside's neon: dark blue-green
firs, warm cedar, orange-barked pines, grey granite with lichen, cabins
in dark stain, barn red, tin roofs in green and rust, cream trim.

**Another agent picks these up.** It checks in from time to time, builds
whatever is next in the priority order and commits it on its own branch
(e.g. `blender/northridge`, off `main`), keeping to `blender/`,
`public/assets/` and this file. Add a *§17 notes* section below as roots
land (tris, origins, anything the code needs to know), as §16 did. Add the
budgets to `check_assets.py` (a `NORTHRIDGE` table, as `LOW_KEY_ISLAND`).

**Same contracts as §3, §10 and §16** unless an entry says otherwise: one
root per model, origin on the ground at the middle of the footprint (a
tree: the foot of its trunk), game +Z is the front, Y up, metres, flat
colours, no textures, no faces nobody sees (bottoms, the underside of a
crown). Lit at night: `window_glow`, `lamp_glow` (already mapped), and two
new names the code side will map: `fire_glow` (flickers: campfires, the
burner) and `eye_glow` (animals' eyes, which shine in headlights).
`paint` takes the instance's tint; `hazard` catches the light. Words are
modelled in strokes, as FIRE on the firehouse's roof.

**Files.** Everything new goes in **`forest.glb`** (new generator
`blender/generators/forest.py`, added to `GENERATORS`), except the
vehicles (`vehicles.glb`) and the crow (`crow.glb`, like `pigeon.glb`).
forest.glb loads on Northridge only, beside props.glb (as island.glb does
on Low Key), so it costs the other maps nothing.

**Families** (one draw each, whatever the count; [world.md](systems/world.md)
*Families*): trees in a new **`forest`** family (sways in the wind; leaves
are found by colour, so keep crowns **green-dominant**, G above R × 1.1,
and trunks, rock and wood not); undergrowth, rocks under 2 m, logs and
kerbside in `street`; big rocks, cliffs, buildings and the junkyard's big
pieces in `landmarks`; animals in `things`. Nothing that isn't a tree goes
in `forest` (a sway bends anything tall, moss and all).

**Heights are game scale, not real.** The camera is 20–24 m up on foot on
the phone and 26–58 m driving, looking straight down; a 12 m tree near the
player already reaches halfway to the lens and leans hard toward the
screen's edge. Keep to the heights below (real firs are three times that).

**Budget on the iPhone.** The forest family's share of a frame is
**100k triangles** at the worst spot (dense forest, driving, about 900
instances in view); the scatter keeps the mix under it, and swaps in the
`_far` versions while the camera is high. Undergrowth, rocks, logs and
kerbside together about 25k; landmarks about 10k; animals 2k. Each entry
says how many are on screen at most.

**Stand-ins.** The map is built before the models land: each entry names
what draws until its root is in. A root swaps in by name with no code
change once the code side has wired its hook.

**Priority order**: 1 the evergreens (`fir`, `spruce`, `pine`,
`fir_young`, `fir_stand` and the `_far` three); 2 rocks, logs, stumps and
undergrowth; 3 deer; 4 the junkyard; 5 kerbside; 6 the mountain foot; 7
the town's, mill's and farm's pieces; 8 the other animals and the crow;
9 the other trees; 10 vehicles and the extras.

### 17.1 Trees (`forest.glb`, `forest` family)

Trunk at the origin; crowns in tiers or tufts with ragged edges, so they
read as conifers from straight above (a star or a ragged disc, darker
between the tiers) and from the angled view (a spire). Two tones per crown,
a lighter top. Code hook: `world/forest.ts` (new) scatters them over the
map's forest grounds at load; drawn by `FOREST_FAMILY`
(`render/worldProps.ts`); trunks solid (0.8 m). Stand-ins: `tree_tall` at
×1.7 for every conifer and stand (a stand as five of them), `tree_round`
at ×1.4 for the aspen.

| Root | Size W × H (m) | Look | Tris | On screen |
|---|---|---|---|---|
| `fir` | 4.5 × 9.5 | Douglas fir: 4 drooping tiers, dark blue-green, trunk showing below 1.5 m | ≤ 160 | 150 |
| `spruce` | 2.8 × 8 | narrow spire: roadsides, the mountains' slopes | ≤ 100 | 80 |
| `pine` | 5 × 10 | ponderosa: 3–4 clumpy tufts on a tall orange-brown trunk, bare below 4 m | ≤ 160 | 60 |
| `fir_young` | 2 × 3.5 | sapling: verges, clearings, clear-cuts | ≤ 50 | 60 |
| `fir_stand` | 13 × 6–10 | six firs of mixed heights on one footprint, origin in the middle, crowns overlapping into one ragged mass: the deep forest | ≤ 480 | 80 |
| `fir_far` | as `fir` | one 8-sided double cone in the crown's colours and a trunk stub | ≤ 30 | (swaps) |
| `pine_far` | as `pine` | the same for the pine | ≤ 30 | (swaps) |
| `stand_far` | as `fir_stand` | its crowns as six low cones | ≤ 120 | (swaps) |
| `cedar` | 5 × 9 | western red cedar: drooping yellow-green sprays, a flared red-brown trunk | ≤ 180 | 40 |
| `fir_tall` | 5.5 × 12 | old growth, a broken top: set back from the roads | ≤ 200 | 30 |
| `aspen` | 3.5 × 7 | white trunk with black marks, round yellow-green crown (the stands by the meadows) | ≤ 120 | 30 |
| `snag` | 1 × 8 | dead standing tree, silver-grey, a few broken stubs, no crown | ≤ 60 | 10 |
| `pine_stand` | 14 × 7–10 | four pines and saplings | ≤ 400 | 30 |
| `spruce_stand` | 10 × 6–8 | five spires | ≤ 320 | 30 |

A `_far` root keeps its near model's footprint and height, so the swap
doesn't jump.

### 17.2 Undergrowth, logs and stumps (`forest.glb`, `street` family)

Drawn only, except the logs (solid boxes). Hook: `world/forest.ts`, round
the trees and along the road edges. Stand-ins: `shrub`, `hedge` and
`palmetto` from props.glb, a brown box for logs and stumps.

| Root | Size (m) | Look | Tris | On screen |
|---|---|---|---|---|
| `fern` | 1.2 across, 0.6 | 6–8 fronds radiating, bright green: a star from above | ≤ 40 | 80 |
| `salal` | 1.5 across, 0.9 | low glossy dark-green mound | ≤ 50 | 40 |
| `tall_grass` | 1 across, 0.8 | a clump of pale seed heads (meadows, verges) | ≤ 24 | 60 |
| `wildflowers` | 2 across, 0.5 | lupine purple and paintbrush red on stems over a green tuft | ≤ 40 | 20 |
| `log_fallen` | 8 × 0.7 | along Z, mossy top, a root wad at one end | ≤ 80 | 15 |
| `log_short` | 4 × 0.5 | a cut length, pale rings at the ends | ≤ 50 | 15 |
| `stump` | 0.9 × 0.6 | jagged broken top | ≤ 40 | 25 |
| `stump_cut` | 1 × 0.5 | flat saw-cut top, pale with rings (clear-cuts, the mill) | ≤ 30 | 25 |

### 17.3 Rocks (`forest.glb`)

Granite grey in two tones (lit tops lighter, so they read against the
dark forest floor), pale lichen spots, olive moss on some tops. Faceted
and irregular; no two sides alike so a turn makes a new rock. Hook:
`world/forest.ts`, scattered and in clusters at the mountains' foot.
Stand-in: a grey box.

| Root | Size (m) | Family | Tris | On screen |
|---|---|---|---|---|
| `boulder_s` | 0.9 | `street`, drawn only | ≤ 24 | 40 |
| `boulder_m` | 1.8 | `street`, solid | ≤ 40 | 25 |
| `boulder_l` | 3.5 | `landmarks`, solid | ≤ 80 | 10 |
| `rock_cluster` | 4 across, three boulders | `landmarks`, solid | ≤ 100 | 10 |
| `rock_slab` | 6 × 4 × 0.8, a flat outcrop | `landmarks`, drawn only | ≤ 60 | 6 |

### 17.4 The mountains' foot (`forest.glb`, `landmarks`)

The mountain ring itself is drawn in code (a height-field skirt, shaded
rock, scree, painted forest and snow by height and slope;
[NORTHRIDGE.md](NORTHRIDGE.md) *The mountain ring*), with a solid wall
along its foot. These dress the foot where the player comes close, so the
edge reads as crags rather than a smooth slope. Hook: `world/mountains.ts`
(new), every ~18 m along each mountain ground's edge, facing in. Stand-in:
none needed (the skirt alone).

| Root | Size W × D × H (m) | Look | Tris | On screen |
|---|---|---|---|---|
| `cliff_face` | 20 × 6 × 7 | a rock wall section along X, its face to +Z (the valley), a mossy ledge and broken top; ragged ends so neighbours overlap 2 m; back and bottom open | ≤ 300 | 8 |
| `cliff_face_b` | 20 × 6 × 5 | the same, lower and more broken | ≤ 300 | 4 |
| `talus` | 10 × 8 × 1.5 | a fan of boulders spilling from a cliff's foot | ≤ 160 | 6 |
| `crag` | 6 × 6 × 12 | a rock spire, for spurs and the pass | ≤ 160 | 2 |

Keep them low: within 40 m of the foot nothing in the ring stands over
~12 m, or it fills the screen from the camera on foot.

### 17.5 Town, mill and farm pieces (`forest.glb`, `landmarks`)

The cabins, houses, the general store, diner, lodge, bar, police station,
clinic, ranger station and school are the code's lots (the code side adds
log siding, stone chimneys, porches, false fronts and steep tin roofs).
Models only for shapes a box lot can't make. Hook: placed from the map
file's props (a hand-laid list in the generator). Stand-in: a box in the
model's main colour, or nothing.

| Root | Size W × D × H (m) | Look | Tris | On screen |
|---|---|---|---|---|
| `gas_canopy` | 14 × 8 × 5 | flat canopy on four posts, white top with a coloured fascia (`stripe_gas`), underside `lamp_glow`; pumps not included | ≤ 160 | 1 |
| `gas_pump` | 0.8 × 0.5 × 1.8 | pump with a `screen`, a hose loop | ≤ 40 | 4 |
| `church_steeple` | 4 × 4 × 14 | white board tower, louvred belfry, a spire; stands against a church lot's front | ≤ 160 | 1 |
| `water_tower` | 7 × 7 × 16 | tank on four braced legs, conical roof, NORTHRIDGE in strokes on the tank's front | ≤ 240 | 1 |
| `welcome_sign` | 6 × 1 × 3 | routed board WELCOME TO NORTHRIDGE on two stone piers, leant back 40° (as `yard_sign`) | ≤ 200 | 1 |
| `sawmill` | 30 × 14 × 8 | open-sided shed, rusty tin roof (`booth_roof`, so the code cuts it while you're inside), a saw line and conveyor out the −X end | ≤ 400 | 1 |
| `wigwam_burner` | 9 × 9 × 14 | rusted steel cone, mesh dome cap, a `fire_glow` grille band near the foot | ≤ 160 | 1 |
| `log_deck` | 12 × 6 × 3 | logs stacked along X, ends as pale discs | ≤ 160 | 6 |
| `lumber_stack` | 6 × 2.4 × 2 | sawn planks in layers with stickers, pale yellow | ≤ 40 | 10 |
| `barn` | 12 × 18 × 9 | red gambrel barn, white trim, X-braced doors at +Z, a hay-loft door, dark tin roof | ≤ 300 | 2 |
| `silo` | 4 × 4 × 13 | galvanised, a domed cap, a ladder cage | ≤ 120 | 2 |
| `hay_bale` | 1.6 × 1.6 × 1.4 | round bale, pale gold, lying along X (`street`) | ≤ 40 | 10 |

### 17.6 The junkyard (`forest.glb`)

The tow trucks' yard (the content's `yard` place) on the mill side: a
fenced gravel lot of stacked and rusting cars and a crusher. Hook: placed
round the yard place from the map file. Stand-ins: wrecked `sedan`s parked
and charred, `tyres` and `old_fridge` from props.glb.

| Root | Size W × D × H (m) | Family | Look | Tris | On screen |
|---|---|---|---|---|---|
| `car_stack` | 2 × 4.5 × 2.6 | `landmarks` | three flattened cars stacked, each a slab in a different faded colour with dark window bands and rust | ≤ 120 | 20 |
| `car_wreck` | 1.9 × 4.5 × 1.3 | `landmarks` | a rusted shell on its rims, doors and bonnet missing; body `paint` (the instance's faded colour) | ≤ 150 | 10 |
| `car_crusher` | 8 × 3 × 3.5 | `landmarks` | yellow press with its lid raised, a control cab, hydraulic rams | ≤ 200 | 1 |
| `scrap_pile` | 6 × 5 × 2.5 | `landmarks` | heap of rusty panels, wheels and pipe | ≤ 120 | 3 |
| `chainlink_fence` | 4 × 0.1 × 2.2 | `street` | a section along X: posts, top rail, the mesh as a mid-grey panel, two strands of barbed wire | ≤ 30 | 20 |
| `yard_gate` | 8 × 0.3 × 2.6 | `street` | double gate with a board reading SALVAGE in strokes | ≤ 120 | 1 |

### 17.7 Kerbside (`forest.glb`, `street` family)

Along the gravel and dirt roads, the highway and the yards. Hook: placed at
load along the roads (the clutter's way, `world/islandClutter.ts`), or from
the map file. Front faces the road (+Z) unless said. Knockables are
marked K. Stand-ins: `mailbox_post` for the mailboxes, `bollard` for the
posts, `work_barrier` for the rails, nothing for the rest.

| Root | Size W × D × H (m) | Look | Tris | On screen |
|---|---|---|---|---|
| `delineator` | 0.1 × 0.1 × 1.2 | white post, an amber reflector (`hazard`) | ≤ 12 | 30 |
| `split_rail_fence` | 3 × 0.3 × 1.2 | weathered grey rails between posts, along X (K) | ≤ 30 | 40 |
| `guard_rail` | 4 × 0.3 × 0.8 | galvanised W-beam on posts, along X (solid) | ≤ 40 | 30 |
| `mailbox_rural` | 0.3 × 0.6 × 1.2 | round-topped box on a wooden post, red flag up; box `paint` (K) | ≤ 40 | 10 |
| `mailbox_row` | 1.8 × 0.6 × 1.2 | four of them on a plank, where a dirt road meets the highway (K) | ≤ 100 | 3 |
| `deer_sign` | 0.9 × 0.1 × 2.4 | yellow diamond, a leaping deer in black strokes, leant back 55° (as `stop_sign`) (K) | ≤ 40 | 3 |
| `wood_sign` | 2 × 0.2 × 1.8 | routed board on two posts (trailheads, the campground); board leant back 40° | ≤ 40 | 6 |
| `log_pile` | 2.4 × 0.8 × 1.2 | firewood stack, ends as pale discs | ≤ 50 | 15 |
| `bear_bin` | 1.2 × 0.8 × 1.2 | brown steel bear-proof bin (K) | ≤ 40 | 6 |
| `picnic_table` | 1.8 × 1.6 × 0.8 | weathered boards (K) | ≤ 40 | 6 |
| `tent` | 2.2 × 2.4 × 1.4 | dome tent, fly in `paint` | ≤ 40 | 6 |
| `campfire` | 1.4 across | ring of stones, crossed logs, `fire_glow` embers | ≤ 40 | 4 |
| `outhouse` | 1.2 × 1.2 × 2.4 | board shack, a crescent moon cut in the door (solid) | ≤ 40 | 2 |
| `chainsaw_bear` | 0.8 × 0.8 × 1.6 | a carved wooden bear standing on a stump (K) | ≤ 80 | 4 |

### 17.8 Wildlife (`forest.glb`, `things` family; `crow.glb`)

**Contract: the dog's (§8 item 8), not §1's.** Rigid, no rig: a standing
root `<a>` and a mid-stride root `<a>_stride` (diagonal leg pairs swung
~30° apart; the game swaps them every half stride), optional extra poses
as named. Life size; origin on the ground between the feet; nose toward
+Z; coat in `paint` (the game tints it per animal), nose, eyes and hooves
a fixed dark colour, and two small `eye_glow` faces at the eyes (they
shine when headlights catch them at night). The silhouette must read from
20–50 m up: antlers, ears, rumps and tails. The game tilts them (grazing,
a startled look) and lays them on their side when a car knocks them over,
so no lying pose. Hook: `systems/wildlife.ts` (new, pure) and
`render/wildlifeLook.ts`, through `things` (no draw added). Stand-ins: the
dog's stand-in from `critterModels.ts`, scaled and tinted (a deer is a dog
at ×2.2 in tan).

| Roots | Size L × H (m) | Look | Tris each | On screen |
|---|---|---|---|---|
| `deer`, `deer_stride`, `deer_graze` (head down) | 1.7 × 1.6 to the ears | doe: tan coat, white rump and tail, big ears | ≤ 150 | 8 |
| `buck`, `buck_stride`, `buck_graze` | as the doe | the doe with a branched rack | ≤ 170 | 3 |
| `elk`, `elk_stride`, `elk_graze` | 2.4 × 2.6 with antlers | dark brown neck and mane, pale body and rump, a wide rack | ≤ 180 | 5 |
| `moose`, `moose_stride` | 3 × 2.6 | very dark brown, long legs, palmate antlers, a bell under the chin | ≤ 200 | 1 |
| `bear`, `bear_stride`, `bear_up` (up on its hind legs, 2 m) | 1.8 × 1 | black bear, tan muzzle, small round ears | ≤ 180 | 1 |
| `raccoon`, `raccoon_stride` | 0.8 × 0.35 | grey, black mask, ringed tail held up | ≤ 80 | 2 |
| `rabbit`, `rabbit_hop` (stretched out mid-hop) | 0.4 × 0.3 | brown-grey, white tail, long ears | ≤ 50 | 6 |
| `owl` (perched, origin at its feet), `owl_fly` (wings spread 1.1 m) | 0.5 tall | brown barred, a big round head, yellow `eye_glow` eyes | ≤ 60 | 1 |

**`crow.glb`**: the pigeon's contract (§8 item 7): a rigid body under the
armature `crow`, bones `wing.L` / `wing.R` with one wing each, folded at
rest, a `Flap` 0.25 s loop; 0.5 m, glossy blue-black, a heavy beak; ≤ 50
tris. Flocks of 3–8 (the town, the junkyard, the mill); a raven is the
same model drawn bigger. Stand-in: the pigeon tinted near black. No hawk
model: the code soars the gull's mesh in brown.

### 17.9 Vehicles (`vehicles.glb`, the car contract of §5 and §9)

Root name = archetype key, the usual material names (`paint`, `glass`,
`headlight`, `taillight`, `tyre`, `trim`, `chrome`, `amber`), front wheels
`<arch>_wheel_FL` / `_FR`, extra axles `_RL2` / `_RR2`, `decals` = 1 on
the cars and trucks. Each needs a `VehicleArchetype` and handling on the
code side.

| Root | Length (m) | Look | Tris | Stand-in |
|---|---|---|---|---|
| `logging_truck` | 14 | cab and log bunks as one rigid body (the game sees it as a row of circles, like the bus), chrome stacks, an `amber` beacon; the logs a child node `logging_truck_load` the code can hide when the load is dropped; three rear axles (`_RL2`, `_RL3`) | ≤ 1,200 | `garbage_truck` |
| `atv` | 2 | quad bike: the bike contract (§9) on four wheels (`atv_wheel_FL/FR/RL/RR`), an `atv_seat` empty at the rider's hips, racks front and back | ≤ 500 | `scooter` |
| `wagon` | 5 | station wagon, wood-panel sides (fixed `wood`), roof rack | ≤ 900 | `sedan` |
| `rv` | 8.5 | motorhome, cream with `stripe_*` bands, an overcab bunk | ≤ 1,000 | `van` |

### 17.10 For the owner's picks (wanted: the owner chose every idea, 2026-12-10)

`lookout_tower` (fire lookout: braced timber legs, stairs, a 4 × 4 m cab at
12 m with `window_glow` all round and a catwalk; ≤ 300), `tunnel_portal`
(concrete portal 16 × 9 m with a dark mouth, set into the cliff; ≤ 200),
`drive_in_screen` (20 × 2 × 12 m on a frame, its face `screen`; ≤ 120),
`chairlift_tower` (a 10 m pylon with a cross-arm, for a ski lift up the
mountains; ≤ 80).

Added with the owner's picks (same contracts):

- **`ski_lodge`** (`landmarks`): an A-frame lodge ~18 × 14 m, steep roof,
  big gable window (`window_glow`), stone chimney, a deck. ≤ 500.
- **`covered_bridge`** (`landmarks`): a red timber covered bridge, 24 m
  long, 6 m wide inside, open ends, a low deck over a dry creek bed.
  Origin at the deck's middle at road height. ≤ 300. The code side makes
  it a bridge deck (stage 2b) and draws the road through it.
- **`mine_entrance`** (`landmarks`): a timbered adit set into a cliff,
  ~5 × 4 m, a dark mouth, ore-cart rails running out, a lantern
  (`lamp_glow`). ≤ 200. A hidden package goes inside.
- **`bigfoot`** (`things`; the dog's rigid two-pose contract, §8): a 2.4 m
  shaggy dark-brown figure mid-stride, a second pose looking over its
  shoulder (`bigfoot_look`). ≤ 300. Rare, seen at dusk at the forest edge.
- **`snowplough`** (`vehicles.glb`): a municipal plough truck, orange cab,
  an angled blade at the front (+Z), a salt hopper, an amber light bar
  (`siren_amber_glow`). Same vehicle contract as the trucks. ≤ 900.
- **`snowmobile`** (`vehicles.glb`): the bike contract (§9), a ski at the
  front and a track at the back instead of wheels; a rider sits astride.
  ≤ 400.
- **`quarry_crusher`** (`landmarks`): a rusty rock crusher and conveyor on
  steel legs over a gravel heap, ~12 m long. ≤ 300. The quarry bowl and
  its ramps are code-drawn (ground and the existing `ramp`).
- **`carving_shop_sign`** (`street`): a wooden sign on two posts with a
  carved bear on top, CHAINSAW ART in strokes. ≤ 120.
- **`snow` look**: no new roots. Snow is code-drawn (a snow layer in the
  ground and crown shaders); keep tree crowns' top faces as their own
  faces so the shader can whiten them by normal.

The water-bomber is code (a shadow and a sound), and hunters are crowd
looks (orange vests and caps in the people batch).


### §17 notes (Northridge's models; branch `blender/northridge`)

Landing in the priority order. New generator `blender/generators/forest.py`
(in `GENERATORS`, so `npm run assets` builds `forest.glb`);
`python3 blender/check_assets.py` checks the `NORTHRIDGE` table's budgets and
requires every root in it (roots join the table as they land).

**Priority 1, the evergreens (2026-12-10): done.**

| root | tris | budget | footprint W × H (m) |
|---|---|---|---|
| `fir` | 130 | 160 | 4.5 × 9.5 |
| `spruce` | 98 | 100 | 2.8 × 8 |
| `pine` | 138 | 160 | 4.9 × 10 |
| `fir_young` | 44 | 50 | 2 × 3.5 |
| `fir_stand` | 468 | 480 | 13 × 6.2–10 |
| `fir_far` | 22 | 30 | 4.5 × 9.5 |
| `pine_far` | 22 | 30 | 4.8 × 10 |
| `stand_far` | 96 | 120 | 13 × 6.2–10 |

Things the code side needs to know:

- **One mesh per root**, so each tree is a single node under its root (the
  family can merge it straight in).
- **Leaf colours.** Crowns use `fir_crown` (38, 92, 70), `fir_crown_light`
  (72, 134, 92), `fir_crown_dark` (22, 60, 50), `spruce_crown` (40, 88, 80),
  `spruce_crown_light` (80, 136, 112), `pine_crown` (58, 102, 52) and
  `pine_crown_light` (92, 134, 64): all green-dominant (G > R × 1.1 in sRGB
  and in linear). Trunks are `bark` (82, 58, 44) and `bark_pine`
  (158, 92, 54), neither green-dominant.
- **No undersides.** The tiers and tufts are open below and the trunks are
  open tubes (no caps), so draw them front-side only from above. From below
  you'd see through them; the camera never goes there.
- **Fir from above** is a ten-point star (long and short tips), lighter in
  the middle where the top two tiers show; the stand's six firs are
  eight-point stars whose crowns overlap into one mass, ~13 m across.
  `fir_stand` and `stand_far` share their six trunk spots, so the swap
  doesn't move anything.
- **Trunks for the solid circle:** `fir` 0.27 m radius at the foot, `pine`
  0.28 m, `spruce` 0.13 m; the stand's six trunks are at
  (0, 0), (3.6, −1.8), (−3.4, −2.4), (−2.6, 3.0), (2.8, 3.2) and (4.8, 0.4)
  in game X/Z (Blender's Y flips to game −Z). A 0.8 m solid on each is as
  the brief says.
- **The pine's crown** is six tufts on three limbs, bare below ~4.6 m; the
  limbs are bark (they sway with the crown, which is harmless at 0.09 m).

**Priority 2, rocks, logs, stumps and undergrowth (2026-12-10): done.**
All in forest.glb.

| root | tris | budget | family (per §17.2/17.3) |
|---|---|---|---|
| `fern` | 40 | 40 | `street`, drawn only |
| `salal` | 42 | 50 | `street`, drawn only |
| `tall_grass` | 24 | 24 | `street`, drawn only |
| `wildflowers` | 39 | 40 | `street`, drawn only |
| `log_fallen` | 48 | 80 | `street`, solid |
| `log_short` | 42 | 50 | `street`, solid |
| `stump` | 35 | 40 | `street` |
| `stump_cut` | 28 | 30 | `street` |
| `boulder_s` | 16 | 24 | `street`, drawn only |
| `boulder_m` | 36 | 40 | `street`, solid |
| `boulder_l` | 65 | 80 | `landmarks`, solid |
| `rock_cluster` | 76 | 100 | `landmarks`, solid |
| `rock_slab` | 33 | 60 | `landmarks`, drawn only |

- **Logs lie along game Z**, origin at their middle. `log_fallen`'s root wad
  (2 m across, `root_wad`) stands up at its −Z end (game Z −3.9 to −3.25);
  the cut end is at +Z 4.0. Solid boxes: `log_fallen` 0.75 × 8 (plus the
  wad, 2 × 0.6), `log_short` 0.5 × 4. The side touching the ground is left
  out.
- **Moss, lichen and the lit granite** are their own materials (`moss`,
  `lichen`, `granite_light` on faces looking up; `granite` on the sides), so
  the tops read lighter against the forest floor, as asked. Rocks sit 8% of
  their height into the ground.
- **Cut ends** (`log_short`, `log_fallen`'s top end, `stump_cut`) are
  `wood_end` (pale) with a `wood_ring` band.
- `wildflowers` are `lupine` (purple) spikes and `paintbrush` (red) heads
  over a `grass_tuft`; `tall_grass` is `grass_straw` blades over the tuft.

**Priority 3, deer (2026-12-10): done.** `deer`, `deer_stride`,
`deer_graze` (126 tris each, budget 150) and `buck`, `buck_stride`,
`buck_graze` (162 each, budget 170), in forest.glb.

- **Contract as the dog's.** One rigid mesh per root, life size: ~1.55 m
  nose to tail, 1.6 m to the ear tips (the buck's rack to ~1.85 m), origin
  on the ground between the four feet, nose to game +Z. The stride swings
  FL + RR forward and FR + RL back, 15° each (30° apart); the feet stay on
  the ground. `_graze` has the neck down and the muzzle ~0.1 m off the
  ground, the rack turned with the skull.
- **Materials.** Coat `paint` (tint it tan, ~(150, 110, 70)); `deer_white`
  on the rump, belly, throat and the raised tail (fixed); `animal_dark` for
  the nose and hooves; `antler` (198, 178, 140). **`eye_glow`** is one small
  face either side of the head, facing out and forward, dark until lit.
  `check_assets.py` requires `paint` and `eye_glow` on each pose.
- The ears splay out ~57° so they show from straight above.
- The generator's `quadruped()` takes a spec (torso rings, legs, neck,
  head, ears, tail, antlers), so elk, moose and the bear will reuse it.

**Priority 4, the junkyard (2026-12-10): done.** In forest.glb.

| root | tris | budget | family |
|---|---|---|---|
| `car_stack` | 70 | 120 | `landmarks` |
| `car_wreck` | 88 | 150 | `landmarks` |
| `car_crusher` | 106 | 200 | `landmarks` |
| `scrap_pile` | 106 | 120 | `landmarks` |
| `chainlink_fence` | 20 | 30 | `street` |
| `yard_gate` | 112 | 120 | `street` |

- **`car_stack`**: three 0.62 m slabs (faded blue, red, cream), each with
  its `window_dark` band and a `rust` patch on top, turned a few degrees
  off each other; a crumpled green roof on top. 2.2 m tall.
- **`car_wreck`**: body `paint` (tint it a faded colour), no doors, no
  bonnet, no tyres: bare hexagonal `steel` rims, the engine bay and cabin
  open (a rusty block, one seat). Nose at game +Z. Its solid box is the
  body, 1.8 × 4.5.
- **`car_crusher`**: bed along X with the lid hinged on the back wall
  (game −Z side) and raised 65° on two rams, a `hazard` stripe on the bed's
  front lip, the control cab and tank at +X.
- **`chainlink_fence`**: one post, at −X only, so sections laid end to end
  every 4 m share posts (put one extra post at the last +X end, or end on a
  `yard_gate`). The mesh panel is `chainlink`, both sides; two
  `steel_light` barbed strands over the top, on the outside (game +Z).
- **`yard_gate`**: posts at X ±4, two chainlink leaves, and SALVAGE in
  `sign_letter` strokes on a `sign_wood` board across the top, leant back
  30° so it reads from above as well as from the angled view.
- **Stroke lettering** is now a helper in forest.py (`word()`, a small
  stroke font), ready for NORTHRIDGE, WELCOME TO NORTHRIDGE and CHAINSAW
  ART.

**Priority 5, kerbside (2026-12-10): done.** In forest.glb, all `street`.

| root | tris | budget |
|---|---|---|
| `delineator` | 12 | 12 |
| `split_rail_fence` | 22 | 30 |
| `guard_rail` | 32 | 40 |
| `mailbox_rural` | 36 | 40 |
| `mailbox_row` | 94 | 100 |
| `deer_sign` | 30 | 40 |
| `wood_sign` | 36 | 40 |
| `log_pile` | 46 | 50 |
| `bear_bin` | 28 | 40 |
| `picnic_table` | 38 | 40 |
| `tent` | 24 | 40 |
| `campfire` | 37 | 40 |
| `outhouse` | 28 | 40 |
| `chainsaw_bear` | 71 | 80 |

- **Fences and rails tile along X** with a post at one end only, like
  `chainlink_fence`: `split_rail_fence` every 3 m (post at −X),
  `guard_rail` every 4 m (posts at X −1.9 and +0.1, the galvanised beam on
  the road side). Put one extra post at a run's +X end.
- **Paint:** `mailbox_rural` and `mailbox_row` boxes (tint each box, or the
  row as one), the `tent`'s fly. The mailbox flags are `flag_red`, up.
- **Lit:** `campfire` has `fire_glow` embers and a small flame cone (the
  code's flicker); `check_assets.py` requires it. `delineator`'s reflector
  is `hazard`.
- **Signs:** `deer_sign`'s board is leant back 55° on a 1.75 m post (a
  leaping deer in `sign_black` strokes); `wood_sign`'s board is leant back
  40°, with two pale `sign_letter` bands standing in for the routed text
  (the budget doesn't allow real lettering).
- `log_pile`'s road face (+Z) is a wall of pale log ends; `outhouse` has its
  door and a crescent moon at +Z under a rusty tin roof.

**Priority 6, the mountains' foot (2026-12-10): done.** In forest.glb, all
`landmarks`.

| root | tris | budget | size W × D × H (m) |
|---|---|---|---|
| `cliff_face` | 182 | 300 | 22 × 6 × 6–7.4 |
| `cliff_face_b` | 168 | 300 | 22 × 6 × 4–5.4 |
| `talus` | 124 | 160 | 9.6 × 7.6 × 1.5 |
| `crag` | 104 | 160 | 6 × 6 × 12 |

- **Cliffs** run along X with the face toward the valley (game +Z) and the
  foot at game Z +3 (0.3 m sunk). The face leans back as it rises. A
  `moss` ledge runs along a third of the way up (both cliffs), and the top
  runs back 3 m to game Z −3 over a broken skyline. Back, bottom and ends
  are open. X runs −11…+11, so cliffs placed 18 m apart overlap by about
  4 m, as asked. The solid wall is the code's (along the ring's foot).
- **`talus`**: the fan's wide end is at game −Z (the cliff's foot), with
  the big boulders there, smaller toward +Z; a low `scree` apron under them
  (at most 0.35 m), open below. Eight boulders, separate meshes under the
  root.
- **`crag`**: an octagonal spire narrowing in steps (lit ledges at 2.5 m,
  6 m and 9.5 m), its top at 12 m.
- Up-facing rock is `granite_light` (or `moss`), the rest `granite`, with a
  few `lichen` faces.

**Priority 7, town, mill and farm pieces (2026-12-10): done.** In
forest.glb, `landmarks` except `hay_bale` (`street`).

| root | tris | budget |
|---|---|---|
| `gas_canopy` | 52 | 160 |
| `gas_pump` | 34 | 40 |
| `church_steeple` | 68 | 160 |
| `water_tower` | 208 | 240 |
| `welcome_sign` | 194 | 200 |
| `sawmill` | 188 | 400 |
| `wigwam_burner` | 118 | 160 |
| `log_deck` | 154 | 160 |
| `lumber_stack` | 22 | 40 |
| `barn` | 70 | 300 |
| `silo` | 74 | 120 |
| `hay_bale` | 26 | 40 |

- **Lit and named surfaces** (`check_assets.py` requires the first three):
  `gas_canopy` has a `stripe_gas` fascia (green; any `stripe_*` is
  self-lit signage) and a `lamp_glow` underside at 4.4 m; `wigwam_burner`
  has a `fire_glow` band from 0.8 to 1.8 m all round; `sawmill`'s roof is
  `booth_roof` (rusty here), both sides, so it can be cut while you're
  inside. `gas_pump` has a `screen` at +Z. `water_tower`'s letters and the
  welcome sign's are `sign_letter`.
- **`gas_canopy`**: posts at X ±4.5, Z ±2 (0.4 m square), roof 14 × 8 from
  4.4 to 5 m. Pumps go between the posts.
- **`church_steeple`**: a 4 m square tower; its back face (game −Z) is at
  −2, to stand against the church lot's front.
- **`water_tower`**: tank 6.6 m across from 9 to 13 m, roof to 15.6 m,
  NORTHRIDGE round the front (game +Z) in 1 m strokes; legs splay to X/Z
  ±3.4 at the ground.
- **`welcome_sign`**: WELCOME TO over NORTHRIDGE on a board leant back
  40°, two fieldstone piers (solid, 0.7 m square at X ±2.7).
- **`sawmill`**: ridge along X at 8 m, eaves at 5.7, open sides; posts at
  X −14.5…+14.5 every 7.25 m, Z ±6.8. The saw line runs along X down the
  middle (a carriage table, the yellow head rig with a blade, a log); the
  conveyor rises out past the −X end to X −20.
- **`barn`**: gambrel 12 wide (X) by 18 deep, the ridge at 9 m along game Z;
  white-framed X-braced double doors (6 × 3.8 m) and a hay-loft door on the
  +Z gable.
- **`log_deck`**: 11 logs (5 + 4 + 2) along X, pale `wood_end` at both
  ends; `hay_bale` lies along X with darker `hay_end` faces.

**Priority 8, the other animals and the crow (2026-12-10): done.**
In forest.glb (`things`), and the new crow.glb (new generator
`blender/generators/crow.py`, in `GENERATORS`).

| roots | tris each | budget |
|---|---|---|
| `elk`, `elk_stride`, `elk_graze` | 174 | 180 |
| `moose`, `moose_stride` | 150 | 200 |
| `bear`, `bear_stride`, `bear_up` | 126 | 180 |
| `raccoon`, `raccoon_stride` | 78 | 80 |
| `rabbit`, `rabbit_hop` | 48 | 50 |
| `owl`, `owl_fly` | 50, 58 | 60 |
| `crow` (crow.glb) | 42 | 50 |

- **Same contract as the deer**: one rigid mesh per root, coat `paint`
  (tints: elk ~(150, 110, 70), moose ~(50, 36, 28), bear ~(28, 24, 22),
  raccoon ~(130, 128, 124), rabbit ~(130, 112, 92), owl ~(120, 90, 60)),
  `eye_glow` either side of the head, `animal_dark` nose and hooves.
  `check_assets.py` requires `paint` and `eye_glow` on every pose.
- **Fixed colours** (not tinted): `elk_mane` (the elk's dark neck and chest)
  and `elk_rump` (pale rump and tail); `bear_muzzle` (tan); `raccoon_mask`,
  `raccoon_dark` (legs and the tail's dark ring); `owl_pale` (the owl's
  front); `antler` (the elk's rack, the moose's palms).
- **Sizes**: elk 2.4 m long, 2.85 m to the rack; moose 2.9 m, the hump at
  2.1 m and the palms to ~2.6 m, with a bell under the chin; bear 1.75 m
  long, 1.1 m at the shoulder; raccoon 0.75 m with its tail up; rabbit 0.45 m.
- **`bear_up`**: everything forward of the hind hips swung up 72° about
  them, so the head is at ~2 m and the forepaws reach forward. The origin is
  still between the hind feet.
- **`rabbit_hop`**: front legs reaching forward, hind legs pushed back, the
  body lifted 8 cm (it's mid-air; keep it on the ground's height and the
  legs won't touch).
- **`owl`**: perched, its origin at its feet, 0.55 m to the ear tufts.
  **`owl_fly`**: the body leant into level flight and the wings spread
  1.1 m flat, both sides shown. Its eyes are the shared `eye_glow` (the
  owl's yellow is the code's lit colour to pick).
- **crow.glb**: the pigeon's contract. Armature `crow`, bones `wing.L` /
  `wing.R` with one wing each, folded at rest, and a `Flap` clip of 0.25 s.
  Glossy blue-black, a heavy beak, 0.57 m beak to tail. `check_assets.py`
  checks both birds for `Flap` (0.25 s) and the two wing bones now.

**Priority 9, the other trees (2026-12-10): done.** In forest.glb, the
`forest` family.

| root | tris | budget |
|---|---|---|
| `cedar` | 174 | 180 |
| `fir_tall` | 166 | 200 |
| `aspen` | 90 | 120 |
| `snag` | 39 | 60 |
| `pine_stand` | 320 | 400 |
| `spruce_stand` | 300 | 320 |

- **Leaf colours** (green-dominant, as the sway needs): `cedar_crown`
  (92, 128, 52), `cedar_crown_light` (128, 160, 68), `cedar_crown_dark`
  (62, 96, 44), `aspen_crown` (118, 158, 66), `aspen_crown_light`
  (150, 184, 82). **Not leaves:** `bark_cedar`, `aspen_bark` (white),
  `aspen_mark` (black), `snag_grey` (silver-grey). The snag is all
  `snag_grey`, so nothing on it sways, if the code goes by colour. Put it
  in `forest` for the trunk solid, or in `street` if it shouldn't sway at all.
- **`cedar`**: a flared trunk (0.55 m at the foot) and five strongly drooping
  tiers, 5 × 9 m. **`fir_tall`**: 5.5 m wide, the crown stops at 10.6 m and
  a bare grey spike carries it to 12 m (the broken top).
- **`aspen`**: white trunk to 4.4 m with three black marks, a round crown of
  three clumps, 3.5 × 7 m.
- **Stands**, origin in the middle: `pine_stand` is four pines (10, 9, 8.4,
  7.4 m) at (0, 0), (4.2, −1.6), (−4, −1.2), (−1, 3.6) and three fir
  saplings at (3, 3.2), (−5.6, 2), (1.6, −4) in game X/Z; `spruce_stand` is
  five spires (8, 7.6, 7.2, 6.6, 6 m) at (0, 0), (−2, 2.6), (−2.7, −1.4),
  (2.8, −1.6), (1.4, 2.8). Neither has a `_far` version (none was asked
  for); say if you want them.

**Priority 10, part one: the owner's picks (2026-12-10): done.** In
forest.glb. (The vehicles, including `snowplough` and `snowmobile`, come
next in vehicles.glb.)

| root | tris | budget | family |
|---|---|---|---|
| `lookout_tower` | 214 | 300 | `landmarks` |
| `tunnel_portal` | 74 | 200 | `landmarks` |
| `drive_in_screen` | 58 | 120 | `landmarks` |
| `chairlift_tower` | 52 | 80 | `landmarks` |
| `ski_lodge` | 71 | 500 | `landmarks` |
| `covered_bridge` | 74 | 300 | `landmarks` |
| `mine_entrance` | 110 | 200 | `landmarks` |
| `bigfoot`, `bigfoot_look` | 130 | 300 | `things` |
| `quarry_crusher` | 92 | 300 | `landmarks` |
| `carving_shop_sign` | 116 | 120 | `street` |

- **Lit** (`check_assets.py` requires them): `lookout_tower` and
  `ski_lodge` `window_glow` (the cab's band all round at 12.8–13.9 m; the
  lodge's whole front gable window), `mine_entrance` `lamp_glow` (a lantern
  on the right post), `drive_in_screen` `screen` (20 × 8.5 m, from 3.5 to
  12 m, facing +Z).
- **`tunnel_portal`**: the face is at game Z 0, toward +Z; mouth 8 m wide,
  7 m to the arch's crown, centred on X 0; the barrel (`tunnel_dark`) runs
  4 m back to a black wall. Set it into a cliff with the road running in;
  wing walls splay forward either side.
- **`covered_bridge`**: runs along game Z, 24 m (Z ±12), 6 m clear inside
  (walls at X ±3.15), the deck's top at the origin (road height). Open ends
  with red gables; roof `tin_dark`, both sides, for the angled view through
  the ends. Stone abutments at the ends and a dry creek under it along X
  (gravel banks down to a `granite` bed at −2.2 m, 4 m wide). Cut a gap in
  the ground there.
- **`ski_lodge`**: 14 m wide (X) by 18 deep, an A-frame to 11 m with eaves
  at 0.4 m; the front gable (+Z) is the lit window with mullions; a
  fieldstone chimney to 13 m; a deck 14 × 4 across the front at 0.6 m.
- **`mine_entrance`**: a 8 m wide rock face (back and ends open), a dark
  mouth 2.2 × 2.6 m in a timber frame, rails running 6 m out toward +Z with
  an ore cart on them; the hidden package can sit just inside the mouth
  (Z −0.5 or so).
- **`bigfoot`**: 2.4 m, coat `paint` (tint dark brown ~(70, 50, 36)),
  `bigfoot_face` (face, hands and feet) fixed, `eye_glow` eyes, shaggy
  tufts on the shoulders and back. Mid-stride, the left leg forward.
  `bigfoot_look` turns the head 110° to look back over the right shoulder.
- **`carving_shop_sign`**: CHAINSAW / ART in strokes on a board leant back
  35°, a carved bear on the top beam.
- **`quarry_crusher`**: the jaw crusher and its open hopper at X −3.5 on
  four legs, a conveyor rising to +X over a gravel heap at X +6.
- **Snow look**: nothing new to add. Every crown's top faces are already
  their own faces (each tier's cap is separate from its skirt), so a
  shader can whiten them by normal.

**Priority 10, part two: the vehicles (2026-12-10): done.** In
`vehicles.glb` (`blender/generators/vehicles.py`); that finishes §17.
`check_assets.py` requires the six roots and checks their budgets
(`VEHICLE_BUDGET`; the atv and the snowmobile join `TWO_WHEELERS`, the
ridden contract).

| root | tris | budget | length × width (m) | contract |
|---|---|---|---|---|
| `logging_truck` | 1,140 | 1,200 | 14.1 × 2.5 | truck, `decals` |
| `rv` | 500 | 1,000 | 8.6 × 2.4 | truck, `decals` |
| `snowplough` | 560 | 900 | 7.6 (+1.3 blade) × 2.5 (blade 3.4) | truck, `decals` |
| `wagon` | 850 | 900 | 5.0 × 1.9 | car, `decals` |
| `atv` | 408 | 500 | 2.0 × 1.2 | bike (§9) |
| `snowmobile` | 240 | 400 | 2.9 × 1.0 | bike (§9) |

- **`logging_truck`**: front axle at game Z +5.3 (`_FL/_FR`), then `_RL/_RR`
  at +1.6, `_RL2/_RR2` at +0.35 and `_RL3/_RR3` at −5.5 (game Z = −Blender
  Y). The load is one child mesh, `logging_truck_load`, of nine logs (4, 3,
  2) from Z +2.65 back to ~−7.6, over the bunks, in `bark` and `log_end`
  (fixed colours, no paint, so no decals). Hide that node to drop the
  load. Long-nose cab in `paint` with TIMBER on the doors, an `amber`
  beacon on the cab roof, chrome stacks and tanks. For the circles, the
  body runs Z +7.1 to −7.0 and the logs overhang the back by ~0.4 m.
- **`rv`**: class C. Van bonnet and cab, the overcab bunk over the cab, a
  box house to 3.3 m. All of it `paint` (spawn it cream), with fixed bands
  `stripe_rv_brown` and `stripe_rv_orange` down both sides. Windows are
  `glass`; the door is `trim` on the kerb side (the right).
- **`snowplough`**: the truck cab and a V salt hopper, both `paint` (spawn
  it orange). The blade is `hazard` yellow, 3.4 m wide, angled 24° (its
  right end forward) and leaning back. `siren_amber_glow` is the light
  bar: flash it like a siren. Headlamps sit up on the cab, clear of the
  blade. ROADS is on the hopper and hazard stripes are on the back.
- **`wagon`**: the car builder, roof to an upright tailgate, four side
  windows, roof rails and two rack bars. The `wood` side panels (with a
  `chrome` strip) are fixed colour, so tint `paint` around them.
- **`atv`**: four plain wheels, `atv_wheel_FL/FR` (steer) and `_RL/_RR`.
  `atv_seat` is at game Z −0.2, 0.9 m up. Racks front and back.
- **`snowmobile`**: `snowmobile_wheel_FL` is the two skis and their
  spindles as one object, origin on the spindles (game Z +0.85, 0.2 m up),
  so it steers like a front wheel. `snowmobile_wheel_RL` is the track
  (`tyre`); nothing turns it. `snowmobile_seat` is at game Z −0.35, 0.72 m
  up.
- **Decal atlas**: 21 vehicles now, so it grew to 2048 × 1536 (was
  2048 × 1024; the UVs are normalised, so the code needs no change). Every
  vehicle is at full density (×1.00, up from ×0.95), the new trucks at the
  trucks' 40 px/m and the wagon at the cars' 64. The cost is a third more
  texture memory for the atlas (~12 MB plus mips on the GPU, was ~8).

**Wired on the code side (2026-12-10, branch `claude/northridge-picks`):**
every priority 9 and 10 root is in the game and on contract
([systems/northridge.md](systems/northridge.md) *Models*, *The owner's
picks*). Notes for the next round, none of them blocking:

- `pine_stand` and `spruce_stand` swap to `stand_far` when the camera is
  high (no `_far` of their own); fine unless the swap shows.
- `lookout_tower` stands 15.4 m (the brief said a cab at 12 m): placed at
  ×0.85 so it stays under the lens.
- `covered_bridge`'s creek bed (−2.2 m) needs a hole in the ground: the map
  gives the creek a gorge surface 3 m deep and the bridge sits on the ground
  at a 1.2 m deck.
- `bigfoot`'s eyes are drawn as glows at night, like the animals'
  (`eye_glow` is a plain colour in the `things` family).
- The water-bomber stays code (the plane's shadow), and hunters are crowd
  looks, as asked.

## 18. Street scenes (W3-C, requested 2026-12-10)

The four street scenes ([city-scenes.md](systems/city-scenes.md) *Street
scenes*) are in the game, drawn from props that exist plus one code
stand-in. These would make them read better; each swaps in by name (one
line in `src/render/worldProps.ts` or `critterModels.ts`), so build in any
order. Same contracts as §3 and §10: one root per model, origin on the
ground at the middle of the footprint, game +Z the front, flat colours.

| Root | Size, m | Front (+Z) | What | Tris |
| --- | --- | --- | --- | --- |
| `placard` (`things` family, replaces the stand-in in `critterModels.ts`) | board 0.66 × 0.03 × 0.44 at ~2.1 m, a stick down to ~0.95 m | either face | protest board on a stick: board `paint` (tinted per marcher; the banner is the same root stretched 3.4× in X, so keep the stick at X 0), QUIET PLEASE in two dark lines on both faces (or two dark bars, as today). Origin on the ground under the stick | ≤ 40 |
| `temp_lights` (`street`) | 0.5 × 0.5 × 2.6 | the lenses | portable roadworks signal: a weighted base, a yellow-backed red/amber/green head on a pole. Lenses `lamp_glow` (the code lays its own lit glows over them). Today a `traffic_light` at 0.6× | ≤ 80 |
| `stop_go_board` (`things`) | 0.45 disc, pole to 1.9 | the STOP face | lollipop sign held by a road crew: red STOP one side, green GO the other, a 1.4 m pole; origin at the pole's foot (the code puts it in the hand) | ≤ 40 |
| `work_van` (vehicle archetype, as §5) | 2.0 × 5.2 × 2.3 | the cab | white panel van with a roof rack and an amber beacon (`blink_amber`), for the road crews and the parcel couriers (both use pickups and the stock van today) | ≤ 600 |
| `rubbish_spill` (`street`) | ~3 × 3 × 0.3 | any | a tipped-out load lying flat: split bags, cardboard, cans; the bin lorry's tipper drops one per pile (today a scatter of `trash_bags`, `loose_litter` and `cardboard_boxes`) | ≤ 120 |

The §10 extras (scaffolding, a `water_barrier`, a work van) are still
unmade; the roadworks would use the water barrier at the trench ends.
