"""Northridge, the forest: forest.glb (docs/BLENDER_TODO.md §17).

One root per model, laid out on a grid (the game re-centres each root). Origin
on the ground at the middle of the footprint (a tree: the foot of its trunk);
front is Blender -Y (game +Z). Flat colours, no textures, no faces nobody sees
(bottoms, the underside of a crown).

Trees go in the game's `forest` family, which sways them and finds the leaves
by colour: every crown colour here is green-dominant (G > R x 1.1) and every
trunk, rock and wood colour is not. Heights are game scale (about a third of
real trees): the camera looks straight down from 20-58 m.

Materials with a meaning for the game:
  window_glow / lamp_glow   lit at night (already mapped)
  fire_glow                 flickers (campfires, the wigwam burner)
  eye_glow                  animals' eyes, shine in headlights
  paint                     takes the instance's tint
  hazard                    catches the light
"""
import math
import random
from pathlib import Path

import bmesh
import bpy

from lib.common import _mesh_object, export_glb, group, material, reset_scene


def mats():
    return {
        # Douglas fir / spruce: dark blue-green, a lighter top.
        "fir": material("fir_crown", (38, 92, 70), 0.9),
        "fir_light": material("fir_crown_light", (72, 134, 92), 0.9),
        "fir_dark": material("fir_crown_dark", (22, 60, 50), 0.9),
        "spruce": material("spruce_crown", (40, 88, 80), 0.9),
        "spruce_light": material("spruce_crown_light", (80, 136, 112), 0.9),
        # Ponderosa: a warmer, yellower green in clumps.
        "pine": material("pine_crown", (58, 102, 52), 0.9),
        "pine_light": material("pine_crown_light", (92, 134, 64), 0.9),
        "bark": material("bark", (82, 58, 44), 0.95),
        "bark_pine": material("bark_pine", (158, 92, 54), 0.95),
        # Cedar and aspen: yellower greens (still G > R x 1.1); bark and the snag are not green.
        "cedar": material("cedar_crown", (92, 128, 52), 0.9),
        "cedar_light": material("cedar_crown_light", (128, 160, 68), 0.9),
        "cedar_dark": material("cedar_crown_dark", (62, 96, 44), 0.9),
        "bark_cedar": material("bark_cedar", (132, 70, 48), 0.95),
        "aspen": material("aspen_crown", (118, 158, 66), 0.85),
        "aspen_light": material("aspen_crown_light", (150, 184, 82), 0.85),
        "aspen_bark": material("aspen_bark", (226, 224, 214), 0.8),
        "aspen_mark": material("aspen_mark", (34, 32, 30), 0.9),
        "snag_grey": material("snag_grey", (170, 166, 158), 0.95),
        # Undergrowth (the street family: no sway, so colour is free).
        "fern": material("fern", (78, 156, 62), 0.8),
        "fern_light": material("fern_light", (118, 184, 76), 0.8),
        "salal": material("salal", (36, 88, 46), 0.4),
        "salal_light": material("salal_light", (58, 114, 60), 0.4),
        "grass": material("grass_tuft", (96, 132, 62), 0.9),
        "straw": material("grass_straw", (206, 192, 136), 0.9),
        "lupine": material("lupine", (122, 86, 196), 0.7),
        "paintbrush": material("paintbrush", (218, 62, 44), 0.7),
        # Logs, stumps and rocks.
        "moss": material("moss", (98, 120, 50), 0.95),
        "wood_end": material("wood_end", (218, 188, 142), 0.9),
        "wood_ring": material("wood_ring", (176, 134, 90), 0.9),
        "root_wad": material("root_wad", (70, 56, 44), 0.95),
        "granite": material("granite", (122, 122, 118), 0.9),
        "granite_light": material("granite_light", (168, 168, 160), 0.9),
        "lichen": material("lichen", (192, 198, 150), 0.95),
        # Wildlife: the coat takes the instance's tint; the rest is fixed.
        "paint": material("paint", (255, 255, 255), 0.85),
        "animal_dark": material("animal_dark", (24, 21, 19), 0.6),
        "eye_glow": material("eye_glow", (30, 34, 26), 0.2),
        "deer_white": material("deer_white", (236, 230, 216), 0.85),
        "antler": material("antler", (198, 178, 140), 0.8),
        # The junkyard: faded paint, rust, galvanised steel.
        "rust": material("rust", (140, 74, 40), 0.95),
        "rust_dark": material("rust_dark", (90, 52, 34), 0.95),
        "faded_blue": material("faded_blue", (104, 128, 148), 0.8),
        "faded_red": material("faded_red", (156, 84, 72), 0.8),
        "faded_green": material("faded_green", (112, 132, 100), 0.8),
        "faded_cream": material("faded_cream", (196, 186, 156), 0.8),
        "window_dark": material("window_dark", (36, 40, 46), 0.3),
        "tyre_dark": material("tyre_dark", (30, 30, 32), 0.9),
        "crusher_yellow": material("crusher_yellow", (230, 180, 40), 0.6),
        "hazard": material("hazard", (240, 196, 40), 0.4),
        "steel": material("steel", (118, 122, 126), 0.5),
        "steel_light": material("steel_light", (180, 184, 188), 0.4),
        "chainlink": material("chainlink", (130, 134, 136), 0.7),
        "sign_wood": material("sign_wood", (142, 102, 66), 0.9),
        "sign_letter": material("sign_letter", (238, 232, 214), 0.7),
        # Kerbside.
        "post_white": material("post_white", (232, 232, 228), 0.6),
        "weathered": material("weathered_wood", (148, 142, 130), 0.95),
        "flag_red": material("flag_red", (214, 44, 36), 0.6),
        "sign_yellow": material("sign_yellow", (246, 204, 40), 0.5),
        "sign_black": material("sign_black", (20, 20, 20), 0.6),
        "bin_brown": material("bin_brown", (96, 72, 52), 0.6),
        "tin_rust": material("tin_rust", (128, 80, 52), 0.7),
        "carved_wood": material("carved_wood", (172, 122, 78), 0.9),
        "fire_glow": material("fire_glow", (255, 140, 40), 0.5),
        "scree": material("scree", (140, 136, 128), 0.95),
        # Town, mill and farm.
        "stripe_gas": material("stripe_gas", (40, 132, 72), 0.4),
        "canopy_white": material("canopy_white", (236, 236, 230), 0.6),
        "lamp_glow": material("lamp_glow", (255, 236, 180), 0.3),
        "pump_red": material("pump_red", (196, 44, 40), 0.5),
        "screen": material("screen", (89, 198, 255), 0.2),
        "tin_dark": material("tin_dark", (54, 78, 66), 0.6),
        "tank_steel": material("tank_steel", (168, 174, 178), 0.4),
        "fieldstone": material("fieldstone", (128, 118, 104), 0.95),
        "booth_roof": material("booth_roof", (134, 82, 52), 0.7),
        "mesh_cap": material("mesh_cap", (70, 66, 62), 0.8),
        "lumber": material("lumber", (226, 200, 140), 0.85),
        "barn_red": material("barn_red", (156, 40, 34), 0.8),
        "barn_red_dark": material("barn_red_dark", (112, 30, 28), 0.8),
        "hay": material("hay", (214, 182, 104), 0.95),
        "hay_end": material("hay_end", (190, 156, 84), 0.95),
        # More wildlife.
        "elk_mane": material("elk_mane", (74, 50, 34), 0.9),
        "elk_rump": material("elk_rump", (222, 196, 150), 0.9),
        "bear_muzzle": material("bear_muzzle", (176, 136, 96), 0.9),
        "raccoon_dark": material("raccoon_dark", (40, 38, 38), 0.9),
        "raccoon_mask": material("raccoon_mask", (26, 24, 24), 0.9),
        "owl_pale": material("owl_pale", (214, 196, 164), 0.9),
        # The owner's picks.
        "window_glow": material("window_glow", (40, 52, 66), 0.15),
        "concrete": material("concrete", (168, 166, 158), 0.9),
        "tunnel_dark": material("tunnel_dark", (28, 28, 30), 0.9),
        "lift_yellow": material("lift_yellow", (222, 176, 36), 0.5),
        "cedar_siding": material("cedar_siding", (150, 96, 62), 0.85),
        "roof_shingle": material("roof_shingle", (72, 62, 58), 0.9),
        "bigfoot_face": material("bigfoot_face", (54, 44, 38), 0.9),
    }


# ---------------------------------------------------------------- mesh building

class Mesh:
    """One mesh object built face by face, with a material per face."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.mats = []

    def _mi(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def v(self, p):
        return self.bm.verts.new(p)

    def face(self, verts, mat):
        f = self.bm.faces.new(verts)
        f.material_index = self._mi(mat)
        return f

    def done(self):
        bmesh.ops.triangulate(self.bm, faces=list(self.bm.faces))
        return _mesh_object(self.name, self.bm, self.mats)


def ring(mb, cx, cy, z, radii, spin=0.0, zs=None):
    n = len(radii)
    out = []
    for i, r in enumerate(radii):
        a = spin + 2 * math.pi * i / n
        out.append(mb.v((cx + r * math.cos(a), cy + r * math.sin(a), z if zs is None else zs[i])))
    return out


def band(mb, lo, hi, mat):
    n = len(lo)
    for i in range(n):
        j = (i + 1) % n
        mb.face((lo[i], lo[j], hi[j], hi[i]), mat)


def cap(mb, loop, apex, mat):
    n = len(loop)
    top = mb.v(apex)
    for i in range(n):
        mb.face((loop[i], loop[(i + 1) % n], top), mat)


def trunk(mb, cx, cy, z0, z1, r0, r1, mat, sides=5, spin=0.3):
    """An open tube (no bottom, no top: the crown hides it)."""
    lo = ring(mb, cx, cy, z0, [r0] * sides, spin)
    hi = ring(mb, cx, cy, z1, [r1] * sides, spin)
    band(mb, lo, hi, mat)


def tier(mb, rnd, cx, cy, z, r, h, n, cap_mat, skirt_mat, droop=0.5, ragged=0.42, spin=None):
    """
    One drooping conifer tier: a ragged star rim at height z (tips long and short in turn, so
    from above it reads as a star, not a disc), a shoulder ring higher in, and a point at z + h.
    3n tris, no underside.
    """
    spin = rnd.uniform(0, 2 * math.pi) if spin is None else spin
    rim_r = [r * (1.0 if i % 2 == 0 else 1.0 - ragged) * rnd.uniform(0.9, 1.05) for i in range(n)]
    rim_z = [z - (0.0 if i % 2 == 0 else -0.12 * h) + rnd.uniform(-0.05, 0.05) * h for i in range(n)]
    rim = ring(mb, cx, cy, 0, rim_r, spin, rim_z)
    shoulder = ring(mb, cx, cy, z + droop * h, [r * 0.45] * n, spin)
    band(mb, rim, shoulder, skirt_mat)
    cap(mb, shoulder, (cx + rnd.uniform(-0.05, 0.05) * r, cy + rnd.uniform(-0.05, 0.05) * r, z + h), cap_mat)


def cone(mb, rnd, cx, cy, z, r, h, n, mat, ragged=0.0):
    rim_r = [r * (1.0 if i % 2 == 0 else 1.0 - ragged) for i in range(n)]
    cap(mb, ring(mb, cx, cy, z, rim_r, rnd.uniform(0, 2 * math.pi)), (cx, cy, z + h), mat)


def tuft(mb, rnd, cx, cy, cz, rx, rz, mat, n=7):
    """
    A ponderosa needle clump: a lumpy dome (an n-gon skirt hanging under a raised centre),
    open below. 3n tris.
    """
    spin = rnd.uniform(0, 2 * math.pi)
    rim = ring(mb, cx, cy, 0, [rx * rnd.uniform(0.8, 1.05) for _ in range(n)], spin,
               [cz - rz * rnd.uniform(0.45, 0.7) for _ in range(n)])
    mid = ring(mb, cx, cy, 0, [rx * rnd.uniform(0.55, 0.7) for _ in range(n)], spin + math.pi / n,
               [cz + rz * rnd.uniform(0.25, 0.45) for _ in range(n)])
    # Zigzag band between the offset rings, then a fan to the top.
    for i in range(n):
        j = (i + 1) % n
        mb.face((rim[i], rim[j], mid[i]), mat)
        mb.face((rim[j], mid[j], mid[i]), mat)
    cap(mb, mid, (cx, cy, cz + rz * 0.6), mat)


def limb(mb, x0, y0, z0, x1, y1, z1, r, mat):
    """A three-sided branch from (x0,y0,z0) to (x1,y1,z1): 6 tris."""
    from mathutils import Vector

    a, b = Vector((x0, y0, z0)), Vector((x1, y1, z1))
    d = (b - a).normalized()
    side = d.cross(Vector((0, 0, 1)))
    if side.length < 1e-4:
        side = Vector((1, 0, 0))
    side.normalize()
    up = side.cross(d)
    lo, hi = [], []
    for k in range(3):
        ang = 2 * math.pi * k / 3
        off = side * math.cos(ang) + up * math.sin(ang)
        lo.append(mb.v(a + off * r))
        hi.append(mb.v(b + off * r * 0.5))
    band(mb, lo, hi, mat)


# ---------------------------------------------------------------- 17.1 trees

def fir_crown(mb, rnd, cx, cy, height, width, m, tiers=4, n=10, trunk_to=1.5, trunk_mat=None, trunk_sides=5):
    """
    A Douglas fir on its trunk foot at (cx, cy): `tiers` drooping tiers from trunk_to up to height,
    the lowest `width` across, the top two in the lighter green.
    """
    trunk(mb, cx, cy, 0.0, trunk_to + 0.6, 0.06 * width, 0.045 * width, trunk_mat or m["bark"], sides=trunk_sides)
    span = height - trunk_to
    # Tier rims from the bottom: each tier's rim a little under the last one's top, overlapping.
    step = span / (tiers + 0.6)
    for t in range(tiers):
        z = trunk_to + t * step
        top = t == tiers - 1
        h = height - z if top else step * 1.75
        r = width / 2 * (1.0 - 0.78 * t / tiers)
        light = t >= tiers - 2
        tier(mb, rnd, cx, cy, z, r, h, n, m["fir_light"] if light else m["fir"],
             m["fir"] if light else m["fir_dark"], droop=0.4 if not top else 0.3)


def fir(m):
    rnd = random.Random(1701)
    mb = Mesh("fir_mesh")
    fir_crown(mb, rnd, 0, 0, 9.5, 4.5, m)
    return [mb.done()]


def spruce(m):
    # Narrow spire: five short tiers, only a little drooping.
    rnd = random.Random(1702)
    mb = Mesh("spruce_mesh")
    trunk(mb, 0, 0, 0.0, 1.4, 0.13, 0.1, m["bark"], sides=4)
    tiers, z0, height, n = 5, 0.9, 8.0, 6
    step = (height - z0) / (tiers + 0.5)
    for t in range(tiers):
        z = z0 + t * step
        top = t == tiers - 1
        h = height - z if top else step * 1.7
        r = 1.4 * (1.0 - 0.8 * t / tiers)
        light = t >= tiers - 2
        tier(mb, rnd, 0, 0, z, r, h, n, m["spruce_light"] if light else m["spruce"], m["spruce"],
             droop=0.35, ragged=0.25)
    return [mb.done()]


def pine(m):
    # Ponderosa: a tall orange-brown trunk bare to 4 m, three limbs, clumpy tufts at their ends and
    # round the top.
    rnd = random.Random(1703)
    mb = Mesh("pine_mesh")
    trunk(mb, 0, 0, 0.0, 8.6, 0.28, 0.12, m["bark_pine"], sides=6)
    for x, y, z in ((1.7, 0.6, 5.6), (-1.4, 1.2, 6.4), (0.3, -1.7, 7.0)):
        limb(mb, 0, 0, z - 0.9, x * 0.85, y * 0.85, z - 0.1, 0.09, m["bark_pine"])
    tufts = [
        (1.7, 0.6, 5.6, 1.25, 1.0, "pine"),
        (-1.4, 1.2, 6.4, 1.2, 1.0, "pine"),
        (0.3, -1.7, 7.0, 1.15, 0.95, "pine"),
        (0.0, 0.1, 8.0, 1.5, 1.2, "pine_light"),
        (0.6, 0.4, 9.0, 1.0, 1.0, "pine_light"),
        (-0.8, -0.6, 7.6, 1.0, 0.9, "pine"),
    ]
    for x, y, z, rx, rz, k in tufts:
        tuft(mb, rnd, x, y, z, rx, rz, m[k], n=6)
    return [mb.done()]


def fir_young(m):
    rnd = random.Random(1704)
    mb = Mesh("fir_young_mesh")
    trunk(mb, 0, 0, 0.0, 0.7, 0.07, 0.05, m["bark"], sides=4)
    tier(mb, rnd, 0, 0, 0.35, 1.0, 1.9, 6, m["fir"], m["fir_dark"], droop=0.4)
    tier(mb, rnd, 0, 0, 1.6, 0.65, 1.9, 6, m["fir_light"], m["fir"], droop=0.35)
    return [mb.done()]


# Six firs of the stand: (x, y, height, width). Crowns overlap into one ragged mass ~13 m across.
STAND = [(0.0, 0.0, 10.0, 6.4), (3.6, 1.8, 8.0, 5.4), (-3.4, 2.4, 7.2, 5.2),
         (-2.6, -3.0, 9.0, 6.0), (2.8, -3.2, 6.2, 4.7), (4.8, -0.4, 6.8, 4.4)]


def fir_stand(m):
    rnd = random.Random(1705)
    mb = Mesh("fir_stand_mesh")
    for x, y, h, w in STAND:
        fir_crown(mb, rnd, x, y, h, w, m, tiers=3, n=8, trunk_to=1.2, trunk_sides=3)
    return [mb.done()]


def fir_far(m):
    # One 8-sided double cone (a skirt and a spire over it) in the crown's colours, a trunk stub.
    rnd = random.Random(1706)
    mb = Mesh("fir_far_mesh")
    trunk(mb, 0, 0, 0.0, 2.0, 0.24, 0.2, m["bark"], sides=3)
    cone(mb, rnd, 0, 0, 1.5, 2.25, 5.0, 8, m["fir"], ragged=0.35)
    cone(mb, rnd, 0, 0, 4.6, 1.5, 4.9, 8, m["fir_light"], ragged=0.2)
    return [mb.done()]


def pine_far(m):
    # The ponderosa's crown as an 8-sided spindle up top on its bare trunk.
    rnd = random.Random(1707)
    mb = Mesh("pine_far_mesh")
    trunk(mb, 0, 0, 0.0, 6.0, 0.26, 0.16, m["bark_pine"], sides=3)
    mid = ring(mb, 0, 0, 7.2, [2.4 * (1.0 if i % 2 == 0 else 0.7) for i in range(8)], 0.2)
    cap(mb, mid, (0, 0, 10.0), m["pine_light"])
    under = mb.v((0, 0, 5.4))
    for i in range(8):
        mb.face((mid[(i + 1) % 8], mid[i], under), m["pine"])
    return [mb.done()]


def stand_far(m):
    # fir_stand's crowns as six low cones, two tones each (a skirt and a tip).
    rnd = random.Random(1708)
    mb = Mesh("stand_far_mesh")
    for x, y, h, w in STAND:
        cone(mb, rnd, x, y, 1.2, w / 2, (h - 1.2) * 0.55, 8, m["fir"], ragged=0.35)
        cone(mb, rnd, x, y, 1.2 + (h - 1.2) * 0.45, w / 2 * 0.6, (h - 1.2) * 0.55, 8, m["fir_light"])
    return [mb.done()]


# ---------------------------------------------------------------- 17.1 the other trees

def conifer(mb, rnd, cx, cy, height, width, mats3, tiers, n, trunk_to, trunk_mat, trunk_sides=4,
            droop=0.4, ragged=0.42, top=None):
    """
    A tiered conifer at (cx, cy): mats3 = (top cap, cap, skirt). `top` cuts the crown short of
    `height` (a broken top): the last tier ends there.
    """
    light, mid, dark = mats3
    trunk(mb, cx, cy, 0.0, trunk_to + 0.6, 0.06 * width, 0.045 * width, trunk_mat, sides=trunk_sides)
    crown_top = top or height
    step = (height - trunk_to) / (tiers + 0.6)
    for t in range(tiers):
        z = trunk_to + t * step
        last = t == tiers - 1
        h = (crown_top - z) if last else step * 1.75
        r = width / 2 * (1.0 - 0.78 * t / tiers)
        tier(mb, rnd, cx, cy, z, r, h, n, light if t >= tiers - 2 else mid, mid if t >= tiers - 2 else dark,
             droop=droop if not last else 0.3, ragged=ragged)


def cedar(m):
    # Western red cedar: a flared red-brown trunk, drooping yellow-green sprays in five tiers.
    rnd = random.Random(1711)
    mb = Mesh("cedar_mesh")
    loops = [ring(mb, 0, 0, 0.0, [0.55 if i % 2 == 0 else 0.42 for i in range(6)], 0.2),
             ring(mb, 0, 0, 0.6, [0.3] * 6, 0.2), ring(mb, 0, 0, 1.8, [0.24] * 6, 0.2)]
    band(mb, loops[0], loops[1], m["bark_cedar"])
    band(mb, loops[1], loops[2], m["bark_cedar"])
    step = (9.0 - 1.2) / 5.6
    for t in range(5):
        z = 1.2 + t * step
        last = t == 4
        h = (9.0 - z) if last else step * 1.7
        r = 2.5 * (1.0 - 0.75 * t / 5)
        tier(mb, rnd, 0, 0, z, r, h, 10, m["cedar_light"] if t >= 3 else m["cedar"],
             m["cedar"] if t >= 3 else m["cedar_dark"], droop=0.22 if not last else 0.3, ragged=0.35)
    return [mb.done()]


def fir_tall(m):
    # Old growth, 12 m, its top broken off: the crown stops at ~10.6 m under a bare grey spike.
    rnd = random.Random(1712)
    mb = Mesh("fir_tall_mesh")
    conifer(mb, rnd, 0, 0, 12.0, 5.5, (m["fir_light"], m["fir"], m["fir_dark"]), 5, 10, 2.4, m["bark"],
            trunk_sides=5, top=10.6)
    limb(mb, 0, 0, 9.8, 0.15, -0.1, 12.0, 0.12, m["snag_grey"])
    return [mb.done()]


def aspen(m):
    # White trunk with black marks, a round yellow-green crown in three clumps.
    rnd = random.Random(1713)
    mb = Mesh("aspen_mesh")
    lo = ring(mb, 0, 0, 0.0, [0.16] * 6, 0.0)
    hi = ring(mb, 0, 0, 4.4, [0.09] * 6, 0.0)
    band(mb, lo, hi, m["aspen_bark"])
    for z, a in ((1.0, 0.0), (1.9, 2.1), (2.8, 4.2)):  # the black marks, on alternating sides
        r = 0.15 - 0.014 * z
        x0, y0 = (r + 0.01) * math.cos(a), (r + 0.01) * math.sin(a)
        tx, ty = -math.sin(a) * 0.07, math.cos(a) * 0.07
        quad(mb, (x0 - tx, y0 - ty, z), (x0 + tx, y0 + ty, z), (x0 + tx, y0 + ty, z + 0.12),
             (x0 - tx, y0 - ty, z + 0.12), m["aspen_mark"])
    for x, y, z, rx, rz, k in ((0.0, 0.0, 5.0, 1.7, 1.6, "aspen"), (0.7, -0.4, 6.0, 1.1, 1.0, "aspen_light"),
                               (-0.6, 0.5, 5.8, 1.1, 1.0, "aspen_light")):
        tuft(mb, rnd, x, y, z, rx, rz, m[k], n=8)
    return [mb.done()]


def snag(m):
    # A dead standing tree, silver-grey: no crown, a jagged broken top, a few broken stubs.
    rnd = random.Random(1714)
    mb = Mesh("snag_mesh")
    lo = ring(mb, 0, 0, 0.0, [0.3] * 5, 0.3)
    hi = ring(mb, 0, 0, 7.2, [0.12] * 5, 0.3, [7.2 + (0.7 if i == 0 else rnd.uniform(-0.2, 0.3)) for i in range(5)])
    band(mb, lo, hi, m["snag_grey"])
    cap(mb, hi, (0.03, 0.0, 7.5), m["snag_grey"])
    for z, a, L in ((2.6, 0.4, 0.6), (3.8, 2.6, 0.5), (5.0, 4.6, 0.45), (6.1, 1.4, 0.35)):
        r = 0.3 - 0.025 * z
        limb(mb, r * 0.5 * math.cos(a), r * 0.5 * math.sin(a), z, (r + L) * math.cos(a), (r + L) * math.sin(a),
             z - 0.15, 0.05, m["snag_grey"])
    return [mb.done()]


def pine_lite(mb, rnd, cx, cy, h, m):
    """A cheaper ponderosa for the stands: a bare trunk and three tufts round its top."""
    trunk(mb, cx, cy, 0.0, h - 1.4, 0.22 * h / 10, 0.1, m["bark_pine"], sides=4)
    for dx, dy, dz, rx, k in ((0.7, 0.3, -1.6, 1.1, "pine"), (-0.6, -0.5, -1.1, 1.0, "pine"),
                              (0.0, 0.0, -0.3, 1.2, "pine_light")):
        tuft(mb, rnd, cx + dx * h / 10 * 1.5, cy + dy * h / 10 * 1.5, h + dz * h / 10 - 0.6, rx * h / 10 * 1.5,
             0.9 * h / 10, m[k], n=6)


def pine_stand(m):
    # Four pines of mixed heights and three saplings, 14 m across, crowns touching.
    rnd = random.Random(1715)
    mb = Mesh("pine_stand_mesh")
    for x, y, h in ((0.0, 0.0, 10.0), (4.2, 1.6, 8.4), (-4.0, 1.2, 7.4), (-1.0, -3.6, 9.0)):
        pine_lite(mb, rnd, x, y, h, m)
    for x, y in ((3.0, -3.2), (-5.6, -2.0), (1.6, 4.0)):
        trunk(mb, x, y, 0.0, 0.5, 0.06, 0.04, m["bark"], sides=3)
        tier(mb, rnd, x, y, 0.3, 0.9, 2.2, 6, m["fir_light"], m["fir"], droop=0.4)
    return [mb.done()]


def spruce_stand(m):
    # Five spires of 6-8 m on a 10 m footprint.
    rnd = random.Random(1716)
    mb = Mesh("spruce_stand_mesh")
    for x, y, h in ((0.0, 0.0, 8.0), (2.8, 1.6, 6.6), (-2.7, 1.4, 7.2), (1.4, -2.8, 6.0), (-2.0, -2.6, 7.6)):
        trunk(mb, x, y, 0.0, 1.0, 0.11, 0.08, m["bark"], sides=3)
        step = (h - 0.8) / 3.5
        for t in range(3):
            z = 0.8 + t * step
            last = t == 2
            tier(mb, rnd, x, y, z, 1.45 * (1.0 - 0.3 * t), (h - z) if last else step * 1.7, 6,
                 m["spruce_light"] if t == 2 else m["spruce"], m["spruce"], droop=0.35, ragged=0.25)
    return [mb.done()]


# ---------------------------------------------------------------- 17.2 undergrowth, logs, stumps

def fern(m):
    # Seven fronds radiating from a low crown, arching out and down: a bright star from above.
    # Each frond is a folded blade (2 tris) with its rib raised; four short light ones over them.
    rnd = random.Random(1721)
    mb = Mesh("fern_mesh")
    for layer, (count, length, rise, w, mat) in enumerate(((7, 0.62, 0.5, 0.13, "fern"),
                                                           (3, 0.42, 0.6, 0.11, "fern_light"))):
        spin = rnd.uniform(0, 2 * math.pi)
        for i in range(count):
            a = spin + 2 * math.pi * i / count + rnd.uniform(-0.15, 0.15)
            ca, sa = math.cos(a), math.sin(a)
            L = length * rnd.uniform(0.85, 1.05)
            base = mb.v((0.04 * ca, 0.04 * sa, 0.08))
            mid = 0.5 * L
            rib = mb.v((mid * ca, mid * sa, rise))
            left = mb.v((mid * ca - w * sa, mid * sa + w * ca, rise - 0.12))
            right = mb.v((mid * ca + w * sa, mid * sa - w * ca, rise - 0.12))
            tip = mb.v((L * ca, L * sa, rise * 0.35))
            mb.face((base, right, rib), m[mat])
            mb.face((base, rib, left), m[mat])
            mb.face((rib, right, tip), m[mat])
            mb.face((rib, tip, left), m[mat])
    return [mb.done()]


def salal(m):
    # A low glossy mound: two overlapping lumpy domes, open below.
    rnd = random.Random(1722)
    mb = Mesh("salal_mesh")
    tuft(mb, rnd, -0.15, 0.1, 0.6, 0.65, 0.55, m["salal"], n=7)
    tuft(mb, rnd, 0.3, -0.2, 0.55, 0.5, 0.45, m["salal_light"], n=7)
    return [mb.done()]


def tall_grass(m):
    # A green tuft with pale seed-headed blades leaning out of it.
    rnd = random.Random(1723)
    mb = Mesh("tall_grass_mesh")
    cone(mb, rnd, 0, 0, 0.0, 0.32, 0.35, 6, m["grass"])
    for i in range(9):
        a = 2 * math.pi * i / 9 + rnd.uniform(-0.2, 0.2)
        ca, sa = math.cos(a), math.sin(a)
        r = rnd.uniform(0.35, 0.5)
        h = rnd.uniform(0.65, 0.82)
        base = mb.v((0.05 * ca, 0.05 * sa, 0.1))
        tip = mb.v((r * ca, r * sa, h))
        # A blade folded along its length: two thin tris facing up and out.
        l = mb.v((0.5 * r * ca - 0.05 * sa, 0.5 * r * sa + 0.05 * ca, 0.55 * h))
        rr = mb.v((0.5 * r * ca + 0.05 * sa, 0.5 * r * sa - 0.05 * ca, 0.55 * h))
        mb.face((base, rr, tip), m["straw"])
        mb.face((base, tip, l), m["straw"])
    return [mb.done()]


def wildflowers(m):
    # Lupine spikes (purple) and paintbrush heads (red) over a low green tuft, 2 m across.
    rnd = random.Random(1724)
    mb = Mesh("wildflowers_mesh")
    tuft(mb, rnd, 0, 0, 0.18, 0.95, 0.2, m["grass"], n=5)
    for x, y in ((0.4, 0.2), (-0.35, 0.45), (-0.5, -0.3), (0.15, -0.55), (0.65, -0.25)):
        h = rnd.uniform(0.48, 0.56)
        cap(mb, ring(mb, x, y, 0.18, [0.14] * 3, rnd.uniform(0, 3)), (x, y, h), m["lupine"])
    for x, y in ((-0.05, 0.05), (0.3, 0.6), (-0.7, 0.15)):
        cap(mb, ring(mb, x, y, 0.24, [0.15] * 3, rnd.uniform(0, 3)), (x, y, 0.46), m["paintbrush"])
    return [mb.done()]


def log_tube(mb, rnd, y0, y1, r0, r1, m, sides=6, moss_top=True, cut_ends=(True, True), sink=0.08):
    """
    A log lying along Blender Y (game Z) on the ground: an open tube with its bottom side left
    out, the top side in moss if asked, the ends as pale discs with a darker ring.
    """
    def loop(y, r):
        out = []
        for i in range(sides):
            a = -math.pi / 2 + 2 * math.pi * (i + 0.5) / sides
            out.append(mb.v((r * math.cos(a), y, r - sink + r * math.sin(a))))
        return out

    lo, hi = loop(y0, r0), loop(y1, r1)
    for i in range(sides):
        j = (i + 1) % sides
        mid_a = -math.pi / 2 + 2 * math.pi * (i + 1) / sides
        if math.sin(mid_a) < -0.95:  # the side on the ground
            continue
        mat = m["moss"] if moss_top and math.sin(mid_a) > 0.95 else m["bark"]
        mb.face((lo[j], lo[i], hi[i], hi[j]), mat)
    for end, (ring_loop, y, r, flip) in enumerate(((lo, y0, r0, True), (hi, y1, r1, False))):
        if not cut_ends[end]:
            continue
        inner = [mb.v((0.7 * (v.co.x), y, (r - sink) + 0.7 * (v.co.z - (r - sink)))) for v in ring_loop]
        for i in range(sides):
            j = (i + 1) % sides
            quad = (ring_loop[i], ring_loop[j], inner[j], inner[i])
            mb.face(quad if flip else quad[::-1], m["wood_ring"])
        mb.face(inner[::-1] if not flip else inner, m["wood_end"])


def log_fallen(m):
    # 8 m along Z, mossy top, a root wad standing up at the -Z end (Blender +Y), a broken branch.
    rnd = random.Random(1725)
    mb = Mesh("log_fallen_mesh")
    log_tube(mb, rnd, -4.0, 3.4, 0.3, 0.36, m, cut_ends=(True, False))
    # The root wad: a ragged disc of earth and roots, 2 m across, both faces shown.
    n = 8
    rim = []
    for i in range(n):
        a = 2 * math.pi * i / n
        r = (1.0 if i % 2 == 0 else 0.72) * rnd.uniform(0.85, 1.05)
        rim.append(mb.v((r * math.cos(a), 3.55 + rnd.uniform(-0.1, 0.1), 0.75 + 0.85 * r * math.sin(a))))
    front, back = mb.v((0, 3.25, 0.7)), mb.v((0, 3.9, 0.75))
    for i in range(n):
        j = (i + 1) % n
        mb.face((rim[j], rim[i], front), m["root_wad"])
        mb.face((rim[i], rim[j], back), m["root_wad"])
    limb(mb, 0.25, -1.0, 0.5, 1.1, -1.6, 0.95, 0.07, m["bark"])
    return [mb.done()]


def log_short(m):
    rnd = random.Random(1726)
    mb = Mesh("log_short_mesh")
    log_tube(mb, rnd, -2.0, 2.0, 0.25, 0.25, m, moss_top=False, sink=0.02)
    return [mb.done()]


def stump(m):
    # A flared broken stump, its top jagged: tips up and down around a splintered pale middle.
    rnd = random.Random(1727)
    mb = Mesh("stump_mesh")
    sides = 7
    loops = [ring(mb, 0, 0, 0.0, [0.45 * rnd.uniform(0.9, 1.05) for _ in range(sides)], 0.4),
             ring(mb, 0, 0, 0.15, [0.33] * sides, 0.4)]
    top = ring(mb, 0, 0, 0, [0.3] * sides, 0.4,
               [0.6 if i % 2 == 0 else 0.42 + rnd.uniform(-0.04, 0.04) for i in range(sides)])
    band(mb, loops[0], loops[1], m["bark"])
    band(mb, loops[1], top, m["bark"])
    cap(mb, top, (0.03, -0.02, 0.38), m["wood_ring"])
    return [mb.done()]


def stump_cut(m):
    # Saw-cut flat at 0.5 m: a pale top with a darker ring, a slightly flared side.
    rnd = random.Random(1728)
    mb = Mesh("stump_cut_mesh")
    sides = 6
    foot = ring(mb, 0, 0, 0.0, [0.5] * sides, 0.3)
    rim = ring(mb, 0, 0, 0.5, [0.4] * sides, 0.3)
    band(mb, foot, rim, m["bark"])
    inner = ring(mb, 0, 0, 0.5, [0.3] * sides, 0.3)
    band(mb, rim, inner, m["wood_end"])
    mb.face(inner, m["wood_ring"])
    return [mb.done()]


# ---------------------------------------------------------------- 17.3 rocks

def rock(name, rnd, cx, cy, sx, sy, sz, n, m, moss=0.0, lichen=1):
    """
    A faceted boulder: the convex hull of n jittered points on a squashed dome (sunk a little into
    the ground), bottom faces dropped. Faces looking up are the lit granite (or moss on `moss` of
    the top ones), the rest the darker granite, `lichen` side faces in lichen.
    """
    bm = bmesh.new()
    for i in range(n):
        u = rnd.uniform(0, 2 * math.pi)
        v = rnd.uniform(-0.25, 1.0)
        z = sz * max(-0.08, v) * rnd.uniform(0.85, 1.1)
        k = math.sqrt(max(0.0, 1 - max(0.0, v) ** 2)) * rnd.uniform(0.75, 1.0) + (0.25 if v < 0.3 else 0.1)
        bm.verts.new((cx + sx / 2 * min(1.0, k) * math.cos(u), cy + sy / 2 * min(1.0, k) * math.sin(u), z))
    bm.verts.new((cx + rnd.uniform(-0.15, 0.15) * sx, cy + rnd.uniform(-0.15, 0.15) * sy, sz))
    bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.dissolve_limit(bm, angle_limit=0.02, verts=bm.verts, edges=bm.edges)
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bm.normal_update()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.5 or max(v.co.z for v in f.verts) < 0.01],
                     context="FACES")
    mats_list = [m["granite"], m["granite_light"], m["moss"], m["lichen"]]
    sides = []
    for f in bm.faces:
        if f.normal.z > 0.55:
            f.material_index = 2 if moss and rnd.random() < moss else 1
        else:
            f.material_index = 0
            sides.append(f)
    for f in rnd.sample(sides, min(lichen, len(sides))):
        f.material_index = 3
    obj = _mesh_object(name, bm, mats_list)
    return obj


def boulder_s(m):
    return [rock("boulder_s_mesh", random.Random(1731), 0, 0, 0.9, 0.75, 0.55, 10, m)]


def boulder_m(m):
    return [rock("boulder_m_mesh", random.Random(1732), 0, 0, 1.8, 1.5, 1.1, 22, m, moss=0.4)]


def boulder_l(m):
    return [rock("boulder_l_mesh", random.Random(1733), 0, 0, 3.5, 3.0, 2.2, 44, m, moss=0.35, lichen=3)]


def rock_cluster(m):
    rnd = random.Random(1734)
    return [rock("rock_cluster_a", rnd, -0.6, 0.3, 2.3, 2.0, 1.6, 22, m, moss=0.4, lichen=2),
            rock("rock_cluster_b", rnd, 1.05, -0.4, 1.7, 1.5, 1.1, 18, m, lichen=1),
            rock("rock_cluster_c", rnd, 0.4, 1.3, 1.2, 1.0, 0.7, 14, m, moss=0.5, lichen=1)]


def rock_slab(m):
    # A flat granite outcrop 6 x 4, 0.8 high: a ragged bottom outline and an inset, tilted top.
    rnd = random.Random(1735)
    mb = Mesh("rock_slab_mesh")
    n = 11
    base, top = [], []
    for i in range(n):
        a = 2 * math.pi * i / n + rnd.uniform(-0.12, 0.12)
        k = rnd.uniform(0.82, 1.0)
        x, y = 3.0 * k * math.cos(a), 2.0 * k * math.sin(a)
        base.append(mb.v((x, y, -0.05)))
        kt = rnd.uniform(0.72, 0.85)
        top.append(mb.v((x * kt, y * kt, 0.55 + 0.25 * (0.5 + 0.5 * math.cos(a)) + rnd.uniform(-0.06, 0.06))))
    band(mb, base, top, m["granite"])
    centre = mb.v((0.3, -0.1, 0.78))
    for i in range(n):
        j = (i + 1) % n
        mat = m["moss"] if i in (2, 3) else m["lichen"] if i == 7 else m["granite_light"]
        mb.face((top[i], top[j], centre), mat)
    return [mb.done()]


# ---------------------------------------------------------------- 17.8 wildlife (the dog's contract)
# Rigid, no rig: a standing root and a mid-stride root (diagonal leg pairs swung ~30 deg apart),
# extra poses as named. Life size, origin on the ground between the feet, nose to game +Z
# (Blender -Y). Coat in `paint` (tinted per animal); nose, eyes and hooves fixed dark; two small
# `eye_glow` faces that shine in headlights.

def add_hull(mb, pts, mat):
    """Add the convex hull of pts to mb; `mat` is a material or fn(centre, normal) -> material."""
    tmp = bmesh.new()
    for p in pts:
        tmp.verts.new(p)
    res = bmesh.ops.convex_hull(tmp, input=tmp.verts)
    drop = {e for e in res["geom_interior"] + res["geom_unused"] if isinstance(e, bmesh.types.BMVert)}
    bmesh.ops.delete(tmp, geom=list(drop), context="VERTS")
    bmesh.ops.triangulate(tmp, faces=list(tmp.faces))
    tmp.normal_update()
    for f in tmp.faces:
        vs = [mb.v(v.co.copy()) for v in f.verts]
        mb.face(vs, mat(f.calc_center_median(), f.normal) if callable(mat) else mat)
    tmp.free()


def ring_pts(c, w, h, n=6, axis="y", spin=0.0):
    """n points on an ellipse round centre c, across the axis (w along X, h along Z)."""
    from mathutils import Vector

    out = []
    for i in range(n):
        a = spin + 2 * math.pi * i / n
        out.append(Vector(c) + Vector((w * math.cos(a), 0, h * math.sin(a))))
    return out


def tube_pts(a, b, r0, r1, n=4):
    """Points round the ends of a segment a -> b (radii r0, r1): hull them for a limb."""
    from mathutils import Vector

    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    side = d.cross(Vector((0, 0, 1)))
    if side.length < 1e-4:
        side = Vector((1, 0, 0))
    side.normalize()
    up = side.cross(d)
    pts = []
    for k in range(n):
        ang = 2 * math.pi * (k + 0.5) / n
        off = side * math.cos(ang) + up * math.sin(ang)
        pts += [a + off * r0, b + off * r1]
    return pts


def quadruped(name, m, spec, pose="stand"):
    """
    One animal from a spec (all Blender coords, metres):
      torso: [(y, half_w, half_h, z)] rings nose to tail (torso_n points each, default 6);
      legs: [(x, y, hip_z, r_top, r_foot)] front pair first (leg_open: thin open limbs, no hooves);
      neck: (base, top) and head: (length, r_back, r_nose) standing; `graze_head` the head base
      when grazing; ears: (length, width, splay); tail: (base, tip, width), tail_mats to band it;
      coat_fn / neck_fn / head_fn(centre, normal) -> material key or None for the paint coat.
    Poses: stand, stride (diagonal pairs +-swing), graze (head down), hop (front legs reach
    forward, hind legs push back, the body lifted `hop_lift`), up (reared on the hind legs).
    """
    from mathutils import Matrix, Vector

    mb = Mesh(f"{name}_mesh")
    coat = m["paint"]

    def painter(key):
        fn = spec.get(key)
        if fn is None:
            return coat
        return lambda c, n: m[fn(c, n)] if fn(c, n) else coat

    # Torso: hull of its rings.
    pts = []
    tn = spec.get("torso_n", 6)
    for y, w, h, z in spec["torso"]:
        pts += ring_pts((0, y, z), w, h, n=tn, spin=math.pi / tn)
    add_hull(mb, pts, painter("coat_fn"))

    # Legs. Stride swings FL + RR forward, FR + RL back (diagonals together).
    swing = math.radians(spec.get("swing", 15))
    for i, (x, y, hip_z, r0, r1) in enumerate(spec["legs"]):
        front = i < spec.get("n_front", 2)
        if pose == "stride":
            fwd = (x < 0) == front
            th = -swing if fwd else swing
        elif pose == "hop":
            th = math.radians(-50 if front else 45)
        else:
            th = 0.0
        hip = Vector((x, y, hip_z))
        L = hip_z / math.cos(th) if pose != "hop" else hip_z * 0.95
        foot = hip + Matrix.Rotation(th, 3, "X") @ Vector((0, 0, -L))
        if spec.get("leg_open"):
            limb(mb, *hip, *(foot + Vector((0, 0, 0.01))), r0, m[spec["leg_mat"]] if spec.get("leg_mat") else coat)
            continue
        add_hull(mb, tube_pts(hip, foot + Vector((0, 0, 0.06)), r0, r1, n=3),
                 m[spec["leg_mat"]] if spec.get("leg_mat") else coat)
        add_hull(mb, [foot + Vector((dx, dy, dz)) for dx, dy, dz in
                      ((-r1 * 1.2, -r1 * 1.6, 0), (r1 * 1.2, -r1 * 1.6, 0), (0, r1 * 1.2, 0),
                       (0, -r1 * 0.2, 0.08))], m["animal_dark"])

    # Neck and head.
    nb, nt = (Vector(v) for v in spec["neck"])
    hl, hr0, hr1 = spec["head"]
    if pose == "graze":
        nt = Vector(spec["graze_head"])
        hdir = Vector((0, -0.25, -1)).normalized()
    else:
        hdir = Vector(spec.get("head_dir", (0, -1, -0.45))).normalized()
    nr0, nr1 = spec.get("neck_r", (0.09, 0.07))
    neck_paint = painter("neck_fn")
    if spec.get("white_throat"):
        neck_paint = lambda c, n: m["deer_white"] if n.z < -0.5 else coat  # noqa: E731
    if not spec.get("no_neck"):
        add_hull(mb, tube_pts(nb, nt, nr0, nr1, n=4), neck_paint)
    nose = nt + hdir * hl
    add_hull(mb, tube_pts(nt, nose, hr0, hr1, n=spec.get("head_n", 4)), painter("head_fn"))
    side = Vector((1, 0, 0))
    up = hdir.cross(side).normalized()
    if not spec.get("no_nose"):
        add_hull(mb, [nose + side * s * hr1 * 0.9 for s in (-1, 1)] + [nose + up * hr1, nose + hdir * 0.05],
                 m[spec.get("nose_mat", "animal_dark")])
    for s in (-1, 1):
        e = nt + hdir * (hl * 0.3) + side * s * (hr0 * 0.95) + up * (hr0 * 0.35)
        es = spec.get("eye_size", 1.0)
        a, b, c = (mb.v(p) for p in (e, e + hdir * 0.06 * es, e + (up * 0.045 + hdir * 0.02) * es))
        mb.face((a, b, c) if s > 0 else (a, c, b), m["eye_glow"])
    el, ew, splay = spec["ears"]
    for s in (-1, 1):
        base = nt + side * s * hr0 * 0.7 + up * hr0 * 0.6 - hdir * 0.02
        tip = base + (up * math.cos(splay) + side * s * math.sin(splay)) * el - hdir * 0.05
        add_hull(mb, [base + hdir * ew / 2, base - hdir * ew / 2, tip, base + side * s * 0.02 + up * el * 0.4],
                 coat if not spec.get("ear_mat") else m[spec["ear_mat"]])
    # Tail, in bands if asked (the raccoon's rings).
    tb, tt, tw = (Vector(spec["tail"][0]), Vector(spec["tail"][1]), spec["tail"][2])
    bands = spec.get("tail_mats")
    if bands:
        for k, key in enumerate(bands):
            a, b = tb.lerp(tt, k / len(bands)), tb.lerp(tt, (k + 1) / len(bands))
            limb(mb, *a, *b, tw * (1 - 0.3 * k / len(bands)), m[key])
    else:
        add_hull(mb, tube_pts(tb, tt, tw, tw * 0.5, n=3),
                 m[spec.get("tail_mat")] if spec.get("tail_mat") else coat)
    # Antlers: (beam points, tine (from, to) pairs, radius) or palms (moose): mirrored.
    if spec.get("antlers"):
        beam, tines, r = spec["antlers"]
        for s in (-1, 1):
            def at(p, s=s):
                return nt + side * s * p[0] - hdir * p[1] + up * p[2]

            for a, b in zip(beam, beam[1:]):
                limb(mb, *at(a), *at(b), r, m["antler"])
            for a, b in tines:
                limb(mb, *at(a), *at(b), r * 0.8, m["antler"])
    if spec.get("palms"):
        for s in (-1, 1):
            pts = [nt + side * s * p[0] - hdir * p[1] + up * p[2] for p in spec["palms"]]
            add_hull(mb, pts, m["antler"])
    if spec.get("bell"):
        b0 = nt + hdir * (hl * 0.25) - up * hr0
        add_hull(mb, [b0 + side * 0.04, b0 - side * 0.04, b0 - hdir * 0.08, b0 - up * spec["bell"]], coat)
    if pose == "hop":  # mid-hop: the whole animal off the ground
        for v in mb.bm.verts:
            v.co.z += spec.get("hop_lift", 0.0)
    if pose == "up":  # rear up: everything in front of the hind hips swings up about them
        hy, hz = spec["legs"][2][1], spec["legs"][2][2]
        R = Matrix.Rotation(math.radians(-spec.get("rear", 70)), 3, "X")
        for v in mb.bm.verts:
            if v.co.y < hy - 0.02:
                p = R @ Vector((0, v.co.y - hy, v.co.z - hz))
                v.co.y, v.co.z = hy + p.y, hz + p.z
    return [mb.done()]

DEER = {
    "torso": [(-0.5, 0.13, 0.16, 0.98), (-0.05, 0.19, 0.21, 0.96), (0.5, 0.15, 0.17, 1.0)],
    "legs": [(-0.1, -0.36, 0.88, 0.055, 0.025), (0.1, -0.36, 0.88, 0.055, 0.025),
             (-0.11, 0.38, 0.92, 0.065, 0.025), (0.11, 0.38, 0.92, 0.065, 0.025)],
    "neck": ((0, -0.42, 1.06), (0, -0.62, 1.38)),
    "neck_r": (0.09, 0.065),
    "graze_head": (0, -0.82, 0.42),
    "head": (0.27, 0.075, 0.04),
    "ears": (0.2, 0.11, 1.0),
    "white_throat": True,
    "tail": ((0, 0.6, 1.08), (0, 0.66, 1.2), 0.06),
    "tail_mat": "deer_white",
    # The white rump patch, throat and belly.
    "coat_fn": lambda c, n: "deer_white" if n.y > 0.55 or n.z < -0.6 else None,
}

BUCK_ANTLERS = (
    # main beam: up and out from the skull, sweeping forward; tines up from it
    [(0.05, 0.0, 0.08), (0.2, 0.06, 0.3), (0.13, -0.14, 0.42)],
    [((0.19, 0.04, 0.3), (0.18, 0.06, 0.52))],
    0.018,
)


def deer_pose(pose, antlers=False):
    def make(m):
        spec = dict(DEER, antlers=BUCK_ANTLERS if antlers else None)
        return quadruped(("buck" if antlers else "deer") + {"stand": "", "stride": "_stride",
                                                             "graze": "_graze"}[pose], m, spec, pose)
    return make


ELK = {
    "torso": [(-0.75, 0.2, 0.26, 1.35), (-0.1, 0.27, 0.32, 1.32), (0.7, 0.24, 0.27, 1.38)],
    "legs": [(-0.15, -0.55, 1.2, 0.08, 0.035), (0.15, -0.55, 1.2, 0.08, 0.035),
             (-0.16, 0.58, 1.25, 0.09, 0.035), (0.16, 0.58, 1.25, 0.09, 0.035)],
    "neck": ((0, -0.62, 1.45), (0, -0.95, 1.85)),
    "neck_r": (0.17, 0.12),
    "neck_fn": lambda c, n: "elk_mane",
    "graze_head": (0, -1.15, 0.62),
    "head": (0.45, 0.11, 0.06),
    "ears": (0.2, 0.1, 0.9),
    "tail": ((0, 0.95, 1.45), (0, 1.0, 1.35), 0.07),
    "tail_mat": "elk_rump",
    "coat_fn": lambda c, n: "elk_rump" if n.y > 0.5 else ("elk_mane" if c.y < -0.6 else None),
    "antlers": ([(0.06, 0.0, 0.1), (0.32, 0.18, 0.5), (0.42, -0.05, 0.95)],
                [((0.12, 0.04, 0.2), (0.16, -0.22, 0.28)), ((0.38, 0.05, 0.75), (0.48, 0.12, 1.05))], 0.03),
}

MOOSE = {
    "torso": [(-0.85, 0.25, 0.36, 1.78), (-0.2, 0.3, 0.36, 1.7), (0.75, 0.27, 0.3, 1.62)],
    "legs": [(-0.17, -0.6, 1.5, 0.09, 0.04), (0.17, -0.6, 1.5, 0.09, 0.04),
             (-0.18, 0.65, 1.45, 0.1, 0.04), (0.18, 0.65, 1.45, 0.1, 0.04)],
    "neck": ((0, -0.8, 1.85), (0, -1.12, 1.95)),
    "neck_r": (0.2, 0.15),
    "head": (0.6, 0.14, 0.1),
    "head_dir": (0, -1, -0.9),
    "ears": (0.2, 0.09, 1.1),
    "tail": ((0, 0.95, 1.7), (0, 1.0, 1.6), 0.06),
    "palms": [(0.12, 0.0, 0.08), (0.25, 0.05, 0.14), (0.7, 0.15, 0.25), (0.75, -0.15, 0.35), (0.5, 0.2, 0.45),
              (0.35, -0.2, 0.3), (0.72, 0.0, 0.15)],
    "bell": 0.3,
}

BEAR = {
    "torso": [(-0.55, 0.25, 0.3, 0.7), (0.0, 0.32, 0.36, 0.74), (0.5, 0.3, 0.32, 0.7)],
    "legs": [(-0.18, -0.42, 0.6, 0.11, 0.08), (0.18, -0.42, 0.6, 0.11, 0.08),
             (-0.19, 0.45, 0.62, 0.12, 0.08), (0.19, 0.45, 0.62, 0.12, 0.08)],
    "neck": ((0, -0.55, 0.82), (0, -0.74, 0.86)),
    "neck_r": (0.2, 0.17),
    "head": (0.34, 0.17, 0.08),
    "head_dir": (0, -1, -0.25),
    "head_fn": lambda c, n: "bear_muzzle" if c.y < -0.95 else None,
    "ears": (0.08, 0.1, 0.6),
    "tail": ((0, 0.8, 0.76), (0, 0.86, 0.7), 0.05),
    "swing": 18,
    "rear": 72,
}

RACCOON = {
    "torso_n": 5,
    "torso": [(-0.2, 0.1, 0.1, 0.28), (0.2, 0.12, 0.12, 0.3)],
    "legs": [(-0.07, -0.14, 0.22, 0.025, 0), (0.07, -0.14, 0.22, 0.025, 0),
             (-0.08, 0.16, 0.24, 0.03, 0), (0.08, 0.16, 0.24, 0.03, 0)],
    "leg_open": True,
    "leg_mat": "raccoon_dark",
    "no_neck": True,
    "neck": ((0, -0.2, 0.3), (0, -0.22, 0.33)),
    "head": (0.16, 0.08, 0.025),
    "head_dir": (0, -1, -0.3),
    "head_fn": lambda c, n: "raccoon_mask" if abs(n.x) > 0.5 and c.y > -0.33 else None,
    "ears": (0.06, 0.05, 0.5),
    "tail": ((0, 0.22, 0.32), (0, 0.48, 0.48), 0.05),
    "tail_mats": ["raccoon_dark", "paint"],
    "eye_size": 0.5,
    "swing": 20,
}

RABBIT = {
    "torso_n": 4,
    "torso": [(-0.08, 0.07, 0.08, 0.15), (0.12, 0.09, 0.1, 0.15)],
    "legs": [(0.0, -0.06, 0.1, 0.03, 0), (0.0, 0.12, 0.12, 0.05, 0)],
    "n_front": 1,
    "leg_open": True,
    "no_neck": True,
    "neck": ((0, -0.1, 0.2), (0, -0.11, 0.24)),
    "head": (0.12, 0.05, 0.025),
    "head_n": 3,
    "head_dir": (0, -1, -0.3),
    "no_nose": True,
    "ears": (0.13, 0.04, 0.25),
    "tail": ((0, 0.2, 0.17), (0, 0.24, 0.19), 0.04),
    "tail_mats": ["deer_white"],
    "eye_size": 0.4,
    "hop_lift": 0.08,
}


def animal(name, spec, pose):
    def make(m):
        return quadruped(name, m, spec, pose)
    return make


def owl(fly):
    # A perched owl (origin at its feet), or flying with its wings spread 1.1 m. Big round head,
    # ear tufts, yellow eyes (eye_glow), barred brown coat (paint) with a pale front.
    def make(m):
        from mathutils import Matrix, Vector

        mb = Mesh("owl_fly_mesh" if fly else "owl_mesh")
        front = lambda c, n: m["owl_pale"] if n.y < -0.55 else m["paint"]  # noqa: E731
        pts = []
        for z, r in ((0.02, 0.08), (0.18, 0.13), (0.32, 0.11)):
            pts += [(r * math.cos(a), r * 0.9 * math.sin(a), z) for a in (2 * math.pi * i / 4 + math.pi / 4 for i in range(4))]
        add_hull(mb, pts, front)
        pts = []
        for z, r in ((0.32, 0.12), (0.47, 0.11)):
            pts += [(r * math.cos(a), r * 0.9 * math.sin(a), z) for a in (2 * math.pi * i / 5 + math.pi / 2 for i in range(5))]
        add_hull(mb, pts, front)
        for s in (-1, 1):
            add_hull(mb, [(s * 0.05, 0.0, 0.46), (s * 0.1, 0.02, 0.46), (s * 0.09, 0.03, 0.55), (s * 0.07, -0.03, 0.47)],
                     m["paint"])
            e = [mb.v((s * x, y, z)) for x, y, z in ((0.03, -0.1, 0.38), (0.08, -0.085, 0.38), (0.055, -0.095, 0.43))]
            mb.face(e if s > 0 else e[::-1], m["eye_glow"])
        add_hull(mb, [(-0.02, -0.1, 0.36), (0.02, -0.1, 0.36), (0, -0.14, 0.34), (0, -0.1, 0.32)], m["animal_dark"])
        if fly:
            # Lean the body forward (head to -Y) into level flight, then spread the wings flat.
            R = Matrix.Rotation(math.radians(65), 3, "X")
            for v in mb.bm.verts:
                v.co = R @ (v.co - Vector((0, 0, 0.22))) + Vector((0, 0, 0.22))
            for s in (-1, 1):
                w = [(s * 0.08, -0.12, 0.25), (s * 0.55, -0.06, 0.27), (s * 0.5, 0.08, 0.25), (s * 0.08, 0.06, 0.23)]
                quad(mb, *(w if s > 0 else w[::-1]), m["paint"], both=True)
        return [mb.done()]
    return make


# ---------------------------------------------------------------- shared: boxes and stroke lettering

def bx(mb, size, centre, mat, rot=(0, 0, 0), bottom=False, skip=()):
    """
    A box into mb: size (x, y, z), centred at `centre`, rotated by Euler degrees `rot` about it.
    No bottom face unless asked; `skip` drops faces by name ("top", "-x", "+x", "-y", "+y").
    10 tris (12 with the bottom).
    """
    from mathutils import Euler, Vector

    R = Euler(tuple(math.radians(a) for a in rot)).to_matrix()
    c = Vector(centre)
    hx, hy, hz = (s / 2 for s in size)

    def p(x, y, z):
        return mb.v(c + R @ Vector((x * hx, y * hy, z * hz)))

    v = {(x, y, z): p(x, y, z) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)}
    faces = {
        "top": [(-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)],
        "bottom": [(-1, -1, -1), (-1, 1, -1), (1, 1, -1), (1, -1, -1)],
        "-x": [(-1, -1, -1), (-1, -1, 1), (-1, 1, 1), (-1, 1, -1)],
        "+x": [(1, -1, -1), (1, 1, -1), (1, 1, 1), (1, -1, 1)],
        "-y": [(-1, -1, -1), (1, -1, -1), (1, -1, 1), (-1, -1, 1)],
        "+y": [(-1, 1, -1), (-1, 1, 1), (1, 1, 1), (1, 1, -1)],
    }
    for name, corners in faces.items():
        if name in skip or (name == "bottom" and not bottom):
            continue
        mb.face([v[k] for k in corners], mat)


def quad(mb, a, b, c, d, mat, both=False):
    vs = [mb.v(p) for p in (a, b, c, d)]
    mb.face(vs, mat)
    if both:
        mb.face([mb.v(p) for p in (d, c, b, a)], mat)


# Stroke font: segments in a 0.6 x 1 cell, y up the letter.
GLYPHS = {
    "A": [((0, 0), (0.3, 1)), ((0.3, 1), (0.6, 0)), ((0.13, 0.4), (0.47, 0.4))],
    "C": [((0.6, 1), (0, 1)), ((0, 1), (0, 0)), ((0, 0), (0.6, 0))],
    "D": [((0, 0), (0, 1)), ((0, 1), (0.4, 1)), ((0.4, 1), (0.6, 0.7)), ((0.6, 0.7), (0.6, 0.3)),
          ((0.6, 0.3), (0.4, 0)), ((0.4, 0), (0, 0))],
    "E": [((0, 0), (0, 1)), ((0, 1), (0.6, 1)), ((0, 0.5), (0.45, 0.5)), ((0, 0), (0.6, 0))],
    "G": [((0.6, 1), (0, 1)), ((0, 1), (0, 0)), ((0, 0), (0.6, 0)), ((0.6, 0), (0.6, 0.45)),
          ((0.6, 0.45), (0.3, 0.45))],
    "H": [((0, 0), (0, 1)), ((0.6, 0), (0.6, 1)), ((0, 0.5), (0.6, 0.5))],
    "I": [((0.3, 0), (0.3, 1))],
    "L": [((0, 1), (0, 0)), ((0, 0), (0.6, 0))],
    "M": [((0, 0), (0, 1)), ((0, 1), (0.3, 0.5)), ((0.3, 0.5), (0.6, 1)), ((0.6, 1), (0.6, 0))],
    "N": [((0, 0), (0, 1)), ((0, 1), (0.6, 0)), ((0.6, 0), (0.6, 1))],
    "O": [((0, 0), (0, 1)), ((0, 1), (0.6, 1)), ((0.6, 1), (0.6, 0)), ((0.6, 0), (0, 0))],
    "R": [((0, 0), (0, 1)), ((0, 1), (0.6, 1)), ((0.6, 1), (0.6, 0.5)), ((0.6, 0.5), (0, 0.5)),
          ((0.2, 0.5), (0.6, 0))],
    "S": [((0.6, 1), (0, 1)), ((0, 1), (0, 0.5)), ((0, 0.5), (0.6, 0.5)), ((0.6, 0.5), (0.6, 0)),
          ((0.6, 0), (0, 0))],
    "T": [((0, 1), (0.6, 1)), ((0.3, 1), (0.3, 0))],
    "V": [((0, 1), (0.3, 0)), ((0.3, 0), (0.6, 1))],
    "W": [((0, 1), (0.15, 0)), ((0.15, 0), (0.3, 0.6)), ((0.3, 0.6), (0.45, 0)), ((0.45, 0), (0.6, 1))],
    " ": [],
}


def word(mb, text, origin, right, up, height, mat, thick=None, centred=True):
    """
    `text` in strokes on the plane through `origin` spanned by unit vectors right and up (the
    letters face right x up). 2 tris a stroke. Returns the word's width.
    """
    from mathutils import Vector

    right, up = Vector(right).normalized(), Vector(up).normalized()
    normal = right.cross(up)
    t = thick or height * 0.14
    adv = height * 0.85
    width = adv * len(text) - height * 0.25
    o = Vector(origin) + normal * 0.01 - (right * width / 2 if centred else Vector())
    for i, ch in enumerate(text.upper()):
        for (x0, y0), (x1, y1) in GLYPHS[ch]:
            p = Vector((x0 * height + i * adv, y0 * height))
            q = Vector((x1 * height + i * adv, y1 * height))
            d = (q - p).normalized()
            n = Vector((-d.y, d.x)) * t / 2
            p, q = p - d * t / 2, q + d * t / 2
            pts = [p - n, q - n, q + n, p + n]
            quad(mb, *(o + right * v.x + up * v.y for v in pts), mat)
    return width


# ---------------------------------------------------------------- 17.6 the junkyard

def flat_car(mb, z, colour, rust, dark, rot=0.0, dx=0.0, dy=0.0):
    """A crushed car: a 0.7 m slab with its window band, a rust patch on top."""
    bx(mb, (1.9, 4.4, 0.62), (dx, dy, z + 0.31), colour, rot=(0, 0, rot))
    bx(mb, (1.94, 2.0, 0.2), (dx, dy + 0.1, z + 0.5), dark, rot=(0, 0, rot), skip=("top",))
    a = math.radians(rot)

    def r(x, y):
        return (dx + x * math.cos(a) - y * math.sin(a), dy + x * math.sin(a) + y * math.cos(a), z + 0.625)
    quad(mb, r(-0.5, 0.6), r(0.6, 0.8), r(0.4, 1.9), r(-0.6, 1.6), rust)


def car_stack(m):
    mb = Mesh("car_stack_mesh")
    flat_car(mb, 0.0, m["faded_blue"], m["rust"], m["window_dark"], rot=0)
    flat_car(mb, 0.64, m["faded_red"], m["rust"], m["window_dark"], rot=4, dx=0.05, dy=-0.08)
    flat_car(mb, 1.28, m["faded_cream"], m["rust"], m["window_dark"], rot=-6, dx=-0.06, dy=0.1)
    # A crumpled roof on top, pushed down at an angle.
    bx(mb, (1.5, 1.8, 0.3), (0.0, 0.2, 2.07), m["faded_green"], rot=(6, -8, 10))
    return [mb.done()]


def car_wreck(m):
    # A rusted shell on its rims: doors and bonnet gone, the engine bay and cabin open.
    mb = Mesh("car_wreck_mesh")
    paint, rust, dark = m["paint"], m["rust"], m["window_dark"]
    W, z0, z1 = 0.9, 0.22, 0.72
    Y = (-2.25, -1.25, 0.55, 2.25)  # nose, door line front, door line back, tail
    for s in (-1, 1):
        # front wing and rear quarter (paint), the sill under the door gap (rust)
        quad(mb, *[(s * W, y, z) for y, z in ((Y[0], z0), (Y[1], z0), (Y[1], z1), (Y[0], z1))][::s], paint)
        quad(mb, *[(s * W, y, z) for y, z in ((Y[2], z0), (Y[3], z0), (Y[3], z1), (Y[2], z1))][::s], paint)
        quad(mb, *[(s * W, y, z) for y, z in ((Y[1], z0), (Y[2], z0), (Y[2], 0.36), (Y[1], 0.36))][::s], rust)
    quad(mb, (W, Y[0], z0), (-W, Y[0], z0), (-W, Y[0], z1), (W, Y[0], z1), paint)  # nose
    quad(mb, (-W, Y[3], z0), (W, Y[3], z0), (W, Y[3], z1), (-W, Y[3], z1), paint)  # tail
    quad(mb, (-W, 1.25, z1), (W, 1.25, z1), (W, Y[3], z1), (-W, Y[3], z1), paint)  # boot lid
    quad(mb, (-W, 1.25, z1), (-W, 1.1, z1 + 0.1), (W, 1.1, z1 + 0.1), (W, 1.25, z1), rust)
    # Engine bay (dark floor, a rusty block) and the cabin floor with one seat left.
    quad(mb, (-W, Y[0], 0.42), (W, Y[0], 0.42), (W, Y[1], 0.42), (-W, Y[1], 0.42), dark)
    bx(mb, (0.9, 0.7, 0.35), (0, -1.7, 0.6), m["rust_dark"])
    quad(mb, (-W, Y[1], 0.36), (W, Y[1], 0.36), (W, 1.25, 0.36), (-W, 1.25, 0.36), m["rust_dark"])
    bx(mb, (0.55, 0.5, 0.45), (-0.4, 0.2, 0.58), dark)
    # Roof on four pillars.
    quad(mb, (-0.78, -0.5, 1.3), (0.78, -0.5, 1.3), (0.78, 0.55, 1.3), (-0.78, 0.55, 1.3), paint)
    quad(mb, (-0.6, -0.1, 1.31), (0.2, -0.3, 1.31), (0.5, 0.4, 1.31), (-0.3, 0.45, 1.31), rust)
    for s in (-1, 1):
        limb(mb, s * 0.85, -1.15, z1, s * 0.76, -0.5, 1.3, 0.04, paint)
        limb(mb, s * 0.85, 1.15, z1, s * 0.76, 0.55, 1.3, 0.05, paint)
    # Bare rims, sitting on the ground (an outward hexagon each).
    for s in (-1, 1):
        for y in (-1.45, 1.45):
            pts = [(s * (W - 0.02), y + 0.26 * math.cos(a), 0.26 + 0.26 * math.sin(a))
                   for a in (2 * math.pi * i / 6 for i in range(6))]
            vs = [mb.v(p) for p in pts]
            mb.face(vs if s > 0 else vs[::-1], m["steel"])
    return [mb.done()]


def car_crusher(m):
    # A yellow press 8 m along X: the bed, its lid raised on two rams, a control cab at +X.
    mb = Mesh("car_crusher_mesh")
    y, h, s = m["crusher_yellow"], m["hazard"], m["steel"]
    bx(mb, (6.0, 2.8, 0.5), (-0.9, 0, 0.25), s)                       # base
    bx(mb, (6.0, 0.35, 1.3), (-0.9, 1.22, 1.15), y)                   # back wall
    bx(mb, (6.0, 0.35, 1.0), (-0.9, -1.22, 1.0), y)                   # front wall (lower)
    bx(mb, (0.35, 2.8, 1.3), (-3.72, 0, 1.15), y)                     # end wall
    quad(mb, (-3.6, -1.38, 1.5), (1.8, -1.38, 1.5), (1.8, -1.38, 1.3), (-3.6, -1.38, 1.3), h)  # stripe
    # The lid hinged along the back wall's top, raised 65 degrees.
    a = math.radians(65)
    hinge_y, hinge_z, L = 1.3, 1.8, 2.6
    tip = (hinge_y - L * math.cos(a), hinge_z + L * math.sin(a))
    bx(mb, (5.8, L, 0.25), (-0.9, (hinge_y + tip[0]) / 2, (hinge_z + tip[1]) / 2), y, rot=(-65, 0, 0), bottom=True)
    for x in (-3.0, 1.2):
        limb(mb, x, 1.45, 0.5, x, 0.5, 3.4, 0.12, s)   # ram barrel
        limb(mb, x, 0.9, 2.2, x, 0.35, 3.75, 0.07, m["steel_light"])  # rod
    # Control cab with a window band, the hydraulic tank beside it.
    bx(mb, (1.6, 1.8, 2.3), (3.05, 0.4, 1.15), y)
    bx(mb, (1.64, 1.84, 0.6), (3.05, 0.4, 1.75), m["window_dark"], skip=("top",))
    bx(mb, (1.2, 0.9, 0.9), (3.0, -0.95, 0.45), s)
    return [mb.done()]


def scrap_pile(m):
    rnd = random.Random(1761)
    mb = Mesh("scrap_pile_mesh")
    # The heap: a low rusty mound, open below.
    pts = []
    for i in range(10):
        a = 2 * math.pi * i / 10
        pts.append((2.9 * rnd.uniform(0.8, 1.0) * math.cos(a), 2.4 * rnd.uniform(0.8, 1.0) * math.sin(a), 0.0))
    for i in range(6):
        a = 2 * math.pi * i / 6 + 0.3
        pts.append((1.5 * math.cos(a), 1.2 * math.sin(a), rnd.uniform(1.2, 1.8)))
    pts.append((0.3, -0.2, 2.2))
    add_hull(mb, pts, lambda c, n: m["rust"] if rnd.random() < 0.6 else m["rust_dark"])
    bm = mb.bm  # drop the heap's underside
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.3], context="FACES")
    # Panels sticking out, in faded colours; a wheel; pipes.
    for (x, yy, z, rx, ry, rz, k) in ((1.2, 0.8, 1.5, 30, 10, 40, "faded_blue"), (-1.4, -0.4, 1.3, -25, 15, 110, "faded_red"),
                                      (0.2, -1.3, 1.2, 35, -10, 10, "faded_cream"), (-0.6, 1.2, 1.6, -20, -30, 70, "faded_green")):
        bx(mb, (1.4, 1.0, 0.06), (x, yy, z), m[k], rot=(rx, ry, rz), bottom=True)
    for x, yy, z, tilt in ((1.9, -0.6, 0.9, 50), (-2.0, 0.8, 0.8, -40)):
        c = [mb.v((x + 0.38 * math.cos(math.radians(tilt)) * math.cos(a), yy + 0.38 * math.sin(a),
                   z + 0.38 * math.sin(math.radians(tilt)) * math.cos(a))) for a in (2 * math.pi * i / 6 for i in range(6))]
        mb.face(c, m["tyre_dark"])
        mb.face([mb.v(v.co.copy()) for v in c[::-1]], m["tyre_dark"])
    limb(mb, -2.2, -1.2, 0.3, 0.4, 0.3, 1.9, 0.09, m["steel"])
    limb(mb, 2.4, 1.0, 0.2, 0.6, -0.4, 1.7, 0.07, m["steel"])
    return [mb.done()]


def chainlink_fence(m):
    # A 4 m section along X: a post at -X (the next section's post closes the +X end), a top rail,
    # the mesh as a mid-grey panel (both sides), two barbed strands over it.
    mb = Mesh("chainlink_fence_mesh")
    limb(mb, -2.0, 0, 0.0, -2.0, 0, 2.2, 0.04, m["steel"])
    limb(mb, -2.0, 0, 1.95, 2.0, 0, 1.95, 0.025, m["steel"])
    quad(mb, (-2.0, 0, 0.05), (2.0, 0, 0.05), (2.0, 0, 1.95), (-2.0, 0, 1.95), m["chainlink"], both=True)
    for z, dy in ((2.08, -0.06), (2.2, -0.1)):
        quad(mb, (-2.0, dy - 0.01, z), (2.0, dy - 0.01, z), (2.0, dy + 0.01, z + 0.01), (-2.0, dy + 0.01, z + 0.01),
             m["steel_light"])
    return [mb.done()]


def yard_gate(m):
    # Double gate 8 m along X between two posts, chainlink leaves in steel frames, SALVAGE on a
    # board along the top, leant back 30 degrees so it reads from above as well.
    mb = Mesh("yard_gate_mesh")
    st = m["steel"]
    for x in (-4.0, 4.0):
        bx(mb, (0.22, 0.22, 2.6), (x, 0, 1.3), st)
    for x0, x1 in ((-3.9, -0.03), (0.03, 3.9)):
        limb(mb, x0, 0, 1.95, x1, 0, 1.95, 0.03, st)
        limb(mb, x0, 0, 0.1, x1, 0, 0.1, 0.03, st)
        quad(mb, (x0, 0, 0.1), (x1, 0, 0.1), (x1, 0, 1.95), (x0, 0, 1.95), m["chainlink"], both=True)
    # The board: 4.4 x 0.6 on the gate's top rail, front (game +Z, Blender -Y) leant back.
    lean = math.radians(30)
    up = (0, math.sin(lean), math.cos(lean))
    cz, cy = 2.3, 0.0
    bx(mb, (4.4, 0.08, 0.7), (0, cy, cz), m["sign_wood"], rot=(-30, 0, 0), bottom=True)
    # The board's front face centre, then the baseline half a letter down the (leant) face.
    face = (0, cy - 0.04 * math.cos(lean), cz + 0.04 * math.sin(lean))
    base = tuple(f - u * 0.22 for f, u in zip(face, up))
    word(mb, "SALVAGE", base, (1, 0, 0), up, 0.44, m["sign_letter"], thick=0.07)
    return [mb.done()]


# ---------------------------------------------------------------- 17.7 kerbside
# Along the gravel and dirt roads: front faces the road (game +Z, Blender -Y) unless said.

def delineator(m):
    mb = Mesh("delineator_mesh")
    bx(mb, (0.1, 0.1, 1.2), (0, 0, 0.6), m["post_white"])
    quad(mb, (-0.04, -0.051, 0.95), (0.04, -0.051, 0.95), (0.04, -0.051, 1.12), (-0.04, -0.051, 1.12), m["hazard"])
    return [mb.done()]


def split_rail_fence(m):
    # 3 m along X: a post at -X (the next section's closes +X), two weathered rails.
    mb = Mesh("split_rail_fence_mesh")
    bx(mb, (0.14, 0.14, 1.2), (-1.5, 0, 0.6), m["weathered"])
    limb(mb, -1.5, 0, 1.0, 1.5, 0, 0.95, 0.1, m["weathered"])
    limb(mb, -1.5, 0, 0.5, 1.5, 0, 0.55, 0.1, m["weathered"])
    return [mb.done()]


def guard_rail(m):
    # 4 m of galvanised W-beam on its road side (-Y), posts at X -2 and 0 (next section's post closes +X).
    mb = Mesh("guard_rail_mesh")
    bx(mb, (4.0, 0.08, 0.32), (0, -0.08, 0.6), m["steel_light"])
    quad(mb, (-2.0, -0.121, 0.58), (2.0, -0.121, 0.58), (2.0, -0.121, 0.62), (-2.0, -0.121, 0.62), m["steel"])
    for x in (-1.9, 0.1):
        bx(mb, (0.15, 0.15, 0.72), (x, 0.06, 0.36), m["weathered"])
    return [mb.done()]


MAILBOX = [(-0.13, 0.0), (0.13, 0.0), (0.13, 0.12), (0.09, 0.21), (0.0, 0.25), (-0.09, 0.21), (-0.13, 0.12)]


def mailbox_box(mb, x, z, mat, back=True, depth=0.5):
    """A round-topped rural mailbox along Y (its door at -Y, the road): no bottom."""
    front = [mb.v((x + px, -depth / 2, z + pz)) for px, pz in MAILBOX]
    rear = [mb.v((x + px, depth / 2, z + pz)) for px, pz in MAILBOX]
    n = len(MAILBOX)
    for i in range(1, n):  # skip the bottom edge (i = 0)
        j = (i + 1) % n
        mb.face((front[i], rear[i], rear[j], front[j]), mat)
    mb.face(front, mat)
    if back:
        mb.face(rear[::-1], mat)


def mailbox_rural(m):
    mb = Mesh("mailbox_rural_mesh")
    bx(mb, (0.1, 0.1, 1.0), (0, 0, 0.5), m["weathered"])
    mailbox_box(mb, 0, 1.0, m["paint"])
    quad(mb, (0.135, 0.05, 1.12), (0.135, 0.17, 1.12), (0.135, 0.17, 1.38), (0.135, 0.1, 1.38), m["flag_red"],
         both=True)
    return [mb.done()]


def mailbox_row(m):
    # Four boxes on a plank between two posts, where a dirt road meets the highway.
    mb = Mesh("mailbox_row_mesh")
    for x in (-0.8, 0.8):
        limb(mb, x, 0, 0.0, x, 0, 0.98, 0.05, m["weathered"])
    bx(mb, (1.8, 0.55, 0.05), (0, 0, 0.975), m["weathered"])
    for i, x in enumerate((-0.66, -0.22, 0.22, 0.66)):
        mailbox_box(mb, x, 1.0, m["paint"], back=False)
    quad(mb, (0.355, 0.05, 1.12), (0.355, 0.17, 1.12), (0.355, 0.17, 1.38), (0.355, 0.1, 1.38), m["flag_red"],
         both=True)
    return [mb.done()]


def leant_board(lean_deg, z0):
    """Right and up vectors (and a point maker) for a board leant back lean_deg about X at height z0."""
    a = math.radians(lean_deg)
    up = (0.0, math.sin(a), math.cos(a))

    def at(x, v, out=0.0):  # v up the board's face, out towards the road
        return (x, up[1] * v - out * math.cos(a), z0 + up[2] * v + out * math.sin(a))
    return up, at


def deer_sign(m):
    # A yellow diamond, a leaping deer in black strokes; the board leant back 55 deg (as stop_sign).
    mb = Mesh("deer_sign_mesh")
    limb(mb, 0, 0.0, 0.0, 0, 0.0, 1.75, 0.04, m["steel"])
    up, at = leant_board(55, 1.75)
    r = 0.45
    quad(mb, at(0, -r), at(r, 0), at(0, r), at(-r, 0), m["sign_yellow"])
    quad(mb, at(0, -r, -0.01), at(-r, 0, -0.01), at(0, r, -0.01), at(r, 0, -0.01), m["steel"])
    from mathutils import Vector
    base = Vector(at(0, 0, 0.005))
    U = Vector(up)
    R = Vector((1, 0, 0))
    N = R.cross(U)
    # Leaping deer facing +X, in sign-local (x, v) metres.
    strokes = [((-0.18, 0.0), (0.1, 0.04)),                                  # body
               ((0.1, 0.04), (0.17, 0.15)), ((0.15, 0.15), (0.25, 0.12)),      # neck, head
               ((0.16, 0.16), (0.12, 0.27)), ((0.17, 0.16), (0.22, 0.26)),     # antlers
               ((0.08, 0.03), (0.24, -0.06)), ((0.06, 0.02), (0.2, -0.13)),    # forelegs reaching
               ((-0.16, 0.0), (-0.3, -0.08)), ((-0.14, -0.01), (-0.26, -0.15)),  # hind legs pushing
               ((-0.18, 0.01), (-0.22, 0.07))]                                 # tail
    t = 0.04
    for (x0, v0), (x1, v1) in strokes:
        p, q = Vector((x0, v0)) * 0.95, Vector((x1, v1)) * 0.95
        d = (q - p).normalized()
        n = Vector((-d.y, d.x)) * t / 2
        p, q = p - d * t / 2, q + d * t / 2
        quad(mb, *(base + R * c.x + U * c.y + N * 0.002 for c in (p - n, q - n, q + n, p + n)), m["sign_black"])
    return [mb.done()]


def wood_sign(m):
    # A routed board on two posts (trailheads, the campground), the board leant back 40 deg.
    mb = Mesh("wood_sign_mesh")
    for x in (-0.85, 0.85):
        bx(mb, (0.12, 0.12, 1.5), (x, 0.06, 0.75), m["weathered"])
    bx(mb, (1.95, 0.07, 0.6), (0, 0, 1.4), m["sign_wood"], rot=(-40, 0, 0), bottom=True)
    # The routed lettering's light inlay as two bands across the face.
    up, at = leant_board(40, 1.4)
    for v in (0.09, -0.09):
        quad(mb, at(-0.75, v - 0.035, 0.04), at(0.75, v - 0.035, 0.04), at(0.75, v + 0.035, 0.04),
             at(-0.75, v + 0.035, 0.04), m["sign_letter"])
    return [mb.done()]


def log_pile(m):
    # Firewood stacked 2.4 x 0.8 x 1.2: bark top and sides, the road face a wall of pale log ends.
    mb = Mesh("log_pile_mesh")
    bx(mb, (2.4, 0.8, 1.15), (0, 0, 0.575), m["bark"], skip=("-y",))
    quad(mb, (-1.2, -0.4, 0), (1.2, -0.4, 0), (1.2, -0.4, 1.15), (-1.2, -0.4, 1.15), m["bark"])
    for row in range(3):
        for col in range(6):
            cx = -1.0 + col * 0.4 + (0.2 if row % 2 else 0.0) * (1 if col < 5 else 0)
            cz = 0.2 + row * 0.38
            r = 0.16
            quad(mb, (cx, -0.405, cz - r), (cx + r, -0.405, cz), (cx, -0.405, cz + r), (cx - r, -0.405, cz),
                 m["wood_end"])
    return [mb.done()]


def bear_bin(m):
    # A brown steel bear-proof bin: the box, a sloped lid with a latch bar.
    mb = Mesh("bear_bin_mesh")
    bx(mb, (1.2, 0.8, 1.0), (0, 0, 0.5), m["bin_brown"])
    bx(mb, (1.24, 0.86, 0.12), (0, 0, 1.08), m["bin_brown"], rot=(-6, 0, 0), bottom=True)
    limb(mb, -0.35, -0.44, 0.9, 0.35, -0.44, 0.9, 0.025, m["steel_light"])
    return [mb.done()]


def picnic_table(m):
    mb = Mesh("picnic_table_mesh")
    w = m["weathered"]
    bx(mb, (1.8, 0.75, 0.06), (0, 0, 0.77), w)
    for y in (-0.62, 0.62):
        bx(mb, (1.8, 0.28, 0.05), (0, y, 0.45), w)
    for x in (-0.7, 0.7):  # the A-frame ends as plates
        quad(mb, (x, -0.75, 0.0), (x, 0.75, 0.0), (x, 0.2, 0.74), (x, -0.2, 0.74), w, both=True)
    return [mb.done()]


def tent(m):
    # A dome tent, fly in paint, a dark door at the front (game +Z).
    rnd = random.Random(1771)
    mb = Mesh("tent_mesh")
    pts = []
    for i in range(8):
        a = 2 * math.pi * i / 8 + math.pi / 8
        pts.append((1.1 * math.cos(a), 1.2 * math.sin(a), 0.0))
    for i in range(4):
        a = 2 * math.pi * i / 4
        pts.append((0.7 * math.cos(a), 0.75 * math.sin(a), 1.05))
    pts.append((0, 0, 1.4))
    add_hull(mb, pts, m["paint"])
    bmesh.ops.delete(mb.bm, geom=[f for f in mb.bm.faces if f.normal.z < -0.5], context="FACES")
    quad(mb, (-0.35, -1.13, 0.02), (0.35, -1.13, 0.02), (0.2, -0.83, 0.85), (-0.2, -0.83, 0.85), m["window_dark"])
    return [mb.done()]


def campfire(m):
    # A ring of stones, two crossed logs, glowing embers in the middle.
    rnd = random.Random(1772)
    mb = Mesh("campfire_mesh")
    for i in range(6):
        a = 2 * math.pi * i / 6
        cx, cy = 0.58 * math.cos(a), 0.58 * math.sin(a)
        cap(mb, ring(mb, cx, cy, 0.0, [0.14 * rnd.uniform(0.85, 1.1)] * 3, a), (cx, cy, 0.17), m["granite_light"])
    limb(mb, -0.4, -0.25, 0.07, 0.4, 0.25, 0.2, 0.07, m["bark"])
    limb(mb, -0.35, 0.3, 0.2, 0.35, -0.3, 0.07, 0.07, m["bark"])
    cap(mb, ring(mb, 0, 0, 0.02, [0.32] * 4, 0.4), (0, 0, 0.08), m["fire_glow"])
    cap(mb, ring(mb, 0, 0, 0.1, [0.12] * 3, 0.0), (0, 0, 0.45), m["fire_glow"])
    return [mb.done()]


def outhouse(m):
    # A board shack, a sloped roof, a crescent moon cut in the door (game +Z).
    mb = Mesh("outhouse_mesh")
    bx(mb, (1.2, 1.2, 2.2), (0, 0, 1.1), m["weathered"])
    bx(mb, (1.4, 1.45, 0.08), (0, 0, 2.3), m["tin_rust"], rot=(-12, 0, 0), bottom=True)
    quad(mb, (-0.35, -0.605, 0.05), (0.35, -0.605, 0.05), (0.35, -0.605, 1.9), (-0.35, -0.605, 1.9), m["sign_wood"])
    c = (0.0, -0.61, 1.65)
    pts = [(c[0] + 0.15 * math.cos(a), c[1], c[2] + 0.15 * math.sin(a)) for a in (1.9, 3.14, 4.4)]
    inner = [(c[0] - 0.05 + 0.1 * math.cos(a), c[1], c[2] + 0.1 * math.sin(a)) for a in (1.9, 3.14, 4.4)]
    quad(mb, pts[0], inner[0], inner[1], pts[1], m["window_dark"], both=True)
    quad(mb, pts[1], inner[1], inner[2], pts[2], m["window_dark"], both=True)
    return [mb.done()]


def chainsaw_bear(m):
    # A carved wooden bear standing on a stump, chunky so it reads at 20 m.
    mb = Mesh("chainsaw_bear_mesh")
    loops = [ring(mb, 0, 0, 0.0, [0.4] * 6, 0.3), ring(mb, 0, 0, 0.45, [0.34] * 6, 0.3)]
    band(mb, loops[0], loops[1], m["bark"])
    mb.face(loops[1], m["wood_end"])
    wood = m["carved_wood"]
    add_hull(mb, [(x, y, z) for x in (-0.2, 0.2) for y in (-0.13, 0.15) for z in (0.47, 1.15)]
             + [(0, -0.2, 0.85), (0, 0.2, 0.8)], wood)
    add_hull(mb, [(x, y, z) for x in (-0.15, 0.15) for y in (-0.12, 0.1) for z in (1.15, 1.42)]
             + [(0, -0.3, 1.25), (0, -0.28, 1.32)], wood)
    for s in (-1, 1):
        add_hull(mb, [(s * 0.1, -0.02, 1.4), (s * 0.18, 0.0, 1.4), (s * 0.15, -0.01, 1.52), (s * 0.14, 0.04, 1.42)], wood)
        limb(mb, s * 0.2, -0.02, 1.05, s * 0.18, -0.25, 0.85, 0.06, wood)
    cap(mb, ring(mb, 0, -0.29, 1.28, [0.035] * 3, 0.0), (0, -0.33, 1.28), m["animal_dark"])
    return [mb.done()]


# ---------------------------------------------------------------- 17.4 the mountains' foot

def rock_shade(m, rnd, moss=0.0, lichen=0.04, moss_band=None):
    """
    Material by facing: tops lit granite (or moss), sides granite, a few lichen faces. With
    moss_band (z0, z1), faces looking up inside it are all moss (a ledge) and `moss` applies above.
    """
    def pick(c, n):
        if n.z > 0.55:
            if moss_band and moss_band[0] <= c.z <= moss_band[1]:
                return m["moss"]
            if moss_band and c.z < moss_band[0]:
                return m["granite_light"]
            return m["moss"] if rnd.random() < moss else m["granite_light"]
        return m["lichen"] if rnd.random() < lichen else m["granite"]
    return pick


def wall(mb, rnd, shade, xs, rows, top_back, jitter=0.35):
    """
    A rock wall along X facing -Y (the valley): `rows` [(z, y)] from the foot up the face, each
    vertex jittered; then the top running back `top_back` [(dz, y)] from the broken top edge.
    Back, bottom and ends left open. Quads split along alternating diagonals.
    """
    from mathutils import Vector

    top_dz = [rnd.uniform(-1.0, 0.4) for _ in xs]  # the broken skyline
    grid = []
    last = len(rows) - 1
    for r, (z, y) in enumerate(rows):
        row = []
        for i, x in enumerate(xs):
            dz = top_dz[i] if r == last else (rnd.uniform(-0.3, 0.3) if r else 0.0)
            row.append(Vector((x + rnd.uniform(-0.3, 0.3), y + rnd.uniform(-jitter, jitter), z + dz)))
        grid.append(row)
    for dz, y in top_back:
        grid.append([Vector((p.x, y + rnd.uniform(-0.3, 0.3), p.z + dz + rnd.uniform(-0.2, 0.2))) for p in grid[last]])
    for r in range(len(grid) - 1):
        for i in range(len(xs) - 1):
            a, b, c, d = grid[r][i], grid[r][i + 1], grid[r + 1][i + 1], grid[r + 1][i]
            tris = ((a, b, c), (a, c, d)) if (i + r) % 2 == 0 else ((a, b, d), (b, c, d))
            for t in tris:
                n = (t[1] - t[0]).cross(t[2] - t[0]).normalized()
                centre = (t[0] + t[1] + t[2]) / 3
                mb.face([mb.v(p) for p in t], shade(centre, n))


def cliff_face(m):
    # 20 m along X, face to the valley (game +Z), 7 m: a mossy ledge a third of the way up.
    rnd = random.Random(1741)
    mb = Mesh("cliff_face_mesh")
    xs = [-11.0 + 22.0 * i / 13 for i in range(14)]
    rows = [(-0.3, -3.0), (1.6, -2.6), (2.3, -2.1), (2.55, -1.1), (4.6, -0.6), (7.0, 0.3)]
    wall(mb, rnd, rock_shade(m, rnd, moss=0.25, moss_band=(1.9, 3.0)), xs, rows, [(-0.4, 1.6), (-1.2, 3.0)])
    return [mb.done()]


def cliff_face_b(m):
    # The same, 5 m and more broken: two narrower steps, a rougher top.
    rnd = random.Random(1742)
    mb = Mesh("cliff_face_b_mesh")
    xs = [-11.0 + 22.0 * i / 12 for i in range(13)]
    rows = [(-0.3, -3.0), (1.2, -2.3), (1.5, -1.5), (3.0, -0.9), (3.3, -0.2), (5.0, 0.6)]
    wall(mb, rnd, rock_shade(m, rnd, moss=0.2, moss_band=(1.1, 1.9)), xs, rows, [(-0.5, 1.8), (-1.0, 3.0)],
         jitter=0.5)
    return [mb.done()]


def talus(m):
    # A fan of boulders spilling from a cliff's foot (game -Z, Blender +Y) toward the valley, on a
    # low scree apron: big ones at the back, smaller as they run out.
    rnd = random.Random(1743)
    mb = Mesh("talus_scree")
    apron = []
    for i in range(11):  # a ragged fan: wide at the cliff (+Y), narrowing to the valley
        a = 2 * math.pi * i / 11
        x, y = math.cos(a), math.sin(a)
        w = 4.8 if y > 0 else 4.8 - 2.6 * -y
        apron.append((w * x * rnd.uniform(0.85, 1.0), 0.2 + 3.8 * y * rnd.uniform(0.85, 1.0), -0.05))
    apron += [(-2.5, 3.3, 0.35), (2.5, 3.4, 0.3), (0.0, 2.0, 0.25), (0.3, -1.0, 0.1)]
    add_hull(mb, apron, m["scree"])
    bmesh.ops.delete(mb.bm, geom=[f for f in mb.bm.faces if f.normal.z < 0.0], context="FACES")
    parts = [mb.done()]
    stones = [(-2.6, 2.8, 2.8, 1.5), (2.0, 3.0, 2.6, 1.4), (0.0, 1.8, 2.2, 1.2), (-1.5, 0.2, 1.7, 0.95),
              (1.8, -0.2, 1.6, 0.85), (-0.2, -1.6, 1.3, 0.7), (1.0, -2.9, 1.0, 0.55), (-1.2, -3.0, 0.9, 0.5)]
    for i, (x, y, s, h) in enumerate(stones):
        parts.append(rock(f"talus_rock{i}", rnd, x, y, s, s * 0.85, h, 9, m, moss=0.2))
    return parts


def crag(m):
    # A rock spire 12 m tall for the spurs and the pass: jittered octagonal drums narrowing upward,
    # a broken top; ledges lit where they face up.
    rnd = random.Random(1744)
    mb = Mesh("crag_mesh")
    shade = rock_shade(m, rnd, moss=0.35)
    rings = [(-0.3, 3.0), (2.5, 2.6), (3.0, 2.1), (6.0, 1.8), (6.4, 1.3), (9.5, 1.1), (11.0, 0.7)]
    loops = []
    for z, r in rings:
        loops.append([mb.v((r * rnd.uniform(0.8, 1.1) * math.cos(2 * math.pi * i / 8 + 0.2),
                            r * rnd.uniform(0.8, 1.1) * math.sin(2 * math.pi * i / 8 + 0.2),
                            z + rnd.uniform(-0.25, 0.25))) for i in range(8)])
    for lo, hi in zip(loops, loops[1:]):
        for i in range(8):
            j = (i + 1) % 8
            for t in ((lo[i], lo[j], hi[j]), (lo[i], hi[j], hi[i])):
                a, b, c = (v.co for v in t)
                n = (b - a).cross(c - a).normalized()
                mb.face(list(t), shade((a + b + c) / 3, n))
    top = mb.v((0.2, -0.1, 12.0))
    for i in range(8):
        a, b = loops[-1][i], loops[-1][(i + 1) % 8]
        mb.face((a, b, top), m["granite_light"])
    return [mb.done()]


# ---------------------------------------------------------------- 17.5 town, mill and farm pieces

def drum(mb, cx, cy, rings, sides, mats, spin=0.0, cap_mat=None, cap_z=None):
    """An upright drum: rings [(z, r)], mats[i] colours band i; optional cap to a point at cap_z."""
    loops = [ring(mb, cx, cy, z, [r] * sides, spin) for z, r in rings]
    for i, (lo, hi) in enumerate(zip(loops, loops[1:])):
        band(mb, lo, hi, mats[i])
    if cap_mat is not None:
        if cap_z is None:
            mb.face(loops[-1], cap_mat)
        else:
            cap(mb, loops[-1], (cx, cy, cap_z), cap_mat)
    return loops


def word_round(mb, text, radius, z, height, mat, centre_angle=-math.pi / 2, thick=None):
    """`text` in strokes wrapped round an upright cylinder of `radius`, centred at centre_angle."""
    from mathutils import Vector

    t = thick or height * 0.14
    adv = height * 0.85
    width = adv * len(text) - height * 0.25
    for i, ch in enumerate(text.upper()):
        for (x0, y0), (x1, y1) in GLYPHS[ch]:
            p = Vector((x0 * height + i * adv - width / 2, y0 * height))
            q = Vector((x1 * height + i * adv - width / 2, y1 * height))
            d = (q - p).normalized()
            n = Vector((-d.y, d.x)) * t / 2
            p, q = p - d * t / 2, q + d * t / 2
            pts = []
            for c in (p - n, q - n, q + n, p + n):
                a = centre_angle + c.x / radius  # arc length -> angle (letters read left to right)
                pts.append((radius * math.cos(a), radius * math.sin(a), z + c.y))
            vs = [mb.v(pp) for pp in pts]
            mb.face(vs, mat)


def gas_canopy(m):
    # A flat canopy 14 x 8 at 5 m on four posts: white top, a stripe_gas fascia, lit underside.
    mb = Mesh("gas_canopy_mesh")
    bx(mb, (14.0, 8.0, 0.6), (0, 0, 4.7), m["stripe_gas"], skip=("top",))
    quad(mb, (-7, -4, 5.0), (7, -4, 5.0), (7, 4, 5.0), (-7, 4, 5.0), m["canopy_white"])
    quad(mb, (-7, -4, 4.4), (-7, 4, 4.4), (7, 4, 4.4), (7, -4, 4.4), m["lamp_glow"])
    for x in (-4.5, 4.5):
        for y in (-2.0, 2.0):
            bx(mb, (0.4, 0.4, 4.4), (x, y, 2.2), m["canopy_white"])
    return [mb.done()]


def gas_pump(m):
    mb = Mesh("gas_pump_mesh")
    bx(mb, (0.7, 0.45, 1.6), (0, 0, 0.9), m["pump_red"])
    bx(mb, (0.74, 0.5, 0.16), (0, 0, 1.78), m["canopy_white"])
    quad(mb, (-0.22, -0.226, 1.2), (0.22, -0.226, 1.2), (0.22, -0.226, 1.5), (-0.22, -0.226, 1.5), m["screen"])
    limb(mb, 0.36, -0.1, 1.2, 0.5, -0.25, 0.4, 0.03, m["tyre_dark"])
    limb(mb, 0.5, -0.25, 0.4, 0.37, -0.15, 0.9, 0.03, m["tyre_dark"])
    return [mb.done()]


def church_steeple(m):
    # White board tower, a louvred belfry, a spire with a cross; stands against a church's front.
    mb = Mesh("church_steeple_mesh")
    w = m["canopy_white"]
    bx(mb, (4.0, 4.0, 7.0), (0, 0, 3.5), w)
    bx(mb, (4.3, 4.3, 0.3), (0, 0, 7.15), w, bottom=True)
    bx(mb, (3.0, 3.0, 2.6), (0, 0, 8.6), w)
    for ax in range(4):  # a dark louvre panel on each face of the belfry
        a = ax * math.pi / 2
        cx, cy = 1.51 * math.cos(a), 1.51 * math.sin(a)
        tx, ty = -math.sin(a) * 0.9, math.cos(a) * 0.9
        quad(mb, (cx - tx, cy - ty, 7.9), (cx + tx, cy + ty, 7.9), (cx + tx, cy + ty, 9.5), (cx - tx, cy - ty, 9.5),
             m["window_dark"])
    bx(mb, (3.3, 3.3, 0.25), (0, 0, 10.0), w, bottom=True)
    cap(mb, ring(mb, 0, 0, 10.1, [1.4] * 4, math.pi / 4), (0, 0, 13.2), m["tin_dark"])
    limb(mb, 0, 0, 13.1, 0, 0, 14.0, 0.05, m["steel_light"])
    limb(mb, -0.25, 0, 13.7, 0.25, 0, 13.7, 0.05, m["steel_light"])
    return [mb.done()]


def water_tower(m):
    # A tank on four braced legs at 9 m, a conical roof, NORTHRIDGE round the tank's front.
    mb = Mesh("water_tower_mesh")
    r = 3.3
    drum(mb, 0, 0, [(9.0, r * 0.75), (9.6, r), (13.0, r)], 12, [m["tank_steel"], m["tank_steel"]],
         spin=math.pi / 12, cap_mat=m["tin_dark"], cap_z=15.6)
    word_round(mb, "NORTHRIDGE", r * 1.005, 10.7, 1.0, m["sign_letter"], thick=0.15)
    legs = [(2.6, 2.6), (-2.6, 2.6), (-2.6, -2.6), (2.6, -2.6)]
    for x, y in legs:
        limb(mb, x * 1.3, y * 1.3, 0.0, x * 0.85, y * 0.85, 9.2, 0.16, m["steel"])
    for i in range(4):  # one X-brace per side
        (x0, y0), (x1, y1) = legs[i], legs[(i + 1) % 4]
        limb(mb, x0 * 1.18, y0 * 1.18, 2.5, x1 * 0.98, y1 * 0.98, 6.5, 0.06, m["steel"])
        limb(mb, x1 * 1.18, y1 * 1.18, 2.5, x0 * 0.98, y0 * 0.98, 6.5, 0.06, m["steel"])
    return [mb.done()]


def welcome_sign(m):
    # WELCOME TO NORTHRIDGE routed into a board on two stone piers, leant back 40 deg (as yard_sign).
    mb = Mesh("welcome_sign_mesh")
    for x in (-2.7, 2.7):
        bx(mb, (0.7, 0.7, 1.6), (x, 0.1, 0.8), m["fieldstone"])
        bx(mb, (0.8, 0.8, 0.12), (x, 0.1, 1.66), m["granite_light"], bottom=True)
    lean = 40
    bx(mb, (5.2, 0.12, 1.5), (0, 0, 1.75), m["sign_wood"], rot=(-lean, 0, 0), bottom=True)
    a = math.radians(lean)
    up = (0.0, math.sin(a), math.cos(a))
    face = (0.0, -0.065 * math.cos(a), 1.75 + 0.065 * math.sin(a))

    def on_face(v):
        return tuple(f + u * v for f, u in zip(face, up))
    word(mb, "WELCOME TO", on_face(0.12), (1, 0, 0), up, 0.42, m["sign_letter"], thick=0.07)
    word(mb, "NORTHRIDGE", on_face(-0.55), (1, 0, 0), up, 0.5, m["sign_letter"], thick=0.08)
    return [mb.done()]


def sawmill(m):
    # Open-sided shed 30 x 14, rusty tin gable roof (booth_roof, so the code cuts it while you're
    # inside), a saw line down the middle and a conveyor out the -X end.
    mb = Mesh("sawmill_mesh")
    eave, ridge = 6.0, 8.0
    for s in (-1, 1):  # the two roof slopes, a little overhang, both sides shown
        quad(mb, (-15.5, s * 7.5, eave - 0.3), (15.5, s * 7.5, eave - 0.3), (15.5, 0, ridge), (-15.5, 0, ridge),
             m["booth_roof"], both=True) if s < 0 else \
            quad(mb, (15.5, s * 7.5, eave - 0.3), (-15.5, s * 7.5, eave - 0.3), (-15.5, 0, ridge), (15.5, 0, ridge),
                 m["booth_roof"], both=True)
    for x in (-14.5, -7.25, 0.0, 7.25, 14.5):
        for y in (-6.8, 6.8):
            bx(mb, (0.3, 0.3, eave), (x, y, eave / 2), m["weathered"])
    for x in (-14.5, 14.5):  # gable ends' tie beams
        limb(mb, x, -6.8, eave - 0.2, x, 6.8, eave - 0.2, 0.12, m["weathered"])
    # The saw line: a long carriage table, the head rig with its blade, a log on the carriage.
    bx(mb, (22.0, 1.6, 0.9), (1.0, 0, 0.45), m["steel"])
    bx(mb, (2.0, 3.0, 2.6), (2.0, 1.6, 1.3), m["crusher_yellow"])
    blade = [mb.v((2.0 + 0.9 * math.cos(t), 0.1, 1.6 + 0.9 * math.sin(t))) for t in (2 * math.pi * i / 6 for i in range(6))]
    mb.face(blade, m["steel_light"])
    mb.face([mb.v(v.co.copy()) for v in blade[::-1]], m["steel_light"])
    limb(mb, -7.0, 0, 1.3, 6.0, 0, 1.3, 0.38, m["bark"])
    bx(mb, (2.5, 1.6, 2.0), (-11.0, -4.0, 1.0), m["tin_dark"])  # the edger shack
    # Conveyor out the -X end, rising to a chip bin.
    bx(mb, (10.0, 1.2, 0.25), (-15.0, 0, 1.6), m["steel"], rot=(0, -9, 0), bottom=True)
    for x in (-12.0, -16.5):
        limb(mb, x, 0, 0.0, x, 0, 1.3 + (x + 11.0) * -0.15, 0.08, m["steel"])
    return [mb.done()]


def wigwam_burner(m):
    # A rusted steel cone, a mesh dome cap, a fire_glow grille band near the foot.
    mb = Mesh("wigwam_burner_mesh")
    drum(mb, 0, 0, [(0.0, 4.5), (0.8, 4.35), (1.8, 4.15), (11.0, 1.6), (11.8, 1.5)], 12,
         [m["rust"], m["fire_glow"], m["rust"], m["rust_dark"]], cap_mat=m["mesh_cap"], cap_z=13.6)
    bx(mb, (1.6, 0.6, 2.4), (0, -4.1, 1.2), m["rust_dark"], rot=(0, 0, 0))  # the stoking door
    return [mb.done()]


def log_tube_x(mb, x0, x1, cy, cz, r, m, sides=5):
    """A log along X at (cy, cz): its open-bottom bark sides and pale end discs."""
    def loop(x):
        return [mb.v((x, cy + r * math.cos(a), cz + r * math.sin(a)))
                for a in (-math.pi / 2 + 2 * math.pi * (i + 0.5) / sides for i in range(sides))]
    lo, hi = loop(x0), loop(x1)
    for i in range(sides):
        j = (i + 1) % sides
        mid = -math.pi / 2 + 2 * math.pi * (i + 1) / sides
        if math.sin(mid) < -0.95:
            continue
        mb.face((lo[i], hi[i], hi[j], lo[j]), m["bark"])
    mb.face(lo[::-1], m["wood_end"])
    mb.face(hi, m["wood_end"])


def log_deck(m):
    # Logs stacked along X in a pyramid, 5 + 4 + 2, ends as pale discs.
    mb = Mesh("log_deck_mesh")
    r = 0.58
    for layer, count in enumerate((5, 4, 2)):
        for k in range(count):
            y = (k - (count - 1) / 2) * 2 * r * 1.02
            log_tube_x(mb, -6.0 + 0.2 * (k % 2), 6.0 - 0.15 * (layer % 2), y, r + layer * r * 1.75, r, m)
    return [mb.done()]


def lumber_stack(m):
    # Sawn planks in layers with stickers between: a pale block with dark sticker lines.
    mb = Mesh("lumber_stack_mesh")
    bx(mb, (6.0, 2.4, 2.0), (0, 0, 1.0), m["lumber"])
    for z in (0.55, 1.05, 1.55):
        for y, flip in ((-1.205, False), (1.205, True)):
            pts = [(-3.0, y, z - 0.04), (3.0, y, z - 0.04), (3.0, y, z + 0.04), (-3.0, y, z + 0.04)]
            quad(mb, *(pts[::-1] if flip else pts), m["wood_ring"])
    return [mb.done()]


def barn(m):
    # A red gambrel barn 12 wide x 18 deep, white trim, X-braced doors at +Z (Blender -Y),
    # a hay-loft door over them, a dark tin roof.
    mb = Mesh("barn_mesh")
    W, D = 6.0, 9.0
    prof = [(-W, 0.0), (W, 0.0), (W, 4.5), (4.4, 7.2), (0.0, 9.0), (-4.4, 7.2), (-W, 4.5)]
    front = [mb.v((x, -D, z)) for x, z in prof]
    back = [mb.v((x, D, z)) for x, z in prof]
    mb.face(front, m["barn_red"])
    mb.face(back[::-1], m["barn_red"])
    # side walls
    quad(mb, (W, -D, 0), (W, D, 0), (W, D, 4.5), (W, -D, 4.5), m["barn_red"])
    quad(mb, (-W, D, 0), (-W, -D, 0), (-W, -D, 4.5), (-W, D, 4.5), m["barn_red"])
    roof = [(W + 0.3, 4.3), (4.5, 7.25), (0.0, 9.1), (-4.5, 7.25), (-W - 0.3, 4.3)]
    for (xa, za), (xb, zb) in zip(roof, roof[1:]):
        quad(mb, (xa, -D - 0.3, za), (xa, D + 0.3, za), (xb, D + 0.3, zb), (xb, -D - 0.3, zb), m["tin_dark"])
    # Trim and doors on the front face (y = -D), drawn as strokes just proud of it.
    from mathutils import Vector
    def stroke(p, q, t=0.18, mat=None):
        p, q = Vector((p[0], p[1])), Vector((q[0], q[1]))
        d = (q - p).normalized()
        n = Vector((-d.y, d.x)) * t / 2
        cs = [p - n, q - n, q + n, p + n]
        quad(mb, *((c.x, -D - 0.02, c.y) for c in cs), mat or m["canopy_white"])
    quad(mb, (-3.0, -D - 0.01, 0.0), (3.0, -D - 0.01, 0.0), (3.0, -D - 0.01, 3.8), (-3.0, -D - 0.01, 3.8), m["barn_red_dark"])
    for x0, x1 in ((-3.0, 0.0), (0.0, 3.0)):
        stroke((x0, 0.1), (x0, 3.8)); stroke((x1, 0.1), (x1, 3.8))
        stroke((x0, 3.8), (x1, 3.8)); stroke((x0, 0.1), (x1, 0.1))
        stroke((x0, 0.1), (x1, 3.8)); stroke((x0, 3.8), (x1, 0.1))
    quad(mb, (-1.1, -D - 0.01, 5.0), (1.1, -D - 0.01, 5.0), (1.1, -D - 0.01, 6.8), (-1.1, -D - 0.01, 6.8), m["window_dark"])
    for p, q in (((-1.2, 4.9), (1.2, 4.9)), ((-1.2, 6.9), (1.2, 6.9)), ((-1.2, 4.9), (-1.2, 6.9)), ((1.2, 4.9), (1.2, 6.9))):
        stroke(p, q, 0.15)
    for p, q in (((-W, 0.0), (-W, 4.5)), ((W, 0.0), (W, 4.5)), ((-W, 4.5), (-4.4, 7.2)), ((-4.4, 7.2), (0.0, 9.0)),
                 ((0.0, 9.0), (4.4, 7.2)), ((4.4, 7.2), (W, 4.5))):
        stroke(p, q, 0.25)
    return [mb.done()]


def silo(m):
    # Galvanised, 4 m across and 13 m with its domed cap, a ladder in a cage up the front.
    mb = Mesh("silo_mesh")
    drum(mb, 0, 0, [(0.0, 2.0), (11.0, 2.0), (12.2, 1.5)], 10, [m["tank_steel"], m["steel_light"]],
         cap_mat=m["steel_light"], cap_z=13.0)
    for x in (-0.25, 0.25):
        limb(mb, x, -2.05, 0.0, x, -2.05, 11.6, 0.03, m["steel"])
    for x in (-0.4, 0.4):  # the cage's sides from 2.5 m up
        limb(mb, x, -2.5, 2.5, x, -2.5, 11.6, 0.03, m["steel"])
    return [mb.done()]


def hay_bale(m):
    # A round bale 1.6 across lying along X, pale gold, its ends showing the roll.
    mb = Mesh("hay_bale_mesh")
    sides, r = 8, 0.75

    def loop(x):
        return [mb.v((x, r * math.cos(a), r + r * math.sin(a) - 0.05))
                for a in (-math.pi / 2 + 2 * math.pi * (i + 0.5) / sides for i in range(sides))]
    lo, hi = loop(-0.7), loop(0.7)
    for i in range(sides):
        j = (i + 1) % sides
        if math.sin(-math.pi / 2 + 2 * math.pi * (i + 1) / sides) < -0.95:
            continue
        mb.face((lo[i], hi[i], hi[j], lo[j]), m["hay"])
    mb.face(lo[::-1], m["hay_end"])
    mb.face(hi, m["hay_end"])
    return [mb.done()]


# ---------------------------------------------------------------- 17.10 the owner's picks

def lookout_tower(m):
    # Fire lookout: four braced timber legs, flights of stairs, a 4 x 4 cab at 12 m with
    # window_glow all round under a pyramid roof, a catwalk round it.
    mb = Mesh("lookout_tower_mesh")
    t = m["weathered"]
    top_z = 11.6
    feet = [(3.0, 3.0), (-3.0, 3.0), (-3.0, -3.0), (3.0, -3.0)]
    heads = [(1.8, 1.8), (-1.8, 1.8), (-1.8, -1.8), (1.8, -1.8)]
    for (fx, fy), (hx, hy) in zip(feet, heads):
        limb(mb, fx, fy, 0.0, hx, hy, top_z, 0.14, t)

    def at(i, z):  # a point on leg i at height z
        (fx, fy), (hx, hy) = feet[i], heads[i]
        k = z / top_z
        return (fx + (hx - fx) * k, fy + (hy - fy) * k, z)
    for z0, z1 in ((0.4, 5.8), (5.8, 11.2)):
        for i in range(4):
            j = (i + 1) % 4
            limb(mb, *at(i, z1), *at(j, z1), 0.07, t)             # girt
            limb(mb, *at(i, z0), *at(j, z1), 0.05, t)             # brace
    # Stairs: three flights zigzagging up inside the legs.
    for k, (z0, z1, y0, y1) in enumerate(((0.0, 4.0, 1.8, -1.6), (4.0, 8.0, -1.4, 1.4), (8.0, 11.6, 1.2, -1.2))):
        x = 0.9 if k % 2 == 0 else -0.9
        L = math.hypot(y1 - y0, z1 - z0)
        ang = math.degrees(math.atan2(z1 - z0, y1 - y0))
        bx(mb, (0.9, L, 0.12), (x, (y0 + y1) / 2, (z0 + z1) / 2), t, rot=(ang, 0, 0), bottom=True)
    # Catwalk, cab, glass band, roof, railing.
    bx(mb, (5.6, 5.6, 0.15), (0, 0, 11.75), t, bottom=True)
    bx(mb, (4.0, 4.0, 2.4), (0, 0, 13.0), m["canopy_white"])
    bx(mb, (4.04, 4.04, 1.1), (0, 0, 13.35), m["window_glow"], skip=("top",))
    cap(mb, ring(mb, 0, 0, 14.2, [3.2] * 4, math.pi / 4), (0, 0, 15.4), m["tin_dark"])
    for i in range(4):
        a, b = [(2.8, 2.8), (-2.8, 2.8), (-2.8, -2.8), (2.8, -2.8)][i], [(-2.8, 2.8), (-2.8, -2.8), (2.8, -2.8), (2.8, 2.8)][i]
        limb(mb, a[0], a[1], 12.85, b[0], b[1], 12.85, 0.05, t)
    return [mb.done()]


def tunnel_portal(m):
    # A concrete portal 16 x 9 m round an arched mouth 8 m wide, 7 m high; the face at the origin
    # toward the valley (game +Z), the barrel running back into the cliff, dark inside.
    mb = Mesh("tunnel_portal_mesh")
    c = m["concrete"]
    R, cz = 4.0, 3.0
    arch = [(-R, 0.0)] + [(R * math.cos(math.pi - math.pi * i / 8), cz + R * math.sin(math.pi - math.pi * i / 8))
                          for i in range(9)] + [(R, 0.0)]

    def outer(x, z):  # push an arch point out to the portal's rectangle, from the arch centre
        if z <= cz:
            return (math.copysign(8.0, x), z)
        dx, dz = x, z - cz
        tx = 8.0 / abs(dx) if abs(dx) > 1e-6 else 1e9
        tz = 6.0 / dz
        t = min(tx, tz)
        return (dx * t, cz + dz * t)
    outs = [outer(x, z) for x, z in arch]
    for i in range(len(arch) - 1):
        (ax, az), (bx_, bz), (ox, oz), (px, pz) = arch[i], arch[i + 1], outs[i], outs[i + 1]
        quad(mb, (ax, 0, az), (bx_, 0, bz), (px, 0, pz), (ox, 0, oz), c)
        # the corners the rays skip
        if (abs(ox) == 8.0) != (abs(px) == 8.0):
            corner = (math.copysign(8.0, ox if abs(ox) == 8.0 else px), 9.0)
            mb.face([mb.v((px, 0, pz)), mb.v((corner[0], 0, corner[1])), mb.v((ox, 0, oz))], c)
    # A heavier header along the top, angled wing walls either side.
    bx(mb, (17.0, 1.2, 0.8), (0, 0.4, 9.2), c)
    for s in (-1, 1):
        bx(mb, (0.6, 5.0, 4.0), (s * 9.6, -1.6, 2.0), c, rot=(0, 0, s * 25))
    # The barrel: the arch extruded 4 m back, dark, and a black back wall.
    back = [mb.v((x, 4.0, z)) for x, z in arch]
    front = [mb.v((x, 0.0, z)) for x, z in arch]
    for i in range(len(arch) - 1):
        mb.face((front[i], back[i], back[i + 1], front[i + 1]), m["tunnel_dark"])
    quad(mb, (-R, 4.0, 0), (R, 4.0, 0), (R, 4.0, 7.0), (-R, 4.0, 7.0), m["window_dark"])
    return [mb.done()]


def drive_in_screen(m):
    # A drive-in screen 20 x 12 m on a timber frame, its face `screen` toward game +Z.
    mb = Mesh("drive_in_screen_mesh")
    bx(mb, (20.0, 0.4, 8.5), (0, 0, 7.75), m["weathered"], skip=("-y",))
    quad(mb, (-10, -0.2, 3.5), (10, -0.2, 3.5), (10, -0.2, 12.0), (-10, -0.2, 12.0), m["screen"])
    for x in (-8.0, -2.7, 2.7, 8.0):
        limb(mb, x, 0.3, 0.0, x, 0.3, 11.8, 0.15, m["weathered"])
        limb(mb, x, 2.0, 0.0, x, 0.35, 8.0, 0.1, m["weathered"])
    return [mb.done()]


def chairlift_tower(m):
    # A 10 m steel pylon with a cross-arm, a sheave wheel at each end, a ladder up it.
    mb = Mesh("chairlift_tower_mesh")
    bx(mb, (1.4, 1.4, 0.6), (0, 0, 0.3), m["concrete"])
    lo = ring(mb, 0, 0, 0.6, [0.4] * 4, math.pi / 4)
    hi = ring(mb, 0, 0, 9.7, [0.22] * 4, math.pi / 4)
    band(mb, lo, hi, m["lift_yellow"])
    bx(mb, (4.4, 0.35, 0.35), (0, 0, 9.85), m["steel"], bottom=True)
    for x in (-2.0, 2.0):
        w = [(x + 0.35 * math.cos(a), -0.2, 9.75 + 0.35 * math.sin(a)) for a in (2 * math.pi * i / 6 for i in range(6))]
        vs = [mb.v(p) for p in w]
        mb.face(vs, m["tyre_dark"])
        mb.face([mb.v(p) for p in w[::-1]], m["tyre_dark"])
    limb(mb, 0, -0.32, 0.6, 0, -0.26, 9.6, 0.04, m["steel_light"])
    return [mb.done()]


def ski_lodge(m):
    # An A-frame lodge: the roof sweeps nearly to the ground, the front (game +Z) gable is a big
    # lit window, a stone chimney, a deck across the front. 14 m wide (X), 18 deep.
    mb = Mesh("ski_lodge_mesh")
    W, D, H = 7.0, 9.0, 11.0
    wood, roof = m["cedar_siding"], m["roof_shingle"]
    for y, face_front in ((-D, True), (D, False)):
        pts = [(-W, y, 0.0), (W, y, 0.0), (0.0, y, H)]
        vs = [mb.v(p) for p in pts]
        mb.face(vs if face_front else vs[::-1], wood)
    for s in (-1, 1):  # the two roof slopes with a little overhang, eaves at 0.6 m
        e0, e1 = (s * (W + 0.5), -D - 0.6, 0.4), (s * (W + 0.5), D + 0.6, 0.4)
        r0, r1 = (0.0, -D - 0.6, H + 0.3), (0.0, D + 0.6, H + 0.3)
        quad(mb, *((e0, e1, r1, r0) if s > 0 else (e1, e0, r0, r1)), roof)
    # The window: a tall pentagon in the gable, with mullions.
    win = [(-4.2, -D - 0.02, 1.0), (4.2, -D - 0.02, 1.0), (4.2, -D - 0.02, 3.6), (0.0, -D - 0.02, 9.2),
           (-4.2, -D - 0.02, 3.6)]
    mb.face([mb.v(p) for p in win], m["window_glow"])
    from mathutils import Vector
    for p, q in (((0, 1.0), (0, 9.2)), ((-2.1, 1.0), (-2.1, 6.4)), ((2.1, 1.0), (2.1, 6.4)), ((-4.2, 3.6), (4.2, 3.6)),
                 ((-3.2, 6.0), (3.2, 6.0))):
        p, q = Vector(p), Vector(q)
        d = (q - p).normalized()
        n = Vector((-d.y, d.x)) * 0.09
        quad(mb, *((c.x, -D - 0.05, c.y) for c in (p - n, q - n, q + n, p + n)), wood)
    bx(mb, (1.6, 1.6, 13.0), (3.0, 3.0, 6.5), m["fieldstone"])
    bx(mb, (14.0, 4.0, 0.3), (0, -D - 2.0, 0.6), m["weathered"], bottom=True)
    for x in (-6.8, 6.8):
        limb(mb, x, -D - 3.9, 0.75, x, -D - 0.1, 0.75 + 0.0, 0.05, m["weathered"])
        limb(mb, x, -D - 3.9, 0.0, x, -D - 3.9, 1.7, 0.08, m["weathered"])
    limb(mb, -6.8, -D - 3.9, 1.7, 6.8, -D - 3.9, 1.7, 0.06, m["weathered"])
    return [mb.done()]


def covered_bridge(m):
    # A red timber covered bridge 24 m long (along game Z), 6 m wide inside, open ends; origin at
    # the deck's middle at road height. A dry creek bed runs under it along X.
    mb = Mesh("covered_bridge_mesh")
    red, trim = m["barn_red"], m["canopy_white"]
    L, w = 12.0, 3.0
    bx(mb, (7.0, 24.4, 0.5), (0, 0, -0.25), m["weathered"], bottom=True)
    for s in (-1, 1):
        bx(mb, (0.3, 24.0, 4.0), (s * (w + 0.15), 0, 2.0), red)
        quad(mb, *[(s * (w + 0.31), y, z) for y, z in ((-L, 3.2), (L, 3.2), (L, 3.5), (-L, 3.5))][::(1 if s > 0 else -1)], trim)
        e0, e1 = (s * (w + 0.8), -L - 0.5, 3.8), (s * (w + 0.8), L + 0.5, 3.8)
        r0, r1 = (0.0, -L - 0.5, 6.2), (0.0, L + 0.5, 6.2)
        quad(mb, *((e0, e1, r1, r0) if s > 0 else (e1, e0, r0, r1)), m["tin_dark"], both=True)
    for y, front in ((-L, True), (L, False)):  # the gables over the open ends, white-edged
        pts = [(-w - 0.3, y, 4.0), (w + 0.3, y, 4.0), (0.0, y, 6.0)]
        vs = [mb.v(p) for p in pts]
        mb.face(vs if front else vs[::-1], red)
        vs2 = [mb.v(p) for p in pts]
        mb.face(vs2[::-1] if front else vs2, red)
    for y in (-L - 1.0, L + 1.0):  # stone abutments
        bx(mb, (8.0, 2.0, 2.2), (0, y, -1.3), m["fieldstone"])
    # The dry creek: gravel banks falling to a stony bed under the middle, running along X.
    quad(mb, (-14, -10.0, -0.3), (14, -10.0, -0.3), (14, -2.0, -2.2), (-14, -2.0, -2.2), m["scree"])
    quad(mb, (-14, 2.0, -2.2), (14, 2.0, -2.2), (14, 10.0, -0.3), (-14, 10.0, -0.3), m["scree"])
    quad(mb, (-14, -2.0, -2.2), (14, -2.0, -2.2), (14, 2.0, -2.2), (-14, 2.0, -2.2), m["granite"])
    return [mb.done()]


def mine_entrance(m):
    # A timbered adit in a cliff: a rock face, a post-and-lintel frame round a dark mouth,
    # ore-cart rails running out toward game +Z, a lantern on the frame (lamp_glow).
    rnd = random.Random(1781)
    mb = Mesh("mine_entrance_mesh")
    shade = rock_shade(m, rnd, moss=0.3)
    xs = [-4.0 + 8.0 * i / 6 for i in range(7)]
    rows = [(-0.2, 0.2), (2.5, 0.4), (4.2, 0.9)]
    wall(mb, rnd, shade, xs, rows, [(-0.3, 2.5)], jitter=0.2)
    quad(mb, (-1.1, 0.0, 0.0), (1.1, 0.0, 0.0), (1.1, 0.0, 2.6), (-1.1, 0.0, 2.6), m["tunnel_dark"])
    for x in (-1.25, 1.25):
        bx(mb, (0.3, 0.3, 2.8), (x, -0.1, 1.4), m["weathered"])
    bx(mb, (3.2, 0.35, 0.35), (0, -0.1, 2.95), m["weathered"])
    bx(mb, (0.18, 0.18, 0.28), (1.25, -0.35, 2.3), m["lamp_glow"])
    for x in (-0.4, 0.4):
        limb(mb, x, 1.5, 0.08, x, -6.0, 0.08, 0.04, m["steel"])
    for k in range(5):
        y = 0.8 - k * 1.5
        quad(mb, (-0.65, y - 0.12, 0.03), (0.65, y - 0.12, 0.03), (0.65, y + 0.12, 0.03), (-0.65, y + 0.12, 0.03), m["weathered"])
    bx(mb, (1.0, 1.4, 0.8), (0, -4.4, 0.55), m["rust"])  # an ore cart on the rails
    return [mb.done()]


def bigfoot(look):
    # 2.4 m, shaggy dark brown, mid-stride (left leg forward); `_look` has the head and shoulders
    # turned to look back over its right shoulder. The dog's rigid contract: coat `paint`.
    def make(m):
        from mathutils import Matrix, Vector

        mb = Mesh("bigfoot_look_mesh" if look else "bigfoot_mesh")
        coat = m["paint"]
        torso = []
        for z, w, d in ((1.05, 0.28, 0.2), (1.55, 0.34, 0.26), (1.95, 0.4, 0.28)):
            torso += [(w * math.cos(a), d * math.sin(a) + 0.04 * (z - 1.05), z)
                      for a in (2 * math.pi * i / 6 + math.pi / 6 for i in range(6))]
        add_hull(mb, torso, coat)
        head = [(x, y, z) for x in (-0.14, 0.14) for y in (-0.16, 0.12) for z in (2.0, 2.3)] + [(0, 0.0, 2.42),
                                                                                                (0, -0.2, 2.2)]
        n_before = len(mb.bm.verts)
        add_hull(mb, head, coat)
        add_hull(mb, [(-0.11, -0.17, 2.08), (0.11, -0.17, 2.08), (0, -0.21, 2.2), (0, -0.15, 2.24)], m["bigfoot_face"])
        for s in (-1, 1):
            e = [mb.v((s * 0.06, -0.175, 2.22)), mb.v((s * 0.12, -0.16, 2.22)), mb.v((s * 0.09, -0.17, 2.25))]
            mb.face(e if s < 0 else e[::-1], m["eye_glow"])
        head_verts = list(mb.bm.verts)[n_before:]
        # Legs: left (x < 0) forward, right back; arms swing the other way.
        for s, fwd in ((-1, 1), (1, -1)):
            hip = Vector((s * 0.17, 0.0, 1.05))
            knee = hip + Vector((0, -0.28 * fwd, -0.5))
            foot = Vector((s * 0.19, -0.45 * fwd, 0.08))
            limb(mb, *hip, *knee, 0.13, coat)
            limb(mb, *knee, *foot, 0.1, coat)
            add_hull(mb, [foot + Vector(v) for v in ((-0.08, -0.2, -0.08), (0.08, -0.2, -0.08), (0, 0.1, -0.08),
                                                       (0, -0.05, 0.04))], m["bigfoot_face"])
            sh = Vector((s * 0.42, 0.0, 1.9))
            elbow = sh + Vector((s * 0.06, 0.25 * fwd, -0.55))
            hand = elbow + Vector((0, 0.18 * fwd, -0.5))
            limb(mb, *sh, *elbow, 0.1, coat)
            limb(mb, *elbow, *hand, 0.08, coat)
        # Shaggy tufts on the shoulders and back.
        for x, y, z in ((-0.36, 0.1, 1.98), (0.36, 0.1, 1.98), (0.0, 0.24, 1.7), (-0.2, 0.22, 1.35), (0.2, 0.22, 1.35)):
            add_hull(mb, [(x - 0.1, y, z), (x + 0.1, y, z), (x, y + 0.05, z + 0.12), (x, y + 0.12, z - 0.18)], coat)
        if look:  # turn the head 110 degrees toward its right shoulder (looking back)
            R = Matrix.Rotation(math.radians(-110), 3, "Z")
            for v in head_verts + [v for v in mb.bm.verts if v.co.z > 2.05 and v not in head_verts]:
                p = R @ Vector((v.co.x, v.co.y, 0))
                v.co.x, v.co.y = p.x, p.y
        return [mb.done()]
    return make


def quarry_crusher(m):
    # A rusty jaw crusher on steel legs, a conveyor out of it over a gravel heap: ~12 m along X.
    mb = Mesh("quarry_crusher_mesh")
    for x in (-4.5, -2.5):
        for y in (-1.0, 1.0):
            limb(mb, x, y, 0.0, x, y, 3.0, 0.12, m["steel"])
    bx(mb, (3.0, 2.6, 1.6), (-3.5, 0, 3.8), m["rust"])
    lo = ring(mb, -3.5, 0, 4.6, [1.4] * 4, math.pi / 4)
    hi = ring(mb, -3.5, 0, 5.8, [2.4] * 4, math.pi / 4)
    for i in range(4):  # the hopper: an open funnel, inside and out
        j = (i + 1) % 4
        mb.face((lo[i], lo[j], hi[j], hi[i]), m["rust_dark"])
        mb.face([mb.v(v.co.copy()) for v in (hi[i], hi[j], lo[j], lo[i])], m["rust_dark"])
    bx(mb, (1.2, 1.0, 1.0), (-3.5, -1.8, 3.6), m["crusher_yellow"])  # motor
    bx(mb, (9.0, 1.0, 0.25), (1.8, 0, 3.0), m["steel"], rot=(0, -14, 0), bottom=True)
    for x in (1.0, 4.0):
        limb(mb, x, 0.0, 0.0, x, 0.0, 3.0 + (x - 1.8) * 0.25 - 0.2, 0.08, m["steel"])
    cone(mb, random.Random(1791), 6.0, 0.0, 0.0, 3.2, 3.0, 8, m["scree"], ragged=0.15)
    return [mb.done()]


def carving_shop_sign(m):
    # A wooden sign on two posts, CHAINSAW ART in strokes on a board leant back 35 deg, a carved
    # bear standing on the top beam.
    mb = Mesh("carving_shop_sign_mesh")
    for x in (-1.25, 1.25):
        limb(mb, x, 0.05, 0.0, x, 0.05, 2.45, 0.07, m["weathered"])
    lean = 35
    bx(mb, (2.4, 0.08, 1.0), (0, 0, 1.6), m["sign_wood"], rot=(-lean, 0, 0), bottom=True)
    a = math.radians(lean)
    up = (0.0, math.sin(a), math.cos(a))
    face = (0.0, -0.045 * math.cos(a), 1.6 + 0.045 * math.sin(a))

    def on_face(v):
        return tuple(f + u * v for f, u in zip(face, up))
    word(mb, "CHAINSAW", on_face(0.06), (1, 0, 0), up, 0.32, m["sign_letter"], thick=0.055)
    word(mb, "ART", on_face(-0.38), (1, 0, 0), up, 0.32, m["sign_letter"], thick=0.055)
    bx(mb, (2.7, 0.2, 0.15), (0, 0.05, 2.5), m["weathered"], bottom=True)
    wood = m["carved_wood"]
    add_hull(mb, [(-0.22, -0.1, 2.58), (0.22, -0.1, 2.58), (-0.2, 0.15, 2.58), (0.2, 0.15, 2.58), (0, 0.02, 2.98)], wood)
    add_hull(mb, [(-0.1, -0.1, 2.85), (0.1, -0.1, 2.85), (0, -0.26, 2.9), (0, -0.05, 3.05)], wood)
    return [mb.done()]


MODELS = {
    "fir": fir, "spruce": spruce, "pine": pine, "fir_young": fir_young, "fir_stand": fir_stand,
    "fir_far": fir_far, "pine_far": pine_far, "stand_far": stand_far,
    "fern": fern, "salal": salal, "tall_grass": tall_grass, "wildflowers": wildflowers,
    "log_fallen": log_fallen, "log_short": log_short, "stump": stump, "stump_cut": stump_cut,
    "boulder_s": boulder_s, "boulder_m": boulder_m, "boulder_l": boulder_l, "rock_cluster": rock_cluster,
    "rock_slab": rock_slab,
    "deer": deer_pose("stand"), "deer_stride": deer_pose("stride"), "deer_graze": deer_pose("graze"),
    "buck": deer_pose("stand", True), "buck_stride": deer_pose("stride", True),
    "buck_graze": deer_pose("graze", True),
    "car_stack": car_stack, "car_wreck": car_wreck, "car_crusher": car_crusher, "scrap_pile": scrap_pile,
    "chainlink_fence": chainlink_fence, "yard_gate": yard_gate,
    "delineator": delineator, "split_rail_fence": split_rail_fence, "guard_rail": guard_rail,
    "mailbox_rural": mailbox_rural, "mailbox_row": mailbox_row, "deer_sign": deer_sign, "wood_sign": wood_sign,
    "log_pile": log_pile, "bear_bin": bear_bin, "picnic_table": picnic_table, "tent": tent, "campfire": campfire,
    "outhouse": outhouse, "chainsaw_bear": chainsaw_bear,
    "cliff_face": cliff_face, "cliff_face_b": cliff_face_b, "talus": talus, "crag": crag,
    "gas_canopy": gas_canopy, "gas_pump": gas_pump, "church_steeple": church_steeple, "water_tower": water_tower,
    "welcome_sign": welcome_sign, "sawmill": sawmill, "wigwam_burner": wigwam_burner, "log_deck": log_deck,
    "lumber_stack": lumber_stack, "barn": barn, "silo": silo, "hay_bale": hay_bale,
    "elk": animal("elk", ELK, "stand"), "elk_stride": animal("elk_stride", ELK, "stride"),
    "elk_graze": animal("elk_graze", ELK, "graze"),
    "moose": animal("moose", MOOSE, "stand"), "moose_stride": animal("moose_stride", MOOSE, "stride"),
    "bear": animal("bear", BEAR, "stand"), "bear_stride": animal("bear_stride", BEAR, "stride"),
    "bear_up": animal("bear_up", BEAR, "up"),
    "raccoon": animal("raccoon", RACCOON, "stand"), "raccoon_stride": animal("raccoon_stride", RACCOON, "stride"),
    "rabbit": animal("rabbit", RABBIT, "stand"), "rabbit_hop": animal("rabbit_hop", RABBIT, "hop"),
    "owl": owl(False), "owl_fly": owl(True),
    "cedar": cedar, "fir_tall": fir_tall, "aspen": aspen, "snag": snag, "pine_stand": pine_stand,
    "spruce_stand": spruce_stand,
    "lookout_tower": lookout_tower, "tunnel_portal": tunnel_portal, "drive_in_screen": drive_in_screen,
    "chairlift_tower": chairlift_tower, "ski_lodge": ski_lodge, "covered_bridge": covered_bridge,
    "mine_entrance": mine_entrance, "bigfoot": bigfoot(False), "bigfoot_look": bigfoot(True),
    "quarry_crusher": quarry_crusher, "carving_shop_sign": carving_shop_sign,
}


def build(out_dir: Path, thumbs: bool = False):
    reset_scene()
    m = mats()
    objects = []
    for i, (name, make) in enumerate(MODELS.items()):
        parts = make(m)
        root = group(name, parts, location=((i % 8) * 16.0, (i // 8) * 16.0, 0))
        objects += [root, *parts]
    export_glb(out_dir / "forest.glb", objects)
