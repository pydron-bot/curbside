"""Check the exported GLBs against the contracts the game code relies on.

    python3 blender/check_assets.py [public/assets]

Plain Python (no Blender): parses each GLB's JSON chunk and reports, per root
node, triangle count, materials and (for characters) bones and clips. Exits 1
if any budget or naming contract in docs/BLENDER_TODO.md is broken.
"""
import json
import re
import struct
import sys
from pathlib import Path

CHAR_SLOTS = ("skin", "hair", "shirt", "pants", "shoes", "badge", "accent", "lens")
CAR_KINDS = {"paint", "glass", "headlight", "taillight", "tyre", "trim", "siren_red", "siren_blue"}
CHAR_BONES = {"root", "hips", "chest", "head", "arm.L", "arm.R", "leg.L", "leg.R"}
CHAR_CLIPS = {
    # name: (seconds, tolerance)
    "Idle": (2.0, 0.05), "Walk": (1.0, 0.05), "Run": (0.6, 0.05), "Punch": (0.35, 0.05),
    "Aim": (0.3, 0.05), "Shoot": (0.12, 0.02), "Fall": (0.5, 0.05), "Down": (1.0, 0.05),
    "GetUp": (0.9, 0.05), "GetUpFast": (0.5, 0.05), "EnterCar": (0.5, 0.05), "Arrested": (1.0, 0.05),
    "Throw": (0.4, 0.05), "AimRocket": (0.3, 0.05), "ShootRocket": (0.2, 0.03), "Punch2": (0.33, 0.05),
    "Uppercut": (0.4, 0.05), "Stagger": (0.3, 0.05), "Hail": (1.0, 0.05), "Cower": (1.0, 0.05), "Cheer": (1.0, 0.05),
    "Ride": (1.0, 0.05),
}
CHARACTER_FILES = re.compile(r"^(player(_f)?|ped_\w+|cop|vex|tuna|pike)\.glb$")
# Ridden ones (the bike contract, §9): the quad and the snowmobile too (Northridge, §17.9/§17.10).
TWO_WHEELERS = {"scooter": 600, "cop_bike": 600, "atv": 500, "snowmobile": 400}
# Northridge's cars and trucks (BLENDER_TODO §17.9, §17.10), under the 1,500 car budget.
VEHICLE_BUDGET = {"logging_truck": 1200, "wagon": 900, "rv": 1000, "snowplough": 900}
BUDGET = {"pigeon": 40, "crow": 50, "character": 700, "vehicle": 1500, "vehicle_heli": 1500, "prop": 300, "debris": 80}
# Large props that are allowed more than the small-prop budget.
PROP_BUDGET_OVERRIDE = {"rocket": 60, "frenzy_token": 120, "spray_booth": 300, "streetlamp": 300, "traffic_light": 300, "water_tank": 300, "palm": 300, "ramp": 300}
# Street props, round 2 (docs/BLENDER_TODO.md §10): one shared draw for the street family, so tight.
PROP_BUDGET_OVERRIDE.update({
    "traffic_barrel": 60, "work_barrier": 60, "roadwork_sign": 60, "steel_plate": 12, "work_trench": 40,
    "skip": 80, "mini_digger": 150, "portable_toilet": 40, "food_cart_hotdog": 120, "food_cart_coffee": 120,
    "fruit_stand": 120, "bus_shelter": 150, "bike_rack": 80, "planter": 50, "parking_meter": 40,
    "recycling_bin": 40, "cafe_table": 80, "vending_machine": 40, "atm": 40, "shopping_cart": 40,
})
# The sticky charge (§15): held in weapons.glb, stuck on a car in props.glb (with a `*_glow` lamp face).
PROP_BUDGET_OVERRIDE.update({"sticky_charge": 120, "charge_stuck": 80})
NEEDS_GLOW = {"charge_stuck"}
REQUIRED_ROOTS = {"weapons.glb": {"sticky_charge"}, "props.glb": {"charge_stuck"}}
# Low Key, the island (§16): island.glb afloat, props.glb on the shore and the landmarks.
LOW_KEY_ISLAND = {"boat_skiff": 300, "boat_cruiser": 600, "shark": 400, "buoy": 120}
LOW_KEY_PROPS = {
    "beach_umbrella": 60, "beach_lounger": 60, "lifeguard_tower": 300, "flame_tree": 400, "power_pole": 120,
    "power_pole_transformer": 120, "pier_lamp": 80, "traffic_signal_island": 120, "flag_string": 120,
    "lighthouse": 800, "pier_ramp": 200,
}
PROP_BUDGET_OVERRIDE.update(LOW_KEY_ISLAND)
PROP_BUDGET_OVERRIDE.update(LOW_KEY_PROPS)
NEEDS_GLOW |= {"boat_cruiser", "buoy", "pier_lamp", "traffic_signal_island", "lighthouse"}
REQUIRED_ROOTS["island.glb"] = set(LOW_KEY_ISLAND)
REQUIRED_ROOTS["vehicles.glb"] = {"logging_truck", "atv", "wagon", "rv", "snowplough", "snowmobile"}
REQUIRED_ROOTS["props.glb"] |= set(LOW_KEY_PROPS)
# The fire station (both maps): a whole small building, its door windows lit at night.
PROP_BUDGET_OVERRIDE["fire_station"] = 600
NEEDS_GLOW |= {"fire_station"}
REQUIRED_ROOTS["props.glb"] |= {"fire_station"}
# Lived-in (round 3): foliage and clutter in the street family's one draw, hundreds of them: tight.
LIVED_IN = {
    "shrub": 110, "shrub_flower": 140, "hedge": 60, "palmetto": 120, "agave": 60, "potted_plant": 70,
    "trash_bags": 120, "cardboard_boxes": 60, "pallets": 120, "lawn_flamingo": 80, "cooler": 30,
    "surfboards": 50, "kayak": 50, "lawn_chairs": 90, "lobster_traps": 80, "bicycle": 60,
}
# Signs and lawn ornaments (round 4).
SIGNS_AND_ORNAMENTS = {
    "stop_sign": 70, "street_sign": 50, "mailbox_post": 60, "yard_sign": 50, "garden_gnome": 70,
    "bird_bath": 110, "wishing_well": 90,
}
LIVED_IN.update(SIGNS_AND_ORNAMENTS)
# Litter and dumped junk (round 5).
JUNK = {"tyres": 160, "mattress": 70, "milk_crates": 70, "old_sofa": 80, "loose_litter": 110, "old_fridge": 60}
LIVED_IN.update(JUNK)
PROP_BUDGET_OVERRIDE.update(LIVED_IN)
REQUIRED_ROOTS["props.glb"] |= set(LIVED_IN)
# Northridge, the forest (§17): forest.glb, loaded on Northridge only. Roots are added here as
# they land (the priority order in §17), so every root listed is also required.
NORTHRIDGE = {
    # 17.1 trees (the `forest` family)
    "fir": 160, "spruce": 100, "pine": 160, "fir_young": 50, "fir_stand": 480,
    "fir_far": 30, "pine_far": 30, "stand_far": 120,
    # 17.2 undergrowth, logs and stumps; 17.3 rocks
    "fern": 40, "salal": 50, "tall_grass": 24, "wildflowers": 40, "log_fallen": 80, "log_short": 50,
    "stump": 40, "stump_cut": 30, "boulder_s": 24, "boulder_m": 40, "boulder_l": 80, "rock_cluster": 100,
    "rock_slab": 60,
    # 17.8 wildlife (the dog's contract: rigid poses, `paint` coat, `eye_glow` eyes)
    "deer": 150, "deer_stride": 150, "deer_graze": 150, "buck": 170, "buck_stride": 170, "buck_graze": 170,
    # 17.6 the junkyard
    "car_stack": 120, "car_wreck": 150, "car_crusher": 200, "scrap_pile": 120, "chainlink_fence": 30,
    "yard_gate": 120,
    # 17.7 kerbside
    "delineator": 12, "split_rail_fence": 30, "guard_rail": 40, "mailbox_rural": 40, "mailbox_row": 100,
    "deer_sign": 40, "wood_sign": 40, "log_pile": 50, "bear_bin": 40, "picnic_table": 40, "tent": 40,
    "campfire": 40, "outhouse": 40, "chainsaw_bear": 80,
    # 17.4 the mountains' foot
    "cliff_face": 300, "cliff_face_b": 300, "talus": 160, "crag": 160,
    # 17.5 town, mill and farm pieces
    "gas_canopy": 160, "gas_pump": 40, "church_steeple": 160, "water_tower": 240, "welcome_sign": 200,
    "sawmill": 400, "wigwam_burner": 160, "log_deck": 160, "lumber_stack": 40, "barn": 300, "silo": 120,
    "hay_bale": 40,
    # 17.8 the other animals
    "elk": 180, "elk_stride": 180, "elk_graze": 180, "moose": 200, "moose_stride": 200, "bear": 180,
    "bear_stride": 180, "bear_up": 180, "raccoon": 80, "raccoon_stride": 80, "rabbit": 50, "rabbit_hop": 50,
    "owl": 60, "owl_fly": 60,
    # 17.1 the other trees
    "cedar": 180, "fir_tall": 200, "aspen": 120, "snag": 60, "pine_stand": 400, "spruce_stand": 320,
    # 17.10 the owner's picks
    "lookout_tower": 300, "tunnel_portal": 200, "drive_in_screen": 120, "chairlift_tower": 80, "ski_lodge": 500,
    "covered_bridge": 300, "mine_entrance": 200, "bigfoot": 300, "bigfoot_look": 300, "quarry_crusher": 300,
    "carving_shop_sign": 120,
}
PROP_BUDGET_OVERRIDE.update(NORTHRIDGE)
REQUIRED_ROOTS["forest.glb"] = set(NORTHRIDGE)
REQUIRED_ROOTS["crow.glb"] = {"crow"}
# Named child nodes the code reads (wire anchors, the shark's bones).
REQUIRED_NODES = {
    "power_pole": {"wire_l", "wire_c", "wire_r"},
    "power_pole_transformer": {"wire_l", "wire_c", "wire_r"},
    "shark": {"root", "spine", "tail"},
    "logging_truck": {"logging_truck_load", "logging_truck_wheel_RL2", "logging_truck_wheel_RL3"},
    "atv": {"atv_wheel_FR", "atv_wheel_RR"},
}
# Lit faces the code switches on by name.
REQUIRED_MATERIALS = {
    "logging_truck": {"amber"},
    "snowplough": {"siren_amber_glow"},
    "wagon": {"wood"},
    "rv": {"stripe_rv_brown", "stripe_rv_orange"},
    "traffic_signal_island": {"signal_red_glow", "signal_amber_glow", "signal_green_glow"},
    "lighthouse": {"lantern_glow"},
    "boat_cruiser": {"window_glow"},
    "buoy": {"lamp_glow"},
    "pier_lamp": {"lamp_glow"},
}
REQUIRED_MATERIALS["campfire"] = {"fire_glow"}
REQUIRED_MATERIALS["wigwam_burner"] = {"fire_glow"}
REQUIRED_MATERIALS["gas_canopy"] = {"lamp_glow", "stripe_gas"}
REQUIRED_MATERIALS["sawmill"] = {"booth_roof"}
REQUIRED_MATERIALS.update({"lookout_tower": {"window_glow"}, "ski_lodge": {"window_glow"},
                           "drive_in_screen": {"screen"}, "mine_entrance": {"lamp_glow"}})
# Northridge's animals: a tinted coat and eyes that shine in headlights.
for _a in ("deer", "deer_stride", "deer_graze", "buck", "buck_stride", "buck_graze", "elk", "elk_stride",
           "elk_graze", "moose", "moose_stride", "bear", "bear_stride", "bear_up", "raccoon", "raccoon_stride",
           "rabbit", "rabbit_hop", "owl", "owl_fly", "bigfoot", "bigfoot_look"):
    REQUIRED_MATERIALS[_a] = {"paint", "eye_glow"}

problems = []


def problem(msg):
    problems.append(msg)
    print(f"  !! {msg}")


def read_glb(path):
    data = path.read_bytes()
    magic, _version, _length = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF", f"{path} is not a GLB"
    chunk_len, chunk_type = struct.unpack_from("<I4s", data, 12)
    assert chunk_type == b"JSON"
    return json.loads(data[20 : 20 + chunk_len])


def mesh_tris(gltf, mesh_index):
    tris = 0
    for prim in gltf["meshes"][mesh_index]["primitives"]:
        if "indices" in prim:
            tris += gltf["accessors"][prim["indices"]]["count"] // 3
        else:
            tris += gltf["accessors"][prim["attributes"]["POSITION"]]["count"] // 3
    return tris


def mesh_materials(gltf, mesh_index):
    names = set()
    for prim in gltf["meshes"][mesh_index]["primitives"]:
        if "material" in prim:
            names.add(gltf["materials"][prim["material"]].get("name", "?"))
    return names


def walk(gltf, node_index, depth=0):
    yield node_index, depth
    for c in gltf["nodes"][node_index].get("children", []):
        yield from walk(gltf, c, depth + 1)


def subtree_stats(gltf, root):
    tris, mats, names = 0, set(), []
    for n, _ in walk(gltf, root):
        node = gltf["nodes"][n]
        names.append(node.get("name", ""))
        if "mesh" in node:
            tris += mesh_tris(gltf, node["mesh"])
            mats |= mesh_materials(gltf, node["mesh"])
    return tris, mats, names


def clip_seconds(gltf, anim):
    return max(gltf["accessors"][s["input"]]["max"][0] for s in anim["samplers"])


def check_character(path, gltf):
    scene = gltf["scenes"][gltf.get("scene", 0)]
    roots = scene["nodes"]
    if len(roots) != 1:
        problem(f"{path.name}: {len(roots)} roots; the character loader merges every mesh into one person")
    root = roots[0]
    tris, mats, _ = subtree_stats(gltf, root)
    # Crowd variants (characters.py add_variants): extras.variant = group * 256 + a mask of the options
    # a part shows in. Only one option per group is drawn, so the budget is on the most that can show.
    base, groups = 0, {}
    for n, _ in walk(gltf, root):
        node = gltf["nodes"][n]
        if "mesh" not in node:
            continue
        t = mesh_tris(gltf, node["mesh"])
        v = node.get("extras", {}).get("variant")
        if v is None:
            base += t
            continue
        per = groups.setdefault(v // 256, [0] * 8)
        for o in range(8):
            if v % 256 & (1 << o):
                per[o] += t
    if groups:
        shown = base + sum(max(per) for per in groups.values())
        print(f"  variants: {tris} tris in the file, at most {shown} shown")
        tris = shown
    bones = [gltf["nodes"][j].get("name") for j in gltf["skins"][0]["joints"]] if gltf.get("skins") else []
    if not bones:  # rigid parts: bones are the nodes meshes hang off
        bones = sorted({gltf["nodes"][n].get("name") for n, _ in walk(gltf, root)
                        if any("mesh" in gltf["nodes"][c] for c in gltf["nodes"][n].get("children", []))})
    extras = gltf["nodes"][root].get("extras", {})
    print(f"  root {gltf['nodes'][root].get('name')}: {tris} tris, extras {extras}")
    if tris > BUDGET["character"]:
        problem(f"{path.name}: {tris} tris > {BUDGET['character']}")
    bad = [m for m in mats if m.split("_")[-1] not in CHAR_SLOTS]
    if bad:
        problem(f"{path.name}: materials without an outfit suffix (would draw as skin): {bad}")
    all_names = {gltf["nodes"][n].get("name") for n, _ in walk(gltf, root)}
    missing = CHAR_BONES - all_names
    if missing:
        problem(f"{path.name}: missing bones {sorted(missing)}")
    print(f"  mesh-carrying bones ({len(bones)}): {', '.join(bones)}")
    if len(bones) > 12:
        problem(f"{path.name}: {len(bones)} bones > 12")
    clips = {a.get("name"): clip_seconds(gltf, a) for a in gltf.get("animations", [])}
    print("  clips: " + ", ".join(f"{k} {v:.3f}s" for k, v in clips.items()))
    for name, (secs, tol) in CHAR_CLIPS.items():
        if name not in clips:
            problem(f"{path.name}: no {name} clip")
        elif abs(clips[name] - secs) > tol:
            problem(f"{path.name}: {name} is {clips[name]:.3f}s, want {secs}s")


def check_multi_root(path, gltf, kind, allowed_kinds=None):
    scene = gltf["scenes"][gltf.get("scene", 0)]
    for root in scene["nodes"]:
        name = gltf["nodes"][root].get("name")
        tris, mats, names = subtree_stats(gltf, root)
        budget = BUDGET[kind]
        if kind == "prop":
            budget = PROP_BUDGET_OVERRIDE.get(name, budget)
        if kind == "vehicle":
            budget = TWO_WHEELERS.get(name, VEHICLE_BUDGET.get(name, budget))
        flag = "" if tris <= budget else f"  (> {budget})"
        print(f"  {name:16s} {tris:5d} tris  {', '.join(sorted(mats))}{flag}")
        if tris > budget:
            problem(f"{path.name}/{name}: {tris} tris > {budget}")
        if name in NEEDS_GLOW and not any(m.endswith("_glow") for m in mats):
            problem(f"{path.name}/{name}: no *_glow material")
        for m in sorted(REQUIRED_MATERIALS.get(name, set()) - mats):
            problem(f"{path.name}/{name}: no {m} material")
        for n in sorted(REQUIRED_NODES.get(name, set()) - set(names)):
            problem(f"{path.name}/{name}: no {n} node")
        if allowed_kinds is not None:
            other = mats - allowed_kinds
            if other:
                print(f"  {'':16s} fixed-colour parts: {', '.join(sorted(other))}")
        if kind == "vehicle":
            bike = name in TWO_WHEELERS
            for w in ("FL", "RL") if bike else ("FL", "FR"):
                if f"{name}_wheel_{w}" not in names:
                    problem(f"{path.name}/{name}: no {name}_wheel_{w}")
            if bike:
                seat = [n for n, _ in walk(gltf, root) if gltf["nodes"][n].get("name") == f"{name}_seat"]
                if not seat or "mesh" in gltf["nodes"][seat[0]]:
                    problem(f"{path.name}/{name}: no {name}_seat empty")


def main():
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "public" / "assets")
    for path in sorted(folder.glob("*.glb")):
        gltf = read_glb(path)
        print(f"{path.name} ({path.stat().st_size // 1024} KB)")
        roots = {gltf["nodes"][n].get("name") for n in gltf["scenes"][gltf.get("scene", 0)]["nodes"]}
        for name in sorted(REQUIRED_ROOTS.get(path.name, set()) - roots):
            problem(f"{path.name}: no {name} root")
        if CHARACTER_FILES.match(path.name):
            check_character(path, gltf)
        elif path.name == "vehicles.glb":
            check_multi_root(path, gltf, "vehicle", CAR_KINDS)
        elif path.name == "heli.glb":
            check_multi_root(path, gltf, "vehicle_heli")
            names = {n.get("name") for n in gltf["nodes"]}
            for rotor in ("heli_rotor_main", "heli_rotor_tail"):
                if rotor not in names:
                    problem(f"heli.glb: no {rotor} node")
                elif "rotation" in next(n for n in gltf["nodes"] if n.get("name") == rotor):
                    problem(f"heli.glb: {rotor} is rotated; its local axes must match the root's")
        elif path.name in ("pigeon.glb", "crow.glb"):
            bird = path.stem
            check_multi_root(path, gltf, bird)
            clips = {a.get("name"): clip_seconds(gltf, a) for a in gltf.get("animations", [])}
            print("  clips: " + ", ".join(f"{k} {v:.3f}s" for k, v in clips.items()))
            if "Flap" not in clips:
                problem(f"{path.name}: no Flap clip")
            elif abs(clips["Flap"] - 0.25) > 0.02:
                problem(f"{path.name}: Flap is {clips['Flap']:.3f}s, want 0.25s")
            names = {n.get("name") for n in gltf["nodes"]}
            for bone in ("wing.L", "wing.R"):
                if bone not in names:
                    problem(f"{path.name}: no {bone} bone")
        elif path.name == "debris.glb":
            check_multi_root(path, gltf, "debris", {"paint", "trim", "tyre"})
        else:
            check_multi_root(path, gltf, "prop")
    if problems:
        print(f"\n{len(problems)} problem(s)")
        sys.exit(1)
    print("\nall contracts OK")


main()
