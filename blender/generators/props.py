"""Low-poly street furniture, rooftop clutter, trees and stunt ramps: props.glb.

One root node per prop, named as the game will instance it, with its origin at
the ground contact point (laid out side by side here; the game re-centres each
root, as it does for vehicles.glb). Flat colours from material base colours,
no textures. Front is Blender -Y (game +Z). Budget: <= 300 tris per prop.

Materials with a meaning for the game:
  lamp                                 streetlamp head and safehouse door light, glow at night
  light_red / light_amber / light_green traffic light lenses (for working lights)
  police_lamp                          blue lamp on police_sign (glow it too)
  spray_sign                           Pay 'n' Spray sign and stripes
  export_sign                          export bay '$' and lintel
  frenzy                               frenzy token (glow it)
  charge_glow                          top of the sticky charge's detonator (charge_stuck), blinks red
Everything else is a fixed colour.
"""
import math
from pathlib import Path

import bpy
from mathutils import Matrix

from lib.common import (
    box,
    cylinder,
    export_glb,
    fan,
    open_box,
    prism,
    strips,
    group,
    hull,
    ico,
    material,
    render_thumbnail,
    reset_scene,
    rotate,
    strip_name_suffixes,
)

THUMBS = Path(__file__).resolve().parents[1] / "thumbs"


def mats():
    return {
        "pole": material("pole", (70, 76, 82), 0.5),
        "metal": material("metal", (150, 156, 162), 0.4),
        "dark": material("dark", (36, 38, 42), 0.7),
        "lamp": material("lamp", (255, 236, 180), 0.3),
        "light_red": material("light_red", (220, 40, 30), 0.3),
        "light_amber": material("light_amber", (245, 170, 30), 0.3),
        "light_green": material("light_green", (40, 200, 90), 0.3),
        "signal_box": material("signal_box", (40, 44, 30), 0.6),
        "hydrant": material("hydrant", (200, 40, 32), 0.5),
        "wood": material("wood", (150, 100, 60), 0.9),
        "bin_green": material("bin_green", (46, 92, 62), 0.7),
        "dumpster": material("dumpster", (40, 100, 140), 0.7),
        "hazard": material("hazard", (240, 196, 30), 0.6),
        "news_blue": material("news_blue", (40, 90, 170), 0.5),
        "mail_blue": material("mail_blue", (30, 60, 130), 0.5),
        "glass": material("glass", (32, 42, 56), 0.15),
        "payphone": material("payphone", (230, 190, 40), 0.5),
        "payphone_sign": material("payphone_sign", (30, 140, 220), 0.4),
        "concrete": material("concrete", (160, 158, 150), 0.95),
        "ac": material("ac", (205, 208, 210), 0.6),
        "tank_wood": material("tank_wood", (120, 82, 50), 0.9),
        # Lighter tops for the kit seen from above: weathered boards and tar felt.
        "tank_lid": material("tank_lid", (97, 70, 48), 0.9),
        "tar_roof": material("tar_roof", (97, 97, 99), 0.9),
        "white": material("white", (230, 232, 235), 0.5),
        "trunk": material("trunk", (92, 64, 42), 0.9),
        "leaf": material("leaf", (60, 130, 60), 0.85),
        "leaf_dark": material("leaf_dark", (36, 96, 52), 0.85),
        "palm_leaf": material("palm_leaf", (88, 150, 60), 0.85),
        "ramp": material("ramp", (110, 116, 124), 0.5),
        "barrier_orange": material("barrier_orange", (235, 110, 30), 0.6),
        "booth_wall": material("booth_wall", (196, 190, 176), 0.9),
        "booth_roof": material("booth_roof", (140, 144, 152), 0.7),
        "spray_sign": material("spray_sign", (230, 60, 140), 0.4),
        "police_lamp": material("police_lamp", (60, 120, 255), 0.3),
        "police_blue": material("police_blue", (24, 48, 120), 0.5),
        "chequer_black": material("chequer_black", (20, 20, 22), 0.6),
        "export_sign": material("export_sign", (40, 200, 90), 0.4),
        "garage_door": material("garage_door", (120, 126, 132), 0.6),
        "frenzy": material("frenzy", (255, 60, 60), 0.3),
        "cone_orange": material("cone_orange", (250, 100, 20), 0.6),
        # Street props, round 2 (colours from src/render/propStandIns.ts).
        "blink_amber": material("blink_amber", (255, 176, 32), 0.3),
        "roadwork_sign": material("roadwork_sign", (255, 148, 24), 0.5),
        "sign_black": material("sign_black", (20, 20, 20), 0.6),
        "steel_plate": material("steel_plate", (92, 98, 103), 0.5),
        "trench": material("trench", (36, 28, 20), 0.95),
        "spoil": material("spoil", (125, 100, 72), 0.95),
        "skip_paint": material("skip_paint", (230, 174, 23), 0.6),
        "rubble": material("rubble", (123, 116, 106), 0.95),
        "rubble_dark": material("rubble_dark", (89, 75, 61), 0.95),
        "digger_paint": material("digger_paint", (240, 180, 24), 0.5),
        "track": material("track", (35, 35, 35), 0.8),
        "toilet_blue": material("toilet_blue", (45, 111, 194), 0.6),
        "toilet_door": material("toilet_door", (32, 84, 150), 0.6),
        "toilet_roof": material("toilet_roof", (228, 230, 226), 0.6),
        "cart_steel": material("cart_steel", (201, 204, 208), 0.35),
        "umbrella_red": material("umbrella_red", (200, 48, 42), 0.7),
        "umbrella_yellow": material("umbrella_yellow", (242, 194, 27), 0.7),
        "coffee_brown": material("coffee_brown", (107, 66, 40), 0.7),
        "canopy_green": material("canopy_green", (31, 90, 68), 0.7),
        "canopy_cream": material("canopy_cream", (239, 226, 200), 0.7),
        "fruit_red": material("fruit_red", (216, 50, 42), 0.7),
        "fruit_orange": material("fruit_orange", (240, 138, 26), 0.7),
        "fruit_yellow": material("fruit_yellow", (242, 208, 42), 0.7),
        "fruit_green": material("fruit_green", (108, 184, 58), 0.7),
        "awning_green": material("awning_green", (47, 138, 74), 0.7),
        "shelter_glass": material("shelter_glass", (127, 159, 174), 0.15),
        "shelter_roof": material("shelter_roof", (214, 218, 221), 0.6),
        "stripe_bus": material("stripe_bus", (31, 111, 209), 0.4),
        "ad_panel": material("ad_panel", (243, 231, 200), 0.3),
        "bike_frame": material("bike_frame", (47, 163, 107), 0.5),
        "flowers": material("flowers", (216, 72, 122), 0.7),
        "meter": material("meter", (61, 68, 72), 0.5),
        "meter_cap": material("meter_cap", (201, 162, 39), 0.5),
        "recycle_blue": material("recycle_blue", (42, 98, 184), 0.6),
        "recycle_lid": material("recycle_lid", (75, 134, 214), 0.6),
        "umbrella_cream": material("umbrella_cream", (239, 228, 204), 0.7),
        "paint": material("paint", (200, 42, 42), 0.5),
        "atm_body": material("atm_body", (91, 102, 112), 0.5),
        "screen": material("screen", (89, 198, 255), 0.2),
        "stripe_atm": material("stripe_atm", (42, 125, 225), 0.4),
        "cart_red": material("cart_red", (200, 48, 42), 0.5),
        # The sticky charge on a roof (§15; weapons.glb's held one uses the same colours).
        "charge_body": material("charge_body", (64, 68, 72), 0.8),
        "charge_tape": material("charge_tape", (220, 200, 140), 0.6),
        "charge_box": material("charge_box", (210, 30, 30), 0.5),
        "charge_glow": material("charge_glow", (255, 70, 50), 0.3),
        # Low Key (§16): beach, shore and landmarks.
        "stripe_coral": material("stripe_coral", (242, 112, 92), 0.6),
        "stripe_teal": material("stripe_teal", (24, 168, 172), 0.6),
        "stripe_yellow": material("stripe_yellow", (246, 204, 60), 0.6),
        "cushion": material("cushion", (40, 170, 176), 0.8),
        "tower_wall": material("tower_wall", (126, 206, 200), 0.8),
        "red_cross": material("red_cross", (210, 36, 32), 0.6),
        "flag_red": material("flag_red", (220, 44, 36), 0.7),
        "blossom": material("blossom", (226, 62, 30), 0.85),
        # The fire station.
        "fire_brick": material("fire_brick", (158, 46, 36), 0.9),
        "fire_door": material("fire_door", (196, 34, 30), 0.5),
        "window_glow": material("window_glow", (60, 70, 82), 0.2),
        "blossom_orange": material("blossom_orange", (244, 112, 32), 0.85),
        "blossom_deep": material("blossom_deep", (186, 34, 28), 0.85),
        "pole_wood": material("pole_wood", (108, 90, 74), 0.95),
        "insulator": material("insulator", (150, 190, 170), 0.3),
        "transformer": material("transformer", (128, 134, 138), 0.6),
        "lamp_glow": material("lamp_glow", (255, 236, 180), 0.3),
        "signal_yellow": material("signal_yellow", (236, 186, 24), 0.5),
        "signal_red_glow": material("signal_red_glow", (220, 40, 30), 0.3),
        "signal_amber_glow": material("signal_amber_glow", (245, 170, 30), 0.3),
        "signal_green_glow": material("signal_green_glow", (40, 200, 90), 0.3),
        "pennant_red": material("pennant_red", (222, 40, 36), 0.7),
        "pennant_yellow": material("pennant_yellow", (246, 204, 40), 0.7),
        "pennant_blue": material("pennant_blue", (36, 92, 200), 0.7),
        "lighthouse_white": material("lighthouse_white", (236, 236, 230), 0.6),
        "lighthouse_red": material("lighthouse_red", (192, 32, 26), 0.6),
        "lantern_glow": material("lantern_glow", (255, 234, 178), 0.2),
        "wood_light": material("wood_light", (176, 128, 80), 0.9),
        # Lived-in (round 3): foliage and clutter on both maps.
        "leaf_light": material("leaf_light", (104, 162, 72), 0.85),
        "leaf_olive": material("leaf_olive", (88, 118, 54), 0.85),
        "flower_white": material("flower_white", (240, 236, 226), 0.7),
        "flower_yellow": material("flower_yellow", (246, 204, 60), 0.7),
        "terracotta": material("terracotta", (186, 96, 60), 0.9),
        "bag_black": material("bag_black", (34, 36, 40), 0.4),
        "bag_grey": material("bag_grey", (70, 74, 80), 0.4),
        "cardboard": material("cardboard", (176, 138, 92), 0.95),
        "cardboard_dark": material("cardboard_dark", (150, 114, 74), 0.95),
        "tape": material("tape", (214, 196, 150), 0.6),
        "pallet_wood": material("pallet_wood", (188, 154, 106), 0.95),
        "flamingo_pink": material("flamingo_pink", (246, 116, 168), 0.6),
        "agave_blue": material("agave_blue", (112, 152, 130), 0.8),
        "palmetto": material("palmetto", (66, 128, 66), 0.85),
        "trap_mesh": material("trap_mesh", (72, 108, 98), 0.8),
        # Signs and lawn ornaments (round 4).
        "stop_red": material("stop_red", (196, 30, 32), 0.5),
        "street_green": material("street_green", (26, 112, 66), 0.5),
        "stone": material("stone", (156, 150, 140), 0.95),
        "water_blue": material("water_blue", (112, 176, 214), 0.2),
        "gnome_blue": material("gnome_blue", (52, 86, 178), 0.7),
        "skin": material("skin", (236, 184, 152), 0.8),
        "shingle": material("shingle", (124, 62, 46), 0.9),
        # Litter and dumped junk (round 5).
        "tyre_rubber": material("tyre_rubber", (46, 46, 49), 0.9),
        "tyre_hole": material("tyre_hole", (14, 14, 16), 1.0),
        "mattress": material("mattress", (222, 214, 190), 0.95),
        "mattress_stain": material("mattress_stain", (178, 150, 98), 0.95),
        "mattress_stripe": material("mattress_stripe", (126, 144, 168), 0.95),
        "sofa_cushion": material("sofa_cushion", (178, 166, 140), 0.95),
        "foam": material("foam", (234, 214, 128), 0.95),
        "can_red": material("can_red", (204, 40, 36), 0.3),
        "newsprint": material("newsprint", (204, 202, 192), 0.95),
        "bottle_green": material("bottle_green", (58, 124, 72), 0.2),
        "packet_yellow": material("packet_yellow", (238, 192, 40), 0.5),
        "appliance": material("appliance", (228, 226, 216), 0.5),
        "rust": material("rust", (150, 84, 46), 0.95),
    }


# ---------------------------------------------------------------- street

def streetlamp(m):
    # ~6 m pole at the kerb, arm reaching 1.8 m out over the road (toward -Y), lamp head at the tip.
    return [
        cylinder("streetlamp_base", 0.17, 0.5, (0, 0, 0.25), m["pole"], verts=8),
        cylinder("streetlamp_pole", 0.08, 6.0, (0, 0, 3.0), m["pole"], verts=6, radius2=0.06),
        box("streetlamp_arm", (0.08, 1.9, 0.08), (0, -0.9, 6.0), m["pole"]),
        box("streetlamp_head", (0.46, 0.9, 0.14), (0, -1.85, 5.96), m["pole"]),
        box("streetlamp_lamp", (0.38, 0.8, 0.04), (0, -1.85, 5.87), m["lamp"]),
        # A lens on top too: the camera looks down on the head, never up into it.
        box("streetlamp_toplens", (0.3, 0.66, 0.02), (0, -1.85, 6.04), m["lamp"]),
    ]


def traffic_light(m):
    parts = [
        cylinder("traffic_light_pole", 0.07, 3.6, (0, 0, 1.8), m["pole"], verts=6),
        box("traffic_light_head", (0.34, 0.26, 0.95), (0, 0, 3.55), m["signal_box"]),
        box("traffic_light_back", (0.5, 0.04, 1.15), (0, 0.15, 3.55), m["dark"]),
    ]
    for i, colour in enumerate(("light_red", "light_amber", "light_green")):
        z = 3.85 - i * 0.3
        parts.append(cylinder(f"traffic_light_{colour}", 0.09, 0.04, (0, -0.14, z), m[colour], verts=8,
                              rotation=(90, 0, 0)))
        parts.append(box(f"traffic_light_visor{i}", (0.22, 0.12, 0.02), (0, -0.19, z + 0.11), m["signal_box"]))
        # The same light on the head's top (lit by the cycle like the lens): what reads from above.
        parts.append(box(f"traffic_light_top{i}", (0.1, 0.2, 0.02), (-0.11 + i * 0.11, 0, 4.035), m[colour]))
    return parts


def hydrant(m):
    h = m["hydrant"]
    return [
        cylinder("hydrant_base", 0.17, 0.08, (0, 0, 0.04), h, verts=8),
        cylinder("hydrant_body", 0.12, 0.5, (0, 0, 0.33), h, verts=8),
        cylinder("hydrant_cap", 0.14, 0.14, (0, 0, 0.63), h, verts=8, radius2=0.05),
        cylinder("hydrant_nozzles", 0.05, 0.38, (0, 0, 0.42), h, verts=6, rotation=(0, 90, 0)),
        cylinder("hydrant_front", 0.065, 0.12, (0, -0.15, 0.4), m["metal"], verts=6, rotation=(90, 0, 0)),
    ]


def bench(m):
    parts = []
    for i in range(3):  # seat slats
        parts.append(box(f"bench_seat{i}", (1.8, 0.12, 0.04), (0, -0.2 + i * 0.15, 0.45), m["wood"]))
    for i in range(2):  # back slats
        parts.append(rotate(box(f"bench_back{i}", (1.8, 0.04, 0.12), (0, 0.15, 0.65 + i * 0.17), m["wood"]),
                            (-12, 0, 0), pivot=(0, 0.15, 0.45)))
    for x in (-0.75, 0.75):
        parts.append(box(f"bench_leg{x:+.0f}", (0.06, 0.5, 0.43), (x, 0, 0.215), m["dark"]))
        parts.append(rotate(box(f"bench_post{x:+.0f}", (0.06, 0.05, 0.5), (x, 0.17, 0.7), m["dark"]),
                            (-12, 0, 0), pivot=(x, 0.17, 0.45)))
    return parts


def trash_bin(m):
    return [
        cylinder("trash_bin_body", 0.25, 0.85, (0, 0, 0.425), m["bin_green"], verts=8, radius2=0.28),
        cylinder("trash_bin_lid", 0.3, 0.1, (0, 0, 0.9), m["dark"], verts=8, radius2=0.22),
        cylinder("trash_bin_hole", 0.12, 0.02, (0, 0, 0.955), m["dark"], verts=8),
    ]


def dumpster(m):
    d = m["dumpster"]
    parts = [
        hull("dumpster_body", [(-0.95, -0.55, 0.15), (0.95, -0.55, 0.15), (-0.95, 0.5, 0.15), (0.95, 0.5, 0.15),
                               (-1.0, -0.65, 1.2), (1.0, -0.65, 1.2), (-1.0, 0.6, 1.25), (1.0, 0.6, 1.25)], d),
        # Two lids, one propped open (reads from above as a dark gap).
        box("dumpster_lid_a", (0.98, 1.3, 0.05), (-0.5, -0.02, 1.26), m["dark"]),
        rotate(box("dumpster_lid_b", (0.98, 1.3, 0.05), (0.5, -0.02, 1.26), m["dark"]), (-35, 0, 0),
               pivot=(0.5, 0.63, 1.26)),
        box("dumpster_rim", (2.04, 0.1, 0.12), (0, -0.66, 1.1), d),
    ]
    for x in (-0.8, 0.8):
        for y in (-0.4, 0.35):
            parts.append(cylinder(f"dumpster_wheel{x:+.0f}{y:+.0f}", 0.08, 0.06, (x, y, 0.08), m["dark"], verts=6,
                                  rotation=(0, 90, 0)))
    return parts


def bollard(m):
    return [
        cylinder("bollard_post", 0.1, 0.9, (0, 0, 0.45), m["pole"], verts=8),
        cylinder("bollard_band", 0.105, 0.1, (0, 0, 0.75), m["hazard"], verts=8),
        cylinder("bollard_top", 0.1, 0.06, (0, 0, 0.93), m["pole"], verts=8, radius2=0.06),
    ]


def newspaper_box(m):
    return [
        box("newspaper_box_body", (0.5, 0.42, 0.6), (0, 0, 0.62), m["news_blue"], bevel=0.02),
        box("newspaper_box_window", (0.38, 0.02, 0.24), (0, -0.21, 0.7), m["glass"]),
        box("newspaper_box_top", (0.54, 0.46, 0.05), (0, 0, 0.945), m["news_blue"]),
        box("newspaper_box_legs", (0.42, 0.34, 0.32), (0, 0, 0.16), m["dark"]),
    ]


def mailbox(m):
    b = m["mail_blue"]
    parts = [
        box("mailbox_body", (0.5, 0.55, 0.7), (0, 0, 0.75), b),
        cylinder("mailbox_dome", 0.25, 0.55, (0, 0, 1.1), b, verts=8, rotation=(90, 0, 0)),
        box("mailbox_slot", (0.3, 0.02, 0.05), (0, -0.28, 0.95), m["dark"]),
    ]
    for x in (-0.2, 0.2):
        for y in (-0.22, 0.22):
            parts.append(box(f"mailbox_leg{x:+.1f}{y:+.1f}", (0.05, 0.05, 0.42), (x, y, 0.21), m["dark"]))
    return parts


def payphone(m):
    # Mission givers: the bright sign roof makes it visible from 20-50 m up.
    return [
        box("payphone_post", (0.12, 0.12, 2.1), (0, 0.12, 1.05), m["pole"]),
        box("payphone_box", (0.5, 0.25, 0.7), (0, 0, 1.35), m["payphone"]),
        box("payphone_handset", (0.08, 0.06, 0.24), (0.15, -0.14, 1.4), m["dark"]),
        box("payphone_keypad", (0.18, 0.02, 0.2), (-0.06, -0.13, 1.3), m["dark"]),
        box("payphone_hood", (0.9, 0.7, 0.08), (0, -0.05, 2.12), m["payphone"]),
        box("payphone_sign", (0.8, 0.6, 0.06), (0, -0.05, 2.19), m["payphone_sign"]),
        box("payphone_sign_band", (0.86, 0.04, 0.24), (0, -0.4, 2.0), m["payphone_sign"]),
    ]


# ---------------------------------------------------------------- rooftops

def ac_unit(m):
    return [
        box("ac_unit_body", (1.2, 0.9, 0.75), (0, 0, 0.4), m["ac"], bevel=0.03),
        cylinder("ac_unit_fan", 0.32, 0.04, (-0.2, 0, 0.79), m["dark"], verts=10),
        box("ac_unit_grille", (1.1, 0.02, 0.5), (0, -0.46, 0.4), m["metal"]),
        box("ac_unit_feet", (1.1, 0.8, 0.04), (0, 0, 0.02), m["dark"]),
    ]


def vent(m):
    return [
        cylinder("vent_pipe", 0.15, 0.7, (0, 0, 0.35), m["metal"], verts=8),
        cylinder("vent_cap", 0.3, 0.18, (0, 0, 0.8), m["metal"], verts=8, radius2=0.04),
        cylinder("vent_skirt", 0.24, 0.06, (0, 0, 0.03), m["dark"], verts=8),
    ]


def water_tank(m):
    parts = [
        cylinder("water_tank_barrel", 1.15, 2.0, (0, 0, 2.6), m["tank_wood"], verts=10),
        cylinder("water_tank_roof", 1.25, 0.6, (0, 0, 3.9), m["tank_lid"], verts=10, radius2=0.1),
        cylinder("water_tank_hoop", 1.17, 0.08, (0, 0, 2.2), m["dark"], verts=10),
        cylinder("water_tank_hoop2", 1.17, 0.08, (0, 0, 3.0), m["dark"], verts=10),
        box("water_tank_deck", (2.4, 2.4, 0.1), (0, 0, 1.55), m["dark"]),
    ]
    for x in (-0.85, 0.85):
        for y in (-0.85, 0.85):
            parts.append(box(f"water_tank_leg{x:+.0f}{y:+.0f}", (0.12, 0.12, 1.5), (x, y, 0.75), m["pole"]))
    return parts


def satellite_dish(m):
    dish = cylinder("satellite_dish_dish", 0.6, 0.18, (0, 0, 0), m["white"], verts=10, radius2=0.12)
    rotate(dish, (-125, 0, 0))
    dish.location = (0, -0.1, 1.0)
    return [
        box("satellite_dish_base", (0.5, 0.5, 0.1), (0, 0, 0.05), m["dark"]),
        cylinder("satellite_dish_post", 0.05, 0.9, (0, 0, 0.5), m["metal"], verts=6),
        dish,
        rotate(box("satellite_dish_feed", (0.03, 0.03, 0.55), (0, -0.35, 1.05), m["metal"]), (40, 0, 0)),
    ]


def rooftop_door(m):
    return [
        box("rooftop_door_hut", (1.5, 1.8, 2.4), (0, 0, 1.2), m["concrete"]),
        hull("rooftop_door_roof", [(-0.85, -1.0, 2.4), (0.85, -1.0, 2.4), (-0.85, 1.0, 2.4), (0.85, 1.0, 2.4),
                                   (-0.85, -1.0, 2.55), (0.85, -1.0, 2.55), (-0.85, 1.0, 2.75),
                                   (0.85, 1.0, 2.75)], m["tar_roof"]),
        box("rooftop_door_door", (0.9, 0.04, 2.0), (0, -0.91, 1.0), m["pole"]),
        box("rooftop_door_light", (0.2, 0.1, 0.12), (0, -0.95, 2.2), m["lamp"]),
    ]


def antenna(m):
    parts = [
        cylinder("antenna_mast", 0.04, 3.2, (0, 0, 1.6), m["metal"], verts=6),
        box("antenna_base", (0.4, 0.4, 0.08), (0, 0, 0.04), m["dark"]),
    ]
    for i, w in enumerate((1.2, 0.9, 0.6)):
        parts.append(box(f"antenna_bar{i}", (w, 0.03, 0.03), (0, 0, 2.3 + i * 0.35), m["metal"]))
    parts.append(box("antenna_tip", (0.08, 0.08, 0.08), (0, 0, 3.24), m["light_red"]))
    return parts


# ---------------------------------------------------------------- trees

def tree_round(m):
    return [
        cylinder("tree_round_trunk", 0.14, 2.2, (0, 0, 1.1), m["trunk"], verts=6, radius2=0.1),
        ico("tree_round_canopy", 1.6, (0, 0, 3.4), m["leaf"], subdiv=1, scale=(1, 1, 0.85)),
        ico("tree_round_top", 1.0, (0.4, -0.3, 4.3), m["leaf"], subdiv=1, scale=(1, 1, 0.8)),
    ]


def tree_tall(m):
    parts = [cylinder("tree_tall_trunk", 0.16, 1.6, (0, 0, 0.8), m["trunk"], verts=6)]
    for i, (r, z) in enumerate(((1.5, 2.4), (1.15, 3.6), (0.75, 4.7))):
        parts.append(cylinder(f"tree_tall_cone{i}", r, 1.8, (0, 0, z), m["leaf_dark"], verts=8, radius2=0.05))
    return parts


def palm(m):
    parts = []
    # Gently curving trunk in four segments.
    lean = z = 0.0
    for i in range(4):
        h = 1.8
        seg = cylinder(f"palm_trunk{i}", 0.17 - i * 0.02, h, (lean, 0, z + h / 2), m["trunk"], verts=6,
                       radius2=0.15 - i * 0.02)
        rotate(seg, (0, 4 + i * 2, 0), pivot=(lean, 0, z))
        parts.append(seg)
        lean += 0.15 + i * 0.07
        z += h * 0.995
    top = Matrix.Translation((lean, 0, z))
    # Fronds radiate from the crown and droop: a star from directly above.
    for i in range(7):
        frond = hull(f"palm_frond{i}", [(0, -0.05, 0), (0, 0.05, 0), (2.4, -0.35, -0.35), (2.4, 0.35, -0.35),
                                        (3.3, 0, -1.0), (1.2, 0, 0.12)], m["palm_leaf"])
        rotate(frond, (0, 0, 360 * i / 7), pivot=(0, 0, 0))
        frond.data.transform(top)
        parts.append(frond)
    parts.append(ico("palm_crown", 0.3, (lean, 0, z), m["trunk"], subdiv=1))
    return parts


# ---------------------------------------------------------------- stunts

def ramp(m, name="ramp", length=6.0, height=1.6, width=3.2):
    # Low edge at +Y, lip at -Y: drive up it travelling toward the model's front (game +Z).
    hl, hw = length / 2, width / 2
    deck = hull(f"{name}_deck", [(-hw, hl, 0), (hw, hl, 0), (-hw, -hl, 0), (hw, -hl, 0),
                                 (-hw, -hl, height), (hw, -hl, height)], m["ramp"])
    stripe = hull(f"{name}_lip", [(-hw - 0.01, -hl - 0.01, height - 0.25), (hw + 0.01, -hl - 0.01, height - 0.25),
                                  (-hw - 0.01, -hl - 0.01, height + 0.01), (hw + 0.01, -hl - 0.01, height + 0.01),
                                  (-hw - 0.01, -hl + 0.95, height + 0.01), (hw + 0.01, -hl + 0.95, height + 0.01)],
                  m["hazard"])
    parts = [deck, stripe]
    for x in (-hw + 0.1, hw - 0.1):
        parts.append(box(f"{name}_strut{x:+.0f}", (0.1, 0.1, height), (x, -hl + 0.06, height / 2), m["dark"]))
    return parts


def kicker(m):
    return ramp(m, "kicker", length=2.5, height=0.6, width=2.2)


# ---------------------------------------------------------------- police

def barrier(m):
    # Police sawhorse, 2.4 m wide: two striped boards on A-frame legs.
    parts = []
    for b, z in enumerate((0.95, 0.6)):
        for i in range(6):  # alternating orange / white blocks read as stripes
            mat = m["barrier_orange"] if (i + b) % 2 == 0 else m["white"]
            parts.append(box(f"barrier_board{b}_{i}", (0.4, 0.04, 0.2), (-1.0 + i * 0.4, -0.05, z), mat))
    for x in (-1.0, 1.0):
        for y in (-1, 1):
            parts.append(rotate(box(f"barrier_leg{x:+.0f}{y:+d}", (0.06, 0.06, 1.12), (x, 0, 0.53), m["dark"]),
                                (y * 14, 0, 0), pivot=(x, 0, 1.05)))
        parts.append(box(f"barrier_foot{x:+.0f}", (0.1, 0.6, 0.04), (x, 0, 0.02), m["dark"]))
    return parts


def spray_booth(m):
    # Open-fronted garage shell 6 m wide x 9 m deep x 4.5 m; the mouth faces game -Z (Blender +Y).
    W, D, H, t = 6.0, 9.0, 4.5, 0.25
    parts = [
        box("spray_booth_back", (W, t, H), (0, -D / 2 + t / 2, H / 2), m["booth_wall"]),
        box("spray_booth_roof", (W + 0.3, D + 0.3, 0.3), (0, 0, H + 0.15), m["booth_roof"]),
        box("spray_booth_door", (W - 2 * t, 0.5, 0.6), (0, D / 2 - 0.3, H - 0.3), m["metal"]),
        box("spray_booth_sign", (W * 0.75, 0.15, 0.9), (0, D / 2 + 0.1, H + 0.45), m["spray_sign"]),
        box("spray_booth_signtop", (W * 0.75, 1.2, 0.08), (0, D / 2 - 0.45, H + 0.94), m["spray_sign"]),
        box("spray_booth_nozzles", (W - 1.0, 0.25, 0.25), (0, 0, H - 0.4), m["dark"]),
    ]
    for x in (-1, 1):
        parts.append(box(f"spray_booth_wall{x:+d}", (t, D, H), (x * (W / 2 - t / 2), 0, H / 2), m["booth_wall"]))
        parts.append(box(f"spray_booth_stripe{x:+d}", (t + 0.02, D, 0.4), (x * (W / 2 - t / 2), 0, 1.0),
                         m["spray_sign"]))
    return parts


def police_sign(m):
    # Blue lamp and POLICE board over a station door: origin on the ground at the wall face,
    # everything sticks out toward the front (game +Z), the lamp at ~3.4 m.
    return [
        box("police_sign_board", (2.4, 0.12, 0.55), (0, -0.08, 3.0), m["police_blue"]),
        box("police_sign_border", (2.5, 0.1, 0.65), (0, -0.04, 3.0), m["white"]),
        box("police_sign_letters", (1.8, 0.02, 0.18), (0, -0.15, 3.0), m["white"]),
        box("police_sign_bracket", (0.08, 0.7, 0.08), (0, -0.35, 3.6), m["dark"]),
        box("police_sign_lamp", (0.34, 0.34, 0.42), (0, -0.7, 3.4), m["police_lamp"]),
        # Lit too (a dark cap read as a black square from above).
        cylinder("police_sign_cap", 0.26, 0.14, (0, -0.7, 3.68), m["police_lamp"], verts=4, radius2=0.05,
                 rotation=(0, 0, 45)),
    ]


# ---------------------------------------------------------------- activities (§8)

def start_gantry(m):
    # Start/finish arch over the 16 m road (spans X): pillars on the kerb lines either side, 17.2 m
    # apart, so the game draws it at 1:1. A white beam with black squares laid over it (chequered from
    # the side and above, half the boxes of a full chequer).
    span, h = 17.2, 5.5
    parts = []
    for x in (-1, 1):
        parts.append(box(f"start_gantry_pillar{x:+d}", (0.5, 0.5, h), (x * span / 2, 0, h / 2), m["pole"]))
        parts.append(box(f"start_gantry_foot{x:+d}", (0.9, 0.9, 0.2), (x * span / 2, 0, 0.1), m["concrete"]))
    parts.append(box("start_gantry_beam", (span, 1.0, 1.0), (0, 0, h + 0.5), m["white"]))
    cols = 11
    w = span / cols
    for i in range(cols):
        for j, y in enumerate((-0.255, 0.255)):
            if (i + j) % 2:
                parts.append(box(f"start_gantry_check{i}_{j}", (w, 0.51, 1.02), (-span / 2 + (i + 0.5) * w, y, h + 0.5),
                                 m["chequer_black"]))
    return parts


def export_bay(m):
    # Open garage at the docks, 7 x 10 x 5 m, mouth facing game -Z (Blender +Y), with a big '$' on the roof.
    W, D, H, t = 7.0, 10.0, 5.0, 0.3
    parts = [
        box("export_bay_back", (W, t, H), (0, -D / 2 + t / 2, H / 2), m["booth_wall"]),
        box("export_bay_roof", (W + 0.3, D + 0.3, 0.3), (0, 0, H + 0.15), m["booth_roof"]),
        box("export_bay_lintel", (W, 0.3, 0.8), (0, D / 2 - 0.15, H - 0.4), m["export_sign"]),
    ]
    for x in (-1, 1):
        parts.append(box(f"export_bay_wall{x:+d}", (t, D, H), (x * (W / 2 - t / 2), 0, H / 2), m["booth_wall"]))
    # '$' lying flat on the roof, readable from directly above (top of the glyph toward game -Z).
    z = H + 0.33
    g, bar = 0.5, 2.6  # stroke width, glyph width
    for name, (sx, sy, x, y) in {
        "top": (bar, g, 0, 2.0), "mid": (bar, g, 0, 0), "bot": (bar, g, 0, -2.0),
        "ul": (g, 2.0, -bar / 2 + g / 2, 1.0), "lr": (g, 2.0, bar / 2 - g / 2, -1.0),
        "stem": (g * 0.6, 5.4, 0, 0),
    }.items():
        parts.append(box(f"export_bay_dollar_{name}", (sx, sy, 0.06 if name != "stem" else 0.08), (x, y, z),
                         m["export_sign"]))
    return parts


def safehouse_door(m):
    # Roller garage door set in a wall: origin on the ground at the wall face; door faces game +Z,
    # with a lamp (material `lamp`, glows at night) over it.
    W, H = 3.2, 2.9
    parts = [
        box("safehouse_door_frame", (W + 0.4, 0.12, H + 0.25), (0, -0.03, (H + 0.25) / 2), m["dark"]),
        box("safehouse_door_door", (W, 0.08, H), (0, -0.1, H / 2), m["garage_door"]),
        box("safehouse_door_lampbracket", (0.08, 0.4, 0.08), (0, -0.2, H + 0.55), m["dark"]),
        box("safehouse_door_lamp", (0.5, 0.25, 0.14), (0, -0.4, H + 0.5), m["lamp"]),
        # The shade's top lit (seen from above, a dark one hid the lamp).
        box("safehouse_door_shade", (0.6, 0.35, 0.06), (0, -0.4, H + 0.6), m["lamp"]),
    ]
    for i in range(4):
        parts.append(box(f"safehouse_door_rib{i}", (W - 0.1, 0.04, 0.05), (0, -0.15, 0.5 + i * 0.65), m["pole"]))
    return parts


def frenzy_token(m):
    # Chunky floating '!' gem: origin at its centre (the game spins and bobs it). <= 120 tris.
    bar = hull("frenzy_token_bar", [(0, 0, 0.75), (0.22, 0, 0.45), (-0.22, 0, 0.45), (0, 0.22, 0.45),
                                    (0, -0.22, 0.45), (0.12, 0, -0.1), (-0.12, 0, -0.1), (0, 0.12, -0.1),
                                    (0, -0.12, -0.1), (0, 0, -0.22)], m["frenzy"])
    dot = hull("frenzy_token_dot", [(0, 0, -0.38), (0.15, 0, -0.53), (-0.15, 0, -0.53), (0, 0.15, -0.53),
                                    (0, -0.15, -0.53), (0, 0, -0.68)], m["frenzy"])
    return [bar, dot]


def traffic_cone(m):
    return [
        box("traffic_cone_base", (0.38, 0.38, 0.04), (0, 0, 0.02), m["cone_orange"]),
        cylinder("traffic_cone_body", 0.15, 0.66, (0, 0, 0.37), m["cone_orange"], verts=8, radius2=0.03),
        cylinder("traffic_cone_band", 0.113, 0.1, (0, 0, 0.36), m["white"], verts=8, radius2=0.093),
    ]


def road_barrier_long(m):
    # 4 m concrete jersey barrier along X: wide foot, sloped faces, narrow top; hazard band along the top.
    L = 4.0
    prof = [(-0.3, 0.0), (0.3, 0.0), (-0.3, 0.08), (0.3, 0.08), (-0.2, 0.3), (0.2, 0.3), (-0.1, 0.81), (0.1, 0.81)]
    parts = [hull("road_barrier_long_body", [(x, y, z) for x in (-L / 2, L / 2) for (y, z) in prof], m["concrete"])]
    parts.append(box("road_barrier_long_band", (L - 0.4, 0.21, 0.08), (0, 0, 0.77), m["hazard"]))
    return parts


# ---------------------------------------------------------------- street props, round 2 (§10)
# Low-tri: everything joins the one `street` family draw, and each copy in view runs its model's
# vertices, so faces nobody sees (undersides) are left out (open_box, prism, fan, strips).

def lamp_pyramid(name, x, y, z, size, m):
    """A small blinking warning lamp: a square pyramid (6 tris), reads from above."""
    h = size / 2
    return hull(name, [(x - h, y - h, z), (x + h, y - h, z), (x - h, y + h, z), (x + h, y + h, z),
                       (x, y, z + size * 0.9)], m["blink_amber"])


def traffic_barrel(m):
    o, w = m["barrier_orange"], m["white"]
    return [
        prism("traffic_barrel_drum", [(0, 0.28), (0.3, 0.3), (0.44, 0.3), (0.7, 0.3), (0.84, 0.29)], [o, w, o, w], o,
              verts=6),
        lamp_pyramid("traffic_barrel_lamp", 0, 0, 0.84, 0.18, m),
    ]


def work_barrier(m):
    # Long side along X; the face (game +Z) is Blender -Y.
    return [
        open_box("work_barrier_panel", (1.8, 0.16, 0.7), (0, 0, 0.47), m["barrier_orange"]),
        open_box("work_barrier_band", (1.82, 0.18, 0.18), (0, 0, 0.68), m["white"]),
        open_box("work_barrier_foot_l", (0.16, 0.5, 0.12), (-0.72, 0, 0.06), m["dark"]),
        open_box("work_barrier_foot_r", (0.16, 0.5, 0.12), (0.72, 0, 0.06), m["dark"]),
        lamp_pyramid("work_barrier_lamp", 0.78, 0, 0.82, 0.16, m),
    ]


def roadwork_sign(m):
    # A-frame: the face leans back from the front (Blender -Y), the dark back panel from +Y.
    tilt = 13.0
    front = rotate(open_box("roadwork_sign_face", (1.1, 0.05, 1.15), (0, -0.165, 0.6), m["roadwork_sign"]),
                   (-tilt, 0, 0), pivot=(0, -0.165, 0.6))
    band = rotate(open_box("roadwork_sign_band", (0.7, 0.03, 0.16), (0, -0.2, 0.78), m["sign_black"]),
                  (-tilt, 0, 0), pivot=(0, -0.165, 0.6))
    back = rotate(open_box("roadwork_sign_back", (1.1, 0.05, 1.15), (0, 0.165, 0.6), m["dark"]),
                  (tilt, 0, 0), pivot=(0, 0.165, 0.6))
    # From above it's two slivers: a bold amber ridge along the top.
    ridge = open_box("roadwork_sign_ridge", (1.14, 0.16, 0.08), (0, 0, 1.18), m["roadwork_sign"])
    return [front, band, back, ridge]


def steel_plate(m):
    # Lying flat over a trench, long side along Z (game), drawn only.
    return [open_box("steel_plate_plate", (1.6, 2.4, 0.04), (0, 0, 0.02), m["steel_plate"])]


def work_trench(m):
    # The cut on the +X side, the spoil heap on -X, both along the game's Z.
    parts = [open_box("work_trench_cut", (0.8, 3.6, 0.02), (0.3, 0, 0.01), m["trench"])]
    parts.append(hull("work_trench_spoil", [(-0.75, -1.5, 0), (-0.15, -1.5, 0), (-0.75, 1.5, 0), (-0.15, 1.5, 0),
                                             (-0.45, -1.2, 0.3), (-0.45, 1.1, 0.35)], m["spoil"]))
    parts.append(hull("work_trench_lump", [(-0.7, -0.4, 0), (-0.2, -0.4, 0), (-0.45, 0.3, 0), (-0.5, -0.1, 0.35)],
                      m["rubble_dark"]))
    return parts


def skip(m):
    # Sloped ends, yellow, rubble showing over the top; long side along the game's Z.
    y = m["skip_paint"]
    parts = [
        hull("skip_body", [(-0.75, -1.0, 0), (0.75, -1.0, 0), (-0.75, 1.0, 0), (0.75, 1.0, 0),
                           (-0.8, -1.3, 1.0), (0.8, -1.3, 1.0), (-0.8, 1.3, 1.0), (0.8, 1.3, 1.0)], y),
        open_box("skip_rubble", (1.4, 2.3, 0.06), (0, 0, 1.01), m["rubble"]),
        hull("skip_heap", [(-0.5, -0.6, 1.0), (0.4, -0.7, 1.0), (-0.4, 0.6, 1.0), (0.5, 0.5, 1.0), (0.05, -0.1, 1.3)],
             m["rubble"]),
        hull("skip_chunk", [(0.0, 0.2, 1.02), (0.55, 0.3, 1.02), (0.3, 0.9, 1.02), (0.3, 0.5, 1.3)], m["rubble_dark"]),
        hull("skip_chunk2", [(-0.55, -0.8, 1.02), (-0.15, -1.05, 1.02), (-0.2, -0.5, 1.02), (-0.35, -0.8, 1.22)],
             m["rubble_dark"]),
    ]
    for x in (-1, 1):  # lifting lugs on the sides
        parts.append(open_box(f"skip_lug{x:+d}", (0.12, 0.3, 0.2), (x * 0.82, 0, 0.75), m["dark"]))
    return parts


def mini_digger(m):
    # Tracks along Y, house and cab behind, boom and bucket out in front (Blender -Y) on the -X side.
    p = m["digger_paint"]
    parts = []
    for x in (-0.55, 0.55):
        parts.append(hull(f"mini_digger_track{x:+.0f}", [(x - 0.19, -0.7, 0), (x + 0.19, -0.7, 0), (x - 0.19, 1.3, 0),
                                                          (x + 0.19, 1.3, 0), (x - 0.19, -0.85, 0.4),
                                                          (x + 0.19, -0.85, 0.4), (x - 0.19, 1.45, 0.4),
                                                          (x + 0.19, 1.45, 0.4)], m["track"]))
    parts += [
        open_box("mini_digger_house", (1.3, 1.4, 0.75), (0, 0.35, 0.8), p),
        open_box("mini_digger_weight", (1.3, 0.3, 0.6), (0, 1.15, 0.75), p),
        open_box("mini_digger_cab", (0.85, 0.9, 0.85), (0.15, 0.5, 1.6), m["glass"]),
        open_box("mini_digger_roof", (0.95, 1.0, 0.08), (0.15, 0.5, 2.07), p),
    ]
    # Boom up and out from the house's front, then the arm down to the bucket on the ground.
    parts.append(rotate(box("mini_digger_boom", (0.22, 0.22, 1.1), (-0.35, -0.55, 1.35), p), (-50, 0, 0),
                        pivot=(-0.35, -0.55, 1.35)))
    parts.append(rotate(box("mini_digger_arm", (0.18, 0.18, 1.0), (-0.35, -1.2, 1.0), p), (25, 0, 0),
                        pivot=(-0.35, -1.2, 1.0)))
    parts.append(hull("mini_digger_bucket", [(-0.6, -1.15, 0.0), (-0.1, -1.15, 0.0), (-0.6, -1.45, 0.05),
                                              (-0.1, -1.45, 0.05), (-0.6, -1.1, 0.45), (-0.1, -1.1, 0.45),
                                              (-0.6, -1.4, 0.45), (-0.1, -1.4, 0.45)], m["dark"]))
    return parts


def portable_toilet(m):
    return [
        open_box("portable_toilet_body", (1.1, 1.1, 2.2), (0, 0, 1.1), m["toilet_blue"]),
        open_box("portable_toilet_door", (0.7, 0.03, 1.9), (0, -0.56, 1.0), m["toilet_door"]),
        open_box("portable_toilet_roof", (1.16, 1.16, 0.1), (0, 0, 2.25), m["toilet_roof"]),
        open_box("portable_toilet_vent", (0.14, 0.14, 0.2), (0.35, 0.35, 2.4), m["dark"]),
    ]


def food_cart_hotdog(m):
    # Serving side to the front (Blender -Y); the quartered umbrella is what reads from above.
    return [
        open_box("food_cart_hotdog_body", (1.6, 0.8, 0.6), (0, 0, 0.62), m["cart_steel"]),
        open_box("food_cart_hotdog_glass", (1.2, 0.04, 0.22), (0, -0.3, 1.03), m["glass"]),
        open_box("food_cart_hotdog_leg", (0.08, 0.5, 0.32), (0.7, 0, 0.16), m["dark"]),
        cylinder("food_cart_hotdog_wheel_l", 0.3, 0.06, (-0.5, -0.43, 0.3), m["dark"], verts=6, rotation=(90, 0, 0)),
        cylinder("food_cart_hotdog_wheel_r", 0.3, 0.06, (-0.5, 0.43, 0.3), m["dark"], verts=6, rotation=(90, 0, 0)),
        open_box("food_cart_hotdog_handle", (0.06, 0.6, 0.06), (0.9, 0, 0.95), m["pole"]),
        open_box("food_cart_hotdog_pole", (0.05, 0.05, 1.1), (0, 0, 1.47), m["pole"]),
        fan("food_cart_hotdog_umbrella", 1.0, 1.95, 0.25,
            lambda i: m["umbrella_red"] if (i // 2) % 2 == 0 else m["umbrella_yellow"], segs=8, spin=0.0),
    ]


def food_cart_coffee(m):
    return [
        open_box("food_cart_coffee_body", (1.5, 0.8, 0.75), (0, 0, 0.68), m["coffee_brown"]),
        cylinder("food_cart_coffee_wheel_l", 0.3, 0.06, (0.45, -0.43, 0.3), m["dark"], verts=6, rotation=(90, 0, 0)),
        cylinder("food_cart_coffee_wheel_r", 0.3, 0.06, (0.45, 0.43, 0.3), m["dark"], verts=6, rotation=(90, 0, 0)),
        open_box("food_cart_coffee_leg", (0.08, 0.5, 0.3), (-0.65, 0, 0.15), m["dark"]),
        cylinder("food_cart_coffee_urn", 0.14, 0.32, (-0.35, -0.1, 1.21), m["cart_steel"], verts=6),
        # Two posts at the back (Blender +Y) carrying the striped canopy.
        open_box("food_cart_coffee_post_l", (0.05, 0.05, 0.95), (-0.68, 0.32, 1.5), m["pole"]),
        open_box("food_cart_coffee_post_r", (0.05, 0.05, 0.95), (0.68, 0.32, 1.5), m["pole"]),
        strips("food_cart_coffee_canopy", -0.9, 0.9, [-0.6, -0.3, 0.0, 0.3, 0.6], 1.9, 2.0,
               [m["canopy_green"], m["canopy_cream"]]),
    ]


def fruit_stand(m):
    # Crates at the front (Blender -Y), an awning over the back half only.
    parts = [open_box("fruit_stand_table", (2.0, 1.0, 0.8), (0, 0, 0.4), m["wood"])]
    for i, c in enumerate(("fruit_red", "fruit_orange", "fruit_yellow", "fruit_green")):
        parts.append(open_box(f"fruit_stand_crate{i}", (0.46, 0.5, 0.22), (-0.72 + i * 0.48, -0.2, 0.91), m[c]))
    for x in (-1.0, 1.0):
        parts.append(open_box(f"fruit_stand_post{x:+.0f}", (0.05, 0.05, 1.2), (x, 0.45, 1.4), m["pole"]))
    parts.append(strips("fruit_stand_awning", -1.1, 1.1, [-0.05, 0.13, 0.31, 0.49, 0.7], 1.95, 2.05,
                        [m["awning_green"], m["white"]]))
    return parts


def bus_shelter(m):
    # Open to the road (Blender -Y). The game's walls: back y +0.33..+0.45, ends x ±1.6..±1.72.
    g = m["shelter_glass"]
    return [
        open_box("bus_shelter_back", (3.44, 0.06, 2.1), (0, 0.39, 1.15), g),
        open_box("bus_shelter_end_l", (0.06, 0.75, 2.1), (-1.66, 0.05, 1.15), g),
        open_box("bus_shelter_end_r", (0.08, 0.75, 2.1), (1.66, 0.05, 1.15), m["ad_panel"]),
        open_box("bus_shelter_bench", (2.2, 0.36, 0.06), (0, 0.22, 0.45), m["wood"]),
        open_box("bus_shelter_bench_leg_l", (0.06, 0.3, 0.42), (-0.9, 0.24, 0.21), m["dark"]),
        open_box("bus_shelter_bench_leg_r", (0.06, 0.3, 0.42), (0.9, 0.24, 0.21), m["dark"]),
        open_box("bus_shelter_post_l", (0.07, 0.07, 2.2), (-1.66, -0.31, 1.1), m["pole"]),
        open_box("bus_shelter_post_r", (0.07, 0.07, 2.2), (1.66, -0.31, 1.1), m["pole"]),
        open_box("bus_shelter_roof", (3.6, 0.95, 0.08), (0, 0.06, 2.24), m["shelter_roof"]),
        open_box("bus_shelter_stripe", (3.6, 0.18, 0.1), (0, -0.38, 2.25), m["stripe_bus"]),
        open_box("bus_shelter_flagpole", (0.07, 0.07, 2.55), (1.95, -0.32, 1.275), m["pole"]),
        open_box("bus_shelter_flag", (0.42, 0.12, 0.42), (1.95, -0.32, 2.51), m["stripe_bus"]),
    ]


def bike_rack(m):
    met = m["metal"]
    parts = [open_box("bike_rack_rail", (1.8, 0.08, 0.06), (0, 0, 0.03), met)]
    for i, x in enumerate((-0.62, 0.0, 0.62)):  # hoops along X: thin plates, lines from above
        parts.append(open_box(f"bike_rack_hoop{i}", (0.5, 0.05, 0.8), (x, 0, 0.4), met))
    # One bike locked to it, in front (Blender -Y): wheels and frame are thin plates.
    parts += [
        open_box("bike_rack_bike_frame", (1.1, 0.06, 0.35), (0.1, -0.14, 0.58), m["bike_frame"]),
        open_box("bike_rack_bike_wheel_f", (0.62, 0.04, 0.62), (0.62, -0.14, 0.31), m["dark"]),
        open_box("bike_rack_bike_wheel_b", (0.62, 0.04, 0.62), (-0.42, -0.14, 0.31), m["dark"]),
        open_box("bike_rack_bike_bars", (0.06, 0.5, 0.05), (0.62, -0.14, 0.92), m["dark"]),
    ]
    return parts


def planter(m):
    return [
        open_box("planter_trough", (1.2, 0.7, 0.5), (0, 0, 0.25), m["concrete"]),
        hull("planter_shrub", [(-0.5, -0.25, 0.48), (0.2, -0.27, 0.48), (-0.45, 0.25, 0.48), (0.25, 0.24, 0.48),
                               (-0.15, 0.0, 0.92), (-0.4, -0.05, 0.8), (0.05, 0.15, 0.85)], m["leaf"]),
        hull("planter_flowers", [(0.15, -0.2, 0.5), (0.55, -0.2, 0.5), (0.15, 0.2, 0.5), (0.55, 0.2, 0.5),
                                 (0.35, 0.0, 0.72)], m["flowers"]),
    ]


def parking_meter(m):
    return [
        open_box("parking_meter_pole", (0.07, 0.07, 1.0), (0, 0, 0.5), m["meter"]),
        open_box("parking_meter_head", (0.22, 0.16, 0.36), (0, 0, 1.18), m["meter"]),
        open_box("parking_meter_window", (0.14, 0.02, 0.1), (0, -0.08, 1.26), m["glass"]),
        open_box("parking_meter_cap", (0.24, 0.18, 0.05), (0, 0, 1.385), m["meter_cap"]),
    ]


def recycling_bin(m):
    return [
        open_box("recycling_bin_body", (0.6, 0.6, 0.92), (0, 0, 0.46), m["recycle_blue"]),
        open_box("recycling_bin_lid", (0.64, 0.64, 0.06), (0, 0, 0.95), m["recycle_lid"]),
        open_box("recycling_bin_slot", (0.4, 0.1, 0.015), (0, -0.08, 0.985), m["white"]),
        open_box("recycling_bin_badge", (0.24, 0.02, 0.24), (0, -0.305, 0.6), m["white"]),
    ]


def cafe_table(m):
    parts = [
        open_box("cafe_table_pole", (0.05, 0.05, 2.05), (0, 0, 1.025), m["pole"]),
        open_box("cafe_table_top", (0.7, 0.7, 0.04), (0, 0, 0.74), m["white"]),
    ]
    for x in (-1, 1):  # a chair either side along X, backs outward
        parts.append(open_box(f"cafe_table_seat{x:+d}", (0.4, 0.4, 0.05), (x * 0.6, 0, 0.45), m["dark"]))
        parts.append(open_box(f"cafe_table_back{x:+d}", (0.05, 0.4, 0.85), (x * 0.78, 0, 0.425), m["dark"]))
    parts.append(fan("cafe_table_umbrella", 0.85, 1.95, 0.2,
                     lambda i: m["umbrella_cream"] if (i // 2) % 2 == 0 else m["paint"], segs=8))
    return parts


def vending_machine(m):
    return [
        open_box("vending_machine_body", (1.0, 0.8, 1.85), (0, 0, 0.925), m["paint"]),
        open_box("vending_machine_panel", (0.65, 0.02, 1.1), (-0.1, -0.41, 1.15), m["ad_panel"]),
        open_box("vending_machine_slot", (0.2, 0.02, 0.5), (0.33, -0.41, 1.1), m["dark"]),
        open_box("vending_machine_top", (0.9, 0.22, 0.03), (0, -0.12, 1.865), m["white"]),
    ]


def atm(m):
    return [
        open_box("atm_body", (0.8, 0.6, 1.7), (0, 0, 0.85), m["atm_body"]),
        open_box("atm_screen", (0.45, 0.02, 0.35), (0, -0.31, 1.18), m["screen"]),
        open_box("atm_shelf", (0.6, 0.18, 0.05), (0, -0.38, 0.95), m["dark"]),
        open_box("atm_stripe", (0.84, 0.64, 0.12), (0, 0, 1.76), m["stripe_atm"]),
    ]


def charge_stuck(m):
    # §15: the sticky charge as it sits on a car, life size (the game draws it 3x): origin at the
    # base centre, long side across (X). The game tumbles the same mesh in flight, so the brick and
    # its tape keep their undersides. The detonator's top is `charge_glow`, the face the game blinks
    # a red light over. The aerial is a chunky stub (3x makes wires vanish).
    det = open_box("charge_stuck_det", (0.05, 0.055, 0.03), (0.032, 0, 0.085), m["charge_box"])
    det.data.materials.append(m["charge_glow"])
    for poly in det.data.polygons:
        if poly.normal.z > 0.9:
            poly.material_index = 1
    return [
        box("charge_stuck_brick", (0.16, 0.11, 0.07), (0, 0, 0.035), m["charge_body"]),
        box("charge_stuck_tape", (0.035, 0.116, 0.074), (-0.03, 0, 0.036), m["charge_tape"]),
        det,
        open_box("charge_stuck_aerial", (0.014, 0.014, 0.03), (0.049, 0.019, 0.115), m["dark"]),
    ]


def shopping_cart(m):
    # The handle at the back (game -Z, Blender +Y).
    return [
        hull("shopping_cart_basket", [(-0.25, -0.4, 0.4), (0.25, -0.4, 0.4), (-0.27, 0.42, 0.4), (0.27, 0.42, 0.4),
                                      (-0.27, -0.45, 0.9), (0.27, -0.45, 0.9), (-0.28, 0.45, 0.9),
                                      (0.28, 0.45, 0.9)], m["metal"]),
        open_box("shopping_cart_base", (0.45, 0.75, 0.12), (0, 0, 0.14), m["dark"]),
        open_box("shopping_cart_handle", (0.55, 0.06, 0.06), (0, 0.48, 0.97), m["cart_red"]),
    ]


# ---------------------------------------------------------------- Low Key, the island (§16)

def tri_mesh(name, tris, mat_of):
    """Loose single-sided triangles [(a, b, c, key)], each in material mat_of[key] (pennants, cords)."""
    import bmesh

    from lib.common import _mesh_object

    mats = []
    for *_, k in tris:
        if mat_of[k] not in mats:
            mats.append(mat_of[k])
    bm = bmesh.new()
    for a, b, c, k in tris:
        f = bm.faces.new((bm.verts.new(a), bm.verts.new(b), bm.verts.new(c)))
        f.material_index = mats.index(mat_of[k])
    return _mesh_object(name, bm, mats)


def beach_umbrella(m):
    # Pole leant 14° toward the front (Blender -Y), a striped coral-and-teal canopy on top.
    parts = [
        open_box("beach_umbrella_pole", (0.05, 0.05, 2.3), (0, 0, 1.15), m["white"]),
        fan("beach_umbrella_canopy", 1.2, 1.95, 0.4,
            lambda i: m["stripe_coral"] if i % 2 == 0 else m["stripe_teal"], segs=8, centre=(0, 0)),
        open_box("beach_umbrella_tip", (0.06, 0.06, 0.12), (0, 0, 2.4), m["white"]),
    ]
    for p in parts:
        rotate(p, (14, 0, 0), pivot=(0, 0, 0))
    return parts


def beach_lounger(m):
    # 2 m long along Y; the backrest raised at the back (Blender +Y), feet toward the front.
    return [
        open_box("beach_lounger_frame", (0.66, 1.3, 0.06), (0, -0.33, 0.3), m["white"]),
        open_box("beach_lounger_cushion", (0.58, 1.24, 0.06), (0, -0.33, 0.36), m["cushion"]),
        rotate(open_box("beach_lounger_back", (0.6, 0.72, 0.08), (0, 0.66, 0.36), m["cushion"]), (40, 0, 0),
               pivot=(0, 0.32, 0.33)),
        open_box("beach_lounger_legs_f", (0.62, 0.05, 0.27), (0, -0.92, 0.135), m["white"]),
        open_box("beach_lounger_legs_b", (0.62, 0.05, 0.27), (0, 0.3, 0.135), m["white"]),
    ]


def lifeguard_tower(m):
    # Hut on four legs over a 1.8 m deck, a ramp down the front (Blender -Y), red cross on each side.
    deck_z = 1.8
    parts = []
    for x in (-1.1, 1.1):
        for y in (-1.3, 1.0):
            parts.append(open_box(f"lifeguard_tower_leg{x:+.0f}{y:+.0f}", (0.14, 0.14, deck_z),
                                  (x, y, deck_z / 2), m["white"]))
    parts += [
        box("lifeguard_tower_deck", (2.6, 3.0, 0.12), (0, -0.15, deck_z + 0.06), m["wood"]),
        open_box("lifeguard_tower_hut", (2.2, 2.0, 1.7), (0, 0.35, deck_z + 0.97), m["tower_wall"]),
        open_box("lifeguard_tower_window", (2.24, 0.6, 0.55), (0, -0.4, deck_z + 1.3), m["glass"]),
        hull("lifeguard_tower_roof", [(-1.35, -1.0, deck_z + 1.82), (1.35, -1.0, deck_z + 1.82),
                                      (-1.35, 1.6, deck_z + 1.82), (1.35, 1.6, deck_z + 1.82),
                                      (-1.35, 1.6, deck_z + 1.9), (1.35, 1.6, deck_z + 1.9),
                                      (0, 0.3, deck_z + 2.25)], m["white"]),
        # Rail round the open front of the deck.
        open_box("lifeguard_tower_rail_f", (1.4, 0.05, 0.05), (-0.58, -1.63, deck_z + 0.95), m["white"]),
        rotate(open_box("lifeguard_tower_ramp", (1.0, 4.4, 0.08), (0.65, -3.5, deck_z / 2), m["wood"]),
               (24.0, 0, 0), pivot=(0.65, -3.5, deck_z / 2)),
    ]
    for x in (-1, 1):
        parts.append(open_box(f"lifeguard_tower_rail_s{x:+d}", (0.05, 1.3, 0.05),
                              (x * 1.28, -1.0, deck_z + 0.95), m["white"]))
        parts.append(open_box(f"lifeguard_tower_post{x:+d}", (0.05, 0.05, 0.95),
                              (x * 1.28, -1.63, deck_z + 0.48), m["white"]))
        # Red cross on each side wall.
        parts.append(open_box(f"lifeguard_tower_cross_v{x:+d}", (0.03, 0.22, 0.75),
                              (x * 1.115, 0.45, deck_z + 1.0), m["red_cross"]))
        parts.append(open_box(f"lifeguard_tower_cross_h{x:+d}", (0.03, 0.75, 0.22),
                              (x * 1.115, 0.45, deck_z + 1.0), m["red_cross"]))
    parts.append(open_box("lifeguard_tower_flagpole", (0.05, 0.05, 1.6), (1.2, 1.4, deck_z + 2.6), m["white"]))
    parts.append(open_box("lifeguard_tower_flag", (0.03, 0.7, 0.45), (1.2, 1.05, deck_z + 3.15), m["flag_red"]))
    return parts


def _blob(name, cx, cy, cz, rx, ry, rz, seed, mat, n=11):
    """A lumpy convex clump of foliage (deterministic per seed)."""
    import random

    rnd = random.Random(seed)
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n + rnd.uniform(-0.25, 0.25)
        k = rnd.uniform(0.8, 1.0)
        pts.append((cx + rx * k * math.cos(a), cy + ry * k * math.sin(a), cz + rnd.uniform(-0.2, 0.1) * rz))
    pts.append((cx, cy, cz + rz))
    pts.append((cx + rnd.uniform(-0.3, 0.3) * rx, cy + rnd.uniform(-0.3, 0.3) * ry, cz + 0.8 * rz))
    pts.append((cx, cy, cz - 0.45 * rz))
    return hull(name, pts, mat)


def flame_tree(m):
    # Royal poinciana: short trunk splitting low into spreading limbs; a wide, flat umbrella crown
    # ~7 m across in red-orange clumps with some green showing.
    parts = [cylinder("flame_tree_trunk", 0.3, 1.8, (0, 0, 0.9), m["trunk"], verts=6, radius2=0.22)]
    for i, a in enumerate((20, 140, 260)):
        limb = cylinder(f"flame_tree_limb{i}", 0.14, 2.4, (0, 0, 1.2), m["trunk"], verts=5, radius2=0.08)
        rotate(limb, (0, 55, 0), pivot=(0, 0, 0))
        rotate(limb, (0, 0, a), pivot=(0, 0, 0))
        limb.data.transform(Matrix.Translation((0, 0, 1.6)))
        parts.append(limb)
    clumps = [
        (0.0, 0.0, 3.9, 2.3, 2.3, 0.7, "blossom"),
        (1.9, 0.9, 3.6, 1.7, 1.6, 0.6, "blossom_orange"),
        (-1.8, 1.1, 3.55, 1.7, 1.5, 0.6, "blossom"),
        (-0.6, -2.0, 3.6, 1.8, 1.4, 0.6, "blossom_deep"),
        (1.5, -1.5, 3.5, 1.5, 1.4, 0.55, "blossom"),
        (-2.3, -0.8, 3.4, 1.2, 1.3, 0.5, "leaf"),
        (0.4, 2.2, 3.45, 1.4, 1.1, 0.5, "blossom_deep"),
        (2.6, -0.2, 3.35, 0.9, 1.2, 0.45, "leaf"),
        (0.6, 0.6, 4.35, 1.2, 1.1, 0.4, "blossom_orange"),
    ]
    for i, (x, y, z, rx, ry, rz, mat) in enumerate(clumps):
        parts.append(_blob(f"flame_tree_clump{i}", x, y, z, rx, ry, rz, 40 + i, m[mat]))
    return parts


def _power_pole(m, name, transformer):
    # 9 m pole, crossarm across X near the top with three insulators; empties wire_l/c/r on their tips.
    top = 9.0
    parts = [
        prism(f"{name}_pole", [(0, 0.16), (top, 0.11)], [m["pole_wood"]], m["pole_wood"], verts=6),
        open_box(f"{name}_arm", (2.4, 0.12, 0.12), (0, 0, top - 0.6), m["pole_wood"]),
    ]
    for x in (-1, 1):
        parts.append(rotate(open_box(f"{name}_brace{x:+d}", (0.05, 0.05, 0.9), (x * 0.3, 0, top - 0.95),
                                     m["metal"]), (0, x * 40, 0), pivot=(x * 0.3, 0, top - 0.95)))
    for key, x, z in (("l", -1.05, top - 0.54), ("c", 0.0, top + 0.02), ("r", 1.05, top - 0.54)):
        parts.append(prism(f"{name}_insulator_{key}", [(z, 0.07), (z + 0.22, 0.045)], [m["insulator"]],
                           m["insulator"], verts=4, centre=(x, 0)))
        tip = bpy.data.objects.new(f"wire_{key}", None)
        bpy.context.scene.collection.objects.link(tip)
        tip.location = (x, 0, z + 0.22)
        parts.append(tip)
    if transformer:
        parts.append(cylinder(f"{name}_can", 0.3, 0.9, (0, 0.42, top - 2.0), m["transformer"], verts=8))
        parts.append(open_box(f"{name}_bracket", (0.1, 0.3, 0.5), (0, 0.18, top - 2.0), m["dark"]))
    return parts


def power_pole(m):
    return _power_pole(m, "power_pole", False)


def power_pole_transformer(m):
    return _power_pole(m, "power_pole_transformer", True)


def pier_lamp(m):
    # Short nautical post, a caged glass head on top.
    return [
        prism("pier_lamp_base", [(0, 0.16), (0.35, 0.12)], [m["dark"]], m["dark"], verts=6),
        prism("pier_lamp_post", [(0.35, 0.07), (2.45, 0.055)], [m["dark"]], m["dark"], verts=6),
        open_box("pier_lamp_collar", (0.28, 0.28, 0.06), (0, 0, 2.48), m["dark"]),
        open_box("pier_lamp_glass", (0.24, 0.24, 0.42), (0, 0, 2.72), m["lamp_glow"]),
        # A flat roof with a lit lens on top (from above a dark cap hid the lamp), like the streetlamp's.
        open_box("pier_lamp_roof", (0.34, 0.34, 0.05), (0, 0, 2.955), m["dark"]),
        open_box("pier_lamp_toplens", (0.18, 0.18, 0.03), (0, 0, 2.995), m["lamp_glow"]),
    ]


def traffic_signal_island(m):
    # A yellow three-light head hanging from a span wire (along X) ~5.5 m up; lenses face the front
    # (Blender -Y) and repeat on the head's top for the overhead camera. Origin on the ground below.
    z = 5.5
    parts = [
        open_box("traffic_signal_island_wire", (4.0, 0.03, 0.03), (0, 0, z + 0.62), m["dark"]),
        open_box("traffic_signal_island_hanger", (0.05, 0.05, 0.2), (0, 0, z + 0.5), m["dark"]),
        box("traffic_signal_island_head", (0.34, 0.28, 0.92), (0, 0, z), m["signal_yellow"]),
    ]
    for i, colour in enumerate(("red", "amber", "green")):
        mat = m[f"signal_{colour}_glow"]
        parts.append(open_box(f"traffic_signal_island_lens_{colour}", (0.2, 0.03, 0.2), (0, -0.15, z + 0.29 - i * 0.29),
                              mat))
        parts.append(open_box(f"traffic_signal_island_top_{colour}", (0.09, 0.2, 0.02),
                              (-0.11 + i * 0.11, 0, z + 0.47), mat))
    return parts


def flag_string(m):
    # 10 m of used-car-lot pennants on a cord sagging between two short poles (along X).
    half, top, sag = 5.0, 3.2, 0.7
    parts = [open_box(f"flag_string_pole{s:+d}", (0.08, 0.08, top + 0.1), (s * half, 0, (top + 0.1) / 2), m["pole"])
             for s in (-1, 1)]

    def cord_z(x):
        return top - sag * (1 - (x / half) ** 2)

    tris = []
    seg = 8
    for i in range(seg):  # the cord: a thin ribbon facing up
        x0, x1 = -half + 2 * half * i / seg, -half + 2 * half * (i + 1) / seg
        a, b = (x0, -0.02, cord_z(x0)), (x1, -0.02, cord_z(x1))
        c, d = (x1, 0.02, cord_z(x1)), (x0, 0.02, cord_z(x0))
        tris += [(a, b, c, "cord"), (a, c, d, "cord")]
    colours = ("pennant_red", "pennant_yellow", "pennant_blue")
    n = 16
    for i in range(n):  # pennants, leant 35° so they read from above as well as the side
        xc = -half + (i + 0.5) * 2 * half / n
        w = 0.24
        zl, zr = cord_z(xc - w), cord_z(xc + w)
        tip_z = (zl + zr) / 2 - 0.48
        tip_y = -0.34 if i % 2 == 0 else 0.34
        k = colours[i % 3]
        left, right, tip = (xc - w, 0, zl), (xc + w, 0, zr), (xc, tip_y, tip_z)
        tris += [(left, right, tip, k), (right, left, tip, k)]  # both sides
    parts.append(tri_mesh("flag_string_flags", tris,
                          {"cord": m["dark"], **{c: m[c] for c in colours}}))
    return parts


def lighthouse(m):
    # 22 m tapering white tower with a red band, a gallery and rail, a glass lantern room and a cap.
    w, r = m["lighthouse_white"], m["lighthouse_red"]
    parts = [
        prism("lighthouse_plinth", [(0, 3.0), (0.6, 2.9)], [m["concrete"]], m["concrete"], verts=10),
        prism("lighthouse_tower", [(0.6, 2.6), (8.5, 2.2), (12.5, 1.98), (18.5, 1.65)], [w, r, w], w, verts=12),
        prism("lighthouse_gallery", [(18.5, 2.35), (18.8, 2.35)], [m["dark"]], m["dark"], verts=12),
        prism("lighthouse_lantern", [(18.8, 1.25), (20.8, 1.25)], [m["lantern_glow"]], m["lantern_glow"], verts=8),
        prism("lighthouse_roof", [(20.8, 1.55), (21.1, 1.5), (21.8, 0.2)], [r, r], r, verts=8),
        prism("lighthouse_vent", [(21.8, 0.18), (22.0, 0.18)], [m["dark"]], m["dark"], verts=6),
        open_box("lighthouse_door", (1.0, 0.3, 2.0), (0, -2.55, 1.6), m["dark"]),
    ]
    # Gallery rail: a ring of 12 rails and 6 posts.
    ring_r, rail_z = 2.3, 19.75
    for i in range(12):
        a = 2 * math.pi * (i + 0.5) / 12
        seg_len = 2 * ring_r * math.sin(math.pi / 12)
        rail = open_box(f"lighthouse_rail{i}", (seg_len, 0.05, 0.05), (ring_r * math.cos(a), ring_r * math.sin(a), rail_z),
                        m["dark"])
        rotate(rail, (0, 0, math.degrees(a) + 90))
        parts.append(rail)
    for i in range(6):
        a = 2 * math.pi * i / 6
        parts.append(open_box(f"lighthouse_post{i}", (0.06, 0.06, 0.95), (ring_r * math.cos(a), ring_r * math.sin(a),
                                                                         rail_z - 0.47), m["dark"]))
    # Small windows up the tower's front.
    for i, z in enumerate((5.0, 10.5, 15.5)):
        radius = 2.6 - (2.6 - 1.65) * (z - 0.6) / 17.9
        parts.append(open_box(f"lighthouse_window{i}", (0.5, 0.2, 0.8), (0, -radius + 0.05, z), m["dark"]))
    return parts


def pier_ramp(m):
    # The ramp's footprint (6 m x 3.2 m, 1.6 m lip at the front, Blender -Y), in wood: planks across X
    # stepping up the slope over two stringers and lip posts; the top plank in hazard paint.
    L, W, H = 6.0, 3.2, 1.6
    hl, hw = L / 2, W / 2
    slope = math.atan2(H, L)
    n = 12
    parts = []
    for i in range(n):
        t = (i + 0.5) / n
        y = hl - t * L
        z = t * H
        plank = open_box(f"pier_ramp_plank{i}", (W, L / n - 0.04, 0.06), (0, y, z - 0.02),
                         m["hazard"] if i == n - 1 else (m["wood"] if i % 2 == 0 else m["wood_light"]))
        rotate(plank, (-math.degrees(slope), 0, 0))
        parts.append(plank)
    for x in (-hw + 0.15, hw - 0.15):
        parts.append(hull(f"pier_ramp_stringer{x:+.0f}", [(x - 0.08, hl, 0), (x + 0.08, hl, 0), (x - 0.08, -hl, 0),
                                                         (x + 0.08, -hl, 0), (x - 0.08, -hl, H - 0.08),
                                                         (x + 0.08, -hl, H - 0.08)], m["pole_wood"]))
        parts.append(open_box(f"pier_ramp_post{x:+.0f}", (0.16, 0.16, H - 0.05), (x, -hl + 0.1, (H - 0.05) / 2),
                              m["pole_wood"]))
    parts.append(open_box("pier_ramp_brace", (W - 0.3, 0.1, 0.12), (0, -hl + 0.1, H * 0.45), m["pole_wood"]))
    return parts


def fire_station(m):
    # A two-bay firehouse: origin on the ground at the middle of its front (doors toward game +Z,
    # Blender -Y), 13 m across and 11 m back, with a 9 m concrete apron in front where the engines
    # stand. FIRE across the flat roof, the top of the letters toward the back so it reads from
    # overhead. The doors' window strips are `window_glow` (lit warm at night).
    W, D, H, apron = 13.0, 11.0, 6.2, 9.0
    parts = [
        open_box("fire_station_walls", (W, D, H), (0, D / 2, H / 2), m["fire_brick"]),
        box("fire_station_roof", (W + 0.3, D + 0.3, 0.3), (0, D / 2, H + 0.15), m["tar_roof"]),
        box("fire_station_trim", (W + 0.1, 0.2, 0.55), (0, -0.06, H - 0.75), m["white"]),
        box("fire_station_apron", (W, apron, 0.04), (0, -apron / 2, 0.02), m["concrete"]),
    ]
    for x in (-3.2, 3.2):
        tag = f"{x:+.0f}"
        parts += [
            box(f"fire_station_frame{tag}", (4.8, 0.1, 4.5), (x, -0.05, 2.25), m["white"]),
            box(f"fire_station_door{tag}", (4.3, 0.12, 4.1), (x, -0.1, 2.05), m["fire_door"]),
            box(f"fire_station_windows{tag}", (3.7, 0.04, 0.5), (x, -0.17, 2.9), m["window_glow"]),
            box(f"fire_station_lamp{tag}", (0.5, 0.3, 0.16), (x, -0.25, 4.85), m["lamp"]),
            # Bay lines on the apron either side of the door.
            box(f"fire_station_line{tag}l", (0.14, apron - 0.6, 0.02), (x - 2.3, -apron / 2, 0.05), m["skip_paint"]),
            box(f"fire_station_line{tag}r", (0.14, apron - 0.6, 0.02), (x + 2.3, -apron / 2, 0.05), m["skip_paint"]),
        ]
        for i in range(3):
            parts.append(box(f"fire_station_rib{tag}{i}", (4.2, 0.04, 0.05), (x, -0.18, 0.7 + i * 0.6), m["white"]))
    # FIRE on the roof in strokes: (width, height, x, y) in glyph metres, y up the glyph (Blender +Y).
    z = H + 0.32
    g, gh = 0.6, 3.4  # stroke, glyph height
    glyphs = {
        "f": [(g, gh, -1.0, 0), (2.4, g, -0.1, gh / 2 - g / 2), (1.9, g, -0.35, 0.1)],
        "i": [(g, gh, 0, 0)],
        "r": [(g, gh, -1.0, 0), (2.2, g, -0.2, gh / 2 - g / 2), (2.2, g, -0.2, 0.1), (g, gh / 2, 0.8, gh / 4)],
        "e": [(g, gh, -1.0, 0), (2.4, g, -0.1, gh / 2 - g / 2), (2.0, g, -0.3, 0), (2.4, g, -0.1, -gh / 2 + g / 2)],
    }
    centres = {"f": -4.5, "i": -2.2, "r": 0.4, "e": 3.9}
    for ch, strokes in glyphs.items():
        for k, (sx, sy, x, y) in enumerate(strokes):
            parts.append(box(f"fire_station_{ch}{k}", (sx, sy, 0.06), (centres[ch] + x, D / 2 + y, z), m["white"]))
    # R's leg: from the bowl's foot down to the bottom right.
    leg = box("fire_station_rleg", (g, 2.0, 0.06), (centres["r"] + 0.35, D / 2 - gh / 4 - 0.1, z), m["white"])
    rotate(leg, (0, 0, 32), pivot=(centres["r"] + 0.35, D / 2 - gh / 4 - 0.1, z))
    parts.append(leg)
    return parts


# ---------------------------------------------------------------- lived-in (round 3)
# Foliage and clutter on both maps (src/world/clutter.ts, src/world/islandClutter.ts). Small and
# low-poly: there are hundreds of them in the street family's one draw. Seen from above, so the
# tops carry the look.

def shrub(m):
    # A round bush about 1.5 m across and 1 m high: three clumps in two greens.
    return [
        _blob("shrub_a", 0.0, 0.0, 0.5, 0.75, 0.7, 0.5, 301, m["leaf"], n=9),
        _blob("shrub_b", 0.35, 0.3, 0.42, 0.5, 0.45, 0.42, 302, m["leaf_light"], n=8),
        _blob("shrub_c", -0.35, -0.25, 0.4, 0.48, 0.5, 0.38, 303, m["leaf_dark"], n=8),
    ]


def shrub_flower(m):
    # The bush in bloom (hibiscus on the island, roses in the city): pink and white heads on top.
    parts = [
        _blob("shrub_flower_a", 0.0, 0.0, 0.5, 0.75, 0.7, 0.5, 311, m["leaf_dark"], n=9),
        _blob("shrub_flower_b", -0.3, 0.3, 0.42, 0.5, 0.45, 0.4, 312, m["leaf"], n=8),
    ]
    heads = [(0.25, -0.2, 0.95, "flowers"), (-0.3, 0.1, 0.9, "flowers"), (0.05, 0.4, 0.88, "flower_white"),
             (0.4, 0.25, 0.8, "flowers"), (-0.1, -0.45, 0.82, "flower_white")]
    for i, (x, y, z, mat) in enumerate(heads):
        parts.append(ico(f"shrub_flower_head{i}", 0.13, (x, y, z), m[mat], subdiv=1, scale=(1, 1, 0.6)))
    return parts


def hedge(m):
    # A clipped hedge 2.8 m long (along X), 0.8 m deep, 1 m high, a little lumpy along the top.
    import random

    rnd = random.Random(321)
    pts = []
    for x in (-1.4, -0.7, 0.0, 0.7, 1.4):
        for y in (-0.4, 0.4):
            pts.append((x, y, 0.0))
            pts.append((x * 0.98, y * 0.9, 0.9 + rnd.uniform(-0.05, 0.08)))
    body = hull("hedge_body", pts, m["leaf_dark"])
    top = hull("hedge_top", [(x, y * 0.8, 0.92 + rnd.uniform(0, 0.06)) for x in (-1.3, 1.3) for y in (-0.4, 0.4)]
               + [(0, 0, 1.02)], m["leaf"])
    return [body, top]


def palmetto(m):
    # A saw palmetto: fans of stiff leaves on short stalks, waist high, from one clump.
    parts = [_blob("palmetto_base", 0.0, 0.0, 0.15, 0.3, 0.3, 0.2, 331, m["trunk"], n=6)]
    for i in range(7):
        a = 360 * i / 7 + (17 if i % 2 else 0)
        rise = 0.75 + 0.15 * (i % 3)
        fan_leaf = hull(f"palmetto_leaf{i}", [(0, 0, 0.2), (0.75, -0.38, rise), (0.95, 0.0, rise + 0.08),
                                               (0.75, 0.38, rise), (0.35, 0.0, 0.55)],
                        m["palmetto"] if i % 2 else m["leaf_light"])
        rotate(fan_leaf, (0, 0, a), pivot=(0, 0, 0))
        parts.append(fan_leaf)
    return parts


def agave(m):
    # A century plant: a rosette of thick pointed blue-green leaves, knee high.
    parts = []
    for i in range(9):
        a = 360 * i / 9
        tilt = 0.55 if i % 2 else 0.85
        leaf = hull(f"agave_leaf{i}", [(0, -0.07, 0.05), (0, 0.07, 0.05), (0.08, 0, 0.18),
                                       (0.75, 0, 0.12 + tilt * 0.6)], m["agave_blue"])
        rotate(leaf, (0, 0, a), pivot=(0, 0, 0))
        parts.append(leaf)
    parts.append(hull("agave_heart", [(0.1, 0, 0.05), (-0.1, 0, 0.05), (0, 0.1, 0.05), (0, -0.1, 0.05), (0, 0, 0.6)],
                      m["agave_blue"]))
    return parts


def potted_plant(m):
    # A terracotta pot by a door, a leafy plant in it.
    return [
        prism("potted_plant_pot", [(0.0, 0.22), (0.5, 0.3), (0.56, 0.32)], [m["terracotta"], m["terracotta"]],
              m["trench"], verts=8),
        _blob("potted_plant_leaves", 0.0, 0.0, 0.85, 0.45, 0.45, 0.42, 341, m["leaf_light"], n=9),
        _blob("potted_plant_leaves2", 0.12, -0.1, 1.0, 0.25, 0.25, 0.25, 342, m["leaf"], n=6),
    ]


def trash_bags(m):
    # A heap of bin bags put out for collection, one grey among the black, knots on top.
    bags = [(0.0, 0.0, 0.32, 0.38, "bag_black", 351), (0.55, 0.15, 0.27, 0.33, "bag_black", 352),
            (-0.45, 0.25, 0.26, 0.3, "bag_grey", 353), (0.2, 0.5, 0.24, 0.3, "bag_black", 354)]
    parts = []
    for i, (x, y, r, h, mat, seed) in enumerate(bags):
        parts.append(_blob(f"trash_bags_bag{i}", x, y, h * 0.55, r, r * 0.9, h * 0.5, seed, m[mat], n=7))
        parts.append(hull(f"trash_bags_knot{i}", [(x - 0.06, y, h * 0.95), (x + 0.05, y - 0.04, h * 0.95),
                                                  (x, y + 0.06, h * 0.95), (x, y, h * 1.12)], m[mat]))
    return parts


def cardboard_boxes(m):
    # Flattened and whole boxes stacked against a wall: three cartons, tape across the tops.
    return [
        open_box("cardboard_boxes_a", (0.6, 0.5, 0.45), (0, 0, 0.225), m["cardboard"]),
        open_box("cardboard_boxes_a_tape", (0.6, 0.08, 0.01), (0, 0, 0.455), m["tape"]),
        rotate(open_box("cardboard_boxes_b", (0.45, 0.4, 0.35), (0.05, 0.02, 0.625), m["cardboard_dark"]), (0, 0, 14)),
        open_box("cardboard_boxes_c", (0.5, 0.45, 0.4), (0.62, 0.1, 0.2), m["cardboard_dark"]),
        open_box("cardboard_boxes_c_tape", (0.08, 0.45, 0.01), (0.62, 0.1, 0.405), m["tape"]),
        rotate(open_box("cardboard_boxes_flat", (0.9, 0.7, 0.03), (-0.6, -0.1, 0.015), m["cardboard"]), (0, 0, -20)),
    ]


def pallets(m):
    # Three pallets in a stack, slats on top (1.2 x 1.0 m).
    # The lower two as plain blocks (only their sides show); the top one in slats.
    parts = [open_box(f"pallets_under{k}", (1.2, 1.0, 0.13), (0.02 * k, 0, k * 0.15 + 0.065), m["pallet_wood"] if k else m["wood"])
             for k in range(2)]
    for k in (2,):
        z = k * 0.15
        for i, x in enumerate((-0.5, 0.0, 0.5)):
            parts.append(open_box(f"pallets_block{k}_{i}", (0.12, 1.0, 0.1), (x, 0, z + 0.05), m["wood"]))
        for i, y in enumerate((-0.4, -0.13, 0.13, 0.4)):
            parts.append(open_box(f"pallets_slat{k}_{i}", (1.2, 0.18, 0.03), (0, y, z + 0.115), m["pallet_wood"]))
    rotate(parts[-1], (0, 0, 6), pivot=(0, 0, 0))
    return parts


def _flamingo(m, name, x, y, turn):
    body = _blob(f"{name}_body", 0, 0, 0.62, 0.2, 0.11, 0.1, 361, m["flamingo_pink"], n=6)
    neck = hull(f"{name}_neck", [(0.12, -0.02, 0.62), (0.12, 0.02, 0.62), (0.2, 0, 0.95), (0.16, 0, 0.95)], m["flamingo_pink"])
    head = hull(f"{name}_head", [(0.16, -0.03, 0.93), (0.16, 0.03, 0.93), (0.22, 0, 1.0), (0.3, 0, 0.9)], m["flamingo_pink"])
    legs = open_box(f"{name}_legs", (0.02, 0.06, 0.55), (0, 0, 0.275), m["dark"])
    parts = [body, neck, head, legs]
    for p in parts:
        rotate(p, (0, 0, turn), pivot=(0, 0, 0))
        p.data.transform(Matrix.Translation((x, y, 0)))
    return parts


def lawn_flamingo(m):
    # A pair of plastic lawn flamingos on wire legs, the Keys' own garden gnome.
    return _flamingo(m, "lawn_flamingo_a", -0.25, 0.0, 20) + _flamingo(m, "lawn_flamingo_b", 0.3, 0.25, 150)


def cooler(m):
    # A cooler box: body in the instance's paint, a white lid and handle.
    return [
        open_box("cooler_body", (0.62, 0.38, 0.36), (0, 0, 0.18), m["paint"]),
        open_box("cooler_lid", (0.64, 0.4, 0.07), (0, 0, 0.395), m["white"]),
        open_box("cooler_handle", (0.3, 0.05, 0.04), (0, 0, 0.45), m["white"]),
    ]


def surfboards(m):
    # Two boards stood up in a rack or the sand, tails down, leaning back a little; painted, a white stripe.
    parts = []
    for i, (x, lean) in enumerate(((-0.3, -10), (0.3, -14))):
        board = hull(f"surfboards_board{i}", [(-0.25, 0, 0.0), (0.25, 0, 0.0), (-0.27, 0, 1.0), (0.27, 0, 1.0),
                                               (0, 0, 2.1), (-0.2, 0.05, 0.4), (0.2, -0.05, 1.5)], m["paint"])
        stripe = open_box(f"surfboards_stripe{i}", (0.06, 0.11, 1.6), (0, 0, 1.0), m["white"])
        for p in (board, stripe):
            rotate(p, (lean, 0, 0), pivot=(0, 0, 0))
            p.data.transform(Matrix.Translation((x, 0.2, 0)))
            parts.append(p)
    return parts


def kayak(m):
    # A sit-on-top kayak (3.6 m along Y) pulled up on the grass or sand; painted, a dark seat well.
    hull_pts = [(0, -1.8, 0.18), (0, 1.8, 0.2), (-0.36, -0.6, 0.05), (0.36, -0.6, 0.05), (-0.36, 0.6, 0.05),
                (0.36, 0.6, 0.05), (-0.34, -0.5, 0.3), (0.34, -0.5, 0.3), (-0.34, 0.5, 0.3), (0.34, 0.5, 0.3),
                (0, -0.2, 0.0), (0, 0.2, 0.0)]
    return [
        hull("kayak_hull", hull_pts, m["paint"]),
        open_box("kayak_seat", (0.4, 0.6, 0.02), (0, 0.1, 0.305), m["dark"]),
        open_box("kayak_paddle", (0.04, 2.2, 0.02), (0.15, -0.2, 0.33), m["dark"]),
    ]


def _chair(m, name, x, y, turn):
    parts = [
        open_box(f"{name}_seat", (0.46, 0.44, 0.05), (0, 0, 0.4), m["white"]),
        rotate(open_box(f"{name}_back", (0.46, 0.05, 0.45), (0, 0.22, 0.62), m["white"]), (-12, 0, 0), pivot=(0, 0.22, 0.42)),
        open_box(f"{name}_legs", (0.44, 0.4, 0.38), (0, 0, 0.19), m["white"]),
    ]
    for p in parts:
        rotate(p, (0, 0, turn), pivot=(0, 0, 0))
        p.data.transform(Matrix.Translation((x, y, 0)))
    return parts


def lawn_chairs(m):
    # Two white plastic chairs either side of a little table, turned to each other.
    return _chair(m, "lawn_chairs_a", -0.6, 0.0, 70) + _chair(m, "lawn_chairs_b", 0.6, 0.05, -75) + [
        prism("lawn_chairs_table", [(0.0, 0.06), (0.5, 0.06), (0.52, 0.32)], [m["white"], m["white"]], m["white"], verts=6),
    ]


def lobster_traps(m):
    # Wire lobster traps stacked by the water, a pair of floats on top.
    parts = []
    stack = [(0.0, 0.0, 0.0, 0), (0.95, 0.05, 0.0, 4), (0.45, 0.0, 0.42, -6)]
    for i, (x, y, z, turn) in enumerate(stack):
        t = open_box(f"lobster_traps_trap{i}", (0.9, 0.6, 0.4), (x, y, z + 0.2), m["trap_mesh"])
        rim = open_box(f"lobster_traps_rim{i}", (0.92, 0.08, 0.06), (x, y, z + 0.41), m["wood"])
        rotate(t, (0, 0, turn), pivot=(x, y, 0))
        rotate(rim, (0, 0, turn), pivot=(x, y, 0))
        parts += [t, rim]
    for name, (x, y), mat in (("a", (0.3, 0.1), "cone_orange"), ("b", (0.6, -0.1), "white")):
        parts.append(hull(f"lobster_traps_float_{name}", [(x - 0.12, y, 0.92), (x + 0.12, y, 0.92), (x, y - 0.12, 0.92),
                                                          (x, y + 0.12, 0.92), (x, y, 0.75), (x, y, 1.1)], m[mat]))
    return parts


def bicycle(m):
    # A beach cruiser on its kickstand (1.7 m along Y): painted frame, fat dark tyres, a basket.
    return [
        open_box("bicycle_wheel_f", (0.06, 0.66, 0.66), (0, -0.62, 0.33), m["dark"]),
        open_box("bicycle_wheel_b", (0.06, 0.66, 0.66), (0, 0.62, 0.33), m["dark"]),
        hull("bicycle_frame", [(0, -0.6, 0.35), (0, 0.6, 0.35), (0, -0.45, 0.85), (0, 0.15, 0.8),
                               (0.03, 0, 0.5), (-0.03, 0, 0.5)], m["paint"]),
        open_box("bicycle_bars", (0.62, 0.05, 0.05), (0, -0.5, 0.98), m["metal"]),
        open_box("bicycle_seat", (0.18, 0.26, 0.06), (0, 0.25, 0.86), m["dark"]),
        open_box("bicycle_basket", (0.34, 0.26, 0.2), (0, -0.78, 0.86), m["wood_light"]),
    ]



def _name_blades(m, name, z):
    # Two street-name blades crossed on the pole top: read from above as a green cross.
    return [
        open_box(f"{name}_blade_x", (1.0, 0.03, 0.17), (0, 0, z), m["street_green"]),
        open_box(f"{name}_blade_y", (0.03, 1.0, 0.17), (0, 0, z + 0.19), m["street_green"]),
    ]


def stop_sign(m):
    # A stop sign facing the traffic (-Y). The plate leans back 55 degrees so the overhead camera sees the
    # red octagon (upright it is a red line from above); no name blades, which would cross it out from there.
    plate = cylinder("stop_sign_plate", 0.42, 0.03, (0, -0.06, 2.1), m["stop_red"], verts=8, rotation=(90, 0, 22.5))
    rotate(plate, (0, 22.5, 0), pivot=(0, -0.06, 2.1))
    word = open_box("stop_sign_word", (0.5, 0.012, 0.11), (0, -0.082, 2.1), m["white"])
    for part in (plate, word):
        rotate(part, (-55, 0, 0), pivot=(0, -0.06, 2.1))
    return [
        cylinder("stop_sign_pole", 0.04, 2.1, (0, 0, 1.05), m["metal"], verts=5),
        plate,
        word,
    ]


def street_sign(m):
    # The street names on their own pole, at a corner with lights.
    return [cylinder("street_sign_pole", 0.04, 3.1, (0, 0, 1.55), m["metal"], verts=5), *_name_blades(m, "street_sign", 2.95)]


def mailbox_post(m):
    # A roadside mailbox on a wooden post: the box in the instance's paint, the red flag up.
    return [
        open_box("mailbox_post_post", (0.1, 0.1, 1.04), (0, 0, 0.52), m["wood"]),
        open_box("mailbox_post_box", (0.26, 0.52, 0.14), (0, -0.04, 1.11), m["paint"]),
        cylinder("mailbox_post_roof", 0.13, 0.52, (0, -0.04, 1.18), m["paint"], verts=8, rotation=(90, 0, 0)),
        open_box("mailbox_post_flag", (0.015, 0.06, 0.2), (0.15, 0.08, 1.3), m["flag_red"]),
    ]


def yard_sign(m):
    # A FOR SALE board on two legs facing the street (-Y): white with a red band, leaning back
    # (pushed into the lawn) so it shows from overhead.
    parts = [
        open_box("yard_sign_legs", (0.66, 0.03, 0.9), (0, 0, 0.45), m["metal"]),
        open_box("yard_sign_board", (0.62, 0.025, 0.44), (0, -0.02, 0.72), m["white"]),
        open_box("yard_sign_band", (0.62, 0.012, 0.13), (0, -0.04, 0.87), m["stop_red"]),
        open_box("yard_sign_rider", (0.5, 0.02, 0.1), (0, -0.02, 1.02), m["street_green"]),
    ]
    for part in parts:
        rotate(part, (-40, 0, 0), pivot=(0, 0, 0))
    return parts


def garden_gnome(m):
    # A garden gnome, half a metre: blue coat, white beard, red hat.
    return [
        cylinder("garden_gnome_coat", 0.13, 0.26, (0, 0, 0.13), m["gnome_blue"], verts=7, radius2=0.09),
        ico("garden_gnome_face", 0.08, (0, -0.02, 0.32), m["skin"], subdiv=1),
        hull("garden_gnome_beard", [(-0.07, -0.08, 0.31), (0.07, -0.08, 0.31), (0, -0.12, 0.18), (-0.05, -0.03, 0.24), (0.05, -0.03, 0.24)], m["white"]),
        cylinder("garden_gnome_hat", 0.09, 0.24, (0, 0.01, 0.48), m["stop_red"], verts=7, radius2=0.0),
    ]


def bird_bath(m):
    # A stone bird bath: foot, column, a basin of water.
    return [
        prism("bird_bath_stand", [(0.0, 0.2), (0.07, 0.16), (0.12, 0.08), (0.62, 0.07), (0.7, 0.16)],
              [m["stone"], m["stone"], m["stone"], m["stone"]], m["stone"], verts=7),
        prism("bird_bath_basin", [(0.68, 0.22), (0.8, 0.36), (0.84, 0.36)], [m["stone"], m["stone"]], m["water_blue"], verts=8),
    ]


def wishing_well(m):
    # A garden wishing well: a stone ring, dark water, two posts and a little shingled roof.
    return [
        prism("wishing_well_ring", [(0.0, 0.66), (0.6, 0.62), (0.66, 0.66)], [m["stone"], m["stone"]], m["trench"], verts=10),
        open_box("wishing_well_posts", (1.36, 0.09, 1.5), (0, 0, 0.75), m["wood"]),
        open_box("wishing_well_beam", (1.4, 0.07, 0.07), (0, 0, 1.3), m["wood"]),
        hull("wishing_well_roof", [(-0.82, -0.62, 1.45), (0.82, -0.62, 1.45), (-0.82, 0.62, 1.45), (0.82, 0.62, 1.45),
                                   (-0.82, 0, 1.9), (0.82, 0, 1.9)], m["shingle"]),
    ]


def _tyre(m, name, x, y, z, tilt=0.0, turn=0.0):
    # An old tyre lying flat: a rubber drum and the dark hole in the middle (8 + 8 + 6 + 8 tris).
    parts = [
        prism(f"{name}_rubber", [(z, 0.34), (z + 0.22, 0.34)], [m["tyre_rubber"]], m["tyre_rubber"], verts=8, centre=(x, y)),
        fan(f"{name}_hole", 0.18, z + 0.222, 0.0, lambda i: m["tyre_hole"], segs=8, centre=(x, y)),
    ]
    if tilt or turn:
        for part in parts:
            rotate(part, (tilt, 0, turn), pivot=(x, y, z))
    return parts


def tyres(m):
    # Old tyres dumped by a wall: a stack of three, one off the top leant against it, one rolled away.
    return (_tyre(m, "tyres_a", 0.0, 0.0, 0.0) + _tyre(m, "tyres_b", 0.03, -0.02, 0.22) + _tyre(m, "tyres_c", -0.02, 0.03, 0.44)
            + _tyre(m, "tyres_d", 0.62, 0.0, 0.05, tilt=-62, turn=90) + _tyre(m, "tyres_e", -0.55, -0.45, 0.0))


def mattress(m):
    # A dumped double mattress (1.9 x 1.4 m along Y) flat on the ground, ticking stripes and a stain.
    parts = [open_box("mattress_body", (1.4, 1.9, 0.2), (0, 0, 0.1), m["mattress"])]
    for i, x in enumerate((-0.42, 0.0, 0.42)):
        parts.append(open_box(f"mattress_stripe{i}", (0.06, 1.86, 0.006), (x, 0, 0.203), m["mattress_stripe"]))
    parts.append(hull("mattress_stain", [(0.1, 0.2, 0.207), (0.45, 0.1, 0.207), (0.5, 0.45, 0.207), (0.2, 0.6, 0.207),
                                         (0.1, 0.2, 0.203), (0.45, 0.1, 0.203), (0.5, 0.45, 0.203), (0.2, 0.6, 0.203)],
                      m["mattress_stain"]))
    for part in parts:
        rotate(part, (5, 0, 0), pivot=(0, -0.95, 0))
    return parts


def milk_crates(m):
    # Plastic crates (painted: the instance tint) out the back of a shop: two stacked, one on its own; dark inside.
    parts = []
    for i, (x, y, z, turn) in enumerate(((0.0, 0.0, 0.0, 0), (0.02, 0.01, 0.29, 9), (0.42, -0.1, 0.0, -14))):
        c = open_box(f"milk_crates_crate{i}", (0.36, 0.36, 0.28), (x, y, z + 0.14), m["paint"])
        well = open_box(f"milk_crates_inside{i}", (0.3, 0.3, 0.004), (x, y, z + 0.282), m["dark"])
        rotate(c, (0, 0, turn), pivot=(x, y, 0))
        rotate(well, (0, 0, turn), pivot=(x, y, 0))
        parts += [c, well]
    return parts


def old_sofa(m):
    # A worn three-seater put out on the street (painted: the instance tint), facing -Y; a torn seat shows the foam.
    return [
        open_box("old_sofa_base", (1.9, 0.86, 0.36), (0, 0, 0.18), m["paint"]),
        open_box("old_sofa_back", (1.9, 0.22, 0.42), (0, 0.32, 0.57), m["paint"]),
        open_box("old_sofa_arm_l", (0.22, 0.86, 0.22), (-0.84, 0, 0.47), m["paint"]),
        open_box("old_sofa_arm_r", (0.22, 0.86, 0.22), (0.84, 0, 0.47), m["paint"]),
        rotate(open_box("old_sofa_cushion_l", (0.7, 0.6, 0.12), (-0.37, -0.08, 0.42), m["sofa_cushion"]), (0, 0, 3)),
        rotate(open_box("old_sofa_cushion_r", (0.7, 0.6, 0.12), (0.38, -0.1, 0.42), m["sofa_cushion"]), (4, 0, -6)),
        open_box("old_sofa_tear", (0.26, 0.18, 0.006), (0.3, -0.05, 0.485), m["foam"]),
    ]


def loose_litter(m):
    # A scatter of rubbish on the ground, a bit bigger than life so it reads from above: cans, a cup,
    # a bottle, a crisp packet, a newspaper and a ball of paper, over about a metre and a half.
    def lying(name, r, length, x, y, turn, mat, verts=5):
        return rotate(cylinder(name, r, length, (x, y, r), mat, verts=verts, rotation=(90, 0, 0)), (0, 0, turn), pivot=(x, y, r))
    return [
        lying("loose_litter_can_a", 0.05, 0.16, 0.0, 0.0, 30, m["can_red"]),
        lying("loose_litter_can_b", 0.05, 0.16, -0.55, 0.35, -70, m["metal"]),
        lying("loose_litter_cup", 0.06, 0.16, 0.5, -0.3, 110, m["white"]),
        lying("loose_litter_bottle", 0.055, 0.34, -0.2, -0.5, 15, m["bottle_green"]),
        rotate(open_box("loose_litter_paper", (0.5, 0.36, 0.008), (0.25, 0.45, 0.004), m["newsprint"]), (0, 0, 24), pivot=(0.25, 0.45, 0)),
        rotate(open_box("loose_litter_packet", (0.2, 0.28, 0.02), (-0.6, -0.15, 0.01), m["packet_yellow"]), (0, 0, -35), pivot=(-0.6, -0.15, 0)),
        ico("loose_litter_ball_a", 0.08, (0.7, 0.25, 0.06), m["white"], subdiv=0),
    ]


def old_fridge(m):
    # A fridge dumped on its back (0.7 x 1.7 m along Y): the door up, its handle, a seam to the freezer, rust.
    return [
        open_box("old_fridge_body", (0.7, 1.7, 0.66), (0, 0, 0.33), m["appliance"]),
        open_box("old_fridge_seam", (0.68, 0.025, 0.004), (0, -0.42, 0.662), m["dark"]),
        open_box("old_fridge_handle", (0.04, 0.5, 0.05), (0.27, 0.1, 0.685), m["metal"]),
        open_box("old_fridge_handle_top", (0.04, 0.22, 0.05), (0.27, -0.62, 0.685), m["metal"]),
        hull("old_fridge_rust", [(-0.3, 0.6, 0.663), (-0.1, 0.78, 0.663), (-0.3, 0.84, 0.663), (-0.3, 0.6, 0.661),
                                 (-0.1, 0.78, 0.661), (-0.3, 0.84, 0.661)], m["rust"]),
    ]


PROPS = {
    "streetlamp": streetlamp, "traffic_light": traffic_light, "hydrant": hydrant, "bench": bench,
    "trash_bin": trash_bin, "dumpster": dumpster, "bollard": bollard, "newspaper_box": newspaper_box,
    "mailbox": mailbox, "payphone": payphone,
    "ac_unit": ac_unit, "vent": vent, "water_tank": water_tank, "satellite_dish": satellite_dish,
    "rooftop_door": rooftop_door, "antenna": antenna,
    "tree_round": tree_round, "tree_tall": tree_tall, "palm": palm,
    "ramp": ramp, "kicker": kicker,
    "barrier": barrier, "spray_booth": spray_booth, "police_sign": police_sign,
    "start_gantry": start_gantry, "export_bay": export_bay, "safehouse_door": safehouse_door,
    "frenzy_token": frenzy_token, "traffic_cone": traffic_cone, "road_barrier_long": road_barrier_long,
    # Street props, round 2 (§10).
    "traffic_barrel": traffic_barrel, "work_barrier": work_barrier, "roadwork_sign": roadwork_sign,
    "steel_plate": steel_plate, "work_trench": work_trench, "skip": skip, "mini_digger": mini_digger,
    "portable_toilet": portable_toilet, "food_cart_hotdog": food_cart_hotdog, "food_cart_coffee": food_cart_coffee,
    "fruit_stand": fruit_stand, "bus_shelter": bus_shelter, "bike_rack": bike_rack, "planter": planter,
    "parking_meter": parking_meter, "recycling_bin": recycling_bin, "cafe_table": cafe_table,
    "vending_machine": vending_machine, "atm": atm, "shopping_cart": shopping_cart,
    "charge_stuck": charge_stuck,  # §15
    # Low Key, the island (§16).
    "beach_umbrella": beach_umbrella, "beach_lounger": beach_lounger, "lifeguard_tower": lifeguard_tower,
    "flame_tree": flame_tree, "power_pole": power_pole, "power_pole_transformer": power_pole_transformer,
    "pier_lamp": pier_lamp, "traffic_signal_island": traffic_signal_island, "flag_string": flag_string,
    "lighthouse": lighthouse, "pier_ramp": pier_ramp,
    # The fire station (both maps).
    "fire_station": fire_station,
    # Lived-in (round 3): foliage and clutter, both maps.
    "shrub": shrub, "shrub_flower": shrub_flower, "hedge": hedge, "palmetto": palmetto, "agave": agave,
    "potted_plant": potted_plant, "trash_bags": trash_bags, "cardboard_boxes": cardboard_boxes, "pallets": pallets,
    "lawn_flamingo": lawn_flamingo, "cooler": cooler, "surfboards": surfboards, "kayak": kayak,
    "lawn_chairs": lawn_chairs, "lobster_traps": lobster_traps, "bicycle": bicycle,
    # Signs and lawn ornaments (round 4).
    "stop_sign": stop_sign, "street_sign": street_sign, "mailbox_post": mailbox_post, "yard_sign": yard_sign,
    "garden_gnome": garden_gnome, "bird_bath": bird_bath, "wishing_well": wishing_well,
    # Litter and dumped junk (round 5).
    "tyres": tyres, "mattress": mattress, "milk_crates": milk_crates, "old_sofa": old_sofa,
    "loose_litter": loose_litter, "old_fridge": old_fridge,
}


def build(out_dir: Path, thumbs: bool = False):
    reset_scene()
    m = mats()
    objects = []
    for i, (name, make) in enumerate(PROPS.items()):
        parts = make(m)
        root = group(name, parts, location=(i * 4.0, 0, 0))  # side by side; the game re-centres
        objects += [root, *parts]
    export_glb(out_dir / "props.glb", objects)
    # Both power poles carry wire_l/c/r (Blender exported the second set as wire_l.001 ...).
    strip_name_suffixes(out_dir / "props.glb", ["wire_l", "wire_c", "wire_r"])
    if thumbs:
        render_thumbnail(THUMBS / "props.png", target_height=8)
