"""Low Key's boats, shark and buoy: island.glb (docs/BLENDER_TODO.md §16).

One root per model, laid out side by side (the game re-centres each root). Origin
at the waterline (y = 0 in game, Blender z = 0) at the middle of the footprint;
front is Blender -Y (game +Z), the bow / the shark's nose. Flat colours, no
textures.

Materials with a meaning for the game:
  stripe_teal / stripe_coral   hull stripes (any `stripe_*` is self-lit signage paint)
  window_glow                  the cruiser's window band, lit at night
  lamp_glow                    the buoy's light, lit at night

The shark is an armature called `shark` (bones `root` > `spine` > `tail` and
`jaw`, like pigeon.glb's rig) with rigid parts on the bones: the tail section
and caudal fin on `tail`, the lower jaw and its teeth on `jaw`, everything else
on `spine`, so the code can wag the tail and open the mouth. Its origin
is the dorsal fin's root, which sits at the waterline: the body is under it.
"""
import math
from pathlib import Path

import bmesh
import bpy

from lib.common import (
    _mesh_object,
    box,
    cylinder,
    export_glb,
    group,
    hull,
    material,
    open_box,
    parent_to_bone,
    prism,
    reset_scene,
)


def mats():
    return {
        "hull": material("hull_white", (240, 240, 236), 0.4),
        "deck": material("deck_grey", (186, 196, 200), 0.8),
        "teak": material("deck_teak", (160, 112, 70), 0.85),
        "stripe_teal": material("stripe_teal", (24, 168, 172), 0.4),
        "stripe_coral": material("stripe_coral", (242, 112, 92), 0.4),
        "glass": material("glass", (32, 42, 56), 0.15),
        "window_glow": material("window_glow", (40, 52, 66), 0.15),
        "dark": material("dark", (36, 38, 42), 0.7),
        "outboard": material("outboard", (44, 46, 52), 0.5),
        "rail": material("rail", (200, 206, 212), 0.3),
        "bimini": material("bimini", (24, 120, 140), 0.8),
        "shark": material("shark_back", (74, 88, 102), 0.6),
        "belly": material("shark_belly", (214, 218, 214), 0.6),
        "eye": material("shark_eye", (14, 14, 16), 0.3),
        "tooth": material("shark_tooth", (244, 242, 232), 0.4),
        "mouth": material("shark_mouth", (120, 34, 40), 0.7),
        "buoy_red": material("buoy_red", (206, 40, 34), 0.5),
        "white": material("white", (230, 232, 235), 0.5),
        "lamp_glow": material("lamp_glow", (255, 236, 180), 0.3),
    }


def mirrored(points):
    """The points plus their mirror across X = 0 (hulls are symmetric)."""
    out = []
    for x, y, z in points:
        out.append((x, y, z))
        if abs(x) > 1e-6:
            out.append((-x, y, z))
    return out


# ---------------------------------------------------------------- boats

def boat_skiff(m):
    # 5 m open skiff: bow at -Y, outboard at +Y; gunwale 0.5 m over the water.
    shell = mirrored([(0.0, -2.5, 0.62), (0.55, -1.7, 0.55), (0.92, -0.6, 0.5), (0.95, 0.8, 0.5),
                      (0.9, 2.3, 0.5), (0.0, -2.2, -0.15), (0.6, -0.8, -0.3), (0.7, 1.0, -0.3),
                      (0.65, 2.3, -0.2)])
    stripe = mirrored([(0.0, -2.52, 0.47), (0.56, -1.72, 0.42), (0.935, -0.6, 0.38), (0.965, 0.8, 0.38),
                       (0.915, 2.31, 0.38), (0.0, -2.42, 0.32), (0.56, -1.7, 0.28), (0.935, -0.6, 0.26),
                       (0.965, 0.8, 0.26), (0.915, 2.31, 0.26)])
    def sheer(y):  # the gunwale's height: 0.5 m, rising toward the bow
        return 0.5 + 0.12 * max(0.0, (-0.6 - y) / 1.9)

    floor = mirrored([(x, y, sheer(y) + 0.015) for x, y in
                      ((0.0, -1.95), (0.42, -1.4), (0.78, -0.5), (0.8, 0.8), (0.76, 2.18))])
    parts = [
        hull("boat_skiff_hull", shell, m["hull"]),
        hull("boat_skiff_stripe", stripe, m["stripe_teal"]),
        hull("boat_skiff_floor", [(x, y, z) for x, y, z in floor] + [(x, y, z - 0.01) for x, y, z in floor],
             m["deck"]),
        open_box("boat_skiff_console", (0.7, 0.55, 0.8), (0, 0.05, 0.9), m["hull"]),
        hull("boat_skiff_screen", [(-0.36, -0.24, 1.3), (0.36, -0.24, 1.3), (-0.36, -0.02, 1.62),
                                   (0.36, -0.02, 1.62), (-0.36, -0.26, 1.3), (0.36, -0.26, 1.3)], m["glass"]),
        open_box("boat_skiff_seat", (0.9, 0.5, 0.35), (0, 0.85, 0.68), m["stripe_teal"]),
        open_box("boat_skiff_bowseat", (1.0, 0.5, 0.2), (0, -1.55, 0.6), m["hull"]),
        # The outboard: cowl over the transom, leg down into the water.
        hull("boat_skiff_motor", [(-0.22, 2.35, 0.55), (0.22, 2.35, 0.55), (-0.22, 2.85, 0.6), (0.22, 2.85, 0.6),
                                  (-0.2, 2.35, 1.05), (0.2, 2.35, 1.05), (-0.18, 2.8, 1.0), (0.18, 2.8, 1.0)],
             m["outboard"]),
        open_box("boat_skiff_leg", (0.1, 0.2, 0.75), (0, 2.6, 0.2), m["outboard"]),
    ]
    return parts


def boat_cruiser(m):
    # 9 m cabin cruiser: bow at -Y, swim platform at +Y; deck ~1.2 m over the water.
    shell = mirrored([(0.0, -4.5, 1.65), (0.95, -3.3, 1.5), (1.55, -1.5, 1.35), (1.6, 1.5, 1.25),
                      (1.5, 4.3, 1.2), (0.0, -4.1, -0.2), (0.9, -2.5, -0.6), (1.2, 0.5, -0.7),
                      (1.2, 4.3, -0.55)])
    boot = mirrored([(0.0, -4.32, 0.33), (0.92, -3.0, 0.25), (1.5, -1.2, 0.2), (1.56, 1.5, 0.18),
                     (1.47, 4.33, 0.18), (0.0, -4.22, 0.08), (0.9, -2.9, 0.02), (1.48, -1.2, -0.02),
                     (1.54, 1.5, -0.03), (1.46, 4.33, -0.03)])
    parts = [
        hull("boat_cruiser_hull", shell, m["hull"]),
        hull("boat_cruiser_boot", boot, m["stripe_coral"]),
        # Teak cockpit floor aft, a little under the gunwale.
        open_box("boat_cruiser_cockpit", (2.7, 2.6, 0.04), (0, 2.9, 1.2), m["teak"]),
        open_box("boat_cruiser_platform", (2.6, 0.6, 0.1), (0, 4.6, 0.35), m["teak"]),
        # Cabin with its band of windows all round and a raked windscreen.
        open_box("boat_cruiser_cabin", (2.5, 3.6, 1.05), (0, -0.3, 1.85), m["hull"]),
        open_box("boat_cruiser_windows", (2.56, 3.2, 0.42), (0, -0.2, 1.88), m["window_glow"]),
        hull("boat_cruiser_screen", mirrored([(1.2, -2.1, 1.4), (1.2, -2.1, 1.5), (1.2, -1.6, 2.35),
                                              (0.0, -2.3, 1.45), (0.0, -1.7, 2.37)]), m["window_glow"]),
        open_box("boat_cruiser_roof", (2.6, 3.9, 0.08), (0, -0.25, 2.41), m["hull"]),
        # Flybridge: helm console and a bimini on the cabin roof, a rail round it.
        open_box("boat_cruiser_helm", (1.0, 0.5, 0.75), (0.4, -1.2, 2.8), m["hull"]),
        open_box("boat_cruiser_helmscreen", (1.0, 0.04, 0.25), (0.4, -1.47, 3.27), m["glass"]),
        open_box("boat_cruiser_bench", (2.0, 0.5, 0.45), (0, 0.4, 2.65), m["deck"]),
        open_box("boat_cruiser_bimini", (2.3, 2.4, 0.06), (0, -0.4, 3.85), m["bimini"]),
    ]
    for x in (-1.1, 1.1):
        parts.append(open_box(f"boat_cruiser_post{x:+.0f}", (0.05, 0.05, 1.4), (x, 0.65, 3.12), m["rail"]))
        parts.append(open_box(f"boat_cruiser_railside{x:+.0f}", (0.05, 3.6, 0.05), (x * 1.15, -0.25, 3.3),
                              m["rail"]))
        # Bow rail along the foredeck.
        parts.append(hull(f"boat_cruiser_bowrail{x:+.0f}", [(x * 1.25, -2.0, 2.05), (x * 1.25, -2.0, 2.1),
                                                           (x * 0.06, -4.3, 2.3), (x * 0.06, -4.3, 2.35),
                                                           (x * 1.3, -2.0, 2.05)], m["rail"]))
    parts.append(open_box("boat_cruiser_railfront", (2.3, 0.05, 0.05), (0, -2.05, 3.3), m["rail"]))
    return parts


# ---------------------------------------------------------------- the shark

ARC = 0.09  # half the S-bend's sideways swing, m


def bend(y):
    """Sideways offset of the spine at y (Blender), zero at the fin root: a gentle S."""
    def s(v):
        return ARC * math.sin(2 * math.pi * (v + 1.3) / 3.1)
    return s(y) - s(0.0)


def tube(name, rings, back, belly, verts=8, nose=None, tip=None):
    """
    A body lofted through elliptical rings [(y, half_width, half_height, centre_z)], bent by `bend`;
    faces looking down are belly-coloured. `nose`/`tip`: close the first/last ring to a point.
    """
    bm = bmesh.new()
    loops = []
    for y, w, h, zc in rings:
        x0 = bend(y)
        loop = []
        for i in range(verts):
            a = math.pi / 2 + 2 * math.pi * i / verts
            loop.append(bm.verts.new((x0 + w * math.cos(a), y, zc + h * math.sin(a))))
        loops.append(loop)
    for lo, hi in zip(loops, loops[1:]):
        for i in range(verts):
            j = (i + 1) % verts
            bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
    for end, point in ((loops[0], nose), (loops[-1], tip)):
        if point is None:
            bm.faces.new(end)
        else:
            p = bm.verts.new((bend(point[1]) + point[0], point[1], point[2]))
            for i in range(verts):
                bm.faces.new((end[i], end[(i + 1) % verts], p))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bm.normal_update()
    for f in bm.faces:
        f.material_index = 1 if f.normal.z < -0.35 else 0
    return _mesh_object(name, bm, [back, belly])


def shark(m):
    rig_data = bpy.data.armatures.new("shark_rig")
    rig = bpy.data.objects.new("shark", rig_data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    root = rig_data.edit_bones.new("root")
    root.head, root.tail = (0, 0, -0.27), (0, -0.3, -0.27)
    spine = rig_data.edit_bones.new("spine")
    spine.head, spine.tail = (0, 0, -0.27), (0, 0.85, -0.25)
    spine.parent = root
    tail = rig_data.edit_bones.new("tail")
    tail.head, tail.tail = (0, 0.85, -0.25), (0, 1.6, -0.22)
    tail.parent = spine
    # The lower jaw hinges under the snout, behind the eyes (the code opens it for the lunge).
    jaw = rig_data.edit_bones.new("jaw")
    jaw.head, jaw.tail = (0, -0.78, -0.4), (0, -1.2, -0.42)
    jaw.parent = spine
    for b in (root, spine, tail, jaw):
        b.roll = 0
    bpy.ops.object.mode_set(mode="OBJECT")

    back, belly = m["shark"], m["belly"]
    body = tube("shark_body", [
        (-1.12, 0.17, 0.12, -0.23), (-0.75, 0.25, 0.21, -0.25), (-0.3, 0.28, 0.26, -0.265),
        (0.0, 0.28, 0.27, -0.27), (0.45, 0.23, 0.22, -0.26), (0.9, 0.14, 0.14, -0.25),
    ], back, belly, nose=(0.0, -1.32, -0.27))
    tail_body = tube("shark_tailstock", [
        (0.82, 0.15, 0.15, -0.25), (1.2, 0.08, 0.09, -0.23), (1.42, 0.045, 0.06, -0.22),
    ], back, belly)
    bx = bend(1.45)
    caudal = hull("shark_caudal", [(bx - 0.02, 1.36, -0.16), (bx + 0.02, 1.36, -0.16), (bx - 0.02, 1.36, -0.28),
                                   (bx + 0.02, 1.36, -0.28), (bx, 1.9, -0.02), (bx, 1.62, -0.19),
                                   (bx, 1.74, -0.5)], back)
    # Dorsal fin as the code's stand-in had it: 0.95 m up, raked back, root at the origin.
    dorsal = hull("shark_dorsal", [(-0.07, -0.55, -0.03), (0.07, -0.55, -0.03), (-0.07, 0.5, -0.03),
                                   (0.07, 0.5, -0.03), (-0.01, 0.45, 0.95), (0.01, 0.45, 0.95),
                                   (0.0, -0.25, 0.25)], back)
    parts_spine = [body, dorsal]
    for x in (-1, 1):
        bxp = bend(-0.45)
        parts_spine.append(hull(f"shark_pectoral{x:+d}", [
            (bxp + x * 0.2, -0.6, -0.4), (bxp + x * 0.22, -0.25, -0.42), (bxp + x * 0.2, -0.45, -0.37),
            (bxp + x * 0.75, -0.05, -0.62), (bxp + x * 0.7, 0.05, -0.63)], back))
        be = bend(-1.0)
        parts_spine.append(hull(f"shark_eye{x:+d}", [
            (be + x * 0.19, -1.0, -0.2), (be + x * 0.19, -0.94, -0.2), (be + x * 0.19, -0.97, -0.24),
            (be + x * 0.17, -0.97, -0.21)], m["eye"]))
    b2 = bend(0.95)
    second = hull("shark_dorsal2", [(b2, 0.9, -0.12), (b2, 1.1, -0.13), (b2, 1.07, 0.0), (b2 + 0.02, 1.0, -0.12),
                                   (b2 - 0.02, 1.0, -0.12)], back)
    # The mouth: a dark gullet and the upper teeth under the snout (on the spine), the lower
    # jaw with its teeth on `jaw`. Closed, the jaw tucks up under the belly line.
    bj = bend(-1.0)
    parts_spine.append(hull("shark_gullet", [
        (bj - 0.15, -0.8, -0.36), (bj + 0.15, -0.8, -0.36), (bj - 0.08, -1.18, -0.33), (bj + 0.08, -1.18, -0.33),
        (bj - 0.12, -0.84, -0.3), (bj + 0.12, -0.84, -0.3)], m["mouth"]))
    upper = []
    for i in range(5):
        y = -0.86 - i * 0.075
        w = 0.13 - i * 0.012
        for x in (-1, 1):
            upper.append((bj + x * w, y, -0.37))
        upper.append((bj, y - 0.035, -0.43))
    parts_spine.append(hull("shark_teeth_upper", upper, m["tooth"]))
    lower_jaw = hull("shark_jaw", [
        (bj - 0.15, -0.76, -0.38), (bj + 0.15, -0.76, -0.38), (bj - 0.13, -0.78, -0.47), (bj + 0.13, -0.78, -0.47),
        (bj - 0.07, -1.18, -0.4), (bj + 0.07, -1.18, -0.4), (bj, -1.2, -0.44)], belly)
    lower_teeth = hull("shark_teeth_lower", [
        (bj - 0.12, -0.84, -0.37), (bj + 0.12, -0.84, -0.37), (bj - 0.06, -1.15, -0.37), (bj + 0.06, -1.15, -0.37),
        (bj, -1.0, -0.33), (bj - 0.09, -0.92, -0.33), (bj + 0.09, -0.92, -0.33)], m["tooth"])
    for p in parts_spine:
        parent_to_bone(p, rig, "spine")
    for p in (lower_jaw, lower_teeth):
        parent_to_bone(p, rig, "jaw")
    parts_spine += [lower_jaw, lower_teeth]
    parts_tail = [tail_body, caudal, second]
    for p in parts_tail:
        parent_to_bone(p, rig, "tail")
    return rig, parts_spine + parts_tail


# ---------------------------------------------------------------- the buoy

def buoy(m):
    r, w = m["buoy_red"], m["white"]
    return [
        cylinder("buoy_float", 0.55, 0.6, (0, 0, 0.0), r, verts=8),
        prism("buoy_tower", [(0.3, 0.42), (0.65, 0.33), (0.95, 0.26), (1.25, 0.2)], [r, w, r], r, verts=6),
        prism("buoy_deck", [(1.25, 0.24), (1.3, 0.24)], [m["dark"]], m["dark"], verts=6),
        # The lantern, lit on top as well: the camera mostly looks down on it.
        prism("buoy_lamp", [(1.3, 0.1), (1.5, 0.08)], [m["lamp_glow"]], m["lamp_glow"], verts=6),
    ]


MODELS = {"boat_skiff": boat_skiff, "boat_cruiser": boat_cruiser, "buoy": buoy}


def build(out_dir: Path, thumbs: bool = False):
    reset_scene()
    m = mats()
    objects = []
    x = 0.0
    for name, make in MODELS.items():
        parts = make(m)
        root = group(name, parts, location=(x, 0, 0))
        objects += [root, *parts]
        x += 12.0
    rig, parts = shark(m)
    rig.location = (x, 0, 0)
    objects += [rig, *parts]
    export_glb(out_dir / "island.glb", objects)
