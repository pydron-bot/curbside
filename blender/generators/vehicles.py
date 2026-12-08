"""Parametric low-poly vehicles, one root per archetype in vehicles.glb.

Per archetype: a bevelled lower body, a tapered glass cabin with a paint roof
slab on top, four wheels (separate objects, origin at the hub, rotation
applied so the game can yaw front wheels freely) and light bars.

Material names are a contract with the game (src/render/vehicleModels.ts):
  "paint"      tinted per car at runtime
  "glass", "tyre", "headlight", "taillight", "trim", fixed colours
Wheel objects are named "<arch>_wheel_FL/FR/RL/RR".
"""
import math
from pathlib import Path

import bmesh
import bpy

from lib.common import box, cylinder, export_glb, hull, ico, material, render_thumbnail, reset_scene, rotate, shade_flat

THUMBS = Path(__file__).resolve().parents[1] / "thumbs"

# Dimensions in metres. Length runs along Blender Y (front = -Y).
ARCHETYPES = {
    "sedan": dict(length=4.4, width=1.9, body_h=0.62, clearance=0.32, cabin_len=2.2, cabin_off=0.2,
                  cabin_h=0.58, taper=0.32, wheelbase=2.7, wheel_r=0.34),
    "compact": dict(length=3.8, width=1.75, body_h=0.62, clearance=0.3, cabin_len=2.0, cabin_off=0.15,
                    cabin_h=0.62, taper=0.25, wheelbase=2.4, wheel_r=0.31),
    "sports": dict(length=4.4, width=1.95, body_h=0.48, clearance=0.24, cabin_len=1.6, cabin_off=0.35,
                   cabin_h=0.42, taper=0.45, wheelbase=2.6, wheel_r=0.34),
    # Short bonnet up front, tall box to the back: from above, the low end reads as the nose.
    "van": dict(length=4.8, width=2.0, body_h=0.95, clearance=0.38, cabin_len=3.95, cabin_off=0.33,
                cabin_h=0.85, taper=0.12, wheelbase=3.0, wheel_r=0.38),
    "police": dict(length=4.5, width=1.9, body_h=0.62, clearance=0.32, cabin_len=2.2, cabin_off=0.2,
                   cabin_h=0.58, taper=0.32, wheelbase=2.75, wheel_r=0.34, lightbar=True),
    "taxi": dict(length=4.5, width=1.9, body_h=0.62, clearance=0.32, cabin_len=2.2, cabin_off=0.2,
                 cabin_h=0.58, taper=0.32, wheelbase=2.75, wheel_r=0.34, taxi_sign=True),
    # Cab up front (-Y), open bed behind it.
    "pickup": dict(length=4.9, width=2.0, body_h=0.7, clearance=0.42, cabin_len=1.7, cabin_off=-0.75,
                   cabin_h=0.7, taper=0.18, wheelbase=3.0, wheel_r=0.4, bed=True),
    "police_suv": dict(length=4.9, width=2.0, body_h=0.85, clearance=0.42, cabin_len=2.9, cabin_off=0.25,
                       cabin_h=0.66, taper=0.14, wheelbase=2.9, wheel_r=0.4, lightbar=True, police_livery=True),
    # Long bonnet, short fastback cabin set well back, bonnet scoop and a ducktail.
    "muscle": dict(length=4.8, width=1.95, body_h=0.55, clearance=0.28, cabin_len=1.7, cabin_off=0.55,
                   cabin_h=0.48, taper=0.4, wheelbase=2.85, wheel_r=0.36, scoop=True, spoiler=True),
    "limo": dict(length=6.8, width=1.95, body_h=0.6, clearance=0.3, cabin_len=4.3, cabin_off=0.3,
                 cabin_h=0.56, taper=0.12, wheelbase=4.6, wheel_r=0.34, chrome=True),
}

# Cab-over-body vehicles: built by build_truck(); wheels list axle Y positions (front first).
TRUCKS = {
    "bus": dict(length=12.0, width=2.55, height=3.0, clearance=0.35, wheel_r=0.5, axles=(-3.9, 3.6), kind="bus"),
    "ambulance": dict(length=6.0, width=2.15, height=2.75, clearance=0.4, wheel_r=0.42, axles=(-1.95, 1.75),
                      cab_len=1.9, cab_h=1.3, kind="box", lightbar=True, stripe="amb_red"),
    "firetruck": dict(length=9.2, width=2.5, height=3.0, clearance=0.45, wheel_r=0.52, axles=(-3.0, 2.0, 3.35),
                      cab_len=2.6, cab_h=1.4, kind="fire", lightbar=True),
    # Armoured van: short cab, slab-sided body with slit windows, push bar, roof bar. Paint it dark at spawn.
    "swat": dict(length=6.0, width=2.2, height=2.65, clearance=0.42, wheel_r=0.44, axles=(-2.0, 1.85),
                 cab_len=1.7, cab_h=1.25, kind="swat", lightbar=True),
    # Tow crew's truck: cab, low deck, boom and hook at the back, amber beacon.
    "tow_truck": dict(length=6.3, width=2.2, height=1.25, clearance=0.45, wheel_r=0.45, axles=(-2.05, 1.75),
                      cab_len=2.1, cab_h=1.3, kind="tow"),
    # Pastel paint, serving hatch with a striped awning, a giant cone on the roof.
    "ice_cream_van": dict(length=5.4, width=2.1, height=2.55, clearance=0.38, wheel_r=0.4, axles=(-1.8, 1.65),
                          cab_len=1.6, cab_h=1.15, kind="icecream"),
    "garbage_truck": dict(length=8.6, width=2.5, height=3.2, clearance=0.45, wheel_r=0.52,
                          axles=(-2.85, 2.0, 3.35), cab_len=2.3, cab_h=1.35, kind="garbage"),
}


def tapered_box(name, length, width, height, taper, z0, y_center, mat):
    """Box whose top face is inset by `taper` (fraction) front/back and a bit at the sides."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    hl, hw = length / 2, width / 2
    tl, tw = hl * (1 - taper), hw * (1 - taper * 0.35)
    bottom = [(-hw, -hl, 0), (hw, -hl, 0), (hw, hl, 0), (-hw, hl, 0)]
    top = [(-tw, -tl, height), (tw, -tl, height), (tw, tl, height), (-tw, tl, height)]
    vs = [bm.verts.new((x, y + y_center, z + z0)) for x, y, z in bottom + top]
    for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        bm.faces.new([vs[i] for i in f])
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    shade_flat(obj)
    return obj, tl * 2, tw * 2


def wheel(name, radius, width, location, mat):
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=radius, depth=width, location=location,
                                        rotation=(0, 1.5707963, 0))
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.append(mat)
    shade_flat(obj)
    return obj


def build_vehicle(arch, p, mats):
    root = bpy.data.objects.new(arch, None)
    bpy.context.scene.collection.objects.link(root)
    parts = []

    L, W = p["length"], p["width"]
    z_body = p["clearance"]
    body_top = z_body + p["body_h"]
    paint = mats["trim"] if arch == "police" else mats["paint"]

    # Lower body; police get a white-door band via a second, slightly wider box.
    parts.append(box(f"{arch}_body", (W, L, p["body_h"]), (0, 0, z_body + p["body_h"] / 2), mats["paint"], bevel=0.06))
    if p.get("police_livery"):
        paint = mats["trim"]
        parts.append(box(f"{arch}_doors", (W + 0.02, p["cabin_len"] * 0.75, p["body_h"] * 0.55),
                         (0, p["cabin_off"], z_body + p["body_h"] * 0.5), mats["trim"]))
        parts.append(box(f"{arch}_pushbar", (W * 0.7, 0.12, p["body_h"] * 0.7),
                         (0, -L / 2 - 0.07, z_body + p["body_h"] * 0.4), mats["trim"]))
    if p.get("scoop"):
        parts.append(box(f"{arch}_scoop", (0.55, 0.9, 0.1), (0, -L / 2 + 1.1, body_top + 0.05), mats["trim"]))
    if p.get("spoiler"):
        parts.append(box(f"{arch}_spoiler", (W * 0.92, 0.25, 0.08), (0, L / 2 - 0.15, body_top + 0.04), mats["paint"]))
    if p.get("chrome"):
        for x in (-1, 1):
            parts.append(box(f"{arch}_chrome_{'L' if x > 0 else 'R'}", (0.02, L * 0.8, 0.05),
                             (x * (W / 2 + 0.005), 0, z_body + p["body_h"] * 0.55), mats["chrome"]))
    if arch == "police":
        parts.append(box(f"{arch}_doors", (W + 0.02, L * 0.42, p["body_h"] * 0.7),
                         (0, -p["cabin_off"] * 0.5, z_body + p["body_h"] * 0.45), mats["trim"]))

    cabin, top_len, top_w = tapered_box(f"{arch}_cabin", p["cabin_len"], W * 0.9, p["cabin_h"], p["taper"],
                                        body_top, p["cabin_off"], mats["glass"])
    parts.append(cabin)
    parts.append(box(f"{arch}_roof", (top_w * 0.98, top_len * 0.98, 0.05),
                     (0, p["cabin_off"], body_top + p["cabin_h"] + 0.02), paint))

    # Lights: front is -Y.
    for x in (-W * 0.32, W * 0.32):
        parts.append(box(f"{arch}_head_{'L' if x > 0 else 'R'}", (0.38, 0.06, 0.14),
                         (x, -L / 2 - 0.01, z_body + p["body_h"] * 0.6), mats["headlight"]))
        parts.append(box(f"{arch}_tail_{'L' if x > 0 else 'R'}", (0.38, 0.06, 0.14),
                         (x, L / 2 + 0.01, z_body + p["body_h"] * 0.6), mats["taillight"]))

    if p.get("taxi_sign"):
        roof_z = body_top + p["cabin_h"] + 0.14
        parts.append(box(f"{arch}_sign", (0.7, 0.22, 0.2), (0, p["cabin_off"], roof_z), mats["headlight"]))

    if p.get("bed"):
        # Low walls and tailgate around the load bed, behind the cab.
        bed_front = p["cabin_off"] + p["cabin_len"] / 2
        bed_len = L / 2 - bed_front
        bed_mid = bed_front + bed_len / 2
        wall_h = 0.3
        for x in (-1, 1):
            parts.append(box(f"{arch}_bedwall_{'L' if x > 0 else 'R'}", (0.08, bed_len, wall_h),
                             (x * (W / 2 - 0.04), bed_mid, body_top + wall_h / 2), mats["paint"]))
        parts.append(box(f"{arch}_tailgate", (W, 0.08, wall_h), (0, L / 2 - 0.04, body_top + wall_h / 2), mats["paint"]))
        parts.append(box(f"{arch}_bedfloor", (W - 0.16, bed_len - 0.1, 0.02), (0, bed_mid, body_top + 0.01), mats["trim"]))

    if p.get("lightbar"):
        roof_z = body_top + p["cabin_h"] + 0.1
        parts.append(box(f"{arch}_bar_red", (0.5, 0.25, 0.12), (-0.28, p["cabin_off"], roof_z), mats["siren_red"]))
        parts.append(box(f"{arch}_bar_blue", (0.5, 0.25, 0.12), (0.28, p["cabin_off"], roof_z), mats["siren_blue"]))

    r = p["wheel_r"]
    for tag, x, y in (("FL", 1, -1), ("FR", -1, -1), ("RL", 1, 1), ("RR", -1, 1)):
        # Blender +X is the car's left when it faces -Y.
        parts.append(wheel(f"{arch}_wheel_{tag}", r, 0.26, (x * (W / 2 - 0.1), y * p["wheelbase"] / 2, r), mats["tyre"]))

    for obj in parts:
        obj.parent = root
    return root, parts


def lights(arch, W, L, z, mats, size=(0.38, 0.06, 0.14)):
    parts = []
    for x in (-W * 0.36, W * 0.36):
        side = "L" if x > 0 else "R"
        parts.append(box(f"{arch}_head_{side}", size, (x, -L / 2 - 0.01, z), mats["headlight"]))
        parts.append(box(f"{arch}_tail_{side}", size, (x, L / 2 + 0.01, z), mats["taillight"]))
    return parts


def axle_wheels(arch, W, axles, r, mats, width=0.32):
    """Wheels per axle: the first axle is FL/FR (steers), the rest RL/RR, RL2/RR2, ..."""
    parts = []
    for i, y in enumerate(axles):
        tags = ("FL", "FR") if i == 0 else ((f"RL{i}", f"RR{i}") if i > 1 else ("RL", "RR"))
        for tag, x in zip(tags, (1, -1)):
            parts.append(wheel(f"{arch}_wheel_{tag}", r, width, (x * (W / 2 - width / 2 + 0.06), y, r), mats["tyre"]))
    return parts


def lightbar(arch, y, z, mats, width=1.2):
    return [
        box(f"{arch}_bar_red", (width / 2 - 0.02, 0.28, 0.13), (-width / 4, y, z), mats["siren_red"]),
        box(f"{arch}_bar_blue", (width / 2 - 0.02, 0.28, 0.13), (width / 4, y, z), mats["siren_blue"]),
    ]


def cab(arch, p, mats):
    """Truck cab at the front: tall body, near-vertical windscreen, flat roof."""
    W, L = p["width"], p["length"]
    z0, cab_len, cab_h = p["clearance"], p["cab_len"], p["cab_h"]
    y = -L / 2 + cab_len / 2
    glass_h = cab_h * 0.55
    parts = [
        box(f"{arch}_cab", (W, cab_len, cab_h), (0, y, z0 + cab_h / 2), mats["paint"], bevel=0.05),
        box(f"{arch}_cabtop", (W, cab_len - 0.3, glass_h), (0, y + 0.15, z0 + cab_h + glass_h / 2), mats["paint"],
            bevel=0.04),
        box(f"{arch}_windscreen", (W - 0.2, 0.06, glass_h * 0.8), (0, -L / 2 + 0.14, z0 + cab_h + glass_h * 0.45),
            mats["glass"]),
        box(f"{arch}_grille", (W * 0.5, 0.05, cab_h * 0.4), (0, -L / 2 - 0.01, z0 + cab_h * 0.35), mats["trim"]),
        box(f"{arch}_bumper", (W + 0.04, 0.16, 0.22), (0, -L / 2 - 0.04, z0 + 0.1), mats["trim"]),
    ]
    for x in (-1, 1):
        parts.append(box(f"{arch}_sidewin_{'L' if x > 0 else 'R'}", (0.04, cab_len * 0.55, glass_h * 0.75),
                         (x * (W / 2 + 0.005), y, z0 + cab_h + glass_h * 0.45), mats["glass"]))
    return parts, z0 + cab_h + glass_h


def build_truck(arch, p, mats):
    root = bpy.data.objects.new(arch, None)
    bpy.context.scene.collection.objects.link(root)
    W, L, H, z0 = p["width"], p["length"], p["height"], p["clearance"]
    parts = []
    kind = p["kind"]

    if kind == "bus":
        body_h = H - z0
        parts.append(box(f"{arch}_body", (W, L, body_h), (0, 0, z0 + body_h / 2), mats["paint"], bevel=0.08))
        parts.append(box(f"{arch}_roof", (W - 0.3, L - 1.2, 0.12), (0, 0.3, H + 0.06), mats["trim"]))
        # Window band down both sides and a big windscreen; door glass on the kerb side (+X is left).
        band_z = z0 + body_h * 0.68
        for x in (-1, 1):
            parts.append(box(f"{arch}_windows_{'L' if x > 0 else 'R'}", (0.04, L - 1.4, body_h * 0.36),
                             (x * (W / 2 + 0.005), 0.2, band_z), mats["glass"]))
        parts.append(box(f"{arch}_windscreen", (W - 0.2, 0.05, body_h * 0.5), (0, -L / 2 - 0.01, z0 + body_h * 0.6),
                         mats["glass"]))
        parts.append(box(f"{arch}_door", (0.04, 1.1, body_h * 0.8), (-(W / 2 + 0.01), -L / 2 + 1.6,
                                                                       z0 + body_h * 0.45), mats["glass"]))
        parts.append(box(f"{arch}_sign", (W * 0.7, 0.05, 0.25), (0, -L / 2 - 0.02, H - 0.2), mats["sign"]))
        parts.append(box(f"{arch}_bumper", (W + 0.04, 0.16, 0.25), (0, -L / 2 - 0.05, z0 + 0.12), mats["trim"]))
        parts.append(box(f"{arch}_ac", (1.6, 2.4, 0.3), (0, 2.5, H + 0.25), mats["trim"]))
        parts += lights(arch, W, L, z0 + 0.45, mats)
    else:
        cab_parts, cab_top = cab(arch, p, mats)
        parts += cab_parts
        body_front = -L / 2 + p["cab_len"] + 0.12
        body_len = L / 2 - body_front
        body_mid = body_front + body_len / 2
        body_h = H - z0
        if kind == "box":  # ambulance module
            parts.append(box(f"{arch}_module", (W, body_len, body_h), (0, body_mid, z0 + body_h / 2),
                             mats["paint"], bevel=0.06))
            for x in (-1, 1):
                parts.append(box(f"{arch}_stripe_{'L' if x > 0 else 'R'}", (0.03, body_len + 0.02, 0.28),
                                 (x * (W / 2 + 0.01), body_mid, z0 + body_h * 0.45), mats[p["stripe"]]))
            parts.append(box(f"{arch}_cross_a", (0.9, 0.3, 0.02), (0, body_mid, H + 0.01), mats[p["stripe"]]))
            parts.append(box(f"{arch}_cross_b", (0.3, 0.9, 0.02), (0, body_mid, H + 0.01), mats[p["stripe"]]))
            parts.append(box(f"{arch}_rearwin", (0.8, 0.04, 0.5), (0, L / 2 + 0.01, z0 + body_h * 0.7), mats["glass"]))
            for x in (-1, 1):  # corner flashers on the module
                parts.append(box(f"{arch}_flash_{'L' if x > 0 else 'R'}", (0.2, 0.12, 0.1),
                                 (x * (W / 2 - 0.15), L / 2 - 0.1, H + 0.05),
                                 mats["siren_blue" if x > 0 else "siren_red"]))
        elif kind == "fire":
            locker_h = body_h * 0.62
            parts.append(box(f"{arch}_body", (W, body_len, locker_h), (0, body_mid, z0 + locker_h / 2), mats["paint"],
                             bevel=0.05))
            for x in (-1, 1):  # roller-shutter lockers
                for i in range(3):
                    parts.append(box(f"{arch}_locker_{'L' if x > 0 else 'R'}{i}", (0.03, body_len / 3 - 0.15,
                                                                                   locker_h * 0.7),
                                     (x * (W / 2 + 0.01), body_front + body_len * (i + 0.5) / 3, z0 + locker_h * 0.5),
                                     mats["chrome"]))
            # Ladder on the roof, from over the cab to past the back.
            deck_z = z0 + locker_h
            ladder_len = L - 1.0
            for x in (-0.45, 0.45):
                parts.append(box(f"{arch}_ladder_rail{x:+.1f}", (0.08, ladder_len, 0.12),
                                 (x, 0.4, deck_z + 0.5), mats["chrome"]))
            for i in range(9):
                parts.append(box(f"{arch}_ladder_rung{i}", (0.9, 0.05, 0.05),
                                 (0, 0.4 - ladder_len / 2 + (i + 0.5) * ladder_len / 9, deck_z + 0.5), mats["chrome"]))
            parts.append(box(f"{arch}_ladder_base", (1.0, 1.2, 0.4), (0, L / 2 - 1.2, deck_z + 0.2), mats["trim"]))
        elif kind == "swat":
            parts.append(hull(f"{arch}_body", [(x * W / 2, y, z) for x in (-1, 1)
                                                for (y, z) in ((body_front, z0), (L / 2, z0), (body_front, H - 0.05),
                                                               (L / 2, H - 0.05))]
                              + [(x * (W / 2 - 0.12), y, H) for x in (-1, 1) for y in (body_front + 0.1, L / 2 - 0.1)],
                              mats["paint"]))
            for x in (-1, 1):
                side = "L" if x > 0 else "R"
                for i in range(2):  # slit windows
                    parts.append(box(f"{arch}_slit_{side}{i}", (0.03, 0.9, 0.16),
                                     (x * (W / 2 + 0.005), body_front + 0.7 + i * 1.5, z0 + body_h * 0.72), mats["glass"]))
                parts.append(box(f"{arch}_step_{side}", (0.18, body_len - 0.4, 0.06),
                                 (x * (W / 2 + 0.06), body_mid, z0 + 0.05), mats["trim"]))
            parts.append(box(f"{arch}_rack", (W - 0.5, body_len - 0.6, 0.06), (0, body_mid, H + 0.12), mats["trim"]))
            for y in (body_front + 0.4, L / 2 - 0.4):
                parts.append(box(f"{arch}_rackleg{y:+.1f}", (W - 0.5, 0.06, 0.12), (0, y, H + 0.04), mats["trim"]))
            parts.append(box(f"{arch}_reardoors", (W - 0.3, 0.04, body_h * 0.8), (0, L / 2 + 0.01, z0 + body_h * 0.45),
                             mats["trim"]))
            # Push bar on the nose.
            parts.append(box(f"{arch}_pushbar", (W * 0.75, 0.1, 0.55), (0, -L / 2 - 0.2, z0 + 0.45), mats["trim"]))
            for x in (-0.55, 0.55):
                parts.append(box(f"{arch}_pushpost{x:+.1f}", (0.08, 0.25, 0.08), (x, -L / 2 - 0.08, z0 + 0.45),
                                 mats["trim"]))
        elif kind == "tow":
            deck_z = z0 + 0.5
            parts.append(box(f"{arch}_deck", (W, body_len, 0.5), (0, body_mid, z0 + 0.25), mats["paint"], bevel=0.04))
            for x in (-1, 1):  # tool lockers along the deck sides
                parts.append(box(f"{arch}_locker_{'L' if x > 0 else 'R'}", (0.5, body_len * 0.6, 0.45),
                                 (x * (W / 2 - 0.25), body_mid - 0.2, deck_z + 0.22), mats["paint"]))
            # Boom: from a post behind the cab, angled up and back past the tail.
            parts.append(box(f"{arch}_boompost", (0.35, 0.35, 0.9), (0, body_front + 0.6, deck_z + 0.45), mats["trim"]))
            boom = box(f"{arch}_boom", (0.22, 3.0, 0.22), (0, body_front + 0.6 + 1.5, deck_z + 0.9), mats["hazard"])
            rotate(boom, (22, 0, 0), pivot=(0, body_front + 0.6, deck_z + 0.9))
            parts.append(boom)
            tip_y = body_front + 0.6 + 3.0 * math.cos(math.radians(22))
            tip_z = deck_z + 0.9 + 3.0 * math.sin(math.radians(22))
            parts.append(box(f"{arch}_cable", (0.03, 0.03, 0.9), (0, tip_y, tip_z - 0.45), mats["trim"]))
            parts.append(box(f"{arch}_hook", (0.12, 0.08, 0.16), (0, tip_y, tip_z - 0.95), mats["chrome"]))
            # Underlift bar low at the tail.
            parts.append(box(f"{arch}_underlift", (1.4, 0.2, 0.12), (0, L / 2 + 0.25, z0 + 0.1), mats["trim"]))
            parts.append(box(f"{arch}_beacon", (0.9, 0.22, 0.14), (0, -L / 2 + p["cab_len"] / 2, cab_top + 0.07),
                             mats["amber"]))
        elif kind == "icecream":
            parts.append(box(f"{arch}_module", (W, body_len, body_h), (0, body_mid, z0 + body_h / 2), mats["paint"],
                             bevel=0.08))
            # Serving hatch on the kerb side (+X is the van's left) with a striped awning.
            parts.append(box(f"{arch}_hatch", (0.04, body_len * 0.55, body_h * 0.32),
                             (W / 2 + 0.01, body_mid - 0.1, z0 + body_h * 0.62), mats["glass"]))
            parts.append(box(f"{arch}_counter", (0.2, body_len * 0.55, 0.06),
                             (W / 2 + 0.1, body_mid - 0.1, z0 + body_h * 0.45), mats["chrome"]))
            for i in range(5):
                parts.append(rotate(box(f"{arch}_awning{i}", (0.45, body_len * 0.11, 0.03),
                                        (W / 2 + 0.22, body_mid - 0.1 + (i - 2) * body_len * 0.11, z0 + body_h * 0.84),
                                        mats["awning_pink" if i % 2 else "awning_white"]),
                                    (0, 18, 0), pivot=(W / 2, 0, z0 + body_h * 0.84)))
            # Giant cone on the roof: wafer tip-down, two scoops on top.
            roof = H
            parts.append(cylinder(f"{arch}_cone", 0.05, 1.1, (0, body_mid, roof + 0.55), mats["wafer"], verts=8,
                                  radius2=0.42))
            parts.append(ico(f"{arch}_scoop_a", 0.44, (0, body_mid, roof + 1.25), mats["scoop_pink"], subdiv=1))
            parts.append(ico(f"{arch}_scoop_b", 0.32, (0.05, body_mid - 0.05, roof + 1.65), mats["scoop_cream"],
                             subdiv=1))
            parts.append(box(f"{arch}_sign", (0.05, body_len * 0.7, 0.3), (-(W / 2 + 0.01), body_mid, z0 + body_h * 0.8),
                             mats["awning_pink"]))
        elif kind == "garbage":
            parts.append(hull(f"{arch}_body", [(-W / 2, body_front, z0 + 0.2), (W / 2, body_front, z0 + 0.2),
                                                (-W / 2, body_front, H), (W / 2, body_front, H),
                                                (-W / 2, L / 2 - 1.2, z0 + 0.2), (W / 2, L / 2 - 1.2, z0 + 0.2),
                                                (-W / 2, L / 2 - 1.2, H - 0.1), (W / 2, L / 2 - 1.2, H - 0.1)],
                              mats["paint"]))
            # Rear hopper: slanted tailgate with a dark mouth.
            parts.append(hull(f"{arch}_hopper", [(-W / 2 + 0.05, L / 2 - 1.2, z0 + 0.3), (W / 2 - 0.05, L / 2 - 1.2, z0 + 0.3),
                                                  (-W / 2 + 0.05, L / 2 - 1.2, H - 0.1), (W / 2 - 0.05, L / 2 - 1.2, H - 0.1),
                                                  (-W / 2 + 0.05, L / 2, z0 + 0.3), (W / 2 - 0.05, L / 2, z0 + 0.3),
                                                  (-W / 2 + 0.05, L / 2 - 0.3, H - 0.4), (W / 2 - 0.05, L / 2 - 0.3, H - 0.4)],
                              mats["trim"]))
            parts.append(box(f"{arch}_mouth", (W - 0.4, 0.05, 0.7), (0, L / 2 + 0.01, z0 + 0.75), mats["dark"]))
            for x in (-1, 1):
                parts.append(box(f"{arch}_stripe_{'L' if x > 0 else 'R'}", (0.03, body_len - 1.3, 0.2),
                                 (x * (W / 2 + 0.01), body_front + (body_len - 1.2) / 2, z0 + 0.5), mats["hazard"]))
            parts.append(box(f"{arch}_beacon", (0.25, 0.25, 0.15), (0, -L / 2 + p["cab_len"] - 0.4, cab_top + 0.08),
                             mats["amber"]))
        if p.get("lightbar"):
            parts += lightbar(arch, -L / 2 + p["cab_len"] / 2, cab_top + 0.08, mats, width=min(W - 0.3, 1.6))
        parts += lights(arch, W, L, z0 + 0.5, mats)

    parts += axle_wheels(arch, W, p["axles"], p["wheel_r"], mats)
    for obj in parts:
        obj.parent = root
    return root, parts


# Two-wheelers (§9): one wheel on the centre line front (_wheel_FL, steers) and back (_wheel_RL), no rider;
# `<arch>_seat` is an empty at the rider's hip position (the Ride clip puts the hips 0.75 m above the
# character's root, so place the rider's root 0.75 m below the seat).
BIKES = {
    "scooter": dict(length=1.8, wheel_r=0.22, wheel_w=0.1, axles=(-0.64, 0.6), seat=(0.32, 0.75)),
    "cop_bike": dict(length=2.2, wheel_r=0.32, wheel_w=0.14, axles=(-0.8, 0.78), seat=(0.28, 0.86), police=True),
}


def build_bike(arch, p, mats):
    root = bpy.data.objects.new(arch, None)
    bpy.context.scene.collection.objects.link(root)
    r, (yf, yr) = p["wheel_r"], p["axles"]
    seat_y, hip_z = p["seat"]
    parts = [
        wheel(f"{arch}_wheel_FL", r, p["wheel_w"], (0, yf, r), mats["tyre"]),
        wheel(f"{arch}_wheel_RL", r, p["wheel_w"], (0, yr, r), mats["tyre"]),
        box(f"{arch}_fender_f", (p["wheel_w"] + 0.06, r * 1.2, 0.04), (0, yf, 2 * r + 0.04), mats["paint"]),
    ]
    if not p.get("police"):
        # Scooter: low flat deck, a front shield up to the bars, a rounded tail under the seat.
        parts += [
            box(f"{arch}_deck", (0.36, 0.72, 0.08), (0, -0.06, 0.26), mats["paint"]),
            box(f"{arch}_mat", (0.3, 0.6, 0.01), (0, -0.06, 0.305), mats["trim"]),
            hull(f"{arch}_tail", [(x * w, y, z) for x in (-1, 1) for (y, w, z) in (
                (0.18, 0.18, 0.24), (0.18, 0.18, 0.62), (0.75, 0.13, 0.3), (0.82, 0.1, 0.58), (0.55, 0.17, 0.66))],
                mats["paint"]),
            box(f"{arch}_saddle", (0.28, 0.6, 0.09), (0, 0.44, 0.7), mats["trim"]),
            hull(f"{arch}_shield", [(x * w, y, z) for x in (-1, 1) for (y, w, z) in (
                (-0.42, 0.19, 0.27), (-0.5, 0.19, 0.3), (-0.62, 0.16, 0.92), (-0.52, 0.16, 0.95))], mats["paint"]),
            box(f"{arch}_column", (0.06, 0.06, 0.32), (0, -0.48, 0.9), mats["trim"]),
            box(f"{arch}_bars", (0.62, 0.05, 0.05), (0, -0.42, 1.04), mats["trim"]),
            box(f"{arch}_head", (0.16, 0.05, 0.1), (0, -0.63, 0.86), mats["headlight"]),
            box(f"{arch}_tail_L", (0.16, 0.05, 0.07), (0, 0.84, 0.55), mats["taillight"]),
            box(f"{arch}_fork", (0.05, 0.05, 0.75), (0, yf + 0.02, 0.62), mats["trim"]),
        ]
    else:
        # Police motorbike: engine, tank, fairing with windscreen, saddlebags, front and rear strobes.
        parts += [
            box(f"{arch}_engine", (0.32, 0.5, 0.34), (0, -0.02, 0.44), mats["trim"]),
            box(f"{arch}_frame", (0.12, 1.2, 0.1), (0, 0.0, 0.66), mats["trim"]),
            hull(f"{arch}_tank", [(x * w, y, z) for x in (-1, 1) for (y, w, z) in (
                (-0.42, 0.13, 0.7), (-0.4, 0.15, 0.96), (0.08, 0.16, 0.72), (0.06, 0.13, 0.9))], mats["paint"]),
            box(f"{arch}_saddle", (0.32, 0.62, 0.1), (0, seat_y + 0.04, 0.8), mats["trim"]),
            hull(f"{arch}_fairing", [(x * w, y, z) for x in (-1, 1) for (y, w, z) in (
                (-0.55, 0.28, 0.72), (-0.78, 0.18, 0.8), (-0.78, 0.22, 1.1), (-0.55, 0.3, 1.18))], mats["paint"]),
            rotate(box(f"{arch}_windscreen", (0.44, 0.03, 0.34), (0, -0.7, 1.32), mats["glass"]), (-25, 0, 0),
                   pivot=(0, -0.72, 1.16)),
            box(f"{arch}_bars", (0.76, 0.05, 0.05), (0, -0.42, 1.15), mats["trim"]),
            box(f"{arch}_head", (0.2, 0.05, 0.14), (0, -0.8, 0.92), mats["headlight"]),
            box(f"{arch}_siren_fr", (0.08, 0.05, 0.06), (-0.22, -0.74, 1.08), mats["siren_red"]),
            box(f"{arch}_siren_fb", (0.08, 0.05, 0.06), (0.22, -0.74, 1.08), mats["siren_blue"]),
            box(f"{arch}_rack", (0.3, 0.3, 0.04), (0, 0.78, 0.86), mats["trim"]),
            box(f"{arch}_mast", (0.04, 0.04, 0.3), (0, 0.9, 1.0), mats["trim"]),
            box(f"{arch}_siren_rr", (0.1, 0.06, 0.08), (-0.07, 0.9, 1.18), mats["siren_red"]),
            box(f"{arch}_siren_rb", (0.1, 0.06, 0.08), (0.07, 0.9, 1.18), mats["siren_blue"]),
            box(f"{arch}_tail_L", (0.18, 0.04, 0.06), (0, 1.0, 0.74), mats["taillight"]),
            box(f"{arch}_fender_r", (p["wheel_w"] + 0.06, 0.5, 0.04), (0, yr + 0.05, 2 * r + 0.04), mats["paint"]),
            cylinder(f"{arch}_exhaust", 0.05, 0.75, (-0.2, 0.5, 0.33), mats["chrome"], verts=6, rotation=(90, 0, 0)),
            rotate(box(f"{arch}_fork", (0.06, 0.06, 0.85), (0, yf, 0.72), mats["trim"]), (-22, 0, 0),
                   pivot=(0, yf, r)),
        ]
        for x in (-1, 1):  # saddlebags
            parts.append(box(f"{arch}_bag_{'L' if x > 0 else 'R'}", (0.16, 0.42, 0.3), (x * 0.27, 0.58, 0.62),
                             mats["trim"]))
    seat = bpy.data.objects.new(f"{arch}_seat", None)  # an empty: no geometry, read by the game
    bpy.context.scene.collection.objects.link(seat)
    seat.location = (0, seat_y, hip_z)
    for obj in parts + [seat]:
        obj.parent = root
    return root, parts + [seat]


# ---------------------------------------------------------------- shaped sedan + decal atlas
#
# The sedan is the first car built for detail rather than as stacked boxes: an
# extruded side profile (sloped bonnet and boot, bumpers, real wheel arches),
# rounded shoulders, a tumblehome greenhouse with pillars, mirrors, rimmed
# wheels. Its paint faces carry UVs into vehicle_decals.png, a shared atlas of
# markings (seams, grille, plates, handles, sunroof) that the car shader lays
# over the per-car paint. A root with the custom property "decals" tells the
# game its paint UVs are real (every other root's are Blender defaults).

DECALS_W, DECALS_H = 512, 256
DECAL_PX_PER_M = 64
# Atlas regions (pixels, Blender image origin bottom-left): where each planar
# projection lands, and the world axes (index, origin) it maps u and v from.
DECAL_REGIONS = {
    "side": dict(px=(2, 2), size=(301, 58), u=(1, -2.35), v=(2, 0.15)),
    "top": dict(px=(2, 64), size=(301, 134), u=(1, -2.35), v=(0, -1.05)),
    "front": dict(px=(310, 2), size=(134, 58), u=(0, -1.05), v=(2, 0.15)),
    "rear": dict(px=(310, 64), size=(134, 58), u=(0, -1.05), v=(2, 0.15)),
}


def _decal_px(region, a, b):
    """World coordinates along a region's (u, v) axes -> atlas pixel (x, y)."""
    r = DECAL_REGIONS[region]
    return (r["px"][0] + (a - r["u"][1]) * DECAL_PX_PER_M, r["px"][1] + (b - r["v"][1]) * DECAL_PX_PER_M)


def decal_uvs(obj):
    """Planar-project every face of obj into its atlas region by its dominant normal axis."""
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    uvs = me.uv_layers.active.data
    mw = obj.matrix_world
    rot = mw.to_3x3()
    for poly in me.polygons:
        n = rot @ poly.normal
        axis = max(range(3), key=lambda i: abs(n[i]))
        region = "side" if axis == 0 else "top" if axis == 2 else ("front" if n[1] < 0 else "rear")
        r = DECAL_REGIONS[region]
        for li in poly.loop_indices:
            co = mw @ me.vertices[me.loops[li].vertex_index].co
            x, y = _decal_px(region, co[r["u"][0]], co[r["v"][0]])
            x = min(max(x, r["px"][0]), r["px"][0] + r["size"][0])
            y = min(max(y, r["px"][1]), r["px"][1] + r["size"][1])
            uvs[li].uv = (x / DECALS_W, y / DECALS_H)


def paint_decal_atlas(path):
    """Paint vehicle_decals.png: RGB is the marking's colour, alpha how much it covers the paint."""
    import numpy as np

    img = np.zeros((DECALS_H, DECALS_W, 4), np.float32)

    def rect(region, a0, a1, b0, b1, rgba):
        x0, y0 = _decal_px(region, min(a0, a1), min(b0, b1))
        x1, y1 = _decal_px(region, max(a0, a1), max(b0, b1))
        xa, ya = int(round(x0)), int(round(y0))
        img[ya:max(int(round(y1)), ya + 1), xa:max(int(round(x1)), xa + 1)] = rgba

    px = 1 / DECAL_PX_PER_M
    seam = (0.03, 0.03, 0.04, 0.6)
    dark = (0.05, 0.05, 0.055, 0.92)
    glint = (1, 1, 1, 0.22)

    def plate(region, cx, z0):
        rect(region, cx - 0.24, cx + 0.24, z0 - px, z0 + 0.11 + px, (0.08, 0.08, 0.09, 1))
        rect(region, cx - 0.23, cx + 0.23, z0, z0 + 0.11, (0.9, 0.9, 0.86, 1))
        for i in range(6):  # unreadable glyph blocks: no real plate text
            gx = cx - 0.18 + i * 0.065
            rect(region, gx, gx + 0.04, z0 + 0.03, z0 + 0.08, (0.12, 0.14, 0.3, 1))

    # Sides (u = y along the car, v = height): doors, handles, skirt, crease, fuel flap.
    for y in (-0.86, 0.18):
        rect("side", y, y + 2 * px, 0.37, 0.93, seam)
    rect("side", 1.05, 1.05 + 2 * px, 0.66, 0.93, seam)
    rect("side", -0.86, 1.05, 0.36, 0.36 + 2 * px, seam)
    for y0 in (-0.14, 0.84):
        rect("side", y0, y0 + 0.16, 0.795, 0.83, dark)
        rect("side", y0, y0 + 0.16, 0.83, 0.83 + px, glint)
    rect("side", -0.92, 0.92, 0.30, 0.41, (0, 0, 0, 0.38))
    rect("side", -2.15, 2.15, 0.655, 0.655 + px, (0, 0, 0, 0.22))
    rect("side", -2.15, 2.15, 0.655 + px, 0.655 + 2 * px, (1, 1, 1, 0.2))
    rect("side", 1.56, 1.72, 0.76, 0.76 + px, seam)
    rect("side", 1.56, 1.72, 0.86, 0.86 + px, seam)
    rect("side", 1.56, 1.56 + px, 0.76, 0.86, seam)
    rect("side", 1.72, 1.72 + px, 0.76, 0.86 + px, seam)

    # Top (u = y, v = x): bonnet and boot shut lines, cowl and wipers, a sunroof.
    for x in (-0.76, 0.76):
        rect("top", -2.1, -0.93, x, x + 2 * px, seam)
        rect("top", 1.34, 2.08, x, x + 2 * px, seam)
    rect("top", 1.34, 1.34 + 2 * px, -0.76, 0.78, seam)
    rect("top", -0.93, -0.86, -0.8, 0.8, (0, 0, 0, 0.55))
    rect("top", -0.97, -0.94, -0.68, -0.06, dark)
    rect("top", -0.97, -0.94, 0.06, 0.68, dark)
    rect("top", -0.18, 0.36, -0.44, 0.44, (0.03, 0.03, 0.035, 1))
    rect("top", -0.16, 0.34, -0.42, 0.42, (0.08, 0.1, 0.14, 1))
    rect("top", -0.1, 0.05, -0.36, 0.36, (0.3, 0.36, 0.45, 0.6))  # sky in the glass

    # Front (u = x, v = height): grille with slats, lower intake and a plate.
    rect("front", -0.5, 0.5, 0.5, 0.63, (0.05, 0.05, 0.06, 1))
    for z in (0.53, 0.565, 0.6):
        rect("front", -0.48, 0.48, z, z + px, (0.28, 0.29, 0.31, 1))
    rect("front", -0.66, 0.66, 0.33, 0.46, dark)
    plate("front", 0.0, 0.345)

    # Rear (u = x, v = height): boot lip, plate, diffuser, reflectors.
    rect("rear", -0.86, 0.86, 0.8, 0.8 + 2 * px, seam)
    plate("rear", 0.0, 0.52)
    rect("rear", -0.82, 0.82, 0.3, 0.43, (0, 0, 0, 0.5))
    for x in (-0.8, 0.72):
        rect("rear", x, x + 0.08, 0.45, 0.48, (0.6, 0.05, 0.04, 1))

    image = bpy.data.images.new("vehicle_decals", DECALS_W, DECALS_H, alpha=True)
    image.alpha_mode = "STRAIGHT"
    image.pixels.foreach_set(img.ravel())
    image.filepath_raw = str(path)
    image.file_format = "PNG"
    image.save()
    print(f"painted {path}")


def _apply_modifiers(obj):
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def _mesh(name, bm, mats):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    for m in mats:
        obj.data.materials.append(m)
    shade_flat(obj)
    return obj


def _arch(yc, r, zc=0.34, floor=0.3, steps=8):
    pts = [(yc - r, floor)]
    for i in range(steps + 1):
        a = math.pi * (1 - i / steps)
        pts.append((yc + r * math.cos(a), zc + r * math.sin(a)))
    return pts + [(yc + r, floor)]


def sedan_body(name, mats, hw=0.95):
    """Side profile (y, z; front = -Y) extruded across the width, shoulders rounded."""
    low = [(-2.08, 0.3)] + _arch(-1.35, 0.43) + _arch(1.35, 0.43) + [(2.1, 0.3)]
    high = [(2.22, 0.4), (2.25, 0.58), (2.22, 0.78), (2.08, 0.9), (1.3, 0.94),
            (-0.85, 0.93), (-1.7, 0.88), (-2.12, 0.8), (-2.24, 0.7), (-2.26, 0.52), (-2.2, 0.38)]
    pts = low + high
    n, n_low = len(pts), len(low)
    bm = bmesh.new()
    left = [bm.verts.new((-hw, y, z)) for y, z in pts]
    right = [bm.verts.new((hw, y, z)) for y, z in pts]
    bm.faces.new(left)
    bm.faces.new(list(reversed(right)))
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((left[i], left[j], right[j], right[i]))
        # Underside and wheel wells: dark trim, not paint.
        f.material_index = 1 if (i < n_low and j < n_low and j != 0) else 0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # Round the shoulders, nose and tail (the outline above the bumpers), not the arches.
    rim = [bm.edges.get((side[i], side[(i + 1) % n])) for side in (left, right) for i in range(n_low, n - 1)]
    bmesh.ops.bevel(bm, geom=rim, offset=0.075, segments=2, profile=0.5, affect="EDGES", clamp_overlap=True)
    return _mesh(name, bm, [mats["paint"], mats["trim"]])


def sedan_cabin(name, mats, z0=0.91, hw_low=0.83, hw_top=0.66):
    """Greenhouse: glass with paint A/B/C pillars, a roof rail and the roof."""
    yb0, yb1 = -0.85, 1.32  # windscreen and rear-window bases
    yt0, yt1 = -0.28, 0.78  # roof front and back
    zt = 1.4
    PAINT, GLASS = 0, 1
    bm = bmesh.new()

    def lerp(a, b, t):
        return tuple(a[k] + (b[k] - a[k]) * t for k in range(3))

    cuts_u = [(0.0, PAINT), (0.07, GLASS), (0.5, PAINT), (0.55, GLASS), (0.84, PAINT), (1.0, None)]
    cuts_v = (0.0, 0.86, 1.0)
    for s in (-1, 1):
        b0, b1 = (s * hw_low, yb0, z0), (s * hw_low, yb1, z0)
        t0, t1 = (s * hw_top, yt0, zt), (s * hw_top, yt1, zt)
        for (u0, kind), (u1, _) in zip(cuts_u, cuts_u[1:]):
            for vi in range(2):
                v0, v1 = cuts_v[vi], cuts_v[vi + 1]
                quad = [lerp(lerp(b0, b1, u), lerp(t0, t1, u), v) for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))]
                f = bm.faces.new([bm.verts.new(c) for c in quad])
                f.material_index = PAINT if vi == 1 else kind  # the top band is the roof rail
    for yb, yt in ((yb0, yt0), (yb1, yt1)):
        quad = [(-hw_low, yb, z0), (hw_low, yb, z0), (hw_top, yt, zt), (-hw_top, yt, zt)]
        bm.faces.new([bm.verts.new(c) for c in quad]).material_index = GLASS
    roof = [(-hw_top, yt0, zt), (hw_top, yt0, zt), (hw_top, yt1, zt), (-hw_top, yt1, zt)]
    bm.faces.new([bm.verts.new(c) for c in roof]).material_index = PAINT
    # Separate faces (no shared verts), so orient each one outward from the cabin's middle.
    centre = (0.0, 0.25, (z0 + zt) / 2)
    for f in bm.faces:
        f.normal_update()
        c = f.calc_center_median()
        if sum(f.normal[k] * (c[k] - centre[k]) for k in range(3)) < 0:
            f.normal_flip()
    return _mesh(name, bm, [mats["paint"], mats["glass"]])


def rimmed_wheel(name, radius, width, location, side, mats):
    """Tyre with a silver rim and dark hub on its outer face; one object, origin at the hub."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=radius, depth=width, location=location,
                                        rotation=(0, 1.5707963, 0))
    tyre = bpy.context.active_object
    tyre.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    tyre.data.materials.append(mats["tyre"])
    discs = []
    for r, depth, mat, verts in ((radius * 0.66, 0.03, mats["chrome"], 12), (radius * 0.24, 0.05, mats["trim"], 6)):
        x = location[0] + side * (width / 2 + depth / 2 - 0.01)
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth,
                                            location=(x, location[1], location[2]), rotation=(0, 1.5707963, 0))
        disc = bpy.context.active_object
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        disc.data.materials.append(mat)
        discs.append(disc)
    bpy.ops.object.select_all(action="DESELECT")
    for d in discs:
        d.select_set(True)
    tyre.select_set(True)
    bpy.context.view_layer.objects.active = tyre
    bpy.ops.object.join()
    shade_flat(tyre)
    return tyre


def build_sedan(arch, p, mats):
    root = bpy.data.objects.new(arch, None)
    bpy.context.scene.collection.objects.link(root)
    root["decals"] = 1
    W = p["width"]
    parts = [sedan_body(f"{arch}_body", mats, W / 2), sedan_cabin(f"{arch}_cabin", mats)]

    # Lamps sit on the sloped nose and tail.
    for x in (-0.58, 0.58):
        side = "L" if x > 0 else "R"
        parts.append(box(f"{arch}_head_{side}", (0.46, 0.1, 0.12), (x, -2.21, 0.665), mats["headlight"], bevel=0.02))
        parts.append(box(f"{arch}_tail_{side}", (0.5, 0.08, 0.13), (x, 2.215, 0.69), mats["taillight"], bevel=0.02))
    # Bumper lips and side mirrors.
    parts.append(box(f"{arch}_lip_F", (1.75, 0.12, 0.08), (0, -2.19, 0.35), mats["trim"]))
    parts.append(box(f"{arch}_lip_R", (1.7, 0.12, 0.1), (0, 2.17, 0.36), mats["trim"]))
    for s in (-1, 1):
        side = "L" if s > 0 else "R"
        parts.append(box(f"{arch}_mirror_{side}", (0.13, 0.09, 0.1), (s * 0.92, -0.66, 1.0), mats["paint"], bevel=0.02))
        parts.append(box(f"{arch}_mirror_glass_{side}", (0.1, 0.01, 0.07), (s * 0.925, -0.61, 1.0), mats["trim"]))

    r = p["wheel_r"]
    for tag, x, y in (("FL", 1, -1), ("FR", -1, -1), ("RL", 1, 1), ("RR", -1, 1)):
        # Blender +X is the car's left when it faces -Y.
        parts.append(rimmed_wheel(f"{arch}_wheel_{tag}", r, 0.24, (x * (W / 2 - 0.12), y * 1.35, r), x, mats))

    for obj in parts:
        _apply_modifiers(obj)
        decal_uvs(obj)
        obj.parent = root
    return root, parts


def build(out_dir: Path, thumbs: bool = False):
    reset_scene()
    mats = {
        "paint": material("paint", (235, 235, 235), 0.45),
        "glass": material("glass", (32, 42, 56), 0.15),
        "tyre": material("tyre", (22, 22, 22), 0.95),
        "headlight": material("headlight", (255, 244, 194), 0.3),
        "taillight": material("taillight", (220, 40, 30), 0.3),
        "trim": material("trim", (24, 26, 30), 0.6),
        "siren_red": material("siren_red", (230, 30, 30), 0.3),
        "siren_blue": material("siren_blue", (30, 80, 240), 0.3),
        # Fixed colours (not tinted): liveries and fittings.
        "chrome": material("chrome", (190, 194, 200), 0.25),
        "sign": material("sign", (255, 170, 40), 0.4),
        "amb_red": material("amb_red", (210, 30, 30), 0.5),
        "hazard": material("hazard", (240, 196, 30), 0.6),
        "amber": material("amber", (245, 150, 20), 0.3),
        "dark": material("dark", (12, 12, 14), 0.9),
        "wafer": material("wafer", (214, 160, 90), 0.8),
        "scoop_pink": material("scoop_pink", (250, 160, 190), 0.6),
        "scoop_cream": material("scoop_cream", (250, 238, 210), 0.6),
        "awning_pink": material("awning_pink", (240, 110, 160), 0.6),
        "awning_white": material("awning_white", (245, 245, 245), 0.6),
    }
    objects = []
    for i, (arch, params) in enumerate(ARCHETYPES.items()):
        root, parts = (build_sedan if arch == "sedan" else build_vehicle)(arch, params, mats)
        objects += [root, *parts]
        root.location.x = i * 3.0  # side by side in the .blend / thumbnail; the game re-centres
    for j, (arch, params) in enumerate(TRUCKS.items()):
        root, parts = build_truck(arch, params, mats)
        objects += [root, *parts]
        root.location.x = (len(ARCHETYPES) + j * 1.2) * 3.0
    for k, (arch, params) in enumerate(BIKES.items()):
        root, parts = build_bike(arch, params, mats)
        objects += [root, *parts]
        root.location.x = -(k + 1) * 3.0

    export_glb(out_dir / "vehicles.glb", objects)
    paint_decal_atlas(out_dir / "vehicle_decals.png")
    if thumbs:
        render_thumbnail(THUMBS / "vehicles.png", target_height=6)
