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
    bmesh.ops.delete(tmp, geom=res["geom_interior"] + res["geom_unused"], context="VERTS")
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
      torso: [(y, half_w, half_h, z)] rings nose to tail; legs: [(x, y, hip_z, r_top, r_foot)];
      neck: (base, top) and head: (length, r_back, r_nose) for the standing pose, `graze_head` the
      head base when grazing; ears: (length, width, splay); tail: (base, tip, width);
      coat_fn(centre, normal) -> material key or None for paint.
    """
    from mathutils import Matrix, Vector

    mb = Mesh(f"{name}_mesh")
    coat = m["paint"]

    def coat_mat(c, nrm):
        k = spec.get("coat_fn", lambda c, n: None)(c, nrm)
        return m[k] if k else coat

    # Torso: hull of its rings.
    pts = []
    for y, w, h, z in spec["torso"]:
        pts += ring_pts((0, y, z), w, h, n=6, spin=math.pi / 6)
    add_hull(mb, pts, coat_mat)

    # Legs: front pair first. Stride swings FL + RR forward, FR + RL back (diagonals together).
    swing = math.radians(spec.get("swing", 15))
    for i, (x, y, hip_z, r0, r1) in enumerate(spec["legs"]):
        front = i < 2
        if pose == "stride":
            fwd = (x < 0) == front  # FL (x<0) and RR (x>0) go forward
            th = -swing if fwd else swing
        elif pose == "up" and front:
            th = None
        else:
            th = 0.0
        hip = Vector((x, y, hip_z))
        if th is None:  # up on the hind legs: forelegs hang down and forward from the raised chest
            continue
        L = hip_z / math.cos(th)
        foot = hip + Matrix.Rotation(th, 3, "X") @ Vector((0, 0, -L))
        add_hull(mb, tube_pts(hip, foot + Vector((0, 0, 0.06)), r0, r1, n=3), coat)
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
    add_hull(mb, tube_pts(nb, nt, nr0, nr1, n=4),
             (lambda c, n: m["deer_white"] if n.z < -0.5 else coat) if spec.get("white_throat") else coat)
    nose = nt + hdir * hl
    add_hull(mb, tube_pts(nt, nose, hr0, hr1, n=4), coat)
    side = Vector((1, 0, 0))
    up = hdir.cross(side).normalized()
    add_hull(mb, [nose + side * s * hr1 * 0.9 for s in (-1, 1)] + [nose + up * hr1, nose + hdir * 0.05],
             m["animal_dark"])
    # Eyes: small glow wedges either side, a third of the way down the head.
    for s in (-1, 1):
        e = nt + hdir * (hl * 0.3) + side * s * (hr0 * 0.95) + up * (hr0 * 0.35)
        a, b, c = (mb.v(p) for p in (e, e + hdir * 0.06, e + up * 0.045 + hdir * 0.02))
        mb.face((a, b, c) if s > 0 else (a, c, b), m["eye_glow"])
    # Ears.
    el, ew, splay = spec["ears"]
    for s in (-1, 1):
        base = nt + side * s * hr0 * 0.7 + up * hr0 * 0.6 - hdir * 0.02
        tip = base + (up * math.cos(splay) + side * s * math.sin(splay)) * el - hdir * 0.05
        add_hull(mb, [base + hdir * ew / 2, base - hdir * ew / 2, tip, base + side * s * 0.02 + up * el * 0.4],
                 coat if not spec.get("ear_mat") else m[spec["ear_mat"]])
    # Tail.
    tb, tt, tw = spec["tail"]
    add_hull(mb, tube_pts(tb, tt, tw, tw * 0.5, n=3), m[spec.get("tail_mat")] if spec.get("tail_mat") else coat)
    # Antlers: (beam points from the skull outward, tine (from, to) pairs), mirrored.
    if spec.get("antlers"):
        beam, tines, r = spec["antlers"]
        for s in (-1, 1):
            def at(p, s=s):
                # relative to the head base, in the head's frame: x out, y back along the head, z up
                return nt + side * s * p[0] - hdir * p[1] + up * p[2]

            for a, b in zip(beam, beam[1:]):
                limb(mb, *at(a), *at(b), r, m["antler"])
            for a, b in tines:
                limb(mb, *at(a), *at(b), r * 0.8, m["antler"])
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
