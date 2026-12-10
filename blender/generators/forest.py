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


MODELS = {
    "fir": fir, "spruce": spruce, "pine": pine, "fir_young": fir_young, "fir_stand": fir_stand,
    "fir_far": fir_far, "pine_far": pine_far, "stand_far": stand_far,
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
